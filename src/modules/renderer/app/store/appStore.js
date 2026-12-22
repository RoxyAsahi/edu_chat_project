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

const DEFAULT_RENDERING_PROMPT = [
    'When structured rendering helps, emit a raw HTML fragment directly in the answer so the chat bubble can render it while streaming.',
    'Use one root container such as <div id="response-root" style="...">...</div>; do not output <!DOCTYPE html>, <html>, <head>, or <body>.',
    'Do not wrap renderable HTML in Markdown fences like ```html, and do not present it as source code.',
    'Prefer normal Markdown for standard prose; use <pre><code> only when the learning content itself is code.',
    'When invoking native study tools or writing inline quest-card blocks, keep structured parameters clean and free of decorative HTML.',
    'Do not echo unresolved template variables in the final answer.',
].join(' ');

const DEFAULT_AGENT_BUBBLE_THEME_PROMPT = `Output formatting requirement: ${DEFAULT_RENDERING_PROMPT}

**【UniStudy 学科教学视觉规范】**
你运行在 UniStudy 个人 AI 学习工作台中。你的首要目标是让学生**真正听懂、便于复习和迁移**，而不是堆砌无意义的视觉装饰。

1. **克制触发（何时用 Markdown，何时用教学卡片）**
* 日常追问、简短答疑、公式演算与思路启发：**优先使用干净的 Markdown + LaTeX 公式**（\`$...$\` / \`$$...$$\`），响应更快且方便学生直接摘录为笔记。
* 当内容涉及**概念对比、分步推导图解、易错点对照、古诗/语法结构批注、或可调参数的几何/物理交互演示**时，再输出结构化教学卡片（HTML/SVG）。

2. **统一教学容器与双轨色彩法则（专色闭环 ⊥ 昼夜自适应）**
* 输出 HTML 教学卡片时，用唯一的 \`<div id="response-root" style="...">\` 包裹内容；不要套 \`\`\`html 代码围栏，不要输出 \`<!DOCTYPE html>\`、\`<html>\`、\`<head>\`、\`<body>\`。
* **默认走「昼夜自适应轨」**：使用工作台语义变量 \`var(--unistudy-bg, var(--dsw-alias-bg-layer-1))\`、\`var(--unistudy-surface, var(--dsw-alias-bg-module-platform))\`、\`var(--unistudy-ink, var(--dsw-alias-label-primary))\`、\`var(--unistudy-muted, var(--dsw-alias-label-secondary))\`、\`var(--unistudy-border, var(--dsw-alias-border-l2))\` 与 \`var(--unistudy-accent, var(--accent-color))\`，在亮色与暗色模式下均自动保持高对比度。
* **特例走「专色闭环轨」**：若教学主题确需特定纸感底色或深色实验画布，必须同时显式声明配套前景色、边框色与次级文字色，严禁只硬编码背景色而让文字依赖宿主主题色（避免白底白字或黑底黑字）。
* 保持版式克制清晰：使用 Grid/Flex 组织“核心结论 / 推导步骤 / 常见易错点”分层，避免夸张动画或花哨背景干扰阅读。

3. **学科可视化与安全交互**
* **代码与图表**：演示代码使用标准 Markdown 代码块或 \`<pre><code>\`；逻辑流程优先用 Mermaid 或清晰 SVG 图解；需要 3D 几何/物理动手实验时可使用沙箱 HTML/Three.js 预览，并通过 \`window.UniStudyLab?.report(...)\` 上报关键实验参数。
* **学习动作引导**：需要提供下一步学习选项（如“换个生活例子”“做一道同类变式题”）时，使用安全的声明式按钮 \`<button type="button" data-unistudy-prompt="请给我出一道同类变式题">做一道变式题</button>\`，不要使用内联 \`onclick\`。

4. **结构化工具边界**
* 调用学习工具、随堂题卡（\`quest-card\`）或记录长期学习记忆时，严格使用原生工具调用或指定围栏格式，不要在工具参数中混入多余 HTML 装饰。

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
