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

const tmp = () => fs.mkdtemp(path.join(os.tmpdir(), 'unistudy-halfwired-'));
const stateFile = (root) => path.join(root, 'DshLearningState', 'learning-state.json');

async function writeState(root, state) {
    await fs.mkdir(path.dirname(stateFile(root)), { recursive: true });
    await fs.writeFile(stateFile(root), JSON.stringify({ version: 3, cards: [], concepts: [], studyDays: [], telemetryLog: [], ...state }));
}

test('subjectMatches is loose both ways and an empty filter matches all', async () => {
    const { subjectMatches } = await import('../src/modules/main/dsh/plugins/studyDomainPlugins.mjs');
    assert.equal(subjectMatches('演示案例 - 数学', '数学'), true);
    assert.equal(subjectMatches('数学', '演示案例 - 数学'), true);
    assert.equal(subjectMatches('物理', '数学'), false);
    assert.equal(subjectMatches('', '数学'), false);
    assert.equal(subjectMatches('物理', ''), true);
});

test('the misconception tag of a wrong option is kept on the card, once', async () => {
    const root = await tmp();
    await writeState(root, {});
    const mem = await makePlugin(root);
    await mem.recordStandaloneCard({ front: '自由落体速度？', back: 'v=gt', rating: 1, subject: '物理', misconceptionTag: '把位移当速度' });
    await mem.recordStandaloneCard({ front: '自由落体速度？', back: 'v=gt', rating: 1, subject: '物理', misconceptionTag: '把位移当速度' });
    const saved = JSON.parse(await fs.readFile(stateFile(root), 'utf8'));
    const card = saved.cards.find((c) => c.front === '自由落体速度？');
    assert.deepEqual(card.misconceptionTags, ['把位移当速度']);
});

test('old seed concepts are marked demo, kept out of next steps, and real practice makes them real', async () => {
    const root = await tmp();
    await writeState(root, {
        concepts: [
            { id: 'c_high_deriv_extremum', label: '导数变号与极值判定', subject: '高中数学', mastery: 0.45, attempts: 2, correct: 1, edges: [] },
            { id: 'own', label: '我的概念', subject: '高中数学', mastery: 0.3, attempts: 1, correct: 0, edges: [] },
        ],
    });
    const mem = await makePlugin(root);
    let dash = await mem.getFsrsDashboard({});
    const demo = dash.concepts.find((c) => c.id === 'c_high_deriv_extremum');
    assert.equal(demo.demo, true);
    const stepLabels = (dash.nextSteps || []).map((s) => s.label);
    assert.ok(!stepLabels.includes('导数变号与极值判定'), stepLabels.join(','));
    dash = await mem.getFsrsDashboard({ excludeDemo: true });
    assert.deepEqual(dash.concepts.map((c) => c.id), ['own']);

    await mem.recordConceptOutcome('c_high_deriv_extremum', true);
    const saved = JSON.parse(await fs.readFile(stateFile(root), 'utf8'));
    const converted = saved.concepts.find((c) => c.id === 'c_high_deriv_extremum');
    assert.equal(converted.demo, undefined);
    assert.equal(converted.attempts, 1);
    assert.equal(converted.correct, 1);
});

test('clearing demo data also removes demo concepts', async () => {
    const root = await tmp();
    await writeState(root, {
        cards: [{ id: 'seed_fsrs_x', front: 'x', back: 'y', subject: '数学', demo: true, state: 0, dueAt: Date.now() }],
        concepts: [{ id: 'k', label: 'k', subject: '数学', demo: true, mastery: 0.5, attempts: 0, correct: 0, edges: [] }],
    });
    const mem = await makePlugin(root);
    const out = await mem.deleteCards({ demoOnly: true });
    assert.equal(out.removed, 1);
    assert.equal(out.removedConcepts, 1);
});

test('learning events are whitelisted, sanitized and logged', async () => {
    const root = await tmp();
    await writeState(root, { cards: [{ id: 'src1', front: 'q', back: 'a', subject: '数学', state: 0, dueAt: Date.now() }] });
    const mem = await makePlugin(root);
    await assert.rejects(mem.recordLearningEvent({ type: 'shell.exec' }));
    await mem.recordLearningEvent({ type: 'pretest.answer', conceptLabel: '圆锥'.repeat(40), isCorrect: 'yes', rating: 7 });
    await mem.recordLearningEvent({ type: 'variant.requested', sourceCardId: 'src1', question: '问' });
    await mem.recordLearningEvent({ type: 'classmate.reviewed', foundCount: 500, totalCount: -2 });
    const saved = JSON.parse(await fs.readFile(stateFile(root), 'utf8'));
    const log = saved.telemetryLog;
    const pre = log.find((e) => e.type === 'pretest.answer');
    assert.ok(pre, log.map((e) => e.type).join(','));
    const prePayload = pre.payload || pre.data || {};
    assert.equal(prePayload.conceptLabel.length, 40);
    assert.equal(prePayload.isCorrect, false);
    assert.equal('rating' in prePayload, false);
    const cls = log.find((e) => e.type === 'classmate.reviewed');
    const clsPayload = cls.payload || cls.data || {};
    assert.equal(clsPayload.foundCount, 99);
    assert.equal(clsPayload.totalCount, 0);
    assert.equal(saved.cards.find((c) => c.id === 'src1').variantRequests, 1);
});

test('study.unlock logs the unlock and schedules a redo card for tomorrow', async () => {
    const root = await tmp();
    await writeState(root, { cards: [] });
    const mem = await makePlugin(root);
    const before = Date.now();
    const out = await mem.recordLearningEvent({ type: 'study.unlock', subject: '数学', question: '圆锥体积公式为什么有 1/3？' + 'x'.repeat(300) });
    assert.ok(out.cardId);
    await mem.recordLearningEvent({ type: 'study.unlock', subject: '数学', question: '圆锥体积公式为什么有 1/3？' + 'x'.repeat(300) });
    const saved = JSON.parse(await fs.readFile(stateFile(root), 'utf8'));
    const redo = saved.cards.filter((c) => c.front.startsWith('【自己重做】'));
    assert.equal(redo.length, 1, 'the same question reuses one card');
    assert.equal(redo[0].id, out.cardId);
    assert.ok(redo[0].dueAt >= before + 23 * 3600 * 1000, 'due tomorrow, not now');
    const events = saved.telemetryLog.filter((e) => e.type === 'study.unlock');
    assert.equal(events.length, 2);
    assert.ok(events[0].payload.question.length <= 120);
    assert.match(events[0].summary, /明天自己重做/);
});
