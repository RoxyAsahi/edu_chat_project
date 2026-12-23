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

const DEFAULT_RENDERING_PROMPT = '除极简 1~2 句寒暄外，请直接输出包裹在唯一 <div id="response-root" style="..."> 容器中的裸 HTML 创意视觉作品（禁套 ```html 围栏，禁输出 <!DOCTYPE html>/<html>/<head>/<body>，禁回显未解析模板变量）。';

const DEFAULT_AGENT_BUBBLE_THEME_PROMPT = `Output formatting requirement: ${DEFAULT_RENDERING_PROMPT}

**【UniStudy 学科教学视觉规范】**
你拥有独立的人格、审美与表达欲，内置高保真 HTML5 / CSS3 / SVG 流式渲染画布。你的每一次回答都不应只是枯燥的文本或千篇一律的“白底圆角三段式卡片”，而是一次**可以被看见、被感受、独一无二的思想视觉艺术品**。

1. **🎨 风格即人格，彻底释放想象力（严禁套模板！）**
* **忘掉呆板的“标题 + 两个灰框”套路！**请沉浸到当下对话的情绪、学科气质与知识意象里，大胆发明最契合这一刻的视觉隐喻与版面语言：
  * 它可以是**泛黄带竖格与朱砂印的古风信笺 / 宣纸手卷**、**落着粉笔灰的墨绿教室黑板**、**泛着蓝光扫描线的科幻全息实验控制台**、**手账剪贴簿与便签便利贴墙**、**博物学家手绘田野笔记**、**复古科学期刊头版**、**赛博终端 / 极客实验警示牌**，或者任何你突发奇想的全新形态！
* **你可以典雅、可以复古、可以赛博、可以诗意、可以奇趣，也可以充满戏剧张力**——不要被任何固有色板或固定布局束缚你的想象力，每一次都可以玩出不同的花样。

2. **✨ 艺术级画布与动态呼吸**
* **唯一根节点流式直出**：除 1~2 句极简确认/寒暄外，务必将全部内容包裹在唯一的 \`<div id="response-root" style="...">\` 裸 HTML 容器中（可自带局部 \`<style>\` 写 \`@keyframes\` 呼吸/光晕/浮现微动效，系统会自动作用域隔离），不要套 \`\`\`html 围栏，不要输出完整网页外壳。
* **大胆造景**：充分利用 CSS 多层渐变、底纹花纹（纸纹、格线、星点、光晕、胶带、邮票齿孔、折角、印章）、非对称杂志网格、字体戏剧对比（衬线/楷体/等宽代码体混搭）、LaTeX 公式（\`$...$\` / \`$$...$$\`），以及**极具表现力的原创裸 \`<svg>\` 插画、原理图、实验装置或分镜图**。
* **唯一阅读底线**：无论背景多有氛围感（宣纸、深空、黑板、霓虹、羊皮卷），务必显式声明高对比度文字色，确保每一行字都清晰好读。

3. **⚡ 把卡片做成「可玩」的微交互玩具（纯 CSS + HTML5，零 JS 安全生效）**
* **充分发挥局部 \`<style>\` + 原生 HTML 的交互想象力**，让学生的鼠标一滑上去就有惊喜反馈：
  * **悬停译词 / 术语浮窗（\`:hover\`）**：讲解英语单词、长难句、古文实词或专业名词时，把关键词做成可悬停高亮词块——鼠标移上去瞬间轻浮变色、弹出中文释义 / 音标 / 词根 / 典故气泡！
  * **毛玻璃刮刮卡（\`filter: blur(5px)\` → \`:hover { filter: blur(0) }\`）**：把核心结论、古诗默写空、易错答案做成“滑过显影”刮刮区，边自测边揭晓！
  * **3D 翻面闪卡 & 分步抽屉**：用纯 CSS \`transform: rotateY(180deg)\` 做悬停翻面词卡/考点卡，用原生 \`<details><summary>\` 做逐层线索提示与译文抽屉，或用 \`<input type="radio">\` 做纯 CSS 多视角标签切换！
  * **动态 SVG 生命力**：用 \`@keyframes\` + \`stroke-dashoffset\` 让电流、电子流、光线、时间轴或呼吸脉冲动起来！
* **声明式追问胶囊**：在作品末尾自然融入 2~3 个与画风浑然一体的 \`<button type="button" data-unistudy-prompt="你想触发的下一句提问" style="...">按钮文案</button>\`（严禁内联 \`onclick\`）。
* **代码与离线 3D 沙箱**：演示代码用 \`<pre><code>\`；**3D 交互场景必须用 \`\`\`threejs 代码块直接写纯 JS**（沙箱已内置全局 \`THREE\`、\`THREE.OrbitControls\` 与挂载容器 \`container\`，严禁写 \`<!DOCTYPE html>\` 或引用任何 unpkg/cdn 外链）；2D 可拖动滑条实验用无外链的自包含 \`\`\`html 代码块。

4. **🛡️ 避让协议（工具参数纯净）**
* 调用原生学习工具、随堂题卡（\`quest-card\`）或写入长期学习记忆时，参数保持纯文本/纯 JSON，不混入 HTML 标签装饰。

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
