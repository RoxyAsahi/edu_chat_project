const test = require('node:test');
const assert = require('assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');

// Minimal stand-ins so the memory plugin can be built without the external harness.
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
        ...config,
    });
    return ctx.unistudyMemory;
}

async function tmp() {
    return fs.mkdtemp(path.join(os.tmpdir(), 'unistudy-seed-test-'));
}

test('fresh state seeds demo cards that are marked demo and not due on day one', async () => {
    const root = await tmp();
    const mem = await makePlugin(root, { skipDefaultSeed: false });
    const dash = await mem.getFsrsDashboard({});
    assert.ok(dash.allCards.length > 0);
    assert.ok(dash.allCards.every((c) => c.demo === true));
    assert.equal(dash.dueCards.length, 0);
});

test('skipDefaultSeed starts with an empty deck', async () => {
    const root = await tmp();
    const mem = await makePlugin(root, { skipDefaultSeed: true });
    const dash = await mem.getFsrsDashboard({});
    assert.equal(dash.allCards.length, 0);
});

test('deleted demo cards never come back after a reload', async () => {
    const root = await tmp();
    const first = await makePlugin(root, { skipDefaultSeed: false });
    const before = (await first.getFsrsDashboard({})).allCards.length;
    const { removed } = await first.deleteCards({ demoOnly: true });
    assert.equal(removed, before);

    const second = await makePlugin(root, { skipDefaultSeed: false });
    assert.equal((await second.getFsrsDashboard({})).allCards.length, 0);
});

test('deleteCards by id removes only that card', async () => {
    const root = await tmp();
    const mem = await makePlugin(root, { skipDefaultSeed: false });
    const cards = (await mem.getFsrsDashboard({})).allCards;
    const target = cards[0].id;
    assert.deepEqual(await mem.deleteCards({ cardIds: [target] }), { removed: 1, removedConcepts: 0 });
    const after = (await mem.getFsrsDashboard({})).allCards;
    assert.equal(after.length, cards.length - 1);
    assert.ok(!after.some((c) => c.id === target));
    assert.deepEqual(await mem.deleteCards({}), { removed: 0, removedConcepts: 0 });
});

test('legacy state without seed tracking is not reseeded with deleted seeds', async () => {
    const root = await tmp();
    const dir = path.join(root, 'DshLearningState');
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(path.join(dir, 'learning-state.json'), JSON.stringify({ cards: [], concepts: [], telemetry: [] }));
    const mem = await makePlugin(root, { skipDefaultSeed: false });
    assert.equal((await mem.getFsrsDashboard({})).allCards.length, 0);
});

test('recordStandaloneCard with a known cardId reviews that card instead of creating one', async () => {
    const root = await tmp();
    const mem = await makePlugin(root, { skipDefaultSeed: false });
    const before = (await mem.getFsrsDashboard({})).allCards;
    const target = before[0];
    const reviewed = await mem.recordStandaloneCard({
        cardId: target.id,
        front: '完全被改写过的题面',
        rating: 3,
        confidence: 'high',
    });
    assert.equal(reviewed.id, target.id);
    assert.equal(reviewed.reps, Number(target.reps || 0) + 1);
    const after = (await mem.getFsrsDashboard({})).allCards;
    assert.equal(after.length, before.length);
    assert.deepEqual(after.find((c) => c.id === target.id).confidenceLog.map((e) => e.confidence), ['high']);
});

test('unknown cardId falls back to front matching and new cards keep the subject', async () => {
    const root = await tmp();
    const mem = await makePlugin(root, { skipDefaultSeed: true });
    const first = await mem.recordStandaloneCard({ cardId: 'not_a_real_card', front: '光的折射定律是什么？', rating: 2, subject: '物理' });
    assert.equal(first.subject, '物理');
    assert.notEqual(first.id, 'not_a_real_card');
    const again = await mem.recordStandaloneCard({ front: '光的折射定律是什么？', rating: 3, subject: '物理' });
    assert.equal(again.id, first.id);
    assert.equal((await mem.getFsrsDashboard({})).allCards.length, 1);
});

test('confidence outside low/mid/high is ignored', async () => {
    const root = await tmp();
    const mem = await makePlugin(root, { skipDefaultSeed: true });
    const card = await mem.recordStandaloneCard({ front: '1+1=?', rating: 3, confidence: 'very sure' });
    assert.equal(card.confidenceLog, undefined);
});
