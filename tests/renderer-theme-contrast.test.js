const test = require('node:test');
const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');

// Text, links and status colors must stay readable (WCAG AA, 4.5:1) on every
// background and layer in both themes, the sidebar and its active item included.
const css = fs.readFileSync(path.join(__dirname, '../src/renderer/styles/tokens.css'), 'utf8');

function block(selector) {
    const start = css.indexOf(`${selector} {`);
    assert.ok(start >= 0, selector);
    return css.slice(start, css.indexOf('\n}', start));
}

function readVars(text) {
    const out = {};
    for (const m of text.matchAll(/(--[\w-]+):\s*([^;]+);/g)) out[m[1]] = m[2].trim();
    return out;
}

const light = readVars(block(':root'));
const dark = { ...light, ...readVars(block('body.dark-theme')) };

function resolve(vars, name, depth = 0) {
    const value = vars[name];
    assert.ok(value, `${name} is not defined`);
    const ref = value.match(/^var\((--[\w-]+)\)$/);
    return ref && depth < 10 ? resolve(vars, ref[1], depth + 1) : value;
}

function toRgb(value) {
    let m = value.match(/^#([0-9a-f]{6})$/i);
    if (m) return [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16));
    m = value.match(/^rgb\((\d+),\s*(\d+),\s*(\d+)\)$/);
    assert.ok(m, `not a solid color: ${value}`);
    return m.slice(1, 4).map(Number);
}

function luminance(rgb) {
    const [r, g, b] = rgb.map((v) => {
        const c = v / 255;
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a, b) {
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
}

const FOREGROUNDS = [
    'label-primary', 'label-secondary', 'label-tertiary', 'label-caption', 'label-dimmed',
    'link', 'state-business-primary', 'state-success-primary', 'state-warn-label', 'state-error-primary',
].map((n) => `--dsw-alias-${n}`);

const BACKGROUNDS = [
    '--dsw-alias-bg-base', '--dsw-alias-bg-layer-1', '--dsw-alias-bg-layer-2', '--dsw-alias-bg-layer-3',
    '--dsw-specific-sidebar-fill', '--dsw-specific-sidebar-nav-item-active',
];

for (const [theme, vars] of [['light', light], ['dark', dark]]) {
    test(`${theme} theme: text, link and status colors reach 4.5:1 on every background`, () => {
        const low = [];
        for (const fg of FOREGROUNDS) {
            for (const bg of BACKGROUNDS) {
                const ratio = contrast(toRgb(resolve(vars, fg)), toRgb(resolve(vars, bg)));
                if (ratio < 4.5) low.push(`${fg} on ${bg}: ${ratio.toFixed(2)}`);
            }
        }
        assert.deepEqual(low, []);
    });
}

test('older status names in the light theme follow the checked tokens', () => {
    for (const [name, alias] of [
        ['--dsh-success', '--dsw-alias-state-success-primary'],
        ['--dsh-warning', '--dsw-alias-state-warn-label'],
        ['--dsh-danger', '--dsw-alias-state-error-primary'],
        ['--md-sys-color-error', '--dsw-alias-state-error-primary'],
    ]) {
        assert.equal(light[name], `var(${alias})`, name);
    }
});
