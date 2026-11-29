const test = require('node:test');
const assert = require('assert/strict');

const loadFit = () => import('../src/modules/main/dsh/fsrsFitting.mjs');
const loadEngine = () => import('../src/modules/main/dsh/fsrsEngine.mjs');
const DAY = 24 * 60 * 60 * 1000;
const r4 = (w) => Math.round(w * 10000) / 10000;

// A seeded generator so every run simulates the same learner.
function rng(seed) {
    let x = seed >>> 0;
    return () => {
        x = (x + 0x6d2b79f5) >>> 0;
        let t = x;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

// A learner whose memory follows `trueWeights`: each card is reviewed when the
// app's default schedule says it is due, and recalled with the true probability.
async function simulateLog({ trueWeights, cards, reviewsPerCard, seed = 7 }) {
    const ts = await import('ts-fsrs');
    const opts = { enable_short_term: true, learning_steps: ['10m'], relearning_steps: ['10m'] };
    const truth = ts.fsrs(ts.generatorParameters({ ...opts, w: trueWeights }));
    const app = ts.fsrs(ts.generatorParameters(opts));
    const random = rng(seed);
    const log = [];
    const start = Date.UTC(2026, 0, 1);
    for (let c = 0; c < cards; c += 1) {
        let at = start + c * 3 * 60 * 60 * 1000;
        let truthCard = ts.createEmptyCard(new Date(at));
        let appCard = ts.createEmptyCard(new Date(at));
        let lastAt = 0;
        for (let i = 0; i < reviewsPerCard; i += 1) {
            let rating;
            if (!lastAt) {
                rating = random() < 0.25 ? 1 : 3;
            } else {
                const t = (at - lastAt) / DAY;
                const p = truthCard.stability > 0 ? ts.forgetting_curve(trueWeights[20], t, truthCard.stability) : 0.5;
                rating = random() < p ? 3 : 1;
            }
            log.push({ cardId: `card_${c}`, at, rating, source: 'review', state: lastAt ? 'review' : 'new' });
            truthCard = truth.next(truthCard, new Date(at), rating).card;
            appCard = app.next(appCard, new Date(at), rating).card;
            lastAt = at;
            at = Math.max(appCard.due.getTime(), at + 10 * 60 * 1000) + Math.floor(random() * 6 * 60 * 60 * 1000);
        }
    }
    return log;
}

test('below the first threshold nothing is fitted and the status says how many are needed', async () => {
    const { runFsrsFit, describeFsrsFit, shouldRunFsrsFit, FSRS_PRETRAIN_MIN_REVIEWS } = await loadFit();
    const log = Array.from({ length: 20 }, (_, i) => ({ cardId: `c${i}`, at: 1e12 + i * DAY, rating: 3, source: 'review' }));
    const fit = await runFsrsFit(log, { now: 1 });
    assert.equal(fit.weights, null);
    assert.equal(fit.lastResult, 'insufficient');
    assert.equal(shouldRunFsrsFit(null, 20), false);
    assert.equal(shouldRunFsrsFit(null, FSRS_PRETRAIN_MIN_REVIEWS), true);
    assert.match(describeFsrsFit(fit, 20).text, new RegExp(`已记录 20 次.*${FSRS_PRETRAIN_MIN_REVIEWS}`));
});

test('example cards and non-recall ratings do not count toward the thresholds', async () => {
    const { countFitReviews } = await loadFit();
    const log = [
        { cardId: 'a', at: 1, rating: 3, source: 'review' },
        { cardId: 'b', at: 2, rating: 3, source: 'capture' },
        { cardId: 'c', at: 3, rating: 3, source: 'unlock' },
        { cardId: 'seed', at: 4, rating: 3, source: 'review', demo: true },
        { cardId: 'd', at: 5, rating: 2, source: 'selftest' },
    ];
    assert.equal(countFitReviews(log), 2);
});

test('a learner who remembers new cards much longer gets larger starting stabilities', async () => {
    const { runFsrsFit, describeFsrsFit, FSRS_FULL_FIT_MIN_REVIEWS } = await loadFit();
    const { DEFAULT_FSRS_WEIGHTS } = await loadEngine();
    const trueWeights = [...DEFAULT_FSRS_WEIGHTS];
    trueWeights[0] = 2.5;
    trueWeights[1] = 6;
    trueWeights[2] = 12;
    trueWeights[3] = 30;
    const log = await simulateLog({ trueWeights, cards: 190, reviewsPerCard: 2 });
    assert.ok(log.length < FSRS_FULL_FIT_MIN_REVIEWS);
    const fit = await runFsrsFit(log, { now: 2 });
    assert.equal(fit.lastResult, 'adopted', JSON.stringify(fit.validation));
    assert.equal(fit.stage, 'pretrain');
    assert.ok(fit.validation.candidateLoss < fit.validation.currentLoss);
    assert.ok(fit.weights[2] > DEFAULT_FSRS_WEIGHTS[2], `w2 ${fit.weights[2]}`);
    // Only the starting stabilities move in this stage.
    assert.deepEqual(fit.weights.slice(4), DEFAULT_FSRS_WEIGHTS.slice(4).map(r4));
    assert.match(describeFsrsFit(fit).text, /第一次间隔/);
    assert.match(describeFsrsFit(fit).detail, /预测误差比原来低/);
});

test('with enough reviews the full fit runs and only switches when the held-out reviews improve', async () => {
    const { runFsrsFit, describeFsrsFit, FSRS_FULL_FIT_MIN_REVIEWS } = await loadFit();
    const { DEFAULT_FSRS_WEIGHTS } = await loadEngine();
    const trueWeights = [...DEFAULT_FSRS_WEIGHTS];
    trueWeights[0] = 1.5;
    trueWeights[2] = 8;
    trueWeights[8] = 1.2; // slower stability growth after a success
    const log = await simulateLog({ trueWeights, cards: 110, reviewsPerCard: 5, seed: 11 });
    assert.ok(log.length >= FSRS_FULL_FIT_MIN_REVIEWS);
    let yields = 0;
    const fit = await runFsrsFit(log, { now: 3, maxEvals: 120, yieldFn: async () => { yields += 1; } });
    assert.equal(fit.validation.candidateStage, 'full');
    assert.ok(yields > 0, 'a long fit yields between evaluations');
    if (fit.lastResult === 'adopted') {
        assert.equal(fit.stage, 'full');
        assert.ok(fit.validation.candidateLoss < fit.validation.currentLoss - 0.002);
        assert.equal(fit.weights[20], r4(DEFAULT_FSRS_WEIGHTS[20]), 'decay stays fixed');
        assert.match(describeFsrsFit(fit).text, /全面调整/);
    } else {
        assert.equal(fit.lastResult, 'kept');
        assert.equal(fit.weights, null);
    }
});

test('a fit that does not beat the weights in use keeps them', async () => {
    const { runFsrsFit, describeFsrsFit } = await loadFit();
    const { DEFAULT_FSRS_WEIGHTS } = await loadEngine();
    const log = await simulateLog({ trueWeights: [...DEFAULT_FSRS_WEIGHTS], cards: 100, reviewsPerCard: 3, seed: 3 });
    const previous = { stage: 'pretrain', weights: DEFAULT_FSRS_WEIGHTS.map(r4), fittedAt: 9, fittedReviewCount: 200 };
    const fit = await runFsrsFit(log, { now: 4, previous });
    assert.notEqual(fit.lastResult, 'insufficient');
    if (fit.lastResult === 'kept') {
        assert.deepEqual(fit.weights, previous.weights);
        assert.equal(fit.fittedReviewCount, 200);
    }
    assert.ok(describeFsrsFit(fit).text.length > 0);
});

test('the next attempt waits for more reviews, except when the full-fit threshold is crossed', async () => {
    const { shouldRunFsrsFit, FSRS_REFIT_EVERY, FSRS_FULL_FIT_MIN_REVIEWS } = await loadFit();
    assert.equal(shouldRunFsrsFit({ lastAttemptCount: 60 }, 60 + FSRS_REFIT_EVERY - 1), false);
    assert.equal(shouldRunFsrsFit({ lastAttemptCount: 60 }, 60 + FSRS_REFIT_EVERY), true);
    assert.equal(shouldRunFsrsFit({ lastAttemptCount: FSRS_FULL_FIT_MIN_REVIEWS - 10 }, FSRS_FULL_FIT_MIN_REVIEWS), true);
});

test('stored weights are checked before use', async () => {
    const { sanitizeFittedWeights } = await loadFit();
    assert.equal(sanitizeFittedWeights([1, 2, 3]), null);
    assert.equal(sanitizeFittedWeights(new Array(21).fill('x')), null);
    const w = sanitizeFittedWeights(new Array(21).fill(1000));
    assert.equal(w.length, 21);
    assert.ok(w[0] <= 100 && w[7] <= 0.75);
});

function chainable() {
    const fn = function () { return proxy; };
    const proxy = new Proxy(fn, { get: (_t, key) => (key === 'then' ? undefined : proxy), apply: () => proxy });
    return proxy;
}

test('a review that crosses the threshold fits in the background, saves it and schedules with it', async () => {
    const fs = require('node:fs/promises');
    const os = require('node:os');
    const path = require('node:path');
    const { unistudyMemoryPlugin } = await import('../src/modules/main/dsh/plugins/studyDomainPlugins.mjs');
    const { DEFAULT_FSRS_WEIGHTS } = await loadEngine();
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'unistudy-fsrsfit-'));
    const make = () => {
        const ctx = { tools: { register() {} }, sessionProjections: { register() {} }, provide() {} };
        unistudyMemoryPlugin(ctx, { dsh: { defineTool: (def) => def, zod: chainable() }, dataRoot: root, studyServices: {}, skipDefaultSeed: true });
        return ctx.unistudyMemory;
    };
    try {
        const mem = make();
        const before = await mem.ensureCardForConcept({ conceptId: 'k_before', conceptLabel: '甲', front: '默认参数下的新卡？' });
        const defaultGood = (await mem.getFsrsDashboard()).allCards.find((c) => c.id === before.id);
        assert.match((await mem.getFsrsDashboard()).fsrsFit.text, /已记录 0 次复习/);

        const trueWeights = [...DEFAULT_FSRS_WEIGHTS];
        Object.assign(trueWeights, { 0: 2.5, 1: 6, 2: 12, 3: 30 });
        const s = await mem.getRawState();
        s.reviewLog.push(...(await simulateLog({ trueWeights, cards: 190, reviewsPerCard: 2 })));
        await mem.reviewCard(before.id, 3);
        await mem.waitForFsrsFit();

        const saved = JSON.parse(await fs.readFile(path.join(root, 'DshLearningState', 'learning-state.json'), 'utf8'));
        assert.equal(saved.fsrsFit.lastResult, 'adopted', JSON.stringify(saved.fsrsFit.validation));
        assert.equal(saved.fsrsFit.stage, 'pretrain');
        const dashboard = await make().getFsrsDashboard();
        assert.match(dashboard.fsrsFit.text, /第一次间隔/);

        // A new card rated "记得" now waits longer than with the default weights.
        const fresh = await make().ensureCardForConcept({ conceptId: 'k_after', conceptLabel: '乙', front: '拟合后的新卡？' });
        const after = (await make().getFsrsDashboard()).allCards.find((c) => c.id === fresh.id);
        const good = (card) => card.ratingPreviews.find((p) => p.rating === 3).nextStability;
        assert.ok(good(after) > good(defaultGood), `${good(after)} vs ${good(defaultGood)}`);
    } finally {
        await fs.rm(root, { recursive: true, force: true });
    }
});
