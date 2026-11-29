const test = require('node:test');
const assert = require('assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');

function chainable() {
    const fn = function () { return proxy; };
    const proxy = new Proxy(fn, { get: (_t, key) => (key === 'then' ? undefined : proxy), apply: () => proxy });
    return proxy;
}

async function makePlugin(dataRoot, config = {}) {
    const { unistudyMemoryPlugin } = await import('../src/modules/main/dsh/plugins/studyDomainPlugins.mjs');
    const ctx = { tools: { register() {} }, sessionProjections: { register() {} }, provide() {} };
    unistudyMemoryPlugin(ctx, {
        dsh: { defineTool: (def) => def, zod: chainable() },
        dataRoot,
        studyServices: {},
        skipDefaultSeed: true,
        ...config,
    });
    return ctx.unistudyMemory;
}

const tmp = () => fs.mkdtemp(path.join(os.tmpdir(), 'unistudy-reviewlog-'));
const stateFile = (root) => path.join(root, 'DshLearningState', 'learning-state.json');
const readSaved = async (root) => JSON.parse(await fs.readFile(stateFile(root), 'utf8'));
const logFile = (root) => path.join(root, 'DshLearningState', 'review-log.jsonl');
const readLogLines = async (root) => (await fs.readFile(logFile(root), 'utf8')).split('\n').filter(Boolean).map((l) => JSON.parse(l));

test('every rating is logged with its source, the state before it and the days since the last one', async () => {
    const root = await tmp();
    const mem = await makePlugin(root);
    const first = await mem.recordStandaloneCard({ front: '导数的定义？', back: '极限', conceptLabel: '导数', rating: 1, confidence: 'high', source: 'review' });
    await mem.recordStandaloneCard({ cardId: first.id, front: '导数的定义？', conceptLabel: '导数', rating: 3 });
    const log = await mem.getReviewLog();
    assert.equal(log.length, 2);
    assert.deepEqual(log.map((e) => e.rating), [1, 3]);
    assert.equal(log[0].state, 'new');
    assert.equal(log[0].elapsedDays, 0);
    assert.equal(log[0].confidence, 'high');
    assert.notEqual(log[1].state, 'new');
    assert.ok(log.every((e) => e.source === 'review' && e.cardId === first.id && e.conceptId));
    // The log is its own file; the state file no longer carries it.
    assert.equal((await readLogLines(root)).length, 2);
    assert.equal((await readSaved(root)).reviewLog, undefined);
});

test('an unknown source on a new card counts as a saved card; a known one is kept', async () => {
    const root = await tmp();
    const mem = await makePlugin(root);
    await mem.recordStandaloneCard({ front: '甲？', rating: 3, source: 'hack' });
    await mem.recordStandaloneCard({ front: '乙？', rating: 3, source: 'model' });
    const log = await mem.getReviewLog();
    assert.deepEqual(log.map((e) => e.source), ['capture', 'model']);
    assert.equal((await mem.getReviewLog({ sources: ['review', 'selftest'] })).length, 0);
});

test('saving a new card is not logged as a review; rating it later is', async () => {
    const { FIT_REVIEW_SOURCES } = await import('../src/modules/main/dsh/reviewLog.mjs');
    const root = await tmp();
    const mem = await makePlugin(root);
    // Selection bar, artifact quiz, companion: a card saved with rating 1 and no source.
    const saved = await mem.recordStandaloneCard({ front: '划词：熵的定义？', rating: 1 });
    await mem.recordStandaloneCard({ front: '前测：熵增原理？', rating: 2, source: 'pretest' });
    await mem.recordStandaloneCard({ cardId: saved.id, front: '划词：熵的定义？', rating: 3 });
    const log = await mem.getReviewLog();
    assert.deepEqual(log.map((e) => e.source), ['capture', 'pretest', 'review']);
    assert.equal(log.filter((e) => e.source === 'review' && e.rating === 1).length, 0);
    const fit = await mem.getReviewLog({ sources: [...FIT_REVIEW_SOURCES] });
    assert.deepEqual(fit.map((e) => e.rating), [3]);
});

test('the jsonl log survives a reload, keeps delete marks and skips a cut-off line', async () => {
    const root = await tmp();
    const mem = await makePlugin(root);
    const a = await mem.recordStandaloneCard({ front: '甲？', rating: 3, source: 'review' });
    const b = await mem.recordStandaloneCard({ front: '乙？', rating: 3, source: 'review' });
    await mem.deleteCards({ cardIds: [a.id] });
    await mem.reviewCard(b.id, 4);
    await fs.appendFile(logFile(root), '{"cardId":"half', 'utf8');
    const again = await makePlugin(root);
    const log = await again.getReviewLog();
    assert.deepEqual(log.map((e) => [e.cardId === a.id ? 'a' : 'b', Boolean(e.deleted)]), [['a', true], ['b', false], ['b', false]]);
    // A later append starts on a new line, so the damaged one does not swallow it.
    await again.reviewCard(b.id, 3);
    const third = await makePlugin(root);
    assert.equal((await third.getReviewLog()).length, 4);
});

test('a state that kept the log inline is moved to the jsonl file once', async () => {
    const root = await tmp();
    await fs.mkdir(path.dirname(stateFile(root)), { recursive: true });
    await fs.writeFile(stateFile(root), JSON.stringify({
        version: 4, cards: [], concepts: [], studyDays: [], selfTests: [], focusSessions: [], telemetryLog: [],
        seededCardIds: [], seededConceptIds: [],
        reviewLog: [{ cardId: 'c1', conceptId: 'k', at: 1, rating: 3, state: 'new', elapsedDays: 0, source: 'review' }],
    }));
    const mem = await makePlugin(root);
    assert.equal((await mem.getReviewLog()).length, 1);
    assert.equal((await readLogLines(root)).length, 1);
    assert.equal((await readSaved(root)).reviewLog, undefined);
    const again = await makePlugin(root);
    assert.equal((await again.getReviewLog()).length, 1);
});

test('the log is not capped and keeps a deleted card\'s history, marked deleted', async () => {
    const root = await tmp();
    const mem = await makePlugin(root);
    const card = await mem.recordStandaloneCard({ front: '光合作用的产物？', conceptLabel: '光合作用', rating: 2 });
    for (let i = 0; i < 520; i += 1) {
        await mem.reviewCard(card.id, 3);
    }
    const state = await mem.getRawState();
    assert.ok(state.telemetryLog.length <= 500, 'telemetry stays capped');
    assert.equal(state.reviewLog.length, 521);
    await mem.deleteCards({ cardIds: [card.id] });
    const all = await mem.getReviewLog();
    assert.equal(all.length, 521);
    assert.ok(all.every((e) => e.deleted === true && e.deletedAt > 0));
    assert.equal((await mem.getReviewLog({ includeDeleted: false })).length, 0);
});

test('example cards are logged but left out unless asked for', async () => {
    const root = await tmp();
    const mem = await makePlugin(root, { skipDefaultSeed: false });
    const demo = (await mem.getFsrsDashboard({})).allCards[0];
    await mem.reviewCard(demo.id, 3);
    assert.equal((await mem.getReviewLog()).length, 0);
    const withDemo = await mem.getReviewLog({ includeDemo: true });
    assert.equal(withDemo.length, 1);
    assert.equal(withDemo[0].demo, true);
});

test('a state from before the log is backfilled from telemetry and confidence history', async () => {
    const root = await tmp();
    const day = 86400000;
    const t0 = Date.now() - 10 * day;
    await fs.mkdir(path.dirname(stateFile(root)), { recursive: true });
    await fs.writeFile(stateFile(root), JSON.stringify({
        version: 4,
        cards: [{
            id: 'c1', conceptId: 'k1', conceptLabel: '概念', front: '问？', state: 'review', stability: 3, difficulty: 5,
            lastReviewAt: t0 + 2 * day, dueAt: Date.now() + day,
            // An older review that already rolled out of telemetry.
            confidenceLog: [{ at: t0 - day, confidence: 'low', rating: 1 }, { at: t0 + 2 * day, confidence: 'high', rating: 3 }],
        }],
        concepts: [], studyDays: [], selfTests: [], focusSessions: [],
        telemetryLog: [
            { id: 'e1', ts: t0, type: 'fsrs.review', payload: { cardId: 'c1', conceptId: 'k1', rating: 2 } },
            { id: 'e2', ts: t0 + 2 * day, type: 'fsrs.review', payload: { cardId: 'c1', conceptId: 'k1', rating: 3, confidence: 'high', source: 'selftest' } },
            { id: 'e3', ts: t0 + 3 * day, type: 'fsrs.review', payload: { cardId: 'gone', rating: 1 } },
            { id: 'e4', ts: t0, type: 'fsrs.delete', payload: {} },
        ],
    }));
    const mem = await makePlugin(root);
    const log = await mem.getReviewLog();
    assert.deepEqual(log.map((e) => [e.cardId, e.rating]), [['c1', 1], ['c1', 2], ['c1', 3], ['gone', 1]]);
    assert.ok(log.every((e) => e.backfilled === true));
    assert.equal(log[0].state, 'new');
    assert.equal(log[1].elapsedDays, 1);
    assert.equal(log[2].elapsedDays, 2);
    assert.equal(log[2].source, 'selftest');
    assert.equal(log[3].deleted, true);
    assert.equal(log[0].source, 'review', 'from the card\'s confidence history');
    assert.equal(log[1].source, 'unknown', 'old telemetry did not say');
    // Backfill runs once and is saved.
    assert.equal((await readLogLines(root)).length, 4);
    await mem.reviewCard('c1', 3);
    const again = await makePlugin(root);
    assert.equal((await again.getReviewLog()).length, 5);
});

test('entries are built from the card before review and grouped by card in time order', async () => {
    const { buildReviewLogEntry, groupReviewLogByCard, selectReviewLog } = await import('../src/modules/main/dsh/reviewLog.mjs');
    const entry = buildReviewLogEntry({ id: 'x', conceptId: 'k', state: 'review', lastReviewAt: 1000 }, 3, 1000 + 86400000 * 1.5, { source: 'selftest' });
    assert.deepEqual(entry, { cardId: 'x', conceptId: 'k', at: 1000 + 86400000 * 1.5, rating: 3, state: 'review', elapsedDays: 1.5, source: 'selftest' });
    const groups = groupReviewLogByCard(selectReviewLog([
        { cardId: 'a', at: 5, source: 'review' },
        { cardId: 'a', at: 2, source: 'review' },
        { cardId: 'b', at: 3, source: 'model' },
    ], { sources: ['review'] }));
    assert.deepEqual([...groups.keys()], ['a']);
    assert.deepEqual(groups.get('a').map((e) => e.at), [2, 5]);
});

test('saves made at the same time are coalesced and none of their changes is lost', async () => {
    const root = await tmp();
    const mem = await makePlugin(root);
    const cards = await Promise.all(Array.from({ length: 12 }, (_, i) => mem.recordStandaloneCard({ front: `并发题 ${i}？`, rating: 3 })));
    assert.equal(new Set(cards.map((c) => c.id)).size, 12);
    const saved = await readSaved(root);
    assert.equal(saved.reviewLog, undefined);
    assert.equal((await readLogLines(root)).length, 12);
    for (const card of cards) assert.ok(saved.cards.some((c) => c.id === card.id));
});
