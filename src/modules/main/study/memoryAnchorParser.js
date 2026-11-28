'use strict';

const ANCHOR_REGEX = /\[@(!?)([^\]\r\n]{1,48})\]/g;
const CODE_FENCE_REGEX = /```[\s\S]*?```/g;

const VALID_MEMORY_KINDS = Object.freeze([
    'episode',
    'misconception',
    'concept',
    'insight',
    'preference',
]);

const VALID_LIFECYCLE_STATUSES = Object.freeze([
    'active',
    'resolved',
    'superseded',
    'archived',
]);

const MISCONCEPTION_SIGNAL_REGEX = /(易错|错因|误区|陷阱|防坑|漏除以|混淆|误当|错题|扣分|踩坑|老忘|总错|粗心|失分|misconception|pitfall|mistake)/i;
const PREFERENCE_SIGNAL_REGEX = /(学习偏好|讲解偏好|学习风格|偏好|习惯|节奏|喜欢.*讲解|不要直接给答案|苏格拉底|preference)/i;
const INSIGHT_SIGNAL_REGEX = /(跨话题洞察|梦境感悟|核心发现|通病|本质规律|复盘总结|方法论|dreaminsight|insight|新认知)/i;
const CONCEPT_SIGNAL_REGEX = /(核心概念|公式|定理|定义|原理|规律|赏析|语法规则|公式逆推|知识点|concept)/i;

function sanitizeText(value, fallback = '') {
    const normalized = typeof value === 'string' ? value.trim() : '';
    return normalized || fallback;
}

function normalizeAnchorLabel(raw = '') {
    return String(raw || '')
        .replace(/\s+/g, ' ')
        .replace(/^#+/, '')
        .trim();
}

/**
 * Parse associative anchors from DailyNote / study memory markdown:
 *   - `[@!核心概念]` -> strong anchor (weight 1.8)
 *   - `[@概念]` -> normal anchor (weight 1.0)
 * Ignores fenced code blocks.
 */
function parseAnchorsFromContent(contentMarkdown = '') {
    const cleaned = String(contentMarkdown || '').replace(CODE_FENCE_REGEX, ' ');
    const anchorMap = new Map();

    for (const match of cleaned.matchAll(ANCHOR_REGEX)) {
        const strong = match[1] === '!';
        const label = normalizeAnchorLabel(match[2]);
        if (!label) {
            continue;
        }
        const key = label.toLowerCase();
        const weight = strong ? 1.8 : 1.0;
        const existing = anchorMap.get(key);
        if (!existing) {
            anchorMap.set(key, { label, weight, strong });
        } else if (strong && !existing.strong) {
            anchorMap.set(key, { label: existing.label, weight: 1.8, strong: true });
        }
    }

    return [...anchorMap.values()];
}

function normalizeAnchors(explicitAnchors = [], contentMarkdown = '') {
    const merged = new Map();
    const pushAnchor = (item) => {
        if (!item) return;
        const label = typeof item === 'string'
            ? normalizeAnchorLabel(item)
            : normalizeAnchorLabel(item.label || item.name || '');
        if (!label) return;
        const strong = Boolean(item.strong) || Number(item.weight) >= 1.5;
        const weight = Number.isFinite(Number(item.weight))
            ? Number(item.weight)
            : (strong ? 1.8 : 1.0);
        const key = label.toLowerCase();
        const existing = merged.get(key);
        if (!existing || weight > existing.weight) {
            merged.set(key, { label, weight, strong });
        }
    };

    if (Array.isArray(explicitAnchors)) {
        explicitAnchors.forEach(pushAnchor);
    }
    parseAnchorsFromContent(contentMarkdown).forEach(pushAnchor);
    return [...merged.values()];
}

function inferMemoryKind(entryInput = {}) {
    const explicit = sanitizeText(entryInput.memoryKind || entryInput.kind).toLowerCase();
    if (VALID_MEMORY_KINDS.includes(explicit)) {
        return explicit;
    }

    const corpus = [
        entryInput.title || '',
        entryInput.contentMarkdown || '',
        Array.isArray(entryInput.tags) ? entryInput.tags.join(' ') : '',
        entryInput.topicNameSnapshot || '',
    ].join('\n');

    if (INSIGHT_SIGNAL_REGEX.test(corpus)) return 'insight';
    if (MISCONCEPTION_SIGNAL_REGEX.test(corpus)) return 'misconception';
    if (PREFERENCE_SIGNAL_REGEX.test(corpus)) return 'preference';
    if (CONCEPT_SIGNAL_REGEX.test(corpus)) return 'concept';
    return 'episode';
}

function normalizeLifecycle(rawLifecycle = null, createdAt = Date.now(), fallbackStatus = 'active') {
    const src = rawLifecycle && typeof rawLifecycle === 'object' ? rawLifecycle : {};
    const statusCandidate = sanitizeText(src.status, fallbackStatus).toLowerCase();
    const status = VALID_LIFECYCLE_STATUSES.includes(statusCandidate) ? statusCandidate : 'active';
    const validFrom = Number.isFinite(Number(src.validFrom)) && Number(src.validFrom) > 0
        ? Number(src.validFrom)
        : Number(createdAt || Date.now());
    const resolvedAt = Number.isFinite(Number(src.resolvedAt)) && Number(src.resolvedAt) > 0
        ? Number(src.resolvedAt)
        : (status === 'resolved' ? Date.now() : null);

    return {
        status,
        validFrom,
        resolvedAt,
        supersededBy: sanitizeText(src.supersededBy),
        resolutionEvidence: sanitizeText(src.resolutionEvidence),
    };
}

function normalizeLinks(rawLinks = null) {
    const src = rawLinks && typeof rawLinks === 'object' ? rawLinks : {};
    const cleanIds = (list) => (Array.isArray(list)
        ? [...new Set(list.map((v) => sanitizeText(v)).filter(Boolean))]
        : []);
    return {
        fsrsCardIds: cleanIds(src.fsrsCardIds),
        conceptIds: cleanIds(src.conceptIds),
        relatedEntryIds: cleanIds(src.relatedEntryIds),
    };
}

function normalizeRecallStats(rawStats = null, fallbackCount = 0, fallbackLastAt = 0) {
    const src = rawStats && typeof rawStats === 'object' ? rawStats : {};
    return {
        count: Math.max(Number(src.count || 0), Number(fallbackCount || 0)),
        lastRecalledAt: Math.max(Number(src.lastRecalledAt || 0), Number(fallbackLastAt || 0)),
        lastRecallBreakdown: src.lastRecallBreakdown && typeof src.lastRecallBreakdown === 'object'
            ? src.lastRecallBreakdown
            : null,
    };
}

const DOMAIN_FALLBACK_PATTERNS = [
    { re: /一般过去时|past\s*simple/i, tags: ['一般过去时', '动词变化规则'] },
    { re: /didn't|did\s*\+|还原原形|动词原形/i, tags: ['did后接动词原形', '动词变化规则'] },
    { re: /不规则动词|was\/were|went|ate/i, tags: ['不规则动词'] },
    { re: /yesterday|last\s*week|ago|时间标志词/i, tags: ['时间标志词'] },
    { re: /圆锥|1\/3|三分之一/i, tags: ['圆锥体积'] },
    { re: /直径|半径|r\^?2|r²/i, tags: ['直径转半径', '半径平方'] },
    { re: /凸透镜|焦距|虚像|实像/i, tags: ['凸透镜', '焦距分界'] },
    { re: /导数|极值|切线|单调/i, tags: ['导数', '极值判定'] },
    { re: /泊松|poisson|二项分布/i, tags: ['泊松分布', '二项分布'] },
    { re: /朱自清|《匆匆》/i, tags: ['朱自清', '匆匆', '散文赏析'] },
    { re: /《秋思》|炼字|化虚为实/i, tags: ['古诗鉴赏', '炼字'] },
    { re: /鸡兔同笼|假设法/i, tags: ['鸡兔同笼', '假设法'] },
];

/**
 * Fallback concept extractor for legacy StudyLogs whose `tags` array was empty
 * so historical entries still weave into the Concept Graph instead of becoming isolated dots.
 */
function extractFallbackConceptTags(contentMarkdown = '') {
    const text = String(contentMarkdown || '').replace(CODE_FENCE_REGEX, ' ');
    const found = [];
    const seen = new Set();
    const push = (label) => {
        const clean = normalizeAnchorLabel(label);
        if (!clean) return;
        const key = clean.toLowerCase();
        if (!seen.has(key)) {
            seen.add(key);
            found.push(clean);
        }
    };

    for (const rule of DOMAIN_FALLBACK_PATTERNS) {
        if (rule.re.test(text)) {
            rule.tags.forEach(push);
        }
    }

    // Also pull book/concept titles in 《...》 if we still have room
    for (const m of text.matchAll(/《([^》\r\n]{1,16})》/g)) {
        if (found.length >= 4) break;
        push(m[1]);
    }

    return found.slice(0, 4);
}

function mergeAnchorsIntoTags(tags = [], anchors = [], fallbackContent = '') {
    const out = [];
    const seen = new Set();
    const push = (val) => {
        const cleaned = normalizeAnchorLabel(val);
        if (!cleaned) return;
        const key = cleaned.toLowerCase();
        if (seen.has(key)) return;
        seen.add(key);
        out.push(cleaned);
    };
    (Array.isArray(tags) ? tags : []).forEach(push);
    (Array.isArray(anchors) ? anchors : []).forEach((a) => push(typeof a === 'string' ? a : a?.label));
    if (out.length === 0 && fallbackContent) {
        extractFallbackConceptTags(fallbackContent).forEach(push);
    }
    return out;
}

module.exports = {
    ANCHOR_REGEX,
    VALID_MEMORY_KINDS,
    VALID_LIFECYCLE_STATUSES,
    parseAnchorsFromContent,
    normalizeAnchors,
    inferMemoryKind,
    normalizeLifecycle,
    normalizeLinks,
    normalizeRecallStats,
    extractFallbackConceptTags,
    mergeAnchorsIntoTags,
};
