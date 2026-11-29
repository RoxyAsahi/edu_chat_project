// Per-learner FSRS parameter fit, read from the review log (reviewLog.mjs).
//
// Two stages, by how many real recall attempts (FIT_REVIEW_SOURCES) the log holds:
// - from FSRS_PRETRAIN_MIN_REVIEWS: only w0..w3, the starting stability after a
//   card's first rating, each fitted from how well the next review a day or more
//   later went;
// - from FSRS_FULL_FIT_MIN_REVIEWS: w0..w19 by coordinate descent on the log loss
//   of recall predictions. w20 (the forgetting-curve decay) stays at its default,
//   so the retrievability shown elsewhere (computeRetrievability) still matches.
//
// Every candidate is checked on a time split: it is fitted on the older 80% of
// the reviews and scored on the newer 20%. It is adopted only when it predicts
// those newer reviews better than the weights in use now; otherwise the weights
// in use stay. Replay uses ts-fsrs with the app's own scheduler settings, so a
// card's stability evolves exactly as it did when the learner reviewed it.
//
// No file access here; the caller saves the result in the learning state.

import {
    CLAMP_PARAMETERS,
    createEmptyCard,
    forgetting_curve as tsForgettingCurve,
    fsrs,
    generatorParameters,
    State,
    W17_W18_Ceiling,
} from 'ts-fsrs';
import { DEFAULT_FSRS_CONFIG, DEFAULT_FSRS_WEIGHTS, MS_PER_DAY } from './fsrsEngine.mjs';
import { FIT_REVIEW_SOURCES, groupReviewLogByCard, selectReviewLog } from './reviewLog.mjs';

export const FSRS_PRETRAIN_MIN_REVIEWS = 50;
export const FSRS_FULL_FIT_MIN_REVIEWS = 400;
/** New recall attempts before the next try, once a try has run. */
export const FSRS_REFIT_EVERY = 100;
/** Share of the reviews, oldest first, a candidate is fitted on. */
export const FSRS_TRAIN_SHARE = 0.8;
/** A held-out set smaller than this says too little to switch on. */
export const FSRS_MIN_VALIDATION_REVIEWS = 15;
/** The held-out log loss must drop by at least this much to switch. */
export const FSRS_MIN_IMPROVEMENT = 0.002;

const FIT_SOURCE_SET = new Set(FIT_REVIEW_SOURCES);
const BOUNDS = CLAMP_PARAMETERS(W17_W18_Ceiling, true);
const DECAY_INDEX = 20;
const EPS = 1e-6;
// Replay calls ts-fsrs about 8 µs per review; this keeps one fit to a few seconds.
const MAX_REPLAY_STEPS = 3_000_000;

function clampWeight(index, value) {
    const [lo, hi] = BOUNDS[index];
    return Math.min(Math.max(Number(value), lo), hi);
}

/** 21 finite weights inside ts-fsrs's bounds, or null. */
export function sanitizeFittedWeights(weights) {
    if (!Array.isArray(weights) || weights.length !== DEFAULT_FSRS_WEIGHTS.length) return null;
    if (!weights.every((w) => Number.isFinite(Number(w)))) return null;
    return weights.map((w, i) => Math.round(clampWeight(i, w) * 10000) / 10000);
}

/** Recall attempts the fit counts (example cards left out). */
export function countFitReviews(log) {
    return selectReviewLog(log, { sources: FIT_REVIEW_SOURCES }).length;
}

function isRating(value) {
    return [1, 2, 3, 4].includes(Number(value));
}

/**
 * Card histories for replay: every non-example rating counts toward the card's
 * state (a captured card's first rating did move it), but only recall attempts
 * a day or more after the previous rating are scored.
 */
export function buildFitHistories(log) {
    const entries = selectReviewLog(log).filter((e) => typeof e.cardId === 'string' && e.cardId && isRating(e.rating) && Number(e.at) > 0);
    return [...groupReviewLogByCard(entries).values()].map((list) => list.map((e) => ({
        at: Number(e.at),
        rating: Number(e.rating),
        scored: FIT_SOURCE_SET.has(e.source),
    })));
}

function schedulerFor(weights) {
    return fsrs(generatorParameters({
        w: [...weights],
        request_retention: DEFAULT_FSRS_CONFIG.requestRetention,
        maximum_interval: DEFAULT_FSRS_CONFIG.maximumIntervalDays,
        enable_fuzz: false,
        enable_short_term: true,
        learning_steps: [...DEFAULT_FSRS_CONFIG.learningSteps],
        relearning_steps: [...DEFAULT_FSRS_CONFIG.relearningSteps],
    }));
}

function bce(p, recalled) {
    const q = Math.min(Math.max(p, EPS), 1 - EPS);
    return recalled ? -Math.log(q) : -Math.log(1 - q);
}

/**
 * Mean log loss of the recall predictions these weights make, replaying each
 * history. Only entries with at < until are replayed; of those, scored entries
 * with at >= from count.
 */
export function replayLogLoss(histories, weights, { from = 0, until = Infinity } = {}) {
    const scheduler = schedulerFor(weights);
    const decay = weights[DECAY_INDEX];
    let loss = 0;
    let count = 0;
    let steps = 0;
    for (const history of histories) {
        let card = null;
        let lastAt = 0;
        for (const entry of history) {
            if (entry.at >= until) break;
            if (card && card.state !== State.New && entry.scored && entry.at >= from) {
                const t = (entry.at - lastAt) / MS_PER_DAY;
                if (t >= 1 && card.stability > 0) {
                    loss += bce(tsForgettingCurve(decay, t, card.stability), entry.rating > 1);
                    count += 1;
                }
            }
            if (!card) card = createEmptyCard(new Date(entry.at));
            card = scheduler.next(card, new Date(entry.at), entry.rating).card;
            lastAt = entry.at;
            steps += 1;
        }
    }
    return { loss: count ? loss / count : NaN, count, steps };
}

/** The time that splits scored reviews into the older train share and the newer rest. */
export function timeSplitCutoff(histories, trainShare = FSRS_TRAIN_SHARE) {
    const times = [];
    for (const history of histories) {
        for (let i = 1; i < history.length; i += 1) {
            if (history[i].scored && history[i].at - history[i - 1].at >= MS_PER_DAY) times.push(history[i].at);
        }
    }
    if (times.length < 2) return null;
    times.sort((a, b) => a - b);
    const index = Math.min(times.length - 1, Math.max(1, Math.floor(times.length * trainShare)));
    return { cutoff: times[index], scoredCount: times.length };
}

// Golden-section search for the starting stability of one first rating: the
// S that best predicts the outcomes of the next review t days later.
function fitInitialStability(pairs, fallback, decay) {
    if (pairs.length < 3) return fallback;
    const lossAt = (logS) => {
        const s = Math.exp(logS);
        let sum = 0;
        for (const { t, recalled } of pairs) sum += bce(tsForgettingCurve(decay, t, s), recalled);
        // A light pull toward the default keeps a handful of reviews from swinging it far.
        return sum / pairs.length + 0.02 * (logS - Math.log(fallback)) ** 2;
    };
    let lo = Math.log(BOUNDS[0][0] * 100);
    let hi = Math.log(BOUNDS[0][1]);
    const g = (Math.sqrt(5) - 1) / 2;
    let a = hi - g * (hi - lo);
    let b = lo + g * (hi - lo);
    let fa = lossAt(a);
    let fb = lossAt(b);
    for (let i = 0; i < 60; i += 1) {
        if (fa < fb) {
            hi = b; b = a; fb = fa; a = hi - g * (hi - lo); fa = lossAt(a);
        } else {
            lo = a; a = b; fa = fb; b = lo + g * (hi - lo); fb = lossAt(b);
        }
    }
    return Math.exp((lo + hi) / 2);
}

/** w0..w3 from first ratings and the next review a day or more later, before `until`. */
export function pretrainInitialStability(histories, baseWeights = DEFAULT_FSRS_WEIGHTS, { until = Infinity } = {}) {
    const pairs = [[], [], [], []];
    for (const history of histories) {
        const [first, next] = history;
        if (!first || !next || next.at >= until || !next.scored) continue;
        const t = (next.at - first.at) / MS_PER_DAY;
        if (t < 1) continue;
        pairs[first.rating - 1].push({ t, recalled: next.rating > 1 });
    }
    const weights = [...baseWeights];
    for (let r = 0; r < 4; r += 1) {
        weights[r] = clampWeight(r, fitInitialStability(pairs[r], baseWeights[r], baseWeights[DECAY_INDEX]));
    }
    // A better first rating never starts a card off less stable.
    for (let r = 1; r < 4; r += 1) weights[r] = Math.max(weights[r], weights[r - 1]);
    return { weights, pairCounts: pairs.map((p) => p.length) };
}

/**
 * Coordinate descent on w0..w19 from `start`, replaying entries before `until`.
 * `yieldFn` (awaited between evaluations) keeps a long fit from blocking.
 */
export async function fitAllWeights(histories, start, { until = Infinity, maxEvals = 400, yieldFn = null } = {}) {
    const prior = [...DEFAULT_FSRS_WEIGHTS];
    const objective = (w) => {
        const { loss, steps } = replayLogLoss(histories, w, { until });
        let penalty = 0;
        for (let i = 0; i < DECAY_INDEX; i += 1) {
            const [lo, hi] = BOUNDS[i];
            penalty += ((w[i] - prior[i]) / (hi - lo)) ** 2;
        }
        return { value: loss + 0.05 * penalty / DECAY_INDEX, steps };
    };
    let weights = [...start];
    let { value: best, steps } = objective(weights);
    if (!Number.isFinite(best)) return { weights, evals: 1, loss: best };
    const budget = Math.max(20, Math.min(maxEvals, Math.floor(MAX_REPLAY_STEPS / Math.max(1, steps))));
    const stepSize = BOUNDS.map(([lo, hi]) => (hi - lo) * 0.05);
    // The initial stabilities span 0.001..100; step those in log space.
    const logIndex = (i) => i < 4;
    let evals = 1;
    while (evals < budget) {
        let improved = false;
        for (let i = 0; i < DECAY_INDEX && evals < budget; i += 1) {
            for (const dir of [1, -1]) {
                if (evals >= budget) break;
                const trial = [...weights];
                trial[i] = logIndex(i)
                    ? clampWeight(i, weights[i] * Math.exp(dir * Math.min(1, stepSize[i] / 5)))
                    : clampWeight(i, weights[i] + dir * stepSize[i]);
                if (trial[i] === weights[i]) continue;
                if (logIndex(i)) for (let r = 1; r < 4; r += 1) trial[r] = Math.max(trial[r], trial[r - 1]);
                const { value } = objective(trial);
                evals += 1;
                if (yieldFn) await yieldFn();
                if (value < best - 1e-7) {
                    best = value;
                    weights = trial;
                    improved = true;
                    break;
                }
            }
        }
        if (!improved) {
            let any = false;
            for (let i = 0; i < stepSize.length; i += 1) {
                stepSize[i] /= 2;
                if (stepSize[i] > (BOUNDS[i][1] - BOUNDS[i][0]) * 0.002) any = true;
            }
            if (!any) break;
        }
    }
    return { weights, evals, loss: best };
}

function round4(value) {
    return Math.round(Number(value) * 10000) / 10000;
}

/**
 * One fit attempt. Returns the state to keep in `learningState.fsrsFit`:
 * `weights` are the weights to schedule with (null = defaults), `stage` says
 * which fit produced them, and `lastResult` how this attempt went.
 */
export async function runFsrsFit(log, { previous = null, now = Date.now(), maxEvals = 400, yieldFn = null } = {}) {
    const reviewCount = countFitReviews(log);
    const prevWeights = sanitizeFittedWeights(previous?.weights);
    const base = {
        stage: prevWeights ? (previous.stage || 'pretrain') : 'default',
        weights: prevWeights,
        fittedAt: prevWeights ? Number(previous.fittedAt) || 0 : 0,
        fittedReviewCount: prevWeights ? Number(previous.fittedReviewCount) || 0 : 0,
        reviewCount,
        lastAttemptAt: Number(now),
        lastAttemptCount: reviewCount,
        lastResult: 'insufficient',
        validation: previous?.validation || null,
    };
    if (reviewCount < FSRS_PRETRAIN_MIN_REVIEWS) return base;

    const histories = buildFitHistories(log);
    const split = timeSplitCutoff(histories);
    if (!split) return base;
    const current = prevWeights || [...DEFAULT_FSRS_WEIGHTS];
    const baseline = replayLogLoss(histories, current, { from: split.cutoff });
    if (baseline.count < FSRS_MIN_VALIDATION_REVIEWS) return base;

    const stage = reviewCount >= FSRS_FULL_FIT_MIN_REVIEWS ? 'full' : 'pretrain';
    const pre = pretrainInitialStability(histories, DEFAULT_FSRS_WEIGHTS, { until: split.cutoff });
    let candidate = pre.weights;
    if (stage === 'full') {
        candidate = (await fitAllWeights(histories, pre.weights, { until: split.cutoff, maxEvals, yieldFn })).weights;
    }
    candidate = sanitizeFittedWeights(candidate);
    const checked = replayLogLoss(histories, candidate, { from: split.cutoff });
    const validation = {
        heldOutCount: checked.count,
        currentLoss: round4(baseline.loss),
        candidateLoss: round4(checked.loss),
        candidateStage: stage,
    };
    if (Number.isFinite(checked.loss) && checked.loss < baseline.loss - FSRS_MIN_IMPROVEMENT) {
        return {
            ...base,
            stage,
            weights: candidate,
            fittedAt: Number(now),
            fittedReviewCount: reviewCount,
            lastResult: 'adopted',
            validation,
        };
    }
    return { ...base, lastResult: 'kept', validation };
}

/** Whether a fit attempt is worth running now. */
export function shouldRunFsrsFit(fitState, reviewCount) {
    if (reviewCount < FSRS_PRETRAIN_MIN_REVIEWS) return false;
    const last = Number(fitState?.lastAttemptCount) || 0;
    if (!last) return true;
    if (reviewCount >= FSRS_FULL_FIT_MIN_REVIEWS && last < FSRS_FULL_FIT_MIN_REVIEWS) return true;
    return reviewCount - last >= FSRS_REFIT_EVERY;
}

/** A plain-language status line for settings. */
export function describeFsrsFit(fitState, reviewCount = Number(fitState?.reviewCount) || 0) {
    const stage = fitState?.weights ? fitState.stage : 'default';
    let text;
    if (reviewCount < FSRS_PRETRAIN_MIN_REVIEWS) {
        text = `已记录 ${reviewCount} 次复习，攒够 ${FSRS_PRETRAIN_MIN_REVIEWS} 次后开始按你的记忆规律调整复习间隔。`;
    } else if (stage === 'full') {
        text = `复习间隔已按你的 ${fitState.fittedReviewCount} 次复习记录全面调整。`;
    } else if (stage === 'pretrain') {
        text = `已按你的 ${fitState.fittedReviewCount} 次复习记录调整新卡片的第一次间隔；攒够 ${FSRS_FULL_FIT_MIN_REVIEWS} 次后会全面调整。`;
    } else if (fitState?.lastResult === 'kept') {
        text = '试过按你的复习记录调整，但还没有默认设置预测得准，暂时继续用默认设置。';
    } else {
        text = '复习间隔用的是默认设置，复习记录再多一些后会自动尝试调整。';
    }
    const v = fitState?.validation;
    let detail = '';
    if (stage !== 'default' && v && v.currentLoss > 0 && fitState.lastResult === 'adopted') {
        const gain = Math.round((1 - v.candidateLoss / v.currentLoss) * 100);
        if (gain > 0) detail = `在最近 ${v.heldOutCount} 次复习上，预测误差比原来低 ${gain}%。`;
    }
    return { stage, reviewCount, text, detail };
}
