/**
 * UniStudy 2.0 — VCP TagMemo V9.1 Bounded Wave Propagation + VCPRAG BM25 & IDF Content-Word Gate
 *
 * Faithful zero-dependency ESM engine combining:
 *   1) VCPToolBox / vcp-memo TagMemo V9.1 asymmetric co-occurrence tag graph & bounded multi-hop wave propagation
 *   2) dsh-vcprag Chinese 1-gram+2-gram tokenizer, oral-filler stopwords, BM25, and IDF Content-Word Gate
 *      ("无关查询宁可不注入" — suppresses noisy memory injection on conversational filler)
 */

const HAN_CHAR = /[\u4e00-\u9fff\u3400-\u4dbf]/;
const LATIN_WORD = /[a-z0-9_]{2,}/g;

// Curated stopwords + oral conversational fillers (aligned with dsh-vcprag v0.4.7)
export const STOPWORDS = new Set([
    'the', 'and', 'for', 'are', 'but', 'not', 'you', 'all', 'can', 'her', 'was',
    'one', 'our', 'out', 'day', 'get', 'has', 'him', 'his', 'how', 'its', 'may',
    'new', 'now', 'old', 'see', 'two', 'way', 'who', 'did', 'she', 'use', 'yes', 'ok', 'okay', 'thanks',
    '的', '了', '是', '在', '和', '有', '就', '不', '人', '都', '一', '上',
    '也', '很', '到', '说', '要', '去', '会', '着', '没', '看', '好', '自',
    '这', '那', '个', '们', '中', '为', '以', '与', '或', '而', '把', '被',
    '我', '你', '他', '她', '它', '我们', '你们', '他们',
    '只是', '就是', '还是', '但是', '因为', '所以', '如果', '然后',
    '可以', '这个', '那个', '什么', '怎么', '为什么', '一个',
    '吗', '呢', '吧', '啊', '呀', '哦', '嗯', '先', '再',
    // High-IDF oral fillers that must be filtered before IDF gating
    '一下', '一点', '一些', '一样', '一直', '一起', '一边', '谢谢', '感谢',
    '应该', '不要', '不会', '不能', '不用', '不是', '不过', '不再',
    '还有', '而且', '或者', '虽然', '即使', '于是', '因此',
    '现在', '刚才', '马上', '立刻', '已经', '曾经', '正在',
    '看看', '试试', '想想', '说说', '来了', '去了', '好的', '是的', '明白', '懂了', '继续', '下一', '开始',
    '这次', '那次', '下次', '上次', '的话', '时候',
    '你好', '您好', '哈喽', '请问', '哈哈', '呵呵', '辛苦', '加油', '拜拜', '再见', '谢谢你', '好的呀', '谢', '嘛', '哈', '呵',
]);

// TagMemo V9.1 production constants (aligned with vcp-memo / VCPToolBox TagMemoEngine)
export const TAGMEMO_WAVE_DEFAULTS = Object.freeze({
    forwardGain: 1.0,
    reverseGain: 0.35,
    distanceDecay: 0.08,
    hubPenaltyExponent: 0.3,
    hubPenaltyFloor: 0.55,
    hubPenaltyCeiling: 1.8,
    firingThreshold: 0.1,
    baseDecay: 0.25,
    wormholeGain: 1.35,
    wormholeDecay: 0.7,
    maxSafeHops: 4,
    maxEmergentNodes: 24,
    idfGateThreshold: 0.95,
});

function clamp(v, min, max) {
    if (!Number.isFinite(v)) return min;
    return Math.min(max, Math.max(min, v));
}

function round(v, d = 4) {
    const f = 10 ** d;
    return Math.round(Number(v || 0) * f) / f;
}

/**
 * Clean tag list preserving order (VCP Tag discipline).
 */
export function cleanTagList(tags = []) {
    const out = [];
    for (const raw of Array.isArray(tags) ? tags : String(tags || '').split(/[,，、;；]/)) {
        const cleaned = String(raw || '').replace(/[，、]/g, ', ').replace(/\s+/g, ' ').trim();
        if (cleaned && !out.includes(cleaned)) {
            out.push(cleaned);
        }
    }
    return out;
}

/**
 * Chinese 1-gram + 2-gram + Latin word tokenizer with oral-filler stopword pruning.
 */
export function tokenizeText(text = '') {
    const lower = String(text || '').toLowerCase();
    const tokens = [];

    // 1. Extract Latin / numeric tokens (>= 2 chars)
    for (const match of lower.matchAll(LATIN_WORD)) {
        const tok = match[0];
        if (!STOPWORDS.has(tok)) {
            tokens.push(tok);
        }
    }

    // 2. Extract contiguous CJK spans -> filter full-span stopwords, emit bigrams + meaningful unigrams
    let span = '';
    const flushSpan = () => {
        if (!span) return;
        if (STOPWORDS.has(span)) {
            span = '';
            return;
        }
        const chars = [...span];
        // Bigrams capture Chinese compound nouns ("圆锥", "侧面积", "直径", "过去时", "秋思")
        for (let i = 0; i < chars.length - 1; i += 1) {
            const bg = chars[i] + chars[i + 1];
            if (!STOPWORDS.has(bg)) {
                tokens.push(bg);
            }
        }
        // Single-char nouns (e.g., "高", "落", "圆") when not stopword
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

/**
 * Build a BM25 + IDF corpus index over memory entries.
 */
export function buildBm25Index(documents = []) {
    const docFreq = new Map();
    const docTokens = [];
    let totalLen = 0;

    for (const doc of documents) {
        const text = typeof doc === 'string'
            ? doc
            : `${doc.title || ''} ${doc.front || ''} ${doc.back || ''} ${doc.content || ''} ${(doc.tags || []).join(' ')}`;
        const toks = tokenizeText(text);
        docTokens.push(toks);
        totalLen += toks.length;

        const unique = new Set(toks);
        for (const t of unique) {
            docFreq.set(t, (docFreq.get(t) || 0) + 1);
        }
    }

    const N = Math.max(1, documents.length);
    const avgDl = totalLen / N || 1;
    const idfMap = new Map();
    for (const [tok, df] of docFreq.entries()) {
        // Smooth BM25 IDF: ln((N - df + 0.5) / (df + 0.5) + 1)
        idfMap.set(tok, Math.log((N - df + 0.5) / (df + 0.5) + 1));
    }

    return { N, avgDl, docFreq, idfMap, docTokens };
}

/**
 * dsh-vcprag IDF Content-Word Gate ("无关查询宁可不注入"):
 * Rejects pure conversational filler queries that carry no meaningful domain terms.
 */
export function evaluateIdfContentGate(query = '', bm25Index = null, threshold = TAGMEMO_WAVE_DEFAULTS.idfGateThreshold) {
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
            matchedTerms: qTokens,
            maxIdf: 1.5,
            meanIdf: 1.5,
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
    const passed = maxIdf >= threshold || matched.length >= 2;
    return {
        passed,
        reason: passed ? 'content-words-verified' : 'below-idf-threshold',
        queryTokens: qTokens,
        matchedTerms: matched.sort((a, b) => b.idf - a.idf).slice(0, 8),
        maxIdf: round(maxIdf, 3),
        meanIdf: round(meanIdf, 3),
    };
}

/**
 * Compute normalized BM25 score in [0, 1] for each document against query.
 */
export function scoreBm25(query = '', bm25Index) {
    const qTokens = [...new Set(tokenizeText(query))];
    if (!bm25Index || qTokens.length === 0) {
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

/**
 * Build TagMemo V9.1 asymmetric co-occurrence Tag Graph from ordered tag sequences.
 */
export function buildTagCooccurrenceGraph(records = [], cfg = TAGMEMO_WAVE_DEFAULTS) {
    const nodes = new Map(); // tag -> { tag, occurrences, degree, outEdges: Map<target, weight> }

    const ensureNode = (tag) => {
        let node = nodes.get(tag);
        if (!node) {
            node = { tag, occurrences: 0, outEdges: new Map() };
            nodes.set(tag, node);
        }
        return node;
    };

    const addEdge = (from, to, weight) => {
        if (!from || !to || from === to || weight <= 0) return;
        const n = ensureNode(from);
        n.outEdges.set(to, (n.outEdges.get(to) || 0) + weight);
    };

    for (const rec of records) {
        const tags = cleanTagList(rec.tags || []);
        for (const tag of tags) {
            ensureNode(tag).occurrences += 1;
        }
        // Asymmetric ordered co-occurrence: forward (i -> j) stronger than reverse (j -> i)
        for (let i = 0; i < tags.length; i += 1) {
            for (let j = i + 1; j < tags.length; j += 1) {
                const dist = j - i;
                const decay = Math.exp(-cfg.distanceDecay * (dist - 1));
                addEdge(tags[i], tags[j], cfg.forwardGain * decay);
                addEdge(tags[j], tags[i], cfg.reverseGain * decay);
            }
        }
    }

    // Apply hub penalty & row-normalize outbound transition kernel
    const avgDeg = [...nodes.values()].reduce((s, n) => s + n.outEdges.size, 0) / Math.max(1, nodes.size);
    const kernel = new Map(); // tag -> Array<{ target, weight }>
    let edgeCount = 0;

    for (const [tag, node] of nodes.entries()) {
        const deg = node.outEdges.size;
        const hubFactor = clamp(
            ((avgDeg + 1) / (deg + 1)) ** cfg.hubPenaltyExponent,
            cfg.hubPenaltyFloor,
            cfg.hubPenaltyCeiling,
        );
        let totalOut = 0;
        let maxOut = 0;
        const entries = [];
        for (const [target, w] of node.outEdges.entries()) {
            const penalized = w * hubFactor;
            totalOut += penalized;
            if (penalized > maxOut) maxOut = penalized;
            entries.push({ target, weight: penalized });
            edgeCount += 1;
        }
        // Bounded soft-norm keeps weights in (0, 1] while preserving 2-hop emergent signal on rich hubs
        const normDenom = Math.max(maxOut, totalOut * 0.35);
        const normalized = entries
            .map((e) => ({ target: e.target, weight: normDenom > 0 ? round(e.weight / normDenom, 4) : 0 }))
            .sort((a, b) => b.weight - a.weight);
        kernel.set(tag, normalized);
    }

    return {
        nodeCount: nodes.size,
        edgeCount,
        nodes,
        kernel,
    };
}

/**
 * Execute TagMemo V9.1 Bounded Multi-Hop Spike/Wave Propagation over the co-occurrence graph.
 */
export function propagateTagMemoWave(query = '', graph, cfg = TAGMEMO_WAVE_DEFAULTS) {
    const qLower = String(query || '').toLowerCase();
    const qTokens = new Set(tokenizeText(query));
    const seedEnergies = new Map();

    // 1) Identify Seed Tags directly matching query text or tokens
    for (const tag of graph.nodes.keys()) {
        const tagLower = tag.toLowerCase();
        if (qLower.includes(tagLower)) {
            seedEnergies.set(tag, 1.0);
            continue;
        }
        const tagTokens = tokenizeText(tag);
        if (tagTokens.length === 0) continue;
        let overlap = 0;
        for (const tt of tagTokens) {
            if (qTokens.has(tt)) overlap += 1;
        }
        if (overlap > 0) {
            const ratio = overlap / tagTokens.length;
            if (ratio >= 0.45) {
                seedEnergies.set(tag, round(Math.min(0.95, 0.45 + ratio * 0.5), 4));
            }
        }
    }

    const energyField = new Map();
    const provenance = new Map();

    if (seedEnergies.size === 0) {
        return {
            seedTags: [],
            emergentTags: [],
            energyField,
            provenance,
        };
    }

    let frontier = new Map();
    for (const [tag, e] of seedEnergies.entries()) {
        energyField.set(tag, e);
        provenance.set(tag, { sourceType: 'seed', hop: 0, energy: e });
        frontier.set(tag, e);
    }

    // 2) Bounded multi-hop propagation (V9.1 firingThreshold + baseDecay + maxSafeHops)
    for (let hop = 1; hop <= cfg.maxSafeHops && frontier.size > 0; hop += 1) {
        const nextFrontier = new Map();
        const hopDecay = (1 - cfg.baseDecay) ** hop;

        for (const [sourceTag, srcEnergy] of frontier.entries()) {
            if (srcEnergy < cfg.firingThreshold) continue;
            const neighbors = graph.kernel.get(sourceTag) || [];
            for (const { target, weight } of neighbors) {
                const transmitted = srcEnergy * weight * hopDecay;
                if (transmitted < cfg.firingThreshold * 0.65) continue;

                const prev = energyField.get(target) || 0;
                const combined = Math.min(1, prev + transmitted);
                if (combined > prev + 0.01) {
                    energyField.set(target, round(combined, 4));
                    if (!provenance.has(target)) {
                        provenance.set(target, {
                            sourceType: 'emergent',
                            hop,
                            fromTag: sourceTag,
                            energy: round(combined, 4),
                        });
                    } else {
                        const p = provenance.get(target);
                        p.energy = round(combined, 4);
                    }
                    nextFrontier.set(target, Math.max(nextFrontier.get(target) || 0, transmitted));
                }
            }
        }
        frontier = nextFrontier;
    }

    const seedTags = [];
    const emergentTags = [];
    for (const [tag, info] of provenance.entries()) {
        if (info.sourceType === 'seed') {
            seedTags.push({ tag, energy: info.energy, hop: 0 });
        } else {
            emergentTags.push({ tag, energy: info.energy, hop: info.hop, fromTag: info.fromTag });
        }
    }

    seedTags.sort((a, b) => b.energy - a.energy);
    emergentTags.sort((a, b) => b.energy - a.energy);

    return {
        seedTags: seedTags.slice(0, 8),
        emergentTags: emergentTags.slice(0, cfg.maxEmergentNodes),
        energyField,
        provenance,
    };
}

/**
 * Compute wave-activation score in [0, 1] for a memory item given the propagated TagMemo energy field.
 */
export function computeItemWaveEnergy(itemTags = [], energyField = new Map()) {
    const tags = cleanTagList(itemTags);
    if (tags.length === 0 || energyField.size === 0) return { waveEnergy: 0, activatedTags: [] };
    let maxE = 0;
    let sumE = 0;
    const activatedTags = [];
    for (const t of tags) {
        const e = energyField.get(t) || 0;
        if (e > 0) {
            activatedTags.push({ tag: t, energy: e });
            if (e > maxE) maxE = e;
            sumE += e;
        }
    }
    // Blend strongest activated tag + multi-tag resonance bonus
    const waveEnergy = clamp(maxE * 0.72 + Math.min(0.28, (sumE - maxE) * 0.25), 0, 1);
    return {
        waveEnergy: round(waveEnergy, 4),
        activatedTags: activatedTags.sort((a, b) => b.energy - a.energy),
    };
}
