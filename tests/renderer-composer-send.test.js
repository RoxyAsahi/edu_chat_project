const test = require('node:test');
const assert = require('assert/strict');
const fs = require('fs/promises');
const path = require('path');
const { JSDOM } = require('jsdom');

function createStore(initialState) {
    const state = initialState;
    return {
        getState: () => state,
        patchState(slice, patch) {
            const currentSlice = state[slice];
            state[slice] = typeof patch === 'function'
                ? patch(currentSlice, state)
                : { ...currentSlice, ...patch };
            return state[slice];
        },
    };
}

async function loadComposerControllerModule() {
    const modulePath = path.resolve(__dirname, '../src/modules/renderer/app/composer/composerController.js');
    let source = await fs.readFile(modulePath, 'utf8');
    source = source.replace(
        /import\s+\{\s*getReaderLocatorLabel\s*\}\s+from\s+['"]\.\.\/reader\/readerUtils\.js['"];\s*/m,
        `const getReaderLocatorLabel = () => '第 1 页';\n`
    );
    source = source.replace(
        /import\s*\{[\s\S]*?buildSelectionContextTemporaryMessages,[\s\S]*?resolveComposerSendAction,\s*\}\s*from\s*['"]\.\/composerUtils\.js['"];\s*/m,
        `
        const normalizeStoredAttachment = (attachment) => {
            if (!attachment || typeof attachment !== 'object') {
                return null;
            }
            return {
                ...attachment,
                name: attachment.name || 'Attachment',
                type: attachment.type || 'application/octet-stream',
                src: attachment.src || attachment.internalPath || '',
                internalPath: attachment.internalPath || attachment.src || '',
                extractedText: attachment.extractedText ?? null,
                imageFrames: Array.isArray(attachment.imageFrames) ? attachment.imageFrames : null,
            };
        };
        const normalizeAttachmentList = (attachments) => Array.isArray(attachments)
            ? attachments.map(normalizeStoredAttachment).filter(Boolean)
            : [];
        const buildAttachmentTransferPayload = (payload = {}) => payload;
        const buildKnowledgeBaseQuery = (message) => String(message?.content || '').trim();
        const buildSelectionContextTemporaryMessages = () => [];
        const resolveComposerAvailabilityState = ({ hasAgentId = false, hasTopicId = false, activeRequestId = null } = {}) => ({
            hasTopic: Boolean(hasAgentId && hasTopicId),
            interrupting: Boolean(activeRequestId),
            disableInput: !(hasAgentId && hasTopicId),
            disableAttachments: !(hasAgentId && hasTopicId),
            disableEmoticons: !(hasAgentId && hasTopicId),
            disableQuickNewTopic: !(hasAgentId && hasTopicId),
            disableSend: !(hasAgentId && hasTopicId) && !activeRequestId,
            shouldClearDragOver: !(hasAgentId && hasTopicId),
        });
        const resolveComposerSendAction = ({
            hasAgentId = false,
            hasTopicId = false,
            activeRequestId = null,
            text = '',
            pendingAttachmentCount = 0,
        } = {}) => {
            if (activeRequestId) return { kind: 'interrupt' };
            if (!hasAgentId || !hasTopicId) return { kind: 'blocked' };
            if (String(text || '').trim() || pendingAttachmentCount > 0) return { kind: 'send' };
            return { kind: 'noop' };
        };
        `
    );
    // Pure helpers without imports of their own load straight from disk.
    source = source.replace(
        /from\s+['"]\.\/studyModeModel\.js['"]/,
        `from '${require('url').pathToFileURL(path.resolve(__dirname, '../src/modules/renderer/app/composer/studyModeModel.js')).href}'`
    );
    source = source.replace(
        /from\s+['"]\.\/requestErrorGuide\.js['"]/,
        `from '${require('url').pathToFileURL(path.resolve(__dirname, '../src/modules/renderer/app/composer/requestErrorGuide.js')).href}'`
    );
    source = source.replace(
        /from\s+['"]\.\/screenshotQuestion\.js['"]/,
        `from '${require('url').pathToFileURL(path.resolve(__dirname, '../src/modules/renderer/app/composer/screenshotQuestion.js')).href}'`
    );
    return import(`data:text/javascript;charset=utf-8,${encodeURIComponent(source)}`);
}

function createComposerHarness(overrides = {}) {
    const dom = new JSDOM(`
        <body>
          <div id="chatInputCard"></div>
          <textarea id="messageInput"></textarea>
          <button id="sendMessageBtn" type="button">send</button>
          <button id="attachFileBtn" type="button">attach</button>
          <button id="emoticonTriggerBtn" type="button">emoji</button>
          <div id="chatModelModeRoot">
            <button id="chatModelModeBtn" type="button" aria-expanded="false">
              <span class="material-symbols-outlined">bolt</span>
              <span id="chatModelModeLabel">快速</span>
            </button>
            <div id="chatModelModeMenu" class="hidden">
              <button type="button" data-chat-model-mode="fast" aria-checked="true">快速</button>
              <button type="button" data-chat-model-mode="thinking" aria-checked="false">思考</button>
            </div>
          </div>
          <button id="composerQuickNewTopicBtn" type="button">topic</button>
          <div id="attachmentPreviewArea"></div>
          <div id="selectionContextPreview"></div>
        </body>
    `, { url: 'http://localhost' });

    const state = {
        session: {
            currentSelectedItem: {
                id: 'agent-1',
                name: 'Agent One',
                avatarUrl: '',
                config: {
                    model: 'agent-model',
                    streamOutput: false,
                },
            },
            currentTopicId: 'topic-1',
            currentChatHistory: [],
        },
        settings: {
            settings: {
                chatEndpoint: 'http://example.com/v1/chat/completions',
                chatApiKey: 'secret',
            },
        },
        composer: {
            pendingAttachments: [],
            pendingSelectionContextRefs: [],
            activeRequestId: null,
            chatModelMode: 'fast',
        },
    };

    return {
        dom,
        state,
        store: createStore(state),
        el: {
            chatInputCard: dom.window.document.getElementById('chatInputCard'),
            messageInput: dom.window.document.getElementById('messageInput'),
            sendMessageBtn: dom.window.document.getElementById('sendMessageBtn'),
            attachFileBtn: dom.window.document.getElementById('attachFileBtn'),
            emoticonTriggerBtn: dom.window.document.getElementById('emoticonTriggerBtn'),
            chatModelModeRoot: dom.window.document.getElementById('chatModelModeRoot'),
            chatModelModeBtn: dom.window.document.getElementById('chatModelModeBtn'),
            chatModelModeLabel: dom.window.document.getElementById('chatModelModeLabel'),
            chatModelModeMenu: dom.window.document.getElementById('chatModelModeMenu'),
            composerQuickNewTopicBtn: dom.window.document.getElementById('composerQuickNewTopicBtn'),
            attachmentPreviewArea: dom.window.document.getElementById('attachmentPreviewArea'),
            selectionContextPreview: dom.window.document.getElementById('selectionContextPreview'),
        },
        ...overrides,
    };
}

function createIdFactory() {
    let count = 0;
    return (prefix) => `${prefix}_${++count}`;
}

function flushMicrotasks() {
    return new Promise((resolve) => setImmediate(resolve));
}

test('composerController shows user and thinking bubbles before persistence, retrieval, and request send', async (t) => {
    const { createComposerController } = await loadComposerControllerModule();
    const harness = createComposerHarness();
    t.after(() => harness.dom.window.close());

    const events = [];
    let releaseFirstPersist;
    const firstPersistGate = new Promise((resolve) => {
        releaseFirstPersist = resolve;
    });
    let persistCount = 0;
    let requestPayload = null;

    const controller = createComposerController({
        store: harness.store,
        el: harness.el,
        chatAPI: {
            async getActiveSystemPrompt() {
                return { success: false, systemPrompt: '' };
            },
            async retrieveKnowledgeBaseContext() {
                events.push('retrieve');
                return {
                    success: true,
                    refs: [{ sourceId: 'doc-1', chunkId: 'chunk-1', snippet: 'source snippet' }],
                    contextText: 'KB context',
                };
            },
            async sendChatRequest(payload) {
                events.push('send');
                requestPayload = payload;
                return {
                    response: {
                        choices: [{ message: { content: '助手回复' } }],
                    },
                };
            },
        },
        ui: {
            updateAttachmentPreview() {},
            showToastNotification() {},
            scrollToBottom(options) {
                events.push(options?.force ? 'scroll:force' : 'scroll');
            },
        },
        windowObj: harness.dom.window,
        documentObj: harness.dom.window.document,
        interruptRequest: async () => ({ success: true }),
        messageRendererApi: {
            async renderMessage(message) {
                events.push(`render:${message.id}`);
            },
            async startStreamingMessage(message) {
                events.push(`start:${message.id}`);
            },
            async finalizeStreamedMessage(messageId) {
                events.push(`finalize:${messageId}`);
            },
        },
        createId: createIdFactory(),
        getCurrentTopic: () => ({
            id: 'topic-1',
            name: 'Topic One',
            knowledgeBaseId: 'kb-1',
        }),
        loadTopics: async () => {},
        loadAgents: async () => {},
        buildTopicContext: () => ({
            agentId: 'agent-1',
            topicId: 'topic-1',
        }),
        persistHistory: async () => {
            events.push('persist');
            persistCount += 1;
            if (persistCount === 1) {
                await firstPersistGate;
            }
        },
        resolveLivePrompt: async () => '',
        autoResizeTextarea: () => {},
        decorateChatMessages: () => {},
        generateFollowUpsForAssistantMessage: async () => [],
        generateTopicTitleForAssistantMessage: async () => '',
        updateCurrentChatHistory: (updater) => {
            harness.state.session.currentChatHistory = updater(harness.state.session.currentChatHistory);
            return harness.state.session.currentChatHistory;
        },
        getCurrentSelectedItem: () => harness.state.session.currentSelectedItem,
        getCurrentTopicId: () => harness.state.session.currentTopicId,
        getCurrentChatHistory: () => harness.state.session.currentChatHistory,
        getGlobalSettings: () => harness.state.settings.settings,
    });

    harness.el.messageInput.value = '解释二次函数';
    const sendPromise = controller.handleSend();
    await flushMicrotasks();

    assert.deepEqual(
        events.slice(0, 5),
        ['render:user_1', 'scroll:force', 'start:assistant_2', 'scroll:force', 'persist']
    );
    assert.equal(events.includes('retrieve'), false);
    assert.equal(events.includes('send'), false);
    assert.equal(harness.state.composer.activeRequestId, 'assistant_2');

    releaseFirstPersist();
    await sendPromise;

    assert.ok(events.indexOf('start:assistant_2') < events.indexOf('retrieve'));
    assert.ok(events.indexOf('retrieve') < events.indexOf('send'));
    assert.equal(requestPayload?.requestId, 'assistant_2');
    assert.equal(requestPayload?.modelConfig?.purpose, 'chat');
    assert.equal(requestPayload?.modelConfig?.fallbackModel, 'agent-model');
    assert.equal(requestPayload?.modelConfig?.model, undefined);
    assert.equal(requestPayload?.context?.chatModelMode, 'fast');
    assert.equal(requestPayload?.context?.modelPurpose, 'chat');
    assert.match(requestPayload?.messages?.[0]?.content || '', /KB context/);
    assert.deepEqual(
        harness.state.session.currentChatHistory.find((message) => message.id === 'assistant_2')?.kbContextRefs,
        [{ sourceId: 'doc-1', chunkId: 'chunk-1', snippet: 'source snippet' }]
    );
});

test('composerController preserves the configured agent model when a different global chat model is configured', async (t) => {
    const { createComposerController } = await loadComposerControllerModule();
    const harness = createComposerHarness();
    t.after(() => harness.dom.window.close());

    harness.state.session.currentSelectedItem.config.model = 'gemini-3.1-flash-lite-preview';
    harness.state.settings.settings.defaultModel = 'glm-5.1';

    let requestPayload = null;
    const controller = createComposerController({
        store: harness.store,
        el: harness.el,
        chatAPI: {
            async getActiveSystemPrompt() {
                return { success: false, systemPrompt: '' };
            },
            async retrieveKnowledgeBaseContext() {
                return { success: true, refs: [], contextText: '' };
            },
            async sendChatRequest(payload) {
                requestPayload = payload;
                return {
                    response: {
                        choices: [{ message: { content: '助手回复' } }],
                    },
                };
            },
        },
        ui: {
            updateAttachmentPreview() {},
            showToastNotification() {},
            scrollToBottom() {},
        },
        windowObj: harness.dom.window,
        documentObj: harness.dom.window.document,
        interruptRequest: async () => ({ success: true }),
        messageRendererApi: {
            async renderMessage() {},
            async startStreamingMessage() {},
            async finalizeStreamedMessage() {},
        },
        createId: createIdFactory(),
        getCurrentTopic: () => ({
            id: 'topic-1',
            name: 'Topic One',
            knowledgeBaseId: 'kb-1',
        }),
        loadTopics: async () => {},
        loadAgents: async () => {},
        buildTopicContext: () => ({
            agentId: 'agent-1',
            topicId: 'topic-1',
        }),
        persistHistory: async () => {},
        resolveLivePrompt: async () => '',
        autoResizeTextarea: () => {},
        decorateChatMessages: () => {},
        generateFollowUpsForAssistantMessage: async () => [],
        generateTopicTitleForAssistantMessage: async () => '',
        updateCurrentChatHistory: (updater) => {
            harness.state.session.currentChatHistory = updater(harness.state.session.currentChatHistory);
            return harness.state.session.currentChatHistory;
        },
        getCurrentSelectedItem: () => harness.state.session.currentSelectedItem,
        getCurrentTopicId: () => harness.state.session.currentTopicId,
        getCurrentChatHistory: () => harness.state.session.currentChatHistory,
        getGlobalSettings: () => harness.state.settings.settings,
    });

    harness.el.messageInput.value = '继续讲解';
    await controller.handleSend();

    assert.equal(requestPayload?.modelConfig?.fallbackModel, 'gemini-3.1-flash-lite-preview');
    assert.equal(requestPayload?.modelConfig?.model, undefined);
});

test('composerController cancels a locally prepared request before model send starts', async (t) => {
    const { createComposerController } = await loadComposerControllerModule();
    const harness = createComposerHarness();
    t.after(() => harness.dom.window.close());

    const events = [];
    let releaseRetrieval;
    let retrievalStarted;
    const retrievalStartedPromise = new Promise((resolve) => {
        retrievalStarted = resolve;
    });
    const retrievalGate = new Promise((resolve) => {
        releaseRetrieval = resolve;
    });
    let sendCalls = 0;

    const controller = createComposerController({
        store: harness.store,
        el: harness.el,
        chatAPI: {
            async getActiveSystemPrompt() {
                return { success: false, systemPrompt: '' };
            },
            async retrieveKnowledgeBaseContext() {
                events.push('retrieve:start');
                retrievalStarted();
                await retrievalGate;
                events.push('retrieve:end');
                return { success: true, refs: [], contextText: '' };
            },
            async sendChatRequest() {
                sendCalls += 1;
                events.push('send');
                return {
                    response: {
                        choices: [{ message: { content: 'should not send' } }],
                    },
                };
            },
        },
        ui: {
            updateAttachmentPreview() {},
            showToastNotification() {},
            scrollToBottom() {},
        },
        windowObj: harness.dom.window,
        documentObj: harness.dom.window.document,
        interruptRequest: async () => {
            events.push('remote-interrupt');
            return { success: true };
        },
        messageRendererApi: {
            async renderMessage() {},
            async startStreamingMessage() {},
            async finalizeStreamedMessage(messageId, finishReason, context, payload) {
                events.push(`finalize:${messageId}:${finishReason}:${payload?.fullResponse || payload?.error || ''}`);
            },
        },
        createId: createIdFactory(),
        getCurrentTopic: () => ({
            id: 'topic-1',
            name: 'Topic One',
            knowledgeBaseId: 'kb-1',
        }),
        loadTopics: async () => {},
        loadAgents: async () => {},
        buildTopicContext: () => ({
            agentId: 'agent-1',
            topicId: 'topic-1',
        }),
        persistHistory: async () => {},
        resolveLivePrompt: async () => '',
        autoResizeTextarea: () => {},
        decorateChatMessages: () => {},
        generateFollowUpsForAssistantMessage: async () => [],
        generateTopicTitleForAssistantMessage: async () => '',
        updateCurrentChatHistory: (updater) => {
            harness.state.session.currentChatHistory = updater(harness.state.session.currentChatHistory);
            return harness.state.session.currentChatHistory;
        },
        getCurrentSelectedItem: () => harness.state.session.currentSelectedItem,
        getCurrentTopicId: () => harness.state.session.currentTopicId,
        getCurrentChatHistory: () => harness.state.session.currentChatHistory,
        getGlobalSettings: () => harness.state.settings.settings,
    });

    harness.el.messageInput.value = '先准备但不要发送';
    const firstSend = controller.handleSend();
    await retrievalStartedPromise;

    await controller.handleSend();
    releaseRetrieval();
    await firstSend;

    assert.equal(sendCalls, 0);
    assert.equal(events.includes('remote-interrupt'), false);
    assert.ok(events.includes('finalize:assistant_2:cancelled_by_user:已取消'));
    assert.equal(harness.state.composer.activeRequestId, null);
});

test('composerController sends thinking mode as thinkingChat purpose', async (t) => {
    const { createComposerController } = await loadComposerControllerModule();
    const harness = createComposerHarness();
    t.after(() => harness.dom.window.close());

    let requestPayload = null;
    const controller = createComposerController({
        store: harness.store,
        el: harness.el,
        chatAPI: {
            async getActiveSystemPrompt() {
                return { success: false, systemPrompt: '' };
            },
            async retrieveKnowledgeBaseContext() {
                return { success: true, refs: [], contextText: '' };
            },
            async sendChatRequest(payload) {
                requestPayload = payload;
                return {
                    response: {
                        choices: [{ message: { content: '更深入的回复' } }],
                    },
                };
            },
        },
        ui: {
            updateAttachmentPreview() {},
            showToastNotification() {},
            scrollToBottom() {},
        },
        windowObj: harness.dom.window,
        documentObj: harness.dom.window.document,
        interruptRequest: async () => ({ success: true }),
        messageRendererApi: {
            async renderMessage() {},
            async startStreamingMessage() {},
            async finalizeStreamedMessage() {},
        },
        createId: createIdFactory(),
        getCurrentTopic: () => ({
            id: 'topic-1',
            name: 'Topic One',
            knowledgeBaseId: '',
        }),
        loadTopics: async () => {},
        loadAgents: async () => {},
        buildTopicContext: () => ({
            agentId: 'agent-1',
            topicId: 'topic-1',
        }),
        persistHistory: async () => {},
        resolveLivePrompt: async () => '',
        autoResizeTextarea: () => {},
        decorateChatMessages: () => {},
        generateFollowUpsForAssistantMessage: async () => [],
        generateTopicTitleForAssistantMessage: async () => '',
        updateCurrentChatHistory: (updater) => {
            harness.state.session.currentChatHistory = updater(harness.state.session.currentChatHistory);
            return harness.state.session.currentChatHistory;
        },
        getCurrentSelectedItem: () => harness.state.session.currentSelectedItem,
        getCurrentTopicId: () => harness.state.session.currentTopicId,
        getCurrentChatHistory: () => harness.state.session.currentChatHistory,
        getGlobalSettings: () => harness.state.settings.settings,
    });

    controller.setChatModelMode('thinking');
    harness.el.messageInput.value = '分析一下这个复杂问题';
    await controller.handleSend();

    assert.equal(harness.state.composer.chatModelMode, 'thinking');
    assert.equal(harness.el.chatModelModeLabel.textContent, '思考');
    assert.equal(requestPayload?.modelConfig?.purpose, 'thinkingChat');
    assert.equal(requestPayload?.modelConfig?.fallbackModel, 'agent-model');
    assert.equal(requestPayload?.modelConfig?.model, undefined);
    assert.equal(requestPayload?.context?.chatModelMode, 'thinking');
    assert.equal(requestPayload?.context?.modelPurpose, 'thinkingChat');
});

test('a request that fails because no model is set up shows a guide card that opens the model settings', async (t) => {
    const { createComposerController } = await loadComposerControllerModule();
    const harness = createComposerHarness();
    t.after(() => harness.dom.window.close());
    const doc = harness.dom.window.document;
    const chatMessages = doc.createElement('div');
    chatMessages.id = 'chatMessages';
    doc.body.appendChild(chatMessages);
    harness.el.chatMessages = chatMessages;

    const toasts = [];
    const opened = [];
    const addBubble = (message) => {
        const item = doc.createElement('div');
        item.className = 'message-item';
        item.dataset.messageId = message.id;
        item.innerHTML = '<div class="md-content"></div>';
        chatMessages.appendChild(item);
    };
    const controller = createComposerController({
        store: harness.store,
        el: harness.el,
        chatAPI: {
            async getActiveSystemPrompt() { return { success: false, systemPrompt: '' }; },
            async retrieveKnowledgeBaseContext() { return { success: true, refs: [], contextText: '' }; },
            async sendChatRequest() {
                return { error: '模型服务地址（endpoint）未配置，请先在设置中配置模型服务。' };
            },
        },
        ui: {
            updateAttachmentPreview() {},
            showToastNotification(message, type) { toasts.push({ message, type }); },
            scrollToBottom() {},
        },
        windowObj: harness.dom.window,
        documentObj: doc,
        interruptRequest: async () => ({ success: true }),
        openSettingsModal: (section, trigger) => opened.push({ section, trigger }),
        messageRendererApi: {
            async renderMessage(message) { addBubble(message); },
            async startStreamingMessage(message) { addBubble(message); },
            async finalizeStreamedMessage() {},
        },
        createId: createIdFactory(),
        getCurrentTopic: () => ({ id: 'topic-1', name: 'Topic One', knowledgeBaseId: '' }),
        buildTopicContext: () => ({ agentId: 'agent-1', topicId: 'topic-1' }),
        updateCurrentChatHistory: (updater) => {
            harness.state.session.currentChatHistory = updater(harness.state.session.currentChatHistory);
            return harness.state.session.currentChatHistory;
        },
        getCurrentSelectedItem: () => harness.state.session.currentSelectedItem,
        getCurrentTopicId: () => harness.state.session.currentTopicId,
        getCurrentChatHistory: () => harness.state.session.currentChatHistory,
        getGlobalSettings: () => harness.state.settings.settings,
    });

    harness.el.messageInput.value = '解释二次函数';
    await controller.handleSend();

    const card = chatMessages.querySelector('.message-item[data-message-id="assistant_2"] .request-error-guide');
    assert.ok(card, 'the failed reply carries a guide card');
    assert.equal(card.dataset.kind, 'no-model');
    assert.match(card.textContent, /还没有接好模型服务/);
    assert.equal(chatMessages.querySelectorAll('.request-error-guide').length, 1);
    // The old toast is still shown.
    assert.ok(toasts.some((toast) => /请求失败/.test(toast.message)));

    card.querySelector('.request-error-guide__action').click();
    assert.equal(opened.length, 1);
    assert.equal(opened[0].section, 'services');
});
