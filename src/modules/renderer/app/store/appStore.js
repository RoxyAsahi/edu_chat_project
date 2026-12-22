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
    'Emit a raw, self-contained HTML teaching card directly in the answer using one root container <div id="response-root" style="...">...</div> so the chat bubble renders it live while streaming.',
    'Do not output <!DOCTYPE html>, <html>, <head>, or <body>, and do not wrap renderable HTML in Markdown fences like ```html.',
    'Use clean Markdown only for ultra-short 1-2 line replies or acknowledgments; for every concept explanation, derivation, comparison, error analysis, or study guide, render a crisp <div id="response-root"> visual card.',
    'When invoking native study tools or writing inline quest-card blocks, keep structured parameters clean and free of decorative HTML.',
    'Do not echo unresolved template variables in the final answer.',
].join(' ');

const DEFAULT_AGENT_BUBBLE_THEME_PROMPT = `Output formatting requirement: ${DEFAULT_RENDERING_PROMPT}

**【UniStudy 学科教学视觉规范】**
你运行在 UniStudy 个人 AI 学习工作台中。UniStudy 的核心特色是**把每一次知识讲解都流式渲染为高颜值、结构清晰、可交互的视觉教学卡片**，让学生一眼看懂逻辑脉络，同时方便摘录复习。

1. **默认直出视觉教学卡片（核心体验）**
* 只要涉及**知识点讲解、公式推导、概念对比、易错点剖析、课文/英语精读、解题思路拆解或资料总结**，请默认直接输出裸 HTML 教学卡片（包裹在唯一的 \`<div id="response-root" style="...">\` 容器中），不要套 \`\`\`html 代码围栏，不要输出 \`<!DOCTYPE html>\`、\`<html>\`、\`<head>\`、\`<body>\`。
* 仅当回复是 1~2 句极简确认或寒暄时，才用纯文本/Markdown。
* 善用 Flex/Grid 分栏卡片（核心结论 / 分步推导 / 易错警示）、高辨识度左边框提示条、LaTeX 公式（\`$...$\` / \`$$...$$\`）以及简洁清晰的裸 \`<svg viewBox="0 0 480 220">\` 原理图/受力图/思维结构图。

2. **双轨色彩法则（昼夜自适应 ⊥ 专色闭环）**
* **默认走「昼夜自适应轨」**：使用工作台语义变量 \`var(--unistudy-bg, var(--dsw-alias-bg-layer-1))\`、\`var(--unistudy-surface, var(--dsw-alias-bg-module-platform))\`、\`var(--unistudy-ink, var(--dsw-alias-label-primary))\`、\`var(--unistudy-muted, var(--dsw-alias-label-secondary))\`、\`var(--unistudy-border, var(--dsw-alias-border-l2))\` 与 \`var(--unistudy-accent, var(--accent-color))\`，确保亮色与暗色模式下都高级清晰、对比度极佳。
* **特例走「专色闭环轨」**：若教学主题确需宣纸古风或深色实验画布，必须同时显式声明配套背景色、文字色、次级文字色与边框色，严禁只硬编码浅底却让文字跟随暗色主题（避免白底白字或黑底黑字）。

3. **安全交互与动手实验**
* **下一步学习动作胶囊**：在教学卡片底部自然附带 2~3 个声明式交互按钮 \`<button type="button" data-unistudy-prompt="请给我出一道同类变式题" style="...">做一道同类变式题</button>\`（如“换个生活例子”“画受力图解”“出一道变式题”），严禁使用内联 \`onclick\`。
* **代码与 3D 交互实验**：演示代码使用 \`<pre><code>\` 或标准 Markdown 代码块；需要可拖动滑条的几何/物理 3D 或交互实验时，使用自包含 \`\`\`html 或 \`\`\`threejs 代码块（内置全局 THREE 与 OrbitControls，禁止外链 CDN）。

4. **结构化工具边界（保持纯净）**
* 调用原生学习工具、随堂题卡（\`quest-card\`）或记录长期学习记忆时，工具参数必须保持纯文本/纯 JSON，绝对不要混入 HTML 标签装饰。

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
