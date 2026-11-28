const test = require('node:test');
const assert = require('assert/strict');

async function load() {
    return import('../src/modules/renderer/app/dshLearning/fsrsCardRecorder.js');
}

const session = { currentSelectedItem: { id: 'agent_math', name: '数学' }, currentTopicId: 'topic_1' };

test('payload carries subject, topic, confidence and the reviewed card id', async () => {
    const { buildFsrsRecordPayload } = await load();
    const payload = buildFsrsRecordPayload({
        reviewCardId: 'seed_fsrs_cone', front: ' 圆锥体积？ ', back: 'V=1/3Sh', rating: 9, confidence: 'HIGH', conceptLabel: '圆锥体积',
    }, session, { defaultTitle: '对话回忆卡' });
    assert.deepEqual(payload, {
        agentId: 'agent_math',
        topicId: 'topic_1',
        title: '对话回忆卡',
        front: '圆锥体积？',
        back: 'V=1/3Sh',
        rating: 4,
        cardId: 'seed_fsrs_cone',
        conceptLabel: '圆锥体积',
        subject: '数学',
        confidence: 'high',
    });
});

test('a note from another agent does not borrow the current subject', async () => {
    const { buildFsrsRecordPayload } = await load();
    const payload = buildFsrsRecordPayload({ front: 'Q', rating: 2 }, session, { agentId: 'agent_physics' });
    assert.equal(payload.agentId, 'agent_physics');
    assert.equal(payload.subject, undefined);
    assert.equal(payload.cardId, undefined);
    assert.equal(payload.confidence, undefined);
});

test('recorder sends one IPC call and notifies; skips empty cards', async () => {
    const { createFsrsCardRecorder } = await load();
    const calls = [];
    let notified = 0;
    const record = createFsrsCardRecorder({
        chatAPI: { dshFsrsRecordCard: async (p) => { calls.push(p); return { card: { id: 'x' } }; } },
        getSession: () => session,
        onRecorded: () => { notified += 1; },
    });
    assert.equal(await record({ front: '' }), null);
    const result = await record({ front: 'Q', rating: 3 });
    assert.deepEqual(result, { card: { id: 'x' } });
    assert.equal(calls.length, 1);
    assert.equal(notified, 1);
});

test('payload keeps the misconception tag of the wrong option, capped', async () => {
    const { buildFsrsRecordPayload } = await load();
    const payload = buildFsrsRecordPayload({ front: '题', rating: 1, misconceptionTag: ` ${'把加速度当速度'.repeat(20)} ` }, session);
    assert.equal(payload.misconceptionTag.length, 60);
    assert.ok(payload.misconceptionTag.startsWith('把加速度当速度'));
    assert.equal('misconceptionTag' in buildFsrsRecordPayload({ front: '题', rating: 3 }, session), false);
});

test('quest drafts map to pretest and variant learning events; plain drafts to none', async () => {
    const { learningEventFromQuestDraft, buildLearningEventPayload } = await load();
    const pre = learningEventFromQuestDraft({ pretestLine: 'x', card: { title: '前测', conceptTag: '圆锥' }, isCorrect: false, confidence: 'high' });
    assert.equal(pre.type, 'pretest.answer');
    assert.equal(pre.isCorrect, false);
    const recall = learningEventFromQuestDraft({ pretestLine: 'x', card: { conceptTag: '圆锥' }, rating: 3 });
    assert.equal(recall.isCorrect, true);
    assert.equal(recall.rating, 3);
    const variant = learningEventFromQuestDraft({ variant: true, card: { conceptTag: '圆锥', reviewCardId: 'c9', prompt: '问' } });
    assert.deepEqual(variant, { type: 'variant.requested', conceptLabel: '圆锥', sourceCardId: 'c9', question: '问' });
    assert.equal(learningEventFromQuestDraft({ text: 'hi', card: {} }), null);

    const payload = buildLearningEventPayload(pre, session);
    assert.equal(payload.subject, '数学');
    assert.equal(payload.topicId, 'topic_1');
    assert.equal(payload.confidence, 'high');
    assert.equal(buildLearningEventPayload({ type: 'evil' }, session), null);
    const cls = buildLearningEventPayload({ type: 'classmate.reviewed', foundCount: '2', totalCount: 3.4 }, session);
    assert.equal(cls.foundCount, 2);
    assert.equal(cls.totalCount, 3);
});

test('a model-written card id is kept only when /today handed it out', async () => {
    const { buildFsrsRecordPayload, rememberPlannedCardIds, getPlannedCardIds } = await load();
    rememberPlannedCardIds(['plan_card', '', null]);
    const allowedCardIds = getPlannedCardIds();
    const planned = buildFsrsRecordPayload({ reviewCardId: 'plan_card', front: 'Q' }, session, { allowedCardIds });
    assert.equal(planned.cardId, 'plan_card');
    const invented = buildFsrsRecordPayload({ reviewCardId: 'someone_else', front: 'Q' }, session, { allowedCardIds });
    assert.equal(invented.cardId, undefined);
    assert.equal(getPlannedCardIds().has(''), false);
});
