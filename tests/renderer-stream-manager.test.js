const test = require('node:test');
const assert = require('assert/strict');
const fs = require('fs/promises');
const path = require('path');
const { pathToFileURL } = require('url');
const { JSDOM } = require('jsdom');

async function loadStreamManagerModule() {
    const modulePath = path.resolve(__dirname, '../src/modules/renderer/streamManager.js');
    let source = await fs.readFile(modulePath, 'utf8');
    source = source.replace(
        /^import\s+\{\s*formatMessageTimestamp\s*\}\s+from\s+['"]\.\/domBuilder\.js['"];\s*/m,
        `const formatMessageTimestamp = () => '12:34';\n`
    );
    source = source.replace(
        /^import\s+\{\s*createContentPipeline,\s*PIPELINE_MODES\s*\}\s+from\s+['"]\.\/contentPipeline\.js['"];\s*/m,
        `
        const PIPELINE_MODES = { STREAM_FAST: 'stream-fast' };
        const createContentPipeline = () => ({
            process: (text) => ({ text }),
        });
        `
    );
    const dshBlocksUrl = pathToFileURL(path.resolve(__dirname, '../src/modules/renderer/dshMessageBlocks.js')).href;
    source = source.replace(
        /^\s*import\s+\{([\s\S]*?)\}\s+from\s+['"]\.\/dshMessageBlocks\.js['"];\s*/m,
        `\nimport { $1 } from '${dshBlocksUrl}';\n`
    );
    const codeDomainScannerUrl = pathToFileURL(path.resolve(__dirname, '../src/modules/renderer/markdownCodeDomainScanner.js')).href;
    source = source.replace(
        /^\s*import\s+\{([\s\S]*?)\}\s+from\s+['"]\.\/markdownCodeDomainScanner\.js['"];\s*/m,
        `\nimport { $1 } from '${codeDomainScannerUrl}';\n`
    );
    return import(`data:text/javascript;charset=utf-8,${encodeURIComponent(source)}`);
}

function cloneHistory(history = []) {
    return history.map((message) => ({ ...message }));
}

test('streamManager finalizes current-view messages from in-memory history before disk flush', async (t) => {
    const dom = new JSDOM(`
        <body>
          <div id="chatMessages">
            <article class="message-item thinking" data-message-id="assistant-1">
              <div class="name-time-block"></div>
              <div class="md-content"></div>
            </article>
          </div>
        </body>
    `, { url: 'http://localhost' });
    t.after(() => dom.window.close());

    const originalWindow = global.window;
    const originalDocument = global.document;
    const originalRequestAnimationFrame = global.requestAnimationFrame;
    const originalPerformance = global.performance;
    const originalSetTimeout = global.setTimeout;
    const originalClearTimeout = global.clearTimeout;

    global.window = dom.window;
    global.document = dom.window.document;
    global.requestAnimationFrame = () => 1;
    global.performance = { now: () => Date.now() };
    global.setTimeout = () => 1;
    global.clearTimeout = () => {};

    t.after(() => {
        global.window = originalWindow;
        global.document = originalDocument;
        global.requestAnimationFrame = originalRequestAnimationFrame;
        global.performance = originalPerformance;
        global.setTimeout = originalSetTimeout;
        global.clearTimeout = originalClearTimeout;
    });

    const { initStreamManager, startStreamingMessage, finalizeStreamedMessage } = await loadStreamManagerModule();

    let currentHistory = cloneHistory([
        {
            id: 'user-1',
            role: 'user',
            content: '原始问题',
            timestamp: 1,
        },
    ]);
    const diskHistory = cloneHistory(currentHistory);
    let getHistoryCalls = 0;

    initStreamManager({
        currentSelectedItemRef: {
            get: () => ({ id: 'agent-1' }),
        },
        currentTopicIdRef: {
            get: () => 'topic-1',
        },
        currentChatHistoryRef: {
            get: () => currentHistory,
            set: (value) => {
                currentHistory = cloneHistory(value);
            },
        },
        globalSettingsRef: {
            get: () => ({ enableSmoothStreaming: false }),
        },
        chatMessagesDiv: dom.window.document.getElementById('chatMessages'),
        electronAPI: {
            async getChatHistory(agentId, topicId) {
                getHistoryCalls += 1;
                assert.equal(agentId, 'agent-1');
                assert.equal(topicId, 'topic-1');
                return cloneHistory(diskHistory);
            },
            async saveChatHistory() {
                return { success: true };
            },
        },
        uiHelper: {
            scrollToBottom() {},
        },
        markedInstance: {
            parse: (text) => text,
        },
        preprocessFullContent: (text) => text,
        setContentAndProcessImages(contentDiv, rawHtml) {
            contentDiv.textContent = rawHtml;
        },
        processRenderedContent() {},
        runTextHighlights() {},
        processAnimationsInContent() {},
        prependNativeReasoningBubble: (rawHtml) => rawHtml,
        renderMessage(message) {
            const messageItem = dom.window.document.createElement('article');
            messageItem.className = 'message-item';
            messageItem.dataset.messageId = message.id;

            const nameTimeBlock = dom.window.document.createElement('div');
            nameTimeBlock.className = 'name-time-block';
            messageItem.appendChild(nameTimeBlock);

            const contentDiv = dom.window.document.createElement('div');
            contentDiv.className = 'md-content';
            messageItem.appendChild(contentDiv);

            dom.window.document.getElementById('chatMessages').appendChild(messageItem);
            return messageItem;
        },
    });

    const messageItem = dom.window.document.querySelector('.message-item[data-message-id="assistant-1"]');
    await startStreamingMessage({
        id: 'assistant-1',
        role: 'assistant',
        name: 'Agent One',
        agentId: 'agent-1',
        topicId: 'topic-1',
        content: 'Thinking',
        isThinking: true,
        timestamp: 2,
    }, messageItem);

    assert.equal(currentHistory.some((message) => message.id === 'assistant-1'), true);

    await finalizeStreamedMessage('assistant-1', 'completed', {
        agentId: 'agent-1',
        topicId: 'topic-1',
    }, {
        fullResponse: '最终回答',
    });

    const finalizedMessage = currentHistory.find((message) => message.id === 'assistant-1');
    assert.ok(finalizedMessage);
    assert.equal(finalizedMessage.content, '最终回答');
    assert.equal(finalizedMessage.finishReason, 'completed');
    assert.equal(finalizedMessage.isThinking, false);
    assert.equal(getHistoryCalls, 0);
    assert.equal(
        dom.window.document.querySelector('.message-item[data-message-id="assistant-1"] .md-content')?.textContent,
        '最终回答'
    );
    assert.equal(messageItem.classList.contains('streaming'), false);
    assert.equal(messageItem.classList.contains('thinking'), false);
});

test('streamManager can defer final DOM rendering while still finalizing history', async (t) => {
    const dom = new JSDOM(`
        <body>
          <div id="chatMessages">
            <article class="message-item thinking" data-message-id="assistant-deferred">
              <div class="name-time-block"></div>
              <div class="md-content"><div class="unistudy-stream-tail-root">live DOM</div></div>
            </article>
          </div>
        </body>
    `, { url: 'http://localhost' });
    t.after(() => dom.window.close());

    const originalWindow = global.window;
    const originalDocument = global.document;
    const originalRequestAnimationFrame = global.requestAnimationFrame;
    const originalPerformance = global.performance;
    const originalSetTimeout = global.setTimeout;
    const originalClearTimeout = global.clearTimeout;

    global.window = dom.window;
    global.document = dom.window.document;
    global.requestAnimationFrame = () => 1;
    global.performance = { now: () => Date.now() };
    global.setTimeout = () => 1;
    global.clearTimeout = () => {};

    t.after(() => {
        global.window = originalWindow;
        global.document = originalDocument;
        global.requestAnimationFrame = originalRequestAnimationFrame;
        global.performance = originalPerformance;
        global.setTimeout = originalSetTimeout;
        global.clearTimeout = originalClearTimeout;
    });

    const { initStreamManager, startStreamingMessage, finalizeStreamedMessage } = await loadStreamManagerModule();

    let currentHistory = cloneHistory([{
        id: 'user-deferred',
        role: 'user',
        content: 'question',
        timestamp: 1,
    }]);
    let setContentCalls = 0;

    initStreamManager({
        currentSelectedItemRef: {
            get: () => ({ id: 'agent-1' }),
        },
        currentTopicIdRef: {
            get: () => 'topic-1',
        },
        currentChatHistoryRef: {
            get: () => currentHistory,
            set: (value) => {
                currentHistory = cloneHistory(value);
            },
        },
        globalSettingsRef: {
            get: () => ({ enableSmoothStreaming: false }),
        },
        chatMessagesDiv: dom.window.document.getElementById('chatMessages'),
        electronAPI: {
            async getChatHistory() {
                return cloneHistory(currentHistory);
            },
            async saveChatHistory() {
                return { success: true };
            },
        },
        uiHelper: {
            scrollToBottom() {},
        },
        markedInstance: {
            parse: (text) => text,
        },
        preprocessFullContent: (text) => text,
        setContentAndProcessImages(contentDiv, rawHtml) {
            setContentCalls += 1;
            contentDiv.textContent = rawHtml;
        },
        processRenderedContent() {},
        runTextHighlights() {},
        processAnimationsInContent() {},
        prependNativeReasoningBubble: (rawHtml) => rawHtml,
        renderMessage() {
            throw new Error('existing DOM node should be reused');
        },
    });

    const messageItem = dom.window.document.querySelector('.message-item[data-message-id="assistant-deferred"]');
    await startStreamingMessage({
        id: 'assistant-deferred',
        role: 'assistant',
        name: 'Agent One',
        agentId: 'agent-1',
        topicId: 'topic-1',
        content: 'Thinking',
        isThinking: true,
        timestamp: 2,
    }, messageItem);

    await finalizeStreamedMessage('assistant-deferred', 'completed', {
        agentId: 'agent-1',
        topicId: 'topic-1',
    }, {
        fullResponse: 'final answer',
    }, {
        deferDomRender: true,
    });

    const finalizedMessage = currentHistory.find((message) => message.id === 'assistant-deferred');
    assert.equal(finalizedMessage.content, 'final answer');
    assert.equal(finalizedMessage.isThinking, false);
    assert.equal(setContentCalls, 0);
    assert.equal(
        dom.window.document.querySelector('.message-item[data-message-id="assistant-deferred"] .md-content')?.textContent,
        'live DOM'
    );
    assert.equal(messageItem.classList.contains('streaming'), false);
    assert.equal(messageItem.classList.contains('thinking'), false);
});

test('streamManager recovers the active assistant message after current-view history is reloaded mid-stream', async (t) => {
    const dom = new JSDOM(`
        <body>
          <div id="chatMessages">
            <article class="message-item thinking" data-message-id="assistant-2">
              <div class="name-time-block"></div>
              <div class="md-content"></div>
            </article>
          </div>
        </body>
    `, { url: 'http://localhost' });
    t.after(() => dom.window.close());

    const originalWindow = global.window;
    const originalDocument = global.document;
    const originalRequestAnimationFrame = global.requestAnimationFrame;
    const originalPerformance = global.performance;
    const originalSetTimeout = global.setTimeout;
    const originalClearTimeout = global.clearTimeout;

    global.window = dom.window;
    global.document = dom.window.document;
    global.requestAnimationFrame = () => 1;
    global.performance = { now: () => Date.now() };
    global.setTimeout = () => 1;
    global.clearTimeout = () => {};

    t.after(() => {
        global.window = originalWindow;
        global.document = originalDocument;
        global.requestAnimationFrame = originalRequestAnimationFrame;
        global.performance = originalPerformance;
        global.setTimeout = originalSetTimeout;
        global.clearTimeout = originalClearTimeout;
    });

    const { initStreamManager, startStreamingMessage, finalizeStreamedMessage } = await loadStreamManagerModule();

    const baseHistory = cloneHistory([
        {
            id: 'user-1',
            role: 'user',
            content: '原始问题',
            timestamp: 1,
        },
    ]);
    let currentHistory = cloneHistory(baseHistory);

    initStreamManager({
        currentSelectedItemRef: {
            get: () => ({ id: 'agent-1' }),
        },
        currentTopicIdRef: {
            get: () => 'topic-1',
        },
        currentChatHistoryRef: {
            get: () => currentHistory,
            set: (value) => {
                currentHistory = cloneHistory(value);
            },
        },
        globalSettingsRef: {
            get: () => ({ enableSmoothStreaming: false }),
        },
        chatMessagesDiv: dom.window.document.getElementById('chatMessages'),
        electronAPI: {
            async getChatHistory() {
                return cloneHistory(baseHistory);
            },
            async saveChatHistory() {
                return { success: true };
            },
        },
        uiHelper: {
            scrollToBottom() {},
        },
        markedInstance: {
            parse: (text) => text,
        },
        preprocessFullContent: (text) => text,
        setContentAndProcessImages(contentDiv, rawHtml) {
            contentDiv.textContent = rawHtml;
        },
        processRenderedContent() {},
        runTextHighlights() {},
        processAnimationsInContent() {},
        prependNativeReasoningBubble: (rawHtml) => rawHtml,
        renderMessage(message) {
            const messageItem = dom.window.document.createElement('article');
            messageItem.className = 'message-item';
            messageItem.dataset.messageId = message.id;

            const nameTimeBlock = dom.window.document.createElement('div');
            nameTimeBlock.className = 'name-time-block';
            messageItem.appendChild(nameTimeBlock);

            const contentDiv = dom.window.document.createElement('div');
            contentDiv.className = 'md-content';
            messageItem.appendChild(contentDiv);

            dom.window.document.getElementById('chatMessages').appendChild(messageItem);
            return messageItem;
        },
    });

    const messageItem = dom.window.document.querySelector('.message-item[data-message-id="assistant-2"]');
    await startStreamingMessage({
        id: 'assistant-2',
        role: 'assistant',
        name: 'Agent One',
        agentId: 'agent-1',
        topicId: 'topic-1',
        content: 'Thinking',
        isThinking: true,
        timestamp: 2,
        kbContextRefs: [{
            documentId: 'doc-1',
            documentName: 'physics.pdf',
        }],
    }, messageItem);

    // Simulate a watcher refresh that reloads stale topic history before the stream finishes.
    currentHistory = cloneHistory(baseHistory);

    await finalizeStreamedMessage('assistant-2', 'completed', {
        agentId: 'agent-1',
        topicId: 'topic-1',
    }, {
        fullResponse: '恢复后的回答',
    });

    const finalizedMessage = currentHistory.find((message) => message.id === 'assistant-2');
    assert.ok(finalizedMessage);
    assert.equal(finalizedMessage.content, '恢复后的回答');
    assert.equal(finalizedMessage.finishReason, 'completed');
    assert.equal(finalizedMessage.isThinking, false);
    assert.deepEqual(finalizedMessage.kbContextRefs, [{
        documentId: 'doc-1',
        documentName: 'physics.pdf',
    }]);
    assert.equal(
        dom.window.document.querySelector('.message-item[data-message-id="assistant-2"] .md-content')?.textContent,
        '恢复后的回答'
    );
});

test('streamManager preserves fallbackMeta on the finalized assistant history entry', async (t) => {
    const dom = new JSDOM(`
        <body>
          <div id="chatMessages">
            <article class="message-item thinking" data-message-id="assistant-3">
              <div class="name-time-block"></div>
              <div class="md-content"></div>
            </article>
          </div>
        </body>
    `, { url: 'http://localhost' });
    t.after(() => dom.window.close());

    const originalWindow = global.window;
    const originalDocument = global.document;
    const originalRequestAnimationFrame = global.requestAnimationFrame;
    const originalPerformance = global.performance;
    const originalSetTimeout = global.setTimeout;
    const originalClearTimeout = global.clearTimeout;

    global.window = dom.window;
    global.document = dom.window.document;
    global.requestAnimationFrame = () => 1;
    global.performance = { now: () => Date.now() };
    global.setTimeout = () => 1;
    global.clearTimeout = () => {};

    t.after(() => {
        global.window = originalWindow;
        global.document = originalDocument;
        global.requestAnimationFrame = originalRequestAnimationFrame;
        global.performance = originalPerformance;
        global.setTimeout = originalSetTimeout;
        global.clearTimeout = originalClearTimeout;
    });

    const { initStreamManager, startStreamingMessage, finalizeStreamedMessage } = await loadStreamManagerModule();

    let currentHistory = cloneHistory([{
        id: 'user-1',
        role: 'user',
        content: '原始问题',
        timestamp: 1,
    }]);

    initStreamManager({
        currentSelectedItemRef: {
            get: () => ({ id: 'agent-1' }),
        },
        currentTopicIdRef: {
            get: () => 'topic-1',
        },
        currentChatHistoryRef: {
            get: () => currentHistory,
            set: (value) => {
                currentHistory = cloneHistory(value);
            },
        },
        globalSettingsRef: {
            get: () => ({ enableSmoothStreaming: false }),
        },
        chatMessagesDiv: dom.window.document.getElementById('chatMessages'),
        electronAPI: {
            async getChatHistory() {
                return cloneHistory(currentHistory);
            },
            async saveChatHistory() {
                return { success: true };
            },
        },
        uiHelper: {
            scrollToBottom() {},
        },
        markedInstance: {
            parse: (text) => text,
        },
        preprocessFullContent: (text) => text,
        setContentAndProcessImages(contentDiv, rawHtml) {
            contentDiv.textContent = rawHtml;
        },
        processRenderedContent() {},
        runTextHighlights() {},
        processAnimationsInContent() {},
        prependNativeReasoningBubble: (rawHtml) => rawHtml,
        renderMessage(message) {
            const messageItem = dom.window.document.createElement('article');
            messageItem.className = 'message-item';
            messageItem.dataset.messageId = message.id;

            const nameTimeBlock = dom.window.document.createElement('div');
            nameTimeBlock.className = 'name-time-block';
            messageItem.appendChild(nameTimeBlock);

            const contentDiv = dom.window.document.createElement('div');
            contentDiv.className = 'md-content';
            messageItem.appendChild(contentDiv);

            dom.window.document.getElementById('chatMessages').appendChild(messageItem);
            return messageItem;
        },
    });

    const messageItem = dom.window.document.querySelector('.message-item[data-message-id="assistant-3"]');
    await startStreamingMessage({
        id: 'assistant-3',
        role: 'assistant',
        name: 'Agent One',
        agentId: 'agent-1',
        topicId: 'topic-1',
        content: 'Thinking',
        isThinking: true,
        timestamp: 2,
    }, messageItem);

    const fallbackMeta = {
        attempted: true,
        used: true,
        skippedReason: '',
        trigger: {
            type: 'http_error',
            statusCode: 503,
            error: 'primary unavailable',
        },
        primary: {
            providerId: 'primary-provider',
            modelId: 'primary-model',
            endpoint: 'https://primary.example.com/v1/chat/completions',
        },
        fallback: {
            providerId: 'fallback-provider',
            modelId: 'fallback-model',
            endpoint: 'https://fallback.example.com/v1/chat/completions',
        },
    };

    await finalizeStreamedMessage('assistant-3', 'completed', {
        agentId: 'agent-1',
        topicId: 'topic-1',
    }, {
        fullResponse: '最终回答',
        fallbackMeta,
    });

    const finalizedMessage = currentHistory.find((message) => message.id === 'assistant-3');
    assert.ok(finalizedMessage);
    assert.deepEqual(finalizedMessage.fallbackMeta, fallbackMeta);
});

test('streamManager renders native reasoning deltas before stream finalization', async (t) => {
    const dom = new JSDOM(`
        <body>
          <div id="chatMessages">
            <article class="message-item thinking" data-message-id="assistant-reasoning-live">
              <div class="name-time-block"></div>
              <div class="md-content"><div class="thinking-indicator"></div></div>
            </article>
          </div>
        </body>
    `, { url: 'http://localhost' });
    t.after(() => dom.window.close());

    const originalWindow = global.window;
    const originalDocument = global.document;
    const originalRequestAnimationFrame = global.requestAnimationFrame;
    const originalPerformance = global.performance;

    global.window = dom.window;
    global.document = dom.window.document;
    global.requestAnimationFrame = () => 1;
    global.performance = { now: () => Date.now() };

    t.after(() => {
        global.window = originalWindow;
        global.document = originalDocument;
        global.requestAnimationFrame = originalRequestAnimationFrame;
        global.performance = originalPerformance;
    });

    const {
        initStreamManager,
        startStreamingMessage,
        appendStreamChunk,
        finalizeStreamedMessage,
    } = await loadStreamManagerModule();

    let currentHistory = cloneHistory([{
        id: 'user-1',
        role: 'user',
        content: 'question',
        timestamp: 1,
    }]);
    let parseCalls = 0;

    initStreamManager({
        currentSelectedItemRef: {
            get: () => ({ id: 'agent-1' }),
        },
        currentTopicIdRef: {
            get: () => 'topic-1',
        },
        currentChatHistoryRef: {
            get: () => currentHistory,
            set: (value) => {
                currentHistory = cloneHistory(value);
            },
        },
        globalSettingsRef: {
            get: () => ({ enableSmoothStreaming: false }),
        },
        chatMessagesDiv: dom.window.document.getElementById('chatMessages'),
        electronAPI: {
            async getChatHistory() {
                return cloneHistory(currentHistory);
            },
            async saveChatHistory() {
                return { success: true };
            },
        },
        uiHelper: {
            scrollToBottom() {},
        },
        markedInstance: {
            parse: (text) => {
                parseCalls += 1;
                return `<p>${text}</p>`;
            },
        },
        preprocessFullContent: (text) => text,
        setContentAndProcessImages(contentDiv, rawHtml) {
            contentDiv.innerHTML = rawHtml;
        },
        processRenderedContent() {},
        runTextHighlights() {},
        processAnimationsInContent() {},
        prependNativeReasoningBubble: (rawHtml, message) => {
            const elapsed = message.reasoning_elapsed ? `（用时 ${message.reasoning_elapsed}）` : '';
            return `<div class="native-reasoning-bubble unistudy-live-reasoning-bubble is-complete"><span class="unistudy-live-reasoning-label">已深度思考${elapsed}</span></div>${rawHtml}`;
        },
        renderMessage() {
            throw new Error('existing DOM node should be reused');
        },
    });

    const messageItem = dom.window.document.querySelector('.message-item[data-message-id="assistant-reasoning-live"]');
    await startStreamingMessage({
        id: 'assistant-reasoning-live',
        role: 'assistant',
        name: 'Agent One',
        agentId: 'agent-1',
        topicId: 'topic-1',
        content: 'Thinking',
        isThinking: true,
        timestamp: 2,
    }, messageItem);

    appendStreamChunk('assistant-reasoning-live', {
        reasoningDelta: 'first line\nsecond line\nthird line\nfourth line\n',
        chunk: { choices: [{ delta: { reasoning_content: 'first line\nsecond line\nthird line\nfourth line\n' } }] },
    }, {
        agentId: 'agent-1',
        topicId: 'topic-1',
    });

    const contentDiv = dom.window.document.querySelector('.message-item[data-message-id="assistant-reasoning-live"] .md-content');
    assert.equal(parseCalls, 1);
    assert.match(contentDiv.innerHTML, /native-reasoning-bubble/);
    assert.match(contentDiv.textContent, /思考中/);
    assert.match(contentDiv.textContent, /用时/);
    assert.match(contentDiv.textContent, /fourth line/);
    assert.doesNotMatch(contentDiv.querySelector('.unistudy-live-reasoning-preview')?.textContent || '', /first line/);
    assert.equal(contentDiv.querySelectorAll('.unistudy-live-reasoning-preview span').length, 3);

    const bubble = contentDiv.querySelector('.native-reasoning-bubble');
    const header = contentDiv.querySelector('.unistudy-live-reasoning-header');
    const titleRow = contentDiv.querySelector('.unistudy-live-reasoning-title-row');
    assert.ok(header);
    assert.ok(titleRow);
    bubble.dispatchEvent(new dom.window.MouseEvent('pointerdown', { bubbles: true, cancelable: true }));
    assert.ok(contentDiv.querySelector('.native-reasoning-bubble.expanded'));

    appendStreamChunk('assistant-reasoning-live', {
        reasoningDelta: 'keeps expanding ',
        chunk: { choices: [{ delta: { reasoning_content: 'keeps expanding ' } }] },
    }, {
        agentId: 'agent-1',
        topicId: 'topic-1',
    });

    assert.ok(contentDiv.querySelector('.native-reasoning-bubble.expanded'));
    assert.equal(contentDiv.querySelector('.unistudy-live-reasoning-header'), header);
    assert.ok(contentDiv.querySelector('.unistudy-live-reasoning-title-row'));
    assert.match(contentDiv.textContent, /keeps expanding/);
    assert.equal(parseCalls, 2);

    await finalizeStreamedMessage('assistant-reasoning-live', 'completed', {
        agentId: 'agent-1',
        topicId: 'topic-1',
    }, {
        fullResponse: 'final answer',
    });

    const finalizedMessage = currentHistory.find((message) => message.id === 'assistant-reasoning-live');
    assert.ok(finalizedMessage);
    assert.match(finalizedMessage.reasoning_elapsed, /^\d+\.\d 秒$/);
    assert.ok(contentDiv.querySelector('.unistudy-live-reasoning-bubble.is-complete'));
    assert.match(contentDiv.textContent, /已深度思考（用时 \d+\.\d 秒）/);
    assert.doesNotMatch(contentDiv.innerHTML, /unistudy-live-reasoning-preview/);
});

test('streamManager keeps live reasoning elapsed time moving between upstream chunks', async (t) => {
    const dom = new JSDOM(`
        <body>
          <div id="chatMessages">
            <article class="message-item thinking" data-message-id="assistant-reasoning-timer">
              <div class="name-time-block"></div>
              <div class="md-content"><div class="thinking-indicator"></div></div>
            </article>
          </div>
        </body>
    `, { url: 'http://localhost' });
    t.after(() => dom.window.close());

    const originalWindow = global.window;
    const originalDocument = global.document;
    const originalRequestAnimationFrame = global.requestAnimationFrame;
    const originalPerformance = global.performance;
    const originalSetInterval = global.setInterval;
    const originalClearInterval = global.clearInterval;

    let now = 1000;
    let intervalCallback = null;
    let intervalDelay = 0;
    let clearedTimer = null;
    const timerId = { id: 'reasoning-timer', unref() {} };

    global.window = dom.window;
    global.document = dom.window.document;
    global.requestAnimationFrame = () => 1;
    global.performance = { now: () => now };
    global.setInterval = (callback, delay) => {
        intervalCallback = callback;
        intervalDelay = delay;
        return timerId;
    };
    global.clearInterval = (id) => {
        clearedTimer = id;
    };

    t.after(() => {
        global.window = originalWindow;
        global.document = originalDocument;
        global.requestAnimationFrame = originalRequestAnimationFrame;
        global.performance = originalPerformance;
        global.setInterval = originalSetInterval;
        global.clearInterval = originalClearInterval;
    });

    const {
        initStreamManager,
        startStreamingMessage,
        appendStreamChunk,
        finalizeStreamedMessage,
    } = await loadStreamManagerModule();

    let currentHistory = cloneHistory([{
        id: 'user-1',
        role: 'user',
        content: 'question',
        timestamp: 1,
    }]);
    let parseCalls = 0;

    initStreamManager({
        currentSelectedItemRef: {
            get: () => ({ id: 'agent-1' }),
        },
        currentTopicIdRef: {
            get: () => 'topic-1',
        },
        currentChatHistoryRef: {
            get: () => currentHistory,
            set: (value) => {
                currentHistory = cloneHistory(value);
            },
        },
        globalSettingsRef: {
            get: () => ({ enableSmoothStreaming: false }),
        },
        chatMessagesDiv: dom.window.document.getElementById('chatMessages'),
        electronAPI: {
            async getChatHistory() {
                return cloneHistory(currentHistory);
            },
            async saveChatHistory() {
                return { success: true };
            },
        },
        uiHelper: {
            scrollToBottom() {},
        },
        markedInstance: {
            parse: (text) => {
                parseCalls += 1;
                return `<p>${text}</p>`;
            },
        },
        preprocessFullContent: (text) => text,
        setContentAndProcessImages(contentDiv, rawHtml) {
            contentDiv.innerHTML = rawHtml;
        },
        processRenderedContent() {},
        runTextHighlights() {},
        processAnimationsInContent() {},
        prependNativeReasoningBubble: (rawHtml, message) => {
            const elapsed = message.reasoning_elapsed ? `（用时 ${message.reasoning_elapsed}）` : '';
            return `<div class="native-reasoning-bubble unistudy-live-reasoning-bubble is-complete"><span class="unistudy-live-reasoning-label">已深度思考${elapsed}</span></div>${rawHtml}`;
        },
        renderMessage() {
            throw new Error('existing DOM node should be reused');
        },
    });

    const messageItem = dom.window.document.querySelector('.message-item[data-message-id="assistant-reasoning-timer"]');
    await startStreamingMessage({
        id: 'assistant-reasoning-timer',
        role: 'assistant',
        name: 'Agent One',
        agentId: 'agent-1',
        topicId: 'topic-1',
        content: 'Thinking',
        isThinking: true,
        timestamp: 2,
    }, messageItem);

    appendStreamChunk('assistant-reasoning-timer', {
        reasoningDelta: 'first thought',
        chunk: { choices: [{ delta: { reasoning_content: 'first thought' } }] },
    }, {
        agentId: 'agent-1',
        topicId: 'topic-1',
    });

    const contentDiv = dom.window.document.querySelector('.message-item[data-message-id="assistant-reasoning-timer"] .md-content');
    assert.equal(intervalDelay, 250);
    assert.equal(typeof intervalCallback, 'function');
    assert.match(contentDiv.textContent, /思考中（用时 0\.1 秒）/);
    assert.equal(parseCalls, 1);

    now = 4750;
    intervalCallback();

    assert.match(contentDiv.textContent, /思考中（用时 3\.8 秒）/);
    assert.equal(parseCalls, 1);

    await finalizeStreamedMessage('assistant-reasoning-timer', 'completed', {
        agentId: 'agent-1',
        topicId: 'topic-1',
    }, {
        fullResponse: 'final answer',
    });

    assert.equal(clearedTimer, timerId);
    const finalizedMessage = currentHistory.find((message) => message.id === 'assistant-reasoning-timer');
    assert.match(finalizedMessage.reasoning_elapsed, /^3\.8 秒$/);
});

test('streamManager renders a completed tool request block before stream finalization', async (t) => {
    const dom = new JSDOM(`
        <body>
          <div id="chatMessages">
            <article class="message-item thinking" data-message-id="assistant-tool-live">
              <div class="name-time-block"></div>
              <div class="md-content"><div class="thinking-indicator"></div></div>
            </article>
          </div>
        </body>
    `, { url: 'http://localhost' });
    t.after(() => dom.window.close());

    const originalWindow = global.window;
    const originalDocument = global.document;
    const originalRequestAnimationFrame = global.requestAnimationFrame;
    const originalPerformance = global.performance;

    global.window = dom.window;
    global.document = dom.window.document;
    global.requestAnimationFrame = () => 1;
    global.performance = { now: () => Date.now() };

    t.after(() => {
        global.window = originalWindow;
        global.document = originalDocument;
        global.requestAnimationFrame = originalRequestAnimationFrame;
        global.performance = originalPerformance;
    });

    const { initStreamManager, startStreamingMessage, appendStreamChunk } = await loadStreamManagerModule();

    let currentHistory = cloneHistory([{
        id: 'user-tool-live',
        role: 'user',
        content: 'write a note',
        timestamp: 1,
    }]);

    initStreamManager({
        currentSelectedItemRef: {
            get: () => ({ id: 'agent-1' }),
        },
        currentTopicIdRef: {
            get: () => 'topic-1',
        },
        currentChatHistoryRef: {
            get: () => currentHistory,
            set: (value) => {
                currentHistory = cloneHistory(value);
            },
        },
        globalSettingsRef: {
            get: () => ({ enableSmoothStreaming: false }),
        },
        chatMessagesDiv: dom.window.document.getElementById('chatMessages'),
        electronAPI: {
            async getChatHistory() {
                return cloneHistory(currentHistory);
            },
            async saveChatHistory() {
                return { success: true };
            },
        },
        uiHelper: {
            scrollToBottom() {},
        },
        markedInstance: {
            parse: (text) => {
                if (text.includes('<<<[TOOL_REQUEST]>>>') && text.includes('<<<[END_TOOL_REQUEST]>>>')) {
                    return '<p>回答</p><div class="learning-diary-bubble">学习日志已渲染</div>';
                }
                return `<p>${text}</p>`;
            },
        },
        preprocessFullContent: (text) => text,
        setContentAndProcessImages(contentDiv, rawHtml) {
            contentDiv.innerHTML = rawHtml;
        },
        processRenderedContent() {},
        runTextHighlights() {},
        processAnimationsInContent() {},
        prependNativeReasoningBubble: (rawHtml) => rawHtml,
        renderMessage() {
            throw new Error('existing DOM node should be reused');
        },
    });

    const messageItem = dom.window.document.querySelector('.message-item[data-message-id="assistant-tool-live"]');
    await startStreamingMessage({
        id: 'assistant-tool-live',
        role: 'assistant',
        name: 'Agent One',
        agentId: 'agent-1',
        topicId: 'topic-1',
        content: 'Thinking',
        isThinking: true,
        timestamp: 2,
    }, messageItem);

    appendStreamChunk('assistant-tool-live', {
        content: '回答\n<<<[TOOL_REQUEST]>>>\ntool_name:「始」DailyNote「末」\n',
    }, {
        agentId: 'agent-1',
        topicId: 'topic-1',
    });

    const contentDiv = dom.window.document.querySelector('.message-item[data-message-id="assistant-tool-live"] .md-content');
    assert.doesNotMatch(contentDiv.innerHTML, /learning-diary-bubble/);

    appendStreamChunk('assistant-tool-live', {
        content: 'command:「始」create「末」\nContent:「始」[12:00] 流式工具块闭合后即时渲染。\nTag: 流式「末」\n<<<[END_TOOL_REQUEST]>>>',
    }, {
        agentId: 'agent-1',
        topicId: 'topic-1',
    });

    assert.match(contentDiv.innerHTML, /learning-diary-bubble/);
    assert.match(contentDiv.textContent, /学习日志已渲染/);
});

test('streamManager post-processes completed HTML code blocks after the fence closes', async (t) => {
    const dom = new JSDOM(`
        <body>
          <div id="chatMessages">
            <article class="message-item thinking" data-message-id="assistant-html-live">
              <div class="name-time-block"></div>
              <div class="md-content"><div class="thinking-indicator"></div></div>
            </article>
          </div>
        </body>
    `, { url: 'http://localhost' });
    t.after(() => dom.window.close());

    const originalWindow = global.window;
    const originalDocument = global.document;
    const originalRequestAnimationFrame = global.requestAnimationFrame;
    const originalPerformance = global.performance;

    global.window = dom.window;
    global.document = dom.window.document;
    global.requestAnimationFrame = () => 1;
    global.performance = { now: () => Date.now() };

    t.after(() => {
        global.window = originalWindow;
        global.document = originalDocument;
        global.requestAnimationFrame = originalRequestAnimationFrame;
        global.performance = originalPerformance;
    });

    const { initStreamManager, startStreamingMessage, appendStreamChunk } = await loadStreamManagerModule();

    let currentHistory = cloneHistory([{
        id: 'user-html-live',
        role: 'user',
        content: 'render html',
        timestamp: 1,
    }]);

    initStreamManager({
        currentSelectedItemRef: {
            get: () => ({ id: 'agent-1' }),
        },
        currentTopicIdRef: {
            get: () => 'topic-1',
        },
        currentChatHistoryRef: {
            get: () => currentHistory,
            set: (value) => {
                currentHistory = cloneHistory(value);
            },
        },
        globalSettingsRef: {
            get: () => ({ enableSmoothStreaming: false }),
        },
        chatMessagesDiv: dom.window.document.getElementById('chatMessages'),
        electronAPI: {
            async getChatHistory() {
                return cloneHistory(currentHistory);
            },
            async saveChatHistory() {
                return { success: true };
            },
        },
        uiHelper: {
            scrollToBottom() {},
        },
        markedInstance: {
            parse: (text) => text.replace(/```html\n([\s\S]*?)```/g, (_match, code) => {
                return `<pre><code class="language-html">${code}</code></pre>`;
            }),
        },
        preprocessFullContent: (text) => text,
        setContentAndProcessImages(contentDiv, rawHtml) {
            contentDiv.innerHTML = rawHtml;
        },
        processRenderedContent(contentDiv) {
            const pre = contentDiv.querySelector('pre');
            if (!pre) return;
            const preview = dom.window.document.createElement('div');
            preview.className = 'unistudy-html-preview-container preview-mode';
            preview.textContent = 'HTML 已预览';
            pre.replaceWith(preview);
        },
        runTextHighlights() {},
        processAnimationsInContent() {},
        prependNativeReasoningBubble: (rawHtml) => rawHtml,
        renderMessage() {
            throw new Error('existing DOM node should be reused');
        },
    });

    const messageItem = dom.window.document.querySelector('.message-item[data-message-id="assistant-html-live"]');
    await startStreamingMessage({
        id: 'assistant-html-live',
        role: 'assistant',
        name: 'Agent One',
        agentId: 'agent-1',
        topicId: 'topic-1',
        content: 'Thinking',
        isThinking: true,
        timestamp: 2,
    }, messageItem);

    appendStreamChunk('assistant-html-live', {
        content: '```html\n<div class="demo">',
    }, {
        agentId: 'agent-1',
        topicId: 'topic-1',
    });

    const contentDiv = dom.window.document.querySelector('.message-item[data-message-id="assistant-html-live"] .md-content');
    assert.doesNotMatch(contentDiv.innerHTML, /unistudy-live-html-preview/);
    assert.doesNotMatch(contentDiv.innerHTML, /unistudy-html-preview-container/);
    assert.match(contentDiv.textContent, /```html/);

    appendStreamChunk('assistant-html-live', {
        content: '<button>Start</button></div>\n```',
    }, {
        agentId: 'agent-1',
        topicId: 'topic-1',
    });

    assert.match(contentDiv.innerHTML, /unistudy-html-preview-container/);
    assert.match(contentDiv.textContent, /HTML 已预览/);
});

test('streamManager streams bare HTML fragments through marked into the message DOM', async (t) => {
    const dom = new JSDOM(`
        <body>
          <div id="chatMessages">
            <article class="message-item thinking" data-message-id="assistant-raw-html-live">
              <div class="name-time-block"></div>
              <div class="md-content"><div class="thinking-indicator"></div></div>
            </article>
          </div>
        </body>
    `, { url: 'http://localhost' });
    t.after(() => dom.window.close());

    const originalWindow = global.window;
    const originalDocument = global.document;
    const originalRequestAnimationFrame = global.requestAnimationFrame;
    const originalPerformance = global.performance;

    global.window = dom.window;
    global.document = dom.window.document;
    global.requestAnimationFrame = () => 1;
    global.performance = { now: () => Date.now() };

    t.after(() => {
        global.window = originalWindow;
        global.document = originalDocument;
        global.requestAnimationFrame = originalRequestAnimationFrame;
        global.performance = originalPerformance;
    });

    const { initStreamManager, startStreamingMessage, appendStreamChunk } = await loadStreamManagerModule();

    let currentHistory = cloneHistory([{
        id: 'user-raw-html-live',
        role: 'user',
        content: 'render raw html',
        timestamp: 1,
    }]);

    initStreamManager({
        currentSelectedItemRef: {
            get: () => ({ id: 'agent-1' }),
        },
        currentTopicIdRef: {
            get: () => 'topic-1',
        },
        currentChatHistoryRef: {
            get: () => currentHistory,
            set: (value) => {
                currentHistory = cloneHistory(value);
            },
        },
        globalSettingsRef: {
            get: () => ({ enableSmoothStreaming: false }),
        },
        chatMessagesDiv: dom.window.document.getElementById('chatMessages'),
        electronAPI: {
            async getChatHistory() {
                return cloneHistory(currentHistory);
            },
            async saveChatHistory() {
                return { success: true };
            },
        },
        uiHelper: {
            scrollToBottom() {},
        },
        markedInstance: {
            parse: (text) => text,
        },
        preprocessFullContent: (text) => text,
        setContentAndProcessImages(contentDiv, rawHtml) {
            contentDiv.innerHTML = rawHtml;
        },
        processRenderedContent() {},
        runTextHighlights() {},
        processAnimationsInContent() {},
        prependNativeReasoningBubble: (rawHtml) => rawHtml,
        renderMessage() {
            throw new Error('existing DOM node should be reused');
        },
    });

    const messageItem = dom.window.document.querySelector('.message-item[data-message-id="assistant-raw-html-live"]');
    await startStreamingMessage({
        id: 'assistant-raw-html-live',
        role: 'assistant',
        name: 'Agent One',
        agentId: 'agent-1',
        topicId: 'topic-1',
        content: 'Thinking',
        isThinking: true,
        timestamp: 2,
    }, messageItem);

    appendStreamChunk('assistant-raw-html-live', {
        content: '<div id="response-root" class="demo"><style>.demo { color: red; }</style><button>Go</button>',
    }, {
        agentId: 'agent-1',
        topicId: 'topic-1',
    });

    const contentDiv = dom.window.document.querySelector('.message-item[data-message-id="assistant-raw-html-live"] .md-content');
    assert.equal(contentDiv.querySelector('.thinking-indicator'), null);
    assert.ok(contentDiv.querySelector('#response-root.demo'));
    assert.match(contentDiv.querySelector('#response-root.demo style')?.textContent || '', /\.demo \{ color: red; \}/);
    assert.ok(contentDiv.querySelector('button'));
    assert.equal(contentDiv.querySelector('button')?.textContent, 'Go');
    assert.doesNotMatch(contentDiv.innerHTML, /unistudy-live-html-preview/);
    assert.doesNotMatch(contentDiv.innerHTML, /<pre>/);

    appendStreamChunk('assistant-raw-html-live', {
        content: '<span>More</span></div>',
    }, {
        agentId: 'agent-1',
        topicId: 'topic-1',
    });

    assert.ok(contentDiv.querySelector('#response-root.demo span'));
    assert.equal(contentDiv.querySelector('#response-root.demo span')?.textContent, 'More');
});

test('streamManager preserves stateful controls and active previews during morphdom updates', async (t) => {
    const dom = new JSDOM(`
        <body>
          <div id="chatMessages">
            <article class="message-item thinking" data-message-id="assistant-stateful-morph">
              <div class="name-time-block"></div>
              <div class="md-content">
                <div class="unistudy-stream-reasoning-root"></div>
                <div class="unistudy-stream-stable-root"></div>
                <div class="unistudy-stream-tail-root">
                  <button disabled style="opacity: 0.5;" aria-pressed="true" data-interacted="true">Done</button>
                  <input value="learner edit">
                  <div class="unistudy-html-preview-container preview-mode"><iframe data-frame-id="live"></iframe></div>
                </div>
              </div>
            </article>
          </div>
        </body>
    `, { url: 'http://localhost' });
    t.after(() => dom.window.close());

    const originalWindow = global.window;
    const originalDocument = global.document;
    const originalRequestAnimationFrame = global.requestAnimationFrame;
    const originalPerformance = global.performance;

    global.window = dom.window;
    global.document = dom.window.document;
    global.requestAnimationFrame = () => 1;
    global.performance = { now: () => Date.now() };

    t.after(() => {
        global.window = originalWindow;
        global.document = originalDocument;
        global.requestAnimationFrame = originalRequestAnimationFrame;
        global.performance = originalPerformance;
    });

    const { initStreamManager, startStreamingMessage, appendStreamChunk } = await loadStreamManagerModule();

    let currentHistory = cloneHistory([{
        id: 'user-stateful-morph',
        role: 'user',
        content: 'stateful render',
        timestamp: 1,
    }]);
    const observed = {};

    initStreamManager({
        currentSelectedItemRef: {
            get: () => ({ id: 'agent-1' }),
        },
        currentTopicIdRef: {
            get: () => 'topic-1',
        },
        currentChatHistoryRef: {
            get: () => currentHistory,
            set: (value) => {
                currentHistory = cloneHistory(value);
            },
        },
        globalSettingsRef: {
            get: () => ({ enableSmoothStreaming: false }),
        },
        chatMessagesDiv: dom.window.document.getElementById('chatMessages'),
        electronAPI: {
            async getChatHistory() {
                return cloneHistory(currentHistory);
            },
            async saveChatHistory() {
                return { success: true };
            },
        },
        uiHelper: {
            scrollToBottom() {},
        },
        markedInstance: {
            parse: (text) => text,
        },
        morphdom(fromRoot, rawHtml, options) {
            const template = dom.window.document.createElement('template');
            template.innerHTML = rawHtml;
            const toRoot = template.content.firstElementChild;

            const fromButton = fromRoot.querySelector('button');
            const toButton = toRoot.querySelector('button');
            options.onBeforeElUpdated(fromButton, toButton);
            observed.buttonDisabled = toButton.disabled;
            observed.buttonText = toButton.textContent;
            observed.buttonOpacity = toButton.style.opacity;
            observed.buttonPressed = toButton.getAttribute('aria-pressed');
            observed.buttonInteracted = toButton.dataset.interacted;

            const fromInput = fromRoot.querySelector('input');
            const toInput = toRoot.querySelector('input');
            options.onBeforeElUpdated(fromInput, toInput);
            observed.inputValue = toInput.value;

            const fromPreview = fromRoot.querySelector('.unistudy-html-preview-container');
            const toPreview = toRoot.querySelector('.unistudy-html-preview-container');
            observed.previewUpdateAllowed = options.onBeforeElUpdated(fromPreview, toPreview);

            const fromFrame = fromRoot.querySelector('iframe');
            const toFrame = toRoot.querySelector('iframe');
            observed.iframeUpdateAllowed = options.onBeforeElUpdated(fromFrame, toFrame);
        },
        preprocessFullContent: (text) => text,
        setContentAndProcessImages(contentDiv, rawHtml) {
            contentDiv.innerHTML = rawHtml;
        },
        processRenderedContent() {},
        runTextHighlights() {},
        processAnimationsInContent() {},
        cleanupPreviewsInContent() {},
        cleanupAnimationsInContent() {},
        prependNativeReasoningBubble: (rawHtml) => rawHtml,
        renderMessage() {
            throw new Error('existing DOM node should be reused');
        },
    });

    const messageItem = dom.window.document.querySelector('.message-item[data-message-id="assistant-stateful-morph"]');
    await startStreamingMessage({
        id: 'assistant-stateful-morph',
        role: 'assistant',
        name: 'Agent One',
        agentId: 'agent-1',
        topicId: 'topic-1',
        content: 'Thinking',
        isThinking: true,
        timestamp: 2,
    }, messageItem);

    appendStreamChunk('assistant-stateful-morph', {
        content: [
            '<button>Run</button>',
            '<input value="model value">',
            '<div class="unistudy-html-preview-container"><iframe data-frame-id="new"></iframe></div>',
        ].join(''),
    }, {
        agentId: 'agent-1',
        topicId: 'topic-1',
    });

    assert.equal(observed.buttonDisabled, true);
    assert.equal(observed.buttonText, 'Done');
    assert.equal(observed.buttonOpacity, '0.5');
    assert.equal(observed.buttonPressed, 'true');
    assert.equal(observed.buttonInteracted, 'true');
    assert.equal(observed.inputValue, 'learner edit');
    assert.equal(observed.previewUpdateAllowed, false);
    assert.equal(observed.iframeUpdateAllowed, false);
});

test('streamManager streams inline DSH tool timeline rows and persists dshToolEvents on finalize', async (t) => {
    const dom = new JSDOM(`
        <body>
          <div id="chatMessages">
            <article class="message-item thinking" data-message-id="assistant-dsh-tools">
              <div class="name-time-block"></div>
              <div class="md-content"><div class="thinking-indicator"></div></div>
            </article>
          </div>
        </body>
    `, { url: 'http://localhost' });
    t.after(() => dom.window.close());

    const originalWindow = global.window;
    const originalDocument = global.document;
    const originalRequestAnimationFrame = global.requestAnimationFrame;
    const originalPerformance = global.performance;

    global.window = dom.window;
    global.document = dom.window.document;
    global.requestAnimationFrame = () => 1;
    global.performance = { now: () => Date.now() };

    t.after(() => {
        global.window = originalWindow;
        global.document = originalDocument;
        global.requestAnimationFrame = originalRequestAnimationFrame;
        global.performance = originalPerformance;
    });

    const {
        initStreamManager,
        startStreamingMessage,
        appendToolStatusEvent,
        finalizeStreamedMessage,
    } = await loadStreamManagerModule();

    let currentHistory = cloneHistory([{
        id: 'user-tools-1',
        role: 'user',
        content: '帮我查课本',
        timestamp: 1,
    }]);

    initStreamManager({
        currentSelectedItemRef: { get: () => ({ id: 'agent-1' }) },
        currentTopicIdRef: { get: () => 'topic-1' },
        currentChatHistoryRef: {
            get: () => currentHistory,
            set: (value) => { currentHistory = cloneHistory(value); },
        },
        globalSettingsRef: { get: () => ({ enableSmoothStreaming: false }) },
        chatMessagesDiv: dom.window.document.getElementById('chatMessages'),
        electronAPI: {
            async getChatHistory() { return cloneHistory(currentHistory); },
            async saveChatHistory() { return { success: true }; },
        },
        uiHelper: { scrollToBottom() {} },
        markedInstance: { parse: (text) => `<p>${text}</p>` },
        preprocessFullContent: (text) => text,
        setContentAndProcessImages(contentDiv, rawHtml) { contentDiv.innerHTML = rawHtml; },
        processRenderedContent() {},
        runTextHighlights() {},
        processAnimationsInContent() {},
        prependNativeReasoningBubble: (rawHtml) => rawHtml,
        renderMessage() { throw new Error('existing DOM node should be reused'); },
    });

    const messageItem = dom.window.document.querySelector('.message-item[data-message-id="assistant-dsh-tools"]');
    await startStreamingMessage({
        id: 'assistant-dsh-tools',
        role: 'assistant',
        name: 'Unico',
        agentId: 'agent-1',
        topicId: 'topic-1',
        content: 'Thinking',
        isThinking: true,
        timestamp: 2,
    }, messageItem);

    const ctx = { agentId: 'agent-1', topicId: 'topic-1' };
    appendToolStatusEvent('assistant-dsh-tools', {
        phase: 'start',
        callId: 'call_kb_99',
        toolName: 'unistudy_kb_search',
        argsSummary: '圆锥体积',
        arguments: { query: '圆锥体积' },
    }, ctx);

    const contentDiv = messageItem.querySelector('.md-content');
    const runningRow = contentDiv.querySelector('.dsh-tool-row[data-call-id="call_kb_99"]');
    assert.ok(runningRow);
    assert.equal(runningRow.getAttribute('data-state'), 'running');
    assert.match(runningRow.textContent, /检索课本来源/);

    appendToolStatusEvent('assistant-dsh-tools', {
        phase: 'done',
        callId: 'call_kb_99',
        toolName: 'unistudy_kb_search',
        argsSummary: '圆锥体积',
        arguments: { query: '圆锥体积' },
        summary: '命中 2 条课本依据',
        durationMs: 245,
        isError: false,
    }, ctx);

    const doneRow = contentDiv.querySelector('.dsh-tool-row[data-call-id="call_kb_99"]');
    assert.ok(doneRow);
    assert.equal(doneRow.getAttribute('data-state'), 'done');
    assert.match(doneRow.textContent, /245ms/);
    assert.match(doneRow.querySelector('.dsh-tool-io-card')?.textContent || '', /命中 2 条课本依据/);

    await finalizeStreamedMessage('assistant-dsh-tools', 'completed', ctx, {
        fullResponse: '根据课本原文，圆锥体积为三分之一底面积乘高。',
    });

    const finalized = currentHistory.find((m) => m.id === 'assistant-dsh-tools');
    assert.ok(finalized);
    assert.equal(Array.isArray(finalized.dshToolEvents), true);
    assert.equal(finalized.dshToolEvents.length, 1);
    assert.equal(finalized.dshToolEvents[0].name, 'unistudy_kb_search');
    assert.equal(finalized.dshToolEvents[0].durationMs, 245);
});
