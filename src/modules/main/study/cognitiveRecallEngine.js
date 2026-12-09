'use strict';

const crypto = require('crypto');
const fs = require('fs-extra');
const path = require('path');
const {
    normalizeAnchors,
    inferMemoryKind,
    normalizeLifecycle,
    mergeAnchorsIntoTags,
} = require('./memoryAnchorParser');
const { requestEmbeddings, cosineSimilarity } = require('../knowledge-base/embeddings');
const { requestRerank, resolveRerankConfig } = require('../knowledge-base/rerank');

const HAN_CHAR = /[\u4e00-\u9fff\u3400-\u4dbf]/;
const LATIN_WORD = /[a-z0-9_]{2,}/g;

const STOPWORDS = new Set([
    'the', 'and', 'for', 'are', 'but', 'not', 'you', 'all', 'can', 'her', 'was',
    'one', 'our', 'out', 'day', 'get', 'has', 'him', 'his', 'how', 'its', 'may',
    'new', 'now', 'old', 'see', 'two', 'way', 'who', 'did', 'she', 'use', 'yes', 'ok', 'okay', 'thanks',
    'hello', 'hi', 'hey', 'please', 'thank',
    '的', '了', '是', '在', '和', '有', '就', '不', '人', '都', '一', '上',
    '也', '很', '到', '说', '要', '去', '会', '着', '没', '看', '好', '自',
    '这', '那', '个', '们', '中', '为', '以', '与', '或', '而', '把', '被',
    '我', '你', '他', '她', '它', '我们', '你们', '他们',
    '只是', '就是', '还是', '但是', '因为', '所以', '如果', '然后',
    '可以', '这个', '那个', '什么', '怎么', '为什么', '一个',
    '吗', '呢', '吧', '啊', '呀', '哦', '嗯', '先', '再',
    '一下', '一点', '一些', '一样', '一直', '一起', '一边', '谢谢', '感谢',
    '应该', '不要', '不会', '不能', '不用', '不是', '不过', '不再',
    '还有', '而且', '或者', '虽然', '即使', '于是', '因此',
    '现在', '刚才', '马上', '立刻', '已经', '曾经', '正在',
    '看看', '试试', '想想', '说说', '来了', '去了', '好的', '是的', '明白', '懂了', '继续', '下一', '开始',
    '这次', '那次', '下次', '上次', '的话', '时候',
    '你好', '您好', '哈喽', '请问', '哈哈', '呵呵', '辛苦', '加油', '拜拜', '再见', '谢谢你', '好的呀', '谢', '嘛', '哈', '呵',
]);

const GROWTH_INTENT_REGEX = /(以前|曾经|进步|克服|攻克|回顾|之前错|历史|成长|原来|以前常错|以前总错|past|progress|growth|resolved)/i;

const ENGINE_DEFAULTS = Object.freeze({
    forwardGain: 1.0,
    reverseGain: 0.35,
    distanceDecay: 0.08,
    hubPenaltyExponent: 0.3,
    hubPenaltyFloor: 0.55,
    hubPenaltyCeiling: 1.8,
    firingThreshold: 0.08,
    baseDecay: 0.28,
    wormholeGain: 1.35,
    wormholeDecay: 0.7,
    maxSafeHops: 4,
    maxEmergentNodes: 24,
    idfGateThreshold: 0.9,
    weights: {
        bm25: 0.34,
        tagWave: 0.28,
        anchorPull: 0.18,
        temporalFsrs: 0.12,
        scopeBoost: 0.08,
    },
    resolvedDampFactor: 0.22,
    omegaLowThreshold: 0.32,
    topologyBudgetCap: 0.08,
    topologyOmegaGamma: 1.0,
    blindSpotMinCandidates: 4,
});

function clamp(v, min, max) {
    if (!Number.isFinite(v)) return min;
    return Math.min(max, Math.max(min, v));
}

function round(v, d = 4) {
    const f = 10 ** d;
    return Math.round(Number(v || 0) * f) / f;
}

function cleanTagList(tags = []) {
    const out = [];
    const seen = new Set();
    const list = Array.isArray(tags) ? tags : String(tags || '').split(/[,，、;；|\n]/);
    for (const raw of list) {
        const cleaned = String(raw || '').replace(/^#+/, '').replace(/\s+/g, ' ').trim();
        if (!cleaned) continue;
        const key = cleaned.toLowerCase();
        if (!seen.has(key)) {
            seen.add(key);
            out.push(cleaned);
        }
    }
    return out;
}

function tokenizeText(text = '') {
    const lower = String(text || '').toLowerCase();
    const tokens = [];

    for (const match of lower.matchAll(LATIN_WORD)) {
        const tok = match[0];
        if (!STOPWORDS.has(tok)) {
            tokens.push(tok);
        }
    }

    let span = '';
    const flushSpan = () => {
        if (!span) return;
        if (STOPWORDS.has(span)) {
            span = '';
            return;
        }
        const chars = [...span];
        for (let i = 0; i < chars.length - 1; i += 1) {
            const bg = chars[i] + chars[i + 1];
            if (!STOPWORDS.has(bg)) {
                tokens.push(bg);
            }
        }
        if (chars.length <= 2) {
            for (const ch of chars) {
                if (!STOPWORDS.has(ch)) {
                    tokens.push(ch);
                }
            }
        }
        span = '';
    };

    for (const ch of lower) {
        if (HAN_CHAR.test(ch)) {
            span += ch;
        } else {
            flushSpan();
        }
    }
    flushSpan();

    return tokens;
}

function buildRecordSearchableText(rec = {}) {
    const anchorText = Array.isArray(rec.anchors)
        ? rec.anchors.map((a) => (typeof a === 'string' ? a : a?.label || '')).join(' ')
        : '';
    const tagText = Array.isArray(rec.tags) ? rec.tags.join(' ') : '';
    return [
        rec.title || '',
        rec.topicName || rec.topicNameSnapshot || '',
        rec.subject || rec.notebookName || '',
        rec.content || rec.contentMarkdown || '',
        anchorText,
        tagText,
    ].join(' ');
}

function buildBm25Index(records = []) {
    const docFreq = new Map();
    const docTokens = [];
    let totalLen = 0;

    for (const rec of records) {
        const text = typeof rec === 'string' ? rec : buildRecordSearchableText(rec);
        const toks = tokenizeText(text);
        docTokens.push(toks);
        totalLen += toks.length;
        const unique = new Set(toks);
        for (const t of unique) {
            docFreq.set(t, (docFreq.get(t) || 0) + 1);
        }
    }

    const N = Math.max(1, records.length);
    const avgDl = totalLen / N || 1;
    const idfMap = new Map();
    for (const [tok, df] of docFreq.entries()) {
        idfMap.set(tok, Math.log((N - df + 0.5) / (df + 0.5) + 1));
    }

    return { N: records.length, avgDl, docFreq, idfMap, docTokens };
}

function evaluateIdfContentGate(query = '', bm25Index = null, threshold = ENGINE_DEFAULTS.idfGateThreshold) {
    const qTokens = tokenizeText(query);
    if (qTokens.length === 0) {
        return {
            passed: false,
            reason: 'empty-or-stopwords-only',
            queryTokens: [],
            matchedTerms: [],
            maxIdf: 0,
            meanIdf: 0,
        };
    }

    if (!bm25Index || bm25Index.N === 0) {
        return {
            passed: true,
            reason: 'no-corpus-fallback',
            queryTokens: qTokens,
            matchedTerms: qTokens.slice(0, 6).map((token) => ({ token, idf: 1.0 })),
            maxIdf: 1.0,
            meanIdf: 1.0,
        };
    }

    const matched = [];
    let sumIdf = 0;
    let maxIdf = 0;
    for (const tok of new Set(qTokens)) {
        const idf = bm25Index.idfMap.get(tok);
        if (idf !== undefined) {
            matched.push({ token: tok, idf: round(idf, 3) });
            sumIdf += idf;
            if (idf > maxIdf) maxIdf = idf;
        }
    }

    if (matched.length === 0) {
        return {
            passed: false,
            reason: 'no-corpus-content-word-hit',
            queryTokens: qTokens,
            matchedTerms: [],
            maxIdf: 0,
            meanIdf: 0,
        };
    }

    const meanIdf = sumIdf / matched.length;
    // Small corpus scaling: with <6 documents, BM25 IDF ceiling is mathematically < 0.9,
    // so any verified non-stopword corpus content hit passes.
    const smallCorpusPass = bm25Index.N < 6 && matched.length >= 1;
    const passed = smallCorpusPass || maxIdf >= threshold || matched.length >= 2;

    return {
        passed,
        reason: passed ? 'content-words-verified' : 'below-idf-threshold',
        queryTokens: qTokens,
        matchedTerms: matched.sort((a, b) => b.idf - a.idf).slice(0, 8),
        maxIdf: round(maxIdf, 3),
        meanIdf: round(meanIdf, 3),
    };
}

function scoreBm25(query = '', bm25Index) {
    const qTokens = [...new Set(tokenizeText(query))];
    if (!bm25Index || qTokens.length === 0 || !Array.isArray(bm25Index.docTokens)) {
        return new Array(bm25Index?.docTokens?.length || 0).fill(0);
    }

    const k1 = 1.5;
    const b = 0.75;
    const rawScores = bm25Index.docTokens.map((toks) => {
        const dl = toks.length || 1;
        const tfMap = new Map();
        for (const t of toks) tfMap.set(t, (tfMap.get(t) || 0) + 1);
        let score = 0;
        for (const qt of qTokens) {
            const tf = tfMap.get(qt) || 0;
            if (tf === 0) continue;
            const idf = bm25Index.idfMap.get(qt) || 0;
            score += idf * ((tf * (k1 + 1)) / (tf + k1 * (1 - b + (b * dl) / bm25Index.avgDl)));
        }
        return score;
    });

    const maxScore = Math.max(...rawScores, 0);
    if (maxScore <= 0) return rawScores.map(() => 0);
    return rawScores.map((s) => round(s / maxScore, 4));
}

function buildTagCooccurrenceGraph(records = [], cfg = ENGINE_DEFAULTS) {
    const nodes = new Map();
    const ensureNode = (tag, isAnchor = false, strongAnchor = false) => {
        if (!nodes.has(tag)) {
            nodes.set(tag, {
                tag,
                occurrences: 0,
                degree: 0,
                isAnchor: Boolean(isAnchor),
                strongAnchor: Boolean(strongAnchor),
                outEdges: new Map(),
            });
        }
        const node = nodes.get(tag);
        if (isAnchor) node.isAnchor = true;
        if (strongAnchor) node.strongAnchor = true;
        return node;
    };

    for (const rec of records) {
        const anchors = normalizeAnchors(rec.anchors, rec.content || rec.contentMarkdown || '');
        const strongSet = new Set(anchors.filter((a) => a.strong).map((a) => a.label));
        const anchorSet = new Set(anchors.map((a) => a.label));
        const tags = mergeAnchorsIntoTags(cleanTagList(rec.tags || []), anchors);

        for (const t of tags) {
            const node = ensureNode(t, anchorSet.has(t), strongSet.has(t));
            node.occurrences += 1;
        }
        for (let i = 0; i < tags.length; i += 1) {
            for (let j = i + 1; j < tags.length; j += 1) {
                const dist = j - i;
                const distFactor = Math.exp(-cfg.distanceDecay * (dist - 1));
                const anchorBoost = (strongSet.has(tags[i]) || strongSet.has(tags[j])) ? 1.25 : 1.0;
                const src = nodes.get(tags[i]);
                const dst = nodes.get(tags[j]);
                src.outEdges.set(tags[j], (src.outEdges.get(tags[j]) || 0) + cfg.forwardGain * distFactor * anchorBoost);
                dst.outEdges.set(tags[i], (dst.outEdges.get(tags[i]) || 0) + cfg.reverseGain * distFactor * anchorBoost);
            }
        }
    }

    let totalEdges = 0;
    for (const node of nodes.values()) {
        node.degree = node.outEdges.size;
        totalEdges += node.degree;
    }

    return {
        nodes,
        nodeCount: nodes.size,
        edgeCount: totalEdges,
    };
}

function propagateTagMemoWave(query = '', graph, cfg = ENGINE_DEFAULTS) {
    if (!graph || graph.nodeCount === 0) {
        return { seedTags: [], emergentTags: [], energyField: new Map(), hopPaths: new Map() };
    }

    const qLower = String(query || '').toLowerCase();
    const qTokens = new Set(tokenizeText(query));
    const seedEnergy = new Map();

    for (const [tag, node] of graph.nodes.entries()) {
        const tLower = tag.toLowerCase();
        let matchStrength = 0;
        if (qLower.includes(tLower) && tLower.length >= 2) {
            matchStrength = 1.0;
        } else {
            const tagTokens = tokenizeText(tag);
            let overlap = 0;
            for (const tt of tagTokens) {
                if (qTokens.has(tt)) overlap += 1;
            }
            if (overlap > 0 && tagTokens.length > 0) {
                matchStrength = clamp((overlap / tagTokens.length) * 0.85, 0.25, 0.92);
            }
        }
        if (matchStrength > 0) {
            const anchorMultiplier = node.strongAnchor ? 1.25 : (node.isAnchor ? 1.1 : 1.0);
            seedEnergy.set(tag, clamp(matchStrength * anchorMultiplier, 0.2, 1.35));
        }
    }

    if (seedEnergy.size === 0) {
        return { seedTags: [], emergentTags: [], energyField: new Map(), hopPaths: new Map() };
    }

    const totalEnergy = new Map(seedEnergy);
    const hopPaths = new Map();
    for (const seed of seedEnergy.keys()) {
        hopPaths.set(seed, { hops: 0, path: [seed] });
    }

    let frontier = new Map(seedEnergy);
    const maxHops = clamp(cfg.maxSafeHops || 4, 1, 5);

    for (let hop = 1; hop <= maxHops; hop += 1) {
        const nextFrontier = new Map();
        const hopDecay = Math.pow(1 - cfg.baseDecay, hop);

        for (const [srcTag, srcPower] of frontier.entries()) {
            const srcNode = graph.nodes.get(srcTag);
            if (!srcNode || srcPower < cfg.firingThreshold) continue;
            const srcPath = hopPaths.get(srcTag)?.path || [srcTag];

            for (const [dstTag, edgeWeight] of srcNode.outEdges.entries()) {
                if (seedEnergy.has(dstTag)) continue;
                const dstNode = graph.nodes.get(dstTag);
                if (!dstNode) continue;

                const hubPenalty = clamp(
                    1 / Math.pow(Math.max(1, dstNode.degree), cfg.hubPenaltyExponent),
                    cfg.hubPenaltyFloor,
                    cfg.hubPenaltyCeiling,
                );
                const transferred = srcPower * Math.min(1.5, edgeWeight) * hopDecay * hubPenalty;
                if (transferred >= cfg.firingThreshold) {
                    const prevNext = nextFrontier.get(dstTag) || 0;
                    nextFrontier.set(dstTag, prevNext + transferred);
                    const prevTotal = totalEnergy.get(dstTag) || 0;
                    totalEnergy.set(dstTag, prevTotal + transferred);
                    if (!hopPaths.has(dstTag)) {
                        hopPaths.set(dstTag, {
                            hops: hop,
                            path: [...srcPath, dstTag],
                        });
                    }
                }
            }
        }

        if (nextFrontier.size === 0) break;
        frontier = nextFrontier;
    }

    const maxE = Math.max(...totalEnergy.values(), 1);
    const normalized = new Map();
    for (const [tag, val] of totalEnergy.entries()) {
        normalized.set(tag, round(val / maxE, 4));
    }

    const seedTags = [...seedEnergy.keys()];
    const emergentTags = [...normalized.entries()]
        .filter(([tag]) => !seedEnergy.has(tag))
        .sort((a, b) => b[1] - a[1])
        .slice(0, cfg.maxEmergentNodes)
        .map(([tag, energy]) => ({
            tag,
            energy,
            hops: hopPaths.get(tag)?.hops || 1,
            path: hopPaths.get(tag)?.path || [tag],
        }));

    return {
        seedTags,
        emergentTags,
        energyField: normalized,
        hopPaths,
    };
}

function computeItemWaveEnergy(itemTags = [], energyField = new Map(), hopPaths = new Map()) {
    if (!energyField || energyField.size === 0 || !Array.isArray(itemTags) || itemTags.length === 0) {
        return { waveEnergy: 0, activatedTags: [], hopTraces: [] };
    }
    let sum = 0;
    let maxHit = 0;
    const activatedTags = [];
    const hopTraces = [];

    for (const tag of itemTags) {
        const e = energyField.get(tag) || 0;
        if (e > 0) {
            sum += e;
            if (e > maxHit) maxHit = e;
            const pathInfo = hopPaths.get(tag);
            activatedTags.push({
                tag,
                energy: round(e, 3),
                hops: pathInfo ? pathInfo.hops : 0,
            });
            if (pathInfo && pathInfo.hops > 0) {
                hopTraces.push(pathInfo.path.join(' → '));
            }
        }
    }

    if (activatedTags.length === 0) {
        return { waveEnergy: 0, activatedTags: [], hopTraces: [] };
    }

    const meanHit = sum / activatedTags.length;
    const waveEnergy = round(clamp(maxHit * 0.65 + meanHit * 0.35, 0, 1), 4);
    activatedTags.sort((a, b) => b.energy - a.energy);
    return {
        waveEnergy,
        activatedTags: activatedTags.slice(0, 6),
        hopTraces: [...new Set(hopTraces)].slice(0, 3),
    };
}

/**
 * Compute direct associative anchor pull from [@概念] (1.0) and [@!核心概念] (1.8).
 */
function computeAnchorPull(query = '', anchors = []) {
    if (!Array.isArray(anchors) || anchors.length === 0) {
        return { anchorScore: 0, matchedAnchors: [] };
    }
    const qLower = String(query || '').toLowerCase();
    const qTokens = new Set(tokenizeText(query));
    let weightedSum = 0;
    let maxPull = 0;
    const matchedAnchors = [];

    for (const anchor of anchors) {
        const label = typeof anchor === 'string' ? anchor : anchor?.label;
        if (!label) continue;
        const strong = Boolean(anchor?.strong);
        const weight = Number(anchor?.weight || (strong ? 1.8 : 1.0));
        const lower = label.toLowerCase();
        let match = 0;
        if (qLower.includes(lower) && lower.length >= 2) {
            match = 1.0;
        } else {
            const aTokens = tokenizeText(label);
            let hits = 0;
            for (const tok of aTokens) {
                if (qTokens.has(tok)) hits += 1;
            }
            if (hits > 0 && aTokens.length > 0) {
                match = (hits / aTokens.length) * 0.85;
            }
        }
        if (match > 0) {
            const pull = clamp((match * weight) / 1.8, 0, 1);
            weightedSum += pull;
            if (pull > maxPull) maxPull = pull;
            matchedAnchors.push({ label, strong, pull: round(pull, 3) });
        }
    }

    if (matchedAnchors.length === 0) {
        return { anchorScore: 0, matchedAnchors: [] };
    }
    const meanPull = weightedSum / matchedAnchors.length;
    matchedAnchors.sort((a, b) => b.pull - a.pull);
    return {
        anchorScore: round(clamp(maxPull * 0.72 + meanPull * 0.28, 0, 1), 4),
        matchedAnchors: matchedAnchors.slice(0, 5),
    };
}

/**
 * RiverMemo V5-inspired observability metric (Omega in [0, 1]):
 * High omega = sharp, grounded wave signal; low omega = diffuse/sparse noise -> damp TagWave.
 */
function computeOmegaObservability(wave = {}, bm25Scores = []) {
    const seedCount = Array.isArray(wave.seedTags) ? wave.seedTags.length : 0;
    const emergentCount = Array.isArray(wave.emergentTags) ? wave.emergentTags.length : 0;
    const topEmergent = emergentCount > 0 ? Number(wave.emergentTags[0]?.energy || 0) : 0;
    const meanEmergent = emergentCount > 0
        ? wave.emergentTags.reduce((acc, item) => acc + Number(item.energy || 0), 0) / emergentCount
        : 0;

    const seedSignal = clamp(seedCount / 2.5, 0, 1);
    const concentration = emergentCount > 0
        ? clamp((topEmergent - meanEmergent) * 1.8 + topEmergent * 0.45, 0, 1)
        : (seedCount > 0 ? 0.65 : 0);
    const maxBm25 = bm25Scores.length > 0 ? Math.max(...bm25Scores) : 0;

    const omega = round(clamp(seedSignal * 0.5 + concentration * 0.35 + maxBm25 * 0.15, 0, 1), 3);
    const state = omega >= 0.55 ? 'clear' : (omega >= ENGINE_DEFAULTS.omegaLowThreshold ? 'sparse' : 'collapsed');
    return {
        omega,
        state,
        seedCount,
        emergentCount,
    };
}

function estimateFsrsRetrievability(card = null, nowMs = Date.now()) {
    if (!card || typeof card !== 'object') return null;
    if (Number.isFinite(Number(card.retrievability))) {
        return clamp(Number(card.retrievability), 0, 1);
    }
    const stability = Math.max(0.1, Number(card.stability || 1));
    const lastReview = Number(card.lastReviewAt || card.updatedAt || card.createdAt || nowMs);
    const elapsedDays = Math.max(0, (nowMs - lastReview) / (24 * 60 * 60 * 1000));
    // FSRS-4.5 power-law forgetting curve: R(t, S) = (1 + (19/81) * t / S)^(-0.5)
    return clamp(Math.pow(1 + (19 / 81) * (elapsedDays / stability), -0.5), 0, 1);
}

function hasCalibrationBlindspot(card = null) {
    if (!card || typeof card !== 'object') return false;
    if (card.calibrationBlindspot === true || Number(card.confidentWrongCount || 0) > 0) {
        return true;
    }
    // Live FSRS cards store confidence entries in `card.confidenceLog` (`high` | `mid` | `low`),
    // where rating <= 2 (Again/Hard) means the answer was missed despite high confidence.
    const logs = [
        ...(Array.isArray(card.confidenceLog) ? card.confidenceLog : []),
        ...(Array.isArray(card.reviewHistory) ? card.reviewHistory : []),
    ];
    return logs.slice(-8).some((entry) => (
        entry
        && (entry.confidence === 'high' || entry.confidence === 'sure')
        && (entry.correct === false || (Number.isFinite(Number(entry.rating)) && Number(entry.rating) <= 2))
    ));
}

function collectConceptKeysForRecord(record = {}) {
    const keys = new Set();
    for (const tag of Array.isArray(record.tags) ? record.tags : []) {
        const k = String(tag || '').trim().toLowerCase();
        if (k.length >= 2) keys.add(k);
    }
    for (const anchor of Array.isArray(record.anchors) ? record.anchors : []) {
        const k = String(anchor?.label || '').trim().toLowerCase();
        if (k.length >= 2) keys.add(k);
    }
    if (record.conceptLabel) {
        const k = String(record.conceptLabel).trim().toLowerCase();
        if (k.length >= 2) keys.add(k);
    }
    return keys;
}

/**
 * Bi-Temporal + FSRS + Education Mastery & Calibration-Blindspot signal in [0, 1] + multiplier.
 * Prioritizes active misconceptions, weak concepts, and "high-confidence wrong" calibration blindspots,
 * while gently damping misconceptions whose linked FSRS cards are already stably mastered.
 */
function computeTemporalFsrsSignal(record = {}, fsrsCardMap = new Map(), options = {}) {
    const nowMs = Number(options.nowMs || Date.now());
    const hasGrowthIntent = Boolean(options.hasGrowthIntent);
    const fsrsConceptIndex = options.fsrsConceptIndex instanceof Map ? options.fsrsConceptIndex : null;
    const conceptMasteryMap = options.conceptMasteryMap instanceof Map ? options.conceptMasteryMap : null;
    const lifecycle = normalizeLifecycle(record.lifecycle, record.createdAt);
    const kind = inferMemoryKind(record);

    if (lifecycle.status === 'superseded' || lifecycle.status === 'archived') {
        return {
            excluded: options.includeArchived !== true,
            score: 0.1,
            multiplier: 0.35,
            fsrsUrgency: 0,
            calibrationBlindspot: false,
            masteryGapBoost: 0,
            retrievability: null,
            lifecycleStatus: lifecycle.status,
            reason: lifecycle.status,
        };
    }

    if (lifecycle.status === 'resolved') {
        if (hasGrowthIntent) {
            return {
                excluded: false,
                score: 0.88,
                multiplier: 1.05,
                fsrsUrgency: 0,
                calibrationBlindspot: false,
                masteryGapBoost: 0,
                retrievability: 1,
                lifecycleStatus: 'resolved',
                reason: 'growth-history-recalled',
            };
        }
        return {
            excluded: false,
            score: 0.15,
            multiplier: ENGINE_DEFAULTS.resolvedDampFactor,
            fsrsUrgency: 0,
            calibrationBlindspot: false,
            masteryGapBoost: 0,
            retrievability: 1,
            lifecycleStatus: 'resolved',
            reason: 'resolved-damped',
        };
    }

    // Active memory: freshness curve + misconception boost + linked FSRS forgetting urgency
    const ts = Number(record.updatedAt || record.createdAt || nowMs);
    const ageDays = Math.max(0, (nowMs - ts) / (24 * 60 * 60 * 1000));
    const recency = clamp(0.35 + 0.65 * Math.exp(-ageDays / 45), 0.35, 1.0);
    const kindBonus = kind === 'misconception'
        ? 0.22
        : (kind === 'preference' ? 0.15 : (kind === 'insight' ? 0.12 : 0));

    let lowestR = null;
    let fsrsUrgency = 0;
    let calibrationBlindspot = false;
    let lowestMastery = null;
    const cardIds = Array.isArray(record.links?.fsrsCardIds) ? record.links.fsrsCardIds : [];
    const linkedCards = [];
    const seenCardIds = new Set();
    const pushCard = (card) => {
        if (!card || typeof card !== 'object') return;
        const cid = String(card.id || '');
        if (cid && seenCardIds.has(cid)) return;
        if (cid) seenCardIds.add(cid);
        linkedCards.push(card);
    };

    for (const cid of cardIds) {
        if (fsrsCardMap.has(cid)) {
            pushCard(fsrsCardMap.get(cid));
        }
    }
    if (record.cardRef) {
        pushCard(record.cardRef);
    }

    // Implicit concept-label linkage: connect study logs with FSRS cards & mastery automatically
    const conceptKeys = collectConceptKeysForRecord(record);
    if (fsrsConceptIndex && conceptKeys.size > 0) {
        for (const key of conceptKeys) {
            const matchedCards = fsrsConceptIndex.get(key);
            if (Array.isArray(matchedCards)) {
                for (const card of matchedCards) pushCard(card);
            }
        }
    }
    if (conceptMasteryMap && conceptKeys.size > 0) {
        for (const key of conceptKeys) {
            const masteryVal = conceptMasteryMap.get(key);
            if (Number.isFinite(masteryVal)) {
                lowestMastery = lowestMastery === null ? masteryVal : Math.min(lowestMastery, masteryVal);
            }
        }
    }

    let allStablyMastered = linkedCards.length > 0;
    for (const card of linkedCards) {
        const r = estimateFsrsRetrievability(card, nowMs);
        if (r !== null && (lowestR === null || r < lowestR)) {
            lowestR = r;
        }
        const isDue = Number(card.dueAt || 0) > 0 && Number(card.dueAt) <= nowMs;
        if (isDue) {
            fsrsUrgency = Math.max(fsrsUrgency, 0.35);
        } else if (r !== null && r < 0.75) {
            fsrsUrgency = Math.max(fsrsUrgency, clamp((0.75 - r) * 0.6, 0.08, 0.32));
        }
        if (hasCalibrationBlindspot(card)) {
            calibrationBlindspot = true;
        }
        if (Number(card.lapses || 0) >= 2) {
            fsrsUrgency = Math.max(fsrsUrgency, 0.24);
        }
        const stablyMastered = Number(card.stability || 0) >= 21
            && Number(card.lapses || 0) === 0
            && !isDue
            && (r === null || r >= 0.9)
            && !hasCalibrationBlindspot(card);
        if (!stablyMastered) {
            allStablyMastered = false;
        }
    }

    // Education-native boosts: "confident but wrong" calibration blindspots & weak concept mastery
    const calibrationBoost = calibrationBlindspot ? 0.22 : 0;
    const masteryGapBoost = (lowestMastery !== null && lowestMastery < 0.6)
        ? clamp((0.6 - lowestMastery) * 0.28, 0, 0.17)
        : 0;

    const recallHits = Math.max(0, Number(record.recallCount || record.hitCount || 0));
    let multiplier = 1.0;
    let lifecycleAdjustment = 'normal';
    if (calibrationBlindspot) {
        multiplier = 1.12;
    } else if (allStablyMastered && kind === 'misconception' && !hasGrowthIntent) {
        multiplier = 0.75;
    }

    // DeepStudent-inspired lifecycle health: 90-day inactivity downweight + search-hit rehabilitation
    if (ageDays > 90 && recallHits < 2 && !calibrationBlindspot && fsrsUrgency === 0 && !hasGrowthIntent) {
        multiplier = round(multiplier * 0.65, 4);
        lifecycleAdjustment = 'stale-90d-downweight';
    } else if (recallHits >= 5) {
        multiplier = round(clamp(multiplier * 1.18, 0.2, 1.32), 4);
        lifecycleAdjustment = 'hit-rehabilitated';
    }

    const score = round(clamp(recency * 0.55 + kindBonus + fsrsUrgency + calibrationBoost + masteryGapBoost, 0, 1), 4);
    const reason = calibrationBlindspot
        ? 'calibration-blindspot'
        : (fsrsUrgency > 0
            ? 'fsrs-forgetting-urgency'
            : (masteryGapBoost > 0
                ? 'weak-concept-mastery'
                : (lifecycleAdjustment === 'stale-90d-downweight'
                    ? 'stale-90d-downweight'
                    : (lifecycleAdjustment === 'hit-rehabilitated'
                        ? 'hit-rehabilitated'
                        : (kind === 'misconception' ? 'active-misconception' : 'active-recency')))));

    return {
        excluded: false,
        score,
        multiplier,
        recallHits,
        lifecycleAdjustment,
        fsrsUrgency: round(fsrsUrgency, 3),
        calibrationBlindspot,
        masteryGapBoost: round(masteryGapBoost, 3),
        retrievability: lowestR !== null ? round(lowestR, 3) : null,
        lifecycleStatus: 'active',
        reason,
    };
}

function computeScopeBoost(scope = 'agent') {
    if (scope === 'topic') return 1.0;
    if (scope === 'agent') return 0.68;
    if (scope === 'fsrs_card') return 0.55;
    if (scope === 'public') return 0.45;
    return 0.5;
}

function hashText(text = '') {
    return crypto.createHash('sha256').update(String(text || ''), 'utf8').digest('hex').slice(0, 24);
}

/**
 * Optional, disabled-by-default semantic boost with SHA-256 disk cache.
 * Never blocks or fails core zero-embedding recall.
 */
async function applyOptionalSemanticBoost({ settings, query, candidates, dataRoot }) {
    const policy = settings?.studyLogPolicy || {};
    if (policy.enableOptionalSemanticBoost !== true || !Array.isArray(candidates) || candidates.length === 0) {
        return { candidates, usedSemanticBoost: false, boostSource: 'none' };
    }

    const shortlisted = candidates.slice(0, 20);
    const cachePath = dataRoot ? path.join(dataRoot, 'StudyMemory', 'embedding-cache.json') : '';
    let cache = {};
    if (cachePath) {
        cache = await fs.readJson(cachePath).catch(() => ({}));
        if (!cache || typeof cache !== 'object' || Array.isArray(cache)) cache = {};
    }

    let boosted = shortlisted;
    let boostSource = 'none';

    try {
        const modelKey = String(settings?.kbEmbeddingModel || 'default');
        const missingTexts = [];
        const missingKeys = [];
        const itemKeys = shortlisted.map((item) => `${modelKey}:${hashText(item.text || item.content || '')}`);
        const queryKey = `${modelKey}:${hashText(query)}`;

        if (!Array.isArray(cache[queryKey])) {
            missingKeys.push(queryKey);
            missingTexts.push(query);
        }
        shortlisted.forEach((item, idx) => {
            const key = itemKeys[idx];
            if (!Array.isArray(cache[key])) {
                missingKeys.push(key);
                missingTexts.push(String(item.text || item.content || '').slice(0, 1200));
            }
        });

        if (missingTexts.length > 0) {
            const vectors = await requestEmbeddings(settings, missingTexts);
            missingKeys.forEach((k, idx) => {
                if (Array.isArray(vectors?.[idx])) {
                    cache[k] = vectors[idx];
                }
            });
            if (cachePath) {
                const keys = Object.keys(cache);
                if (keys.length > 600) {
                    keys.slice(0, keys.length - 600).forEach((oldKey) => delete cache[oldKey]);
                }
                await fs.ensureDir(path.dirname(cachePath));
                await fs.writeJson(cachePath, cache).catch(() => {});
            }
        }

        const qVec = cache[queryKey];
        if (Array.isArray(qVec)) {
            boosted = shortlisted.map((item, idx) => {
                const vec = cache[itemKeys[idx]];
                const sim = Array.isArray(vec) ? clamp(cosineSimilarity(qVec, vec), 0, 1) : 0;
                const combined = round(item.score * 0.72 + sim * 0.28, 4);
                return {
                    ...item,
                    score: combined,
                    scoreSource: 'cognitive-v2+embedding-cache',
                    breakdown: {
                        ...(item.breakdown || {}),
                        semanticBoost: round(sim, 3),
                    },
                };
            });
            boostSource = 'embedding-cache';
        }
    } catch (_error) {
        // Silent fallback to zero-embedding scores.
    }

    const rerankConfig = resolveRerankConfig(settings);
    if (rerankConfig.useRerank === true && policy.enableOptionalRerank === true) {
        try {
            const reranked = await requestRerank(
                settings,
                query,
                boosted.map((item) => String(item.text || item.content || '').slice(0, 1000))
            );
            const rMap = new Map();
            (reranked || []).forEach((r) => rMap.set(r.index, clamp(Number(r.relevanceScore || 0), 0, 1)));
            boosted = boosted.map((item, idx) => {
                if (!rMap.has(idx)) return item;
                const rScore = rMap.get(idx);
                return {
                    ...item,
                    score: round(item.score * 0.65 + rScore * 0.35, 4),
                    scoreSource: 'cognitive-v2+rerank',
                    breakdown: {
                        ...(item.breakdown || {}),
                        rerankBoost: round(rScore, 3),
                    },
                };
            });
            boostSource = boostSource === 'embedding-cache' ? 'embedding-cache+rerank' : 'rerank';
        } catch (_error) {
            // Silent fallback.
        }
    }

    boosted.sort((a, b) => b.score - a.score);
    const tail = candidates.slice(20);
    return {
        candidates: [...boosted, ...tail],
        usedSemanticBoost: boostSource !== 'none',
        boostSource,
    };
}

/**
 * Core zero-embedding-first five-signal cognitive recall engine.
 */
async function runCognitiveRecall(options = {}) {
    const query = String(options.query || '').trim();
    const records = Array.isArray(options.records) ? options.records : [];
    const topK = Math.max(1, Number(options.topK || 5));
    const minScore = Number.isFinite(Number(options.minScore)) ? Number(options.minScore) : 0.08;
    const nowMs = Number(options.nowMs || Date.now());
    const bypassGate = options.bypassGate === true;
    const includeArchived = options.includeArchived === true;
    const mode = String(options.mode || 'hybrid').toLowerCase(); // 'hybrid' | 'bm25' | 'regex' | 'tag'
    const kindFilter = String(options.kind || '').trim().toLowerCase();
    const statusFilter = String(options.status || '').trim().toLowerCase();
    const fsrsCards = Array.isArray(options.fsrsCards) ? options.fsrsCards : [];
    const concepts = Array.isArray(options.concepts) ? options.concepts : [];

    const fsrsCardMap = new Map();
    const fsrsConceptIndex = new Map();
    for (const c of fsrsCards) {
        if (c?.id) fsrsCardMap.set(String(c.id), c);
        const labelKey = String(c?.conceptLabel || '').trim().toLowerCase();
        if (labelKey.length >= 2) {
            if (!fsrsConceptIndex.has(labelKey)) fsrsConceptIndex.set(labelKey, []);
            fsrsConceptIndex.get(labelKey).push(c);
        }
        for (const mTag of Array.isArray(c?.misconceptionTags) ? c.misconceptionTags : []) {
            const tagKey = String(mTag || '').trim().toLowerCase();
            if (tagKey.length >= 2) {
                if (!fsrsConceptIndex.has(tagKey)) fsrsConceptIndex.set(tagKey, []);
                fsrsConceptIndex.get(tagKey).push(c);
            }
        }
    }

    const conceptMasteryMap = new Map();
    for (const concept of concepts) {
        const labelKey = String(concept?.label || concept?.name || concept?.conceptLabel || '').trim().toLowerCase();
        const mastery = Number(concept?.mastery);
        if (labelKey.length >= 2 && Number.isFinite(mastery)) {
            conceptMasteryMap.set(labelKey, clamp(mastery, 0, 1));
        }
    }

    if (!query || records.length === 0) {
        return {
            injected: false,
            hits: [],
            idfGate: { passed: false, reason: !query ? 'empty-query' : 'empty-corpus', queryTokens: [], matchedTerms: [], maxIdf: 0, meanIdf: 0 },
            omega: { omega: 0, state: 'collapsed', seedCount: 0, emergentCount: 0 },
            wave: { seedTags: [], emergentTags: [] },
            graphStats: { nodeCount: 0, edgeCount: 0, recordCount: records.length },
            boostSource: 'none',
        };
    }

    const enrichedRecords = records.map((rec) => {
        const anchors = normalizeAnchors(rec.anchors, rec.content || rec.contentMarkdown || '');
        const mergedTags = mergeAnchorsIntoTags(cleanTagList(rec.tags || []), anchors);
        const memoryKind = inferMemoryKind(rec);
        const lifecycle = normalizeLifecycle(rec.lifecycle, rec.createdAt);
        return {
            ...rec,
            anchors,
            tags: mergedTags,
            memoryKind,
            lifecycle,
            text: buildRecordSearchableText({ ...rec, anchors, tags: mergedTags }),
        };
    });

    const filteredRecords = enrichedRecords.filter((rec) => {
        if (kindFilter && rec.memoryKind !== kindFilter) return false;
        if (statusFilter && rec.lifecycle.status !== statusFilter) return false;
        if (!includeArchived && (rec.lifecycle.status === 'superseded' || rec.lifecycle.status === 'archived')) {
            return false;
        }
        return true;
    });

    if (filteredRecords.length === 0) {
        return {
            injected: false,
            hits: [],
            idfGate: { passed: false, reason: 'filtered-empty', queryTokens: tokenizeText(query), matchedTerms: [], maxIdf: 0, meanIdf: 0 },
            omega: { omega: 0, state: 'collapsed', seedCount: 0, emergentCount: 0 },
            wave: { seedTags: [], emergentTags: [] },
            graphStats: { nodeCount: 0, edgeCount: 0, recordCount: 0 },
            boostSource: 'none',
        };
    }

    // Regex exact search mode (DailyNoteSearcher-style)
    if (mode === 'regex') {
        let re = null;
        try {
            re = new RegExp(query, 'i');
        } catch (_err) {
            re = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
        }
        const regexHits = filteredRecords
            .filter((rec) => re.test(rec.text))
            .map((rec) => ({
                ...rec,
                score: 0.95,
                scoreSource: 'regex-exact',
                breakdown: {
                    bm25: 0,
                    tagWave: 0,
                    anchorPull: 0,
                    temporalFsrs: 0.5,
                    scopeBoost: computeScopeBoost(rec.scope),
                    omega: 1,
                    activatedTags: [],
                    hopTraces: [],
                    matchedAnchors: [],
                    lifecycleStatus: rec.lifecycle.status,
                    memoryKind: rec.memoryKind,
                    fsrsUrgency: 0,
                    retrievability: null,
                },
            }))
            .slice(0, topK);

        return {
            injected: regexHits.length > 0,
            hits: regexHits,
            idfGate: { passed: true, reason: 'regex-mode', queryTokens: [query], matchedTerms: [{ token: query, idf: 1 }], maxIdf: 1, meanIdf: 1 },
            omega: { omega: 1, state: 'clear', seedCount: 0, emergentCount: 0 },
            wave: { seedTags: [], emergentTags: [] },
            graphStats: { nodeCount: 0, edgeCount: 0, recordCount: filteredRecords.length },
            boostSource: 'none',
        };
    }

    const bm25Index = buildBm25Index(filteredRecords);
    const idfGate = evaluateIdfContentGate(query, bm25Index);
    const graph = buildTagCooccurrenceGraph(filteredRecords);

    if (!bypassGate && !idfGate.passed) {
        return {
            injected: false,
            hits: [],
            idfGate,
            omega: { omega: 0, state: 'collapsed', seedCount: 0, emergentCount: 0 },
            wave: { seedTags: [], emergentTags: [] },
            graphStats: { nodeCount: graph.nodeCount, edgeCount: graph.edgeCount, recordCount: filteredRecords.length },
            boostSource: 'none',
        };
    }

    const bm25Scores = scoreBm25(query, bm25Index);
    const wave = propagateTagMemoWave(query, graph);
    const omega = computeOmegaObservability(wave, bm25Scores);
    const hasGrowthIntent = GROWTH_INTENT_REGEX.test(query);

    // Dynamic Omega weight modulation (RiverMemo V5 principle):
    // When wave observability is collapsed, reduce TagWave reliance & rely on BM25 + Anchors.
    const baseW = ENGINE_DEFAULTS.weights;
    const waveWeight = mode === 'bm25'
        ? 0
        : (mode === 'tag'
            ? 0.56
            : (omega.state === 'collapsed' ? baseW.tagWave * 0.35 : baseW.tagWave));
    const bm25Weight = mode === 'bm25'
        ? 0.62
        : (mode === 'tag' ? 0.12 : baseW.bm25 + (baseW.tagWave - waveWeight) * 0.65);
    const anchorWeight = baseW.anchorPull + (baseW.tagWave - waveWeight) * 0.35;

    const scoredCandidates = [];
    for (let idx = 0; idx < filteredRecords.length; idx += 1) {
        const rec = filteredRecords[idx];
        const bm25 = bm25Scores[idx] || 0;
        const waveRes = computeItemWaveEnergy(rec.tags, wave.energyField, wave.hopPaths);
        const anchorRes = computeAnchorPull(query, rec.anchors);
        const temporal = computeTemporalFsrsSignal(rec, fsrsCardMap, {
            nowMs,
            hasGrowthIntent,
            includeArchived,
            fsrsConceptIndex,
            conceptMasteryMap,
        });
        if (temporal.excluded) continue;

        // Require at least one lexical/tag/anchor relevance signal (never inject purely because of recency/scope)
        const directRelevance = bm25 + waveRes.waveEnergy + anchorRes.anchorScore;
        if (directRelevance <= 0.001) {
            continue;
        }

        const scopeBoost = computeScopeBoost(rec.scope);
        const baseLinear = (
            bm25Weight * bm25
            + anchorWeight * anchorRes.anchorScore
            + baseW.temporalFsrs * temporal.score
            + baseW.scopeBoost * scopeBoost
        );
        // RiverMemo Topology V3 bounded complementary budget:
        // Separates direct lexical/anchor/FSRS base relevance B from bounded topology reward (P + G <= C_T)
        // so high-degree tags can never hijack recall rankings while preserving true multi-hop association.
        const hasMultiHopPath = Array.isArray(waveRes.hopTraces) && waveRes.hopTraces.some((t) => String(t).includes('→'));
        const topo = computeTopologyV3Score({
            baseScore: mode === 'tag' ? Math.max(baseLinear, waveRes.waveEnergy * 0.72) : baseLinear,
            pathEnergy: hasMultiHopPath ? waveRes.waveEnergy : 0,
            graphEnergy: waveRes.waveEnergy,
            hop1Proxy: waveRes.activatedTags?.length ? Math.min(1, waveRes.waveEnergy * 0.65) : 0,
            omega: omega.omega,
            budgetCap: mode === 'bm25' ? 0 : ENGINE_DEFAULTS.topologyBudgetCap,
            gamma: ENGINE_DEFAULTS.topologyOmegaGamma,
        });
        const finalScore = round(clamp(topo.finalScore * temporal.multiplier, 0, 1.25), 4);
        if (finalScore < minScore) continue;

        scoredCandidates.push({
            ...rec,
            score: finalScore,
            scoreSource: 'cognitive-v3-topology',
            breakdown: {
                bm25: round(bm25, 3),
                tagWave: round(waveRes.waveEnergy, 3),
                anchorPull: round(anchorRes.anchorScore, 3),
                temporalFsrs: round(temporal.score, 3),
                scopeBoost: round(scopeBoost, 3),
                topologyBase: topo.baseScore,
                topologyPathBonus: topo.pathBonus,
                topologyGraphBonus: topo.graphBonus,
                topologyBudgetUsed: topo.topologyTotal,
                topologyBudgetCap: mode === 'bm25' ? 0 : ENGINE_DEFAULTS.topologyBudgetCap,
                omega: omega.omega,
                omegaState: omega.state,
                activatedTags: waveRes.activatedTags,
                hopTraces: waveRes.hopTraces,
                matchedAnchors: anchorRes.matchedAnchors,
                lifecycleStatus: temporal.lifecycleStatus,
                lifecycleReason: temporal.reason,
                memoryKind: rec.memoryKind,
                fsrsUrgency: temporal.fsrsUrgency,
                calibrationBlindspot: Boolean(temporal.calibrationBlindspot),
                masteryGapBoost: temporal.masteryGapBoost || 0,
                retrievability: temporal.retrievability,
                blindSpotCapture: false,
                uniqueExposureBits: 0,
            },
        });
    }

    scoredCandidates.sort((a, b) => b.score - a.score);

    const semanticResult = await applyOptionalSemanticBoost({
        settings: options.settings || {},
        query,
        candidates: scoredCandidates,
        dataRoot: options.dataRoot || '',
    });

    const blindSpotOrdered = mode === 'hybrid'
        ? applyStar3BlindSpotPromotion(semanticResult.candidates, topK)
        : semanticResult.candidates;

    const hits = attachMisconceptionEvolutionChains(
        blindSpotOrdered.slice(0, topK),
        enrichedRecords,
    );

    return {
        injected: hits.length > 0,
        hits,
        idfGate,
        omega,
        wave: {
            seedTags: wave.seedTags,
            emergentTags: wave.emergentTags.slice(0, 12),
        },
        graphStats: {
            nodeCount: graph.nodeCount,
            edgeCount: graph.edgeCount,
            recordCount: filteredRecords.length,
        },
        boostSource: semanticResult.boostSource,
    };
}

/**
 * Build interactive Neural Memory Graph snapshot for Canvas visualization.
 * Nodes: memory entries (circle) + core concept/anchor hubs (diamond).
 * Edges: memory<->concept membership + TagWave co-occurrence edges.
 */
/**
 * RiverMemo Topology V3 bounded complementary topology budget equation:
 *   S = clip_[0,1](B + P + G),  P + G <= C_T
 *   G = min(C_T * [1 - (1 - g/C_T)(1 - t/C_T)], max(0, C_T - P))
 * Guarantees bounded topology contribution, idempotency, and candidate-addition invariance.
 */
function computeTopologyV3Score({
    baseScore = 0,
    pathEnergy = 0,
    graphEnergy = 0,
    hop1Proxy = 0,
    omega = 1,
    budgetCap = ENGINE_DEFAULTS.topologyBudgetCap,
    gamma = ENGINE_DEFAULTS.topologyOmegaGamma,
} = {}) {
    const B = clamp(Number(baseScore) || 0, 0, 1);
    const CT = Math.max(0, Number(budgetCap) || 0);
    if (CT <= 0) {
        return {
            baseScore: round(B, 4),
            pathBonus: 0,
            graphBonus: 0,
            topologyTotal: 0,
            finalScore: round(B, 4),
        };
    }
    const w = Math.pow(clamp(Number(omega) || 0, 0, 1), Math.max(0.1, Number(gamma) || 1));
    const P = Math.min(CT, Math.max(0, Number(pathEnergy) || 0) * w * CT);
    const rem = Math.max(0, CT - P);
    const g = Math.min(Math.max(0, Number(graphEnergy) || 0) * w * CT, rem);
    const t = CT * clamp(Number(hop1Proxy) || 0, 0, 1);
    const gNorm = clamp(g / CT, 0, 1);
    const tNorm = clamp(t / CT, 0, 1);
    const G = Math.min(CT * (1 - (1 - gNorm) * (1 - tNorm)), rem);
    const finalScore = clamp(B + P + G, 0, 1);
    return {
        baseScore: round(B, 4),
        pathBonus: round(P, 4),
        graphBonus: round(G, 4),
        topologyTotal: round(P + G, 4),
        finalScore: round(finalScore, 4),
    };
}

/**
 * MetaThinking V3 Star-3 Blind-Spot Capture (parameter-free 3-bit 8-quantile self-information index).
 * Computes quantile cuts, half-width tau_d = (Q75 - Q25) / 8, bin masses, and 3-bit bin codes per dimension.
 */
function buildExposureIndex3(matrix, nItems, dim) {
    if (!matrix || !Number.isInteger(nItems) || nItems < 4 || !Number.isInteger(dim) || dim <= 0) {
        return null;
    }
    if (matrix.length < nItems * dim) return null;

    const cuts = new Float32Array(7 * dim);
    const tau = new Float32Array(dim);
    const binMass = new Float32Array(8 * dim);
    const codes = new Uint8Array(nItems * dim);
    const col = new Float32Array(nItems);
    const binCounts = new Int32Array(8);
    const invN = 1 / nItems;

    for (let d = 0; d < dim; d += 1) {
        for (let i = 0; i < nItems; i += 1) {
            const v = matrix[i * dim + d];
            col[i] = Number.isFinite(v) ? v : 0;
        }
        col.sort();
        for (let j = 1; j <= 7; j += 1) {
            const pos = (j / 8) * (nItems - 1);
            const lo = Math.floor(pos);
            const hi = Math.ceil(pos);
            const frac = pos - lo;
            cuts[(j - 1) * dim + d] = lo === hi ? col[lo] : (col[lo] * (1 - frac) + col[hi] * frac);
        }
        // Parameter-free half-width tau_d = (Q75 - Q25) / 8 = (cuts[5] - cuts[1]) / 8
        tau[d] = Math.max(1e-6, (cuts[5 * dim + d] - cuts[1 * dim + d]) / 8);

        binCounts.fill(0);
        for (let i = 0; i < nItems; i += 1) {
            const rawV = matrix[i * dim + d];
            const v = Number.isFinite(rawV) ? rawV : 0;
            let b = 0;
            for (let j = 0; j < 7; j += 1) {
                if (v > cuts[j * dim + d]) b = j + 1;
            }
            codes[i * dim + d] = b;
            binCounts[b] += 1;
        }
        for (let b = 0; b < 8; b += 1) {
            binMass[b * dim + d] = Math.max(invN, binCounts[b] * invN);
        }
    }
    return { nItems, dim, cuts, tau, binMass, codes, matrix };
}

function computeUniqueExposureBits(index3, candidateIdx, coveredIndices = []) {
    if (!index3 || candidateIdx < 0 || candidateIdx >= index3.nItems) return 0;
    const { dim, tau, binMass, codes, matrix } = index3;
    let totalBits = 0;
    for (let d = 0; d < dim; d += 1) {
        const val = matrix[candidateIdx * dim + d];
        if (val <= 1e-6) continue;
        let isBlindDim = true;
        for (const covIdx of coveredIndices) {
            if (covIdx < 0 || covIdx >= index3.nItems) continue;
            const covVal = matrix[covIdx * dim + d];
            if (Math.abs(val - covVal) <= tau[d] || (covVal > 1e-6 && val <= covVal + tau[d])) {
                isBlindDim = false;
                break;
            }
        }
        if (isBlindDim) {
            const b = codes[candidateIdx * dim + d];
            const p = binMass[b * dim + d] || 1;
            totalBits += -Math.log2(Math.max(1e-6, p));
        }
    }
    return round(totalBits, 3);
}

function buildConceptFeatureMatrix(candidates = [], maxDims = 32) {
    if (!Array.isArray(candidates) || candidates.length < ENGINE_DEFAULTS.blindSpotMinCandidates) {
        return null;
    }
    const df = new Map();
    const docTerms = candidates.map((cand) => {
        const terms = new Set([
            ...(Array.isArray(cand.tags) ? cand.tags : []),
            ...(Array.isArray(cand.anchors) ? cand.anchors.map((a) => a.label) : []),
            ...(cand.memoryKind ? [`kind:${cand.memoryKind}`] : []),
        ].filter(Boolean));
        for (const t of terms) df.set(t, (df.get(t) || 0) + 1);
        return terms;
    });

    const vocab = [...df.entries()]
        .filter(([, count]) => count >= 1 && count < candidates.length)
        .sort((a, b) => b[1] - a[1])
        .slice(0, maxDims)
        .map(([term]) => term);

    if (vocab.length < 2) return null;
    const dim = vocab.length;
    const n = candidates.length;
    const matrix = new Float32Array(n * dim);
    for (let i = 0; i < n; i += 1) {
        const terms = docTerms[i];
        for (let d = 0; d < dim; d += 1) {
            const term = vocab[d];
            if (terms.has(term)) {
                const idf = Math.log((n + 1) / ((df.get(term) || 1) + 0.5)) + 0.5;
                matrix[i * dim + d] = idf;
            }
        }
    }
    return buildExposureIndex3(matrix, n, dim);
}

/**
 * Promote the strongest blind-spot candidate into slot #3 (Star-3 capture) when topK >= 3,
 * surfacing uncovered prerequisite misconceptions/angles instead of redundant duplicates.
 */
function applyStar3BlindSpotPromotion(candidates = [], topK = 5) {
    if (!Array.isArray(candidates) || topK < 3 || candidates.length < ENGINE_DEFAULTS.blindSpotMinCandidates) {
        return candidates;
    }
    const pool = candidates.slice(0, Math.min(candidates.length, 24));
    const index3 = buildConceptFeatureMatrix(pool, 32);
    if (!index3) return candidates;

    const topScore = pool[0]?.score || 1;
    let bestIdx = -1;
    let bestComposite = 0;
    let bestBits = 0;

    for (let i = 2; i < pool.length; i += 1) {
        const cand = pool[i];
        // Guardrail: never promote an irrelevant memory purely for novelty
        if (!cand || cand.score < topScore * 0.42) continue;
        const bits = computeUniqueExposureBits(index3, i, [0, 1]);
        if (bits <= 0.8) continue;
        const normBits = Math.min(1, bits / 12);
        const relRatio = clamp(cand.score / Math.max(0.05, topScore), 0, 1);
        const composite = Math.pow(relRatio, 0.55) * Math.pow(normBits, 0.45);
        if (composite > bestComposite) {
            bestComposite = composite;
            bestIdx = i;
            bestBits = bits;
        }
    }

    if (bestIdx <= 2) {
        if (bestIdx === 2 && pool[2]?.breakdown) {
            pool[2].breakdown.blindSpotCapture = true;
            pool[2].breakdown.uniqueExposureBits = bestBits;
        }
        return candidates;
    }

    const next = [...candidates];
    const [picked] = next.splice(bestIdx, 1);
    picked.breakdown = {
        ...(picked.breakdown || {}),
        blindSpotCapture: true,
        uniqueExposureBits: bestBits,
    };
    next.splice(2, 0, picked);
    return next;
}

/**
 * MemoryThread-inspired chronological misconception evolution lineage:
 * links prior mistakes -> reflections -> mastered corrections sharing anchors/tags.
 */
function attachMisconceptionEvolutionChains(hits = [], allRecords = []) {
    if (!Array.isArray(hits) || hits.length === 0 || !Array.isArray(allRecords) || allRecords.length < 2) {
        return hits;
    }
    const compareChrono = (a, b) => {
        const ta = Number(a.createdAt || 0);
        const tb = Number(b.createdAt || 0);
        if (ta !== tb) return ta - tb;
        const da = String(a.dateKey || '');
        const db = String(b.dateKey || '');
        if (da !== db) return da.localeCompare(db);
        return String(a.id || '').localeCompare(String(b.id || ''));
    };

    return hits.map((hit) => {
        const hitAnchors = new Set((hit.anchors || []).map((a) => String(a.label || '').toLowerCase()).filter(Boolean));
        const hitTags = new Set((hit.tags || []).map((t) => String(t || '').toLowerCase()).filter(Boolean));
        if (hitAnchors.size === 0 && hitTags.size < 2) return hit;

        const related = allRecords.filter((rec) => {
            if (!rec || rec.id === hit.id) return false;
            const recAnchors = (rec.anchors || []).map((a) => String(a.label || '').toLowerCase());
            if (recAnchors.some((a) => hitAnchors.has(a))) return true;
            let overlap = 0;
            for (const t of (rec.tags || [])) {
                if (hitTags.has(String(t || '').toLowerCase())) overlap += 1;
            }
            return overlap >= 2;
        });

        if (related.length === 0) return hit;

        const chain = [...related, hit]
            .sort(compareChrono)
            .slice(-4)
            .map((item) => ({
                id: item.id,
                dateKey: item.dateKey || '',
                lifecycleStatus: item.lifecycle?.status || 'active',
                memoryKind: item.memoryKind || 'note',
                summary: String(item.contentMarkdown || item.content || '')
                    .replace(/^\[?\d{2}:\d{2}\]?\s*/, '')
                    .replace(/Tag:.*$/im, '')
                    .replace(/\s+/g, ' ')
                    .trim()
                    .slice(0, 72),
            }));

        return {
            ...hit,
            evolutionChain: chain,
        };
    });
}

function buildNeuralGraphSnapshot(records = [], options = {}) {
    const fsrsCards = Array.isArray(options.fsrsCards) ? options.fsrsCards : [];
    const fsrsCardMap = new Map(fsrsCards.filter((c) => c?.id).map((c) => [String(c.id), c]));
    const maxMemories = Math.max(10, Number(options.maxMemories || 80));
    const maxConcepts = Math.max(8, Number(options.maxConcepts || 40));
    const nowMs = Number(options.nowMs || Date.now());

    const normalized = records.slice(0, maxMemories).map((rec) => {
        const anchors = normalizeAnchors(rec.anchors, rec.content || rec.contentMarkdown || '');
        const tags = mergeAnchorsIntoTags(cleanTagList(rec.tags || []), anchors);
        const lifecycle = normalizeLifecycle(rec.lifecycle, rec.createdAt);
        const memoryKind = inferMemoryKind(rec);
        const temporal = computeTemporalFsrsSignal(rec, fsrsCardMap, { nowMs, includeArchived: true });
        return {
            ...rec,
            anchors,
            tags,
            lifecycle,
            memoryKind,
            retrievability: temporal.retrievability,
        };
    });

    const graph = buildTagCooccurrenceGraph(normalized);
    const conceptStats = [...graph.nodes.values()]
        .sort((a, b) => ((b.strongAnchor ? 2 : 0) + b.occurrences * 1.5 + b.degree) - ((a.strongAnchor ? 2 : 0) + a.occurrences * 1.5 + a.degree))
        .slice(0, maxConcepts);
    const allowedConcepts = new Set(conceptStats.map((n) => n.tag));

    const nodes = [];
    const edges = [];
    const edgeKeys = new Set();

    const addEdge = (source, target, weight, type) => {
        if (!source || !target || source === target) return;
        const key = `${source}__${target}__${type}`;
        if (edgeKeys.has(key)) return;
        edgeKeys.add(key);
        edges.push({ source, target, weight: round(weight, 3), type });
    };

    for (const cNode of conceptStats) {
        nodes.push({
            id: `concept:${cNode.tag}`,
            nodeType: 'concept',
            label: cNode.tag,
            strongAnchor: cNode.strongAnchor,
            isAnchor: cNode.isAnchor,
            occurrences: cNode.occurrences,
            degree: cNode.degree,
        });
    }

    for (const cNode of conceptStats) {
        for (const [dstTag, weight] of cNode.outEdges.entries()) {
            if (allowedConcepts.has(dstTag) && weight >= 0.45) {
                addEdge(`concept:${cNode.tag}`, `concept:${dstTag}`, Math.min(2, weight), 'cooccurrence');
            }
        }
    }

    for (const rec of normalized) {
        const memId = `mem:${rec.id}`;
        const rawPreview = String(rec.contentMarkdown || rec.content || '')
            .replace(/^\[?\d{2}:\d{2}\]?\s*/, '')
            .replace(/Tag:.*$/im, '')
            .replace(/\s+/g, ' ')
            .trim();
        nodes.push({
            id: memId,
            entryId: rec.id,
            agentId: rec.agentId || '',
            topicId: rec.topicId || '',
            dateKey: rec.dateKey || '',
            notebookName: rec.notebookName || rec.subject || '默认',
            nodeType: 'memory',
            memoryKind: rec.memoryKind,
            lifecycleStatus: rec.lifecycle.status,
            label: (rec.title || rec.topicNameSnapshot || rawPreview.slice(0, 18) || '学习记忆').slice(0, 24),
            snippet: rawPreview.slice(0, 180),
            tags: rec.tags.slice(0, 8),
            anchors: rec.anchors,
            recallCount: Number(rec.recallCount || rec.recallStats?.count || 0),
            retrievability: rec.retrievability,
            createdAt: Number(rec.createdAt || 0),
        });

        const strongSet = new Set(rec.anchors.filter((a) => a.strong).map((a) => a.label));
        for (const tag of rec.tags) {
            if (allowedConcepts.has(tag)) {
                addEdge(memId, `concept:${tag}`, strongSet.has(tag) ? 1.8 : 1.0, strongSet.has(tag) ? 'strong-anchor' : 'tag-link');
            }
        }
    }

    return {
        nodes,
        edges,
        stats: {
            memoryCount: normalized.length,
            conceptCount: conceptStats.length,
            edgeCount: edges.length,
            activeMisconceptions: normalized.filter((r) => r.memoryKind === 'misconception' && r.lifecycle.status === 'active').length,
            resolvedMisconceptions: normalized.filter((r) => r.memoryKind === 'misconception' && r.lifecycle.status === 'resolved').length,
            strongAnchors: conceptStats.filter((c) => c.strongAnchor).length,
        },
    };
}

module.exports = {
    STOPWORDS,
    ENGINE_DEFAULTS,
    GROWTH_INTENT_REGEX,
    cleanTagList,
    tokenizeText,
    buildBm25Index,
    evaluateIdfContentGate,
    scoreBm25,
    buildTagCooccurrenceGraph,
    propagateTagMemoWave,
    computeItemWaveEnergy,
    computeAnchorPull,
    computeOmegaObservability,
    computeTopologyV3Score,
    buildExposureIndex3,
    computeUniqueExposureBits,
    applyStar3BlindSpotPromotion,
    attachMisconceptionEvolutionChains,
    estimateFsrsRetrievability,
    computeTemporalFsrsSignal,
    runCognitiveRecall,
    buildNeuralGraphSnapshot,
};
