const test = require('node:test');
const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');

// Names of internal parts, file formats and other products should not show up
// in text a student reads. The credits list (技术参考与致谢) names the projects
// we learned from on purpose and is left out of the check.
const BANNED = /\bDSH\b|JSONL|VCPChat|deepseek|\bClaude\b|\bSource\b|SessionProjection|Subagent/i;

function visibleHtmlText(html) {
    const withoutCredits = html.replace(/<div class="dsh-about-refs">[\s\S]*?<\/div>\s*<\/div>/, '');
    const noComments = withoutCredits.replace(/<!--[\s\S]*?-->/g, '').replace(/<script[\s\S]*?<\/script>/gi, '').replace(/<style[\s\S]*?<\/style>/gi, '');
    const shown = [];
    for (const m of noComments.matchAll(/\b(?:title|aria-label|placeholder|alt|data-tooltip)="([^"]*)"/g)) shown.push(m[1]);
    for (const m of noComments.replace(/<[^>]+>/g, '\n').split('\n')) {
        const line = m.trim();
        if (line) shown.push(line);
    }
    return shown;
}

test('the main page shows no internal or product names to students', () => {
    const html = fs.readFileSync(path.join(__dirname, '../src/renderer/index.html'), 'utf8');
    const hits = visibleHtmlText(html).filter((line) => BANNED.test(line));
    assert.deepEqual(hits, []);
});

test('the command palette help shows no internal or product names', () => {
    const source = fs.readFileSync(path.join(__dirname, '../src/modules/renderer/app/dshLearning/commandPaletteController.js'), 'utf8');
    const strings = [...source.matchAll(/(?:desc|subtitle|title|label):\s*'([^']*)'/g)].map((m) => m[1]);
    assert.ok(strings.length > 5);
    assert.deepEqual(strings.filter((s) => BANNED.test(s)), []);
});

test('the settings page titles and subtitles show no internal or product names', () => {
    const source = fs.readFileSync(path.join(__dirname, '../src/modules/renderer/app/settings/settingsController.js'), 'utf8');
    const strings = [...source.matchAll(/(?:subtitle|title):\s*'([^']*)'/g)].map((m) => m[1]);
    assert.ok(strings.length > 5);
    assert.deepEqual(strings.filter((s) => BANNED.test(s) || /System Prompt/i.test(s)), []);
});

// The shared word list in uiCopy.zh.js is stricter: it also bans technology
// names (FSRS, KaTeX, SVG, BM25 ...) that say how something works instead of
// what it does for the student.
async function loadUiCopy() {
    const { pathToFileURL } = require('url');
    return import(pathToFileURL(path.join(__dirname, '../src/modules/renderer/app/dshLearning/uiCopy.zh.js')).href);
}

function bannedIn(strings, terms) {
    return strings.filter((s) => terms.some((t) => s.toLowerCase().includes(t.toLowerCase())));
}

test('every learning command has a short plain name and a hint without banned words', async () => {
    const { UI_COMMANDS, UI_GROUPS, BANNED_UI_TERMS } = await loadUiCopy();
    const entries = Object.entries(UI_COMMANDS);
    assert.ok(entries.length >= 14);
    for (const [name, copy] of entries) {
        assert.ok(UI_GROUPS[copy.group], `${name} has an unknown group`);
        assert.ok(copy.title.length <= 8, `${name} title too long: ${copy.title}`);
    }
    const shown = entries.flatMap(([, c]) => [c.title, c.hint]).concat(Object.values(UI_GROUPS));
    assert.deepEqual(bannedIn(shown, BANNED_UI_TERMS), []);
});

test('the main page and palette avoid technology names too', async () => {
    const { BANNED_UI_TERMS } = await loadUiCopy();
    const html = fs.readFileSync(path.join(__dirname, '../src/renderer/index.html'), 'utf8');
    const strict = ['FSRS', 'KaTeX', 'BM25', '苏格拉底'];
    assert.ok(strict.every((t) => BANNED_UI_TERMS.includes(t)));
    assert.deepEqual(bannedIn(visibleHtmlText(html), strict), []);
    const source = fs.readFileSync(path.join(__dirname, '../src/modules/renderer/app/dshLearning/commandPaletteController.js'), 'utf8');
    const strings = [...source.matchAll(/(?:desc|subtitle|title|label|group):\s*'([^']*)'/g)].map((m) => m[1]);
    assert.deepEqual(bannedIn(strings, BANNED_UI_TERMS), []);
});

test('Chinese text shown in the learning views never says FSRS', () => {
    const root = path.join(__dirname, '../src/modules/renderer');
    const files = [];
    const walk = (dir) => {
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
            const full = path.join(dir, entry.name);
            if (entry.isDirectory()) walk(full);
            else if (entry.name.endsWith('.js') && entry.name !== 'uiCopy.zh.js') files.push(full);
        }
    };
    walk(root);
    const hits = [];
    for (const file of files) {
        fs.readFileSync(file, 'utf8').split('\n').forEach((line, i) => {
            const trimmed = line.trim();
            if (/^(\/\/|\*|\/\*)/.test(trimmed) || /console\./.test(line)) return;
            if (/FSRS/.test(line) && /[一-鿿]/.test(line)) hits.push(`${path.relative(root, file)}:${i + 1}`);
        });
    }
    assert.deepEqual(hits, []);
});

test('the diary wall never shows the internal diary tool name', () => {
    const source = fs.readFileSync(path.join(__dirname, '../src/modules/renderer/app/diaryWall/diaryWallController.js'), 'utf8');
    const shown = source.split('\n').filter((line) => /DailyNote/.test(line) && !/<<<DailyNote|replace\(|^\s*\/\//.test(line));
    assert.deepEqual(shown, []);
});
