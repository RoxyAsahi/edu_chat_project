const test = require('node:test');
const assert = require('assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');

// Focus session (/focus): timer record, the summary and when it counts as a study day.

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
        // These tests read the file right after a change.
        deferredSaveMs: 0,
    });
    return ctx.unistudyMemory;
}

const stateFile = (root) => path.join(root, 'DshLearningState', 'learning-state.json');
const readSaved = async (root) => JSON.parse(await fs.readFile(stateFile(root), 'utf8'));

async function fresh(extra = {}) {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'unistudy-focus-'));
    await fs.mkdir(path.dirname(stateFile(root)), { recursive: true });
    await fs.writeFile(stateFile(root), JSON.stringify({
        version: 4, cards: [], concepts: [], studyDays: [], telemetryLog: [], selfTests: [], focusSessions: [], ...extra,
    }));
    return { root, mem: await makePlugin(root) };
}

// Moves a saved session back in time, as if it had been running for `minutes`.
async function backdate(root, focusId, minutes) {
    const saved = await readSaved(root);
    const session = saved.focusSessions.find((f) => f.id === focusId);
    const shift = minutes * 60000;
    session.startedAt -= shift;
    session.endsAt -= shift;
    await fs.writeFile(stateFile(root), JSON.stringify(saved));
    return makePlugin(root);
}

test('starting a focus records 25 minutes by default and the goal (F-01, F-02)', async () => {
    const { mem } = await fresh();
    const before = Date.now();
    const { session } = await mem.startFocus({});
    assert.equal(session.plannedMinutes, 25);
    assert.equal(session.status, 'running');
    assert.ok(Math.abs(session.endsAt - (before + 25 * 60000)) < 2000);
    const { mem: mem2 } = await fresh();
    const second = await mem2.startFocus({ minutes: 50, goal: '背单词' });
    assert.equal(second.session.plannedMinutes, 50);
    assert.equal(second.session.goal, '背单词');
});

test('0 and 999 minutes are clamped (F-03)', async () => {
    const { clampFocusMinutes } = await import('../src/modules/main/dsh/selfTest.mjs');
    assert.equal(clampFocusMinutes(0), 25);
    assert.equal(clampFocusMinutes(999), 180);
    assert.equal(clampFocusMinutes('abc'), 25);
    assert.equal(clampFocusMinutes(45), 45);
});

test('starting again while focusing asks first; restart replaces without an event (F-04)', async () => {
    const { root, mem } = await fresh();
    const first = await mem.startFocus({ minutes: 25 });
    const again = await mem.startFocus({ minutes: 25 });
    assert.equal(again.conflict, true);
    assert.equal(again.session.id, first.session.id);
    const restarted = await mem.startFocus({ minutes: 30, restart: true });
    assert.equal(restarted.conflict, false);
    assert.notEqual(restarted.session.id, first.session.id);
    const saved = await readSaved(root);
    assert.equal(saved.telemetryLog.filter((e) => e.type === 'focus.finished').length, 0);
});

test('a pause keeps the remaining time and paused minutes do not count (F-05)', async () => {
    const { root, mem } = await fresh();
    const { session } = await mem.startFocus({ minutes: 25 });
    const paused = await mem.updateFocus({ focusId: session.id, status: 'paused' });
    assert.equal(paused.session.status, 'paused');
    assert.ok(paused.session.remainingMs > 24 * 60000);
    // Ten minutes pass while paused.
    const saved = await readSaved(root);
    const s = saved.focusSessions[0];
    s.startedAt -= 10 * 60000;
    s.pausedAt -= 0;
    await fs.writeFile(stateFile(root), JSON.stringify(saved));
    const reopened = await makePlugin(root);
    const ended = await reopened.endFocus({ focusId: session.id });
    // Ten minutes before the pause point were focused time; the pause itself added none.
    assert.equal(ended.session.result.minutes, 10);
});

test('a focus that ended while the app was closed shows its summary once, with one event (F-06, F-07)', async () => {
    const { root, mem } = await fresh();
    const { session } = await mem.startFocus({ minutes: 25 });
    const reopened = await backdate(root, session.id, 40);
    const first = await reopened.getActiveFocus();
    assert.equal(first.session, null);
    assert.equal(first.pendingSummary.id, session.id);
    assert.equal(first.pendingSummary.result.minutes, 25);
    const second = await reopened.getActiveFocus();
    assert.equal(second.pendingSummary, null);
    const saved = await readSaved(root);
    assert.equal(saved.telemetryLog.filter((e) => e.type === 'focus.finished').length, 1);
});

test('the summary counts questions answered during the focus (F-20)', async () => {
    const { root, mem } = await fresh();
    const { session } = await mem.startFocus({ minutes: 25 });
    for (const [i, rating] of [3, 3, 1, 3, 1, 4].entries()) {
        await mem.recordStandaloneCard({ front: `题${i}？`, back: `答${i}`, rating, subject: '数学' });
    }
    // The focus began 25 minutes ago and its time is up just now.
    const saved0 = await readSaved(root);
    saved0.focusSessions[0].startedAt -= 25 * 60000;
    saved0.focusSessions[0].endsAt = Date.now() + 1000;
    await fs.writeFile(stateFile(root), JSON.stringify(saved0));
    const reopened = await makePlugin(root);
    const ended = await reopened.endFocus({ focusId: session.id, reason: 'timeout' });
    assert.equal(ended.session.result.minutes, 25);
    assert.equal(ended.session.result.questions, 6);
    assert.equal(ended.session.result.correct, 4);
    assert.equal(ended.session.result.accuracy, 67);
    const saved = await readSaved(root);
    const event = saved.telemetryLog.find((e) => e.type === 'focus.finished');
    assert.equal(event.payload.minutes, 25);
});

test('under 10 minutes is recorded but is not a study day; 10 or more is (F-21, F-22)', async () => {
    const { root, mem } = await fresh();
    const short = await mem.startFocus({ minutes: 25 });
    let reopened = await backdate(root, short.session.id, 6);
    const shortEnd = await reopened.endFocus({ focusId: short.session.id });
    assert.equal(shortEnd.session.result.minutes, 6);
    assert.equal(shortEnd.session.result.studyDay, false);
    assert.equal((await readSaved(root)).studyDays.length, 0);

    const long = await reopened.startFocus({ minutes: 25 });
    reopened = await backdate(root, long.session.id, 12);
    const longEnd = await reopened.endFocus({ focusId: long.session.id });
    assert.equal(longEnd.session.result.studyDay, true);
    assert.equal((await readSaved(root)).studyDays.length, 1);
});

test('a focus that crosses midnight counts for the day it started (F-23)', async () => {
    const { localStudyDayKey } = await import('../src/modules/main/dsh/plugins/studyDomainPlugins.mjs');
    const { root, mem } = await fresh();
    const { session } = await mem.startFocus({ minutes: 30 });
    const saved = await readSaved(root);
    const s = saved.focusSessions[0];
    const lateEvening = new Date();
    // 用前天晚上：若用昨晚，在 00:00–00:20 之间跑测试时这段专注还没结束。
    lateEvening.setDate(lateEvening.getDate() - 2);
    lateEvening.setHours(23, 50, 0, 0);
    s.startedAt = lateEvening.getTime();
    s.endsAt = s.startedAt + 30 * 60000;
    await fs.writeFile(stateFile(root), JSON.stringify(saved));
    const reopened = await makePlugin(root);
    await reopened.getActiveFocus();
    const after = await readSaved(root);
    assert.deepEqual(after.studyDays, [localStudyDayKey(lateEvening.getTime())]);
});

test('ending twice records once and can add the self-rating afterwards (F-24)', async () => {
    const { root, mem } = await fresh();
    const { session } = await mem.startFocus({ minutes: 25 });
    const reopened = await backdate(root, session.id, 15);
    const first = await reopened.endFocus({ focusId: session.id });
    assert.equal(first.alreadyEnded, false);
    const second = await reopened.endFocus({ focusId: session.id, selfRating: 'partial' });
    assert.equal(second.alreadyEnded, true);
    assert.equal(second.session.result.selfRating, 'partial');
    const saved = await readSaved(root);
    assert.equal(saved.telemetryLog.filter((e) => e.type === 'focus.finished').length, 1);
});

test('the one-line note is saved with the round and can be rewritten later', async () => {
    const { root, mem } = await fresh();
    const { session } = await mem.startFocus({ minutes: 25, goal: '导数' });
    const reopened = await backdate(root, session.id, 20);
    const first = await reopened.endFocus({ focusId: session.id, note: '  链式法则\n还是会漏  ' });
    assert.equal(first.session.result.note, '链式法则 还是会漏');
    const later = await reopened.endFocus({ focusId: session.id, note: 'x'.repeat(120) });
    assert.equal(later.session.result.note.length, 80);
    const kept = await reopened.endFocus({ focusId: session.id, selfRating: 'done' });
    assert.equal(kept.session.result.note.length, 80);
    const dashboard = await reopened.getFsrsDashboard({});
    assert.equal(dashboard.weeklyReport.focus.rounds, 1);
    assert.equal(dashboard.weeklyReport.focus.notes.length, 1);
    assert.equal(dashboard.weeklyReport.empty, false);
});
