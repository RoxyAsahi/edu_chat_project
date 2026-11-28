const test = require('node:test');
const assert = require('assert/strict');
const path = require('path');
const { pathToFileURL } = require('url');
const { JSDOM } = require('jsdom');

async function loadSettingsControllerModule() {
    const modulePath = path.resolve(__dirname, '../src/modules/renderer/app/settings/settingsController.js');
    return import(`${pathToFileURL(modulePath).href}?test=${Date.now()}${Math.random()}`);
}

function createStore(initialSettings = {}) {
    const state = {
        settings: {
            settings: { ...initialSettings },
            settingsModalSection: 'global',
            promptModule: null,
        },
    };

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

function createDom() {
    return new JSDOM(`
        <body>
          <input id="userNameInput" />
          <input id="defaultModelInput" />
          <input id="thinkingChatDefaultModelInput" />
          <select id="thinkingChatReasoningEffortInput">
            <option value="default">default</option>
            <option value="none">none</option>
            <option value="low">low</option>
            <option value="medium">medium</option>
            <option value="high">high</option>
          </select>
          <input id="followUpDefaultModelInput" />
          <input id="studyToolDefaultModelInput" />
          <input id="topicTitleDefaultModelInput" />
          <input id="studentNameInput" />
          <input id="studyCityInput" />
          <input id="studyGradeInput" />
          <input id="studyLogEnabledInput" type="checkbox" />
          <textarea id="promptVariablesInput"></textarea>
          <input id="chatEndpoint" />
          <input id="chatApiKey" />
          <input id="kbBaseUrl" />
          <input id="kbApiKey" />
          <input id="kbEmbeddingModel" />
          <div id="modelServiceWorkbench">
            <input id="modelServiceProviderSearchInput" />
            <div id="modelServicePresetActions"></div>
            <button id="modelServiceAddProviderBtn" type="button">add-provider</button>
            <div id="modelServiceProviderList"></div>
            <div id="modelServiceProviderDetail"></div>
            <div id="modelServiceModelsPanel"></div>
            <div id="modelServiceDefaultSelectors"></div>
          </div>
          <input id="kbUseRerank" type="checkbox" />
          <input id="kbRerankModel" />
          <input id="kbTopK" />
          <input id="kbCandidateTopK" />
          <input id="kbScoreThreshold" />
          <input id="enableRenderingPromptInput" type="checkbox" />
          <input id="enableEmoticonPromptInput" type="checkbox" />
          <input id="enableAgentBubbleTheme" type="checkbox" />
          <textarea id="agentBubbleThemePrompt"></textarea>
          <textarea id="agentBubbleThemeResolvedPreview"></textarea>
          <div id="agentBubbleThemePreviewMeta"></div>
          <div id="agentBubbleThemePersistStatus"></div>
          <textarea id="renderingPromptInput"></textarea>
          <textarea id="emoticonPromptInput"></textarea>
          <textarea id="dailyNoteGuideInput"></textarea>
          <textarea id="followUpPromptTemplateInput"></textarea>
          <input id="enableTopicTitleGenerationInput" type="checkbox" />
          <textarea id="topicTitlePromptTemplateInput"></textarea>
          <div id="promptSegmentPreview"></div>
          <textarea id="finalSystemPromptPreview"></textarea>
          <div id="finalSystemPromptPreviewMeta"></div>
          <button id="refreshFinalSystemPromptPreviewBtn" type="button">preview</button>
          <input id="enableWideChatLayout" type="checkbox" />
          <input type="radio" name="themeMode" value="light" />
          <input type="radio" name="themeMode" value="dark" />
          <input type="radio" name="themeMode" value="system" checked />
          <button id="globalSettingsBtn" type="button">global-settings</button>
          <button id="currentAgentSettingsBtn" type="button">agent-settings</button>
          <button id="saveGlobalSettingsBtn" type="button">save</button>
          <div id="workspaceOverviewPage"></div>
          <div id="workspaceSubjectPage" class="hidden"></div>
          <div id="manualNotesLibraryPage" class="hidden"></div>
          <div id="settingsModal" class="hidden"></div>
          <div id="settingsModalBackdrop"></div>
          <div id="settingsModalTitle"></div>

          <div id="settingsModalSubtitle"></div>
          <button id="settingsModalCloseBtn" type="button">close</button>
          <div id="settingsModalFooter"></div>
          <button id="settingsNavServicesBtn" type="button" data-settings-section-button="services">services</button>
          <button id="settingsNavDefaultModelBtn" type="button" data-settings-section-button="default-model">default-model</button>
          <button id="settingsNavRetrievalBtn" type="button" data-settings-section-button="retrieval">retrieval</button>
          <button id="settingsNavProfileBtn" type="button" data-settings-section-button="profile">profile</button>
          <button id="settingsNavPromptsBtn" type="button" data-settings-section-button="prompts">prompts</button>
          <button id="settingsNavEmoticonsBtn" type="button" data-settings-section-button="emoticons">emoticons</button>
          <button id="settingsNavAiMemoryBtn" type="button" data-settings-section-button="ai-memory">ai-memory</button>
          <button id="settingsNavAssistBtn" type="button" data-settings-section-button="assist">assist</button>
          <button id="settingsNavPromptAdvancedBtn" type="button" data-settings-section-button="prompt-advanced">prompt-advanced</button>
          <section id="settingsModalSectionServices"></section>
          <section id="settingsModalSectionDefaultModel" class="hidden"></section>
          <section id="settingsModalSectionRetrieval" class="hidden"></section>
          <section id="settingsModalSectionProfile" class="hidden"></section>
          <section id="settingsModalSectionPrompts" class="hidden"></section>
          <section id="settingsModalSectionEmoticons" class="hidden"></section>
          <section id="settingsModalSectionAiMemory" class="hidden"></section>
          <section id="settingsModalSectionAssist" class="hidden"></section>
          <section id="settingsModalSectionPromptAdvanced" class="hidden"></section>
          <section id="settingsModalSectionKnowledgeBase" class="hidden"></section>
          <div id="subjectSettingsPanel" class="hidden" aria-hidden="true">
            <div id="subjectSettingsPanelBackdrop"></div>
            <section id="subjectSettingsPanelDialog">
              <button id="subjectSettingsPanelCloseBtn" type="button" data-subject-settings-close><span>close-subject-settings</span></button>
            </section>
          </div>
          <div id="modal-container"></div>

          <input id="editingAgentId" />
          <input id="agentNameInput" />
          <div id="agentCardEmojiPickerRoot">
            <button id="agentCardEmojiPickerBtn" type="button" aria-expanded="false">emoji</button>
            <span id="agentCardEmojiPreview"></span>
            <button id="agentCardEmojiClearBtn" type="button">clear</button>
            <div id="agentCardEmojiPickerPopover" class="hidden" aria-hidden="true">
              <div id="agentCardEmojiPicker"></div>
            </div>
            <input id="agentCardEmojiInput" />
          </div>
          <img id="agentAvatarPreview" />
          <input id="agentAvatarInput" type="file" />
          <input id="agentModel" />

          <button id="saveAgentSettingsBtn" type="button">save-agent</button>
          <div id="selectAgentPromptForSettings"></div>
          <div id="agentSettingsContainer"></div>
        </body>
    `, { url: 'http://localhost' });
}

function createElementMap(documentObj) {
    return {
        userNameInput: documentObj.getElementById('userNameInput'),
        defaultModelInput: documentObj.getElementById('defaultModelInput'),
        thinkingChatDefaultModelInput: documentObj.getElementById('thinkingChatDefaultModelInput'),
        thinkingChatReasoningEffortInput: documentObj.getElementById('thinkingChatReasoningEffortInput'),
        followUpDefaultModelInput: documentObj.getElementById('followUpDefaultModelInput'),
        studyToolDefaultModelInput: documentObj.getElementById('studyToolDefaultModelInput'),
        topicTitleDefaultModelInput: documentObj.getElementById('topicTitleDefaultModelInput'),
        studentNameInput: documentObj.getElementById('studentNameInput'),
        studyCityInput: documentObj.getElementById('studyCityInput'),
        studyGradeInput: documentObj.getElementById('studyGradeInput'),
        studyLogEnabledInput: documentObj.getElementById('studyLogEnabledInput'),
        promptVariablesInput: documentObj.getElementById('promptVariablesInput'),
        chatEndpoint: documentObj.getElementById('chatEndpoint'),
        chatApiKey: documentObj.getElementById('chatApiKey'),
        kbBaseUrl: documentObj.getElementById('kbBaseUrl'),
        kbApiKey: documentObj.getElementById('kbApiKey'),
        kbEmbeddingModel: documentObj.getElementById('kbEmbeddingModel'),
        modelServiceWorkbench: documentObj.getElementById('modelServiceWorkbench'),
        modelServiceProviderSearchInput: documentObj.getElementById('modelServiceProviderSearchInput'),
        modelServicePresetActions: documentObj.getElementById('modelServicePresetActions'),
        modelServiceAddProviderBtn: documentObj.getElementById('modelServiceAddProviderBtn'),
        modelServiceProviderList: documentObj.getElementById('modelServiceProviderList'),
        modelServiceProviderDetail: documentObj.getElementById('modelServiceProviderDetail'),
        modelServiceModelsPanel: documentObj.getElementById('modelServiceModelsPanel'),
        modelServiceDefaultSelectors: documentObj.getElementById('modelServiceDefaultSelectors'),
        kbUseRerank: documentObj.getElementById('kbUseRerank'),
        kbRerankModel: documentObj.getElementById('kbRerankModel'),
        kbTopK: documentObj.getElementById('kbTopK'),
        kbCandidateTopK: documentObj.getElementById('kbCandidateTopK'),
        kbScoreThreshold: documentObj.getElementById('kbScoreThreshold'),
        enableRenderingPromptInput: documentObj.getElementById('enableRenderingPromptInput'),
        enableEmoticonPromptInput: documentObj.getElementById('enableEmoticonPromptInput'),
        enableAgentBubbleTheme: documentObj.getElementById('enableAgentBubbleTheme'),
        agentBubbleThemePrompt: documentObj.getElementById('agentBubbleThemePrompt'),
        agentBubbleThemeResolvedPreview: documentObj.getElementById('agentBubbleThemeResolvedPreview'),
        agentBubbleThemePreviewMeta: documentObj.getElementById('agentBubbleThemePreviewMeta'),
        agentBubbleThemePersistStatus: documentObj.getElementById('agentBubbleThemePersistStatus'),
        renderingPromptInput: documentObj.getElementById('renderingPromptInput'),
        emoticonPromptInput: documentObj.getElementById('emoticonPromptInput'),
        dailyNoteGuideInput: documentObj.getElementById('dailyNoteGuideInput'),
        followUpPromptTemplateInput: documentObj.getElementById('followUpPromptTemplateInput'),
        enableTopicTitleGenerationInput: documentObj.getElementById('enableTopicTitleGenerationInput'),
        topicTitlePromptTemplateInput: documentObj.getElementById('topicTitlePromptTemplateInput'),
        promptSegmentPreview: documentObj.getElementById('promptSegmentPreview'),
        finalSystemPromptPreview: documentObj.getElementById('finalSystemPromptPreview'),
        finalSystemPromptPreviewMeta: documentObj.getElementById('finalSystemPromptPreviewMeta'),
        refreshFinalSystemPromptPreviewBtn: documentObj.getElementById('refreshFinalSystemPromptPreviewBtn'),
        enableWideChatLayout: documentObj.getElementById('enableWideChatLayout'),
        saveGlobalSettingsBtn: documentObj.getElementById('saveGlobalSettingsBtn'),
        currentAgentSettingsBtn: documentObj.getElementById('currentAgentSettingsBtn'),
        globalSettingsBtn: documentObj.getElementById('globalSettingsBtn'),
        settingsModalCloseBtn: documentObj.getElementById('settingsModalCloseBtn'),
        settingsModalBackdrop: documentObj.getElementById('settingsModalBackdrop'),
        settingsNavButtons: documentObj.querySelectorAll('[data-settings-section-button]'),
        themeToggleBtn: null,
        workspaceOverviewPage: documentObj.getElementById('workspaceOverviewPage'),
        workspaceSubjectPage: documentObj.getElementById('workspaceSubjectPage'),
        manualNotesLibraryPage: documentObj.getElementById('manualNotesLibraryPage'),
        settingsModal: documentObj.getElementById('settingsModal'),
        settingsModalSectionServices: documentObj.getElementById('settingsModalSectionServices'),
        settingsModalSectionDefaultModel: documentObj.getElementById('settingsModalSectionDefaultModel'),
        settingsModalSectionRetrieval: documentObj.getElementById('settingsModalSectionRetrieval'),
        settingsModalSectionProfile: documentObj.getElementById('settingsModalSectionProfile'),
        settingsModalSectionPrompts: documentObj.getElementById('settingsModalSectionPrompts'),
        settingsModalSectionEmoticons: documentObj.getElementById('settingsModalSectionEmoticons'),
        settingsModalSectionAiMemory: documentObj.getElementById('settingsModalSectionAiMemory'),
        settingsModalSectionAssist: documentObj.getElementById('settingsModalSectionAssist'),
        settingsModalSectionPromptAdvanced: documentObj.getElementById('settingsModalSectionPromptAdvanced'),
        settingsModalSectionGlobal: null,
        settingsModalSectionKnowledgeBase: documentObj.getElementById('settingsModalSectionKnowledgeBase'),
        subjectSettingsPanel: documentObj.getElementById('subjectSettingsPanel'),
        subjectSettingsPanelBackdrop: documentObj.getElementById('subjectSettingsPanelBackdrop'),
        subjectSettingsPanelDialog: documentObj.getElementById('subjectSettingsPanelDialog'),
        subjectSettingsPanelCloseBtn: documentObj.getElementById('subjectSettingsPanelCloseBtn'),
        settingsModalTitle: documentObj.getElementById('settingsModalTitle'),

        settingsModalSubtitle: documentObj.getElementById('settingsModalSubtitle'),
        settingsModalFooter: documentObj.getElementById('settingsModalFooter'),
        editingAgentId: documentObj.getElementById('editingAgentId'),
        agentNameInput: documentObj.getElementById('agentNameInput'),
        agentCardEmojiInput: documentObj.getElementById('agentCardEmojiInput'),
        agentCardEmojiPickerRoot: documentObj.getElementById('agentCardEmojiPickerRoot'),
        agentCardEmojiPickerBtn: documentObj.getElementById('agentCardEmojiPickerBtn'),
        agentCardEmojiPreview: documentObj.getElementById('agentCardEmojiPreview'),
        agentCardEmojiClearBtn: documentObj.getElementById('agentCardEmojiClearBtn'),
        agentCardEmojiPickerPopover: documentObj.getElementById('agentCardEmojiPickerPopover'),
        agentCardEmojiPicker: documentObj.getElementById('agentCardEmojiPicker'),
        agentAvatarPreview: documentObj.getElementById('agentAvatarPreview'),
        agentAvatarInput: documentObj.getElementById('agentAvatarInput'),
        agentModel: documentObj.getElementById('agentModel'),

        saveAgentSettingsBtn: documentObj.getElementById('saveAgentSettingsBtn'),
        selectAgentPromptForSettings: documentObj.getElementById('selectAgentPromptForSettings'),
        agentSettingsContainer: documentObj.getElementById('agentSettingsContainer'),
    };
}

async function flushAsyncWork() {
    await new Promise((resolve) => setTimeout(resolve, 0));
}

function dispatchDomEvent(node, dom, type) {
    node.dispatchEvent(new dom.window.Event(type, { bubbles: true }));
}

function setFieldValue(node, value, dom, eventType = 'input') {
    node.value = value;
    dispatchDomEvent(node, dom, eventType);
}

test('current subject settings button opens the standalone subject panel', async (t) => {
    const { createSettingsController } = await loadSettingsControllerModule();
    const dom = createDom();
    const previousWindow = global.window;
    const previousDocument = global.document;
    const previousHTMLElement = global.HTMLElement;
    global.window = dom.window;
    global.document = dom.window.document;
    global.HTMLElement = dom.window.HTMLElement;
    t.after(() => {
        global.window = previousWindow;
        global.document = previousDocument;
        global.HTMLElement = previousHTMLElement;
        dom.window.close();
    });

    const documentObj = dom.window.document;
    const el = createElementMap(documentObj);
    const controller = createSettingsController({
        store: createStore(),
        el,
        chatAPI: {
            setThemeMode() {},
        },
        ui: {
            showToastNotification() {},
        },
        windowObj: dom.window,
        documentObj,
        getCurrentSelectedItem: () => ({ id: 'agent-1', name: '数学' }),
    });

    controller.bindEvents();
    el.currentAgentSettingsBtn.click();

    assert.equal(el.subjectSettingsPanel.classList.contains('hidden'), false);
    assert.equal(el.subjectSettingsPanel.getAttribute('aria-hidden'), 'false');
    assert.equal(documentObj.body.classList.contains('subject-settings-panel-open'), true);
    assert.equal(el.subjectSettingsPanel.classList.contains('subject-settings-panel--anchored'), false);
    assert.equal(el.subjectSettingsPanelDialog.getAttribute('style'), null);
    assert.equal(el.agentSettingsContainer.classList.contains('hidden'), false);
    assert.equal(el.selectAgentPromptForSettings.classList.contains('hidden'), true);

    el.subjectSettingsPanelCloseBtn.click();

    assert.equal(el.subjectSettingsPanel.classList.contains('hidden'), true);
    assert.equal(el.subjectSettingsPanel.getAttribute('aria-hidden'), 'true');
});

test('standalone subject panel closes from nested close action targets', async (t) => {
    const { createSettingsController } = await loadSettingsControllerModule();
    const dom = createDom();
    const previousWindow = global.window;
    const previousDocument = global.document;
    const previousHTMLElement = global.HTMLElement;
    global.window = dom.window;
    global.document = dom.window.document;
    global.HTMLElement = dom.window.HTMLElement;
    t.after(() => {
        global.window = previousWindow;
        global.document = previousDocument;
        global.HTMLElement = previousHTMLElement;
        dom.window.close();
    });
    const documentObj = dom.window.document;
    const el = createElementMap(documentObj);

    const controller = createSettingsController({
        store: createStore(),
        el,
        windowObj: dom.window,
        documentObj,
        chatAPI: {
            setThemeMode() {},
        },
        ui: {
            showToastNotification() {},
        },
        getCurrentSelectedItem: () => ({ id: 'agent-1', name: '数学' }),
    });

    controller.bindEvents();
    el.currentAgentSettingsBtn.click();
    assert.equal(el.subjectSettingsPanel.classList.contains('hidden'), false);

    el.subjectSettingsPanelCloseBtn.querySelector('span').click();

    assert.equal(el.subjectSettingsPanel.classList.contains('hidden'), true);
    assert.equal(el.subjectSettingsPanel.getAttribute('aria-hidden'), 'true');
});

test('standalone subject panel closes when pointerdown lands inside the close button bounds', async (t) => {
    const { createSettingsController } = await loadSettingsControllerModule();
    const dom = createDom();
    const previousWindow = global.window;
    const previousDocument = global.document;
    const previousHTMLElement = global.HTMLElement;
    global.window = dom.window;
    global.document = dom.window.document;
    global.HTMLElement = dom.window.HTMLElement;
    t.after(() => {
        global.window = previousWindow;
        global.document = previousDocument;
        global.HTMLElement = previousHTMLElement;
        dom.window.close();
    });
    const documentObj = dom.window.document;
    const el = createElementMap(documentObj);

    const controller = createSettingsController({
        store: createStore(),
        el,
        chatAPI: {
            setThemeMode() {},
        },
        ui: {
            showToastNotification() {},
        },
        windowObj: dom.window,
        documentObj,
        getCurrentSelectedItem: () => ({ id: 'agent-1', name: '数学' }),
    });

    controller.bindEvents();
    el.currentAgentSettingsBtn.click();
    assert.equal(el.subjectSettingsPanel.classList.contains('hidden'), false);

    el.subjectSettingsPanelCloseBtn.getBoundingClientRect = () => ({
        left: 20,
        top: 30,
        right: 52,
        bottom: 62,
        width: 32,
        height: 32,
        x: 20,
        y: 30,
        toJSON() {
            return this;
        },
    });
    el.subjectSettingsPanelBackdrop.dispatchEvent(new dom.window.MouseEvent('pointerdown', {
        bubbles: true,
        cancelable: true,
        clientX: 36,
        clientY: 46,
    }));

    assert.equal(el.subjectSettingsPanel.classList.contains('hidden'), true);
    assert.equal(el.subjectSettingsPanel.getAttribute('aria-hidden'), 'true');
});

test('current subject settings button warns when no subject is selected', async (t) => {
    const { createSettingsController } = await loadSettingsControllerModule();
    const dom = createDom();
    const previousWindow = global.window;
    const previousDocument = global.document;
    const previousHTMLElement = global.HTMLElement;
    global.window = dom.window;
    global.document = dom.window.document;
    global.HTMLElement = dom.window.HTMLElement;
    t.after(() => {
        global.window = previousWindow;
        global.document = previousDocument;
        global.HTMLElement = previousHTMLElement;
        dom.window.close();
    });

    const toasts = [];
    const documentObj = dom.window.document;
    const el = createElementMap(documentObj);
    const controller = createSettingsController({
        store: createStore(),
        el,
        chatAPI: {
            setThemeMode() {},
        },
        ui: {
            showToastNotification(message, type) {
                toasts.push({ message, type });
            },
        },
        windowObj: dom.window,
        documentObj,
        getCurrentSelectedItem: () => ({ id: null }),
    });

    controller.bindEvents();
    el.currentAgentSettingsBtn.click();

    assert.equal(el.subjectSettingsPanel.classList.contains('hidden'), true);
    assert.deepEqual(toasts, [{ message: '请先选择一个学科。', type: 'warning' }]);
});

test('subject card emoji picker syncs selection, clearing, and save payload', async (t) => {
    const { createSettingsController } = await loadSettingsControllerModule();
    const dom = createDom();
    const previousWindow = global.window;
    const previousDocument = global.document;
    const previousHTMLElement = global.HTMLElement;
    global.window = dom.window;
    global.document = dom.window.document;
    global.HTMLElement = dom.window.HTMLElement;
    t.after(() => {
        global.window = previousWindow;
        global.document = previousDocument;
        global.HTMLElement = previousHTMLElement;
        dom.window.close();
    });

    const documentObj = dom.window.document;
    const el = createElementMap(documentObj);
    const configureCalls = [];
    dom.window.UniStudyEmojiPicker = {
        configure(picker, options) {
            configureCalls.push({ picker, options });
        },
    };

    const savedPatches = [];
    const controller = createSettingsController({
        store: createStore(),
        el,
        chatAPI: {
            saveAgentConfig(agentId, patch) {
                savedPatches.push({ agentId, patch });
                return Promise.resolve({ success: true });
            },
            setThemeMode() {},
        },
        ui: {
            showToastNotification() {},
        },
        windowObj: dom.window,
        documentObj,
        getCurrentSelectedItem: () => ({ id: 'agent-1', name: '数学' }),
        resolvePromptText: async () => 'Prompt text',
        reloadSelectedAgent: async () => {},
    });

    el.agentNameInput.value = '数学';
    el.agentModel.value = 'qwen-plus';
    controller.bindEvents();

    assert.equal(el.agentCardEmojiPreview.textContent, '📐');
    assert.equal(el.agentCardEmojiClearBtn.classList.contains('hidden'), true);

    el.agentCardEmojiPickerBtn.click();
    await flushAsyncWork();

    assert.equal(el.agentCardEmojiPickerPopover.classList.contains('hidden'), false);
    assert.equal(el.agentCardEmojiPickerPopover.getAttribute('aria-hidden'), 'false');
    assert.equal(el.agentCardEmojiPickerBtn.getAttribute('aria-expanded'), 'true');
    assert.equal(configureCalls.length, 1);

    el.agentCardEmojiPicker.dispatchEvent(new dom.window.CustomEvent('emoji-click', {
        bubbles: true,
        detail: { unicode: '🧪' },
    }));

    assert.equal(el.agentCardEmojiInput.value, '🧪');
    assert.equal(el.agentCardEmojiPreview.textContent, '🧪');
    assert.equal(el.agentCardEmojiClearBtn.classList.contains('hidden'), false);
    assert.equal(el.agentCardEmojiPickerPopover.classList.contains('hidden'), true);

    await controller.saveAgentSettings();

    assert.deepEqual(savedPatches.at(-1), {
        agentId: 'agent-1',
        patch: {
            name: '数学',
            model: 'qwen-plus',
            cardEmoji: '🧪',
            promptMode: 'original',
            originalSystemPrompt: 'Prompt text',
            systemPrompt: 'Prompt text',
        },
    });

    el.agentCardEmojiClearBtn.click();
    assert.equal(el.agentCardEmojiInput.value, '');
    assert.equal(el.agentCardEmojiPreview.textContent, '📐');
    assert.equal(el.agentCardEmojiClearBtn.classList.contains('hidden'), true);

    await controller.saveAgentSettings();

    assert.equal(savedPatches.at(-1).patch.cardEmoji, '');
});

test('subject card emoji picker waits for the bundled custom element before configuring', async (t) => {
    const { createSettingsController } = await loadSettingsControllerModule();
    const dom = createDom();
    const previousWindow = global.window;
    const previousDocument = global.document;
    const previousHTMLElement = global.HTMLElement;
    global.window = dom.window;
    global.document = dom.window.document;
    global.HTMLElement = dom.window.HTMLElement;
    t.after(() => {
        global.window = previousWindow;
        global.document = previousDocument;
        global.HTMLElement = previousHTMLElement;
        dom.window.close();
    });

    const documentObj = dom.window.document;
    const el = createElementMap(documentObj);
    let resolveWhenDefined;
    const whenDefinedPromise = new Promise((resolve) => {
        resolveWhenDefined = resolve;
    });
    dom.window.customElements.whenDefined = () => whenDefinedPromise;

    const configureCalls = [];
    const controller = createSettingsController({
        store: createStore(),
        el,
        chatAPI: {
            saveAgentConfig() {
                return Promise.resolve({ success: true });
            },
            setThemeMode() {},
        },
        ui: {
            showToastNotification() {},
        },
        windowObj: dom.window,
        documentObj,
        getCurrentSelectedItem: () => ({ id: 'agent-1', name: '英语' }),
        resolvePromptText: async () => '',
        reloadSelectedAgent: async () => {},
    });

    el.agentNameInput.value = '英语';
    controller.bindEvents();
    el.agentCardEmojiPickerBtn.click();
    await flushAsyncWork();

    assert.equal(configureCalls.length, 0);
    assert.equal(el.agentCardEmojiPickerPopover.classList.contains('hidden'), true);

    dom.window.UniStudyEmojiPicker = {
        configure(picker, options) {
            configureCalls.push({ picker, options });
        },
    };
    resolveWhenDefined();
    await flushAsyncWork();
    await flushAsyncWork();

    assert.equal(configureCalls.length, 1);
    assert.equal(el.agentCardEmojiPickerPopover.classList.contains('hidden'), false);
    assert.equal(el.agentCardEmojiPreview.textContent, '🔤');
});

async function addModelThroughWorkbench(el, dom, modelId, modelName = modelId) {
    const addButton = el.modelServiceModelsPanel.querySelector('[data-model-service-action="add-model"]');
    assert.ok(addButton, 'expected add-model button to be rendered');
    addButton.click();
    await flushAsyncWork();

    let idInput = dom.window.document.querySelector('[data-model-service-popup="model-editor"] [data-model-service-popup-field="draft.id"]');
    assert.ok(idInput, 'expected model id field to be rendered');
    setFieldValue(idInput, modelId, dom);
    await flushAsyncWork();

    let nameInput = dom.window.document.querySelector('[data-model-service-popup="model-editor"] [data-model-service-popup-field="draft.name"]');
    assert.ok(nameInput, 'expected model name field to be rendered');
    setFieldValue(nameInput, modelName, dom);
    await flushAsyncWork();

    const saveButton = dom.window.document.querySelector('[data-model-service-popup="model-editor"] [data-model-service-popup-action="save-model-editor"]');
    assert.ok(saveButton, 'expected model editor save button to be rendered');
    saveButton.click();
    await flushAsyncWork();
}

async function selectDefaultModel(el, dom, taskKey, modelId) {
    const selector = el.modelServiceDefaultSelectors.querySelector(`[data-model-service-default="${taskKey}"]`);
    assert.ok(selector, `expected selector for ${taskKey}`);
    const option = Array.from(selector.options).find((entry) => entry.value.endsWith(`::${modelId}`));
    assert.ok(option, `expected option for ${taskKey}:${modelId}`);
    selector.value = option.value;
    dispatchDomEvent(selector, dom, 'change');
    await flushAsyncWork();
}

test('settingsController loads native toolbox settings, previews placeholders, and saves bubble theme prompt', async (t) => {
    const { createSettingsController } = await loadSettingsControllerModule();
    const dom = createDom();
    const previousWindow = global.window;
    const previousDocument = global.document;
    const previousHTMLElement = global.HTMLElement;
    global.window = dom.window;
    global.document = dom.window.document;
    global.HTMLElement = dom.window.HTMLElement;
    t.after(() => {
        global.window = previousWindow;
        global.document = previousDocument;
        global.HTMLElement = previousHTMLElement;
        dom.window.close();
    });

    let savedPatch = null;
    let savedThemeMode = null;
    let reloadCount = 0;
    const bubblePreviewCalls = [];
    const finalPreviewCalls = [];
    const toasts = [];
    const store = createStore({
        currentThemeMode: 'system',
    });
    const documentObj = dom.window.document;
    const el = createElementMap(documentObj);

    const controller = createSettingsController({
        store,
        el,
        chatAPI: {
            async loadSettings() {
                return {
                    userName: 'Alice',
                    defaultModel: 'chat-default-model',
                    thinkingChatDefaultModel: 'thinking-chat-default-model',
                    thinkingChatReasoningEffort: 'medium',
                    followUpDefaultModel: 'follow-up-default-model',
                    studyToolDefaultModel: 'study-tool-default-model',
                    topicTitleDefaultModel: 'topic-title-default-model',
                    kbUseRerank: true,
                    kbTopK: 6,
                    kbCandidateTopK: 20,
                    kbScoreThreshold: 0.25,
                    enableEmoticonPrompt: false,
                    emoticonPrompt: 'emoticon prompt with {{GeneralEmoticonPath}}',
                    renderingPrompt: 'rendering prompt',
                    dailyNoteGuide: 'daily guide',
                    followUpPromptTemplate: 'follow-up template with {{CHAT_HISTORY}}',
                    enableTopicTitleGeneration: false,
                    topicTitlePromptTemplate: 'title template with {{CHAT_HISTORY}}',
                    enableAgentBubbleTheme: false,
                    agentBubbleThemePrompt: 'Custom bubble prompt: {{RenderingGuide}}',
                    enableWideChatLayout: true,
                    currentThemeMode: 'dark',
                };
            },
            async saveSettings(patch) {
                savedPatch = patch;
                return {
                    success: true,
                    settings: { ...patch },
                    persistenceCheck: {
                        fieldChecks: {},
                        agentBubbleThemePromptMatched: true,
                        enableAgentBubbleThemeMatched: true,
                    },
                };
            },
            async previewAgentBubbleThemePrompt(payload) {
                bubblePreviewCalls.push(payload);
                return {
                    enabled: payload.enabled,
                    willInject: true,
                    resolvedPrompt: `PREVIEW::${payload.prompt
                        .replace('{{RenderingGuide}}', 'DIV_RENDER')
                        .replace('{{UserName}}', 'Alice')
                        .replace('{{AgentName}}', payload.context?.agentName || 'Agent One')}`,
                    unresolvedTokens: [],
                    substitutions: {
                        RenderingGuide: 'DIV_RENDER',
                        UserName: 'Alice',
                    },
                    variableSources: {
                        RenderingGuide: 'builtin',
                        UserName: 'settings',
                    },
                };
            },
            async previewFinalSystemPrompt(payload) {
                finalPreviewCalls.push(payload);
                const renderingText = payload.settings?.enableRenderingPrompt === false
                    ? ''
                    : (payload.settings?.renderingPrompt || 'default rendering');
                const emoticonText = payload.settings?.enableEmoticonPrompt === false
                    ? ''
                    : (payload.settings?.emoticonPrompt || 'default emoticon prompt');
                const dailyText = payload.settings?.studyLogPolicy?.enabled === false
                    ? ''
                    : (payload.settings?.dailyNoteGuide || 'default daily note guide');
                const bubbleText = payload.settings?.enableAgentBubbleTheme === true
                    ? (payload.settings?.agentBubbleThemePrompt || 'Output formatting requirement: {{RenderingGuide}}')
                    : '';
                return {
                    success: true,
                    preview: {
                        agentName: payload.context?.agentName || 'Agent One',
                        topicName: payload.context?.topicName || 'Topic One',
                        hasBasePrompt: true,
                        basePrompt: payload.systemPrompt || 'Base prompt',
                        finalSystemPrompt: [
                            payload.systemPrompt || 'Base prompt',
                            renderingText && `RENDER::${renderingText}`,
                            emoticonText && `EMOTICON::${emoticonText.replace('{{GeneralEmoticonPath}}', '/表情包')}`,
                            dailyText && `DAILY::${dailyText}`,
                            bubbleText && `BUBBLE::${bubbleText.replace('{{RenderingGuide}}', 'DIV_RENDER')}`,
                        ].filter(Boolean).join('\n'),
                        unresolvedTokens: [],
                        substitutions: {},
                        variableSources: {},
                        segments: {
                            rendering: {
                                enabled: payload.settings?.enableRenderingPrompt !== false,
                                source: payload.settings?.renderingPrompt ? 'custom' : 'default',
                                referencedInBasePrompt: true,
                                rawPrompt: renderingText,
                                resolvedPrompt: renderingText,
                            },
                            emoticonPrompt: {
                                enabled: payload.settings?.enableEmoticonPrompt !== false,
                                available: true,
                                packCount: 1,
                                source: payload.settings?.emoticonPrompt ? 'custom' : 'default',
                                referencedInBasePrompt: true,
                                rawPrompt: emoticonText,
                                resolvedPrompt: emoticonText.replace('{{GeneralEmoticonPath}}', '/表情包'),
                            },
                            dailyNote: {
                                enabled: payload.settings?.studyLogPolicy?.enabled !== false,
                                source: payload.settings?.dailyNoteGuide ? 'custom' : 'default',
                                referencedInBasePrompt: true,
                                appended: false,
                                skippedBecausePromptAlreadyContainsProtocol: true,
                                rawPrompt: dailyText,
                                resolvedPrompt: dailyText,
                            },
                            bubbleTheme: {
                                enabled: payload.settings?.enableAgentBubbleTheme === true,
                                source: payload.settings?.agentBubbleThemePrompt ? 'custom' : 'default',
                                appended: payload.settings?.enableAgentBubbleTheme === true,
                                rawPrompt: bubbleText,
                                resolvedPrompt: bubbleText.replace('{{RenderingGuide}}', 'DIV_RENDER'),
                            },
                        },
                    },
                };
            },
            setThemeMode(mode) {
                savedThemeMode = mode;
            },
        },
        ui: {
            showToastNotification(message, type) {
                toasts.push({ message, type });
            },
        },
        windowObj: {
            setTimeout: dom.window.setTimeout.bind(dom.window),
            clearTimeout: dom.window.clearTimeout.bind(dom.window),
            emoticonManager: {
                reload() {
                    reloadCount += 1;
                },
            },
        },
        documentObj,
        messageRendererApi: {
            setUserAvatar() {},
            setUserAvatarColor() {},
        },
        syncLayoutSettings() {},
        getBubbleThemePreviewContext: () => ({
            agentId: 'agent-1',
            agentName: 'Agent One',
            topicId: 'topic-1',
            topicName: 'Topic One',
            model: 'qwen3.5-plus',
        }),
    });

    await controller.loadSettings();
    await flushAsyncWork();
    controller.bindEvents();

    assert.equal(el.agentBubbleThemePrompt.value, 'Custom bubble prompt: {{RenderingGuide}}');
    assert.equal(el.agentBubbleThemePrompt.readOnly, true);
    assert.equal(el.agentBubbleThemePrompt.classList.contains('settings-textarea--readonly'), true);
    assert.equal(el.agentBubbleThemeResolvedPreview.value, '');
    assert.equal(el.agentBubbleThemePreviewMeta.textContent, '当前关闭，不会注入到 system 提示词。');
    assert.equal(el.defaultModelInput.value, 'chat-default-model');
    assert.equal(el.thinkingChatDefaultModelInput.value, 'thinking-chat-default-model');
    assert.equal(el.thinkingChatReasoningEffortInput.value, 'medium');
    assert.equal(el.followUpDefaultModelInput.value, 'follow-up-default-model');
    assert.equal(el.studyToolDefaultModelInput.value, 'study-tool-default-model');
    assert.equal(el.topicTitleDefaultModelInput.value, 'topic-title-default-model');
    assert.match(
        el.modelServiceDefaultSelectors.querySelector('[data-model-service-default="chat"]')?.value || '',
        /::chat-default-model$/
    );
    assert.match(
        el.modelServiceDefaultSelectors.querySelector('[data-model-service-default="thinkingChat"]')?.value || '',
        /::thinking-chat-default-model$/
    );
    assert.equal(
        el.modelServiceDefaultSelectors.querySelector('[data-model-service-default="chatFallback"]')?.value || '',
        ''
    );
    assert.match(
        el.modelServiceDefaultSelectors.querySelector('[data-model-service-default="followUp"]')?.value || '',
        /::follow-up-default-model$/
    );
    assert.match(
        el.modelServiceDefaultSelectors.querySelector('[data-model-service-default="studyTool"]')?.value || '',
        /::study-tool-default-model$/
    );
    assert.match(
        el.modelServiceDefaultSelectors.querySelector('[data-model-service-default="topicTitle"]')?.value || '',
        /::topic-title-default-model$/
    );
    assert.equal(
        el.modelServiceDefaultSelectors.querySelector('[data-model-service-default="sourceGuide"]')?.value || '',
        ''
    );
    assert.equal(
        el.modelServiceDefaultSelectors.querySelector('[data-model-service-default="imageTranscription"]')?.value || '',
        ''
    );
    assert.equal(el.modelServiceProviderDetail.querySelector('[data-model-service-provider-field="name"]'), null);
    assert.equal(el.modelServiceProviderDetail.querySelector('[data-model-service-check-model]'), null);
    assert.equal(el.modelServiceProviderDetail.querySelector('.model-service-preview-item'), null);
    assert.equal(el.modelServiceModelsPanel.querySelector('[data-model-service-health-timeout]'), null);
    assert.equal(el.modelServiceModelsPanel.querySelector('[data-model-service-model-field="id"]'), null);
    assert.equal(el.renderingPromptInput.value, 'rendering prompt');
    assert.equal(el.emoticonPromptInput.value, 'emoticon prompt with {{GeneralEmoticonPath}}');
    assert.equal(el.emoticonPromptInput.readOnly, true);
    assert.equal(el.emoticonPromptInput.classList.contains('settings-textarea--readonly'), true);
    assert.equal(el.dailyNoteGuideInput.value, 'daily guide');
    assert.equal(el.followUpPromptTemplateInput.value, 'follow-up template with {{CHAT_HISTORY}}');
    assert.equal(el.enableTopicTitleGenerationInput.checked, false);
    assert.equal(el.topicTitlePromptTemplateInput.value, 'title template with {{CHAT_HISTORY}}');
    assert.equal(el.topicTitlePromptTemplateInput.readOnly, true);
    assert.equal(el.topicTitlePromptTemplateInput.classList.contains('settings-textarea--readonly'), true);
    assert.match(el.finalSystemPromptPreview.value, /RENDER::rendering prompt/);
    assert.match(el.promptSegmentPreview.textContent, /表情包提示/);
    el.modelServiceAddProviderBtn.click();
    await flushAsyncWork();
    assert.ok(documentObj.querySelector('[data-model-service-popup="provider-editor"]'));
    documentObj.querySelector('[data-model-service-popup-close]')?.click();
    await flushAsyncWork();
    el.modelServiceProviderDetail.querySelector('[data-model-service-action="check-provider"]')?.click();
    await flushAsyncWork();
    assert.ok(documentObj.querySelector('[data-model-service-popup="check-provider"]'));
    documentObj.querySelector('[data-model-service-popup-close]')?.click();
    await flushAsyncWork();

    el.enableAgentBubbleTheme.checked = true;
    el.enableAgentBubbleTheme.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
    el.enableEmoticonPromptInput.checked = true;
    el.enableEmoticonPromptInput.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
    el.enableTopicTitleGenerationInput.checked = true;
    el.enableTopicTitleGenerationInput.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
    await flushAsyncWork();
    assert.equal(el.agentBubbleThemePrompt.readOnly, false);
    assert.equal(el.agentBubbleThemePrompt.classList.contains('settings-textarea--readonly'), false);
    assert.equal(el.emoticonPromptInput.readOnly, false);
    assert.equal(el.emoticonPromptInput.classList.contains('settings-textarea--readonly'), false);
    assert.equal(el.agentBubbleThemeResolvedPreview.value, 'PREVIEW::Custom bubble prompt: DIV_RENDER');
    assert.equal(el.agentBubbleThemePreviewMeta.textContent, '这里显示的是主进程实际会追加到 system 消息中的最终文本。');
    assert.equal(el.topicTitlePromptTemplateInput.readOnly, false);
    assert.equal(el.topicTitlePromptTemplateInput.classList.contains('settings-textarea--readonly'), false);

    el.agentBubbleThemePrompt.value = 'Editable prompt: {{RenderingGuide}}';
    el.agentBubbleThemePrompt.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    el.emoticonPromptInput.value = 'Editable emoticon prompt: {{GeneralEmoticonPath}}';
    el.emoticonPromptInput.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    await addModelThroughWorkbench(el, dom, 'updated-chat-default-model', 'Updated Chat Default Model');
    await addModelThroughWorkbench(el, dom, 'updated-thinking-chat-model', 'Updated Thinking Chat Model');
    await addModelThroughWorkbench(el, dom, 'updated-fallback-model', 'Updated Fallback Model');
    await addModelThroughWorkbench(el, dom, 'updated-follow-up-model', 'Updated Follow-up Model');
    await addModelThroughWorkbench(el, dom, 'updated-study-tool-model', 'Updated Study Tool Model');
    await addModelThroughWorkbench(el, dom, 'updated-topic-title-model', 'Updated Topic Title Model');
    await addModelThroughWorkbench(el, dom, 'updated-source-guide-model', 'Updated Source Guide Model');
    await addModelThroughWorkbench(el, dom, 'updated-vision-model', 'Updated Vision Model');
    await selectDefaultModel(el, dom, 'chat', 'updated-chat-default-model');
    await selectDefaultModel(el, dom, 'thinkingChat', 'updated-thinking-chat-model');
    await selectDefaultModel(el, dom, 'chatFallback', 'updated-chat-default-model');
    assert.match(
        el.modelServiceDefaultSelectors
            .querySelector('[data-model-service-default="chatFallback"]')
            ?.closest('.model-service-default-row')
            ?.textContent || '',
        /当前与默认聊天模型相同/
    );
    await selectDefaultModel(el, dom, 'chatFallback', 'updated-fallback-model');
    await selectDefaultModel(el, dom, 'followUp', 'updated-follow-up-model');
    await selectDefaultModel(el, dom, 'studyTool', 'updated-study-tool-model');
    await selectDefaultModel(el, dom, 'topicTitle', 'updated-topic-title-model');
    await selectDefaultModel(el, dom, 'sourceGuide', 'updated-source-guide-model');
    await selectDefaultModel(el, dom, 'imageTranscription', 'updated-vision-model');
    assert.equal(el.defaultModelInput.value, 'updated-chat-default-model');
    assert.equal(el.thinkingChatDefaultModelInput.value, 'updated-thinking-chat-model');
    el.thinkingChatReasoningEffortInput.value = 'high';
    el.thinkingChatReasoningEffortInput.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
    assert.equal(el.followUpDefaultModelInput.value, 'updated-follow-up-model');
    assert.equal(el.studyToolDefaultModelInput.value, 'updated-study-tool-model');
    assert.equal(el.topicTitleDefaultModelInput.value, 'updated-topic-title-model');
    el.renderingPromptInput.value = 'native rendering text';
    el.emoticonPromptInput.value = 'native emoticon prompt: {{GeneralEmoticonPath}}';
    el.emoticonPromptInput.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    el.dailyNoteGuideInput.value = 'native daily guide';
    el.followUpPromptTemplateInput.value = 'native follow-up template';
    el.followUpPromptTemplateInput.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    el.topicTitlePromptTemplateInput.value = 'native topic title template';
    el.topicTitlePromptTemplateInput.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    el.refreshFinalSystemPromptPreviewBtn.click();
    await flushAsyncWork();
    assert.match(el.finalSystemPromptPreview.value, /BUBBLE::Editable prompt: DIV_RENDER/);
    assert.match(el.finalSystemPromptPreview.value, /EMOTICON::native emoticon prompt: \/表情包/);
    assert.match(el.finalSystemPromptPreviewMeta.textContent, /智能体：Agent One/);

    documentObj.querySelector('input[name="themeMode"][value="dark"]').checked = true;
    await controller.saveGlobalSettings();
    await flushAsyncWork();

    assert.ok(savedPatch);
    assert.equal(savedPatch.defaultModel, 'updated-chat-default-model');
    assert.equal(savedPatch.thinkingChatDefaultModel, 'updated-thinking-chat-model');
    assert.equal(savedPatch.thinkingChatReasoningEffort, 'high');
    assert.equal(savedPatch.followUpDefaultModel, 'updated-follow-up-model');
    assert.equal(savedPatch.studyToolDefaultModel, 'updated-study-tool-model');
    assert.equal(savedPatch.topicTitleDefaultModel, 'updated-topic-title-model');
    assert.equal(savedPatch.guideModel, 'updated-source-guide-model');
    assert.equal(savedPatch.imageTranscriptionModel, 'updated-vision-model');
    assert.equal(savedPatch.modelService.defaults.chat.modelId, 'updated-chat-default-model');
    assert.equal(savedPatch.modelService.defaults.thinkingChat.modelId, 'updated-thinking-chat-model');
    assert.equal(savedPatch.modelService.defaults.chatFallback.modelId, 'updated-fallback-model');
    assert.equal(savedPatch.modelService.defaults.followUp.modelId, 'updated-follow-up-model');
    assert.equal(savedPatch.modelService.defaults.studyTool.modelId, 'updated-study-tool-model');
    assert.equal(savedPatch.modelService.defaults.topicTitle.modelId, 'updated-topic-title-model');
    assert.equal(savedPatch.modelService.defaults.sourceGuide.modelId, 'updated-source-guide-model');
    assert.equal(savedPatch.modelService.defaults.imageTranscription.modelId, 'updated-vision-model');
    assert.ok(savedPatch.modelService.providers[0].models.some((model) => model.id === 'updated-chat-default-model'));
    assert.ok(savedPatch.modelService.providers[0].models.some((model) => model.id === 'updated-thinking-chat-model'));
    assert.ok(savedPatch.modelService.providers[0].models.some((model) => model.id === 'updated-fallback-model'));
    assert.ok(savedPatch.modelService.providers[0].models.some((model) => model.id === 'updated-follow-up-model'));
    assert.ok(savedPatch.modelService.providers[0].models.some((model) => model.id === 'updated-study-tool-model'));
    assert.ok(savedPatch.modelService.providers[0].models.some((model) => model.id === 'updated-topic-title-model'));
    assert.ok(savedPatch.modelService.providers[0].models.some((model) => model.id === 'updated-source-guide-model'));
    assert.ok(savedPatch.modelService.providers[0].models.some((model) => model.id === 'updated-vision-model' && model.capabilities.vision === true));
    assert.equal(savedPatch.enableEmoticonPrompt, true);
    assert.equal(savedPatch.enableAgentBubbleTheme, true);
    assert.equal(savedPatch.agentBubbleThemePrompt, 'Editable prompt: {{RenderingGuide}}');
    assert.equal(savedPatch.renderingPrompt, 'native rendering text');
    assert.equal(savedPatch.emoticonPrompt, 'native emoticon prompt: {{GeneralEmoticonPath}}');
    assert.equal(savedPatch.dailyNoteGuide, 'native daily guide');
    assert.equal(savedPatch.followUpPromptTemplate, 'native follow-up template');
    assert.equal(savedPatch.enableTopicTitleGeneration, true);
    assert.equal(savedPatch.topicTitlePromptTemplate, 'native topic title template');
    assert.equal(savedThemeMode, 'dark');
    assert.ok(reloadCount >= 1);
    assert.equal(el.agentBubbleThemeResolvedPreview.value, 'PREVIEW::Editable prompt: DIV_RENDER');
    assert.equal(el.agentBubbleThemePersistStatus.textContent, '已验证：提示词配置已写入 settings.json。');
    assert.ok(bubblePreviewCalls.length >= 2);
    assert.equal(bubblePreviewCalls.at(-1).context.agentName, 'Agent One');
    assert.ok(finalPreviewCalls.length >= 2);
    assert.equal(finalPreviewCalls.at(-1).context.agentName, 'Agent One');
    assert.deepEqual(toasts, [
        { message: '全局设置已保存。', type: 'success' },
    ]);
});

test('settingsController shows the default follow-up template in the UI but saves an empty raw value when left untouched', async (t) => {
    const { createSettingsController } = await loadSettingsControllerModule();
    const dom = createDom();
    const previousWindow = global.window;
    const previousDocument = global.document;
    const previousHTMLElement = global.HTMLElement;
    global.window = dom.window;
    global.document = dom.window.document;
    global.HTMLElement = dom.window.HTMLElement;
    t.after(() => {
        global.window = previousWindow;
        global.document = previousDocument;
        global.HTMLElement = previousHTMLElement;
        dom.window.close();
    });

    let savedPatch = null;
    const documentObj = dom.window.document;
    const el = createElementMap(documentObj);
    const store = createStore({
        currentThemeMode: 'system',
    });

    const controller = createSettingsController({
        store,
        el,
        chatAPI: {
            async loadSettings() {
                return {
                    kbUseRerank: true,
                    kbTopK: 6,
                    kbCandidateTopK: 20,
                    kbScoreThreshold: 0.25,
                    enableEmoticonPrompt: true,
                    enableTopicTitleGeneration: true,
                    currentThemeMode: 'system',
                    enableAgentBubbleTheme: false,
                };
            },
            async saveSettings(patch) {
                savedPatch = patch;
                return {
                    success: true,
                    settings: { ...patch },
                    persistenceCheck: {
                        agentBubbleThemePromptMatched: true,
                        enableAgentBubbleThemeMatched: true,
                        mismatchedFields: [],
                    },
                };
            },
            async previewAgentBubbleThemePrompt() {
                return {
                    enabled: false,
                    willInject: false,
                    resolvedPrompt: '',
                    unresolvedTokens: [],
                    substitutions: {},
                    variableSources: {},
                };
            },
            async previewFinalSystemPrompt() {
                return {
                    success: true,
                    preview: {
                        agentName: '',
                        topicName: '',
                        hasBasePrompt: false,
                        basePrompt: '',
                        finalSystemPrompt: '',
                        unresolvedTokens: [],
                        substitutions: {},
                        variableSources: {},
                        segments: {
                            rendering: { enabled: true, source: 'default', referencedInBasePrompt: false, rawPrompt: '', resolvedPrompt: '' },
                            emoticonPrompt: { enabled: true, available: true, packCount: 1, source: 'default', referencedInBasePrompt: false, rawPrompt: '', resolvedPrompt: '' },
                            dailyNote: { enabled: true, source: 'default', referencedInBasePrompt: false, appended: false, skippedBecausePromptAlreadyContainsProtocol: false, rawPrompt: '', resolvedPrompt: '' },
                            bubbleTheme: { enabled: false, source: 'default', appended: false, rawPrompt: '', resolvedPrompt: '' },
                        },
                    },
                };
            },
            setThemeMode() {},
        },
        ui: {
            showToastNotification() {},
        },
        windowObj: dom.window,
        documentObj,
        messageRendererApi: {
            setUserAvatar() {},
            setUserAvatarColor() {},
        },
        syncLayoutSettings() {},
    });

    await controller.loadSettings();
    await flushAsyncWork();

    assert.match(el.followUpPromptTemplateInput.value, /{{CHAT_HISTORY}}/);
    assert.match(el.emoticonPromptInput.value, /{{GeneralEmoticonPath}}/);
    assert.equal(el.emoticonPromptInput.dataset.usingDefaultPrompt, 'true');
    assert.equal(el.followUpPromptTemplateInput.dataset.usingDefaultPrompt, 'true');
    assert.match(el.topicTitlePromptTemplateInput.value, /{{MESSAGES:END:2}}/);
    assert.equal(el.topicTitlePromptTemplateInput.dataset.usingDefaultPrompt, 'true');

    await controller.saveGlobalSettings({ showToastOnSuccess: false });

    assert.ok(savedPatch);
    assert.equal(savedPatch.emoticonPrompt, '');
    assert.equal(savedPatch.followUpPromptTemplate, '');
    assert.equal(savedPatch.topicTitlePromptTemplate, '');
});

test('settingsController bootstraps the built-in AI&P test preset into model service UI from direct chat fields', async (t) => {
    const { createSettingsController } = await loadSettingsControllerModule();
    const dom = createDom();
    const previousWindow = global.window;
    const previousDocument = global.document;
    const previousHTMLElement = global.HTMLElement;
    global.window = dom.window;
    global.document = dom.window.document;
    global.HTMLElement = dom.window.HTMLElement;
    t.after(() => {
        global.window = previousWindow;
        global.document = previousDocument;
        global.HTMLElement = previousHTMLElement;
        dom.window.close();
    });

    const documentObj = dom.window.document;
    const el = createElementMap(documentObj);
    const store = createStore({
        currentThemeMode: 'system',
    });

    const controller = createSettingsController({
        store,
        el,
        chatAPI: {
            async loadSettings() {
                return {
                    chatEndpoint: 'https://api.uniquest.top/v1/chat/completions',
                    chatApiKey: 'test-key-from-settings',
                    defaultModel: 'glm-5.1',
                    thinkingChatDefaultModel: 'Qwen/Qwen3.5-397B-A17B',
                    studyToolDefaultModel: 'glm-5.1',
                    guideModel: 'Qwen/Qwen3.5-35B-A3B',
                    imageTranscriptionModel: 'Qwen/Qwen3.5-35B-A3B',
                    kbUseRerank: true,
                    kbTopK: 6,
                    kbCandidateTopK: 20,
                    kbScoreThreshold: 0.25,
                    enableEmoticonPrompt: true,
                    enableTopicTitleGeneration: true,
                    enableAgentBubbleTheme: false,
                    currentThemeMode: 'system',
                };
            },
            async previewAgentBubbleThemePrompt() {
                return {
                    enabled: false,
                    willInject: false,
                    resolvedPrompt: '',
                    unresolvedTokens: [],
                    substitutions: {},
                    variableSources: {},
                };
            },
            async previewFinalSystemPrompt() {
                return {
                    success: true,
                    preview: {
                        agentName: '',
                        topicName: '',
                        hasBasePrompt: false,
                        basePrompt: '',
                        finalSystemPrompt: '',
                        unresolvedTokens: [],
                        substitutions: {},
                        variableSources: {},
                        segments: {
                            rendering: { enabled: true, source: 'default', referencedInBasePrompt: false, rawPrompt: '', resolvedPrompt: '' },
                            emoticonPrompt: { enabled: true, available: true, packCount: 1, source: 'default', referencedInBasePrompt: false, rawPrompt: '', resolvedPrompt: '' },
                            dailyNote: { enabled: true, source: 'default', referencedInBasePrompt: false, appended: false, skippedBecausePromptAlreadyContainsProtocol: false, rawPrompt: '', resolvedPrompt: '' },
                            bubbleTheme: { enabled: false, source: 'default', appended: false, rawPrompt: '', resolvedPrompt: '' },
                        },
                    },
                };
            },
            setThemeMode() {},
        },
        ui: {
            showToastNotification() {},
        },
        windowObj: dom.window,
        documentObj,
        messageRendererApi: {
            setUserAvatar() {},
            setUserAvatarColor() {},
        },
        syncLayoutSettings() {},
    });

    await controller.loadSettings();
    await flushAsyncWork();

    assert.equal(el.defaultModelInput.value, 'glm-5.1');
    assert.equal(el.thinkingChatDefaultModelInput.value, 'Qwen/Qwen3.5-397B-A17B');
    assert.equal(el.chatApiKey.value, 'test-key-from-settings');
    assert.match(el.modelServiceProviderList.textContent, /AI&P创新实践项目测试专用预设/);
    assert.match(el.modelServiceProviderList.textContent, /竞赛测试专用/);
    assert.match(el.modelServiceProviderDetail.textContent, /AI&P创新实践项目测试专用预设/);
    assert.match(el.modelServiceProviderDetail.textContent, /用于评委快速验证项目聊天与检索能力/);
    assert.match(el.modelServiceModelsPanel.textContent, /Qwen\/Qwen3\.6-27B/);
    assert.match(el.modelServiceModelsPanel.textContent, /Pro\/moonshotai\/Kimi-K2\.6/);
    assert.match(el.modelServiceModelsPanel.textContent, /Qwen\/Qwen3-VL-Embedding-8B/);
    assert.match(el.modelServiceModelsPanel.textContent, /Qwen\/Qwen3-VL-Reranker-8B/);
    assert.match(el.modelServiceModelsPanel.textContent, /Qwen\/Qwen3\.5-397B-A17B/);
    assert.match(el.modelServiceModelsPanel.textContent, /Qwen\/Qwen3\.5-122B-A10B/);
    assert.match(el.modelServiceModelsPanel.textContent, /deepseek-ai\/DeepSeek-V4-Flash/);
    assert.match(el.modelServiceModelsPanel.textContent, /glm-5\.1/);
    assert.match(
        el.modelServiceDefaultSelectors.querySelector('[data-model-service-default="chat"]')?.value || '',
        /::glm-5\.1$/
    );
    assert.match(
        el.modelServiceDefaultSelectors.querySelector('[data-model-service-default="thinkingChat"]')?.value || '',
        /::Qwen\/Qwen3\.5-397B-A17B$/
    );
    assert.match(
        el.modelServiceDefaultSelectors.querySelector('[data-model-service-default="chatFallback"]')?.value || '',
        /::Pro\/moonshotai\/Kimi-K2\.6$/
    );
    assert.match(
        el.modelServiceDefaultSelectors.querySelector('[data-model-service-default="followUp"]')?.value || '',
        /::Qwen\/Qwen3\.5-122B-A10B$/
    );
    assert.match(
        el.modelServiceDefaultSelectors.querySelector('[data-model-service-default="sourceGuide"]')?.value || '',
        /::Qwen\/Qwen3\.5-35B-A3B$/
    );
    assert.match(
        el.modelServiceDefaultSelectors.querySelector('[data-model-service-default="imageTranscription"]')?.value || '',
        /::Qwen\/Qwen3\.5-35B-A3B$/
    );
});

test('settingsController preserves a complete configured AI&P preset from main settings', async (t) => {
    const { createSettingsController } = await loadSettingsControllerModule();
    const dom = createDom();
    const previousWindow = global.window;
    const previousDocument = global.document;
    const previousHTMLElement = global.HTMLElement;
    global.window = dom.window;
    global.document = dom.window.document;
    global.HTMLElement = dom.window.HTMLElement;
    t.after(() => {
        global.window = previousWindow;
        global.document = previousDocument;
        global.HTMLElement = previousHTMLElement;
        dom.window.close();
    });

    const documentObj = dom.window.document;
    const el = createElementMap(documentObj);
    const store = createStore({
        currentThemeMode: 'system',
    });

    const controller = createSettingsController({
        store,
        el,
        chatAPI: {
            async loadSettings() {
                return {
                    chatEndpoint: 'https://proxy.example.com/openai/v1/chat/completions',
                    chatApiKey: 'json-config-key',
                    defaultModel: 'review-chat',
                    thinkingChatDefaultModel: 'review-chat',
                    kbEmbeddingModel: 'review-embedding',
                    kbRerankModel: 'review-rerank',
                    kbUseRerank: true,
                    currentThemeMode: 'system',
                    modelService: {
                        version: 1,
                        providers: [
                            {
                                id: 'aip-test-provider',
                                presetId: 'aip-innovation-practice-test',
                                name: 'Contest Review Proxy',
                                protocol: 'openai-compatible',
                                enabled: true,
                                apiBaseUrl: 'https://proxy.example.com/openai',
                                apiKeys: ['json-config-key'],
                                extraHeaders: {},
                                models: [
                                    {
                                        id: 'review-chat',
                                        name: 'Review Chat',
                                        group: 'chat',
                                        capabilities: { chat: true, embedding: false, rerank: false, vision: true, reasoning: true },
                                        enabled: true,
                                        source: 'manual',
                                    },
                                    {
                                        id: 'review-embedding',
                                        name: 'Review Embedding',
                                        group: 'embedding',
                                        capabilities: { chat: false, embedding: true, rerank: false, vision: false, reasoning: false },
                                        enabled: true,
                                        source: 'manual',
                                    },
                                    {
                                        id: 'review-rerank',
                                        name: 'Review Rerank',
                                        group: 'rerank',
                                        capabilities: { chat: false, embedding: false, rerank: true, vision: false, reasoning: false },
                                        enabled: true,
                                        source: 'manual',
                                    },
                                ],
                            },
                        ],
                        defaults: {
                            chat: { providerId: 'aip-test-provider', modelId: 'review-chat' },
                            thinkingChat: { providerId: 'aip-test-provider', modelId: 'review-chat' },
                            chatFallback: { providerId: 'aip-test-provider', modelId: 'review-chat' },
                            followUp: { providerId: 'aip-test-provider', modelId: 'review-chat' },
                            studyTool: { providerId: 'aip-test-provider', modelId: 'review-chat' },
                            topicTitle: { providerId: 'aip-test-provider', modelId: 'review-chat' },
                            sourceGuide: { providerId: 'aip-test-provider', modelId: 'review-chat' },
                            imageTranscription: { providerId: 'aip-test-provider', modelId: 'review-chat' },
                            embedding: { providerId: 'aip-test-provider', modelId: 'review-embedding' },
                            rerank: { providerId: 'aip-test-provider', modelId: 'review-rerank' },
                        },
                    },
                };
            },
            async previewAgentBubbleThemePrompt() {
                return {
                    enabled: false,
                    willInject: false,
                    resolvedPrompt: '',
                    unresolvedTokens: [],
                    substitutions: {},
                    variableSources: {},
                };
            },
            async previewFinalSystemPrompt() {
                return { success: true, preview: { segments: {} } };
            },
            setThemeMode() {},
        },
        ui: {
            showToastNotification() {},
        },
        windowObj: dom.window,
        documentObj,
        messageRendererApi: {
            setUserAvatar() {},
            setUserAvatarColor() {},
        },
        syncLayoutSettings() {},
    });

    await controller.loadSettings();
    await flushAsyncWork();

    assert.equal(el.chatApiKey.value, 'json-config-key');
    assert.match(el.modelServiceProviderDetail.textContent, /Contest Review Proxy/);
    assert.match(el.modelServiceModelsPanel.textContent, /review-chat/);
    assert.match(el.modelServiceModelsPanel.textContent, /review-embedding/);
    assert.doesNotMatch(el.modelServiceModelsPanel.textContent, /glm-5\.1/);
});

test('settingsController lets the global settings navigation switch between modal sections', async (t) => {
    const { createSettingsController } = await loadSettingsControllerModule();
    const dom = createDom();
    const previousWindow = global.window;
    const previousDocument = global.document;
    const previousHTMLElement = global.HTMLElement;
    global.window = dom.window;
    global.document = dom.window.document;
    global.HTMLElement = dom.window.HTMLElement;
    t.after(() => {
        global.window = previousWindow;
        global.document = previousDocument;
        global.HTMLElement = previousHTMLElement;
        dom.window.close();
    });

    const documentObj = dom.window.document;
    const store = createStore();
    const el = createElementMap(documentObj);
    const controller = createSettingsController({
        store,
        el,
        chatAPI: {},
        ui: {
            showToastNotification() {},
        },
        windowObj: dom.window,
        documentObj,
    });

    controller.bindEvents();

    el.globalSettingsBtn.click();
    assert.equal(store.getState().settings.settingsModalSection, 'profile');
    assert.equal(el.settingsModal.classList.contains('hidden'), false);
    assert.equal(el.settingsModalTitle.textContent, '通用设置');

    const servicesNavButton = documentObj.getElementById('settingsNavServicesBtn');
    servicesNavButton.click();

    assert.equal(store.getState().settings.settingsModalSection, 'services');
    assert.equal(el.settingsModalSectionServices.classList.contains('hidden'), false);
    assert.equal(el.settingsModalSectionProfile.classList.contains('hidden'), true);
    assert.equal(servicesNavButton.classList.contains('settings-modal__nav-button--active'), true);
    assert.equal(servicesNavButton.getAttribute('aria-current'), 'page');
    assert.equal(el.settingsModalTitle.textContent, '模型服务');

    const aiMemoryNavButton = documentObj.getElementById('settingsNavAiMemoryBtn');
    aiMemoryNavButton.click();

    assert.equal(store.getState().settings.settingsModalSection, 'ai-memory');
    assert.equal(el.settingsModalSectionAiMemory.classList.contains('hidden'), false);
    assert.equal(el.settingsModalSectionServices.classList.contains('hidden'), true);
    assert.equal(el.settingsModalTitle.textContent, '学习与记忆');
});

test('settingsController saves agent settings without retired compatibility fields', async (t) => {
    const { createSettingsController } = await loadSettingsControllerModule();
    const dom = createDom();
    const previousWindow = global.window;
    const previousDocument = global.document;
    const previousHTMLElement = global.HTMLElement;
    global.window = dom.window;
    global.document = dom.window.document;
    global.HTMLElement = dom.window.HTMLElement;
    t.after(() => {
        global.window = previousWindow;
        global.document = previousDocument;
        global.HTMLElement = previousHTMLElement;
        dom.window.close();
    });

    let savedAgentPatch = null;
    let reloadAgentId = null;
    const documentObj = dom.window.document;
    const store = createStore();
    const el = createElementMap(documentObj);

    el.agentNameInput.value = 'Nova Agent';
    el.agentCardEmojiInput.value = '📐📚extra';
    el.agentModel.value = 'qwen3.5-plus';

    const controller = createSettingsController({
        store,
        el,
        chatAPI: {
            async saveAgentConfig(agentId, patch) {
                savedAgentPatch = { agentId, patch };
                return { success: true };
            },
            async saveAvatar() {
                return { success: true };
            },
        },
        ui: {
            showToastNotification() {},
        },
        windowObj: dom.window,
        documentObj,
        resolvePromptText: async () => 'Prompt text',
        getCurrentSelectedItem: () => ({ id: 'agent-42', name: 'Nova Agent' }),
        reloadSelectedAgent: async (agentId) => {
            reloadAgentId = agentId;
        },
    });

    await controller.saveAgentSettings();

    assert.deepEqual(savedAgentPatch, {
        agentId: 'agent-42',
        patch: {
            name: 'Nova Agent',
            model: 'qwen3.5-plus',
            cardEmoji: '📐📚',
            promptMode: 'original',
            originalSystemPrompt: 'Prompt text',
            systemPrompt: 'Prompt text',
        },
    });
    assert.equal(reloadAgentId, 'agent-42');

    el.agentCardEmojiInput.value = '   ';
    await controller.saveAgentSettings();
    assert.equal(savedAgentPatch.patch.cardEmoji, '');
});
