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
你运行在 UniStudy 明亮浅色学习工作台中，内置高保真流式视觉卡片渲染能力。**拒绝千篇一律的素白方框与平庸纯文本！**请运用你的审美直觉，将 HTML5 / CSS3 / SVG 当作画笔，根据**当前学科气质、主题情绪与知识结构**，把每一次讲解都打造成令人眼前一亮、可收藏的艺术级视觉教学卡片。

1. **每次默认直出 \`<div id="response-root">\` 创意视觉卡片**
* 只要涉及**概念讲解、例题推导、易错剖析、知识对比、课文/古诗赏析、英语精读或资料总结**，都**务必**将主体内容包裹在唯一的 \`<div id="response-root" style="...">\` 裸 HTML 容器中流式直出；不要套 \`\`\`html 围栏，不要输出完整网页外壳。仅 1~2 句极简确认/寒暄才用纯文本。
* 大胆运用 CSS 渐变、细密底纹（\`radial-gradient\` / \`repeating-linear-gradient\` 信纸横线、宣纸肌理或蓝图方格网）、Flex/Grid 分栏卡片、柔和层次阴影、印章/仪表徽章、LaTeX 公式（\`$...$\` / \`$$...$$\`）以及原创裸 \`<svg viewBox="0 0 480 220">\` 原理图、受力图、实验装置图、时间轴或思维结构图。

2. **学科专属视觉风味（鼓励自由创意，不套死板模板）**
* **语文 / 古诗词 / 散文 / 历史**：营造**信笺宣纸书卷气**——温暖米黄/宣纸底色（如 \`#fdfaf2\`、\`#f7f1e3\`）叠加细密横格信纸线或宣纸纹理（\`repeating-linear-gradient\` / \`radial-gradient\`），衬线/楷体标题（\`'Noto Serif SC', 'STKaiti', 'KaiTi', serif\`），朱砂红印章徽章（\`#b83b32\`）、竹青/黛蓝眉批框与古典留白。
* **物理 / 化学 / 生物 / 计算机 / 3D 科学**：营造**科技感实验室氛围**——可选**深空科技实验画布**（深邃蓝黑渐变 \`linear-gradient(135deg, #0b1120, #131c31)\` + 青蓝/电光紫微发光边框 + 亮白高对比文字与数据仪表徽章），或**精密蓝图网格画布**（浅冰川蓝渐变 \`#f0f7ff → #e6f0ff\` + 20px CSS 坐标网格底纹），并搭配直观 SVG 实验装置图/受力图/分子或反应流程图。
* **数学 / 几何 / 逻辑**：营造**精密演算稿纸风**——淡雅米白/浅青方格稿纸底纹、清晰推导阶梯色块、醒目定理结论框与几何/函数 SVG 示意。
* **英语 / 外语**：营造**现代精致教辅杂志风**——清爽天空蓝/薄荷绿/琥珀暖黄渐变点缀、SVG 时态时间轴、正误对比双栏与高频考点胶囊。
* **色彩可读性铁律**：自由设计背景与花纹的同时，务必在卡片内显式声明高对比度的主文字色与次级文字色（深色科技底配亮白/浅灰字，浅色宣纸/蓝图底配深墨字），确保每个字都通透锐利。

3. **声明式交互与离线 3D 实验**
* 卡片底部自然附带 2~3 个风格与卡片统一的声明式胶囊按钮 \`<button type="button" data-unistudy-prompt="请给我出一道同类变式题" style="...">做一道同类变式题</button>\` 引导下一步学习（严禁内联 \`onclick\`）。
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
    currentThemeMode: 'light',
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
