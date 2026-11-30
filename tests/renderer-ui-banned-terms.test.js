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

test('diary log views use plain words for recall counts and source links', () => {
    for (const rel of ['logs/logsController.js', 'diaryWall/diaryWallController.js']) {
        const source = fs.readFileSync(path.join(__dirname, '../src/modules/renderer/app', rel), 'utf8');
        const shown = source.split('\n').filter((line) => /召回|来源消息 ID|跳到(消息)? \$\{escapeHtml\(messageId\)\}/.test(line) && !/^\s*(\/\/|\*)/.test(line));
        assert.deepEqual(shown, [], rel);
    }
});

test('the listening overview shows headphone Unico and plain mode labels', () => {
    const source = fs.readFileSync(path.join(__dirname, '../src/modules/renderer/app/artifacts/audioOverviewView.js'), 'utf8');
    assert.match(source, /unicoArtHtml\('listen', 'xs'\)/);
    assert.doesNotMatch(source, /同步字幕领读模式|锚定 \$\{/);
    assert.ok(fs.existsSync(path.join(__dirname, '../src/assets/illustrations/unico/listen.webp')), 'listen art shipped');
});

test('composer labels and toasts avoid method names and token counts', () => {
    const source = fs.readFileSync(path.join(__dirname, '../src/modules/renderer/app/composer/dshComposerController.js'), 'utf8');
    const shown = source.split('\n').filter((line) => /苏格拉底|IDF|语义波|\} tokens|上下文压缩完成|字的空间/.test(line) && !/^\s*(\/\/|\*)/.test(line));
    assert.deepEqual(shown, []);
    const feynman = fs.readFileSync(path.join(__dirname, '../src/modules/renderer/app/artifacts/feynmanCoachModel.js'), 'utf8');
    assert.doesNotMatch(feynman, /summary = '[^']*苏格拉底/);
});

test('emoticon panel empty state shows the sticker Unico and points at the import card', () => {
    const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'modules', 'renderer', 'emoticonManager.js'), 'utf8');
    assert.match(src, /illustrations\/unico\/sticker\.webp/);
    assert.match(src, /还没有表情，点上面的“\+”导入图片。/);
    assert.ok(fs.existsSync(path.join(__dirname, '..', 'src', 'assets', 'illustrations', 'unico', 'sticker.webp')));
});

test('notes library empty states use Unico art that matches each case', () => {
    const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'modules', 'renderer', 'app', 'notes', 'notesDom.js'), 'utf8');
    assert.doesNotMatch(src, /写作业\.webp/);
    assert.match(src, /manual-notes-library-empty__image--unico" src="\$\{unicoArtSrc\(scene\)\}"/);
    assert.match(src, /手写笔记总览。', 'subject'\)/);
    assert.match(src, /学科筛选。',\s*'search'\s*\)/);
    assert.match(src, /生成报告。',\s*'report'\s*\)/);
    assert.ok(fs.existsSync(path.join(__dirname, '..', 'src', 'assets', 'illustrations', 'unico', 'report.webp')));
});

test('home subjects intro uses the Unico study-spaces art instead of the old line drawing', () => {
    const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'modules', 'renderer', 'app', 'workspace', 'workspaceOverview.js'), 'utf8');
    assert.doesNotMatch(src, /写作业\.svg/);
    assert.match(src, /home-subjects__intro-visual[^]*?unicoArtSrc\('spaces'\)/);
    const css = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'styles', 'workspace.css'), 'utf8');
    assert.match(css, /body\.dark-theme \.home-subjects__intro-visual img\.home-subjects__intro-unico \{\s*filter: none;/);
    assert.ok(fs.existsSync(path.join(__dirname, '..', 'src', 'assets', 'illustrations', 'unico', 'spaces.webp')));
});

// 演示路径上会被看到的标签：工具时间线、伴读卡片角标、闪卡小播放器、图表出错提示。
test('demo-path labels in chat, cards and flashcards are plain Chinese', () => {
    const read = (p) => fs.readFileSync(path.join(__dirname, '../src', p), 'utf8');
    for (const file of ['modules/renderer/dshMessageBlocks.js', 'modules/renderer/streamManager.js']) {
        assert.doesNotMatch(read(file), /dsh-tool-io-label">(IN|OUT)</, file);
    }
    assert.doesNotMatch(read('modules/renderer/dshMessageBlocks.js'), /头部注入|按需后置插入|关键词相关度/);
    assert.doesNotMatch(read('modules/renderer/app/artifacts/artifactCanvasModel.js'), /badge: 'Artifact'/);
    assert.doesNotMatch(read('modules/renderer/app/dshLearning/dshLearningController.js'), /<span>Studio<\/span>/);
    assert.doesNotMatch(read('modules/renderer/messageRenderer.js'), />Tool Result<|Mermaid renderer unavailable/);
});

test('shared dialogs and legacy tool bubbles default to Chinese labels', () => {
    const read = (p) => fs.readFileSync(path.join(__dirname, '../src', p), 'utf8');
    const helpers = read('modules/renderer/ui-helpers.js');
    assert.doesNotMatch(helpers, /title = 'Input'|confirmText = 'Confirm'|cancelText = 'Cancel'|Please enter a value/);
    const renderer = read('modules/renderer/messageRenderer.js');
    assert.doesNotMatch(renderer, /'Processing\.\.\.'|>Tool Use:</);
    const composer = read('modules/renderer/app/composer/composerController.js');
    assert.doesNotMatch(composer, /'Unknown file'|'Request timed out\.'/);
});
