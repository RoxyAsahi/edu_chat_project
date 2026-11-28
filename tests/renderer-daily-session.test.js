const test = require('node:test');
const assert = require('assert/strict');

const load = () => import('../src/modules/renderer/app/dshLearning/dailySession.js');

const card = (id, conceptId, dueAt, extra = {}) => ({
    id, conceptId, conceptLabel: conceptId, front: `题 ${id}`, dueAt, retrievability: 0.5, ...extra,
});

test('interleaveByConcept never repeats a concept while another is waiting', async () => {
    const { interleaveByConcept } = await load();
    const out = interleaveByConcept([
        card('a1', 'A', 1), card('a2', 'A', 2), card('a3', 'A', 3), card('b1', 'B', 4), card('c1', 'C', 5),
    ]);
    assert.equal(out.length, 5);
    for (let i = 1; i < 3; i += 1) assert.notEqual(out[i].conceptId, out[i - 1].conceptId);
    assert.deepEqual(out.filter((c) => c.conceptId === 'A').map((c) => c.id), ['a1', 'a2', 'a3'], 'keeps overdue order within a concept');
    assert.deepEqual(interleaveByConcept([]), []);
});

test('buildDailySessionPlan caps reviews, skips focus already covered, adds one new step', async () => {
    const { buildDailySessionPlan } = await load();
    const dueCards = Array.from({ length: 9 }, (_, i) => card(`c${i}`, i % 2 ? 'A' : 'B', i));
    const plan = buildDailySessionPlan({
        dueCards,
        nextSteps: [
            { kind: 'review', label: 'A' },
            { kind: 'repair', label: 'A', reason: 'weak' },
            { kind: 'repair', label: '受力分析', reason: 'weak' },
            { kind: 'advance', label: '动量守恒', reason: 'ready' },
        ],
    });
    assert.equal(plan.reviews.length, 6);
    assert.deepEqual(plan.focus.map((f) => f.label), ['受力分析']);
    assert.equal(plan.advance.label, '动量守恒');
    assert.equal(plan.isEmpty, false);
    assert.ok(plan.minutes > 0);
    assert.equal(buildDailySessionPlan({}).isEmpty, true);
});

test('buildDailySessionRequest lists the plan and asks for one card at a time', async () => {
    const { buildDailySessionPlan, buildDailySessionRequest, DAILY_SESSION_HEADER } = await load();
    const plan = buildDailySessionPlan({
        dueCards: [card('x', 'A', 1), card('y', 'B', 2)],
        nextSteps: [{ kind: 'advance', label: '动量守恒' }],
    });
    const text = buildDailySessionRequest(plan);
    assert.ok(text.startsWith(DAILY_SESSION_HEADER));
    assert.match(text, /复习 2 道/);
    assert.match(text, /题 x［A］/);
    assert.match(text, /动量守恒/);
    assert.match(text, /todo_write/);
    assert.match(text, /每次只出一张 quest-card/);
    assert.match(buildDailySessionRequest(buildDailySessionPlan({})), /先问我想学什么/);
});

test('session request names each review card id so ratings go back to that card', async () => {
    const { buildDailySessionPlan, buildDailySessionRequest } = await load();
    const plan = buildDailySessionPlan({ dueCards: [card('seed_fsrs_a', 'c1', 1)] });
    const text = buildDailySessionRequest(plan);
    assert.match(text, /（卡号 seed_fsrs_a）/);
    assert.match(text, /"reviewCardId":"卡号"/);
});

test('buildDailySessionPlan leaves example cards out of the day', async () => {
    const { buildDailySessionPlan } = await load();
    const plan = buildDailySessionPlan({
        dueCards: [card('d1', 'A', 1, { demo: true }), card('r1', 'B', 2)],
    });
    assert.deepEqual(plan.reviews.map((r) => r.id || r.cardId), ['r1']);
});
