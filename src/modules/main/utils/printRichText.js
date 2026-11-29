const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

/**
 * Turns short Markdown + LaTeX snippets (a question, an answer, a hint) into
 * static HTML for printing. The print window runs no scripts, so formulas are
 * rendered here with the bundled KaTeX and the KaTeX stylesheet is inlined
 * with its fonts pointing at the bundled files.
 *
 * Only a small, safe subset of Markdown is handled: `code`, **bold**, *italic*,
 * headings and list markers at line start, and line breaks. Everything else is
 * escaped, so raw HTML in the text never reaches the page.
 */

const VENDOR_DIR = path.join(__dirname, '..', '..', '..', '..', 'vendor');

let katexCache;
let cssCache;

function escapeHtml(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function loadKatex(vendorDir = VENDOR_DIR) {
    if (katexCache !== undefined && vendorDir === VENDOR_DIR) return katexCache;
    let katex = null;
    try {
        // eslint-disable-next-line global-require, import/no-dynamic-require
        katex = require(path.join(vendorDir, 'katex.min.js'));
        if (typeof katex?.renderToString !== 'function') katex = null;
    } catch (_error) {
        katex = null;
    }
    if (vendorDir === VENDOR_DIR) katexCache = katex;
    return katex;
}

/** KaTeX stylesheet with font urls made absolute; '' when it is missing. */
function loadKatexCss(vendorDir = VENDOR_DIR) {
    if (cssCache !== undefined && vendorDir === VENDOR_DIR) return cssCache;
    let css = '';
    try {
        css = fs.readFileSync(path.join(vendorDir, 'katex.min.css'), 'utf8')
            .replace(/url\((['"]?)fonts\/([^)'"]+)\1\)/g, (_m, _q, file) => `url("${pathToFileURL(path.join(vendorDir, 'fonts', file)).href}")`);
    } catch (_error) {
        css = '';
    }
    if (vendorDir === VENDOR_DIR) cssCache = css;
    return css;
}

// $$..$$, \[..\], \(..\), and $..$ whose content does not start or end with a space
// (so "5 元和 $ 符号" is left alone).
const MATH_RE = /\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]|\\\(([\s\S]+?)\\\)|\$([^\s$](?:[^$\n]*?[^\s$])?)\$/g;

function renderMath(tex, displayMode, katex) {
    if (!katex) return `<code>${escapeHtml(tex)}</code>`;
    try {
        return katex.renderToString(tex, { displayMode, throwOnError: false, output: 'html', strict: 'ignore' });
    } catch (_error) {
        return `<code>${escapeHtml(tex)}</code>`;
    }
}

function renderInline(text) {
    // Code spans first, so their contents are not touched by the other rules.
    return String(text).split(/(`[^`\n]+`)/g).map((part) => {
        if (/^`[^`\n]+`$/.test(part)) return `<code>${escapeHtml(part.slice(1, -1))}</code>`;
        let html = escapeHtml(part)
            .replace(/^[ \t]*#{1,6}[ \t]+(.+)$/gm, '<strong>$1</strong>')
            .replace(/^[ \t]*[-*+][ \t]+/gm, '• ')
            .replace(/\*\*([^*\n]+?)\*\*/g, '<strong>$1</strong>')
            .replace(/__([^_\n]+?)__/g, '<strong>$1</strong>')
            .replace(/(^|[^*\w])\*([^\s*](?:[^*\n]*?[^\s*])?)\*(?!\*)/g, '$1<em>$2</em>');
        html = html.replace(/\n/g, '<br>');
        return html;
    }).join('');
}

/** Markdown + LaTeX snippet -> safe static HTML. */
function renderRichText(value, { katex = loadKatex() } = {}) {
    const text = String(value ?? '').replace(/\r\n?/g, '\n').trim();
    if (!text) return '';
    let out = '';
    let last = 0;
    MATH_RE.lastIndex = 0;
    let match;
    while ((match = MATH_RE.exec(text)) !== null) {
        out += renderInline(text.slice(last, match.index));
        const display = match[1] !== undefined || match[2] !== undefined;
        const tex = match[1] ?? match[2] ?? match[3] ?? match[4];
        out += renderMath(tex.trim(), display, katex);
        last = match.index + match[0].length;
    }
    out += renderInline(text.slice(last));
    return out;
}

/** What buildMistakeBookHtml needs to print formulas: a renderer and the stylesheet. */
function createPrintRichText({ vendorDir = VENDOR_DIR } = {}) {
    const katex = loadKatex(vendorDir);
    return {
        render: (value) => renderRichText(value, { katex }),
        css: katex ? loadKatexCss(vendorDir) : '',
    };
}

module.exports = {
    VENDOR_DIR,
    renderRichText,
    createPrintRichText,
    loadKatexCss,
};
