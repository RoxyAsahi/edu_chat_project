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

async function tmp() {
    return fs.mkdtemp(path.join(os.tmpdir(), 'unistudy-state-store-'));
}

const stateDir = (root) => path.join(root, 'DshLearningState');
const stateFile = (root) => path.join(stateDir(root), 'learning-state.json');

function realCard(id, lastReviewAt) {
    return { id, front: id, back: 'x', subject: '数学', state: 2, stability: 3, difficulty: 5, reps: 2, lapses: 0, dueAt: lastReviewAt + 86400000, lastReviewAt };
}

test('a corrupt state file is kept aside, never overwritten, and the newest backup is restored', async () => {
    const root = await tmp();
    const store = await import('../src/modules/main/dsh/learningStateStore.mjs');
    const backupDir = path.join(stateDir(root), 'backups');
    await fs.mkdir(backupDir, { recursive: true });
    const good = { version: 3, cards: [realCard('c1', Date.now() - 3600000)], concepts: [], studyDays: ['2026-11-27'], xp: 40, telemetryLog: [] };
    await fs.writeFile(path.join(backupDir, 'learning-state-20261127-120000-1.json'), JSON.stringify(good));
    await fs.writeFile(stateFile(root), '{"cards": [ broken');

    const mem = await makePlugin(root);
    const dash = await mem.getFsrsDashboard({});
    assert.equal(dash.allCards.length, 1);
    assert.equal(dash.xp, 40);
    assert.equal(dash.lastRecovery.restoredFrom, 'learning-state-20261127-120000-1.json');
    assert.ok(dash.recentTelemetry.some((e) => e.type === 'state.recovered'));

    const names = await fs.readdir(stateDir(root));
    const corrupt = names.find((n) => n.startsWith('learning-state.corrupt-'));
    assert.ok(corrupt, names.join(','));
    assert.equal(await fs.readFile(path.join(stateDir(root), corrupt), 'utf8'), '{"cards": [ broken');
    assert.ok(store.isLearningStateShape(JSON.parse(await fs.readFile(stateFile(root), 'utf8'))));
});

test('a corrupt state file with no backup starts fresh but keeps the damaged copy', async () => {
    const root = await tmp();
    await fs.mkdir(stateDir(root), { recursive: true });
    await fs.writeFile(stateFile(root), '{"not":"a state"}');
    const mem = await makePlugin(root);
    const dash = await mem.getFsrsDashboard({});
    assert.equal(dash.allCards.length, 0);
    assert.equal(dash.lastRecovery.restoredFrom, null);
    const names = await fs.readdir(stateDir(root));
    assert.ok(names.some((n) => n.startsWith('learning-state.corrupt-')));
});

test('saving makes a rolling backup of the previous good file and prunes old ones', async () => {
    const store = await import('../src/modules/main/dsh/learningStateStore.mjs');
    const root = await tmp();
    const file = stateFile(root);
    const backupDir = path.join(stateDir(root), 'backups');
    await fs.mkdir(stateDir(root), { recursive: true });
    await fs.writeFile(file, JSON.stringify({ version: 3, cards: [] }));
    for (let i = 0; i < store.MAX_STATE_BACKUPS + 3; i += 1) {
        await store.rotateStateBackup(file, backupDir, { now: Date.UTC(2026, 10, 1 + i) });
    }
    const backups = await store.listStateBackups(backupDir);
    assert.equal(backups.length, store.MAX_STATE_BACKUPS);

    // A damaged current file is not copied over the good backups.
    await fs.writeFile(file, 'garbage');
    assert.equal(await store.rotateStateBackup(file, backupDir), null);

    // The plugin backs up before its first save.
    const root2 = await tmp();
    await fs.mkdir(stateDir(root2), { recursive: true });
    await fs.writeFile(stateFile(root2), JSON.stringify({ version: 3, cards: [], concepts: [], studyDays: [], telemetryLog: [] }));
    const mem = await makePlugin(root2);
    await mem.addXp(5);
    assert.equal((await store.listStateBackups(path.join(stateDir(root2), 'backups'))).length, 1);
});

test('a v2 state keeps its streak on upgrade: study days come from real reviews and events', async () => {
    const root = await tmp();
    await fs.mkdir(stateDir(root), { recursive: true });
    const now = Date.now();
    const day = 86400000;
    const v2 = {
        version: 2,
        streakDays: 4,
        xp: 120,
        cards: [
            realCard('c-today', now - 60000),
            realCard('c-yesterday', now - day),
            { ...realCard('seed_fsrs_demo', now - 2 * day), demo: true },
        ],
        concepts: [],
        telemetryLog: [
            { id: 'evt-seed-1', ts: now - 5 * day, type: 'runtime.boot' },
            { id: 'evt-2', ts: now - 2 * day, type: 'quest.answer' },
        ],
    };
    await fs.writeFile(stateFile(root), JSON.stringify(v2));
    const mem = await makePlugin(root);
    const dash = await mem.getFsrsDashboard({});
    assert.equal(dash.streakDays, 3);
    const saved = JSON.parse(await fs.readFile(stateFile(root), 'utf8'));
    assert.equal(saved.version, 4);
    assert.equal(saved.xp, 120);
    assert.equal(saved.studyDays.length, 3);
});

test('a read error other than a missing file is not treated as empty data', async () => {
    const store = await import('../src/modules/main/dsh/learningStateStore.mjs');
    const root = await tmp();
    // A directory where the file should be: readFile fails with EISDIR.
    await fs.mkdir(stateFile(root), { recursive: true });
    await assert.rejects(store.readLearningStateFile(stateFile(root)));
    const mem = await makePlugin(root);
    await assert.rejects(mem.getFsrsDashboard({}));
    assert.ok((await fs.stat(stateFile(root))).isDirectory());
});

test('memory ranking and quest weak concepts use the same card-based mastery as the dashboard', async () => {
    const root = await tmp();
    await fs.mkdir(stateDir(root), { recursive: true });
    const now = Date.now();
    const card = { ...realCard('c1', now - 30 * 86400000), conceptId: 'k1', conceptLabel: '概念', front: '概念的题目', stability: 40, reps: 4 };
    await fs.writeFile(stateFile(root), JSON.stringify({
        version: 3,
        cards: [card],
        concepts: [{ id: 'k1', label: '概念', subject: '数学', mastery: 0.2, attempts: 1, correct: 0, edges: [] }],
        studyDays: [],
        telemetryLog: [],
    }));
    const mem = await makePlugin(root);
    const dash = await mem.getFsrsDashboard({});
    const mastery = dash.concepts[0].mastery;
    assert.ok(mastery > 0.5, String(mastery));
    const ranked = await mem.rankMemories('概念');
    const hit = ranked.find((item) => item.id === 'c1');
    assert.ok(hit);
    {
        const expected = Math.min(1, Number((((card.lapses || 0) * 0.3) + (1 - mastery) * 0.65).toFixed(3)));
        assert.ok(Math.abs(hit.errorWeight - expected) < 0.01, `${hit.errorWeight} vs ${expected}`);
    }
});

test('a briefly locked learning record is read again before giving up', async () => {
    const store = await import('../src/modules/main/dsh/learningStateStore.mjs');
    const waits = [];
    let calls = 0;
    const readFile = async () => {
        calls += 1;
        if (calls < 3) throw Object.assign(new Error('busy'), { code: 'EBUSY' });
        return JSON.stringify({ cards: [] });
    };
    const result = await store.readLearningStateFile('x.json', { readFile, wait: async (ms) => waits.push(ms) });
    assert.equal(result.status, 'ok');
    assert.deepEqual(waits, [200, 800]);
});

test('a learning record that stays locked fails with a readable message', async () => {
    const store = await import('../src/modules/main/dsh/learningStateStore.mjs');
    const readFile = async () => { throw Object.assign(new Error('perm'), { code: 'EPERM' }); };
    await assert.rejects(
        store.readLearningStateFile('x.json', { readFile, wait: async () => {} }),
        (error) => /被其他程序占用/.test(error.message) && error.code === 'EPERM',
    );
});
