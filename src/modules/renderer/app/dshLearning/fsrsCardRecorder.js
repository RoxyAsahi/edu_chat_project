/**
 * One entry point for every learner-made FSRS card (artifact flashcards, notes
 * recall, selection bar, inline chat quest cards).
 *
 * Every caller sends the same payload: the current subject and topic, the
 * learner's confidence, and the id of the FSRS card being reviewed when there
 * is one. Main reviews that card in place instead of creating a duplicate.
 * Pure payload building is exported for tests; the recorder only adds IPC.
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
    const cardId = clean(card.reviewCardId);
    if (cardId) payload.cardId = cardId.slice(0, 120);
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
    return payload;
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
