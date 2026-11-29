const test = require('node:test');
const assert = require('assert/strict');
const fs = require('fs-extra');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');

const load = (rel) => import(pathToFileURL(path.join(__dirname, '..', rel)).href);
const { renderHtmlToPdf, HIDDEN_WINDOW_OPTIONS } = require('../src/modules/main/utils/htmlToPdf');

const DAY = 24 * 60 * 60 * 1000;
const NOW = new Date(2026, 10, 29, 15, 0, 0).getTime();
const entry = (cardId, daysAgo, rating, source = 'review') => ({ cardId, at: NOW - daysAgo * DAY, rating, source });

const cards = [
    { id: 'a', subject: '数学', conceptLabel: '导数定义', front: '导数的定义式是什么', back: '极限 lim (f(x+h)-f(x))/h' },
    { id: 'b', subject: '数学', conceptLabel: '链式法则', front: 'sin(2x) 的导数', back: '2cos(2x)', misconceptionTags: ['漏乘内层导数'] },
    { id: 'c', subject: '语文', conceptLabel: '炼字', front: '“落”字好在哪里', back: '化虚为实',
        lastWrongAnswer: { text: 'A. 写桂花飘落', source: 'quest', at: NOW - DAY, count: 2, tag: '主语张冠李戴' } },
    { id: 'd', subject: '数学', conceptLabel: '导数定义', front: '从没错过的题', back: '…' },
];

test('wrong answers are grouped by subject and point, with what the student answered', async () => {
    const { buildMistakeBook } = await load('src/modules/main/dsh/mistakeBook.mjs');
    const reviewLog = [
        entry('a', 3, 1), entry('a', 2, 2), // missed twice, never fixed
        entry('b', 4, 1, 'selftest'), entry('b', 1, 4), // fixed later
        entry('d', 1, 3), entry('d', 0, 4),
        entry('a', 0, 1, 'capture'), // not practice
    ];
    const book = buildMistakeBook({ reviewLog, cards, now: NOW });
    assert.equal(book.empty, false);
    assert.equal(book.total, 3);
    assert.equal(book.fixedCount, 1);
    assert.equal(book.subjects[0].subject, '数学');
    assert.equal(book.subjects[0].count, 2);

    const math = book.subjects[0].concepts.flatMap((c) => c.items);
    const a = math.find((i) => i.cardId === 'a');
    assert.equal(a.misses, 2);
    assert.equal(a.myAnswer, '复习时记得有点模糊');
    assert.equal(a.correct, '极限 lim (f(x+h)-f(x))/h');
    assert.equal(a.fixed, false);
    const b = math.find((i) => i.cardId === 'b');
    assert.equal(b.fixed, true);
    assert.deepEqual(b.tags, ['漏乘内层导数']);

    // A quest choice card has no log entry: its saved answer is its only trace.
    const c = book.subjects[1].concepts[0].items[0];
    assert.equal(c.myAnswer, 'A. 写桂花飘落');
    assert.equal(c.misses, 2);
    assert.deepEqual(c.tags, ['主语张冠李戴']);

    // Unfixed first.
    const flat = book.subjects.flatMap((s) => s.concepts.flatMap((k) => k.items));
    assert.equal(flat.filter((i) => i.fixed).length, 1);
});

test('the subject filter, deleted cards and an empty record are respected', async () => {
    const { buildMistakeBook } = await load('src/modules/main/dsh/mistakeBook.mjs');
    const onlyA = buildMistakeBook({ reviewLog: [entry('a', 1, 1), entry('gone', 1, 1)], cards, keepEntry: (e) => e.cardId === 'a', now: NOW });
    assert.equal(onlyA.total, 1);
    assert.equal(onlyA.subjects[0].concepts[0].items[0].cardId, 'a');
    const empty = buildMistakeBook({ reviewLog: [], cards: [cards[0]], now: NOW });
    assert.equal(empty.empty, true);
    assert.deepEqual(empty.subjects, []);
});

test('answers are described in words and each wrong answer is counted', async () => {
    const { describeQuestAnswer, describeSelfTestAnswer, noteWrongAnswer } = await load('src/modules/main/dsh/mistakeBook.mjs');
    const choice = { type: 'choice_scaffold', options: [{ id: 'a', label: 'A', text: '2 倍' }, { id: 'b', label: 'B', text: '4 倍' }] };
    assert.equal(describeQuestAnswer(choice, { optionId: 'a' }), 'A. 2 倍');
    const bug = { type: 'spot_bug', steps: [{ id: 's2', label: '步骤 2', content: '代入 6²' }], fixOptions: [{ id: 'f1', text: '去掉 1/3' }] };
    assert.equal(describeQuestAnswer(bug, { stepId: 's2', fixId: 'f1' }), '认为错在步骤 2：代入 6²；改成：去掉 1/3');
    const asm = { type: 'assemble', tokens: [{ id: 't1', text: 'h =' }, { id: 't2', text: 'V ÷ 3' }] };
    assert.equal(describeQuestAnswer(asm, { order: ['t1', 't2'] }), 'h = V ÷ 3');
    assert.equal(describeQuestAnswer({ type: 'active_recall' }, { rating: 1 }), '没想起来');

    assert.equal(describeSelfTestAnswer({ type: 'choice', options: ['x', 'y'], response: { selectedIndex: 1 } }), 'y');
    assert.equal(describeSelfTestAnswer({ type: 'short', response: { text: '  我写的  ' } }), '我写的');

    const first = noteWrongAnswer({}, { text: 'x'.repeat(500), source: 'quest', at: 5 });
    assert.equal(first.count, 1);
    assert.ok(first.text.length <= 300);
    const second = noteWrongAnswer({ lastWrongAnswer: first }, { text: 'y', source: 'selftest', at: 9, tag: '误区' });
    assert.deepEqual(second, { text: 'y', source: 'selftest', at: 9, count: 2, tag: '误区' });
});

test('the printable page escapes text and runs no scripts', async () => {
    const { buildMistakeBook, buildMistakeBookHtml, mistakeBookFileName } = await load('src/modules/main/dsh/mistakeBook.mjs');
    const evil = [{ id: 'x', subject: '数学', conceptLabel: '点', front: '<script>alert(1)</script>', back: 'ok' }];
    const book = buildMistakeBook({ reviewLog: [entry('x', 1, 1)], cards: evil, now: NOW });
    const html = buildMistakeBookHtml(book, { generatedAt: NOW });
    assert.doesNotMatch(html, /<script>/);
    assert.match(html, /&lt;script&gt;/);
    assert.match(html, /default-src 'none'/);
    assert.match(html, /我的答案/);
    assert.match(html, /正确思路/);
    assert.match(mistakeBookFileName(new Date(2026, 10, 29)), /^UniStudy-错题本-20261129\.pdf$/);
});

test('the PDF is printed in a hidden window without scripts, which is closed afterwards', async (t) => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'unistudy-pdf-'));
    t.after(() => fs.remove(dir).catch(() => {}));
    const calls = [];
    let destroyed = false;
    let loaded = '';
    const pdf = await renderHtmlToPdf('<p>hi</p>', {
        tempDir: dir,
        createWindow: (options) => {
            calls.push(options);
            return {
                loadFile: async (file) => { loaded = await fs.readFile(file, 'utf8'); },
                webContents: { printToPDF: async (opts) => Buffer.from(`pdf:${opts.pageSize}`) },
                isDestroyed: () => destroyed,
                destroy: () => { destroyed = true; },
            };
        },
    });
    assert.equal(pdf.toString(), 'pdf:A4');
    assert.equal(loaded, '<p>hi</p>');
    assert.equal(calls[0].show, false);
    assert.equal(calls[0].webPreferences.javascript, false);
    assert.equal(HIDDEN_WINDOW_OPTIONS.webPreferences.nodeIntegration, false);
    assert.equal(destroyed, true);
    assert.deepEqual(await fs.readdir(dir), []);

    destroyed = false;
    await assert.rejects(renderHtmlToPdf('x', {
        tempDir: dir,
        createWindow: () => ({
            loadFile: async () => { throw new Error('load failed'); },
            webContents: {},
            isDestroyed: () => destroyed,
            destroy: () => { destroyed = true; },
        }),
    }), /load failed/);
    assert.equal(destroyed, true);
    assert.deepEqual(await fs.readdir(dir), []);
});
