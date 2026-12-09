/**
 * UniStudy 2.0 — FSRS-6 Spaced Repetition & Cognitive Recall Engine
 *
 * Scheduling is delegated to ts-fsrs (MIT, open-spaced-repetition) so the
 * maths is the reference FSRS-6 implementation (21 weights, trainable
 * forgetting-curve decay). This module keeps UniStudy's own card shape
 * (camelCase, millisecond timestamps, string states) and its exports, so the
 * DSH plugins, dashboards and stored cards keep working unchanged.
 *
 * Three-Component Model of Memory (DSR):
 *   - D (Difficulty): intrinsic item complexity in [1, 10]
 *   - S (Stability): days until retrievability drops from 100% to 90%
 *   - R (Retrievability): R(t, S) = (1 + FACTOR * t / S)^DECAY,
 *       DECAY = -w[20], FACTOR = 0.9^(1 / DECAY) - 1
 *
 * Cards written by the old hand-written FSRS-4.5 engine carry the same
 * D/S/state fields and are picked up as-is on their next review.
 *
 * Plus Multi-Factor Cognitive Memory Recall scoring:
 *   Score = alpha * semanticSim + beta * graphRel + gamma * (1 - R) + delta * errorWeight
 */

import {
    createEmptyCard,
    default_w as TS_FSRS_DEFAULT_W,
    forgetting_curve as tsForgettingCurve,
    fsrs,
    generatorParameters,
    migrateParameters,
    State,
} from 'ts-fsrs';

export const FSRS_VERSION = 6;
export const MS_PER_MINUTE = 60 * 1000;
export const MS_PER_DAY = 24 * 60 * 60 * 1000;

export const DEFAULT_FSRS_WEIGHTS = Object.freeze([...TS_FSRS_DEFAULT_W]);
export const FSRS_DECAY = -DEFAULT_FSRS_WEIGHTS[20];
export const FSRS_FACTOR = 0.9 ** (1 / FSRS_DECAY) - 1;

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

// One short in-session step: "忘了" comes back in 10 minutes, "记得" on a new
// card goes straight to a day-scale interval (the same feel as the old engine).
export const DEFAULT_FSRS_CONFIG = Object.freeze({
    requestRetention: 0.9,
    maximumIntervalDays: 365,
    weights: DEFAULT_FSRS_WEIGHTS,
    learningSteps: Object.freeze(['10m']),
    relearningSteps: Object.freeze(['10m']),
    enableFuzz: false,
});

const STATE_TO_TS = Object.freeze({
    [CARD_STATES.NEW]: State.New,
    [CARD_STATES.LEARNING]: State.Learning,
    [CARD_STATES.REVIEW]: State.Review,
    [CARD_STATES.RELEARNING]: State.Relearning,
});

const TS_TO_STATE = Object.freeze({
    [State.New]: CARD_STATES.NEW,
    [State.Learning]: CARD_STATES.LEARNING,
    [State.Review]: CARD_STATES.REVIEW,
    [State.Relearning]: CARD_STATES.RELEARNING,
});

function clamp(value, min, max) {
    if (!Number.isFinite(value)) return min;
    return Math.min(Math.max(value, min), max);
}

function round(value, decimals = 4) {
    const factor = 10 ** decimals;
    return Math.round(Number(value || 0) * factor) / factor;
}

// Accepts 17 (FSRS-4.5), 19 (FSRS-5) or 21 (FSRS-6) weights.
function normalizeWeights(weights) {
    if (!Array.isArray(weights) || weights.length === 0) return [...DEFAULT_FSRS_WEIGHTS];
    if (weights.length === DEFAULT_FSRS_WEIGHTS.length) return [...weights];
    return [...migrateParameters(weights)];
}

const schedulerCache = new WeakMap();

function getScheduler(config) {
    const key = config && typeof config === 'object' ? config : DEFAULT_FSRS_CONFIG;
    const cached = schedulerCache.get(key);
    if (cached) return cached;
    const scheduler = fsrs(generatorParameters({
        w: normalizeWeights(key.weights),
        request_retention: clamp(key.requestRetention ?? 0.9, 0.7, 0.98),
        maximum_interval: key.maximumIntervalDays ?? 365,
        enable_fuzz: Boolean(key.enableFuzz),
        enable_short_term: true,
        learning_steps: [...(key.learningSteps || DEFAULT_FSRS_CONFIG.learningSteps)],
        relearning_steps: [...(key.relearningSteps || DEFAULT_FSRS_CONFIG.relearningSteps)],
    }));
    schedulerCache.set(key, scheduler);
    return scheduler;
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
        learningSteps: 0,
        lastReviewAt: null,
        dueAt: Number(nowMs),
        createdAt: Number(nowMs),
        misconceptionTags: Array.isArray(meta.misconceptionTags) ? [...meta.misconceptionTags] : [],
    };
}

export function computeRetrievability(elapsedDays, stability, decay = FSRS_DECAY) {
    const t = Math.max(0, Number(elapsedDays || 0));
    const s = Number(stability || 0);
    if (s <= 0) return 0;
    // ts-fsrs takes the positive decay weight w[20].
    const w20 = Math.abs(Number(decay)) || -FSRS_DECAY;
    return clamp(tsForgettingCurve(w20, t, s), 0, 1);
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

/**
 * Deterministic ±5% anti-avalanche interval fuzzing for intervals > 2 days.
 * Prevents cohorts of cards reviewed together from piling up on the exact same future day,
 * while remaining reproducible for tests and schedule previews via an optional seed.
 */
export function computeFuzzedIntervalDays(days, seed = '', maximumIntervalDays = 365) {
    const base = Math.max(1, Math.round(Number(days || 1)));
    if (base <= 2) return base;
    let hash = 2166136261;
    const str = String(seed || base);
    for (let i = 0; i < str.length; i += 1) {
        hash = Math.imul(hash ^ str.charCodeAt(i), 16777619) >>> 0;
    }
    const unit = ((hash % 10001) / 10000) * 2 - 1; // [-1, 1]
    const span = Math.max(1, Math.round(base * 0.05));
    const offset = Math.round(unit * span);
    return clamp(base + offset, 2, Math.max(2, Number(maximumIntervalDays) || 365));
}

function isFirstReview(card) {
    return !card || card.state === CARD_STATES.NEW || !card.lastReviewAt || !(Number(card.stability) > 0);
}

function toTsCard(card, now) {
    if (isFirstReview(card)) return createEmptyCard(new Date(now));
    return {
        due: new Date(Number(card.dueAt) || now),
        stability: Number(card.stability),
        difficulty: clamp(Number(card.difficulty) || 5, 1, 10),
        elapsed_days: 0,
        scheduled_days: Math.max(0, Math.round(Number(card.scheduledDays) || 0)),
        learning_steps: Math.max(0, Math.round(Number(card.learningSteps) || 0)),
        reps: Number(card.reps || 0),
        lapses: Number(card.lapses || 0),
        state: STATE_TO_TS[card.state] ?? State.Review,
        last_review: new Date(Number(card.lastReviewAt)),
    };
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

    const now = Number(nowMs);
    const first = isFirstReview(card);
    const elapsedDays = first ? 0 : Math.max(0, (now - Number(card.lastReviewAt)) / MS_PER_DAY);
    const retrievabilityBefore = first ? 1 : computeRetrievability(elapsedDays, card.stability);

    const { card: next } = getScheduler(config).next(toTsCard(card, now), new Date(now), normalizedRating);
    const dueAt = next.due.getTime();
    const scheduledDays = Math.max(0, Math.round(Number(next.scheduled_days) || 0));

    const updatedCard = {
        ...card,
        state: TS_TO_STATE[next.state] || CARD_STATES.REVIEW,
        difficulty: round(next.difficulty, 3),
        stability: round(next.stability, 3),
        reps: Number(card?.reps || 0) + 1,
        lapses: Number(next.lapses || 0),
        elapsedDays: round(elapsedDays, 3),
        scheduledDays,
        learningSteps: Number(next.learning_steps || 0),
        lastReviewAt: now,
        dueAt,
        fsrsVersion: FSRS_VERSION,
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
