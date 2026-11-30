const test = require('node:test');
const assert = require('assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { pathToFileURL } = require('node:url');
const { JSDOM } = require('jsdom');

test('ui-helpers sanitizeToastMessage strips Cloudflare 530 HTML dumps and caps overly long errors', () => {
    const dom = new JSDOM('<!DOCTYPE html><body><div id="floating-toast-notifications-container"></div></body>');
    const source = fs.readFileSync(path.resolve(__dirname, '../src/modules/renderer/ui-helpers.js'), 'utf8');
    const context = vm.createContext({
        window: dom.window,
        document: dom.window.document,
        console: { log() {}, warn() {}, error() {}, info() {} },
        requestAnimationFrame: (fn) => fn(),
        setTimeout,
        clearTimeout,
        CustomEvent: dom.window.CustomEvent,
    });
    vm.runInContext(source, context);
    const ui = dom.window.uiHelperFunctions;
    assert.ok(typeof ui.sanitizeToastMessage === 'function');

    const cfHtml = '生成失败：HTTP 530 : <!DOCTYPE html><html lang="en-US"><head><title>Argo Tunnel error | api.uniquest.top | Cloudflare</title></head><body><h1>Error 1033</h1><p>Argo Tunnel error</p></body></html>';
    const cleanedCf = ui.sanitizeToastMessage(cfHtml);
    assert.doesNotMatch(cleanedCf, /<!DOCTYPE|<html|<body/i, 'Must never leak raw HTML into toast');
    assert.match(cleanedCf, /HTTP 530/);
    assert.match(cleanedCf, /1033/);
    assert.ok(cleanedCf.length <= 120);

    const longText = 'A'.repeat(320);
    const cleanedLong = ui.sanitizeToastMessage(longText);
    assert.ok(cleanedLong.length <= 180);
    assert.ok(cleanedLong.endsWith('…'));
});

test('commandPaletteController supports Ctrl+K open, fuzzy filtering, keyboard execute, and Ctrl+/ shortcuts', async () => {
    const modPath = path.resolve(__dirname, '../src/modules/renderer/app/dshLearning/commandPaletteController.js');
    const { createCommandPaletteController } = await import(`${pathToFileURL(modPath).href}?t=${Date.now()}`);
    const dom = new JSDOM('<!DOCTYPE html><body class="light-theme"><button id="globalCommandPaletteBtn"></button></body>');
    const { document } = dom.window;

    let executedSlash = '';
    let selectedTopic = '';
    let toggledTheme = false;

    const palette = createCommandPaletteController({
        documentObj: document,
        windowObj: dom.window,
        getAgents: () => [{ id: 'math', name: '数学' }],
        getTopics: () => [{ id: 't_cone', name: '圆锥体积探究', isBranch: true }],
        getCurrentAgentId: () => 'math',
        getCurrentTopicId: () => 't_cone',
        onSelectTopic: (id) => { selectedTopic = id; },
        onToggleTheme: () => { toggledTheme = true; },
        onExecuteSlashCommand: (name) => { executedSlash = name; },
    });
    palette.bindEvents();

    // Open via Ctrl+K
    document.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true }));
    assert.equal(palette.isOpen(), true);
    const input = document.getElementById('dshCmdkInput');
    assert.ok(input);

    // Filter for /compact and press Enter
    input.value = 'compact';
    input.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    input.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(executedSlash, 'compact');
    assert.equal(palette.isOpen(), false);

    // Open via Ctrl+/ shortcuts sheet
    document.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: '/', ctrlKey: true, bubbles: true }));
    assert.equal(palette.isOpen(), true);
    assert.match(document.getElementById('globalCommandPaletteOverlay').textContent, /键盘快捷键一览/);

    // Close via Escape
    document.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    assert.equal(palette.isOpen(), false);

    // Open via titlebar button and pick topic
    document.getElementById('globalCommandPaletteBtn').click();
    assert.equal(palette.isOpen(), true);
    const input2 = document.getElementById('dshCmdkInput');
    input2.value = '圆锥体积';
    input2.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    input2.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(selectedTopic, 't_cone');

    // Theme command
    palette.openPalette();
    const input3 = document.getElementById('dshCmdkInput');
    input3.value = '深色主题';
    input3.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    input3.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(toggledTheme, true);

    // No-match state shows the searching mascot
    palette.openPalette();
    const input4 = document.getElementById('dshCmdkInput');
    input4.value = 'zzzz完全不存在的指令qqqq';
    input4.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    const empty = document.querySelector('.dsh-cmdk-empty');
    assert.ok(empty, 'empty state rendered');
    assert.match(empty.querySelector('.unico-art')?.getAttribute('src') || '', /search\.webp$/);
});

test('empty states in logs, diary wall, note analysis and recall panel use plain copy with Unico art', () => {
    const read = (p) => fs.readFileSync(path.resolve(__dirname, '../src/modules/renderer/app', p), 'utf8');
    const logs = read('logs/logsController.js');
    assert.match(logs, /logsArtHtml\('point'\)[\s\S]{0,80}还没有选中日记/);
    assert.doesNotMatch(logs, /DailyNote 正文/);
    const wall = read('diaryWall/diaryWallController.js');
    assert.match(wall, /diaryArtHtml\('diary'\)}<strong>这张日记卡里还没有内容/);
    const notes = read('notes/notesController.js');
    assert.match(notes, /unicoArtHtml\('collect', 'sm'\)[\s\S]{0,80}还没有可分析的笔记/);
    const inspector = read('dshLearning/inspectorModalView.js');
    assert.doesNotMatch(inspector, /IDF 闸门|语料库暂无/);
    assert.ok(fs.existsSync(path.resolve(__dirname, '../src/assets/illustrations/unico/collect.webp')), 'collect art shipped');
});
