/**
 * UniStudy 2.0 — Authentic FSRS-4.5 Spaced Repetition & Cognitive Recall Engine
 *
 * Implements the Three-Component Model of Memory (DSR):
 *   - D (Difficulty): intrinsic item complexity in [1, 10]
 *   - S (Stability): days until retrievability drops from 100% to 90%
 *   - R (Retrievability): R(t, S) = (1 + (19/81) * t / S)^(-0.5)
 *
 * Plus Multi-Factor Cognitive Memory Recall scoring:
 *   Score = alpha * semanticSim + beta * graphRel + gamma * (1 - R) + delta * errorWeight
 */

export const MS_PER_MINUTE = 60 * 1000;
export const MS_PER_DAY = 24 * 60 * 60 * 1000;
export const FSRS_FACTOR = 19 / 81;
export const FSRS_DECAY = -0.5;

export const RATINGS = Object.freeze({
    AGAIN: 1, // 忘了
    HARD: 2,  // 模糊
    GOOD: 3,  // 记得
    EASY: 4,  // 秒杀
});

export const RATING_LABELS = Object.freeze({
    [RATINGS.AGAIN]: '忘了',
    [RATINGS.HARD]: '模糊',
    [RATINGS.GOOD]: '记得',
    [RATINGS.EASY]: '秒杀',
});

export const CARD_STATES = Object.freeze({
    NEW: 'new',
    LEARNING: 'learning',
    REVIEW: 'review',
    RELEARNING: 'relearning',
});

export const DEFAULT_FSRS_WEIGHTS = Object.freeze([
    0.4872, 1.4003, 3.7145, 13.8206,
    5.1618, 1.2298, 0.8975, 0.031,
    1.6474, 0.1367, 1.0461,
    2.1072, 0.0793, 0.3246, 1.587,
    0.2272, 2.8755,
]);

export const DEFAULT_FSRS_CONFIG = Object.freeze({
    requestRetention: 0.9,
    maximumIntervalDays: 365,
    weights: DEFAULT_FSRS_WEIGHTS,
});

function clamp(value, min, max) {
    if (!Number.isFinite(value)) return min;
    return Math.min(Math.max(value, min), max);
}

function round(value, decimals = 4) {
    const factor = 10 ** decimals;
    return Math.round(Number(value || 0) * factor) / factor;
}

export function createFSRSCard(meta = {}, nowMs = Date.now()) {
    return {
        id: String(meta.id || `fsrs_${nowMs}`),
        agentId: String(meta.agentId || ''),
        topicId: String(meta.topicId || ''),
        conceptId: String(meta.conceptId || ''),
        conceptLabel: String(meta.conceptLabel || meta.title || '未命名知识点'),
        subject: String(meta.subject || '通用'),
        front: String(meta.front || ''),
        back: String(meta.back || ''),
        variant: meta.variant || null,
        sourceRef: meta.sourceRef || null,
        state: CARD_STATES.NEW,
        difficulty: 0,
        stability: 0,
        reps: 0,
        lapses: 0,
        elapsedDays: 0,
        scheduledDays: 0,
        lastReviewAt: null,
        dueAt: Number(nowMs),
        createdAt: Number(nowMs),
        misconceptionTags: Array.isArray(meta.misconceptionTags) ? [...meta.misconceptionTags] : [],
    };
}

export function computeRetrievability(elapsedDays, stability) {
    const t = Math.max(0, Number(elapsedDays || 0));
    const s = Number(stability || 0);
    if (s <= 0) return 0;
    return clamp((1 + (FSRS_FACTOR * t) / s) ** FSRS_DECAY, 0, 1);
}

export function getCardRetrievability(card, nowMs = Date.now()) {
    if (!card || card.state === CARD_STATES.NEW || !card.lastReviewAt || !card.stability) {
        return 0;
    }
    const elapsedDays = Math.max(0, (Number(nowMs) - Number(card.lastReviewAt)) / MS_PER_DAY);
    return round(computeRetrievability(elapsedDays, card.stability), 4);
}

export function computeNextInterval(stability, requestRetention = 0.9, maximumIntervalDays = 365) {
    const s = Math.max(0.1, Number(stability || 0.1));
    const rReq = clamp(requestRetention, 0.7, 0.98);
    const rawDays = (s / FSRS_FACTOR) * (rReq ** (1 / FSRS_DECAY) - 1);
    return clamp(Math.round(rawDays), 1, maximumIntervalDays);
}

function initStability(rating, w) {
    return Math.max(0.1, w[rating - 1]);
}

function initDifficulty(rating, w) {
    return clamp(w[4] - (rating - 3) * w[5], 1, 10);
}

function nextDifficulty(currentD, rating, w) {
    const d0Good = initDifficulty(RATINGS.GOOD, w);
    const rawNext = currentD - w[6] * (rating - 3);
    return clamp(w[7] * d0Good + (1 - w[7]) * rawNext, 1, 10);
}

function nextRecallStability(d, s, r, rating, w) {
    const hardPenalty = rating === RATINGS.HARD ? w[15] : 1;
    const easyBonus = rating === RATINGS.EASY ? w[16] : 1;
    const growth =
        Math.exp(w[8])
        * (11 - d)
        * (s ** -w[9])
        * (Math.exp(w[10] * (1 - r)) - 1)
        * hardPenalty
        * easyBonus;
    return Math.max(0.1, s * (1 + growth));
}

function nextForgetStability(d, s, r, w) {
    const recalculated =
        w[11]
        * (d ** -w[12])
        * (((s + 1) ** w[13]) - 1)
        * Math.exp(w[14] * (1 - r));
    return Math.max(0.1, Math.min(s, recalculated));
}

export function formatIntervalLabel(deltaMs) {
    const minutes = Math.max(1, Math.round(deltaMs / MS_PER_MINUTE));
    if (minutes < 60) return `${minutes} 分钟后`;
    const hours = Math.round(minutes / 60);
    if (hours < 24) return `${hours} 小时后`;
    const days = Math.round(deltaMs / MS_PER_DAY);
    if (days < 30) return `${days} 天后`;
    return `${round(days / 30, 1)} 个月后`;
}

export function scheduleReview(card, rating, nowMs = Date.now(), config = DEFAULT_FSRS_CONFIG) {
    const normalizedRating = Number(rating);
    if (![1, 2, 3, 4].includes(normalizedRating)) {
        throw new Error(`Invalid FSRS rating: ${rating}. Expected 1..4.`);
    }

    const w = config.weights || DEFAULT_FSRS_WEIGHTS;
    const requestRetention = config.requestRetention ?? 0.9;
    const maxInterval = config.maximumIntervalDays ?? 365;
    const now = Number(nowMs);

    const isFirstReview = card.state === CARD_STATES.NEW || !card.lastReviewAt || card.stability <= 0;
    const elapsedDays = isFirstReview ? 0 : Math.max(0, (now - Number(card.lastReviewAt)) / MS_PER_DAY);
    const retrievabilityBefore = isFirstReview ? 1 : computeRetrievability(elapsedDays, card.stability);

    let nextD;
    let nextS;
    let nextState;
    let scheduledDays;
    let dueAt;
    let lapses = Number(card.lapses || 0);

    if (isFirstReview) {
        nextD = initDifficulty(normalizedRating, w);
        nextS = initStability(normalizedRating, w);
        if (normalizedRating === RATINGS.AGAIN) {
            nextState = CARD_STATES.LEARNING;
            scheduledDays = 0;
            dueAt = now + 10 * MS_PER_MINUTE;
            lapses += 1;
        } else if (normalizedRating === RATINGS.HARD) {
            nextState = CARD_STATES.LEARNING;
            scheduledDays = 1;
            dueAt = now + 12 * 60 * MS_PER_MINUTE;
        } else {
            nextState = CARD_STATES.REVIEW;
            scheduledDays = computeNextInterval(nextS, requestRetention, maxInterval);
            dueAt = now + scheduledDays * MS_PER_DAY;
        }
    } else {
        nextD = nextDifficulty(card.difficulty, normalizedRating, w);
        if (normalizedRating === RATINGS.AGAIN) {
            nextS = nextForgetStability(nextD, card.stability, retrievabilityBefore, w);
            nextState = CARD_STATES.RELEARNING;
            scheduledDays = 0;
            dueAt = now + 10 * MS_PER_MINUTE;
            lapses += 1;
        } else {
            nextS = nextRecallStability(nextD, card.stability, retrievabilityBefore, normalizedRating, w);
            nextState = CARD_STATES.REVIEW;
            scheduledDays = computeNextInterval(nextS, requestRetention, maxInterval);
            if (normalizedRating === RATINGS.EASY) {
                scheduledDays = Math.max(scheduledDays, Math.round(card.scheduledDays || 1) + 1);
            }
            dueAt = now + scheduledDays * MS_PER_DAY;
        }
    }

    const updatedCard = {
        ...card,
        state: nextState,
        difficulty: round(nextD, 3),
        stability: round(nextS, 3),
        reps: Number(card.reps || 0) + 1,
        lapses,
        elapsedDays: round(elapsedDays, 3),
        scheduledDays,
        lastReviewAt: now,
        dueAt,
    };

    return {
        card: updatedCard,
        retrievabilityBefore: round(retrievabilityBefore, 4),
        nextIntervalDays: scheduledDays,
        intervalLabel: formatIntervalLabel(dueAt - now),
    };
}

export function previewAllRatings(card, nowMs = Date.now(), config = DEFAULT_FSRS_CONFIG) {
    return [RATINGS.AGAIN, RATINGS.HARD, RATINGS.GOOD, RATINGS.EASY].map((rating) => {
        const result = scheduleReview(card, rating, nowMs, config);
        return {
            rating,
            label: RATING_LABELS[rating],
            intervalLabel: result.intervalLabel,
            nextStability: result.card.stability,
            nextDifficulty: result.card.difficulty,
        };
    });
}

export function rankCognitiveMemories(candidates = [], options = {}) {
    const alpha = options.alpha ?? 0.45;
    const beta = options.beta ?? 0.20;
    const gamma = options.gamma ?? 0.20;
    const delta = options.delta ?? 0.15;
    const nowMs = options.nowMs ?? Date.now();

    return candidates
        .map((item) => {
            const semanticSim = clamp(Number(item.semanticSim ?? 0), 0, 1);
            const graphRel = clamp(Number(item.graphRel ?? 0), 0, 1);
            const retrievability = item.retrievability != null
                ? clamp(Number(item.retrievability), 0, 1)
                : getCardRetrievability(item, nowMs);
            const forgettingUrgency = clamp(1 - retrievability, 0, 1);
            const errorWeight = clamp(Number(item.errorWeight ?? 0), 0, 1);
            const totalScore = round(
                alpha * semanticSim
                + beta * graphRel
                + gamma * forgettingUrgency
                + delta * errorWeight,
                4
            );

            return {
                ...item,
                retrievability: round(retrievability, 4),
                forgettingUrgency: round(forgettingUrgency, 4),
                cognitiveScore: totalScore,
                scoreBreakdown: {
                    semantic: round(alpha * semanticSim, 4),
                    graph: round(beta * graphRel, 4),
                    forgetting: round(gamma * forgettingUrgency, 4),
                    error: round(delta * errorWeight, 4),
                },
            };
        })
        .sort((a, b) => b.cognitiveScore - a.cognitiveScore);
}
