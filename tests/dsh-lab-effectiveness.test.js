const test = require('node:test');
const assert = require('assert/strict');

const load = () => import('../src/modules/main/dsh/labEffectiveness.mjs');

const MIN = 60 * 1000;
const lab = (ts, kind = 'pendulum') => ({ ts, type: 'lab.telemetry', payload: { cardId: `inline_lab:${kind}`, labState: { labKind: kind } } });
const review = (ts, rating) => ({ ts, type: 'fsrs.review', payload: { rating } });
const answer = (ts, isCorrect) => ({ ts, type: 'quest.answer', payload: { isCorrect } });

test('answers shortly after a lab count as follow-ups; others form the baseline', async () => {
    const { summarizeLabEffectiveness } = await load();
    const log = [
        review(0, 1), review(1 * MIN, 2), review(2 * MIN, 3), review(3 * MIN, 1),
        lab(10 * MIN), lab(10 * MIN + 30000), lab(11 * MIN),
        review(13 * MIN, 3), answer(14 * MIN, true), review(15 * MIN, 4), review(16 * MIN, 2),
        review(60 * MIN, 1),
    ];
    const { labs, baseline, totalLabEvents } = summarizeLabEffectiveness(log);
    assert.equal(totalLabEvents, 3);
    assert.equal(labs.length, 1);
    const [p] = labs;
    assert.equal(p.labKind, 'pendulum');
    assert.equal(p.inline, true);
    assert.equal(p.interactions, 3);
    assert.equal(p.sessions, 1);
    assert.equal(p.activeMinutes, 1);
    assert.equal(p.followupCount, 4);
    assert.equal(p.followupCorrect, 3);
    assert.equal(p.followupAccuracy, 0.75);
    assert.deepEqual(baseline, { count: 5, correct: 1, accuracy: 0.2 });
    assert.equal(p.verdict, '用完后正确率高于平时');
});

test('separate sessions add up and the latest lab gets the follow-up', async () => {
    const { summarizeLabEffectiveness } = await load();
    const log = [
        lab(0, 'optics_inline'), lab(2 * MIN, 'optics_inline'),
        lab(30 * MIN, 'optics_inline'),
        { ts: 31 * MIN, type: 'lab.telemetry', payload: { cardId: 'quest_card_1', labState: { labKind: 'cone_3d' } } },
        review(32 * MIN, 3),
    ];
    const { labs } = summarizeLabEffectiveness(log);
    const optics = labs.find((l) => l.labKind === 'optics_inline');
    const cone = labs.find((l) => l.labKind === 'cone_3d');
    assert.equal(optics.sessions, 2);
    assert.equal(optics.activeMinutes, 2.3);
    assert.equal(optics.followupCount, 0);
    assert.equal(cone.label, '3D 圆锥体积');
    assert.equal(cone.inline, false);
    assert.equal(cone.followupCount, 1);
    assert.equal(cone.verdict, '样本太少，先别下结论');
    assert.equal(labs[0].labKind, 'cone_3d', 'most recent first');
});

test('empty or junk input gives an empty summary', async () => {
    const { summarizeLabEffectiveness } = await load();
    assert.deepEqual(summarizeLabEffectiveness(undefined), { labs: [], baseline: { count: 0, correct: 0, accuracy: null }, totalLabEvents: 0 });
    const res = summarizeLabEffectiveness([{ type: 'lab.telemetry' }, { ts: 1, type: 'fsrs.review', payload: {} }, null]);
    assert.equal(res.labs.length, 0);
    assert.equal(res.baseline.count, 0);
});
