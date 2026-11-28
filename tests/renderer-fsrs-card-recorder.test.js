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
