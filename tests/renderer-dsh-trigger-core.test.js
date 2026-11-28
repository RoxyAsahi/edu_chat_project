const test = require('node:test');
const assert = require('assert/strict');
const fs = require('fs/promises');
const path = require('path');

async function loadDshTriggerCore() {
    const modulePath = path.resolve(__dirname, '../src/modules/renderer/app/composer/dshTriggerCore.js');
    const source = await fs.readFile(modulePath, 'utf8');
    return import(`data:text/javascript;charset=utf-8,${encodeURIComponent(source)}`);
}

test('dshTriggerCore detectTrigger mirrors DeepSeek Harness boundary and URL carve-out rules', async () => {
    const { detectTrigger, activeAtToken, formatMentionToken } = await loadDshTriggerCore();

    // Leading slash command
    const slashLeading = detectTrigger('/go', 3);
    assert.deepEqual(slashLeading, {
        trigger: '/',
        query: 'go',
        quoted: false,
        position: 'leading',
        span: { start: 0, end: 3 },
    });

    // URL scheme carve-outs must NEVER trigger `/`
    assert.equal(detectTrigger('https://example.com/path', 8), null);
    assert.equal(detectTrigger('https:/foo', 10), null);
    assert.equal(detectTrigger('foo/bar', 7), null);

    // `@` plain and quoted mention grammar
    assert.deepEqual(activeAtToken('参考 @圆锥', 6), {
        prefix: '@圆锥',
        query: '圆锥',
        quoted: false,
    });
    assert.deepEqual(activeAtToken('看看 @"八年级 物理', 11), {
        prefix: '@"八年级 物理',
        query: '八年级 物理',
        quoted: true,
    });
    // Email address must NOT trigger `@`
    assert.equal(activeAtToken('test@example.com', 10), undefined);
    assert.equal(formatMentionToken('教材笔记.pdf'), '@教材笔记.pdf');
    assert.equal(formatMentionToken('八年级 光学笔记.pdf'), '@"八年级 光学笔记.pdf"');
});

test('dshTriggerCore menuReduce handles generation gating, keyboard cycling, hover, and auto-close', async () => {
    const { MENU_CLOSED, seedGroups, menuReduce } = await loadDshTriggerCore();

    let state = seedGroups(MENU_CLOSED, [
        { name: 'learning', title: '学习工作流' },
        { name: 'dsh', title: 'DSH 会话' },
    ]);
    state = menuReduce(state, {
        type: 'hit',
        hit: { trigger: '/', query: '', span: { start: 0, end: 1 } },
    });
    assert.equal(state.open, true);
    assert.equal(state.generation, 1);

    // Stale generation settlement is ignored
    const stale = menuReduce(state, {
        type: 'source-settled',
        generation: 99,
        source: 'learning',
        items: [{ name: 'goal' }],
    });
    assert.equal(stale, state);

    state = menuReduce(state, {
        type: 'source-settled',
        generation: 1,
        source: 'learning',
        items: [{ name: 'goal' }, { name: 'quest' }],
    });
    state = menuReduce(state, {
        type: 'source-settled',
        generation: 1,
        source: 'dsh',
        items: [{ name: 'fork' }],
    });
    assert.deepEqual(state.highlight, { source: 'learning', index: 0 });

    state = menuReduce(state, { type: 'move', dir: 1 });
    assert.deepEqual(state.highlight, { source: 'learning', index: 1 });
    state = menuReduce(state, { type: 'move', dir: 1 });
    assert.deepEqual(state.highlight, { source: 'dsh', index: 0 });
    state = menuReduce(state, { type: 'move', dir: 1 });
    assert.deepEqual(state.highlight, { source: 'learning', index: 0 });

    state = menuReduce(state, { type: 'hover', source: 'dsh', index: 0 });
    assert.deepEqual(state.highlight, { source: 'dsh', index: 0 });

    // Empty ready groups auto-close
    let empty = seedGroups(MENU_CLOSED, [{ name: 'only', title: 'Only' }]);
    empty = menuReduce(empty, { type: 'hit', hit: { trigger: '/', query: 'zzz', span: { start: 0, end: 4 } } });
    empty = menuReduce(empty, { type: 'source-settled', generation: empty.generation, source: 'only', items: [] });
    assert.equal(empty.open, false);
});

test('dshTriggerCore splits recommended option suffixes and formats compact tokens', async () => {
    const { parseRecommendedLabel, formatCompactTokens } = await loadDshTriggerCore();

    assert.deepEqual(parseRecommendedLabel('直观类比 (推荐)'), { label: '直观类比', recommended: true });
    assert.deepEqual(parseRecommendedLabel('Use DSH (Recommended)'), { label: 'Use DSH', recommended: true });
    assert.deepEqual(parseRecommendedLabel('直接推导'), { label: '直接推导', recommended: false });

    assert.equal(formatCompactTokens(420), '420');
    assert.equal(formatCompactTokens(15420), '15.4K');
    assert.equal(formatCompactTokens(128000), '128K');
    assert.equal(formatCompactTokens(1_250_000), '1.3M');
});
