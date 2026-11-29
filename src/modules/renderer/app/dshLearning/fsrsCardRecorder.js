/**
 * One entry point for every learner-made FSRS card (artifact flashcards, notes
 * recall, selection bar, inline chat quest cards).
 *
 * Every caller sends the same payload: the current subject and topic, the
 * learner's confidence, and the id of the FSRS card being reviewed when there
 * is one. Main reviews that card in place instead of creating a duplicate.
 * Pure payload building is exported for tests; the recorder only adds IPC.
 *
 * Learning events (pretest answers, variant requests, AI-classmate
 * corrections) use the same session fields, so main keeps a structured record
 * of results that otherwise only reach the composer.
 */

const CONFIDENCE_LEVELS = new Set(['low', 'mid', 'high']);

function clean(value) {
    return String(value ?? '').replace(/\s+/g, ' ').trim();
}

export function normalizeRecordConfidence(value) {
    const level = clean(value).toLowerCase();
    return CONFIDENCE_LEVELS.has(level) ? level : '';
}

/**
 * @param {object} card { reviewCardId?, title?, conceptLabel?, front, back?, rating?, confidence?, sourceCitation? }
 * @param {object} session { currentSelectedItem?, currentTopicId? }
 * @param {object} [options] { agentId?, topicId?, defaultTitle? }
 */
const RECORD_SOURCES = new Set(['review', 'pretest', 'capture']);

export function buildFsrsRecordPayload(card = {}, session = {}, options = {}) {
    const agent = session?.currentSelectedItem || {};
    const payload = {
        agentId: clean(options.agentId) || clean(agent.id),
        topicId: clean(options.topicId) || clean(session?.currentTopicId),
        title: clean(card.title) || clean(options.defaultTitle) || '复习卡',
        front: clean(card.front),
        back: String(card.back ?? '').trim(),
        rating: Math.min(4, Math.max(1, Math.round(Number(card.rating) || 1))),
    };
    const cardId = clean(card.reviewCardId).slice(0, 120);
    // A card id written by the model only counts when /today handed it out.
    const allowed = options.allowedCardIds;
    if (cardId && (!allowed || allowed.has(cardId))) payload.cardId = cardId;
    const conceptLabel = clean(card.conceptLabel);
    if (conceptLabel) payload.conceptLabel = conceptLabel.slice(0, 40);
    // The selected agent is the learner's subject; cards without one used to land in 「综合」.
    // A card from another agent's note keeps main's default instead of borrowing this one.
    const sameAgent = !clean(options.agentId) || clean(options.agentId) === clean(agent.id);
    const subject = clean(card.subject) || (sameAgent ? clean(agent.name) : '');
    if (subject) payload.subject = subject.slice(0, 40);
    const confidence = normalizeRecordConfidence(card.confidence);
    if (confidence) payload.confidence = confidence;
    const sourceCitation = clean(card.sourceCitation);
    if (sourceCitation) payload.sourceCitation = sourceCitation.slice(0, 120);
    const misconceptionTag = clean(card.misconceptionTag);
    if (misconceptionTag) payload.misconceptionTag = misconceptionTag.slice(0, 60);
    // Where the rating came from, so a saved card is not counted as a review.
    const source = clean(card.source || options.source).toLowerCase();
    if (RECORD_SOURCES.has(source)) payload.source = source;
    return payload;
}

/** DOM event any view can dispatch with { detail: { type, ...fields } }. */
export const LEARNING_EVENT = 'unistudy:learning-event';
const LEARNING_EVENT_TYPES = new Set(['pretest.answer', 'variant.requested', 'classmate.reviewed']);

/** Learning event for an inline quest draft (pretest answer or variant request), or null. */
export function learningEventFromQuestDraft(detail = {}) {
    const card = detail?.card || {};
    if (detail?.pretestLine) {
        const rating = Number(detail.rating ?? card.rating);
        const isCorrect = typeof detail.isCorrect === 'boolean' ? detail.isCorrect : rating >= 3;
        return {
            type: 'pretest.answer',
            title: card.title,
            conceptLabel: card.conceptTag,
            isCorrect,
            confidence: detail.confidence,
            ...(rating >= 1 && rating <= 4 ? { rating } : {}),
        };
    }
    if (detail?.variant) {
        return {
            type: 'variant.requested',
            conceptLabel: card.conceptTag || card.title,
            sourceCardId: card.reviewCardId,
            question: card.type === 'active_recall' ? card.front : card.prompt,
        };
    }
    return null;
}

/** Whitelisted payload for dsh:record-learning-event, with the current subject and topic. */
export function buildLearningEventPayload(event = {}, session = {}) {
    const type = clean(event?.type);
    if (!LEARNING_EVENT_TYPES.has(type)) return null;
    const agent = session?.currentSelectedItem || {};
    const payload = {
        type,
        agentId: clean(agent.id),
        topicId: clean(session?.currentTopicId),
        subject: clean(agent.name).slice(0, 40),
        conceptLabel: clean(event.conceptLabel).slice(0, 40),
    };
    if (type === 'pretest.answer') {
        payload.title = clean(event.title).slice(0, 80);
        payload.isCorrect = event.isCorrect === true;
        const rating = Number(event.rating);
        if ([1, 2, 3, 4].includes(rating)) payload.rating = rating;
        const confidence = normalizeRecordConfidence(event.confidence);
        if (confidence) payload.confidence = confidence;
    } else if (type === 'variant.requested') {
        payload.sourceCardId = clean(event.sourceCardId).slice(0, 120);
        payload.question = clean(event.question).slice(0, 120);
    } else {
        payload.foundCount = Math.max(0, Math.round(Number(event.foundCount) || 0));
        payload.totalCount = Math.max(0, Math.round(Number(event.totalCount) || 0));
    }
    return payload;
}

// Card ids the /today plan put into the request this session. Inline chat cards
// are model output, so only these ids may name an existing card.
const plannedCardIds = new Set();
const PLANNED_CARD_IDS_MAX = 200;

export function rememberPlannedCardIds(ids = []) {
    for (const id of ids) {
        const value = clean(id).slice(0, 120);
        if (!value) continue;
        plannedCardIds.delete(value);
        plannedCardIds.add(value);
    }
    while (plannedCardIds.size > PLANNED_CARD_IDS_MAX) plannedCardIds.delete(plannedCardIds.values().next().value);
}

export function getPlannedCardIds() {
    return plannedCardIds;
}

export function createLearningEventRecorder({ chatAPI, getSession } = {}) {
    return async function recordLearningEvent(event) {
        if (typeof chatAPI?.dshRecordLearningEvent !== 'function') return null;
        const payload = buildLearningEventPayload(event, getSession?.() || {});
        if (!payload) return null;
        return chatAPI.dshRecordLearningEvent(payload);
    };
}

export function createFsrsCardRecorder({ chatAPI, getSession, onRecorded } = {}) {
    return async function recordFsrsCard(card, options = {}) {
        if (!clean(card?.front) && !clean(card?.reviewCardId)) return null;
        if (typeof chatAPI?.dshFsrsRecordCard !== 'function') return null;
        const payload = buildFsrsRecordPayload(card, getSession?.() || {}, options);
        const result = await chatAPI.dshFsrsRecordCard(payload);
        onRecorded?.(result);
        return result;
    };
}
