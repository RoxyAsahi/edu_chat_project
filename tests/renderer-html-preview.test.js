const test = require('node:test');
const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const { JSDOM } = require('jsdom');

function escapeHtml(text = '') {
    return String(text)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function parseMarkdownForPreview(markdown = '') {
    const source = String(markdown || '');
    const rendered = source.replace(/```(\w*)\n([\s\S]*?)```/g, (_match, lang, code) => {
        const languageClass = lang ? ` class="language-${escapeHtml(lang)}"` : '';
        return `<pre><code${languageClass}>${escapeHtml(code)}</code></pre>`;
    });

    if (rendered !== source) {
        return rendered;
    }

    if (/^\s*</.test(source)) {
        return source;
    }

    return `<p>${escapeHtml(source).replace(/\n/g, '<br>')}</p>`;
}

async function waitFor(predicate, timeoutMs = 500) {
    const startedAt = Date.now();
    while (Date.now() - startedAt < timeoutMs) {
        if (predicate()) {
            return;
        }
        await new Promise((resolve) => setTimeout(resolve, 10));
    }
    assert.equal(predicate(), true, 'condition did not become true before timeout');
}

async function createHarness(t) {
    const dom = new JSDOM(`<!doctype html><html><body class="light-theme">
        <div class="chat-messages-container">
            <div id="chatMessages"></div>
        </div>
        <div id="messageCitationPopover" class="hidden"></div>
    </body></html>`, {
        pretendToBeVisual: true,
        url: 'http://localhost',
    });

    const previousGlobals = {
        cancelAnimationFrame: global.cancelAnimationFrame,
        CustomEvent: global.CustomEvent,
        document: global.document,
        Element: global.Element,
        HTMLElement: global.HTMLElement,
        IntersectionObserver: global.IntersectionObserver,
        MutationObserver: global.MutationObserver,
        Node: global.Node,
        NodeFilter: global.NodeFilter,
        requestAnimationFrame: global.requestAnimationFrame,
        SVGElement: global.SVGElement,
        window: global.window,
    };
    const previousElementGetAnimations = dom.window.Element.prototype.getAnimations;

    global.window = dom.window;
    global.document = dom.window.document;
    global.Element = dom.window.Element;
    global.HTMLElement = dom.window.HTMLElement;
    global.Node = dom.window.Node;
    global.NodeFilter = dom.window.NodeFilter;
    global.SVGElement = dom.window.SVGElement;
    global.CustomEvent = dom.window.CustomEvent;
    global.MutationObserver = dom.window.MutationObserver;
    global.IntersectionObserver = class IntersectionObserver {
        observe() {}
        unobserve() {}
        disconnect() {}
    };
    global.requestAnimationFrame = (callback) => setTimeout(() => callback(Date.now()), 0);
    global.cancelAnimationFrame = (id) => clearTimeout(id);
    dom.window.IntersectionObserver = global.IntersectionObserver;
    dom.window.requestAnimationFrame = global.requestAnimationFrame;
    dom.window.cancelAnimationFrame = global.cancelAnimationFrame;
    dom.window.morphdom = () => {};
    dom.window.Element.prototype.getAnimations = () => [];
    dom.window.pretextBridge = {
        clearAll() {},
        isReady: () => false,
    };

    const chatMessages = dom.window.document.getElementById('chatMessages');
    const history = [];
    const modulePath = path.resolve(__dirname, '../src/modules/renderer/messageRenderer.js');
    const messageRenderer = await import(`${pathToFileURL(modulePath).href}?htmlPreviewTest=${Date.now()}${Math.random()}`);

    messageRenderer.initializeMessageRenderer({
        chatMessagesDiv: chatMessages,
        currentChatHistoryRef: {
            get: () => history,
            set: (value) => {
                history.splice(0, history.length, ...value);
            },
        },
        currentSelectedItemRef: {
            get: () => ({
                id: 'agent-1',
                type: 'agent',
                name: 'Tutor',
                avatarUrl: '../assets/default_avatar.png',
                config: {},
            }),
            set: () => {},
        },
        currentTopicIdRef: {
            get: () => 'topic-1',
            set: () => {},
        },
        globalSettingsRef: {
            get: () => ({
                userName: 'User',
                userAvatarUrl: '../assets/default_user_avatar.png',
                userAvatarCalculatedColor: null,
                enableUserChatBubbleUi: true,
                showUserMetaInChatBubbleUi: true,
            }),
            set: () => {},
        },
        electronAPI: {
            getEmoticonLibrary: async () => [],
            getChatHistory: async () => history.map((message) => ({ ...message })),
            openImageViewer() {},
            saveChatHistory: async () => ({ success: true }),
            saveAvatarColor: async () => ({ success: true }),
            showImageContextMenu() {},
        },
        markedInstance: {
            parse: parseMarkdownForPreview,
        },
        messageCitationPopover: dom.window.document.getElementById('messageCitationPopover'),
        uiHelper: {
            scrollToBottom() {},
        },
    });

    t.after(() => {
        messageRenderer.clearChat({ preserveHistory: true });
        if (previousElementGetAnimations === undefined) {
            delete dom.window.Element.prototype.getAnimations;
        } else {
            dom.window.Element.prototype.getAnimations = previousElementGetAnimations;
        }
        dom.window.close();
        Object.entries(previousGlobals).forEach(([key, value]) => {
            if (value === undefined) {
                delete global[key];
            } else {
                global[key] = value;
            }
        });
    });

    return { chatMessages, history, messageRenderer };
}

test('messageRenderer renders open-webui style thinking skeleton with synced text', async (t) => {
    const { chatMessages, history, messageRenderer } = await createHarness(t);
    const message = {
        id: 'assistant-thinking-status',
        role: 'assistant',
        name: 'Tutor',
        content: '<script>alert(1)</script>',
        isThinking: true,
        timestamp: Date.UTC(2026, 3, 26, 7, 59),
    };
    history.push(message);

    await messageRenderer.renderMessage(message);

    const indicator = chatMessages.querySelector('.message-item[data-message-id="assistant-thinking-status"] .thinking-indicator');
    assert.ok(indicator);
    assert.ok(indicator.classList.contains('unistudy-thinking-skeleton'));
    assert.equal(indicator.querySelector('script'), null);
    assert.match(indicator.textContent, /正在思考/);
    assert.doesNotMatch(indicator.textContent, /Thinking/);
    const unico = indicator.querySelector('img.unistudy-thinking-unico');
    assert.ok(unico, 'waiting state shows the thinking Unico');
    assert.match(unico.getAttribute('src'), /unico\/think\.webp$/);
    assert.equal(unico.getAttribute('alt'), '');
    assert.ok(fs.existsSync(path.join(__dirname, '..', 'src', 'assets', 'illustrations', 'unico', 'think.webp')));
    const rendererCss = fs.readFileSync(path.join(__dirname, '..', 'src', 'styles', 'messageRenderer.css'), 'utf8');
    assert.match(rendererCss, /prefers-reduced-motion: reduce\)\s*\{\s*\.unistudy-thinking-unico,/);
    assert.match(indicator.getAttribute('aria-label'), /<script>alert\(1\)<\/script>/);
    assert.ok(indicator.querySelector('.unistudy-thinking-pulse'));
    assert.ok(indicator.querySelector('.unistudy-thinking-pulse-ring'));
    assert.ok(indicator.querySelector('.unistudy-thinking-pulse-dot'));
    assert.deepEqual(
        Array.from(indicator.querySelectorAll('.unistudy-thinking-text span')).map((item) => item.textContent),
        ['正在思考', '正在思考.', '正在思考..', '正在思考...']
    );
});

test('messageRenderer keeps dollars inside code fences from consuming LaTeX blocks', async (t) => {
    const { chatMessages, history, messageRenderer } = await createHarness(t);
    const message = {
        id: 'assistant-code-latex-race',
        role: 'assistant',
        name: 'Tutor',
        content: [
            'Check this parser case:',
            '```python',
            "if b'$$' in data:",
            '    pass',
            '```',
            '',
            '$$',
            'a+b',
            '$$',
        ].join('\n'),
        timestamp: Date.UTC(2026, 3, 26, 8, 0),
    };
    history.push(message);

    await messageRenderer.renderMessage(message);

    const content = chatMessages.querySelector('.message-item[data-message-id="assistant-code-latex-race"] .md-content');
    assert.ok(content);
    const code = content.querySelector('pre code');
    assert.ok(code);
    assert.match(code.textContent, /if b'\$\$' in data:/);
    assert.match(code.textContent, /pass/);
    assert.doesNotMatch(code.textContent, /a\+b/);
    assert.match(content.textContent, /\$\$\s*a\+b\s*\$\$/);
    assert.doesNotMatch(content.textContent, /%%LATEX_BLOCK_/);
});

test('messageRenderer wraps raw doctype HTML into an HTML preview toggle', async (t) => {
    const { chatMessages, history, messageRenderer } = await createHarness(t);
    const message = {
        id: 'assistant-html-doctype',
        role: 'assistant',
        name: 'Tutor',
        content: '<!DOCTYPE html>\n<html><body><button>Start</button></body></html>',
        timestamp: Date.UTC(2026, 3, 26, 8, 0),
    };
    history.push(message);

    await messageRenderer.renderMessage(message);

    await waitFor(() => chatMessages.querySelector('.unistudy-html-preview-container'));
    const previewContainer = chatMessages.querySelector('.unistudy-html-preview-container');
    assert.ok(previewContainer);
    const toggle = previewContainer.querySelector('.unistudy-html-preview-toggle');
    assert.ok(toggle);
    assert.equal(previewContainer.querySelector('.unistudy-html-preview-frame'), null);
    assert.equal(previewContainer.querySelector('pre')?.dataset.richHtmlPreview, 'true');

    toggle.click();
    await waitFor(() => previewContainer.classList.contains('preview-mode') && previewContainer.querySelector('.unistudy-html-preview-frame'));
    assert.match(toggle.textContent, /返回/);
    assert.ok(['loading', 'ready'].includes(previewContainer.dataset.previewStatus));

    const frame = previewContainer.querySelector('.unistudy-html-preview-frame');
    chatMessages.ownerDocument.defaultView.dispatchEvent(new chatMessages.ownerDocument.defaultView.MessageEvent('message', {
        data: {
            type: 'unistudy-preview-status',
            frameId: frame.dataset.frameId,
            status: 'ready',
            message: 'HTML ready',
        },
    }));
    await waitFor(() => previewContainer.dataset.previewStatus === 'ready');
    assert.equal(previewContainer.querySelector('.unistudy-html-preview-status').hidden, true);

    chatMessages.ownerDocument.defaultView.dispatchEvent(new chatMessages.ownerDocument.defaultView.MessageEvent('message', {
        data: {
            type: 'unistudy-preview-status',
            frameId: frame.dataset.frameId,
            status: 'error',
            message: 'HTML boom',
        },
    }));
    await waitFor(() => previewContainer.dataset.previewStatus === 'error');
    const errorStatus = previewContainer.querySelector('.unistudy-html-preview-status');
    assert.match(errorStatus.textContent, /HTML boom/);
    assert.equal(errorStatus.querySelector('.unistudy-html-preview-status__title').textContent, '这个互动没能顺利跑起来');
    assert.equal(errorStatus.querySelector('.unistudy-html-preview-status__detail').textContent, 'HTML boom');
    assert.equal(errorStatus.title, 'HTML boom');

    toggle.click();
    await waitFor(() => !previewContainer.classList.contains('preview-mode') && !previewContainer.querySelector('.unistudy-html-preview-frame'));
    assert.match(toggle.textContent, /播放/);
    assert.equal(previewContainer.dataset.previewStatus, 'idle');
});

test('messageRenderer keeps raw html fragments without a doctype as inline DOM', async (t) => {
    const { chatMessages, history, messageRenderer } = await createHarness(t);
    const message = {
        id: 'assistant-html-plain',
        role: 'assistant',
        name: 'Tutor',
        content: '<div id="response-root"><h1>Plain HTML</h1><button>Start</button></div>',
        timestamp: Date.UTC(2026, 3, 26, 8, 1),
    };
    history.push(message);

    await messageRenderer.renderMessage(message);

    await waitFor(() => Boolean(chatMessages.querySelector('#response-root h1')));
    assert.equal(chatMessages.querySelector('#response-root h1')?.textContent, 'Plain HTML');
    assert.equal(chatMessages.querySelector('#response-root button')?.textContent, 'Start');
    assert.equal(chatMessages.querySelector('.unistudy-html-preview-container'), null);
});

test('messageRenderer adds a Three.js preview toggle with the local vendor runner', async (t) => {
    // The page lives at http://localhost, so without a stub the preview would
    // really request http://localhost/vendor/three.min.js and the result would
    // depend on whatever runs on port 80 of this machine.
    const originalFetch = global.fetch;
    const fetchCalls = [];
    global.fetch = async (url) => {
        fetchCalls.push(String(url));
        return { ok: true, text: async () => 'window.THREE = window.THREE || {}; /* vendor stub */' };
    };
    t.after(() => { global.fetch = originalFetch; });
    const { chatMessages, history, messageRenderer } = await createHarness(t);
    const message = {
        id: 'assistant-three-preview',
        role: 'assistant',
        name: 'Tutor',
        content: [
            '```javascript',
            'const scene = new THREE.Scene();',
            'const camera = new THREE.PerspectiveCamera(75, 1, 0.1, 1000);',
            'const renderer = new THREE.WebGLRenderer({ antialias: true });',
            'renderer.setSize(320, 240);',
            'document.body.appendChild(renderer.domElement);',
            '```',
        ].join('\n'),
        timestamp: Date.UTC(2026, 3, 26, 8, 1),
    };
    history.push(message);

    await messageRenderer.renderMessage(message);

    await waitFor(() => chatMessages.querySelector('.unistudy-three-preview-container'));
    const previewContainer = chatMessages.querySelector('.unistudy-three-preview-container');
    const toggle = previewContainer.querySelector('.unistudy-html-preview-toggle');

    assert.ok(toggle);
    await waitFor(() => previewContainer.querySelector('.unistudy-three-preview-frame')?.srcdoc);
    const frame = previewContainer.querySelector('.unistudy-three-preview-frame');
    assert.match(frame.srcdoc, /vendor\/three\.min\.js/);
    assert.ok(frame.getAttribute('sandbox').includes('allow-scripts'));
    assert.ok(!frame.getAttribute('sandbox').includes('allow-same-origin'));
    assert.match(frame.srcdoc, /unistudy-three-mount/);
    assert.match(frame.srcdoc, /window\.container = mount/);
    assert.match(frame.srcdoc, /THREE\.WebGLRenderer/);
    assert.match(frame.srcdoc, /document\.body\.appendChild/);
    assert.match(frame.srcdoc, /Three\.js preview failed/);
    assert.match(frame.srcdoc, /unistudy-preview-status/);
    assert.match(frame.srcdoc, /WebGL is not available/);
    assert.match(frame.srcdoc, /canvas 已创建，但首帧看起来仍是空白/);

    chatMessages.ownerDocument.defaultView.dispatchEvent(new chatMessages.ownerDocument.defaultView.MessageEvent('message', {
        data: {
            type: 'unistudy-preview-status',
            frameId: frame.dataset.frameId,
            status: 'blank',
            message: 'canvas blank',
        },
    }));
    await waitFor(() => previewContainer.dataset.previewStatus === 'blank');
    assert.match(previewContainer.querySelector('.unistudy-html-preview-status').textContent, /canvas blank/);

    toggle.click();
    await waitFor(() => !previewContainer.querySelector('.unistudy-three-preview-frame'));
    assert.match(toggle.textContent, /预览/);
    assert.equal(previewContainer.dataset.previewStatus, 'idle');

    // The vendor build is inlined into the sandboxed frame and read only once,
    // however often the preview is opened.
    toggle.click();
    await waitFor(() => previewContainer.querySelector('.unistudy-three-preview-frame')?.srcdoc);
    const reopened = previewContainer.querySelector('.unistudy-three-preview-frame');
    assert.match(reopened.srcdoc, /data-unistudy-three-vendor="inline"/);
    assert.equal((reopened.srcdoc.match(/vendor stub/g) || []).length, 1);
    assert.ok(fetchCalls.length <= 1, JSON.stringify(fetchCalls));
});

test('messageRenderer does not attach HTML preview to tool or DailyNote blocks', async (t) => {
    const { chatMessages, history, messageRenderer } = await createHarness(t);
    const message = {
        id: 'assistant-tool-diary-preview-block',
        role: 'assistant',
        name: 'Tutor',
        content: [
            '```text',
            '<<<[TOOL_REQUEST]>>>',
            'tool_name:「始」DailyNote「末」',
            'content:「始」<html><body>not a preview</body></html>「末」',
            '<<<[END_TOOL_REQUEST]>>>',
            '```',
            '',
            '```text',
            '<<<DailyNoteStart>>>',
            '<html><body>also not a preview</body></html>',
            '<<<DailyNoteEnd>>>',
            '```',
        ].join('\n'),
        timestamp: Date.UTC(2026, 3, 26, 8, 1),
    };
    history.push(message);

    await messageRenderer.renderMessage(message);

    await waitFor(() => Boolean(chatMessages.querySelector('.tool-request-bubble')));
    assert.ok(chatMessages.querySelector('.learning-diary-bubble'));
    assert.equal(chatMessages.querySelector('.unistudy-html-preview-container'), null);
});

test('messageRenderer scopes assistant style tags to the message bubble', async (t) => {
    const { chatMessages, history, messageRenderer } = await createHarness(t);
    const globalButton = chatMessages.ownerDocument.createElement('button');
    globalButton.id = 'global-toolbar-button';
    globalButton.textContent = 'Global';
    chatMessages.ownerDocument.body.appendChild(globalButton);

    const message = {
        id: 'assistant-html-style-scope',
        role: 'assistant',
        name: 'Tutor',
        content: [
            '<style>',
            'button { background: #38bdf8; }',
            'button:hover { transform: translateY(-2px); }',
            'pre, code { color: #a5b4fc; }',
            '</style>',
            '<div id="response-root"><button>Inside</button><pre><code>x</code></pre></div>',
        ].join(''),
        timestamp: Date.UTC(2026, 3, 26, 8, 1),
    };
    history.push(message);

    await messageRenderer.renderMessage(message);

    await waitFor(() => Boolean(chatMessages.querySelector('#response-root button')));
    const messageItem = chatMessages.querySelector('.message-item[data-message-id="assistant-html-style-scope"]');
    const scopedStyle = chatMessages.ownerDocument.head.querySelector(`style[data-unistudy-scope-id="${messageItem.id}"]`);

    assert.ok(scopedStyle);
    assert.match(scopedStyle.textContent, new RegExp(`#${messageItem.id} button\\s*\\{`));
    assert.match(scopedStyle.textContent, new RegExp(`#${messageItem.id} button:hover\\s*\\{`));
    assert.equal(scopedStyle.textContent.trim().startsWith('button {'), false);
    assert.equal(messageItem.querySelector('style'), null);
    assert.equal(chatMessages.ownerDocument.getElementById('global-toolbar-button')?.textContent, 'Global');
});

test('messageRenderer does not extract style tags from protected code and tool blocks', async (t) => {
    const { chatMessages, history, messageRenderer } = await createHarness(t);
    const message = {
        id: 'assistant-style-protected-blocks',
        role: 'assistant',
        name: 'Tutor',
        content: [
            '<style>.outer { color: red; }</style>',
            '<div id="protected-style-root">Visible</div>',
            '',
            '```html',
            '<style>.inside-code { color: blue; }</style>',
            '<div>code only</div>',
            '```',
            '',
            '<<<[TOOL_REQUEST]>>>',
            'tool_name:「始」DailyNote「末」',
            'content:「始ESCAPE」<style>.inside-tool { color: green; }</style>「末ESCAPE」',
            '<<<[END_TOOL_REQUEST]>>>',
        ].join('\n'),
        timestamp: Date.UTC(2026, 3, 26, 8, 2),
    };
    history.push(message);

    await messageRenderer.renderMessage(message);

    await waitFor(() => Boolean(chatMessages.querySelector('#protected-style-root')));
    const messageItem = chatMessages.querySelector('.message-item[data-message-id="assistant-style-protected-blocks"]');
    const scopedStyle = chatMessages.ownerDocument.head.querySelector(`style[data-unistudy-scope-id="${messageItem.id}"]`);

    assert.ok(scopedStyle);
    assert.match(scopedStyle.textContent, /\.outer/);
    assert.doesNotMatch(scopedStyle.textContent, /\.inside-code/);
    assert.doesNotMatch(scopedStyle.textContent, /\.inside-tool/);
});

test('messageRenderer keeps raw HTML preview toggle after streamed message finalization', async (t) => {
    const { chatMessages, history, messageRenderer } = await createHarness(t);
    const html = '<!DOCTYPE html>\n<html><body><button>Play</button></body></html>';

    history.push({
        id: 'user-html-stream',
        role: 'user',
        content: '生成一个按钮网页',
        timestamp: Date.UTC(2026, 3, 26, 8, 2),
    });

    await messageRenderer.startStreamingMessage({
        id: 'assistant-html-stream',
        role: 'assistant',
        name: 'Tutor',
        agentId: 'agent-1',
        topicId: 'topic-1',
        content: 'Thinking',
        isThinking: true,
        timestamp: Date.UTC(2026, 3, 26, 8, 3),
    });

    await messageRenderer.finalizeStreamedMessage('assistant-html-stream', 'completed', {
        agentId: 'agent-1',
        topicId: 'topic-1',
    }, {
        fullResponse: html,
    });

    await waitFor(() => chatMessages.querySelector('.unistudy-html-preview-container'));
    const messageItem = chatMessages.querySelector('.message-item[data-message-id="assistant-html-stream"]');
    const previewContainer = messageItem.querySelector('.unistudy-html-preview-container');

    assert.ok(previewContainer);
    assert.equal(messageItem.classList.contains('streaming'), false);
    assert.equal(messageItem.classList.contains('thinking'), false);
    const toggle = previewContainer.querySelector('.unistudy-html-preview-toggle');
    assert.ok(toggle);
    assert.equal(previewContainer.querySelector('.unistudy-html-preview-frame'), null);
    assert.equal(previewContainer.querySelector('pre')?.dataset.richHtmlPreview, 'true');

    toggle.click();
    await waitFor(() => previewContainer.querySelector('.unistudy-html-preview-frame'));
    assert.match(previewContainer.querySelector('.unistudy-html-preview-frame')?.srcdoc, /unistudy-preview-wrapper/);
});

test('messageRenderer scopes style tags after streamed finalization', async (t) => {
    const { chatMessages, history, messageRenderer } = await createHarness(t);
    const html = '<style>button { background: #38bdf8; }</style><div id="streamed-response-root"><button>Inside</button></div>';

    history.push({
        id: 'user-html-style-stream',
        role: 'user',
        content: '生成一个带按钮的 HTML 片段',
        timestamp: Date.UTC(2026, 3, 26, 8, 4),
    });

    await messageRenderer.startStreamingMessage({
        id: 'assistant-html-style-stream',
        role: 'assistant',
        name: 'Tutor',
        agentId: 'agent-1',
        topicId: 'topic-1',
        content: 'Thinking',
        isThinking: true,
        timestamp: Date.UTC(2026, 3, 26, 8, 5),
    });

    await messageRenderer.finalizeStreamedMessage('assistant-html-style-stream', 'completed', {
        agentId: 'agent-1',
        topicId: 'topic-1',
    }, {
        fullResponse: html,
    });

    await waitFor(() => Boolean(chatMessages.querySelector('#streamed-response-root button')));
    const messageItem = chatMessages.querySelector('.message-item[data-message-id="assistant-html-style-stream"]');
    const scopedStyle = chatMessages.ownerDocument.head.querySelector(`style[data-unistudy-scope-id="${messageItem.id}"]`);

    assert.ok(scopedStyle);
    assert.match(scopedStyle.textContent, new RegExp(`#${messageItem.id} button\\s*\\{`));
    assert.equal(messageItem.querySelector('style'), null);
});

test('messageRenderer captures and remounts note render snapshots with fresh scoped CSS', async (t) => {
    const { chatMessages, history, messageRenderer } = await createHarness(t);
    const message = {
        id: 'assistant-note-snapshot',
        role: 'assistant',
        name: 'Tutor',
        content: [
            '<style>.bubble { color: rgb(220, 38, 38); } button { background: #38bdf8; }</style>',
            '<div id="snapshot-root" onclick="alert(1)">',
            '<span class="bubble">Saved Bubble</span>',
            '<img src="javascript:alert(1)" onerror="alert(2)" alt="bad">',
            '<script>alert(3)</script>',
            '</div>',
        ].join(''),
        timestamp: Date.UTC(2026, 3, 26, 8, 7),
    };
    history.push(message);

    const snapshot = messageRenderer.createMessageRenderSnapshot(message);

    assert.equal(snapshot.schemaVersion, 1);
    assert.equal(snapshot.renderer, 'unistudy-message-renderer');
    assert.equal(snapshot.sourceMessageId, 'assistant-note-snapshot');
    assert.match(snapshot.contentHtml, /snapshot-root/);
    assert.match(snapshot.contentHtml, /Saved Bubble/);
    assert.doesNotMatch(snapshot.contentHtml, /<style/i);
    assert.doesNotMatch(snapshot.contentHtml, /<script/i);
    assert.doesNotMatch(snapshot.contentHtml, /onclick=/i);
    assert.doesNotMatch(snapshot.contentHtml, /onerror=/i);
    assert.doesNotMatch(snapshot.contentHtml, /javascript:/i);
    assert.match(snapshot.styleText, new RegExp(`#${snapshot.scopeId} \\.bubble\\s*\\{`));

    const target = chatMessages.ownerDocument.createElement('div');
    chatMessages.ownerDocument.body.appendChild(target);
    const mounted = messageRenderer.mountRichNotePreview(target, {
        id: 'note-with-snapshot',
        contentMarkdown: message.content,
        renderSnapshot: snapshot,
    });

    assert.ok(mounted?.scopeId);
    assert.notEqual(mounted.scopeId, snapshot.scopeId);
    assert.equal(target.querySelector('#snapshot-root .bubble')?.textContent, 'Saved Bubble');
    const remountedStyle = chatMessages.ownerDocument.head.querySelector(`style[data-unistudy-note-preview-scope-id="${mounted.scopeId}"]`);
    assert.ok(remountedStyle);
    assert.match(remountedStyle.textContent, new RegExp(`#${mounted.scopeId} \\.bubble\\s*\\{`));
    assert.doesNotMatch(remountedStyle.textContent, new RegExp(`#${snapshot.scopeId} \\.bubble\\s*\\{`));

    messageRenderer.cleanupNotePreviewMount(target);
    assert.equal(
        chatMessages.ownerDocument.head.querySelector(`style[data-unistudy-note-preview-scope-id="${mounted.scopeId}"]`),
        null,
    );
});

test('messageRenderer omits reasoning content from note render snapshots by default', async (t) => {
    const { history, messageRenderer } = await createHarness(t);
    const message = {
        id: 'assistant-note-snapshot-reasoning',
        role: 'assistant',
        name: 'Tutor',
        reasoning_content: '这里是原生思维链，不应该出现在笔记预览。',
        reasoning_elapsed: '12.3 秒',
        content: [
            '[--- 模型思考过程: "草稿" ---]',
            '这里是明文思维链，也不应该出现在笔记预览。',
            '[--- 模型思考过程结束 ---]',
            '',
            '<think>这段 think 内容也应该被过滤。</think>',
            '',
            '## 正式回答',
            '这里才是要收藏进笔记的内容。',
        ].join('\n'),
        timestamp: Date.UTC(2026, 3, 26, 8, 8),
    };
    history.push(message);

    const snapshot = messageRenderer.createMessageRenderSnapshot(message);

    assert.ok(snapshot);
    assert.doesNotMatch(snapshot.contentHtml, /reasoning-bubble/);
    assert.doesNotMatch(snapshot.contentHtml, /已深度思考/);
    assert.doesNotMatch(snapshot.contentHtml, /思维链/);
    assert.doesNotMatch(snapshot.plainText, /思维链/);
    assert.match(snapshot.contentHtml, /正式回答/);
    assert.match(snapshot.plainText, /要收藏进笔记/);

    const snapshotWithReasoning = messageRenderer.createMessageRenderSnapshot(message, { includeReasoning: true });
    assert.match(snapshotWithReasoning.contentHtml, /reasoning-bubble/);
});

test('messageRenderer strips reasoning bubbles from saved note snapshots when remounting', async (t) => {
    const { chatMessages, messageRenderer } = await createHarness(t);
    const target = chatMessages.ownerDocument.createElement('div');
    chatMessages.ownerDocument.body.appendChild(target);

    const mounted = messageRenderer.mountRichNotePreview(target, {
        id: 'legacy-note-with-reasoning',
        contentMarkdown: '## 正式回答\n\n保留正文。',
        renderSnapshot: {
            schemaVersion: 1,
            renderer: 'unistudy-message-renderer',
            sourceMessageId: 'legacy-msg',
            role: 'assistant',
            contentHtml: [
                '<div class="reasoning-bubble collapsible">',
                '<div class="unistudy-thought-chain-header">已深度思考</div>',
                '<div class="unistudy-thought-chain-body">旧的思维链</div>',
                '</div>',
                '<h2>正式回答</h2>',
                '<p>保留正文。</p>',
            ].join(''),
            styleText: '',
            scopeId: 'legacy-scope',
            plainText: '已深度思考 旧的思维链 正式回答 保留正文。',
            capturedAt: 10,
        },
    });

    assert.ok(mounted?.snapshot);
    assert.equal(target.querySelector('.reasoning-bubble'), null);
    assert.doesNotMatch(target.textContent, /已深度思考|思维链/);
    assert.match(target.textContent, /正式回答/);
    assert.match(mounted.snapshot.plainText, /正式回答/);
    assert.doesNotMatch(mounted.snapshot.plainText, /思维链/);
});

test('messageRenderer cleans live preview resources before updateMessageContent replaces DOM', async (t) => {
    const { chatMessages, history, messageRenderer } = await createHarness(t);
    const message = {
        id: 'assistant-preview-cleanup-update',
        role: 'assistant',
        name: 'Tutor',
        content: '<!DOCTYPE html>\n<html><body><button>Old</button></body></html>',
        timestamp: Date.UTC(2026, 3, 26, 8, 6),
    };
    history.push(message);

    await messageRenderer.renderMessage(message);

    await waitFor(() => chatMessages.querySelector('.unistudy-html-preview-container'));
    const previewContainer = chatMessages.querySelector('.unistudy-html-preview-container');
    const toggle = previewContainer.querySelector('.unistudy-html-preview-toggle');

    toggle.click();
    await waitFor(() => previewContainer.querySelector('.unistudy-html-preview-frame'));

    let cleanupCalled = false;
    previewContainer._previewCleanup = () => {
        cleanupCalled = true;
    };

    message.content = '<div id="updated-inline-html">Updated</div>';
    messageRenderer.updateMessageContent(message.id, message.content);

    await waitFor(() => Boolean(chatMessages.querySelector('#updated-inline-html')));
    assert.equal(cleanupCalled, true);
    assert.equal(chatMessages.querySelector('.unistudy-html-preview-frame'), null);
    assert.equal(chatMessages.querySelector('#updated-inline-html')?.textContent, 'Updated');
});

test('regression: raw HTML, SVG and html fences keep rendering after inline quest cards and lab bridge were added', async (t) => {
    const { chatMessages, history, messageRenderer } = await createHarness(t);
    const doc = chatMessages.ownerDocument;
    const message = {
        id: 'assistant-html-regression',
        role: 'assistant',
        name: 'Tutor',
        content: '<!DOCTYPE html>\n<html><body><canvas id="lab"></canvas><svg width="10" height="10"><circle cx="5" cy="5" r="4"></circle></svg><script>window.x = 1;</script></body></html>',
        timestamp: Date.UTC(2026, 10, 28, 9, 0),
    };
    history.push(message);
    await messageRenderer.renderMessage(message);

    await waitFor(() => chatMessages.querySelector('.unistudy-html-preview-container'));
    const previewContainer = chatMessages.querySelector('.unistudy-html-preview-container');
    // No quest card was created from ordinary HTML.
    assert.equal(chatMessages.querySelector('.unistudy-quest-card'), null);
    if (!previewContainer.classList.contains('preview-mode')) {
        previewContainer.querySelector('.unistudy-html-preview-toggle').click();
    }
    await waitFor(() => previewContainer.querySelector('.unistudy-html-preview-frame'));
    const frame = previewContainer.querySelector('.unistudy-html-preview-frame');
    // Sandboxed without allow-same-origin: AI pages cannot reach window.parent (chatAPI, API keys).
    const sandboxTokens = frame.getAttribute('sandbox').split(/\s+/);
    assert.ok(sandboxTokens.includes('allow-scripts'));
    assert.ok(sandboxTokens.includes('allow-forms'));
    assert.ok(sandboxTokens.includes('allow-modals'));
    assert.ok(!sandboxTokens.includes('allow-same-origin'));
    assert.ok(!sandboxTokens.includes('allow-top-navigation'));
    assert.match(frame.srcdoc, /Object\.defineProperty\(window, name/);
    // Original document is preserved verbatim, alongside the existing resize/status scripts.
    assert.match(frame.srcdoc, /<canvas id="lab"><\/canvas>/);
    assert.match(frame.srcdoc, /<circle cx="5" cy="5" r="4"><\/circle>/);
    assert.match(frame.srcdoc, /window\.x = 1;/);
    assert.match(frame.srcdoc, /unistudy-html-resize/);
    assert.match(frame.srcdoc, /unistudy-preview-status/);
    // The lab bridge is purely additive and optional.
    assert.match(frame.srcdoc, /window\.UniStudyLab = Object\.freeze/);

    // A telemetry message that does not come from the frame itself is ignored.
    let telemetryEvents = 0;
    doc.addEventListener('unistudy:inline-lab-telemetry', () => { telemetryEvents += 1; });
    doc.defaultView.dispatchEvent(new doc.defaultView.MessageEvent('message', {
        data: { type: 'unistudy-lab-telemetry', frameId: frame.dataset.frameId, state: { labKind: 'spoof', a: 1 } },
    }));
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.equal(telemetryEvents, 0);
    // Existing status messages still work.
    doc.defaultView.dispatchEvent(new doc.defaultView.MessageEvent('message', {
        data: { type: 'unistudy-preview-status', frameId: frame.dataset.frameId, status: 'ready', message: 'ok' },
    }));
    await waitFor(() => previewContainer.dataset.previewStatus === 'ready');
});

test('regression: html and svg code fences are not touched by the quest-card fence transform', async () => {
    const modulePath = path.resolve(__dirname, '../src/modules/renderer/inlineQuestCards.js');
    const { transformInlineQuestFences } = await import(pathToFileURL(modulePath).href);
    const samples = [
        '```html\n<!DOCTYPE html><html><body><button>Go</button></body></html>\n```',
        '```svg\n<svg><rect width="4" height="4"/></svg>\n```',
        '```javascript\nconst scene = new THREE.Scene();\n```',
        '<div id="root"><button>Start</button></div>',
        '```json\n{"type":"choice_scaffold"}\n```',
    ];
    for (const sample of samples) {
        assert.equal(transformInlineQuestFences(sample), sample);
    }
});

test('visual preview fades in once ready, with reduced-motion off', () => {
    const css = fs.readFileSync(path.join(__dirname, '..', 'src', 'styles', 'messageRenderer.css'), 'utf8');
    assert.match(css, /\[data-preview-status="ready"\] \.unistudy-html-preview-frame \{\s*animation: unistudy-preview-reveal/);
    assert.match(css, /@keyframes unistudy-preview-glow/);
    assert.match(css, /prefers-reduced-motion: reduce\)\s*\{\s*\.unistudy-html-preview-container\[data-preview-status="ready"\],/);
});

test('preview failures and broken charts show Unico with plain Chinese, not raw errors', () => {
    const root = path.join(__dirname, '..', 'src');
    const css = fs.readFileSync(path.join(root, 'styles', 'messageRenderer.css'), 'utf8');
    assert.match(css, /\.unistudy-html-preview-status\.is-blank::before \{[^}]*unico\/oops\.webp/);
    assert.match(css, /\.unistudy-html-preview-status\.is-loading::before \{[^}]*unico\/think\.webp/);
    assert.match(css, /\.mermaid-error::before \{[^}]*unico\/oops\.webp/);
    assert.match(css, /prefers-reduced-motion: reduce\)\s*\{\s*\.unistudy-html-preview-status\.is-error,/);
    const processor = fs.readFileSync(path.join(root, 'modules', 'renderer', 'contentProcessor.js'), 'utf8');
    assert.doesNotMatch(processor, /iframe 没有回传/);
    for (const file of ['messageRenderer.js', 'text-viewer.js']) {
        const source = fs.readFileSync(path.join(root, 'modules', 'renderer', file), 'utf8');
        assert.doesNotMatch(source, /Mermaid \?\?\?\?|Mermaid render error/);
        assert.doesNotMatch(source, /mermaid-error">[^<]*\$\{error\.message\}/);
    }
});
