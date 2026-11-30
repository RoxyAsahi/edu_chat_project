const test = require('node:test');
const assert = require('assert/strict');
const path = require('path');
const { pathToFileURL } = require('url');

const load = (rel) => import(pathToFileURL(path.join(__dirname, '..', rel)).href);

const book = {
    empty: false,
    total: 3,
    shown: 3,
    fixedCount: 1,
    subjects: [
        { subject: '数学', count: 2, concepts: [
            { label: '导数定义', items: [
                { cardId: 'a', question: '导数的定义式', myAnswer: '复习时没想起来', correct: '极限', tags: [], misses: 2, fixed: false },
                { cardId: 'b', question: 'sin(2x) 的导数', myAnswer: 'cos(2x)', correct: '2cos(2x)', tags: ['漏乘内层导数'], misses: 1, fixed: true },
            ] },
        ] },
        { subject: '语文', count: 1, concepts: [
            { label: '炼字', items: [{ cardId: 'c', question: '<b>落</b>字', myAnswer: 'A', correct: '化虚为实', tags: [], misses: 1, fixed: false }] },
        ] },
    ],
};

test('the review page shows the open mistakes first and hides the section when empty', async () => {
    const { buildMistakeBookMarkup } = await load('src/modules/renderer/app/dshLearning/mistakeBookView.js');
    assert.equal(buildMistakeBookMarkup({}), '');
    assert.equal(buildMistakeBookMarkup({ mistakeBook: { empty: true } }), '');
    const html = buildMistakeBookMarkup({ mistakeBook: book });
    assert.match(html, /错题本/);
    assert.match(html, /还有 2 道题没改过来，1 道后来答对了/);
    assert.match(html, /data-fsrs-mistake-export/);
    assert.match(html, /&lt;b&gt;落/);
    assert.doesNotMatch(html, /<b>落/);
    const text = html.replace(/<[^>]+>/g, ' ');
    assert.doesNotMatch(text, /FSRS|review|lapses|card/i);
});

test('a fully fixed mistake book cheers with Unico', async () => {
    const { buildMistakeBookMarkup } = await load('src/modules/renderer/app/dshLearning/mistakeBookView.js');
    const cleared = {
        shown: 1,
        fixedCount: 1,
        subjects: [{ subject: '数学', count: 1, concepts: [{ label: '圆锥', items: [{ cardId: 'x', question: 'q', myAnswer: 'a', correct: 'b', tags: [], misses: 1, fixed: true }] }] }],
    };
    const html = buildMistakeBookMarkup({ mistakeBook: cleared });
    assert.match(html, /后来都答对了/);
    assert.match(html, /unico\/fixed\.webp/);
    assert.doesNotMatch(buildMistakeBookMarkup({ mistakeBook: book }), /unico\/fixed/);
});

test('each "问老师" button points at its item, and the draft asks for guidance, not the answer', async () => {
    const { buildMistakeBookMarkup, flattenMistakeBook, mistakeAskPrompt } = await load('src/modules/renderer/app/dshLearning/mistakeBookView.js');
    const flat = flattenMistakeBook(book);
    assert.deepEqual(flat.map((i) => i.cardId), ['a', 'b', 'c']);
    const html = buildMistakeBookMarkup({ mistakeBook: book });
    const indexes = [...html.matchAll(/data-fsrs-mistake-ask="(\d+)"/g)].map((m) => Number(m[1]));
    // Preview (a, c) plus the full list (a, b, c).
    assert.deepEqual(indexes, [0, 2, 0, 1, 2]);
    const prompt = mistakeAskPrompt(flat[1]);
    assert.match(prompt, /sin\(2x\) 的导数/);
    assert.match(prompt, /我当时的答案：cos\(2x\)/);
    assert.match(prompt, /先别直接讲答案/);
    assert.equal(mistakeAskPrompt({}), '');
});
