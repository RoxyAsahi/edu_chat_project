const test = require('node:test');
const assert = require('assert/strict');
const { JSDOM } = require('jsdom');
const path = require('path');
const { pathToFileURL } = require('url');

async function loadInputEnhancer() {
    const url = pathToFileURL(path.resolve(__dirname, '../src/modules/renderer/inputEnhancerLite.js')).href;
    return import(url);
}

async function loadChatSearchUtils() {
    const url = pathToFileURL(path.resolve(__dirname, '../src/modules/renderer/app/chat/chatSearchUtils.js')).href;
    return import(url);
}

test('classifyPasteClipboard prioritizes files, then synchronous long-text threshold, then short text, then image fallback', async () => {
    const { classifyPasteClipboard, LONG_TEXT_THRESHOLD } = await loadInputEnhancer();

    assert.equal(classifyPasteClipboard({ fileCount: 1, pastedText: 'hello' }).kind, 'files');
    assert.equal(classifyPasteClipboard({ fileCount: 0, pastedText: 'a'.repeat(LONG_TEXT_THRESHOLD + 1) }).kind, 'long-text');
    assert.equal(classifyPasteClipboard({ fileCount: 0, pastedText: 'short note' }).kind, 'short-text');
    assert.equal(classifyPasteClipboard({ fileCount: 0, pastedText: '' }).kind, 'clipboard-image-fallback');
});

test('chatSearchUtils strips tool/thought/diary noise and builds centered snippets across topic messages', async () => {
    const {
        extractSearchableMessageText,
        buildMatchSnippet,
        searchMessagesList,
    } = await loadChatSearchUtils();

    const noisyMessage = {
        id: 'm-1',
        role: 'assistant',
        timestamp: 2000,
        content: '<think>隐藏推理</think><<<[TOOL_REQUEST]>>>foo<<<[END_TOOL_REQUEST]>>>核心结论：泊松分布用于刻画稀有事件到达次数。<<<DailyNoteStart>>>secret<<<DailyNoteEnd>>>',
    };
    const plain = extractSearchableMessageText(noisyMessage);
    assert.match(plain, /泊松分布/);
    assert.doesNotMatch(plain, /隐藏推理|TOOL_REQUEST|secret/);

    const snippet = buildMatchSnippet('这是一段很长的前置背景说明文字用于测试居中裁剪效果，核心定理是泊松分布极限近似二项分布，后面还有很多补充说明文字。', '泊松分布', 32);
    assert.match(snippet, /泊松分布/);
    assert.ok(snippet.length <= 36);

    const hits = searchMessagesList(
        [
            { id: 'm-think', role: 'assistant', isThinking: true, content: '泊松分布' },
            noisyMessage,
            { id: 'm-2', role: 'user', timestamp: 1000, content: '请问泊松分布和二项分布的关系？' },
        ],
        '泊松分布',
        { topicId: 'topic-1', topicName: '概率统计' },
    );
    assert.equal(hits.length, 2);
    assert.equal(hits[0].topicName, '概率统计');
    assert.equal(hits[0].matchCount, 1);
});

test('highlightTextNodesInContainer highlights matches while skipping KaTeX/code banners and cleanly unwraps', async () => {
    const {
        highlightTextNodesInContainer,
        clearHighlightsInContainer,
    } = await loadChatSearchUtils();

    const dom = new JSDOM(`
        <div id="chatMessages">
            <div class="message-item assistant">
                <div class="md-content">
                    <p>一般过去时常配合 yesterday 使用，记得 did 后接动词原形。</p>
                    <span class="katex">did + V</span>
                    <div class="dsh-code-block__banner"><span>did banner</span></div>
                    <div class="dsh-chat-artifact-card"><span>did card</span></div>
                </div>
            </div>
        </div>
    `);
    const root = dom.window.document.getElementById('chatMessages');
    const marks = highlightTextNodesInContainer(root, 'did', { documentObj: dom.window.document });

    // Only the body paragraph match should be highlighted (KaTeX, banner, and artifact card are skipped).
    assert.equal(marks.length, 1);
    assert.equal(marks[0].textContent, 'did');
    assert.equal(root.querySelectorAll('mark.dsh-search-mark').length, 1);

    const removed = clearHighlightsInContainer(root);
    assert.equal(removed, 1);
    assert.equal(root.querySelectorAll('mark.dsh-search-mark').length, 0);
    assert.match(root.querySelector('p').textContent, /记得 did 后接动词原形/);
});
