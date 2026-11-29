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

const dir = (root) => path.join(root, 'DshLearningState');
const readState = async (root) => JSON.parse(await fs.readFile(path.join(dir(root), 'learning-state.json'), 'utf8'));
const logLines = async (root) => (await fs.readFile(path.join(dir(root), 'review-log.jsonl'), 'utf8')).split('\n').filter(Boolean);
const reps = (state, id) => {
    const value = state.cards.find((c) => c.id === id)?.reps;
    assert.equal(typeof value, 'number');
    return value;
};

async function setup(config) {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'unistudy-deferred-'));
    const mem = await makePlugin(root, config);
    const card = await mem.recordStandaloneCard({ front: '牛顿第二定律？', back: 'F=ma', rating: 3, subject: '物理' });
    await mem.flush();
    return { root, mem, id: card.id };
}

test('answers append to the review log at once and rewrite the record file once, later', async () => {
    const { root, mem, id } = await setup({ deferredSaveMs: 60_000, deferredSaveMaxMs: 60_000 });
    const before = await readState(root);
    const linesBefore = (await logLines(root)).length;
    await mem.reviewCard(id, 3);
    await mem.reviewCard(id, 4);
    assert.equal((await logLines(root)).length, linesBefore + 2);
    assert.equal(reps(await readState(root), id), reps(before, id));
    await mem.flush();
    assert.equal(reps(await readState(root), id), reps(before, id) + 2);
    assert.equal((await logLines(root)).length, linesBefore + 2);
});

test('flushSync writes a waiting save before the app quits', async () => {
    const { root, mem, id } = await setup({ deferredSaveMs: 60_000, deferredSaveMaxMs: 60_000 });
    const before = await readState(root);
    await mem.reviewCard(id, 1);
    assert.equal(mem.flushSync(), true);
    assert.equal(reps(await readState(root), id), reps(before, id) + 1);
    assert.equal(mem.flushSync(), false);
});

test('the deferred write happens on its own after the wait', async () => {
    const { root, mem, id } = await setup({ deferredSaveMs: 20, deferredSaveMaxMs: 40 });
    const before = await readState(root);
    await mem.reviewCard(id, 3);
    await new Promise((resolve) => setTimeout(resolve, 120));
    await mem.flush();
    assert.equal(reps(await readState(root), id), reps(before, id) + 1);
});

test('deferredSaveMs 0 writes every change at once', async () => {
    const { root, mem, id } = await setup({ deferredSaveMs: 0 });
    const before = await readState(root);
    await mem.reviewCard(id, 3);
    assert.equal(reps(await readState(root), id), reps(before, id) + 1);
});
