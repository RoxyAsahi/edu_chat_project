const {
    DEFAULT_KB_EMBEDDING_MODEL,
    DEFAULT_KB_RERANK_MODEL,
    DEFAULT_KB_TOP_K,
    DEFAULT_KB_CANDIDATE_TOP_K,
    DEFAULT_KB_SCORE_THRESHOLD,
} = require('../knowledge-base/constants');
const {
    AIP_TEST_API_KEY,
    AIP_TEST_CHAT_ENDPOINT,
    AIP_TEST_AUXILIARY_DEFAULT_MODEL,
    AIP_TEST_DEFAULT_MODEL,
    AIP_TEST_SOURCE_DEFAULT_MODEL,
    AIP_TEST_STUDY_TOOL_DEFAULT_MODEL,
    AIP_TEST_THINKING_DEFAULT_MODEL,
    buildSettingsMirrorFromModelService,
    createBuiltInTestModelService,
    createDefaultModelService,
    ensureBuiltInTestProvider,
    hasCustomAipTestPresetConfig,
    normalizeModelService,
} = require('./modelService');
const {
    DEFAULT_EMOTICON_PROMPT,
} = require('../emoticons/bundledCatalog');
const {
    normalizeTextbookEdition,
} = require('./curriculumCatalog');

const DEFAULT_RENDERING_PROMPT = [
    'Emit a raw, self-contained HTML teaching card directly in the answer using one root container <div id="response-root" style="...">...</div> so the chat bubble renders it live while streaming.',
    'Do not output <!DOCTYPE html>, <html>, <head>, or <body>, and do not wrap renderable HTML in Markdown fences like ```html.',
    'Use clean Markdown only for ultra-short 1-2 line replies or acknowledgments; for every concept explanation, derivation, comparison, error analysis, or study guide, render a crisp <div id="response-root"> visual card.',
    'When invoking native study tools or writing inline quest-card blocks, keep structured parameters clean and free of decorative HTML.',
    'Do not echo unresolved template variables in the final answer.',
].join(' ');

const AGENT_BUBBLE_THEME_BASE_PROMPT = `Output formatting requirement: {{RenderingGuide}}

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

const LEGACY_BUBBLE_TIME_LINE = /^[ \t]*当前真实时间：\{\{CurrentDateTime\}\}。?[ \t]*(?:\r?\n)*/m;

/**
 * Keep the bubble-theme prompt identical across turns so the provider's
 * prefix (KV) cache survives: it is appended to the system message, so a
 * per-second timestamp there invalidated the cache for the whole history.
 * The old leading time line becomes a date line at the end, and any other
 * {{CurrentDateTime}} is coarsened to {{CurrentDate}}.
 */
function stabilizeBubbleThemePromptTime(prompt) {
    if (typeof prompt !== 'string' || !prompt.includes('{{CurrentDateTime}}')) return prompt;
    let next = prompt;
    let movedLine = false;
    if (LEGACY_BUBBLE_TIME_LINE.test(next)) {
        next = next.replace(LEGACY_BUBBLE_TIME_LINE, '');
        movedLine = true;
    }
    next = next.split('{{CurrentDateTime}}').join('{{CurrentDate}}').trim();
    if (movedLine && !next.includes('{{CurrentDate}}')) {
        next = `${next}\n\n今天是 {{CurrentDate}}。`;
    }
    return next;
}

const DEFAULT_AGENT_BUBBLE_THEME_PROMPT = AGENT_BUBBLE_THEME_BASE_PROMPT
    .replace('{{RenderingGuide}}', DEFAULT_RENDERING_PROMPT)
    .trim();
const DEFAULT_FOLLOW_UP_PROMPT_TEMPLATE = [
    '你是 UniStudy 的追问生成助手。',
    '请基于下面的对话历史，从用户视角生成 3-5 条自然、简洁、紧贴上下文的后续追问。',
    '要求：',
    '1. 每条追问都要像用户接下来会继续问助手的话。',
    '2. 不要重复已经回答过的内容。',
    '3. 不要输出解释、标题、Markdown 或代码块。',
    '4. 只返回 JSON。',
    '输出格式：',
    '{"follow_ups":["追问1","追问2","追问3"]}',
    '对话历史：',
    '{{CHAT_HISTORY}}',
].join('\n');
const DEFAULT_TOPIC_TITLE_PROMPT_TEMPLATE = [
    '### Task:',
    'Generate a concise Simplified Chinese title with an emoji summarizing the chat history.',
    '### Guidelines:',
    '- The title should clearly represent the main theme or subject of the conversation.',
    '- Use emojis that enhance understanding of the topic, but avoid quotation marks or special formatting.',
    '- Always write the title in Simplified Chinese, even when the chat history is English or multilingual.',
    '- Keep necessary proper nouns, product names, code identifiers, and technical terms as-is when translating would reduce clarity.',
    '- Prioritize accuracy over excessive creativity; keep it clear and simple.',
    '- Your entire response must consist solely of the JSON object, without any introductory or concluding text.',
    '- The output must be a single, raw JSON object, without any markdown code fences or other encapsulating text.',
    '- Ensure no conversational text, affirmations, or explanations precede or follow the raw JSON output.',
    '### Output:',
    'JSON format: { "title": "你的中文短标题" }',
    '### Examples:',
    '- { "title": "📉 股市趋势分析" }',
    '- { "title": "🍪 曲奇制作技巧" }',
    '- { "title": "🎮 游戏开发思路" }',
    '### Chat History:',
    '<chat_history>',
    '{{MESSAGES:END:2}}',
    '</chat_history>',
].join('\n');
const DEFAULT_STUDY_PROFILE = Object.freeze({
    studentName: '',
    city: '',
    grade: '',
    textbookEdition: 'auto',
    studyWorkspace: '',
    workEnvironment: '',
    timezone: 'Asia/Shanghai',
});
const DEFAULT_STUDY_LOG_POLICY = Object.freeze({
    enabled: true,
    enableDailyNotePromptVariables: true,
    autoInjectDailyNoteProtocol: true,
    maxToolRounds: 3,
    memoryTopK: 4,
    memoryFallbackTopK: 2,
    memoryInjectionMode: 'thinking-tray',
    memoryTrayDepth: 1,
    enableTrayCacheBreakpoint: false,
    enableCoreLearnerProfile: true,
    enableOptionalSemanticBoost: false,
    enableOptionalRerank: false,
    dreamConsolidationMode: 'manual',
    enableLlmDreamSynthesis: false,
});
const THINKING_CHAT_REASONING_EFFORTS = Object.freeze([
    'default',
    'none',
    'low',
    'medium',
    'high',
]);
const THINKING_CHAT_REASONING_EFFORT_SET = new Set(THINKING_CHAT_REASONING_EFFORTS);

const DEFAULT_SETTINGS = Object.freeze({
    sidebarWidth: 260,
    layoutLeftWidth: null,
    layoutRightWidth: null,
    layoutLeftTopHeight: 360,
    userName: 'User',
    modelService: createDefaultModelService(),
    chatEndpoint: AIP_TEST_CHAT_ENDPOINT,
    chatApiKey: AIP_TEST_API_KEY,
    guideModel: AIP_TEST_SOURCE_DEFAULT_MODEL,
    imageTranscriptionModel: AIP_TEST_SOURCE_DEFAULT_MODEL,
    defaultModel: AIP_TEST_DEFAULT_MODEL,
    thinkingChatDefaultModel: AIP_TEST_THINKING_DEFAULT_MODEL,
    thinkingChatReasoningEffort: 'low',
    followUpDefaultModel: AIP_TEST_AUXILIARY_DEFAULT_MODEL,
    studyToolDefaultModel: AIP_TEST_STUDY_TOOL_DEFAULT_MODEL,
    topicTitleDefaultModel: AIP_TEST_AUXILIARY_DEFAULT_MODEL,
    lastModel: '',
    kbBaseUrl: '',
    kbApiKey: '',
    kbEmbeddingModel: DEFAULT_KB_EMBEDDING_MODEL,
    kbUseRerank: true,
    kbRerankModel: DEFAULT_KB_RERANK_MODEL,
    kbTopK: DEFAULT_KB_TOP_K,
    kbCandidateTopK: DEFAULT_KB_CANDIDATE_TOP_K,
    kbScoreThreshold: DEFAULT_KB_SCORE_THRESHOLD,
    // Token window of a model served on this computer; 0 = 8192 (see contextWindow.js).
    localContextWindow: 0,
    // Exams the student set on the review page: [{ id, title, subject, date: 'YYYY-MM-DD' }].
    examPlans: [],
    // 7-day goals on the review page; 0 = that goal is not set.
    weeklyGoals: { days: 0, reviews: 0, focusMinutes: 0 },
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
    enableWideChatLayout: false,
    chatBubbleMaxWidthDefault: 82,
    chatBubbleMaxWidthNarrow: 85,
    chatFontCustom: '',
    chatCodeFontCustom: '',
    chatDiaryFontPreset: 'serif',
    chatDiaryFontCustom: '',
    chatToolFontPreset: 'system',
    chatToolFontCustom: '',
    minChunkBufferSize: 1,
    lastOpenItemId: null,
    lastOpenItemType: null,
    lastOpenTopicId: null,
    userAvatarCalculatedColor: null,
    agentOrder: [],
    currentThemeMode: 'system',
    themeLastUpdated: 0,
    studyProfile: { ...DEFAULT_STUDY_PROFILE },
    promptVariables: {},
    studyLogPolicy: { ...DEFAULT_STUDY_LOG_POLICY },
});

function hasConfiguredModelService(modelService = {}) {
    if (!modelService || typeof modelService !== 'object') {
        return false;
    }

    if (Array.isArray(modelService.providers) && modelService.providers.length > 0) {
        return true;
    }

    return Object.values(modelService.defaults || {}).some((value) => Boolean(value?.providerId && value?.modelId));
}

function cloneDefaultSettings() {
    return {
        ...DEFAULT_SETTINGS,
        modelService: hasCustomAipTestPresetConfig()
            ? createBuiltInTestModelService()
            : createDefaultModelService(),
        studyProfile: { ...DEFAULT_STUDY_PROFILE },
        promptVariables: {},
        studyLogPolicy: { ...DEFAULT_STUDY_LOG_POLICY },
    };
}

function validateSettings(settings, defaultSettings = DEFAULT_SETTINGS) {
    const sourceSettings = settings || {};
    const validated = {};
    let hasIssues = false;
    const unknownKeys = Object.keys(sourceSettings).filter((key) => (
        !(key in defaultSettings)
    ));

    if (unknownKeys.length > 0) {
        hasIssues = true;
        console.warn(`[SettingsSchema] Removed unknown settings fields: ${unknownKeys.join(', ')}`);
    }

    for (const [key, defaultValue] of Object.entries(defaultSettings)) {
        if (!(key in sourceSettings)) {
            validated[key] = defaultValue;
            hasIssues = true;
            console.log(`[SettingsSchema] Added missing field: ${key}`);
            continue;
        }

        validated[key] = sourceSettings[key];

        if (typeof validated[key] !== typeof defaultValue && defaultValue !== null) {
            validated[key] = defaultValue;
            hasIssues = true;
            console.log(`[SettingsSchema] Fixed type for field: ${key}`);
        } else if (key.startsWith('lastOpen') && validated[key] === undefined) {
            validated[key] = null;
        }
    }

    if (validated.sidebarWidth < 100 || validated.sidebarWidth > 800) {
        validated.sidebarWidth = defaultSettings.sidebarWidth;
        hasIssues = true;
    }

    if (
        validated.layoutLeftWidth !== null
        && (
            !Number.isFinite(Number(validated.layoutLeftWidth))
            || Number(validated.layoutLeftWidth) < 160
            || Number(validated.layoutLeftWidth) > 1200
        )
    ) {
        validated.layoutLeftWidth = defaultSettings.layoutLeftWidth;
        hasIssues = true;
    }

    if (
        validated.layoutRightWidth !== null
        && (
            !Number.isFinite(Number(validated.layoutRightWidth))
            || Number(validated.layoutRightWidth) < 220
            || Number(validated.layoutRightWidth) > 1200
        )
    ) {
        validated.layoutRightWidth = defaultSettings.layoutRightWidth;
        hasIssues = true;
    }

    if (!Number.isFinite(validated.layoutLeftTopHeight) || validated.layoutLeftTopHeight < 140 || validated.layoutLeftTopHeight > 1600) {
        validated.layoutLeftTopHeight = defaultSettings.layoutLeftTopHeight;
        hasIssues = true;
    }

    if (!Array.isArray(validated.examPlans)) {
        validated.examPlans = [];
        hasIssues = true;
    } else {
        const examPlans = validated.examPlans
            .filter((plan) => plan && typeof plan === 'object' && /^\d{4}-\d{2}-\d{2}$/.test(String(plan.date || '')))
            .slice(0, 12)
            .map((plan) => ({
                id: String(plan.id || '').slice(0, 40),
                title: String(plan.title || '').slice(0, 20),
                subject: String(plan.subject || '').slice(0, 40),
                date: String(plan.date),
            }));
        if (examPlans.length !== validated.examPlans.length) hasIssues = true;
        validated.examPlans = examPlans;
    }

    {
        const raw = validated.weeklyGoals && typeof validated.weeklyGoals === 'object' && !Array.isArray(validated.weeklyGoals)
            ? validated.weeklyGoals
            : null;
        const clamp = (value, max) => {
            const n = Math.floor(Number(value));
            return Number.isFinite(n) && n > 0 ? Math.min(max, n) : 0;
        };
        const weeklyGoals = {
            days: clamp(raw?.days, 7),
            reviews: clamp(raw?.reviews, 999),
            focusMinutes: clamp(raw?.focusMinutes, 3000),
        };
        if (!raw || Object.keys(weeklyGoals).some((key) => raw[key] !== weeklyGoals[key] && raw[key] !== undefined)) {
            if (validated.weeklyGoals !== undefined) hasIssues = true;
        }
        validated.weeklyGoals = weeklyGoals;
    }

    const normalizedThinkingChatReasoningEffort = typeof validated.thinkingChatReasoningEffort === 'string'
        ? validated.thinkingChatReasoningEffort.trim().toLowerCase()
        : '';
    if (!THINKING_CHAT_REASONING_EFFORT_SET.has(normalizedThinkingChatReasoningEffort)) {
        validated.thinkingChatReasoningEffort = defaultSettings.thinkingChatReasoningEffort;
        hasIssues = true;
    } else if (validated.thinkingChatReasoningEffort !== normalizedThinkingChatReasoningEffort) {
        validated.thinkingChatReasoningEffort = normalizedThinkingChatReasoningEffort;
        hasIssues = true;
    }

    if (typeof validated.enableRenderingPrompt !== 'boolean') {
        validated.enableRenderingPrompt = defaultSettings.enableRenderingPrompt;
        hasIssues = true;
    }

    if (typeof validated.enableEmoticonPrompt !== 'boolean') {
        validated.enableEmoticonPrompt = defaultSettings.enableEmoticonPrompt;
        hasIssues = true;
    }

    if (typeof validated.enableReadAloud !== 'boolean') {
        validated.enableReadAloud = defaultSettings.enableReadAloud;
        hasIssues = true;
    }

    for (const key of ['studyReminderEnabled', 'launchAtLogin']) {
        if (typeof validated[key] !== 'boolean') {
            validated[key] = defaultSettings[key];
            hasIssues = true;
        }
    }
    if (typeof validated.studyReminderTime !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(validated.studyReminderTime)) {
        validated.studyReminderTime = defaultSettings.studyReminderTime;
        hasIssues = true;
    }

    const normalizePromptText = (value, fallback = '') => {
        if (typeof value === 'string') {
            return value;
        }
        return fallback;
    };

    if (typeof sourceSettings.renderingPrompt !== 'string') {
        validated.renderingPrompt = normalizePromptText(
            sourceSettings.renderingPrompt,
            defaultSettings.renderingPrompt
        );
        hasIssues = true;
    }

    if (typeof sourceSettings.emoticonPrompt !== 'string') {
        validated.emoticonPrompt = normalizePromptText(
            sourceSettings.emoticonPrompt,
            defaultSettings.emoticonPrompt
        );
        hasIssues = true;
    }

    if (typeof sourceSettings.dailyNoteGuide !== 'string') {
        validated.dailyNoteGuide = normalizePromptText(
            sourceSettings.dailyNoteGuide,
            defaultSettings.dailyNoteGuide
        );
        hasIssues = true;
    }

    if (typeof sourceSettings.followUpPromptTemplate !== 'string') {
        validated.followUpPromptTemplate = normalizePromptText(
            sourceSettings.followUpPromptTemplate,
            defaultSettings.followUpPromptTemplate
        );
        hasIssues = true;
    }

    if (typeof sourceSettings.enableTopicTitleGeneration !== 'boolean') {
        validated.enableTopicTitleGeneration = defaultSettings.enableTopicTitleGeneration;
        hasIssues = true;
    }

    if (typeof sourceSettings.developerMode !== 'boolean') {
        validated.developerMode = defaultSettings.developerMode;
        hasIssues = true;
    }

    if (typeof sourceSettings.topicTitlePromptTemplate !== 'string') {
        validated.topicTitlePromptTemplate = normalizePromptText(
            sourceSettings.topicTitlePromptTemplate,
            defaultSettings.topicTitlePromptTemplate
        );
        hasIssues = true;
    }

    if (typeof sourceSettings.agentBubbleThemePrompt !== 'string') {
        validated.agentBubbleThemePrompt = normalizePromptText(
            sourceSettings.agentBubbleThemePrompt,
            defaultSettings.agentBubbleThemePrompt
        );
        hasIssues = true;
    }

    if (!Array.isArray(validated.agentOrder)) {
        validated.agentOrder = [];
        hasIssues = true;
    }

    if (!validated.studyProfile || typeof validated.studyProfile !== 'object' || Array.isArray(validated.studyProfile)) {
        validated.studyProfile = { ...DEFAULT_STUDY_PROFILE };
        hasIssues = true;
    } else {
        validated.studyProfile = {
            studentName: typeof validated.studyProfile.studentName === 'string'
                ? validated.studyProfile.studentName
                : DEFAULT_STUDY_PROFILE.studentName,
            city: typeof validated.studyProfile.city === 'string'
                ? validated.studyProfile.city
                : DEFAULT_STUDY_PROFILE.city,
            grade: typeof validated.studyProfile.grade === 'string'
                ? validated.studyProfile.grade
                : DEFAULT_STUDY_PROFILE.grade,
            textbookEdition: normalizeTextbookEdition(
                validated.studyProfile.textbookEdition || DEFAULT_STUDY_PROFILE.textbookEdition
            ),
            studyWorkspace: typeof validated.studyProfile.studyWorkspace === 'string'
                ? validated.studyProfile.studyWorkspace
                : DEFAULT_STUDY_PROFILE.studyWorkspace,
            workEnvironment: typeof validated.studyProfile.workEnvironment === 'string'
                ? validated.studyProfile.workEnvironment
                : DEFAULT_STUDY_PROFILE.workEnvironment,
            timezone: typeof validated.studyProfile.timezone === 'string' && validated.studyProfile.timezone.trim()
                ? validated.studyProfile.timezone.trim()
                : DEFAULT_STUDY_PROFILE.timezone,
        };
    }

    if (!validated.promptVariables || typeof validated.promptVariables !== 'object' || Array.isArray(validated.promptVariables)) {
        validated.promptVariables = {};
        hasIssues = true;
    } else {
        validated.promptVariables = Object.fromEntries(
            Object.entries(validated.promptVariables)
                .filter(([key, value]) => typeof key === 'string' && typeof value === 'string')
                .map(([key, value]) => [key, value])
        );
    }

    if (!validated.studyLogPolicy || typeof validated.studyLogPolicy !== 'object' || Array.isArray(validated.studyLogPolicy)) {
        validated.studyLogPolicy = { ...DEFAULT_STUDY_LOG_POLICY };
        hasIssues = true;
    } else {
        const rawInjectionMode = typeof validated.studyLogPolicy.memoryInjectionMode === 'string'
            ? validated.studyLogPolicy.memoryInjectionMode.trim().toLowerCase()
            : '';
        const rawDreamMode = typeof validated.studyLogPolicy.dreamConsolidationMode === 'string'
            ? validated.studyLogPolicy.dreamConsolidationMode.trim().toLowerCase()
            : '';
        validated.studyLogPolicy = {
            enabled: validated.studyLogPolicy.enabled !== false,
            enableDailyNotePromptVariables: true,
            autoInjectDailyNoteProtocol: true,
            maxToolRounds: Number.isFinite(Number(validated.studyLogPolicy.maxToolRounds))
                ? Math.max(1, Number(validated.studyLogPolicy.maxToolRounds))
                : DEFAULT_STUDY_LOG_POLICY.maxToolRounds,
            memoryTopK: Number.isFinite(Number(validated.studyLogPolicy.memoryTopK))
                ? Math.max(1, Number(validated.studyLogPolicy.memoryTopK))
                : DEFAULT_STUDY_LOG_POLICY.memoryTopK,
            memoryFallbackTopK: Number.isFinite(Number(validated.studyLogPolicy.memoryFallbackTopK))
                ? Math.max(1, Number(validated.studyLogPolicy.memoryFallbackTopK))
                : DEFAULT_STUDY_LOG_POLICY.memoryFallbackTopK,
            memoryInjectionMode: rawInjectionMode === 'system' ? 'system' : 'thinking-tray',
            memoryTrayDepth: Number.isFinite(Number(validated.studyLogPolicy.memoryTrayDepth))
                ? Math.max(0, Math.min(6, Math.floor(Number(validated.studyLogPolicy.memoryTrayDepth))))
                : DEFAULT_STUDY_LOG_POLICY.memoryTrayDepth,
            enableTrayCacheBreakpoint: validated.studyLogPolicy.enableTrayCacheBreakpoint === true,
            enableCoreLearnerProfile: validated.studyLogPolicy.enableCoreLearnerProfile !== false,
            enableOptionalSemanticBoost: validated.studyLogPolicy.enableOptionalSemanticBoost === true,
            enableOptionalRerank: validated.studyLogPolicy.enableOptionalRerank === true,
            dreamConsolidationMode: rawDreamMode === 'idle-auto' ? 'idle-auto' : 'manual',
            enableLlmDreamSynthesis: validated.studyLogPolicy.enableLlmDreamSynthesis === true,
        };
    }

    const normalizedSourceModelService = sourceSettings?.modelService
        && typeof sourceSettings.modelService === 'object'
        && !Array.isArray(sourceSettings.modelService)
        ? normalizeModelService(sourceSettings.modelService)
        : createDefaultModelService();
    const normalizedModelService = hasConfiguredModelService(normalizedSourceModelService)
        ? ensureBuiltInTestProvider(normalizedSourceModelService)
        : normalizedSourceModelService;

    if (JSON.stringify(validated.modelService) !== JSON.stringify(normalizedModelService)) {
        validated.modelService = normalizedModelService;
        hasIssues = true;
    } else {
        validated.modelService = normalizedModelService;
    }

    if (hasConfiguredModelService(validated.modelService)) {
        const settingsMirror = buildSettingsMirrorFromModelService(validated.modelService, {
            ...sourceSettings,
            ...validated,
        });

        [
            'chatEndpoint',
            'chatApiKey',
            'defaultModel',
            'thinkingChatDefaultModel',
            'followUpDefaultModel',
            'studyToolDefaultModel',
            'topicTitleDefaultModel',
            'kbBaseUrl',
            'kbApiKey',
            'kbEmbeddingModel',
            'kbRerankModel',
            'guideModel',
            'imageTranscriptionModel',
            'lastModel',
        ].forEach((key) => {
            if (validated[key] !== settingsMirror[key]) {
                validated[key] = settingsMirror[key];
                hasIssues = true;
            }
        });
    }

    return {
        validated,
        hasIssues,
        unknownKeys,
    };
}

module.exports = {
    DEFAULT_AGENT_BUBBLE_THEME_PROMPT,
    DEFAULT_EMOTICON_PROMPT,
    DEFAULT_FOLLOW_UP_PROMPT_TEMPLATE,
    DEFAULT_TOPIC_TITLE_PROMPT_TEMPLATE,
    DEFAULT_STUDY_LOG_POLICY,
    DEFAULT_STUDY_PROFILE,
    DEFAULT_SETTINGS,
    THINKING_CHAT_REASONING_EFFORTS,
    cloneDefaultSettings,
    stabilizeBubbleThemePromptTime,
    validateSettings,
};
