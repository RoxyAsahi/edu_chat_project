const test = require('node:test');
const assert = require('assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');

// Closed-book self-test (/exam): paper building, grading and the record it writes.

function chainable() {
    const fn = function () { return proxy; };
    const proxy = new Proxy(fn, { get: (_t, key) => (key === 'then' ? undefined : proxy), apply: () => proxy });
    return proxy;
}

async function makePlugin(dataRoot) {
    const { unistudyMemoryPlugin } = await import('../src/modules/main/dsh/plugins/studyDomainPlugins.mjs');
    const ctx = { tools: { register() {} }, sessionProjections: { register() {} }, provide() {} };
    unistudyMemoryPlugin(ctx, {
        dsh: { defineTool: (def) => def, zod: chainable() },
        dataRoot,
        studyServices: {},
        skipDefaultSeed: true,
    });
    return ctx.unistudyMemory;
}

const tmp = () => fs.mkdtemp(path.join(os.tmpdir(), 'unistudy-selftest-'));
const stateFile = (root) => path.join(root, 'DshLearningState', 'learning-state.json');
const readSaved = async (root) => JSON.parse(await fs.readFile(stateFile(root), 'utf8'));

function card(id, overrides = {}) {
    const now = Date.now();
    return {
        id,
        conceptId: `concept_${id}`,
        conceptLabel: `概念${id}`,
        subject: '数学',
        front: `问题${id}？`,
        back: `答案${id}`,
        state: 'review',
        difficulty: 5,
        stability: 3,
        reps: 2,
        lapses: 0,
        elapsedDays: 1,
        scheduledDays: 3,
        learningSteps: 0,
        lastReviewAt: now - 3 * 86400000,
        dueAt: now + 86400000,
        createdAt: now - 10 * 86400000,
        misconceptionTags: [],
        ...overrides,
    };
}

async function withCards(cards, extra = {}) {
    const root = await tmp();
    await fs.mkdir(path.dirname(stateFile(root)), { recursive: true });
    await fs.writeFile(stateFile(root), JSON.stringify({
        version: 4, cards, concepts: [], studyDays: [], telemetryLog: [], selfTests: [], focusSessions: [], ...extra,
    }));
    return { root, mem: await makePlugin(root) };
}

const sixCards = () => ['a', 'b', 'c', 'd', 'e', 'f'].map((id) => card(id));

// Right answers for a paper, read from the saved file (the renderer never has them).
async function rightAnswers(root, examId) {
    const saved = await readSaved(root);
    const paper = saved.selfTests.find((p) => p.id === examId);
    const answers = {};
    for (const item of paper.items) {
        answers[item.itemId] = item.type === 'choice'
            ? { selectedIndex: item.correctIndex, confidence: 'high' }
            : { text: item.answer, confidence: 'high' };
    }
    return { answers, paper };
}

test('no cards of my own: the paper is empty and says to start with a pretest (E-02, E-03)', async () => {
    const { mem } = await withCards([card('seed_fsrs_1', { demo: true })]);
    const result = await mem.createSelfTest({ subject: '数学' });
    assert.equal(result.isEmpty, true);
    assert.equal(result.reason, 'no-cards');
});

test('5 questions by default, due cards first, a weak point included, one per concept (E-01)', async () => {
    const now = Date.now();
    const cards = [
        ...sixCards(),
        card('due1', { dueAt: now - 1000 }),
        card('weak', { lapses: 2 }),
        card('dup', { conceptId: 'concept_a' }),
    ];
    const { mem } = await withCards(cards);
    const { paper } = await mem.createSelfTest({ subject: '数学' });
    assert.equal(paper.items.length, 5);
    // No time given: 1 minute per choice question, 2 per recall question, at least 5.
    const expected = Math.max(5, paper.items.reduce((sum, i) => sum + (i.type === 'choice' ? 1 : 2), 0));
    assert.equal(paper.minutes, expected);
    assert.ok(paper.endsAt - Date.now() <= expected * 60000);
    const labels = paper.items.map((i) => i.conceptLabel);
    assert.equal(labels[0], '概念due1');
    assert.ok(labels.includes('概念weak'));
    assert.equal(new Set(paper.items.map((i) => i.prompt)).size, 5);
    // The renderer copy has no answers.
    for (const item of paper.items) {
        assert.equal(item.answer, undefined);
        assert.equal(item.correctIndex, undefined);
    }
});

test('the subject matches both ways and old unsorted cards are included (E-04)', async () => {
    const { mem } = await withCards([
        card('m', { subject: '数学' }),
        card('old', { subject: '' }),
        card('mix', { subject: '综合' }),
        card('phy', { subject: '物理' }),
    ]);
    const { paper } = await mem.createSelfTest({ subject: '数学老师' });
    const labels = paper.items.map((i) => i.conceptLabel).sort();
    assert.deepEqual(labels, ['概念m', '概念mix', '概念old']);
});

test('a scope with no match offers all subjects instead (E-05)', async () => {
    const { mem } = await withCards(sixCards());
    const miss = await mem.createSelfTest({ subject: '数学', scope: '导数' });
    assert.equal(miss.isEmpty, true);
    assert.equal(miss.reason, 'scope-miss');
    const hit = await mem.createSelfTest({ subject: '数学', scope: '概念c' });
    assert.equal(hit.paper.items.length, 1);
});

test('more than 10 questions or 60 minutes is capped with a notice (E-06)', async () => {
    const cards = Array.from({ length: 14 }, (_, i) => card(`n${i}`));
    const { mem } = await withCards(cards);
    const { paper } = await mem.createSelfTest({ subject: '数学', count: 30, minutes: 999 });
    assert.equal(paper.items.length, 10);
    assert.equal(paper.minutes, 60);
    assert.equal(paper.notices.length, 2);
});

test('a second paper on the same day avoids the first one\'s questions (E-07)', async () => {
    const cards = Array.from({ length: 10 }, (_, i) => card(`p${i}`));
    const { root, mem } = await withCards(cards);
    const first = (await mem.createSelfTest({ subject: '数学' })).paper;
    const { answers } = await rightAnswers(root, first.id);
    await mem.submitSelfTest({ examId: first.id, answers });
    const second = (await mem.createSelfTest({ subject: '数学' })).paper;
    const firstPrompts = new Set(first.items.map((i) => i.prompt));
    assert.equal(second.items.filter((i) => firstPrompts.has(i.prompt)).length, 0);
});

test('an open paper is resumed, not replaced (E-15)', async () => {
    const { mem } = await withCards(sixCards());
    const first = await mem.createSelfTest({ subject: '数学' });
    await mem.saveSelfTest({ examId: first.paper.id, answers: { q1: { text: '我的草稿' } } });
    const again = await mem.createSelfTest({ subject: '数学' });
    assert.equal(again.resumed, true);
    assert.equal(again.paper.id, first.paper.id);
    assert.equal(again.paper.answers.q1.text, '我的草稿');
});

test('a paper whose time ran out while the app was closed is handed in with the saved answers (E-15, E-16)', async () => {
    const { root, mem } = await withCards(sixCards());
    const { paper } = await mem.createSelfTest({ subject: '数学' });
    const saved = await readSaved(root);
    saved.selfTests[0].endsAt = Date.now() - 1000;
    await fs.writeFile(stateFile(root), JSON.stringify(saved));
    const reopened = await makePlugin(root);
    const active = await reopened.getActiveSelfTest();
    assert.equal(active.paper, null);
    assert.equal(active.expired.paper.id, paper.id);
    assert.equal(active.expired.paper.status, 'submitted');
    assert.equal(active.expired.paper.result.reason, 'timeout');
});

test('a timed paper that lost its end time still runs out; only untimed: true never does', async () => {
    const { root, mem } = await withCards(sixCards());
    const { paper } = await mem.createSelfTest({ subject: '数学' });
    const saved = await readSaved(root);
    // An older or damaged state: no endsAt, but the paper was timed.
    delete saved.selfTests[0].endsAt;
    delete saved.selfTests[0].untimed;
    saved.selfTests[0].createdAt = Date.now() - (saved.selfTests[0].minutes + 10) * 60000;
    await fs.writeFile(stateFile(root), JSON.stringify(saved));
    const active = await (await makePlugin(root)).getActiveSelfTest();
    assert.equal(active.paper, null);
    assert.equal(active.expired.paper.id, paper.id);
    assert.equal(active.expired.paper.result.reason, 'timeout');

    // Neither an end time nor a length: treated as out of time, not as untimed.
    const two = await withCards(sixCards());
    await two.mem.createSelfTest({ subject: '数学' });
    const bare = await readSaved(two.root);
    for (const key of ['endsAt', 'untimed', 'minutes']) delete bare.selfTests[0][key];
    await fs.writeFile(stateFile(two.root), JSON.stringify(bare));
    assert.equal((await (await makePlugin(two.root)).getActiveSelfTest()).paper, null);
});

test('time follows the question types unless given; an untimed paper never runs out', async () => {
    const { suggestSelfTestMinutes, buildSelfTestPaper } = await import('../src/modules/main/dsh/selfTest.mjs');
    assert.equal(suggestSelfTestMinutes([{ type: 'choice' }, { type: 'choice' }]), 5);
    assert.equal(suggestSelfTestMinutes([{ type: 'choice' }, { type: 'recall' }, { type: 'recall' }, { type: 'recall' }]), 7);
    assert.equal(suggestSelfTestMinutes(Array.from({ length: 40 }, () => ({ type: 'recall' }))), 60);
    const given = buildSelfTestPaper(sixCards(), { minutes: 12, now: 1000 });
    assert.equal(given.minutes, 12);
    assert.equal(given.endsAt, 1000 + 12 * 60000);
    const off = buildSelfTestPaper(sixCards(), { minutes: 'none', now: 1000 });
    assert.equal(off.untimed, true);
    assert.equal(off.endsAt, null);
    assert.equal(off.minutes, null);

    const { root, mem } = await withCards(sixCards());
    const { paper } = await mem.createSelfTest({ subject: '数学', untimed: true });
    assert.equal(paper.untimed, true);
    assert.equal(paper.endsAt, null);
    // Hours later the paper is still open and still takes answers.
    const saved = await readSaved(root);
    saved.selfTests[0].createdAt = Date.now() - 5 * 3600000;
    await fs.writeFile(stateFile(root), JSON.stringify(saved));
    const reopened = await makePlugin(root);
    const active = await reopened.getActiveSelfTest();
    assert.equal(active.paper.id, paper.id);
    assert.equal(active.expired, undefined);
    const firstItem = paper.items[0];
    const save = await reopened.saveSelfTest({ examId: paper.id, answers: { [firstItem.itemId]: { confidence: 'low', text: '草稿' } } });
    assert.equal(save.saved, true);
    const done = await reopened.submitSelfTest({ examId: paper.id, answers: {} });
    assert.equal(done.paper.result.reason, 'submit');
    assert.equal(done.late, undefined);
    const events = (await readSaved(root)).telemetryLog.filter((e) => e.type === 'exam.started');
    assert.match(events[0].summary, /不计时/);
});

test('grading: right is Good, wrong is Again, written to each question\'s own card (E-20, E-23)', async () => {
    const { root, mem } = await withCards(sixCards());
    const { paper } = await mem.createSelfTest({ subject: '数学' });
    const { answers, paper: full } = await rightAnswers(root, paper.id);
    // Get the first two wrong.
    for (const item of full.items.slice(0, 2)) {
        answers[item.itemId] = item.type === 'choice'
            ? { selectedIndex: (item.correctIndex + 1) % 4 }
            : { text: '完全不对的回答' };
    }
    const result = await mem.submitSelfTest({ examId: paper.id, answers });
    const rows = result.paper.result.items;
    const wrongRows = rows.filter((r) => r.status === 'wrong');
    const unsureRows = rows.filter((r) => r.status === 'unsure');
    assert.equal(rows.filter((r) => r.status === 'correct').length, 3);
    assert.equal(wrongRows.length + unsureRows.length, 2);
    const saved = await readSaved(root);
    for (const row of rows.filter((r) => r.applied)) {
        const reviewed = saved.cards.find((c) => c.id === row.cardId);
        assert.ok(reviewed.lastReviewAt >= paper.createdAt, `card ${row.cardId} reviewed`);
        assert.equal(row.rating, row.status === 'correct' ? 3 : 1);
    }
    assert.ok(saved.telemetryLog.some((e) => e.type === 'exam.finished' && e.payload.correct === 3));
    assert.equal(saved.studyDays.length, 1);
});

test('a wrong recall answer the match cannot judge waits for the student, then counts once (E-17)', async () => {
    const { root, mem } = await withCards([card('r', { back: '底面积乘高再除以三，也就是三分之一的柱体体积' })]);
    const { paper } = await mem.createSelfTest({ subject: '数学' });
    const result = await mem.submitSelfTest({ examId: paper.id, answers: { q1: { text: '柱体体积的三分之一' } } });
    assert.equal(result.paper.result.items[0].status, 'unsure');
    const before = (await readSaved(root)).cards[0].reps;
    const first = await mem.overrideSelfTest({ examId: paper.id, itemId: 'q1', correct: true });
    assert.equal(first.changed, true);
    const second = await mem.overrideSelfTest({ examId: paper.id, itemId: 'q1', correct: false });
    assert.equal(second.changed, false);
    const saved = await readSaved(root);
    assert.equal(saved.cards[0].reps, before + 1);
    assert.equal(second.paper.result.correctCount, 1);
});

test('equivalent answers are accepted: 12π, 12\\pi, about 37.7 (E-17)', async () => {
    const { gradeAnswer } = await import('../src/modules/main/dsh/selfTest.mjs');
    const item = { type: 'recall', answer: '12π' };
    for (const text of ['12π', String.raw`12\pi`, '12 pi', '约37.7', '37.70', '答：12π。']) {
        assert.equal(gradeAnswer(item, { text }), 'correct', text);
    }
    assert.equal(gradeAnswer(item, { text: '36' }), 'wrong');
    assert.equal(gradeAnswer(item, { text: '体积是 12π' }), 'correct');
    // Several candidates, a negation or an alternative is left for the student to check.
    for (const text of ['6π 12π 24π', '不是12π', '12π或24π', '12π，也就是37.7', '12π12π']) {
        assert.equal(gradeAnswer(item, { text }), 'unsure', text);
    }
    assert.equal(gradeAnswer({ type: 'recall', answer: '母线' }, { text: '这条线叫母线' }), 'correct');
    assert.equal(gradeAnswer({ type: 'recall', answer: '母线' }, { text: '这条线不是母线' }), 'unsure');
    assert.equal(gradeAnswer(item, { text: '' }), 'wrong');
    assert.equal(gradeAnswer({ type: 'choice', correctIndex: 2 }, { selectedIndex: 2 }), 'correct');
    assert.equal(gradeAnswer({ type: 'choice', correctIndex: 2 }, {}), 'wrong');
});

test('answers for questions not in the paper are ignored with a warning (E-21)', async () => {
    const { root, mem } = await withCards([...sixCards(), card('outside')]);
    const { paper } = await mem.createSelfTest({ subject: '数学', count: 2 });
    const result = await mem.submitSelfTest({ examId: paper.id, answers: { q99: { text: '答案outside' } } });
    assert.deepEqual(result.warnings, ['q99']);
    const saved = await readSaved(root);
    const inPaper = new Set(saved.selfTests[0].items.map((i) => i.cardId));
    const touched = saved.cards.filter((c) => c.reps !== 2).map((c) => c.id);
    assert.ok(touched.every((id) => inPaper.has(id)));
    assert.ok(saved.telemetryLog.some((e) => e.type === 'exam.warning'));
});

test('a card deleted during the test still comes back when the answer was wrong (E-22)', async () => {
    const { root, mem } = await withCards([card('gone')]);
    const { paper } = await mem.createSelfTest({ subject: '数学' });
    const { paper: full } = await rightAnswers(root, paper.id);
    const item = full.items[0];
    const wrong = item.type === 'choice'
        ? { selectedIndex: (item.correctIndex + 1) % item.options.length }
        : { text: '完全不对的回答' };
    await mem.deleteCards({ cardIds: ['gone'] });
    const res = await mem.submitSelfTest({ examId: paper.id, answers: { q1: wrong } });
    if (res.paper.result.items[0].status === 'unsure') {
        await mem.overrideSelfTest({ examId: paper.id, itemId: 'q1', correct: false });
    }
    const saved = await readSaved(root);
    const back = saved.cards.find((c) => c.front === '问题gone？');
    assert.ok(back, 'a new card was made');
    assert.equal(back.conceptId, 'concept_gone');
});

test('a blank paper writes no review and is not a study day (E-24)', async () => {
    const { root, mem } = await withCards(sixCards());
    const before = (await readSaved(root)).cards.map((c) => [c.reps, c.dueAt]);
    const { paper } = await mem.createSelfTest({ subject: '数学' });
    const result = await mem.submitSelfTest({ examId: paper.id, answers: {} });
    assert.ok(result.paper.result.items.every((r) => r.status === 'blank' && r.rating === undefined && r.blank));
    assert.equal(result.paper.result.blankCount, result.paper.result.total);
    const saved = await readSaved(root);
    assert.deepEqual(saved.cards.map((c) => [c.reps, c.dueAt]), before);
    assert.equal(saved.studyDays.length, 0);
});

test('a paper left open until it timed out on the next start resets nothing', async () => {
    const { root, mem } = await withCards(sixCards());
    const before = (await readSaved(root)).cards.map((c) => c.reps);
    await mem.createSelfTest({ subject: '数学' });
    const saved = await readSaved(root);
    saved.selfTests[0].endsAt = Date.now() - 60000;
    await fs.writeFile(stateFile(root), JSON.stringify(saved));
    const expired = (await (await makePlugin(root)).getActiveSelfTest()).expired;
    assert.equal(expired.paper.result.reason, 'timeout');
    const after = await readSaved(root);
    assert.deepEqual(after.cards.map((c) => c.reps), before);
    assert.equal(after.studyDays.length, 0);
});

test('a card is graded by self-tests at most once a day', async () => {
    const { root, mem } = await withCards([card('only')]);
    const first = (await mem.createSelfTest({ subject: '数学' })).paper;
    await mem.submitSelfTest({ examId: first.id, answers: (await rightAnswers(root, first.id)).answers });
    const afterFirst = (await readSaved(root)).cards[0];
    const second = (await mem.createSelfTest({ subject: '数学' })).paper;
    assert.equal(second.items[0].prompt, first.items[0].prompt, 'the only card comes again');
    const res = await mem.submitSelfTest({ examId: second.id, answers: (await rightAnswers(root, second.id)).answers });
    const row = res.paper.result.items[0];
    assert.equal(row.status, 'correct');
    assert.equal(row.gradeSkipped, 'graded-today');
    const afterSecond = (await readSaved(root)).cards[0];
    assert.equal(afterSecond.reps, afterFirst.reps);
    assert.equal(afterSecond.dueAt, afterFirst.dueAt);
});

async function pastDeadline(root) {
    const saved = await readSaved(root);
    saved.selfTests[0].endsAt = Date.now() - 60000;
    await fs.writeFile(stateFile(root), JSON.stringify(saved));
    return makePlugin(root);
}

test('after the deadline the server takes no new answers', async () => {
    const one = await withCards(sixCards());
    const p1 = (await one.mem.createSelfTest({ subject: '数学' })).paper;
    const a1 = (await rightAnswers(one.root, p1.id)).answers;
    const save = await (await pastDeadline(one.root)).saveSelfTest({ examId: p1.id, answers: a1 });
    assert.equal(save.saved, false);
    assert.equal(save.paper.status, 'submitted');
    assert.ok(save.paper.result.items.every((r) => r.status === 'blank'));

    const two = await withCards(sixCards());
    const p2 = (await two.mem.createSelfTest({ subject: '数学' })).paper;
    const a2 = (await rightAnswers(two.root, p2.id)).answers;
    const res = await (await pastDeadline(two.root)).submitSelfTest({ examId: p2.id, answers: a2 });
    assert.equal(res.late, true);
    assert.equal(res.paper.result.reason, 'timeout');
    assert.equal(res.paper.result.correctCount, 0);
});

test('when the file cannot be written the result is kept and says it will be saved later (E-25)', async () => {
    const { root, mem } = await withCards(sixCards());
    const { paper } = await mem.createSelfTest({ subject: '数学' });
    // A directory where the file should be makes every write fail.
    await fs.rm(stateFile(root));
    await fs.mkdir(stateFile(root));
    const result = await mem.submitSelfTest({ examId: paper.id, answers: {} });
    assert.equal(result.saveDeferred, true);
    assert.equal(result.paper.status, 'submitted');
    assert.equal(result.paper.result.total, 5);
});

test('handing in twice grades once (E-26)', async () => {
    const { root, mem } = await withCards(sixCards());
    const { paper } = await mem.createSelfTest({ subject: '数学' });
    const first = await mem.submitSelfTest({ examId: paper.id, answers: {} });
    const repsAfterFirst = (await readSaved(root)).cards.map((c) => c.reps);
    const second = await mem.submitSelfTest({ examId: paper.id, answers: {} });
    assert.equal(second.alreadySubmitted, true);
    assert.deepEqual(second.paper.result, first.paper.result);
    assert.deepEqual((await readSaved(root)).cards.map((c) => c.reps), repsAfterFirst);
});

test('leaving a test writes no review and cannot be handed in later (E-13)', async () => {
    const { root, mem } = await withCards(sixCards());
    const { paper } = await mem.createSelfTest({ subject: '数学' });
    const before = (await readSaved(root)).cards.map((c) => c.reps);
    assert.equal((await mem.abandonSelfTest({ examId: paper.id })).abandoned, true);
    const late = await mem.submitSelfTest({ examId: paper.id, answers: {} });
    assert.equal(late.abandoned, true);
    assert.deepEqual((await readSaved(root)).cards.map((c) => c.reps), before);
});

test('only the main window can create or hand in a self-test (E-27)', async () => {
    const Module = require('node:module');
    const handlers = new Map();
    const originalLoad = Module._load;
    const HANDLERS_PATH = '../src/modules/main/ipc/dshHandlers.js';
    let dshHandlers;
    try {
        delete require.cache[require.resolve(HANDLERS_PATH)];
        Module._load = function patchedLoad(request, parent, isMain) {
            if (request === 'electron') return { ipcMain: { handle: (c, h) => handlers.set(c, h) }, shell: {} };
            return originalLoad.call(this, request, parent, isMain);
        };
        dshHandlers = require(HANDLERS_PATH);
    } finally {
        Module._load = originalLoad;
    }
    const mainContents = { id: 1 };
    const calls = [];
    const memory = new Proxy({}, { get: (_t, name) => async () => { calls.push(name); return {}; } });
    dshHandlers.initialize({
        getMainWindow: () => ({ isDestroyed: () => false, webContents: mainContents }),
        dshBridge: { ensureReady: async () => ({ memory }) },
    });
    for (const channel of ['dsh:selftest-create', 'dsh:selftest-submit', 'dsh:selftest-override', 'dsh:focus-start', 'dsh:focus-end']) {
        const fromPet = await handlers.get(channel)({ sender: { id: 2 } }, {});
        assert.equal(fromPet.success, false, channel);
    }
    assert.equal(calls.length, 0);
    const fromMain = await handlers.get('dsh:selftest-create')({ sender: mainContents }, {});
    assert.equal(fromMain.success, true);
    assert.deepEqual(calls, ['createSelfTest']);
    const read = await handlers.get('dsh:selftest-active')({ sender: { id: 2 } }, {});
    assert.equal(read.success, true);
});

test('an old state gets the self-test and focus lists on upgrade', async () => {
    const root = await tmp();
    await fs.mkdir(path.dirname(stateFile(root)), { recursive: true });
    await fs.writeFile(stateFile(root), JSON.stringify({ version: 3, cards: [], concepts: [], studyDays: [], telemetryLog: [] }));
    const mem = await makePlugin(root);
    await mem.getFsrsDashboard({});
    const saved = await readSaved(root);
    assert.equal(saved.version, 4);
    assert.deepEqual(saved.selfTests, []);
    assert.deepEqual(saved.focusSessions, []);
});
