const test = require('node:test');
const assert = require('assert/strict');

const loadModel = () => import('../src/modules/renderer/app/dshLearning/selfTestModel.js');
const loadFocus = () => import('../src/modules/renderer/app/dshLearning/focusController.js');

test('exam arguments: scope, count and minutes in any order; a bare number is the count', async () => {
    const { parseExamArgs } = await loadModel();
    assert.deepEqual(parseExamArgs('圆锥 8题 15分钟'), { scope: '圆锥', count: 8, minutes: 15 });
    assert.deepEqual(parseExamArgs('20分钟 6道 一般过去时'), { scope: '一般过去时', count: 6, minutes: 20 });
    assert.deepEqual(parseExamArgs('5'), { scope: '', count: 5, minutes: undefined });
    assert.deepEqual(parseExamArgs(''), { scope: '', count: undefined, minutes: undefined });
    assert.deepEqual(parseExamArgs('圆锥 不计时 8题'), { scope: '圆锥', count: 8, minutes: undefined, untimed: true });
    // A time given next to 不计时 is ignored, not read as part of the scope.
    assert.equal(parseExamArgs('不限时 20分钟').untimed, true);
});

test('result rows: confident-but-wrong answers come first and keep their paper number', async () => {
    const { orderResultRows, isConfidentWrong, buildSelfTestMarkdown } = await loadModel();
    const rows = [
        { itemId: 'q1', status: 'correct', confidence: 'high' },
        { itemId: 'q2', status: 'wrong', confidence: 'low' },
        { itemId: 'q3', status: 'wrong', confidence: 'high' },
        { itemId: 'q4', status: 'blank' },
    ];
    assert.equal(isConfidentWrong(rows[2]), true);
    assert.equal(isConfidentWrong(rows[1]), false);
    assert.deepEqual(orderResultRows(rows).map((x) => [x.row.itemId, x.number]), [['q3', 3], ['q1', 1], ['q2', 2], ['q4', 4]]);
    assert.deepEqual(orderResultRows(null), []);
    assert.match(buildSelfTestMarkdown({ untimed: true, minutes: null, result: { items: [] } }), /不计时/);
    assert.match(buildSelfTestMarkdown({ minutes: 7, result: { items: [] } }), /用时上限：7 分钟/);
});

test('focus arguments: start with minutes and goal, or stop, pause and resume', async () => {
    const { parseFocusArgs } = await loadModel();
    assert.deepEqual(parseFocusArgs('50 背单词'), { action: 'start', minutes: 50, goal: '背单词' });
    assert.deepEqual(parseFocusArgs('30分钟'), { action: 'start', minutes: 30, goal: '' });
    assert.deepEqual(parseFocusArgs('abc'), { action: 'start', minutes: undefined, goal: 'abc' });
    assert.deepEqual(parseFocusArgs('结束'), { action: 'stop' });
    assert.deepEqual(parseFocusArgs('暂停'), { action: 'pause' });
    assert.deepEqual(parseFocusArgs('继续'), { action: 'resume' });
});

test('the countdown never goes negative and the screen reader hears each minute once', async () => {
    const { formatRemaining, timerAnnouncement } = await loadModel();
    assert.equal(formatRemaining(-5), '00:00');
    assert.equal(formatRemaining(61000), '01:01');
    let said = timerAnnouncement(180000, null);
    assert.equal(said.text, '还剩 3 分钟。');
    assert.equal(timerAnnouncement(179000, said.minute).text, '');
    said = timerAnnouncement(60000, 2);
    assert.match(said.text, /还剩 1 分钟.*自动交卷/);
    assert.equal(timerAnnouncement(0, 1).text, '');
});

test('answered count needs an option for a choice and text for a recall question', async () => {
    const { answeredCount } = await loadModel();
    const paper = { items: [{ itemId: 'q1', type: 'choice' }, { itemId: 'q2', type: 'recall' }, { itemId: 'q3', type: 'recall' }] };
    assert.equal(answeredCount(paper, { q1: { selectedIndex: 0 }, q2: { text: '  ' }, q3: { text: 'V=1/3πr²h', confidence: 'low' } }), 2);
    assert.equal(answeredCount(paper, { q1: { confidence: 'high' } }), 0);
});

test('a result never says 0 分 and tells what to practise next', async () => {
    const { buildResultSummary } = await loadModel();
    const none = buildResultSummary({ total: 4, correctCount: 0, wrongCount: 4, unsureCount: 0 });
    assert.doesNotMatch(`${none.headline}${none.detail}`, /0 ?分/);
    assert.match(none.detail, /明天会再出现/);
    assert.equal(buildResultSummary({ total: 3, correctCount: 3 }).tone, 'success');
    assert.equal(buildResultSummary({ total: 5, correctCount: 2, wrongCount: 2, unsureCount: 1 }).headline, '答对 2 / 5');
    assert.match(buildResultSummary({ total: 2, correctCount: 0, unsureCount: 2 }).headline, /先确认 2 道/);
    const blank = buildResultSummary({ total: 3, correctCount: 0, blankCount: 3 });
    assert.equal(blank.headline, '这次没有作答');
    assert.match(blank.detail, /不会改动复习安排/);
    assert.match(buildResultSummary({ total: 3, correctCount: 1, wrongCount: 1, blankCount: 1 }).detail, /1 道没作答/);
});

test('the export and the retry request list what the student answered', async () => {
    const { buildSelfTestMarkdown, buildRetryRequest } = await loadModel();
    const paper = {
        subject: '数学',
        scope: '圆锥',
        minutes: 10,
        submittedAt: new Date(2026, 10, 29, 9).getTime(),
        result: {
            total: 2,
            correctCount: 1,
            wrongCount: 1,
            items: [
                { itemId: 'q1', type: 'choice', prompt: '圆锥体积？', options: ['1/3πr²h', 'πr²h'], response: { selectedIndex: 1 }, answer: '1/3πr²h', status: 'wrong', conceptLabel: '圆锥体积' },
                { itemId: 'q2', type: 'recall', prompt: '母线是什么？', response: { text: '顶点到底面圆周的线段' }, answer: '顶点到底面圆周上任一点的线段', status: 'correct' },
            ],
        },
    };
    const md = buildSelfTestMarkdown(paper);
    assert.match(md, /^# 闭卷自测 · 2026-11-29/);
    assert.match(md, /## 第 1 题（答错）/);
    assert.match(md, /我的答案：πr²h/);
    assert.match(md, /正确答案：1\/3πr²h/);
    const retry = buildRetryRequest(paper);
    assert.match(retry, /1\. 圆锥体积？（圆锥体积）/);
    assert.doesNotMatch(retry, /母线/);
    assert.equal(buildRetryRequest({ result: { items: [paper.result.items[1]] } }), '');
    const blankRow = { ...paper.result.items[1], prompt: '侧面积公式？', status: 'blank', response: {} };
    assert.match(buildRetryRequest({ result: { items: [blankRow] } }), /侧面积公式/);
    assert.match(buildSelfTestMarkdown({ result: { items: [blankRow] } }), /（未作答）/);
});

test('the focus summary counts questions and says when it is not a study day yet', async () => {
    const { buildFocusSummary } = await loadModel();
    const long = buildFocusSummary({ goal: '背单词', result: { minutes: 25, questions: 6, correct: 5, studyDay: true, selfRating: 'done' } });
    assert.equal(long.headline, '专注 25 分钟 · 背单词');
    assert.match(long.detail, /做了 6 道题，答对 5 道/);
    assert.equal(long.selfRatingText, '完成了');
    const short = buildFocusSummary({ result: { minutes: 6, reason: 'reset', studyDay: false } });
    assert.match(short.detail, /提前结束/);
    assert.match(short.detail, /满 10 分钟才算学习日/);
});

function fakeFocusDeps(overrides = {}) {
    const calls = [];
    const state = { layout: { focusSessionId: '', pomodoroStatus: 'idle' }, composer: {} };
    const toasts = [];
    const islandCalls = [];
    const chatAPI = {
        dshStartFocus: async (p) => {
            calls.push(['start', p]);
            return { success: true, conflict: false, session: { id: 'f1', plannedMinutes: p.minutes || 25, goal: p.goal, endsAt: Date.now() + 60000, status: 'running' } };
        },
        dshUpdateFocus: async (p) => { calls.push(['update', p]); return { success: true }; },
        dshEndFocus: async (p) => { calls.push(['end', p]); return { success: true, session: null }; },
        dshGetActiveFocus: async () => ({ success: true, session: null, pendingSummary: null }),
        ...overrides.chatAPI,
    };
    const store = {
        getState: () => state,
        patchState: (slice, patch) => { state[slice] = { ...state[slice], ...patch }; },
        subscribe: () => () => {},
    };
    const island = {
        startFocusRound: (p) => { islandCalls.push(['startFocusRound', p]); state.layout = { ...state.layout, focusSessionId: p.focusSessionId, pomodoroStatus: 'running' }; },
        pausePomodoro: () => islandCalls.push(['pause']),
        resumePomodoro: () => islandCalls.push(['resume']),
        resetPomodoro: () => islandCalls.push(['reset']),
    };
    const ui = { showToastNotification: (m) => toasts.push(m) };
    return { deps: { chatAPI, store, island, ui, documentObj: {}, windowObj: { confirm: overrides.confirm || (() => false) } }, calls, state, toasts, islandCalls };
}

test('/focus starts a saved round on the island and marks the composer as focusing', async () => {
    const { createFocusController } = await loadFocus();
    const f = fakeFocusDeps();
    const ctrl = createFocusController(f.deps);
    await ctrl.handleCommand('50 背单词');
    assert.deepEqual(f.calls[0], ['start', { minutes: 50, goal: '背单词', restart: false }]);
    assert.equal(f.islandCalls[0][1].focusSessionId, 'f1');
    assert.equal(f.state.composer.focusActive, true);
});

test('starting while a round runs asks first; no means nothing changes', async () => {
    const { createFocusController } = await loadFocus();
    let asked = '';
    const f = fakeFocusDeps({
        confirm: (text) => { asked = text; return false; },
        chatAPI: {
            dshStartFocus: async (p) => ({ success: true, conflict: true, session: { id: 'old', status: 'running', endsAt: Date.now() + 9 * 60000 } }),
        },
    });
    await createFocusController(f.deps).handleCommand('25');
    assert.match(asked, /还剩 9 分钟，要重新开始吗？/);
    assert.equal(f.islandCalls.length, 0);
});

test('stop, pause and resume without a round only explain; with one they drive the island', async () => {
    const { createFocusController } = await loadFocus();
    const f = fakeFocusDeps();
    const ctrl = createFocusController(f.deps);
    await ctrl.handleCommand('结束');
    assert.equal(f.islandCalls.length, 0);
    assert.match(f.toasts[0], /没有在专注/);
    f.state.layout = { focusSessionId: 'f1', pomodoroStatus: 'running' };
    await ctrl.handleCommand('暂停');
    await ctrl.handleCommand('结束');
    assert.deepEqual(f.islandCalls.map((c) => c[0]), ['pause', 'reset']);
});

test('pausing and resuming on the island is written to the record once per change', async () => {
    const { createFocusController } = await loadFocus();
    const f = fakeFocusDeps();
    const ctrl = createFocusController(f.deps);
    await ctrl.handleCommand('25');
    ctrl.onLayoutChange({ focusSessionId: 'f1', pomodoroStatus: 'running' });
    ctrl.onLayoutChange({ focusSessionId: 'f1', pomodoroStatus: 'paused' });
    ctrl.onLayoutChange({ focusSessionId: 'f1', pomodoroStatus: 'paused' });
    ctrl.onLayoutChange({ focusSessionId: 'f1', pomodoroStatus: 'running' });
    await new Promise((r) => setImmediate(r));
    const updates = f.calls.filter((c) => c[0] === 'update').map((c) => c[1].status);
    assert.deepEqual(updates, ['paused', 'running']);
});

test('the focus summary card saves a one-line note, and closing saves what was typed', async () => {
    const { JSDOM } = require('jsdom');
    const { createFocusController } = await loadFocus();
    const dom = new JSDOM('<body></body>');
    const f = fakeFocusDeps({
        chatAPI: {
            dshEndFocus: async (p) => {
                f.calls.push(['end', p]);
                return { success: true, session: { id: 'f1', result: { minutes: 25, note: p.note ?? '', selfRating: p.selfRating || '' } } };
            },
        },
    });
    const ctrl = createFocusController({ ...f.deps, documentObj: dom.window.document });
    ctrl.showSummary({ id: 'f1', plannedMinutes: 25, goal: '导数', result: { minutes: 25, note: '' } });
    const doc = dom.window.document;
    const input = doc.querySelector('[data-focus-note]');
    assert.ok(input);
    input.value = '链式法则还是会漏';
    doc.querySelector('[data-focus-action="note"]').click();
    await new Promise((r) => setTimeout(r, 0));
    assert.deepEqual(f.calls.at(-1), ['end', { focusId: 'f1', note: '链式法则还是会漏' }]);
    assert.match(f.toasts.at(-1), /周报/);

    // Unchanged note: closing does not save again.
    const before = f.calls.length;
    doc.querySelector('[data-focus-action="close"]').click();
    await new Promise((r) => setTimeout(r, 0));
    assert.equal(f.calls.length, before);
    assert.equal(doc.querySelector('.focus-summary'), null);

    ctrl.showSummary({ id: 'f1', result: { minutes: 25, note: '' } });
    doc.querySelector('[data-focus-note]').value = '<b>x</b>';
    doc.querySelector('[data-focus-action="close"]').click();
    await new Promise((r) => setTimeout(r, 0));
    assert.deepEqual(f.calls.at(-1), ['end', { focusId: 'f1', note: '<b>x</b>' }]);
    dom.window.close();
});

test('self-test result and empty notices show Unico art', () => {
    const fs = require('node:fs');
    const path = require('node:path');
    const source = fs.readFileSync(path.resolve(__dirname, '../src/modules/renderer/app/dshLearning/selfTestView.js'), 'utf8');
    assert.match(source, /unicoArtHtml\(hasWrong \? 'exam' : 'trophy', 'xs'\)/);
    assert.match(source, /art: res\.reason === 'scope-miss' \? 'search' : 'exam'/);
    assert.ok(fs.existsSync(path.resolve(__dirname, '../src/assets/illustrations/unico/exam.webp')), 'exam art shipped');
});

test('focus summary and empty reader panes show Unico art', () => {
    const fs = require('node:fs');
    const path = require('node:path');
    const app = path.resolve(__dirname, '../src/modules/renderer/app');
    const focus = fs.readFileSync(path.join(app, 'dshLearning/focusController.js'), 'utf8');
    assert.match(focus, /unicoArtHtml\('focus', 'xs'\)/);
    const reader = fs.readFileSync(path.join(app, 'reader/readerController.js'), 'utf8');
    assert.match(reader, /unicoArtHtml\('source', 'sm'\)/);
    assert.match(reader, /unicoArtHtml\('point', 'sm'\)/);
    assert.doesNotMatch(reader, /DOCX|系统会立即/);
    assert.ok(fs.existsSync(path.resolve(__dirname, '../src/assets/illustrations/unico/focus.webp')), 'focus art shipped');
});

test('study companion shows a finish banner once every section is done', () => {
    const fs = require('node:fs');
    const path = require('node:path');
    const app = path.resolve(__dirname, '../src/modules/renderer/app');
    const companion = fs.readFileSync(path.join(app, 'artifacts/studyCompanionView.js'), 'utf8');
    assert.match(companion, /const allDone = sections\.length > 0 && doneCount === sections\.length/);
    assert.match(companion, /data-comp-finish="true"[\s\S]{0,80}unicoArtHtml\('trophy', 'xs'\)/);
    const mindMap = fs.readFileSync(path.join(app, 'artifacts/mindMapView.js'), 'utf8');
    assert.doesNotMatch(mindMap, /苏格拉底式精讲|`命中 \$\{matchCount\}`/);
});

test('stats, shelf and retrieval-test empty states show Unico art', () => {
    const fs = require('node:fs');
    const path = require('node:path');
    const app = path.resolve(__dirname, '../src/modules/renderer/app');
    const inspector = fs.readFileSync(path.join(app, 'dshLearning/inspectorModalView.js'), 'utf8');
    assert.match(inspector, /unicoArtHtml\('stats', 'sm'\)\}<span>还没有学习统计/);
    const shelf = fs.readFileSync(path.join(app, 'shelf/shelfController.js'), 'utf8');
    assert.match(shelf, /unicoArtHtml\('source', 'xs'\)\}<span>这个分组还没有资料/);
    assert.match(shelf, /unicoArtHtml\('source', 'sm'\)\}<strong>我的资料还是空的/);
    const source = fs.readFileSync(path.join(app, 'source/sourceDom.js'), 'utf8');
    assert.match(source, /unicoArtHtml\('search', 'sm'\)\}<strong>还没有检索结果/);
    assert.ok(fs.existsSync(path.resolve(__dirname, '../src/assets/illustrations/unico/stats.webp')), 'stats art shipped');
});

test('empty quest level and capsule topic list show Unico art', () => {
    const fs = require('node:fs');
    const path = require('node:path');
    const app = path.resolve(__dirname, '../src/modules/renderer/app');
    const learning = fs.readFileSync(path.join(app, 'dshLearning/dshLearningController.js'), 'utf8');
    assert.match(learning, /unicoArtHtml\('chest', 'sm'\)\}<span>这一关还没有题目卡片/);
    const workspace = fs.readFileSync(path.join(app, 'workspace/workspaceController.js'), 'utf8');
    assert.match(workspace, /unicoArtHtml\('chat', 'xs'\)\}<span>还没有更早的对话/);
    assert.ok(fs.existsSync(path.resolve(__dirname, '../src/assets/illustrations/unico/chest.webp')), 'chest art shipped');
});
