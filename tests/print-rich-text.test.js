const test = require('node:test');
const assert = require('assert/strict');
const path = require('path');
const { pathToFileURL } = require('url');

const { renderRichText, createPrintRichText, loadKatexCss } = require('../src/modules/main/utils/printRichText');

const load = (rel) => import(pathToFileURL(path.join(__dirname, '..', rel)).href);

test('print rich text: formulas become KaTeX markup, Markdown becomes tags', () => {
    const html = renderRichText('求 $\\frac{a}{b}$ 的值，**注意**符号\n- 第一步 `x=1`');
    assert.match(html, /class="katex"/);
    assert.doesNotMatch(html, /\\frac/);
    assert.match(html, /<strong>注意<\/strong>/);
    assert.match(html, /<br>• 第一步 <code>x=1<\/code>/);
    assert.match(renderRichText('$$x^2$$'), /katex-display/);
    assert.match(renderRichText('\\(y\\)'), /class="katex"/);
});

test('print rich text: raw HTML is escaped and lone dollar signs are left alone', () => {
    const html = renderRichText('<img src=x onerror=alert(1)> 5 元和 $ 符号');
    assert.doesNotMatch(html, /<img/);
    assert.match(html, /&lt;img/);
    assert.match(html, /5 元和 \$ 符号/);
    assert.equal(renderRichText(''), '');
    // Without KaTeX the formula stays readable as code.
    assert.equal(renderRichText('$x$', { katex: null }), '<code>x</code>');
});

test('print rich text: KaTeX stylesheet fonts point at bundled files', () => {
    const css = loadKatexCss();
    assert.match(css, /url\("file:\/\/[^"]+fonts\/KaTeX_Main-Regular\.woff2"\)/);
    assert.doesNotMatch(css, /url\(fonts\//);
});

test('mistake book PDF page renders Markdown and LaTeX when given richText', async () => {
    const { buildMistakeBookHtml } = await load('src/modules/main/dsh/mistakeBook.mjs');
    const book = { shown: 1, total: 1, subjects: [{ subject: '数学', count: 1, concepts: [{ label: '分式', items: [{ question: '化简 $\\frac{2}{4}$', myAnswer: '**2**', correct: '', misses: 1 }] }] }] };
    const plain = buildMistakeBookHtml(book);
    assert.match(plain, /\$\\frac\{2\}\{4\}\$/);
    assert.doesNotMatch(plain, /font-src/);
    const rich = buildMistakeBookHtml(book, { richText: createPrintRichText() });
    assert.match(rich, /class="katex"/);
    assert.match(rich, /<strong>2<\/strong>/);
    assert.match(rich, /font-src file:/);
    assert.match(rich, /还没有记下/);
});
