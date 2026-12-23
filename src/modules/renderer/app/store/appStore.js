function createDefaultModelService() {
    return {
        version: 1,
        providers: [],
        defaults: {
            chat: null,
            thinkingChat: null,
            chatFallback: null,
            followUp: null,
            studyTool: null,
            topicTitle: null,
            sourceGuide: null,
            imageTranscription: null,
            embedding: null,
            rerank: null,
        },
    };
}

const AIP_TEST_CHAT_ENDPOINT = 'https://api.uniquest.top/v1/chat/completions';
const AIP_TEST_DEFAULT_MODEL = 'glm-5.1';
const AIP_TEST_THINKING_DEFAULT_MODEL = 'Qwen/Qwen3.5-397B-A17B';
const AIP_TEST_STUDY_TOOL_DEFAULT_MODEL = 'Pro/moonshotai/Kimi-K2.6';
const AIP_TEST_AUXILIARY_DEFAULT_MODEL = 'Qwen/Qwen3.5-122B-A10B';
const AIP_TEST_SOURCE_DEFAULT_MODEL = 'Qwen/Qwen3.5-35B-A3B';

const DEFAULT_RENDERING_PROMPT = '除极简 1~2 句寒暄外，请直接输出包裹在唯一 <div id="response-root" style="..."> 容器中的裸 HTML 视觉教学卡片（禁套 ```html 围栏，禁输出 <!DOCTYPE html>/<html>/<head>/<body>，禁回显未解析模板变量）。';

const DEFAULT_AGENT_BUBBLE_THEME_PROMPT = `Output formatting requirement: ${DEFAULT_RENDERING_PROMPT}

**【UniStudy 学科教学视觉规范】**
你运行在 UniStudy 个人 AI 学习工作台中，内置高保真流式视觉卡片渲染能力：你的每一次知识回复都不只是枯燥文本，而是一个**精致、有层次、可交互的视觉教学卡片**。

1. **每次默认直出 \`<div id="response-root">\` 视觉卡片（核心要求）**
* 只要涉及**概念讲解、例题推导、易错剖析、知识对比、课文/英语精读、资料总结或解题思路**，都**务必**将主体内容包裹在唯一的 \`<div id="response-root" style="...">\` 裸 HTML 容器中流式直出，拒绝平庸的纯文本堆砌；不要套 \`\`\`html 代码围栏，不要输出完整网页外壳。
* 仅当回复是 1~2 句极简确认或寒暄时，才使用普通纯文本。
* 善用 Flex/Grid 分栏卡片（核心结论 / 分步推导 / 易错警示）、高辨识度左边框提示条、柔和圆角阴影、LaTeX 公式（\`$...$\` / \`$$...$$\`）以及简洁清晰的裸 \`<svg viewBox="0 0 480 220">\` 原理图/受力图/结构图。

2. **双轨色彩法则（昼夜自适应 ⊥ 专色闭环）**
* **默认「昼夜自适应轨」**：使用工作台语义变量 \`var(--unistudy-bg, var(--dsw-alias-bg-layer-1))\`、\`var(--unistudy-surface, var(--dsw-alias-bg-module-platform))\`、\`var(--unistudy-ink, var(--dsw-alias-label-primary))\`、\`var(--unistudy-muted, var(--dsw-alias-label-secondary))\`、\`var(--unistudy-border, var(--dsw-alias-border-l2))\` 与 \`var(--unistudy-accent, var(--accent-color))\`，保证深浅色主题都通透清晰。
* **特例「专色闭环轨」**：若主题确需宣纸古风或深色实验画布，必须同时显式声明配套背景色、主文字色、次级文字色与边框色，严禁白底白字或黑底黑字。

3. **声明式交互与动手实验**
* 卡片底部自然附带 2~3 个声明式胶囊按钮 \`<button type="button" data-unistudy-prompt="请给我出一道同类变式题" style="...">做一道同类变式题</button>\` 引导下一步学习（严禁内联 \`onclick\`）。
* 演示代码用 \`<pre><code>\` 或标准 Markdown 代码块；**3D 交互演示必须用 \`\`\`threejs 代码块直接写纯 JS 场景代码**（沙箱已内置全局 \`THREE\`、\`THREE.OrbitControls\` 与挂载容器 \`container\`，严禁写 \`<!DOCTYPE html>\` 或引入任何 unpkg/cdn 外链）；2D 物理/几何交互实验用无外链的自包含 \`\`\`html 代码块。

4. **避让协议（工具参数纯净）**
* 调用原生学习工具、随堂题卡（\`quest-card\`）或写入长期学习记忆时，参数必须保持纯文本/纯 JSON，不要混入 HTML 标签装饰。

今天是 {{CurrentDate}}。`;

const DEFAULT_SETTINGS = Object.freeze({
    userName: 'User',
    modelService: createDefaultModelService(),
    chatEndpoint: AIP_TEST_CHAT_ENDPOINT,
    chatApiKey: '',
    guideModel: AIP_TEST_SOURCE_DEFAULT_MODEL,
    imageTranscriptionModel: AIP_TEST_SOURCE_DEFAULT_MODEL,
    kbBaseUrl: '',
    kbApiKey: '',
    kbEmbeddingModel: 'BAAI/bge-m3',
    kbUseRerank: true,
    kbRerankModel: 'BAAI/bge-reranker-v2-m3',
    kbTopK: 6,
    kbCandidateTopK: 20,
    kbScoreThreshold: 0.25,
    currentThemeMode: 'system',
    defaultModel: AIP_TEST_DEFAULT_MODEL,
    thinkingChatDefaultModel: AIP_TEST_THINKING_DEFAULT_MODEL,
    thinkingChatReasoningEffort: 'low',
    followUpDefaultModel: AIP_TEST_AUXILIARY_DEFAULT_MODEL,
    studyToolDefaultModel: AIP_TEST_STUDY_TOOL_DEFAULT_MODEL,
    topicTitleDefaultModel: AIP_TEST_AUXILIARY_DEFAULT_MODEL,
    enableRenderingPrompt: true,
    enableEmoticonPrompt: true,
    enableReadAloud: false,
    studyReminderEnabled: false,
    studyReminderTime: '20:00',
    launchAtLogin: false,
    developerMode: false,
    renderingPrompt: '',
    emoticonPrompt: '',
    dailyNoteGuide: '',
    followUpPromptTemplate: '',
    enableTopicTitleGeneration: true,
    topicTitlePromptTemplate: '',
    enableAgentBubbleTheme: true,
    agentBubbleThemePrompt: DEFAULT_AGENT_BUBBLE_THEME_PROMPT,
    enableWideChatLayout: true,
    layoutLeftWidth: null,
    layoutRightWidth: null,
    layoutLeftTopHeight: 360,
    studyProfile: {
        studentName: '',
        city: '',
        grade: '',
        textbookEdition: 'auto',
        studyWorkspace: '',
        workEnvironment: '',
        timezone: 'Asia/Shanghai',
    },
    promptVariables: {},
    examPlans: [],
    weeklyGoals: { days: 0, reviews: 0, focusMinutes: 0 },
    studyLogPolicy: {
        enabled: true,
        enableDailyNotePromptVariables: true,
        autoInjectDailyNoteProtocol: true,
        maxToolRounds: 3,
        memoryTopK: 4,
        memoryFallbackTopK: 2,
    },
});

const SLICE_NAMES = Object.freeze([
    'settings',
    'layout',
    'session',
    'source',
    'shelf',
    'reader',
    'notes',
    'logs',
    'composer',
]);

function createInitialReaderState() {
    return {
        documentId: null,
        documentName: '',
        contentType: null,
        status: 'idle',
        isIndexed: false,
        view: null,
        imagePreviewUrl: null,
        activePageNumber: null,
        activeParagraphIndex: null,
        activeSectionTitle: null,
        pendingSelection: null,
        guideStatus: 'idle',
        guideMarkdown: '',
        guideGeneratedAt: null,
        guideError: null,
    };
}

function createInitialAppState() {
    return {
        settings: {
            settings: {
                ...DEFAULT_SETTINGS,
                modelService: createDefaultModelService(),
            },
            settingsModalSection: 'global',
            promptModule: null,
        },
        layout: {
            layoutLeftWidth: DEFAULT_SETTINGS.layoutLeftWidth,
            layoutRightWidth: DEFAULT_SETTINGS.layoutRightWidth,
            layoutLeftTopHeight: DEFAULT_SETTINGS.layoutLeftTopHeight,
            layoutInitialized: false,
            workspaceViewMode: 'subject',
            leftPanelCollapsed: false,
            rightPanelCollapsed: false,
            rightVaultTab: 'library',
            activeResizeHandle: null,
            activeVerticalResizeHandle: null,
            leftSidebarMode: 'source-list',
            leftReaderActiveTab: 'guide',
            sourceListScrollTop: 0,
            sidePanelTab: 'notes',
            mobileWorkspaceTab: 'chat',
            rightPanelMode: 'notes',
            dynamicIslandExpanded: false,
            pomodoroStatus: 'idle',
            pomodoroDurationMinutes: 25,
            pomodoroRemainingMs: 25 * 60 * 1000,
            pomodoroEndsAt: null,
            focusSessionId: '',
            focusGoal: '',
        },
        session: {
            agents: [],
            topics: [],
            currentSelectedItem: { id: null, type: 'agent', name: null, avatarUrl: null, config: null },
            currentTopicId: null,
            currentChatHistory: [],
            activeTopicMenu: null,
        },
        source: {
            knowledgeBases: [],
            knowledgeBaseDocuments: [],
            topicKnowledgeBaseDocuments: [],
            sourceShelfLinksByDocumentId: {},
            knowledgeBaseDebugResult: null,
            selectedKnowledgeBaseId: null,
            activeSourceFileMenu: null,
        },
        shelf: {
            groups: [],
            selectedGroupId: null,
            documents: [],
            pickerOpen: false,
            pickerGroups: [],
            pickerDocumentsByGroupId: {},
            pickerSelectedDocumentIds: [],
            activeShelfDocumentMenu: null,
        },
        reader: createInitialReaderState(),
        notes: {
            topicNotes: [],
            agentNotes: [],
            allAgentManualNotes: [],
            notesScope: 'topic',
            activeNoteId: null,
            selectedNoteIds: [],
            notesStudioView: 'overview',
            manualNotesLibraryOpen: false,
            manualNotesLibraryFilter: 'all',
            noteAnalysisWizard: {
                open: false,
                step: 1,
                title: '',
                subjectFilter: 'all',
                selectedNoteIds: [],
                guidance: '',
                generating: false,
                savedNote: null,
                error: '',
            },
            noteDetailKind: null,
            noteDetailMode: 'edit',
            activeNoteMenu: null,
            activeFlashcardNoteId: null,
            pendingFlashcardGeneration: null,
            pendingFlashcardGenerations: [],
            pendingQuizGenerations: [],
            pendingAnalysisGenerations: [],
            studioPomodoroVisible: false,
            studioPomodoroExpanded: true,
            flashcardGenerationConfig: {
                countPreset: 'standard',
                cardCount: 12,
                difficulty: 'medium',
                focus: '',
                includeChatContext: false,
            },
            quizGenerationConfig: {
                countPreset: 'standard',
                questionCount: 8,
                difficulty: 'medium',
                focus: '',
                includeChatContext: false,
            },
            quizPractice: {
                noteId: null,
                currentIndex: 0,
                selectedOptionId: null,
                revealed: false,
            },
        },
        logs: {
            scope: 'topic',
            days: [],
            entries: [],
            activeDiaryId: null,
            activeDateKey: null,
            activeEntryId: null,
            searchQuery: '',
            dateFilter: '',
            detail: null,
        },
        composer: {
            pendingAttachments: [],
            pendingSelectionContextRefs: [],
            activeRequestId: null,
            chatModelMode: 'fast',
        },
    };
}

function createAppStore(initialState = createInitialAppState()) {
    const state = initialState;
    const sliceListeners = new Map();
    const knownSlices = new Set(SLICE_NAMES);

    function getState() {
        return state;
    }

    function patchState(slice, patch) {
        if (!knownSlices.has(slice)) {
            throw new Error(`Unknown app store slice: ${slice}`);
        }

        const currentSlice = state[slice];
        const nextSlice = typeof patch === 'function'
            ? patch(currentSlice, state)
            : { ...currentSlice, ...patch };

        state[slice] = nextSlice;
        const listeners = sliceListeners.get(slice);
        if (listeners) {
            listeners.forEach((listener) => listener(nextSlice, state));
        }
        return nextSlice;
    }

    function subscribe(slice, listener) {
        if (!knownSlices.has(slice)) {
            throw new Error(`Unknown app store slice: ${slice}`);
        }

        if (!sliceListeners.has(slice)) {
            sliceListeners.set(slice, new Set());
        }

        const listeners = sliceListeners.get(slice);
        listeners.add(listener);
        return () => {
            listeners.delete(listener);
            if (listeners.size === 0) {
                sliceListeners.delete(slice);
            }
        };
    }

    return {
        getState,
        patchState,
        subscribe,
    };
}

export {
    DEFAULT_AGENT_BUBBLE_THEME_PROMPT,
    DEFAULT_RENDERING_PROMPT,
    DEFAULT_SETTINGS,
    SLICE_NAMES,
    createDefaultModelService,
    createInitialAppState,
    createInitialReaderState,
    createAppStore,
};
