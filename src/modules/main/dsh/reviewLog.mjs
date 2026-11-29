// Append-only review log: one entry per FSRS rating, kept in learning-state.json
// under `reviewLog`. Unlike telemetryLog (capped at 500) and a card's
// confidenceLog (capped, only with confidence), this log is never trimmed and
// survives card deletion (entries are only marked `deleted`). It is the input a
// later per-learner FSRS parameter fit will read, grouped by card id.
//
// Pure functions only: no file access here.

const MS_PER_DAY = 24 * 60 * 60 * 1000;

/**
 * Where a rating came from. Fitting should be able to keep only the learner's
 * own ratings (`review`, `selftest`).
 * - review:   the learner rated or answered a card (review page, inline chat card)
 * - selftest: closed-book /exam self-test grading
 * - quest:    a Quest card answer graded by the app
 * - unlock:   "show the full solution" in guided learning
 * - model:    a rating the tutor model gave on the learner's behalf
 */
export const REVIEW_LOG_SOURCES = Object.freeze(['review', 'selftest', 'quest', 'unlock', 'model']);
const SOURCE_SET = new Set(REVIEW_LOG_SOURCES);

export function normalizeReviewSource(value, fallback = 'review') {
    const s = String(value || '').trim().toLowerCase();
    return SOURCE_SET.has(s) ? s : fallback;
}

function round3(value) {
    return Math.round(Number(value) * 1000) / 1000;
}

function isDemoCardLike(card, cardId = '') {
    return card?.demo === true || String(card?.id || cardId || '').startsWith('seed_fsrs_');
}

/** The entry for one rating, from the card as it was before this review. */
export function buildReviewLogEntry(cardBefore, rating, now = Date.now(), { source, confidence } = {}) {
    const last = Number(cardBefore?.lastReviewAt) || 0;
    const entry = {
        cardId: String(cardBefore?.id || ''),
        conceptId: String(cardBefore?.conceptId || ''),
        at: Number(now),
        rating: Number(rating),
        state: String(cardBefore?.state || 'new'),
        elapsedDays: last > 0 ? round3(Math.max(0, (Number(now) - last) / MS_PER_DAY)) : 0,
        source: normalizeReviewSource(source),
    };
    if (confidence) entry.confidence = confidence;
    if (isDemoCardLike(cardBefore)) entry.demo = true;
    return entry;
}

export function appendReviewLog(state, entry) {
    if (!Array.isArray(state.reviewLog)) state.reviewLog = [];
    state.reviewLog.push(entry);
    return entry;
}

/** Deleting a card keeps its history; the entries are only marked. */
export function markReviewLogDeleted(state, cardIds, now = Date.now()) {
    const ids = cardIds instanceof Set ? cardIds : new Set(cardIds || []);
    let marked = 0;
    for (const entry of Array.isArray(state?.reviewLog) ? state.reviewLog : []) {
        if (!entry || entry.deleted || !ids.has(entry.cardId)) continue;
        entry.deleted = true;
        entry.deletedAt = Number(now);
        marked += 1;
    }
    return marked;
}

/**
 * For a state written before the log existed: rebuild what we can from the
 * fsrs.review telemetry events and each card's confidenceLog. Entries are
 * marked `backfilled`; the card state before each review is not known there.
 */
export function backfillReviewLog(state) {
    const cards = new Map((Array.isArray(state?.cards) ? state.cards : []).map((c) => [String(c?.id || ''), c]));
    const raw = [];
    for (const event of Array.isArray(state?.telemetryLog) ? state.telemetryLog : []) {
        if (event?.type !== 'fsrs.review') continue;
        const p = event.payload || {};
        const rating = Number(p.rating);
        const at = Number(event.ts);
        if (!p.cardId || ![1, 2, 3, 4].includes(rating) || !(at > 0)) continue;
        raw.push({
            cardId: String(p.cardId),
            conceptId: String(p.conceptId || ''),
            at,
            rating,
            source: normalizeReviewSource(p.source),
            confidence: p.confidence || '',
        });
    }
    // Older reviews may have rolled out of telemetry but still be on the card.
    for (const [cardId, card] of cards) {
        for (const item of Array.isArray(card?.confidenceLog) ? card.confidenceLog : []) {
            const at = Number(item?.at);
            const rating = Number(item?.rating);
            if (!(at > 0) || ![1, 2, 3, 4].includes(rating)) continue;
            if (raw.some((r) => r.cardId === cardId && Math.abs(r.at - at) < 2000)) continue;
            raw.push({ cardId, conceptId: String(card.conceptId || ''), at, rating, source: 'review', confidence: item.confidence || '' });
        }
    }
    raw.sort((a, b) => a.at - b.at);
    const lastAt = new Map();
    return raw.map((r) => {
        const prev = lastAt.get(r.cardId) || 0;
        lastAt.set(r.cardId, r.at);
        const card = cards.get(r.cardId);
        const entry = {
            cardId: r.cardId,
            conceptId: r.conceptId || String(card?.conceptId || ''),
            at: r.at,
            rating: r.rating,
            state: prev ? '' : 'new',
            elapsedDays: prev ? round3((r.at - prev) / MS_PER_DAY) : 0,
            source: r.source,
            backfilled: true,
        };
        if (r.confidence) entry.confidence = r.confidence;
        if (isDemoCardLike(card, r.cardId)) entry.demo = true;
        if (!card) entry.deleted = true;
        return entry;
    });
}

/**
 * Entries for analysis or fitting. Defaults leave out example cards; pass
 * `sources` to keep only some rating sources.
 */
export function selectReviewLog(log, { sources = null, includeDemo = false, includeDeleted = true, since = 0 } = {}) {
    const keep = Array.isArray(sources) && sources.length ? new Set(sources.map((s) => normalizeReviewSource(s, ''))) : null;
    return (Array.isArray(log) ? log : []).filter((entry) => entry
        && (includeDemo || !entry.demo)
        && (includeDeleted || !entry.deleted)
        && (!keep || keep.has(entry.source))
        && Number(entry.at) >= Number(since || 0));
}

/** Entries grouped by card, each group in time order (the shape a fitter wants). */
export function groupReviewLogByCard(entries) {
    const groups = new Map();
    for (const entry of entries || []) {
        if (!groups.has(entry.cardId)) groups.set(entry.cardId, []);
        groups.get(entry.cardId).push(entry);
    }
    for (const list of groups.values()) list.sort((a, b) => a.at - b.at);
    return groups;
}
