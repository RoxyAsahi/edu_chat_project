const test = require('node:test');
const assert = require('assert/strict');

const loadEngine = () => import('../src/modules/main/dsh/fsrsEngine.mjs');
const NOW = 1700000000000;

test('engine runs FSRS-6 (21 weights) and keeps the forgetting curve at 90% after S days', async () => {
    const m = await loadEngine();
    assert.equal(m.FSRS_VERSION, 6);
    assert.equal(m.DEFAULT_FSRS_WEIGHTS.length, 21);
    assert.equal(m.FSRS_DECAY, -m.DEFAULT_FSRS_WEIGHTS[20]);
    assert.ok(Math.abs(m.computeRetrievability(12, 12) - 0.9) < 1e-9);
    assert.equal(m.computeRetrievability(3, 0), 0);
    assert.equal(m.computeNextInterval(10, 0.9), 10);
    assert.ok(m.computeRetrievability(30, 10) < m.computeRetrievability(5, 10));
});

test('new card: 忘了 and 模糊 stay in a short step, 记得 and 秒杀 go to day-scale intervals', async () => {
    const m = await loadEngine();
    const card = m.createFSRSCard({ id: 'c1', conceptId: 'k1', front: 'Q' }, NOW);
    assert.equal(card.learningSteps, 0);

    const again = m.scheduleReview(card, m.RATINGS.AGAIN, NOW);
    assert.equal(again.card.state, m.CARD_STATES.LEARNING);
    assert.equal(again.card.dueAt - NOW, 10 * m.MS_PER_MINUTE);
    assert.equal(again.intervalLabel, '10 分钟后');

    const hard = m.scheduleReview(card, m.RATINGS.HARD, NOW);
    assert.equal(hard.card.state, m.CARD_STATES.LEARNING);
    assert.ok(hard.card.dueAt - NOW < m.MS_PER_DAY);

    const good = m.scheduleReview(card, m.RATINGS.GOOD, NOW);
    const easy = m.scheduleReview(card, m.RATINGS.EASY, NOW);
    assert.equal(good.card.state, m.CARD_STATES.REVIEW);
    assert.ok(good.nextIntervalDays >= 1);
    assert.ok(easy.nextIntervalDays > good.nextIntervalDays);
    assert.equal(good.card.reps, 1);
    assert.equal(good.card.lastReviewAt, NOW);
    assert.equal(good.card.fsrsVersion, 6);
    assert.equal(good.retrievabilityBefore, 1);
    // Card identity and content survive scheduling.
    assert.equal(good.card.id, 'c1');
    assert.equal(good.card.front, 'Q');
    assert.throws(() => m.scheduleReview(card, 5, NOW), /Invalid FSRS rating/);
});

test('review card: ratings order the intervals and 忘了 counts a lapse', async () => {
    const m = await loadEngine();
    const first = m.scheduleReview(m.createFSRSCard({ id: 'c2' }, NOW), m.RATINGS.GOOD, NOW).card;
    const later = NOW + first.scheduledDays * m.MS_PER_DAY;
    const previews = m.previewAllRatings(first, later);
    assert.deepEqual(previews.map((p) => p.label), ['忘了', '模糊', '记得', '秒杀']);

    const days = [2, 3, 4].map((r) => m.scheduleReview(first, r, later).nextIntervalDays);
    assert.ok(days[0] <= days[1] && days[1] < days[2], `intervals ${days}`);

    const lapse = m.scheduleReview(first, m.RATINGS.AGAIN, later);
    assert.equal(lapse.card.state, m.CARD_STATES.RELEARNING);
    assert.equal(lapse.card.lapses, 1);
    assert.ok(lapse.card.stability < first.stability);
    assert.ok(lapse.retrievabilityBefore > 0.85 && lapse.retrievabilityBefore <= 0.91);
});

test('cards saved by the old FSRS-4.5 engine keep scheduling without migration', async () => {
    const m = await loadEngine();
    const legacy = {
        id: 'old', conceptId: 'k', conceptLabel: '旧卡', subject: '物理', front: 'F', back: 'B',
        state: 'review', difficulty: 6.1, stability: 5.2, reps: 3, lapses: 1,
        elapsedDays: 4, scheduledDays: 5, lastReviewAt: NOW - 5 * m.MS_PER_DAY, dueAt: NOW,
        createdAt: NOW - 20 * m.MS_PER_DAY, misconceptionTags: ['x'],
    };
    assert.ok(m.getCardRetrievability(legacy, NOW) > 0.85);
    const next = m.scheduleReview(legacy, m.RATINGS.GOOD, NOW);
    assert.equal(next.card.state, 'review');
    assert.ok(next.card.stability > legacy.stability);
    assert.ok(next.nextIntervalDays > legacy.scheduledDays);
    assert.equal(next.card.reps, 4);
    assert.equal(next.card.lapses, 1);
    assert.deepEqual(next.card.misconceptionTags, ['x']);

    const legacyLearning = { ...legacy, state: 'learning', stability: 1.4, scheduledDays: 1, lastReviewAt: NOW - 12 * 60 * m.MS_PER_MINUTE };
    const graduated = m.scheduleReview(legacyLearning, m.RATINGS.GOOD, NOW);
    assert.equal(graduated.card.state, 'review');
    assert.ok(graduated.nextIntervalDays >= 1);
});

test('custom config with old 17-weight FSRS-4.5 parameters is still accepted', async () => {
    const m = await loadEngine();
    const originalLog = console.log;
    console.log = () => {};
    try {
        const config = {
            ...m.DEFAULT_FSRS_CONFIG,
            requestRetention: 0.85,
            weights: [0.4872, 1.4003, 3.7145, 13.8206, 5.1618, 1.2298, 0.8975, 0.031, 1.6474, 0.1367, 1.0461, 2.1072, 0.0793, 0.3246, 1.587, 0.2272, 2.8755],
        };
        const result = m.scheduleReview(m.createFSRSCard({ id: 'w' }, NOW), m.RATINGS.GOOD, NOW, config);
        assert.equal(result.card.state, 'review');
        assert.ok(result.nextIntervalDays >= 1);
    } finally {
        console.log = originalLog;
    }
});
