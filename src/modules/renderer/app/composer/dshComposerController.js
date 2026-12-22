/**
 * UniStudy × DeepSeek Harness Composer Stack Controller
 * Integrates five core DeepSeek Harness client primitives natively into UniStudy:
 *  1) `/` Slash Command Palette + `+` Command Launcher + `@` Context Mention Picker (ui-input-trigger + ui-commands)
 *  2) `GoalBar` docked above the composer card, backed by real `@deepseek-ai/dsh-goal` (ui-goal)
 *  3) `QueueDock` non-blocking follow-up queue with inline edit / delete / steer while streaming (ui-conversation)
 *  4) `QuestionComposer` composer-seat takeover for real `@deepseek-ai/dsh-tool-ask-user` & `/ask` Socratic diagnosis (ui-user-questions)
 *  5) `ContextMeter` circular SVG ring + 3-segment breakdown popover backed by real `@deepseek-ai/dsh-token-meter` (ui-conversation)
 *  6) Full-stage frosted `DropOverlay` (ui-attachment) + floating Scroll-to-Bottom pill (ui-chat)
 */

import { UI_COMMANDS, UI_GROUPS } from '../dshLearning/uiCopy.zh.js';
import {
    MENU_CLOSED,
    detectTrigger,
    formatCompactTokens,
    formatMentionToken,
    menuReduce,
    parseRecommendedLabel,
    seedGroups,
} from './dshTriggerCore.js';
import {
    STUDY_MODE_LEVELS,
    buildStudyModeTopicKey,
    normalizeStudyModeLevel,
    readPersistedStudyMode,
    writePersistedStudyMode,
} from './studyModeModel.js';
import { buildDailySessionPlan, buildDailySessionRequest } from '../dshLearning/dailySession.js';
import { buildPreviewRequest, buildRecapRequest, resolveClassTopic, weakConceptLabels } from '../dshLearning/classCards.js';
import { upcomingExam, dailyOptionsForExam, examStage, EXAM_STAGE, formatExamCountdown } from '../dshLearning/examCountdown.js';
import { rememberPlannedCardIds } from '../dshLearning/fsrsCardRecorder.js';
import { formatSessionTelemetrySummary } from '../dshLearning/eduSkillsModel.js';
import { buildTurnOutlineItems, filterTurnOutlineItems } from '../chat/turnNavigatorModel.js';
import { buildCrossSessionExcerpt, filterReferenceTopics } from './sessionReferenceModel.js';

function escapeHtml(value = '') {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

// Where the window size in the context panel comes from, for a model on this computer.
const CONTEXT_WINDOW_SOURCE_NOTES = Object.freeze({
    detected: '上限是本地模型当前实际运行的长度，已自动读取。',
    settings: '上限按你在设置中指定的本地模型上下文长度计算。',
    localDefault: '本地模型没有告诉我们它的上下文长度，先按较小的长度估算；模型加载后再打开这里会更准。',
});

function unwrapIpc(response) {
    if (!response) return null;
    if (response.ok === true && 'data' in response) return response.data;
    if (response.success === true && 'data' in response) return response.data;
    return response;
}

const SVG_ICONS = Object.freeze({
    goal: '<circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/>',
    quest: '<line x1="6" x2="10" y1="11" y2="11"/><line x1="8" x2="8" y1="9" y2="13"/><line x1="15" x2="15.01" y1="12" y2="12"/><line x1="18" x2="18.01" y1="10" y2="10"/><path d="M17.32 5H6.68a4 4 0 0 0-3.978 3.59c-.006.052-.01.101-.017.152C2.604 9.416 2 14.456 2 16a3 3 0 0 0 3 3c1 0 1.5-.5 2-1l1.414-1.414A2 2 0 0 1 9.828 16h4.344a2 2 0 0 1 1.414.586L17 18c.5.5 1 1 2 1a3 3 0 0 0 3-3c0-1.545-.604-6.584-.685-7.258-.007-.05-.011-.1-.017-.151A4 4 0 0 0 17.32 5z"/>',
    fsrs: '<path d="M12 5a3 3 0 1 0-5.997.125 4 4 0 0 0-2.526 5.77 4 4 0 0 0 .556 6.588A4 4 0 1 0 12 18Z"/><path d="M12 5a3 3 0 1 1 5.997.125 4 4 0 0 1 2.526 5.77 4 4 0 0 1-.556 6.588A4 4 0 1 1 12 18Z"/>',
    wave: '<path d="M2 6c.6.5 1.2 1 2.5 1C7 7 7 5 9.5 5c2.6 0 2.4 2 5 2 2.5 0 2.5-2 5-2 1.3 0 1.9.5 2.5 1"/><path d="M2 12c.6.5 1.2 1 2.5 1 2.5 0 2.5-2 5-2 2.6 0 2.4 2 5 2 2.5 0 2.5-2 5-2 1.3 0 1.9.5 2.5 1"/><path d="M2 18c.6.5 1.2 1 2.5 1 2.5 0 2.5-2 5-2 2.6 0 2.4 2 5 2 2.5 0 2.5-2 5-2 1.3 0 1.9.5 2.5 1"/>',
    ask: '<circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><path d="M12 17h.01"/>',
    fork: '<circle cx="12" cy="18" r="3"/><circle cx="6" cy="6" r="3"/><circle cx="18" cy="6" r="3"/><path d="M18 9v2c0 .6-.4 1-1 1H7c-.6 0-1-.4-1-1V9"/><path d="M12 12v3"/>',
    thinking: '<path d="M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5.5 0 0 1 0-.962L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .963 0L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.581a.5.5 0 0 1 0 .964L15.5 14.063a2 2 0 0 0-1.437 1.437l-1.582 6.135a.5.5 0 0 1-.963 0z"/>',
    newTopic: '<path d="M22 17a2 2 0 0 1-2 2H6.828a2 2 0 0 0-1.414.586l-2.202 2.202A.71.71 0 0 1 2 21.286V5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2z"/><path d="M12 8v6"/><path d="M9 11h6"/>',
    inspector: '<rect width="16" height="16" x="4" y="4" rx="2"/><rect width="6" height="6" x="9" y="9" rx="1"/><path d="M15 2v2"/><path d="M15 20v2"/><path d="M2 15h2"/><path d="M2 9h2"/><path d="M20 15h2"/><path d="M20 9h2"/><path d="M9 2v2"/><path d="M9 20v2"/>',
    doc: '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/>',
    note: '<path d="M12 20h9"/><path d="M16.376 3.622a1 1 0 0 1 3.002 3.002L7.368 18.635a2 2 0 0 1-.855.506l-2.872.838a.5.5 0 0 1-.62-.62l.838-2.872a2 2 0 0 1 .506-.854z"/>',
    concept: '<circle cx="12" cy="12" r="3"/><path d="M12 2v4"/><path d="M12 18v4"/><path d="m4.93 4.93 2.83 2.83"/><path d="m16.24 16.24 2.83 2.83"/><path d="M2 12h4"/><path d="M18 12h4"/>',
    queue: '<path d="M3 6h18"/><path d="M3 12h12"/><path d="M3 18h8"/><path d="m17 15 3 3-3 3"/>',
    pause: '<rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/>',
    play: '<polygon points="6 3 20 12 6 21 6 3"/>',
    edit: '<path d="M12 20h9"/><path d="M16.376 3.622a1 1 0 0 1 3.002 3.002L7.368 18.635a2 2 0 0 1-.855.506l-2.872.838a.5.5 0 0 1-.62-.62l.838-2.872a2 2 0 0 1 .506-.854z"/>',
    trash: '<path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/>',
    check: '<path d="M20 6 9 17l-5-5"/>',
    close: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
    send: '<path d="m5 12 7-7 7 7"/><path d="M12 19V5"/>',
    chevDown: '<path d="m6 9 6 6 6-6"/>',
    chevUp: '<path d="m18 15-6-6-6 6"/>',
    chevLeft: '<path d="m15 18-6-6 6-6"/>',
    chevRight: '<path d="m9 18 6-6-6-6"/>',
    plan: '<rect x="3" y="5" width="6" height="6" rx="1"/><path d="m3 17 2 2 4-4"/><path d="M13 6h8"/><path d="M13 12h8"/><path d="M13 18h8"/>',
    compact: '<path d="M4 14h6v6"/><path d="M20 10h-6V4"/><path d="m14 10 7-7"/><path d="m3 21 7-7"/>',
    todo: '<path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/>',
    attach: '<path d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 18 8.84l-8.59 8.57a2 2 0 0 1-2.83-2.83l8.49-8.48"/>',
    exam: '<path d="M9 3h6l1 2h3v16H5V5h3z"/><path d="m9 12 2 2 4-4"/><path d="M9 18h6"/>',
    focus: '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2 2"/><path d="M10 2h4"/>',
    emoticon: '<circle cx="12" cy="12" r="10"/><path d="M8 14s1.5 2 4 2 4-2 4-2"/><line x1="9" x2="9.01" y1="9" y2="9"/><line x1="15" x2="15.01" y1="9" y2="9"/>',
    study: '<path d="M21.42 10.922a1 1 0 0 0-.019-1.838L12.83 5.18a2 2 0 0 0-1.66 0L2.6 9.08a1 1 0 0 0 0 1.832l8.57 3.908a2 2 0 0 0 1.66 0z"/><path d="M22 10v6"/><path d="M6 12.5V16a6 3 0 0 0 12 0v-3.5"/>',
    companion: '<path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/>',
    feynman: '<path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" x2="12" y1="19" y2="22"/>',
    audio: '<path d="M3 14h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-7a9 9 0 0 1 18 0v7a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3"/>',
});

function svgIcon(name, size = 14) {
    return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${SVG_ICONS[name] || SVG_ICONS.doc}</svg>`;
}

const RAW_SLASH_COMMANDS = Object.freeze([
    {
        group: 'compose',
        name: 'attach',
        title: '添加附件 / 图片',
        alias: '上传',
        description: '从本地选择图片、PDF、文档或代码附带发送',
        icon: 'attach',
    },
    {
        group: 'compose',
        name: 'emoticon',
        title: '插入表情',
        alias: '表情',
        description: '打开本地学习表情包面板',
        icon: 'emoticon',
    },
    {
        group: 'learning',
        name: 'goal',
        title: '设置学习目标',
        alias: '/goal',
        description: '写入 DSH 持久目标并显示在输入框上方',
        icon: 'goal',
        acceptsArgs: true,
    },
    {
        group: 'learning',
        name: 'plan',
        title: '教学计划模式',
        alias: '/plan',
        description: '开启或关闭 DSH 计划模式（先拆解分步方案再执行）',
        icon: 'plan',
        acceptsArgs: true,
    },
    {
        group: 'learning',
        name: 'study',
        title: '引导学',
        alias: '/study',
        description: '开启或关闭防代写引导学：先提问诊断卡点再分步启发',
        icon: 'study',
        acceptsArgs: true,
    },
    {
        group: 'learning',
        name: 'companion',
        title: '一节一节学伴读',
        alias: '/companion',
        description: '在右侧伴读画布打开分节讲义、KaTeX 公式与先试一题',
        icon: 'companion',
    },
    {
        group: 'learning',
        name: 'mindmap',
        title: '交互式思维导图',
        alias: '/mindmap',
        description: '生成 可折叠导图，点节点一键追问',
        icon: 'concept',
    },
    {
        group: 'learning',
        name: 'audio',
        title: '双人听讲概览',
        alias: '/audio',
        description: '生成学姐 Unico × 同学小研播客对话脚本与语音朗读',
        icon: 'audio',
    },
    {
        group: 'learning',
        name: 'briefing',
        title: '考前速查指南',
        alias: '/briefing',
        description: '生成可搜术语表、易错避坑清单与主动回忆简答题',
        icon: 'todo',
    },
    {
        group: 'learning',
        name: 'feynman',
        title: '费曼自述检验',
        alias: '/feynman',
        description: '合上笔记用自己的话讲一遍，实时评估核心概念覆盖度',
        icon: 'feynman',
    },
    {
        group: 'learning',
        name: 'quest',
        title: '互动闯关实验',
        alias: '/quest',
        description: '切到分屏闯关或 3D/光路实验台',
        icon: 'quest',
    },
    {
        group: 'learning',
        name: 'ask',
        title: '卡点诊断卡',
        alias: '/ask',
        description: '打开交互式提问卡，定制讲解策略',
        icon: 'ask',
    },
    {
        group: 'learning',
        name: 'skill',
        title: '学科讲法',
        alias: '/skill',
        description: '按学科专属方法拆题，也可自建讲法',
        icon: 'companion',
    },
    {
        group: 'learning',
        name: 'workflow',
        title: '场景工作流',
        alias: '/workflow',
        description: '一键启动精读、刷题订正、作文升格与教学包',
        icon: 'study',
    },
    {
        group: 'learning',
        name: 'team',
        title: '教研会诊',
        alias: '/team',
        description: '请多位学科助手分工诊断、验算和出变式',
        icon: 'study',
    },
    {
        group: 'learning',
        name: 'handout',
        title: '导出讲义',
        alias: '/handout',
        description: '把本轮对话整理成干净的复盘讲义或 PDF',
        icon: 'doc',
    },
    {
        group: 'learning',
        name: 'today',
        title: '开始今日学习',
        alias: '/today',
        description: '把到期复习、薄弱点和一点新内容排成一节交错练习，填进输入框',
        icon: 'todo',
    },
    {
        group: 'learning',
        name: 'preview',
        title: '课前预习',
        alias: '/preview',
        description: '下节课要学的先看十分钟：讲什么、旧知识查漏、带着问题去听',
        icon: 'companion',
        acceptsArgs: true,
    },
    {
        group: 'learning',
        name: 'recap',
        title: '课后复盘',
        alias: '/recap',
        description: '刚上完的课先自己回忆，再查漏补题',
        icon: 'feynman',
        acceptsArgs: true,
    },
    {
        group: 'learning',
        name: 'board',
        title: '草稿白板',
        alias: '/board',
        description: '画几何辅助线、受力图并发给 Unico 批改',
        icon: 'edit',
    },
    {
        group: 'learning',
        name: 'essay',
        title: '作文批改',
        alias: '/essay',
        description: '中英文按量表评分与逐句润色',
        icon: 'edit',
    },
    {
        group: 'learning',
        name: 'exam',
        title: '闭卷自测',
        alias: '/exam',
        description: '用自己的复习卡出一张限时小卷，交卷后看对错并排好复习',
        icon: 'exam',
        acceptsArgs: true,
    },
    {
        group: 'learning',
        name: 'focus',
        title: '专注一轮',
        alias: '/focus',
        description: '开一轮专注计时（默认 25 分钟），可写上这轮要做什么',
        icon: 'focus',
        acceptsArgs: true,
    },
    {
        group: 'learning',
        name: 'fsrs',
        title: '智能防遗忘复习',
        alias: '/fsrs',
        description: '打开复习计划与掌握情况',
        icon: 'fsrs',
    },
    {
        group: 'dsh',
        name: 'recall',
        title: '记忆联想',
        alias: '/recall',
        description: '看看 Unico 从记忆里联想到了哪些内容',
        icon: 'wave',
    },
    {
        group: 'dsh',
        name: 'compact',
        title: '压缩上下文历史',
        alias: '/compact',
        description: '运行 DSH Compaction 裁剪长工具输出并摘要历史',
        icon: 'compact',
    },
    {
        group: 'dsh',
        name: 'fork',
        title: '分叉会话分支',
        alias: '/fork',
        description: '从当前 DSH JSONL 会话创建可视探索分支',
        icon: 'fork',
    },
    {
        group: 'dsh',
        name: 'inspector',
        title: 'DSH 引擎与插件',
        alias: '/inspector',
        description: '打开学习引擎与插件监控中心',
        icon: 'inspector',
    },
    {
        group: 'dsh',
        name: 'keys',
        title: '快捷键',
        alias: '/keys',
        description: '查看全部快捷指令与键盘快捷键',
        icon: 'ask',
    },
    {
        group: 'dsh',
        name: 'privacy',
        title: '无痕模式',
        alias: '/privacy',
        description: '临时暂停记忆读写，不留痕迹',
        icon: 'wave',
    },
    {
        group: 'quick',
        name: 'thinking',
        title: '回答方式',
        alias: '/thinking',
        description: '在快速回答和想清楚再答之间切换',
        icon: 'thinking',
    },
    {
        group: 'quick',
        name: 'new',
        title: '新课题',
        alias: '/new',
        description: '在当前学科下开一个新课题',
        icon: 'newTopic',
    },
]);

// Learning commands take their name, hint and group (今天 / 理解 / 练习 / 复习 /
// 更多) from uiCopy.zh.js so the "/" menu and the command palette agree.
const SLASH_COMMANDS = Object.freeze(RAW_SLASH_COMMANDS.map((cmd) => {
    const copy = UI_COMMANDS[cmd.name];
    return copy ? Object.freeze({ ...cmd, group: copy.group, title: copy.title, description: copy.hint }) : cmd;
}));

const SLASH_GROUP_ORDER = Object.freeze(['compose', 'today', 'understand', 'practice', 'review', 'quick', 'more']);

const SLASH_GROUP_TITLES = Object.freeze({
    compose: '添加内容',
    ...UI_GROUPS,
    quick: '快捷操作',
});

const CONTEXT_RING_RADIUS = 5.5;
const CONTEXT_RING_CIRCUMFERENCE = 2 * Math.PI * CONTEXT_RING_RADIUS;

export function createDshComposerController(deps = {}) {
    const {
        store,
        el,
        chatAPI,
        ui,
        windowObj = window,
        documentObj = document,
        composerController,
        getCurrentSelectedItem = () => store?.getState?.()?.session?.currentSelectedItem,
        getCurrentTopicId = () => store?.getState?.()?.session?.currentTopicId,
        getCurrentTopicName = () => '',
        getCurrentChatHistory = () => store?.getState?.()?.session?.currentChatHistory || [],
        getTopicDocuments = () => store?.getState?.()?.source?.topicDocuments || [],
        getTopicNotes = () => store?.getState?.()?.notes?.topicNotes || [],
        autoResizeTextarea = () => {},
        onOpenQuest = () => {},
        onOpenFsrs = () => {},
        onOpenSkills = () => {},
        onExportHandout = () => {},
        onOpenWhiteboard = () => {},
        onOpenShortcuts = () => {},
        onTeamSnapshot = () => {},
        onOpenInspector = () => {},
        onCreateNewTopic = () => {},
        onSwitchChatMode = () => {},
        onForkTopic = null,
        onForkSuccess = () => {},
        getGlobalSettings = () => store?.getState?.()?.settings?.settings || {},
    } = deps;

    let menuState = MENU_CLOSED;
    let activeGoal = null;
    let goalEditing = false;
    let goalDraft = '';
    let goalCreating = false;
    let goalBusy = false;

    let planModeActive = false;
    let planModeBusy = false;
    let studyModeEnabled = false;
    let studyModeLevel = 'gentle';
    let activeTodos = [];
    let todoCollapsed = true;
    let compactBusy = false;

    let queuedItems = [];
    let queueCollapsed = true;
    let queueEditingId = null;
    let queueEditDraft = '';
    let queueSeq = 0;

    let activeQuestion = null; // { mode: 'dsh' | 'local', questionId, questions, index, drafts, minimized, busy, error }
    let contextMetrics = null;
    let sessionInsights = null;
    let turnNavFilter = '';
    let contextPopoverOpen = false;
    let cachedConcepts = [];
    let lastLoadedTopicKey = '';
    let dragDepth = 0;

    const getById = (id) => documentObj.getElementById(id);

    function getActiveTopicParams() {
        const agent = getCurrentSelectedItem?.() || {};
        const topicId = getCurrentTopicId?.() || '';
        return {
            agentId: agent?.id || '',
            agentName: agent?.name || '',
            topicId: topicId || '',
            topicName: getCurrentTopicName?.() || '',
        };
    }

    function isStreamingActive() {
        return Boolean(store?.getState?.()?.composer?.activeRequestId);
    }

    function showToast(msg, type = 'info') {
        ui?.showToastNotification?.(msg, type, 3200);
    }

    // -------------------------------------------------------------------------
    // 1. Trigger Menu (`/` Slash Commands + `@` Sources/Notes/Concepts)
    // -------------------------------------------------------------------------
    function renderTriggerMenu() {
        const host = getById('dshTriggerMenu');
        const launcherBtn = getById('dshCommandLauncherBtn');
        if (!host) return;

        if (!menuState.open) {
            host.classList.add('hidden');
            host.innerHTML = '';
            launcherBtn?.setAttribute('aria-expanded', 'false');
            return;
        }

        launcherBtn?.setAttribute('aria-expanded', menuState.hit?.trigger === '/' ? 'true' : 'false');
        const sectionsHtml = menuState.groups
            .filter((g) => g.status === 'ready' && g.items.length > 0)
            .map((group) => {
                const titleHtml = group.showGroupTitle && group.title
                    ? `<div class="dsh-trigger-menu__section">${escapeHtml(group.title)}</div>`
                    : '';
                const rowsHtml = group.items.map((item, idx) => {
                    const active = menuState.highlight?.source === group.source
                        && menuState.highlight?.index === idx;
                    return `
                        <button type="button"
                            class="dsh-trigger-menu__item ${active ? 'is-active' : ''}"
                            role="option"
                            aria-selected="${active ? 'true' : 'false'}"
                            data-trigger-source="${escapeHtml(group.source)}"
                            data-trigger-index="${idx}">
                            <span class="dsh-trigger-menu__icon">${svgIcon(item.icon || 'doc', 14)}</span>
                            <span class="dsh-trigger-menu__name">${escapeHtml(item.title || item.name)}</span>
                            ${item.alias ? `<span class="dsh-trigger-menu__alias">${escapeHtml(item.alias)}</span>` : ''}
                            ${item.description ? `<span class="dsh-trigger-menu__desc">${escapeHtml(item.description)}</span>` : ''}
                        </button>
                    `;
                }).join('');
                return `${titleHtml}${rowsHtml}`;
            }).join('');

        if (!sectionsHtml) {
            host.classList.add('hidden');
            host.innerHTML = '';
            return;
        }

        const triggerHint = menuState.hit?.trigger === '@'
            ? '引用资料 / 历史话题 / 笔记 / 知识点 · ↑↓ 选择 · Enter 插入'
            : menuState.hit?.fromLauncher
                ? '快速添加内容或启动本课工具 · 输入 / 查看全部指令'
                : '快捷指令 · ↑↓ 选择 · Enter 执行';

        host.innerHTML = `
            <div class="dsh-trigger-menu__viewport" role="listbox">${sectionsHtml}</div>
            <div class="dsh-trigger-menu__hint">${escapeHtml(triggerHint)}</div>
        `;
        host.classList.remove('hidden');
        syncScrollToBottomButton();

        // Keep highlighted row visible inside viewport
        const activeEl = host.querySelector('.dsh-trigger-menu__item.is-active');
        if (activeEl && typeof activeEl.scrollIntoView === 'function') {
            activeEl.scrollIntoView({ block: 'nearest' });
        }
    }

    function closeTriggerMenu() {
        menuState = menuReduce(menuState, { type: 'close' });
        renderTriggerMenu();
        syncScrollToBottomButton();
    }

    async function ensureConceptsLoaded() {
        if (cachedConcepts.length > 0 || typeof chatAPI?.dshGetFsrsDashboard !== 'function') {
            return cachedConcepts;
        }
        try {
            const res = unwrapIpc(await chatAPI.dshGetFsrsDashboard({}));
            cachedConcepts = Array.isArray(res?.concepts) ? res.concepts : [];
        } catch (_err) {
            cachedConcepts = [];
        }
        return cachedConcepts;
    }

    function buildLauncherGroups() {
        const pick = (names) => names
            .map((name) => SLASH_COMMANDS.find((cmd) => cmd.name === name))
            .filter(Boolean);
        return [
            {
                source: 'slash:compose',
                title: '添加内容',
                items: pick(['attach', 'board', 'emoticon']),
            },
            {
                source: 'slash:understand',
                title: '本课常用',
                items: pick(['study', 'skill', 'team', 'goal', 'handout']),
            },
        ].filter((g) => g.items.length > 0);
    }

    const DEV_ONLY_SLASH_COMMANDS = new Set(['inspector', 'compact', 'fork']);

    function buildSlashGroups(query = '', { fromLauncher = false } = {}) {
        const q = String(query || '').trim().toLowerCase();
        if (fromLauncher && !q) {
            return buildLauncherGroups();
        }
        const isDevMode = store?.getState?.()?.settings?.settings?.developerMode === true;
        const filtered = SLASH_COMMANDS.filter((cmd) => {
            if (!q) {
                return isDevMode || !DEV_ONLY_SLASH_COMMANDS.has(cmd.name);
            }
            return cmd.name.toLowerCase().includes(q)
                || cmd.title.toLowerCase().includes(q)
                || cmd.description.toLowerCase().includes(q);
        });
        const byGroup = new Map();
        for (const cmd of filtered) {
            if (!byGroup.has(cmd.group)) byGroup.set(cmd.group, []);
            byGroup.get(cmd.group).push(cmd);
        }
        return SLASH_GROUP_ORDER
            .filter((g) => byGroup.has(g))
            .map((g) => ({
                source: `slash:${g}`,
                title: SLASH_GROUP_TITLES[g] || g,
                items: byGroup.get(g),
            }));
    }

    async function buildMentionGroups(query = '') {
        const q = String(query || '').trim().toLowerCase();
        const docs = Array.isArray(getTopicDocuments?.()) ? getTopicDocuments() : [];
        const notes = Array.isArray(getTopicNotes?.()) ? getTopicNotes() : [];
        const concepts = await ensureConceptsLoaded();

        const matches = (label, extra = '') => {
            if (!q) return true;
            return `${label} ${extra}`.toLowerCase().includes(q);
        };

        const docItems = docs
            .filter((d) => matches(d?.name || d?.fileName || '', d?.summary || ''))
            .slice(0, 6)
            .map((d) => ({
                kind: 'source',
                name: d.name || d.fileName || '未命名资料',
                title: d.name || d.fileName || '未命名资料',
                description: d.status === 'ready' ? '当前话题来源' : '学习资料',
                icon: 'doc',
                ref: d,
            }));

        const noteItems = notes
            .filter((n) => matches(n?.title || '', n?.content || ''))
            .slice(0, 5)
            .map((n) => ({
                kind: 'note',
                name: n.title || '学习笔记',
                title: n.title || '学习笔记',
                description: '我的笔记',
                icon: 'note',
                ref: n,
            }));

        const conceptItems = concepts
            .filter((c) => matches(c?.label || c?.name || c?.title || c?.id || '', `${c?.subject || ''} ${c?.description || ''}`))
            .slice(0, 6)
            .map((c) => {
                const displayName = c.label || c.name || c.title || c.id;
                return {
                    kind: 'concept',
                    name: displayName,
                    title: displayName,
                    alias: c.subject || '',
                    description: `掌握度 ${Math.round((Number(c.mastery ?? 0.5)) * 100)}%`,
                    icon: 'concept',
                    ref: c,
                };
            });

        const topics = Array.isArray(store?.getState?.()?.session?.topics)
            ? store.getState().session.topics
            : [];
        const currentTopicId = getCurrentTopicId?.() || '';
        const topicItems = filterReferenceTopics(topics, currentTopicId, q, 5).map((t) => ({
            kind: 'topic',
            name: t.name,
            title: t.name,
            description: '引用历史对话要点',
            icon: 'fork',
            ref: t,
        }));

        const groups = [];
        if (docItems.length) groups.push({ source: 'mention:docs', title: '资料', items: docItems });
        if (topicItems.length) groups.push({ source: 'mention:topics', title: '历史话题', items: topicItems });
        if (noteItems.length) groups.push({ source: 'mention:notes', title: '我的笔记', items: noteItems });
        if (conceptItems.length) groups.push({ source: 'mention:concepts', title: '知识点', items: conceptItems });
        return groups;
    }

    async function syncTriggerFromInput(forceOpenSlash = false) {
        const input = el?.messageInput;
        if (!input || input.disabled) {
            closeTriggerMenu();
            return;
        }
        const draft = String(input.value || '');
        const caret = typeof input.selectionStart === 'number' ? input.selectionStart : draft.length;

        let hit = detectTrigger(draft, caret, { tier: 'plain' });
        if (!hit && forceOpenSlash) {
            hit = {
                trigger: '/',
                query: '',
                quoted: false,
                position: draft.trim() === '' ? 'leading' : 'inline',
                span: { start: caret, end: caret },
                fromLauncher: true,
            };
        }

        if (!hit) {
            closeTriggerMenu();
            return;
        }

        if (hit.trigger === '/') {
            const slashGroups = buildSlashGroups(hit.query, { fromLauncher: Boolean(hit.fromLauncher) });
            if (slashGroups.length === 0) {
                closeTriggerMenu();
                return;
            }
            const seeded = seedGroups(menuState, slashGroups.map((g) => ({ name: g.source, title: g.title })));
            let next = menuReduce(seeded, { type: 'hit', hit });
            const gen = next.generation;
            for (const g of slashGroups) {
                next = menuReduce(next, { type: 'source-settled', generation: gen, source: g.source, items: g.items });
            }
            menuState = next;
            renderTriggerMenu();
            return;
        }

        if (hit.trigger === '@') {
            const mentionGroups = await buildMentionGroups(hit.query);
            if (mentionGroups.length === 0) {
                closeTriggerMenu();
                return;
            }
            const seeded = seedGroups(menuState, mentionGroups.map((g) => ({ name: g.source, title: g.title })));
            let next = menuReduce(seeded, { type: 'hit', hit });
            const gen = next.generation;
            for (const g of mentionGroups) {
                next = menuReduce(next, { type: 'source-settled', generation: gen, source: g.source, items: g.items });
            }
            menuState = next;
            renderTriggerMenu();
        }
    }

    function getHighlightedMenuItem() {
        if (!menuState.open || !menuState.highlight) return null;
        const group = menuState.groups.find((g) => g.source === menuState.highlight.source);
        return group?.items?.[menuState.highlight.index] || null;
    }

    function stripHitSpanFromInput(hit) {
        const input = el?.messageInput;
        if (!input || !hit || hit.fromLauncher) return;
        const val = String(input.value || '');
        const before = val.slice(0, hit.span.start);
        const after = val.slice(hit.span.end);
        input.value = `${before}${after}`.replace(/^\s+/, '');
        const nextPos = Math.min(before.length, input.value.length);
        input.setSelectionRange?.(nextPos, nextPos);
        autoResizeTextarea(input);
    }

    async function executeSlashCommand(commandName, argsText = '') {
        const name = String(commandName || '').trim().toLowerCase();
        const args = String(argsText || '').trim();
        const ctxParams = getActiveTopicParams();

        switch (name) {
        case 'attach':
            el?.attachFileBtn?.click?.();
            return true;
        case 'emoticon':
            el?.emoticonTriggerBtn?.click?.();
            return true;
        case 'goal': {
            if (args) {
                await submitGoalValue(args);
            } else {
                openGoalCreator();
            }
            return true;
        }
        case 'plan': {
            const lower = args.toLowerCase();
            if (lower === 'off' || lower === '关闭') {
                await togglePlanMode(false);
            } else if (lower === 'on' || lower === '开启') {
                await togglePlanMode(true);
            } else {
                await togglePlanMode(!planModeActive);
                if (args && el?.messageInput) {
                    el.messageInput.value = args;
                    autoResizeTextarea(el.messageInput);
                }
            }
            return true;
        }
        case 'study': {
            const lower = args.toLowerCase();
            if (lower === 'off' || lower === '关闭') {
                toggleStudyMode(false);
            } else if (lower === 'strict' || lower === '严格') {
                toggleStudyMode(true, 'strict');
            } else if (lower === 'on' || lower === '开启' || lower === 'gentle') {
                toggleStudyMode(true, 'gentle');
            } else {
                toggleStudyMode(!studyModeEnabled);
                if (args && el?.messageInput) {
                    el.messageInput.value = args;
                    autoResizeTextarea(el.messageInput);
                }
            }
            return true;
        }
        case 'compact': {
            await compactCurrentSession();
            return true;
        }
        case 'quest':
            onOpenQuest?.();
            return true;
        case 'companion':
            documentObj.dispatchEvent(new CustomEvent('unistudy:open-companion', { detail: { presetId: args } }));
            return true;
        case 'mindmap':
            documentObj.dispatchEvent(new CustomEvent('unistudy:open-mindmap'));
            return true;
        case 'audio':
            documentObj.dispatchEvent(new CustomEvent('unistudy:open-audio-overview'));
            return true;
        case 'briefing':
            documentObj.dispatchEvent(new CustomEvent('unistudy:open-exam-briefing'));
            return true;
        case 'feynman':
            documentObj.dispatchEvent(new CustomEvent('unistudy:open-feynman'));
            return true;
        case 'exam':
            documentObj.dispatchEvent(new CustomEvent('unistudy:open-selftest', {
                detail: { subject: ctxParams.agentName || '', args },
            }));
            return true;
        case 'focus':
            documentObj.dispatchEvent(new CustomEvent('unistudy:start-focus', { detail: { args } }));
            return true;
        case 'fsrs':
            onOpenFsrs?.();
            return true;
        case 'today': {
            let dashboard = {};
            try {
                if (typeof chatAPI?.dshGetFsrsDashboard === 'function') {
                    // Only this subject's own cards: example data stays out of the day's plan.
                    dashboard = unwrapIpc(await chatAPI.dshGetFsrsDashboard({
                        subject: ctxParams.agentName || '',
                        excludeDemo: true,
                    })) || {};
                }
            } catch (_err) {
                dashboard = {};
            }
            const exam = upcomingExam(store?.getState?.()?.settings?.settings?.examPlans, {
                subject: ctxParams.agentName || '',
            });
            const plan = buildDailySessionPlan(dashboard, { ...dailyOptionsForExam(exam), exam });
            rememberPlannedCardIds(plan.reviews.map((r) => r.cardId));
            if (el?.messageInput) {
                el.messageInput.value = buildDailySessionRequest(plan);
                autoResizeTextarea(el.messageInput);
                el.messageInput.focus?.();
                el.messageInput.dispatchEvent?.(new Event('input', { bubbles: true }));
            }
            if (exam && examStage(exam.days) === EXAM_STAGE.SPRINT) {
                // Last three days: a closed-book self-test first; the weak-spot plan waits in the composer.
                documentObj.dispatchEvent(new CustomEvent('unistudy:open-selftest', {
                    detail: { subject: ctxParams.agentName || '', args: '' },
                }));
                showToast(`${formatExamCountdown(exam)}，先做一套闭卷自测；补薄弱点的请求已填好`, 'info');
                return true;
            }
            showToast(plan.isEmpty ? '今天没有到期复习，已填好“先摸底”的请求' : `今日学习已排好（约 ${plan.minutes} 分钟），确认后发送`, 'info');
            return true;
        }
        case 'preview':
        case 'recap': {
            const subject = ctxParams.agentName || '';
            const topic = resolveClassTopic(args, getCurrentTopicName?.() || '');
            const sources = (getTopicDocuments?.() || []).map((doc) => doc?.name || doc?.title || doc?.fileName || '');
            const exam = upcomingExam(store?.getState?.()?.settings?.settings?.examPlans, { subject });
            let request;
            if (name === 'preview') {
                let dashboard = {};
                try {
                    if (typeof chatAPI?.dshGetFsrsDashboard === 'function') {
                        dashboard = unwrapIpc(await chatAPI.dshGetFsrsDashboard({ subject, excludeDemo: true })) || {};
                    }
                } catch (_err) {
                    dashboard = {};
                }
                request = buildPreviewRequest({ topic, sources, weakConcepts: weakConceptLabels(dashboard), exam });
            } else {
                request = buildRecapRequest({ topic, sources, exam });
            }
            if (el?.messageInput) {
                el.messageInput.value = request;
                autoResizeTextarea(el.messageInput);
                el.messageInput.focus?.();
                el.messageInput.dispatchEvent?.(new Event('input', { bubbles: true }));
            }
            showToast(name === 'preview' ? '课前预习卡已填好，可以改课名后发送' : '课后复盘已填好，确认后发送', 'info');
            return true;
        }
        case 'recall':
            onOpenInspector?.('vcp');
            return true;
        case 'inspector':
            onOpenInspector?.('runtime');
            return true;
        case 'ask':
            openLocalSocraticQuestionComposer();
            return true;
        case 'skill':
            onOpenSkills?.('skills');
            return true;
        case 'workflow':
            onOpenSkills?.('workflows');
            return true;
        case 'team':
            onOpenSkills?.('team');
            return true;
        case 'handout':
            await onExportHandout?.();
            return true;
        case 'board':
            onOpenWhiteboard?.();
            return true;
        case 'essay':
            documentObj.dispatchEvent(new CustomEvent('unistudy:open-essay'));
            return true;
        case 'privacy':
            documentObj.dispatchEvent(new CustomEvent('unistudy:toggle-privacy'));
            return true;
        case 'keys':
            onOpenShortcuts?.();
            return true;
        case 'fork': {
            if (!ctxParams.agentId || !ctxParams.topicId) {
                showToast('请先选择一个学习话题后再分叉会话。', 'warning');
                return true;
            }
            if (typeof onForkTopic === 'function') {
                await onForkTopic({ upToMessageId: '' });
                return true;
            }
            try {
                const res = unwrapIpc(await chatAPI?.dshForkTopicSession?.({
                    agentId: ctxParams.agentId,
                    topicId: ctxParams.topicId,
                }));
                if (res?.childSessionId) {
                    showToast(`已从 DSH 会话分叉探索分支（继承 seq=${res.seq ?? 0}）`, 'success');
                    onForkSuccess?.(res);
                }
            } catch (err) {
                showToast(`会话分叉失败：${err?.message || err}`, 'error');
            }
            return true;
        }
        case 'thinking': {
            const cur = store?.getState?.()?.composer?.chatModelMode === 'thinking' ? 'fast' : 'thinking';
            onSwitchChatMode?.(cur);
            showToast(`已切换为「${cur === 'thinking' ? '深度思考' : '快速'}」模式`, 'info');
            return true;
        }
        case 'new':
            onCreateNewTopic?.();
            return true;
        default:
            return false;
        }
    }

    async function acceptMenuItem(item) {
        const hit = menuState.hit;
        closeTriggerMenu();
        if (!item || !hit) return;

        if (hit.trigger === '/') {
            stripHitSpanFromInput(hit);
            const remaining = String(el?.messageInput?.value || '').trim();
            if (item.name === 'goal' && remaining) {
                el.messageInput.value = '';
                autoResizeTextarea(el.messageInput);
                await executeSlashCommand('goal', remaining);
                return;
            }
            await executeSlashCommand(item.name, '');
            return;
        }

        if (hit.trigger === '@') {
            const input = el?.messageInput;
            if (!input) return;
            const token = formatMentionToken(item.name, hit.quoted);
            const val = String(input.value || '');
            const before = val.slice(0, hit.span.start);
            const after = val.slice(hit.span.end);
            const spacer = after.startsWith(' ') ? '' : ' ';
            input.value = `${before}${token}${spacer}${after}`;
            const nextPos = before.length + token.length + spacer.length;
            input.focus?.();
            input.setSelectionRange?.(nextPos, nextPos);
            autoResizeTextarea(input);

            if (item.kind === 'source' && item.ref) {
                composerController?.injectSelection?.({
                    documentId: item.ref.id || item.ref.documentId || '',
                    documentName: item.title,
                    selectionText: item.ref.summary || `引用学习来源《${item.title}》作为本轮回答依据。`,
                });
            } else if (item.kind === 'topic' && item.ref?.id) {
                const { agentId } = getActiveTopicParams();
                let excerpt = `【跨话题只读引用 · 《${item.title}》】`;
                if (agentId && typeof chatAPI?.getChatHistoryPage === 'function') {
                    try {
                        const page = await chatAPI.getChatHistoryPage(agentId, item.ref.id, { limit: 12 });
                        const msgs = Array.isArray(page?.messages)
                            ? page.messages
                            : (Array.isArray(page) ? page : []);
                        excerpt = buildCrossSessionExcerpt(item.title, msgs);
                    } catch (_err) {
                        // Fall back to lightweight title reference
                    }
                }
                composerController?.injectSelection?.({
                    documentId: `session-ref:${item.ref.id}`,
                    documentName: `历史话题：${item.title}`,
                    selectionText: excerpt,
                });
                showToast(`已关联历史话题《${item.title}》，本轮回答会自动参考其中要点`, 'info');
            }
        }
    }

    // -------------------------------------------------------------------------
    // 2. DeepSeek Harness `GoalBar` (backed by real `@deepseek-ai/dsh-goal`)
    // -------------------------------------------------------------------------
    function renderGoalBar() {
        const host = getById('dshGoalDock');
        if (!host) return;

        const hasVisibleGoal = Boolean(activeGoal && activeGoal.phase !== 'complete');
        if (!hasVisibleGoal && !goalCreating) {
            host.classList.add('hidden');
            host.innerHTML = '';
            syncScrollToBottomButton();
            return;
        }

        host.classList.remove('hidden');
        syncScrollToBottomButton();

        if (goalEditing || goalCreating) {
            const placeholder = goalCreating
                ? '输入本话题学习目标（如：彻底掌握圆锥体积与直径陷阱），按 Enter 确认…'
                : '修改当前学习目标…';
            host.innerHTML = `
                <div class="dsh-goal-bar" data-goal-bar="editing">
                    <span class="dsh-goal-bar__glyph">${svgIcon('goal', 14)}</span>
                    <input type="text"
                        class="dsh-goal-bar__input"
                        id="dshGoalInlineInput"
                        value="${escapeHtml(goalDraft)}"
                        placeholder="${escapeHtml(placeholder)}"
                        aria-label="编辑学习目标"
                        ${goalBusy ? 'disabled' : ''} />
                    <div class="dsh-goal-bar__actions">
                        <button type="button" class="dsh-goal-bar__icon-btn" data-goal-action="save" title="保存目标" aria-label="保存目标" ${goalBusy ? 'disabled' : ''}>
                            ${svgIcon('check', 14)}
                        </button>
                        <button type="button" class="dsh-goal-bar__icon-btn" data-goal-action="cancel-edit" title="取消" aria-label="取消" ${goalBusy ? 'disabled' : ''}>
                            ${svgIcon('close', 14)}
                        </button>
                    </div>
                </div>
            `;
            const inputEl = getById('dshGoalInlineInput');
            if (inputEl) {
                inputEl.focus();
                inputEl.setSelectionRange?.(inputEl.value.length, inputEl.value.length);
            }
            return;
        }

        const phaseLabel = activeGoal.phase === 'paused'
            ? '目标已暂停'
            : activeGoal.phase === 'blocked'
                ? '目标待处理'
                : '学习目标';
        const isPaused = activeGoal.phase === 'paused';
        const roundsStarted = Number(activeGoal.roundsStarted) || 0;
        const maxRounds = Number(activeGoal.maxGoalRounds) || 0;
        const roundPill = roundsStarted > 0
            ? `<span class="dsh-goal-bar__rounds">第 ${roundsStarted}${maxRounds > 0 ? `/${maxRounds}` : ''} 轮</span>`
            : '';

        host.innerHTML = `
            <div class="dsh-goal-bar" data-goal-bar="${escapeHtml(activeGoal.phase)}">
                <span class="dsh-goal-bar__glyph">${svgIcon('goal', 14)}</span>
                <span class="dsh-goal-bar__label">${escapeHtml(phaseLabel)}</span>
                ${roundPill}
                <span class="dsh-goal-bar__objective" title="${escapeHtml(activeGoal.objective)}">${escapeHtml(activeGoal.objective)}</span>
                <div class="dsh-goal-bar__actions">
                    <button type="button" class="dsh-goal-bar__icon-btn" data-goal-action="complete" title="标记已达成" aria-label="标记已达成" ${goalBusy ? 'disabled' : ''}>
                        ${svgIcon('check', 14)}
                    </button>
                    ${isPaused
                        ? `<button type="button" class="dsh-goal-bar__icon-btn" data-goal-action="resume" title="继续目标" aria-label="继续目标" ${goalBusy ? 'disabled' : ''}>${svgIcon('play', 14)}</button>`
                        : `<button type="button" class="dsh-goal-bar__icon-btn" data-goal-action="pause" title="暂停目标" aria-label="暂停目标" ${goalBusy ? 'disabled' : ''}>${svgIcon('pause', 14)}</button>`}
                    <button type="button" class="dsh-goal-bar__icon-btn" data-goal-action="edit" title="编辑目标" aria-label="编辑目标" ${goalBusy ? 'disabled' : ''}>
                        ${svgIcon('edit', 14)}
                    </button>
                    <button type="button" class="dsh-goal-bar__icon-btn" data-goal-action="clear" title="清除目标" aria-label="清除目标" ${goalBusy ? 'disabled' : ''}>
                        ${svgIcon('trash', 14)}
                    </button>
                </div>
            </div>
        `;
    }

    function openGoalCreator() {
        goalCreating = true;
        goalEditing = false;
        goalDraft = activeGoal?.objective || '';
        renderGoalBar();
        renderActivityHarnessCard();
    }

    async function submitGoalValue(rawText) {
        const objective = String(rawText || '').trim();
        if (!objective) return;
        const { agentId, topicId } = getActiveTopicParams();
        if (!agentId || !topicId) {
            showToast('请先选择一个学习话题。', 'warning');
            return;
        }
        goalBusy = true;
        renderGoalBar();
        try {
            const apiFn = activeGoal && activeGoal.phase !== 'complete' && goalEditing
                ? chatAPI?.dshEditGoal
                : chatAPI?.dshSetGoal;
            const res = unwrapIpc(await apiFn?.({ agentId, topicId, objective }));
            activeGoal = res?.goal || null;
            goalCreating = false;
            goalEditing = false;
            goalDraft = '';
            showToast('已更新学习目标', 'success');
        } catch (err) {
            showToast(`保存学习目标失败：${err?.message || err}`, 'error');
        } finally {
            goalBusy = false;
            renderGoalBar();
            renderActivityHarnessCard();
        }
    }

    async function refreshGoal() {
        const { agentId, topicId } = getActiveTopicParams();
        if (!agentId || !topicId || typeof chatAPI?.dshGetGoal !== 'function') {
            activeGoal = null;
            renderGoalBar();
            return;
        }
        try {
            const res = unwrapIpc(await chatAPI.dshGetGoal({ agentId, topicId }));
            activeGoal = res?.goal || null;
        } catch (_err) {
            activeGoal = null;
        }
        renderGoalBar();
        renderActivityHarnessCard();
    }

    // -------------------------------------------------------------------------
    // 2b. DeepSeek Harness `PlanMode` + `TodoPanel` + `Compaction`
    // -------------------------------------------------------------------------
    function renderActivityHarnessCard() {
        const host = getById('v3ActivityHarnessCard');
        if (!host) return;
        const hasGoal = Boolean(activeGoal && activeGoal.phase !== 'complete' && activeGoal.objective);
        const todoTotal = Array.isArray(activeTodos) ? activeTodos.length : 0;
        const todoDone = todoTotal > 0 ? activeTodos.filter((t) => t.status === 'completed').length : 0;
        const statusChips = [
            studyModeEnabled
                ? `<span class="v3-activity-chip v3-activity-chip--active">引导学·${escapeHtml(STUDY_MODE_LEVELS[studyModeLevel]?.label || '循序启发')}</span>`
                : '',
            planModeActive
                ? '<span class="v3-activity-chip v3-activity-chip--active">计划模式</span>'
                : '',
            todoTotal > 0
                ? `<span class="v3-activity-chip">待办 ${todoDone}/${todoTotal}</span>`
                : '',
        ].filter(Boolean).join('');

        if (!hasGoal) {
            host.innerHTML = `
                <div class="v3-activity-section__head v3-activity-section__head--compact">
                    <span>本课目标</span>
                    <div class="v3-activity-card__chips">
                        ${statusChips}
                        <button type="button" class="v3-micro-pill-btn" data-activity-action="open-goal">+ 设定目标</button>
                    </div>
                </div>
            `;
            return;
        }

        host.innerHTML = `
            <div class="v3-activity-section__head">
                <span>本课目标</span>
                <div class="v3-activity-card__chips">${statusChips}</div>
            </div>
            <div class="v3-activity-card">
                <p class="v3-activity-card__goal">${escapeHtml(activeGoal.objective)}</p>
                <div class="v3-activity-card__actions">
                    <button type="button" class="v3-micro-pill-btn" data-activity-action="open-goal">编辑目标</button>
                </div>
            </div>
        `;
    }

    function getStudyModeStorage() {
        try {
            return windowObj?.localStorage || null;
        } catch (_err) {
            return null;
        }
    }

    function syncStudyModeToStore() {
        store?.patchState?.('composer', {
            studyModeEnabled,
            studyModeLevel,
            // A pending "看完整解析" never carries over to another topic or level.
            studyModeUnlockNext: false,
        });
    }

    function renderStudyModeControls() {
        const btn = getById('dshStudyModeBtn');
        const unlockBtn = getById('dshStudyUnlockChipBtn');
        const levelMeta = STUDY_MODE_LEVELS[studyModeLevel] || STUDY_MODE_LEVELS.gentle;
        const unlockPending = store?.getState?.()?.composer?.studyModeUnlockNext === true;
        const examActive = store?.getState?.()?.composer?.examActive === true;
        const history = getCurrentChatHistory?.() || [];
        const hasAssistantTurn = Array.isArray(history) && history.some((m) => m && m.role === 'assistant');

        if (btn) {
            btn.disabled = Boolean(el?.messageInput?.disabled);
            btn.classList.toggle('is-active', studyModeEnabled);
            btn.classList.toggle('is-strict', studyModeEnabled && studyModeLevel === 'strict');
            btn.setAttribute('aria-pressed', studyModeEnabled ? 'true' : 'false');
            const labelSpan = btn.querySelector('span:last-child');
            if (labelSpan) {
                labelSpan.textContent = studyModeEnabled && studyModeLevel === 'strict'
                    ? '引导学·只给提示'
                    : '引导学';
            }
            btn.title = studyModeEnabled
                ? `引导学已开启（${studyModeLevel === 'strict' ? '只给提示' : '分步引导'}）· 点击关闭，右键切换强度`
                : '开启引导学 (/study)：先问卡点再一步步启发，不直接给答案';
        }
        if (unlockBtn) {
            const showUnlock = Boolean(studyModeEnabled && !examActive && (unlockPending || hasAssistantTurn));
            unlockBtn.classList.toggle('hidden', !showUnlock);
            unlockBtn.disabled = Boolean(el?.messageInput?.disabled);
            unlockBtn.classList.toggle('is-active', unlockPending);
            unlockBtn.setAttribute('aria-pressed', unlockPending ? 'true' : 'false');
            const span = unlockBtn.querySelector('span');
            if (span) {
                span.textContent = unlockPending ? '下条给解析 ×' : '直接看解析';
            }
            unlockBtn.title = unlockPending
                ? '下一条回复将给出完整解析（点击取消，恢复分步引导）'
                : '卡住了？下一条回复直接给出完整解析，并自动加入明日重做巩固';
        }
        // First-Principles De-clutter: never render a permanent 44px green banner above the input box.
        const host = getById('dshStudyModeBanner');
        if (host) {
            host.classList.add('hidden');
            host.innerHTML = '';
        }
        renderActivityHarnessCard();
    }

    function refreshStudyMode() {
        const { agentId, topicId } = getActiveTopicParams();
        const key = buildStudyModeTopicKey(agentId, topicId);
        const persisted = readPersistedStudyMode(getStudyModeStorage(), key, { agentName: getActiveTopicParams().agentName });
        studyModeEnabled = persisted.enabled;
        studyModeLevel = persisted.level;
        syncStudyModeToStore();
        renderStudyModeControls();
    }

    function toggleStudyMode(targetEnabled, targetLevel) {
        const { agentId, topicId } = getActiveTopicParams();
        if (!agentId || !topicId) {
            showToast('请先选择一条对话。', 'warning');
            return;
        }
        studyModeEnabled = typeof targetEnabled === 'boolean' ? targetEnabled : !studyModeEnabled;
        if (targetLevel) {
            studyModeLevel = normalizeStudyModeLevel(targetLevel);
        }
        const key = buildStudyModeTopicKey(agentId, topicId);
        writePersistedStudyMode(getStudyModeStorage(), key, {
            enabled: studyModeEnabled,
            level: studyModeLevel,
        });
        syncStudyModeToStore();
        renderStudyModeControls();
        const meta = STUDY_MODE_LEVELS[studyModeLevel] || STUDY_MODE_LEVELS.gentle;
        showToast(
            studyModeEnabled
                ? `已开启引导学（${meta.label}）：${meta.shortDesc}`
                : '已关闭引导学，恢复标准讲解模式',
            'info',
        );
    }

    function cycleStudyModeLevel() {
        const nextLevel = studyModeLevel === 'strict' ? 'gentle' : 'strict';
        toggleStudyMode(true, nextLevel);
    }

    function renderPlanModeButton() {
        const btn = getById('dshPlanModeBtn');
        if (btn) {
            btn.disabled = Boolean(el?.messageInput?.disabled) || planModeBusy;
            btn.classList.toggle('is-active', planModeActive);
            btn.setAttribute('aria-pressed', planModeActive ? 'true' : 'false');
            btn.title = planModeActive
                ? '教学计划模式已开启（点击或输入 /plan off 关闭）'
                : '切换教学计划模式 (/plan)：先拆解分步方案再执行';
        }
        renderActivityHarnessCard();
    }

    async function refreshPlanMode() {
        const { agentId, topicId } = getActiveTopicParams();
        if (!agentId || !topicId || typeof chatAPI?.dshGetPlanMode !== 'function') {
            planModeActive = false;
            renderPlanModeButton();
            return;
        }
        try {
            const res = unwrapIpc(await chatAPI.dshGetPlanMode({ agentId, topicId }));
            planModeActive = Boolean(res?.pending ?? res?.active);
        } catch (_err) {
            planModeActive = false;
        }
        renderPlanModeButton();
    }

    async function togglePlanMode(targetState) {
        const { agentId, topicId } = getActiveTopicParams();
        if (!agentId || !topicId) {
            showToast('请先选择一个学习话题。', 'warning');
            return;
        }
        if (typeof chatAPI?.dshSetPlanMode !== 'function') return;
        const nextActive = typeof targetState === 'boolean' ? targetState : !planModeActive;
        planModeBusy = true;
        renderPlanModeButton();
        try {
            const res = unwrapIpc(await chatAPI.dshSetPlanMode({ agentId, topicId, active: nextActive }));
            planModeActive = Boolean(res?.pending ?? res?.active ?? nextActive);
            showToast(
                planModeActive
                    ? '已开启教学计划模式：Unico 将先制定分步学习计划待你确认'
                    : '已退出教学计划模式，恢复常规教学对话',
                'info',
            );
        } catch (err) {
            showToast(`切换计划模式失败：${err?.message || err}`, 'error');
        } finally {
            planModeBusy = false;
            renderPlanModeButton();
        }
    }

    function renderTodoDock() {
        const host = getById('dshTodoDock');
        renderActivityHarnessCard();
        if (!host) return;
        if (!Array.isArray(activeTodos) || activeTodos.length === 0) {
            host.classList.add('hidden');
            host.innerHTML = '';
            return;
        }

        const completedCount = activeTodos.filter((t) => t.status === 'completed').length;
        const inProgress = activeTodos.find((t) => t.status === 'in_progress') || null;
        const summaryLabel = inProgress
            ? `进行中：${inProgress.content}`
            : (completedCount === activeTodos.length ? '全部学习步骤已完成' : '待开始学习清单');

        host.classList.remove('hidden');
        host.innerHTML = `
            <div class="dsh-todo-panel">
                <button type="button" class="dsh-todo-panel__header" data-todo-action="toggle" aria-expanded="${!todoCollapsed ? 'true' : 'false'}">
                    <span class="dsh-todo-panel__glyph">${svgIcon('todo', 13)}</span>
                    <span class="dsh-todo-panel__progress">${completedCount}/${activeTodos.length}</span>
                    <span class="dsh-todo-panel__summary" title="${escapeHtml(summaryLabel)}">${escapeHtml(summaryLabel)}</span>
                    <span class="dsh-todo-panel__chevron">${svgIcon(todoCollapsed ? 'chevUp' : 'chevDown', 13)}</span>
                </button>
                ${!todoCollapsed ? `
                    <ul class="dsh-todo-panel__list">
                        ${activeTodos.map((item) => {
                            const status = item.status || 'pending';
                            const glyph = status === 'completed'
                                ? `<span class="dsh-todo-dot dsh-todo-dot--done">${svgIcon('check', 10)}</span>`
                                : status === 'in_progress'
                                    ? '<span class="dsh-todo-dot dsh-todo-dot--active"></span>'
                                    : '<span class="dsh-todo-dot dsh-todo-dot--pending"></span>';
                            return `
                                <li class="dsh-todo-panel__item is-${escapeHtml(status)}">
                                    ${glyph}
                                    <span>${escapeHtml(item.content)}</span>
                                </li>
                            `;
                        }).join('')}
                    </ul>
                ` : ''}
            </div>
        `;
    }

    async function refreshTodos() {
        const { agentId, topicId } = getActiveTopicParams();
        if (!agentId || !topicId || typeof chatAPI?.dshGetTodos !== 'function') {
            activeTodos = [];
            renderTodoDock();
            return;
        }
        try {
            const res = unwrapIpc(await chatAPI.dshGetTodos({ agentId, topicId }));
            activeTodos = Array.isArray(res?.todos) ? res.todos : [];
        } catch (_err) {
            activeTodos = [];
        }
        renderTodoDock();
    }

    async function compactCurrentSession() {
        const { agentId, topicId } = getActiveTopicParams();
        if (!agentId || !topicId) {
            showToast('请先选择一个学习话题后再压缩上下文。', 'warning');
            return;
        }
        if (compactBusy || typeof chatAPI?.dshCompactSession !== 'function') return;
        compactBusy = true;
        renderContextMeter();
        try {
            const settings = getGlobalSettings?.() || {};
            const res = unwrapIpc(await chatAPI.dshCompactSession({
                agentId,
                topicId,
                endpoint: settings.chatEndpoint || '',
                apiKey: settings.chatApiKey || '',
                model: settings.defaultModel || '',
            }));
            if (res?.contextMetrics) {
                contextMetrics = res.contextMetrics;
            }
            if (res?.compacted) {
                const detail = res.method === 'dsh-compaction-basic'
                    ? `把 ${res.shadowedCount || 0} 段较早的对话收成了摘要，给新内容腾出了空间`
                    : `把 ${res.prunedCount || 0} 段很长的查询结果缩短了，给新内容腾出了空间`;
                showToast(`对话整理好了：${detail}`, 'success');
            } else {
                showToast(res?.note || '这段对话还不长，暂时不用整理。', 'info');
            }
        } catch (err) {
            showToast(`压缩上下文失败：${err?.message || err}`, 'error');
        } finally {
            compactBusy = false;
            contextPopoverOpen = false;
            await refreshContextMetrics();
        }
    }

    // -------------------------------------------------------------------------
    // 3. DeepSeek Harness `QueueDock` (Non-Blocking Follow-up Queue)
    // -------------------------------------------------------------------------
    function renderQueueDock() {
        const host = getById('dshQueueDock');
        if (!host) return;

        const count = queuedItems.length;
        if (count === 0) {
            host.classList.add('hidden');
            host.innerHTML = '';
            el?.chatInputCard?.classList.remove('has-queue-dock');
            return;
        }

        host.classList.remove('hidden');
        el?.chatInputCard?.classList.add('has-queue-dock');
        const listVisible = count === 1 || !queueCollapsed || queueEditingId !== null;

        const headerHtml = count > 1 ? `
            <button type="button" class="dsh-queue-dock__header" data-queue-action="toggle" aria-expanded="${listVisible ? 'true' : 'false'}">
                <span class="dsh-queue-dock__lead">${svgIcon('queue', 14)}</span>
                <span class="dsh-queue-dock__count">待发送队列 (${count})</span>
                <span class="dsh-queue-dock__chevron">${svgIcon(listVisible ? 'chevDown' : 'chevUp', 14)}</span>
            </button>
        ` : '';

        const rowsHtml = listVisible ? queuedItems.map((item) => {
            const isEditing = queueEditingId === item.id;
            return `
                <li class="dsh-queue-dock__row" data-queue-id="${escapeHtml(item.id)}">
                    ${count === 1 ? `<span class="dsh-queue-dock__lead">${svgIcon('queue', 14)}</span>` : ''}
                    ${isEditing
                        ? `<textarea class="dsh-queue-dock__editor" id="dshQueueEditField" rows="1">${escapeHtml(queueEditDraft)}</textarea>`
                        : `<span class="dsh-queue-dock__preview">${escapeHtml(item.text)}</span>`}
                    <div class="dsh-queue-dock__actions">
                        ${isEditing
                            ? `
                                <button type="button" class="dsh-queue-dock__btn" data-queue-action="save-edit" data-queue-id="${escapeHtml(item.id)}" title="保存修改" aria-label="保存修改">${svgIcon('check', 14)}</button>
                                <button type="button" class="dsh-queue-dock__btn" data-queue-action="cancel-edit" title="取消" aria-label="取消">${svgIcon('close', 14)}</button>
                            `
                            : `
                                <button type="button" class="dsh-queue-dock__btn" data-queue-action="edit" data-queue-id="${escapeHtml(item.id)}" title="编辑排队消息" aria-label="编辑排队消息">${svgIcon('edit', 14)}</button>
                                <button type="button" class="dsh-queue-dock__btn" data-queue-action="remove" data-queue-id="${escapeHtml(item.id)}" title="移出队列" aria-label="移出队列">${svgIcon('trash', 14)}</button>
                                <button type="button" class="dsh-queue-dock__btn" data-queue-action="steer" data-queue-id="${escapeHtml(item.id)}" title="立即插队发送" aria-label="立即插队发送">${svgIcon('send', 14)}</button>
                            `}
                    </div>
                </li>
            `;
        }).join('') : '';

        host.innerHTML = `
            <div class="dsh-queue-dock__panel">
                ${headerHtml}
                <ul class="dsh-queue-dock__list" ${listVisible ? '' : 'hidden'}>${rowsHtml}</ul>
            </div>
        `;

        if (queueEditingId) {
            const field = getById('dshQueueEditField');
            if (field) {
                field.focus();
                field.setSelectionRange?.(field.value.length, field.value.length);
            }
        }
    }

    function enqueueFollowUpMessage(text) {
        const clean = String(text || '').trim();
        if (!clean) return false;
        queuedItems.push({
            id: `dsh_q_${Date.now()}_${++queueSeq}`,
            text: clean,
            createdAt: Date.now(),
        });
        renderQueueDock();
        return true;
    }

    async function drainNextQueuedMessage() {
        if (queuedItems.length === 0 || isStreamingActive() || activeQuestion) {
            return false;
        }
        const next = queuedItems.shift();
        renderQueueDock();
        if (next?.text) {
            await composerController?.sendMessage?.(next.text);
            return true;
        }
        return false;
    }

    function syncBusySendButtonVisual() {
        const sendBtn = el?.sendMessageBtn;
        if (!sendBtn) return;
        const streaming = isStreamingActive();
        const hasDraft = Boolean(String(el?.messageInput?.value || '').trim());
        sendBtn.classList.toggle('is-queue-ready', streaming && hasDraft);
        if (streaming && hasDraft) {
            sendBtn.title = '加入待发送队列 (Enter)';
        } else if (streaming) {
            sendBtn.title = '停止生成';
        } else {
            sendBtn.title = '发送消息 (Enter)';
        }
    }

    // -------------------------------------------------------------------------
    // 4. DeepSeek Harness `QuestionComposer` Takeover Card (ui-user-questions)
    // -------------------------------------------------------------------------
    function openQuestionComposer({ mode = 'dsh', questionId = '', questions = [] } = {}) {
        const list = Array.isArray(questions) ? questions.filter(Boolean) : [];
        if (list.length === 0) return;

        const drafts = list.map((q) => {
            const firstOpt = q?.options?.[0]?.label;
            const rec = firstOpt && parseRecommendedLabel(firstOpt).recommended ? [firstOpt] : [];
            return { selected: rec, custom: '', skipped: false };
        });

        activeQuestion = {
            mode,
            questionId: questionId || `local_q_${Date.now()}`,
            questions: list,
            index: 0,
            drafts,
            minimized: false,
            busy: false,
            error: '',
        };
        closeTriggerMenu();
        renderQuestionComposer();
    }

    function openLocalSocraticQuestionComposer() {
        const { topicName } = getActiveTopicParams();
        openQuestionComposer({
            mode: 'local',
            questionId: `socratic_${Date.now()}`,
            questions: [
                {
                    id: 'goal_focus',
                    header: '摸底提问',
                    question: `针对「${topicName || '当前学习主题'}」，你此刻最想先解决哪一步？`,
                    options: [
                        { label: '抓住最容易踩坑的核心概念 (推荐)', description: 'Unico 先定位高频误区，再用类比和反例带你直观理解' },
                        { label: '直接推导公式与关键步骤', description: '从底层逻辑一步步推出结论，适合考前提分' },
                        { label: '给我出 2 道由浅入深的检测题', description: '先测一测，答错的会自动排进复习' },
                    ],
                },
                {
                    id: 'teach_style',
                    header: '交互节奏偏好',
                    question: '你希望 Unico 用什么方式带你往下学？',
                    multiSelect: true,
                    options: [
                        { label: '一步步追问我 (推荐)', description: '每次只提示关键线索，不直接剧透最终答案' },
                        { label: '配一段可视化图表 / 互动演示', description: '在对话里内联渲染图形或可交互实验卡片' },
                        { label: '结合我传的资料和错题', description: '优先从课本和 Unico 记得的易错点里找' },
                    ],
                },
            ],
        });
    }

    function isDraftAnswered(draft) {
        return Boolean(draft && (draft.selected.length > 0 || draft.custom.trim() !== ''));
    }

    function renderQuestionComposer() {
        const host = getById('dshQuestionTakeover');
        const inputCard = el?.chatInputCard;
        const meterDock = getById('dshContextMeterDock');
        if (!host) return;

        if (!activeQuestion) {
            host.classList.add('hidden');
            host.innerHTML = '';
            inputCard?.classList.remove('dsh-composer-hidden');
            meterDock?.classList.remove('dsh-composer-hidden');
            syncScrollToBottomButton();
            return;
        }

        host.classList.remove('hidden');
        inputCard?.classList.add('dsh-composer-hidden');
        meterDock?.classList.add('dsh-composer-hidden');
        syncScrollToBottomButton();

        const { questions, index, drafts, minimized, busy, error } = activeQuestion;
        const q = questions[index];
        const draft = drafts[index];
        const multi = Boolean(q.multiSelect || q.multi_select);
        const options = Array.isArray(q.options) ? q.options : [];
        const hasOptions = options.length > 0;
        const isLast = index === questions.length - 1;

        const optionsHtml = options.map((opt, optIdx) => {
            const selected = draft.selected.includes(opt.label);
            const parsed = parseRecommendedLabel(opt.label);
            return `
                <button type="button"
                    class="dsh-question-option ${selected && !multi ? 'is-selected' : ''}"
                    role="${multi ? 'checkbox' : 'radio'}"
                    aria-checked="${selected ? 'true' : 'false'}"
                    data-question-action="choose"
                    data-option-index="${optIdx}"
                    ${busy ? 'disabled' : ''}>
                    ${multi
                        ? `<span class="dsh-question-checkbox ${selected ? 'is-checked' : ''}">${selected ? svgIcon('check', 11) : ''}</span>`
                        : `<span class="dsh-question-num">${optIdx + 1}</span>`}
                    <span class="dsh-question-copy">
                        <span class="dsh-question-line">
                            <span class="dsh-question-label">${escapeHtml(parsed.label)}</span>
                            ${parsed.recommended ? '<span class="dsh-question-badge">推荐</span>' : ''}
                            ${opt.description ? `<span class="dsh-question-desc">${escapeHtml(opt.description)}</span>` : ''}
                        </span>
                    </span>
                </button>
            `;
        }).join('');

        const customRowHtml = hasOptions ? `
            <div class="dsh-question-custom-row ${draft.custom.trim() ? 'is-active' : ''}">
                ${multi
                    ? `<span class="dsh-question-checkbox ${draft.custom.trim() ? 'is-checked' : ''}">${draft.custom.trim() ? svgIcon('check', 11) : ''}</span>`
                    : `<span class="dsh-question-num">${svgIcon('edit', 12)}</span>`}
                <textarea id="dshQuestionCustomInput"
                    class="dsh-question-custom-input"
                    rows="1"
                    placeholder="或者输入你的其他想法… (Enter 继续)"
                    ${busy ? 'disabled' : ''}>${escapeHtml(draft.custom)}</textarea>
            </div>
        ` : `
            <div class="dsh-question-custom-block">
                <textarea id="dshQuestionCustomInput"
                    class="dsh-question-custom-input"
                    rows="2"
                    placeholder="请输入你的回答… (Enter 提交)"
                    ${busy ? 'disabled' : ''}>${escapeHtml(draft.custom)}</textarea>
            </div>
        `;

        const detailHtml = q.detail
            ? `<div class="dsh-question-detail" role="document"><pre class="dsh-question-detail__pre">${escapeHtml(q.detail)}</pre></div>`
            : '';

        host.innerHTML = `
            <section class="dsh-question-card ${minimized ? 'is-minimized' : ''}" role="region" aria-label="交互问答">
                <header class="dsh-question-header">
                    <div class="dsh-question-heading">
                        ${q.header ? `<div class="dsh-question-eyebrow">${escapeHtml(q.header)}</div>` : ''}
                        <h3 class="dsh-question-title">${escapeHtml(q.question)}</h3>
                    </div>
                    <div class="dsh-question-header-actions">
                        <button type="button" class="dsh-question-icon-btn" data-question-action="toggle-min" title="${minimized ? '展开问答卡片' : '收起以便查看对话'}" aria-label="${minimized ? '展开' : '收起'}">
                            ${svgIcon(minimized ? 'chevUp' : 'chevDown', 14)}
                        </button>
                        <button type="button" class="dsh-question-icon-btn" data-question-action="cancel" title="关闭问答" aria-label="关闭">
                            ${svgIcon('close', 14)}
                        </button>
                    </div>
                </header>
                ${!minimized ? `
                    <div class="dsh-question-body">
                        ${detailHtml}
                        <div class="dsh-question-options">${optionsHtml}${customRowHtml}</div>
                    </div>
                    <footer class="dsh-question-footer">
                        <div class="dsh-question-pager">
                            <button type="button" class="dsh-question-icon-btn" data-question-action="prev" ${index === 0 || busy ? 'disabled' : ''} aria-label="上一题">${svgIcon('chevLeft', 14)}</button>
                            <span class="dsh-question-progress">${index + 1} / ${questions.length}</span>
                            <button type="button" class="dsh-question-icon-btn" data-question-action="next-page" ${isLast || busy ? 'disabled' : ''} aria-label="下一题">${svgIcon('chevRight', 14)}</button>
                        </div>
                        <div class="dsh-question-feedback" role="status">${escapeHtml(error)}</div>
                        <div class="dsh-question-footer-actions">
                            <button type="button" class="dsh-question-btn dsh-question-btn--outline" data-question-action="skip" ${busy ? 'disabled' : ''}>跳过</button>
                            <button type="button" class="dsh-question-btn dsh-question-btn--primary" data-question-action="continue" ${busy || !isDraftAnswered(draft) ? 'disabled' : ''}>
                                ${busy ? '提交中…' : (isLast ? '提交' : '下一步')}
                            </button>
                        </div>
                    </footer>
                ` : ''}
            </section>
        `;
    }

    async function submitActiveQuestion(overrideDrafts = null) {
        if (!activeQuestion) return;
        const snapshot = activeQuestion;
        const finalDrafts = overrideDrafts || snapshot.drafts;
        const answerPayload = {
            answers: snapshot.questions.map((q, idx) => {
                const d = finalDrafts[idx] || { selected: [], custom: '', skipped: false };
                if (d.skipped) return { id: q.id, selected: [] };
                const custom = String(d.custom || '').trim();
                const multi = Boolean(q.multiSelect || q.multi_select);
                return {
                    id: q.id,
                    selected: custom === '' || multi ? [...d.selected] : [],
                    ...(custom ? { custom } : {}),
                };
            }),
        };

        if (snapshot.mode === 'dsh') {
            activeQuestion.busy = true;
            renderQuestionComposer();
            try {
                await chatAPI?.dshAnswerUserQuestion?.({
                    questionId: snapshot.questionId,
                    answer: answerPayload,
                    cancelled: false,
                });
                activeQuestion = null;
                renderQuestionComposer();
            } catch (err) {
                if (activeQuestion) {
                    activeQuestion.busy = false;
                    activeQuestion.error = err?.message || '提交失败，请重试';
                    renderQuestionComposer();
                }
            }
            return;
        }

        // Local `/ask` Socratic diagnostic -> send clean structured prompt into chat
        const summaryLines = snapshot.questions.map((q, idx) => {
            const ans = answerPayload.answers[idx];
            const picks = [...(ans.selected || []).map((s) => parseRecommendedLabel(s).label)];
            if (ans.custom) picks.push(ans.custom);
            return `- **${q.header || q.question}**：${picks.length ? picks.join('、') : '由 Unico 智能安排'}`;
        });
        activeQuestion = null;
        renderQuestionComposer();
        await composerController?.sendMessage?.(
            `以下是我的学习诊断偏好，请直接按此节奏开始引导我：\n${summaryLines.join('\n')}`
        );
    }

    async function cancelActiveQuestion() {
        if (!activeQuestion) return;
        const snapshot = activeQuestion;
        activeQuestion = null;
        renderQuestionComposer();
        if (snapshot.mode === 'dsh') {
            try {
                await chatAPI?.dshAnswerUserQuestion?.({
                    questionId: snapshot.questionId,
                    cancelled: true,
                });
            } catch (_err) {
                // Ignore late cancel errors.
            }
        }
    }

    // -------------------------------------------------------------------------
    // 5. DeepSeek Harness `ContextMeter` Ring & Breakdown Popover (token-meter)
    // -------------------------------------------------------------------------
    function renderContextMeter() {
        const host = getById('dshContextMeterDock');
        if (!host) return;

        const metrics = contextMetrics;
        if (!metrics || !metrics.contextWindow) {
            host.innerHTML = '';
            return;
        }

        const percent = Math.max(0, Math.min(100, Number(metrics.percent) || 0));
        // Progressive disclosure: hide developer token percentage during normal study (< 70%);
        // only surface a gentle tidy reminder when the conversation gets genuinely long.
        if (percent < 70 && !contextPopoverOpen) {
            host.innerHTML = '';
            return;
        }
        const usedTokens = Number(metrics.usedTokens) || 0;
        const contextWindow = Number(metrics.contextWindow) || 128000;
        const breakdown = metrics.breakdown || { systemTokens: 0, toolsTokens: 0, messageTokens: 0 };
        const totalBreakdown = (breakdown.systemTokens || 0) + (breakdown.toolsTokens || 0) + (breakdown.messageTokens || 0);

        const segSystem = totalBreakdown > 0 ? (percent * breakdown.systemTokens) / totalBreakdown : 0;
        const segTools = totalBreakdown > 0 ? (percent * breakdown.toolsTokens) / totalBreakdown : 0;
        const segMessages = totalBreakdown > 0 ? (percent * breakdown.messageTokens) / totalBreakdown : percent;
        const dashFill = `${(CONTEXT_RING_CIRCUMFERENCE * percent) / 100} ${CONTEXT_RING_CIRCUMFERENCE}`;

        host.innerHTML = `
            <div class="dsh-context-meter">
                <button type="button"
                    class="dsh-context-meter__trigger"
                    id="dshContextMeterTrigger"
                    aria-haspopup="dialog"
                    aria-expanded="${contextPopoverOpen ? 'true' : 'false'}"
                    title="查看上下文占用明细">
                    <svg viewBox="0 0 14 14" width="14" height="14" aria-hidden="true">
                        <circle class="dsh-context-meter__track" cx="7" cy="7" r="${CONTEXT_RING_RADIUS}" />
                        <circle class="dsh-context-meter__fill" cx="7" cy="7" r="${CONTEXT_RING_RADIUS}" stroke-dasharray="${dashFill}" transform="rotate(-90 7 7)" />
                    </svg>
                    <span>上下文 ${percent}%</span>
                </button>
                <span class="dsh-context-meter__hint">输入 <code>/</code> 唤起指令 · <code>@</code> 引用资料</span>
                ${contextPopoverOpen ? `
                    <div class="dsh-context-meter__panel" role="dialog" aria-label="上下文占用明细">
                        <div class="dsh-context-meter__header">
                            <span class="dsh-context-meter__headline">上下文已用</span>
                            <span class="dsh-context-meter__percent">${percent}%</span>
                            <span class="dsh-context-meter__figures">~${formatCompactTokens(usedTokens)} / ${formatCompactTokens(contextWindow)}</span>
                        </div>
                        ${CONTEXT_WINDOW_SOURCE_NOTES[metrics.windowSource] ? `<p class="dsh-context-meter__note">${CONTEXT_WINDOW_SOURCE_NOTES[metrics.windowSource]}</p>` : ''}
                        <div class="dsh-context-meter__bar">
                            ${segSystem > 0 ? `<div class="dsh-context-meter__seg dsh-context-meter__seg--system" style="width:${segSystem.toFixed(2)}%"></div>` : ''}
                            ${segTools > 0 ? `<div class="dsh-context-meter__seg dsh-context-meter__seg--tools" style="width:${segTools.toFixed(2)}%"></div>` : ''}
                            ${segMessages > 0 ? `<div class="dsh-context-meter__seg dsh-context-meter__seg--messages" style="width:${segMessages.toFixed(2)}%"></div>` : ''}
                        </div>
                        <dl class="dsh-context-meter__rows">
                            <div class="dsh-context-meter__row">
                                <dt><span class="dsh-context-meter__swatch dsh-context-meter__seg--system"></span>系统提示词</dt>
                                <dd>~${formatCompactTokens(breakdown.systemTokens)}</dd>
                            </div>
                            <div class="dsh-context-meter__row">
                                <dt><span class="dsh-context-meter__swatch dsh-context-meter__seg--tools"></span>DSH 工具定义</dt>
                                <dd>~${formatCompactTokens(breakdown.toolsTokens)}</dd>
                            </div>
                            <div class="dsh-context-meter__row">
                                <dt><span class="dsh-context-meter__swatch dsh-context-meter__seg--messages"></span>对话上下文</dt>
                                <dd>~${formatCompactTokens(breakdown.messageTokens)}</dd>
                            </div>
                        </dl>
                        ${(() => {
                            const statsLine = formatSessionTelemetrySummary(sessionInsights?.sessionStats);
                            return statsLine
                                ? `<div class="dsh-context-meter__stats" title="全会话统计（不受历史整理影响）">${escapeHtml(statsLine.text)}</div>`
                                : '';
                        })()}
                        <div class="dsh-context-meter__footer">
                            <button type="button" class="dsh-context-meter__compact-btn" id="dshContextCompactBtn" ${compactBusy ? 'disabled' : ''}>
                                ${svgIcon('compact', 12)}
                                <span>${compactBusy ? '正在整理…' : '整理对话 (/compact)'}</span>
                            </button>
                        </div>
                    </div>
                ` : ''}
            </div>
        `;
    }

    async function refreshContextMetrics(explicitMetrics = null) {
        if (explicitMetrics && explicitMetrics.contextWindow) {
            contextMetrics = explicitMetrics;
            renderContextMeter();
            return;
        }
        const { agentId, topicId } = getActiveTopicParams();
        if (!agentId || !topicId || typeof chatAPI?.dshGetContextMetrics !== 'function') {
            contextMetrics = null;
            renderContextMeter();
            return;
        }
        try {
            const history = Array.isArray(getCurrentChatHistory?.()) ? getCurrentChatHistory() : [];
            const res = unwrapIpc(await chatAPI.dshGetContextMetrics({
                agentId,
                topicId,
                historyMessages: history.map((m) => ({
                    role: m?.role || 'user',
                    content: typeof m?.content === 'string' ? m.content : '',
                    reasoning_content: typeof m?.reasoning_content === 'string' ? m.reasoning_content : '',
                })),
            }));
            if (res && typeof res.usedTokens === 'number') {
                contextMetrics = res;
            }
        } catch (_err) {
            // Keep prior reading on transient IPC errors.
        }
        renderContextMeter();
    }

    async function refreshSessionInsights(explicitInsights = null) {
        if (explicitInsights && typeof explicitInsights === 'object') {
            sessionInsights = explicitInsights;
            if ('goal' in explicitInsights && explicitInsights.goal !== undefined) {
                activeGoal = explicitInsights.goal;
                renderGoalBar();
                renderActivityHarnessCard();
            }
            onTeamSnapshot?.(explicitInsights.agentTeam || null);
            renderContextMeter();
            renderTurnNavigator();
            return;
        }
        const { agentId, topicId } = getActiveTopicParams();
        if (!agentId || !topicId || typeof chatAPI?.dshGetSessionInsights !== 'function') {
            sessionInsights = null;
            onTeamSnapshot?.(null);
            return;
        }
        try {
            const res = unwrapIpc(await chatAPI.dshGetSessionInsights({ agentId, topicId }));
            if (res && typeof res === 'object') {
                sessionInsights = res;
                onTeamSnapshot?.(res.agentTeam || null);
                renderContextMeter();
                renderTurnNavigator();
            }
        } catch (_err) {
            // Keep prior snapshot on transient IPC failure.
        }
    }

    // -------------------------------------------------------------------------
    // 6. Scroll-to-Bottom Pill, TurnNavigator Outline Rail & DropOverlay
    // -------------------------------------------------------------------------
    function renderTurnNavigator() {
        const nav = getById('dshTurnNavigator');
        const messagesRoot = el?.chatMessages || getById('chatMessages');
        if (!nav || !messagesRoot) return;

        const history = Array.isArray(getCurrentChatHistory?.()) ? getCurrentChatHistory() : [];
        const outlineTurns = buildTurnOutlineItems(history, sessionInsights?.turnOutline || []);
        const userItems = Array.from(messagesRoot.querySelectorAll('.message-item.user'));
        const turns = outlineTurns.length >= 2
            ? outlineTurns.map((t, idx) => ({
                index: t.turn,
                messageId: t.messageId || userItems[idx]?.getAttribute('data-message-id') || '',
                preview: t.prompt,
                response: t.response,
                toolCount: t.toolCount,
                hasQuestCard: t.hasQuestCard,
                hasCitation: t.hasCitation,
            }))
            : userItems.map((node, idx) => {
                const msgId = node.getAttribute('data-message-id') || '';
                const rawText = (node.querySelector('.md-content')?.textContent || node.textContent || '')
                    .replace(/\s+/g, ' ')
                    .trim();
                return {
                    index: idx + 1,
                    messageId: msgId,
                    preview: rawText ? rawText.slice(0, 46) : `第 ${idx + 1} 轮提问`,
                    response: '',
                    toolCount: 0,
                    hasQuestCard: false,
                    hasCitation: false,
                };
            });

        if (turns.length < 2) {
            nav.classList.add('hidden');
            nav.innerHTML = '';
            return;
        }

        const renderFilteredItems = (list) => {
            if (!list.length) {
                return '<div class="dsh-turn-nav__empty">未找到匹配轮次</div>';
            }
            return list.map((t) => {
                const badges = [];
                if (t.toolCount > 0) badges.push(`工具 ×${t.toolCount}`);
                if (t.hasQuestCard) badges.push('练习卡');
                if (t.hasCitation) badges.push('引资料');
                return `
                    <button type="button"
                        class="dsh-turn-nav__item ${t.index === turns.length ? 'is-active' : ''}"
                        role="listitem"
                        data-turn-index="${t.index - 1}"
                        data-turn-msg-id="${escapeHtml(t.messageId)}">
                        <span class="dsh-turn-nav__num">${t.index}</span>
                        <span class="dsh-turn-nav__copy">
                            <span class="dsh-turn-nav__text">${escapeHtml(t.preview)}</span>
                            ${t.response ? `<span class="dsh-turn-nav__reply">${escapeHtml(t.response)}</span>` : ''}
                            ${badges.length > 0 ? `<span class="dsh-turn-nav__badges">${badges.map((b) => `<em>${escapeHtml(b)}</em>`).join('')}</span>` : ''}
                        </span>
                    </button>
                `;
            }).join('');
        };

        const filtered = turnNavFilter
            ? filterTurnOutlineItems(turns.map((t) => ({ ...t, turn: t.index, prompt: t.preview })), turnNavFilter)
            : turns;

        nav.classList.remove('hidden');
        nav.innerHTML = `
            <div class="dsh-turn-nav__rail" aria-hidden="true">
                ${turns.map((t, i) => `
                    <button type="button"
                        class="dsh-turn-nav__tick ${i === turns.length - 1 ? 'is-active' : ''} ${(t.toolCount > 0 || t.hasQuestCard) ? 'has-badge' : ''}"
                        data-turn-index="${i}"
                        data-turn-msg-id="${escapeHtml(t.messageId)}"
                        title="${escapeHtml(`${t.index}. ${t.preview}`)}"></button>
                `).join('')}
            </div>
            <div class="dsh-turn-nav__popover" role="list">
                <div class="dsh-turn-nav__head">
                    <span class="dsh-turn-nav__title">对话脉络 (${turns.length} 轮)</span>
                </div>
                <input type="search" class="dsh-turn-nav__search" data-turn-nav-search placeholder="定位某一轮…" value="${escapeHtml(turnNavFilter)}" />
                <div class="dsh-turn-nav__list" data-turn-nav-list>${renderFilteredItems(filtered)}</div>
            </div>
        `;
        const searchInput = nav.querySelector('[data-turn-nav-search]');
        searchInput?.addEventListener('click', (e) => e.stopPropagation());
        searchInput?.addEventListener('input', () => {
            turnNavFilter = searchInput.value;
            const listEl = nav.querySelector('[data-turn-nav-list]');
            if (!listEl) return;
            const nextList = turnNavFilter
                ? filterTurnOutlineItems(turns.map((t) => ({ ...t, turn: t.index, prompt: t.preview })), turnNavFilter)
                : turns;
            listEl.innerHTML = renderFilteredItems(nextList);
            syncActiveTurnHighlight();
        });
        syncActiveTurnHighlight();
    }

    function syncActiveTurnHighlight() {
        const nav = getById('dshTurnNavigator');
        const container = documentObj.querySelector('.chat-messages-container');
        const messagesRoot = el?.chatMessages || getById('chatMessages');
        if (!nav || nav.classList.contains('hidden') || !container || !messagesRoot) return;
        const userItems = Array.from(messagesRoot.querySelectorAll('.message-item.user'));
        if (userItems.length < 2) return;

        const containerTop = container.getBoundingClientRect().top;
        let activeIdx = 0;
        for (let i = 0; i < userItems.length; i += 1) {
            const top = userItems[i].getBoundingClientRect().top - containerTop;
            if (top <= 140) activeIdx = i;
        }
        nav.querySelectorAll('[data-turn-index]').forEach((node) => {
            node.classList.toggle('is-active', Number(node.dataset.turnIndex) === activeIdx);
        });
    }

    function syncScrollToBottomButton() {
        const btn = getById('dshScrollBottomBtn');
        const container = documentObj.querySelector('.chat-messages-container');
        if (!btn || !container) return;
        const distanceFromBottom = container.scrollHeight - container.scrollTop - container.clientHeight;
        const todoVisible = Boolean(getById('dshTodoDock') && !getById('dshTodoDock').classList.contains('hidden'));
        const shouldHide = distanceFromBottom < 160 || menuState.open || Boolean(activeQuestion) || Boolean(activeGoal) || todoVisible;
        btn.classList.toggle('hidden', shouldHide);
    }

    function setDropOverlayVisible(visible) {
        const overlay = getById('dshDropOverlay');
        if (!overlay) return;
        overlay.classList.toggle('hidden', !visible);
    }

    // -------------------------------------------------------------------------
    // Event Binding & Store Sync
    // -------------------------------------------------------------------------
    function bindEvents() {
        const input = el?.messageInput;
        const sendBtn = el?.sendMessageBtn;

        // 1. Live `/` and `@` detection on input & caret motion
        input?.addEventListener('input', () => {
            void syncTriggerFromInput(false);
            syncBusySendButtonVisual();
        });
        input?.addEventListener('click', () => {
            void syncTriggerFromInput(false);
        });
        input?.addEventListener('keyup', (event) => {
            if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) {
                void syncTriggerFromInput(false);
            }
        });

        // 2. Capture-phase keydown on textarea:
        //    - When trigger menu is open: ArrowUp / ArrowDown / Enter / Tab / Escape
        //    - When input starts with a complete `/command args` on Enter: execute command directly!
        //    - When AI is streaming and input has non-empty text on Enter: enqueue into DSH QueueDock!
        input?.addEventListener('keydown', (event) => {
            if (event.isComposing) return;

            if (menuState.open) {
                if (event.key === 'ArrowDown') {
                    event.preventDefault();
                    event.stopImmediatePropagation();
                    menuState = menuReduce(menuState, { type: 'move', dir: 1 });
                    renderTriggerMenu();
                    return;
                }
                if (event.key === 'ArrowUp') {
                    event.preventDefault();
                    event.stopImmediatePropagation();
                    menuState = menuReduce(menuState, { type: 'move', dir: -1 });
                    renderTriggerMenu();
                    return;
                }
                if (event.key === 'Escape') {
                    event.preventDefault();
                    event.stopImmediatePropagation();
                    closeTriggerMenu();
                    return;
                }
                if (event.key === 'Enter' || event.key === 'Tab') {
                    const picked = getHighlightedMenuItem();
                    if (picked) {
                        event.preventDefault();
                        event.stopImmediatePropagation();
                        void acceptMenuItem(picked);
                        return;
                    }
                }
            }

            if (event.key === 'Enter' && !event.shiftKey) {
                const raw = String(input.value || '').trim();
                const slashMatch = /^\/([a-zA-Z]+)(?:\s+([\s\S]+))?$/.exec(raw);
                if (slashMatch) {
                    const matchedCmd = SLASH_COMMANDS.find((c) => c.name === slashMatch[1].toLowerCase());
                    if (matchedCmd) {
                        event.preventDefault();
                        event.stopImmediatePropagation();
                        input.value = '';
                        autoResizeTextarea(input);
                        closeTriggerMenu();
                        void executeSlashCommand(matchedCmd.name, slashMatch[2] || '');
                        return;
                    }
                }

                if (isStreamingActive() && raw) {
                    event.preventDefault();
                    event.stopImmediatePropagation();
                    enqueueFollowUpMessage(raw);
                    input.value = '';
                    autoResizeTextarea(input);
                    syncBusySendButtonVisual();
                }
            }
        }, true);

        // 3. Capture-phase click on Send button: queue follow-up if streaming & non-empty draft
        sendBtn?.addEventListener('click', (event) => {
            const raw = String(input?.value || '').trim();
            if (!raw) return;

            const slashMatch = /^\/([a-zA-Z]+)(?:\s+([\s\S]+))?$/.exec(raw);
            if (slashMatch) {
                const matchedCmd = SLASH_COMMANDS.find((c) => c.name === slashMatch[1].toLowerCase());
                if (matchedCmd) {
                    event.preventDefault();
                    event.stopImmediatePropagation();
                    input.value = '';
                    autoResizeTextarea(input);
                    closeTriggerMenu();
                    void executeSlashCommand(matchedCmd.name, slashMatch[2] || '');
                    return;
                }
            }

            if (isStreamingActive()) {
                event.preventDefault();
                event.stopImmediatePropagation();
                enqueueFollowUpMessage(raw);
                input.value = '';
                autoResizeTextarea(input);
                syncBusySendButtonVisual();
            }
        }, true);

        // 4. `+` Command Launcher button in composer toolbar
        getById('dshCommandLauncherBtn')?.addEventListener('click', (event) => {
            event.preventDefault();
            event.stopPropagation();
            if (menuState.open && menuState.hit?.trigger === '/') {
                closeTriggerMenu();
            } else {
                input?.focus?.();
                void syncTriggerFromInput(true);
            }
        });

        // 5. Trigger Menu interactions (pointer hover + click)
        const menuHost = getById('dshTriggerMenu');
        menuHost?.addEventListener('mousemove', (event) => {
            const row = event.target.closest?.('.dsh-trigger-menu__item');
            if (!row) return;
            const source = row.dataset.triggerSource;
            const index = Number.parseInt(row.dataset.triggerIndex || '-1', 10);
            if (!source || index < 0) return;
            const next = menuReduce(menuState, { type: 'hover', source, index });
            if (next !== menuState) {
                menuState = next;
                renderTriggerMenu();
            }
        });
        menuHost?.addEventListener('mousedown', (event) => {
            event.preventDefault(); // Preserve composer focus!
        });
        menuHost?.addEventListener('click', (event) => {
            const row = event.target.closest?.('.dsh-trigger-menu__item');
            if (!row) return;
            event.preventDefault();
            event.stopPropagation();
            const source = row.dataset.triggerSource;
            const index = Number.parseInt(row.dataset.triggerIndex || '-1', 10);
            const group = menuState.groups.find((g) => g.source === source);
            const item = group?.items?.[index];
            if (item) void acceptMenuItem(item);
        });

        // 6. GoalBar interactions
        const goalHost = getById('dshGoalDock');
        goalHost?.addEventListener('input', (event) => {
            if (event.target?.id === 'dshGoalInlineInput') {
                goalDraft = event.target.value;
            }
        });
        goalHost?.addEventListener('keydown', (event) => {
            if (event.target?.id !== 'dshGoalInlineInput' || event.isComposing) return;
            if (event.key === 'Enter') {
                event.preventDefault();
                void submitGoalValue(event.target.value);
            } else if (event.key === 'Escape') {
                event.preventDefault();
                goalEditing = false;
                goalCreating = false;
                goalDraft = '';
                renderGoalBar();
            }
        });
        goalHost?.addEventListener('click', async (event) => {
            const btn = event.target.closest?.('[data-goal-action]');
            if (!btn || goalBusy) return;
            const action = btn.dataset.goalAction;
            const { agentId, topicId } = getActiveTopicParams();
            if (action === 'edit') {
                goalEditing = true;
                goalCreating = false;
                goalDraft = activeGoal?.objective || '';
                renderGoalBar();
                return;
            }
            if (action === 'cancel-edit') {
                goalEditing = false;
                goalCreating = false;
                goalDraft = '';
                renderGoalBar();
                return;
            }
            if (action === 'save') {
                await submitGoalValue(getById('dshGoalInlineInput')?.value ?? goalDraft);
                return;
            }
            goalBusy = true;
            renderGoalBar();
            try {
                if (action === 'complete') {
                    const res = unwrapIpc(await chatAPI?.dshCompleteGoal?.({ agentId, topicId }));
                    activeGoal = res?.goal?.phase === 'complete' ? null : (res?.goal || null);
                    showToast('太棒了！本项学习目标已标记达成', 'success');
                } else if (action === 'pause') {
                    const res = unwrapIpc(await chatAPI?.dshPauseGoal?.({ agentId, topicId }));
                    activeGoal = res?.goal || activeGoal;
                } else if (action === 'resume') {
                    const res = unwrapIpc(await chatAPI?.dshResumeGoal?.({ agentId, topicId }));
                    activeGoal = res?.goal || activeGoal;
                } else if (action === 'clear') {
                    await chatAPI?.dshClearGoal?.({ agentId, topicId });
                    activeGoal = null;
                }
            } catch (err) {
                showToast(`更新学习目标失败：${err?.message || err}`, 'error');
            } finally {
                goalBusy = false;
                renderGoalBar();
            }
        });

        // 7. QueueDock interactions
        const queueHost = getById('dshQueueDock');
        queueHost?.addEventListener('input', (event) => {
            if (event.target?.id === 'dshQueueEditField') {
                queueEditDraft = event.target.value;
            }
        });
        queueHost?.addEventListener('keydown', (event) => {
            if (event.target?.id !== 'dshQueueEditField' || event.isComposing) return;
            if (event.key === 'Escape') {
                event.preventDefault();
                queueEditingId = null;
                queueEditDraft = '';
                renderQueueDock();
            } else if (event.key === 'Enter' && !event.shiftKey) {
                event.preventDefault();
                const clean = queueEditDraft.trim();
                if (clean && queueEditingId) {
                    queuedItems = queuedItems.map((q) => (q.id === queueEditingId ? { ...q, text: clean } : q));
                }
                queueEditingId = null;
                queueEditDraft = '';
                renderQueueDock();
            }
        });
        queueHost?.addEventListener('click', async (event) => {
            const btn = event.target.closest?.('[data-queue-action]');
            if (!btn) return;
            const action = btn.dataset.queueAction;
            const id = btn.dataset.queueId;
            if (action === 'toggle') {
                queueCollapsed = !queueCollapsed;
                renderQueueDock();
            } else if (action === 'edit') {
                const found = queuedItems.find((q) => q.id === id);
                if (found) {
                    queueEditingId = id;
                    queueEditDraft = found.text;
                    renderQueueDock();
                }
            } else if (action === 'save-edit') {
                const clean = queueEditDraft.trim();
                if (clean && queueEditingId) {
                    queuedItems = queuedItems.map((q) => (q.id === queueEditingId ? { ...q, text: clean } : q));
                }
                queueEditingId = null;
                queueEditDraft = '';
                renderQueueDock();
            } else if (action === 'cancel-edit') {
                queueEditingId = null;
                queueEditDraft = '';
                renderQueueDock();
            } else if (action === 'remove') {
                queuedItems = queuedItems.filter((q) => q.id !== id);
                if (queueEditingId === id) queueEditingId = null;
                renderQueueDock();
            } else if (action === 'steer') {
                const found = queuedItems.find((q) => q.id === id);
                if (!found) return;
                queuedItems = queuedItems.filter((q) => q.id !== id);
                renderQueueDock();
                if (isStreamingActive()) {
                    // Interrupt current stream cleanly then send steered item
                    if (el?.messageInput) el.messageInput.value = '';
                    await composerController?.handleSend?.();
                    setTimeout(() => {
                        void composerController?.sendMessage?.(found.text);
                    }, 120);
                } else {
                    await composerController?.sendMessage?.(found.text);
                }
            }
        });

        // 8. QuestionComposer takeover interactions
        const qHost = getById('dshQuestionTakeover');
        qHost?.addEventListener('input', (event) => {
            if (event.target?.id === 'dshQuestionCustomInput' && activeQuestion) {
                const q = activeQuestion.questions[activeQuestion.index];
                const multi = Boolean(q.multiSelect || q.multi_select);
                const draft = activeQuestion.drafts[activeQuestion.index];
                draft.custom = event.target.value;
                draft.skipped = false;
                if (!multi && draft.custom.trim()) {
                    draft.selected = [];
                }
                const continueBtn = qHost.querySelector('[data-question-action="continue"]');
                if (continueBtn) {
                    continueBtn.disabled = activeQuestion.busy || !isDraftAnswered(draft);
                }
                const row = event.target.closest('.dsh-question-custom-row');
                row?.classList.toggle('is-active', Boolean(draft.custom.trim()));
            }
        });
        qHost?.addEventListener('keydown', (event) => {
            if (event.target?.id === 'dshQuestionCustomInput' && !event.isComposing && event.key === 'Enter' && !event.shiftKey) {
                event.preventDefault();
                const draft = activeQuestion?.drafts?.[activeQuestion.index];
                if (draft && isDraftAnswered(draft)) {
                    if (activeQuestion.index < activeQuestion.questions.length - 1) {
                        activeQuestion.index += 1;
                        renderQuestionComposer();
                    } else {
                        void submitActiveQuestion();
                    }
                }
            }
        });
        qHost?.addEventListener('click', (event) => {
            const btn = event.target.closest?.('[data-question-action]');
            if (!btn || !activeQuestion || activeQuestion.busy) return;
            const action = btn.dataset.questionAction;
            const q = activeQuestion.questions[activeQuestion.index];
            const draft = activeQuestion.drafts[activeQuestion.index];
            const multi = Boolean(q.multiSelect || q.multi_select);

            if (action === 'toggle-min') {
                activeQuestion.minimized = !activeQuestion.minimized;
                renderQuestionComposer();
            } else if (action === 'cancel') {
                void cancelActiveQuestion();
            } else if (action === 'prev' && activeQuestion.index > 0) {
                activeQuestion.index -= 1;
                activeQuestion.error = '';
                renderQuestionComposer();
            } else if (action === 'next-page' && activeQuestion.index < activeQuestion.questions.length - 1) {
                activeQuestion.index += 1;
                activeQuestion.error = '';
                renderQuestionComposer();
            } else if (action === 'choose') {
                const optIdx = Number.parseInt(btn.dataset.optionIndex || '-1', 10);
                const opt = q.options?.[optIdx];
                if (!opt) return;
                activeQuestion.error = '';
                draft.skipped = false;
                if (multi) {
                    draft.selected = draft.selected.includes(opt.label)
                        ? draft.selected.filter((l) => l !== opt.label)
                        : [...draft.selected, opt.label];
                    renderQuestionComposer();
                } else {
                    draft.selected = [opt.label];
                    draft.custom = '';
                    if (activeQuestion.index < activeQuestion.questions.length - 1) {
                        activeQuestion.index += 1;
                    }
                    renderQuestionComposer();
                }
            } else if (action === 'skip') {
                draft.selected = [];
                draft.custom = '';
                draft.skipped = true;
                if (activeQuestion.index < activeQuestion.questions.length - 1) {
                    activeQuestion.index += 1;
                    renderQuestionComposer();
                } else {
                    void submitActiveQuestion();
                }
            } else if (action === 'continue') {
                if (!isDraftAnswered(draft)) {
                    activeQuestion.error = '请先选择一个选项或输入自定义想法。';
                    renderQuestionComposer();
                    return;
                }
                if (activeQuestion.index < activeQuestion.questions.length - 1) {
                    activeQuestion.index += 1;
                    activeQuestion.error = '';
                    renderQuestionComposer();
                } else {
                    void submitActiveQuestion();
                }
            }
        });

        // 9. ContextMeter popover toggle + compact action
        getById('dshContextMeterDock')?.addEventListener('click', (event) => {
            const compactBtn = event.target.closest?.('#dshContextCompactBtn');
            if (compactBtn) {
                event.preventDefault();
                event.stopPropagation();
                void compactCurrentSession();
                return;
            }
            const trigger = event.target.closest?.('#dshContextMeterTrigger');
            if (!trigger) return;
            event.preventDefault();
            event.stopPropagation();
            contextPopoverOpen = !contextPopoverOpen;
            renderContextMeter();
        });

        // 9b. Plan Mode chip + Study Mode chip + TodoPanel collapse toggle + TurnNavigator clicks
        getById('dshPlanModeBtn')?.addEventListener('click', (event) => {
            event.preventDefault();
            void togglePlanMode();
        });
        getById('dshStudyModeBtn')?.addEventListener('click', (event) => {
            event.preventDefault();
            if (event.shiftKey && studyModeEnabled) {
                cycleStudyModeLevel();
                return;
            }
            toggleStudyMode();
        });
        getById('dshStudyModeBtn')?.addEventListener('contextmenu', (event) => {
            event.preventDefault();
            if (!studyModeEnabled) {
                toggleStudyMode(true, 'strict');
            } else {
                cycleStudyModeLevel();
            }
        });
        getById('dshStudyUnlockChipBtn')?.addEventListener('click', (event) => {
            event.preventDefault();
            const pending = store?.getState?.()?.composer?.studyModeUnlockNext === true;
            if (pending) {
                store?.patchState?.('composer', { studyModeUnlockNext: false });
                renderStudyModeControls();
                showToast('已恢复分步引导。', 'info');
                return;
            }
            store?.patchState?.('composer', { studyModeUnlockNext: true });
            renderStudyModeControls();
            const hasDraft = Boolean(String(el?.messageInput?.value || '').trim());
            if (!hasDraft && !isStreamingActive() && typeof composerController?.sendMessage === 'function') {
                showToast('正在给出完整解析，并自动加入明日重做巩固…', 'info');
                void composerController.sendMessage('请直接给出这道题的完整解析和步骤。');
            } else {
                showToast('下一条回复将直接给出完整解析，并自动加入明日重做巩固。', 'info');
                el?.messageInput?.focus?.();
            }
        });
        getById('dshStudyModeBanner')?.addEventListener('click', (event) => {
            const btn = event.target?.closest?.('[data-study-action]');
            if (!btn) return;
            const action = btn.dataset.studyAction;
            if (action === 'cycle-level') {
                cycleStudyModeLevel();
            } else if (action === 'disable') {
                toggleStudyMode(false);
            } else if (action === 'unlock') {
                const pending = store?.getState?.()?.composer?.studyModeUnlockNext === true;
                store?.patchState?.('composer', { studyModeUnlockNext: !pending });
                renderStudyModeControls();
                showToast(pending
                    ? '已恢复分步引导。'
                    : '下一条回复将直接给出完整解析，并自动加入明日重做巩固。', 'info');
            }
        });
        getById('dshTodoDock')?.addEventListener('click', (event) => {
            const toggleBtn = event.target.closest?.('[data-todo-action="toggle"]');
            if (!toggleBtn) return;
            todoCollapsed = !todoCollapsed;
            renderTodoDock();
        });
        getById('dshTurnNavigator')?.addEventListener('click', (event) => {
            const btn = event.target.closest?.('[data-turn-index]');
            if (!btn) return;
            const idx = Number.parseInt(btn.dataset.turnIndex || '-1', 10);
            const msgId = btn.dataset.turnMsgId || '';
            const messagesRoot = el?.chatMessages || getById('chatMessages');
            const target = (msgId && messagesRoot?.querySelector(`.message-item[data-message-id="${msgId}"]`))
                || messagesRoot?.querySelectorAll('.message-item.user')?.[idx];
            if (target && typeof target.scrollIntoView === 'function') {
                target.scrollIntoView({ behavior: 'smooth', block: 'start' });
                target.classList.remove('message-item--jump-highlight');
                void target.offsetWidth;
                target.classList.add('message-item--jump-highlight');
                setTimeout(() => target.classList.remove('message-item--jump-highlight'), 1500);
            }
        });

        // 10. Scroll-to-Bottom pill + TurnNavigator scroll spy
        const scrollContainer = documentObj.querySelector('.chat-messages-container');
        scrollContainer?.addEventListener('scroll', () => {
            syncScrollToBottomButton();
            syncActiveTurnHighlight();
        }, { passive: true });
        getById('dshScrollBottomBtn')?.addEventListener('click', () => {
            ui?.scrollToBottom?.({ force: true });
        });

        // 11. Full-stage DropOverlay on `.chat-stage`
        const chatStage = el?.chatStage || documentObj.querySelector('.chat-stage');
        const hasDraggedFiles = (e) => Array.from(e?.dataTransfer?.types || []).includes('Files');
        chatStage?.addEventListener('dragenter', (event) => {
            if (!hasDraggedFiles(event)) return;
            dragDepth += 1;
            setDropOverlayVisible(true);
        });
        chatStage?.addEventListener('dragover', (event) => {
            if (!hasDraggedFiles(event)) return;
            event.preventDefault();
        });
        chatStage?.addEventListener('dragleave', (event) => {
            if (!hasDraggedFiles(event)) return;
            dragDepth = Math.max(0, dragDepth - 1);
            if (dragDepth === 0) setDropOverlayVisible(false);
        });
        chatStage?.addEventListener('drop', (event) => {
            dragDepth = 0;
            setDropOverlayVisible(false);
            if (!hasDraggedFiles(event)) return;
            // Let existing chatInputCard drop handler handle drops inside the card; handle drops on message stage
            if (!el?.chatInputCard?.contains(event.target)) {
                event.preventDefault();
                const files = Array.from(event.dataTransfer?.files || []);
                if (files.length > 0) {
                    void composerController?.addFiles?.(files, 'drop');
                }
            }
        });

        // 12. Global outside-click & Escape dismiss
        documentObj.addEventListener('click', (event) => {
            if (menuState.open) {
                const insideMenu = getById('dshTriggerMenu')?.contains(event.target);
                const insideLauncher = getById('dshCommandLauncherBtn')?.contains(event.target);
                if (!insideMenu && !insideLauncher && event.target !== input) {
                    closeTriggerMenu();
                }
            }
            if (contextPopoverOpen && !getById('dshContextMeterDock')?.contains(event.target)) {
                contextPopoverOpen = false;
                renderContextMeter();
            }
        });

        documentObj.addEventListener('keydown', (event) => {
            if (event.key === 'Escape') {
                if (contextPopoverOpen) {
                    contextPopoverOpen = false;
                    renderContextMeter();
                }
                if (menuState.open) {
                    closeTriggerMenu();
                }
            }
        });

        // 13. Subscribe to topic/session & composer store changes
        store?.subscribe?.('session', () => {
            const { agentId, topicId } = getActiveTopicParams();
            const topicKey = `${agentId}::${topicId}`;
            if (topicKey !== lastLoadedTopicKey) {
                lastLoadedTopicKey = topicKey;
                goalEditing = false;
                goalCreating = false;
                contextPopoverOpen = false;
                closeTriggerMenu();
                if (activeQuestion) {
                    void cancelActiveQuestion();
                }
                void refreshGoal();
                void refreshPlanMode();
                refreshStudyMode();
                void refreshTodos();
                void refreshContextMetrics();
                void refreshSessionInsights();
                setTimeout(() => {
                    syncScrollToBottomButton();
                    renderTurnNavigator();
                }, 100);
            } else {
                renderStudyModeControls();
                void refreshContextMetrics();
                setTimeout(renderTurnNavigator, 80);
            }
        });

        store?.subscribe?.('composer', () => {
            const launcher = getById('dshCommandLauncherBtn');
            if (launcher) {
                launcher.disabled = Boolean(el?.messageInput?.disabled);
            }
            renderPlanModeButton();
            renderStudyModeControls();
            syncBusySendButtonVisual();
        });

        // Initial render pass
        void refreshGoal();
        void refreshPlanMode();
        refreshStudyMode();
        void refreshTodos();
        void refreshContextMetrics();
        void refreshSessionInsights();
        renderPlanModeButton();
        renderStudyModeControls();
        syncBusySendButtonVisual();
    }

    return {
        bindEvents,
        openSlashMenu: () => syncTriggerFromInput(true),
        openMentionMenu: () => {
            if (el?.messageInput) {
                const val = el.messageInput.value;
                const sep = val && !val.endsWith(' ') ? ' ' : '';
                el.messageInput.value = `${val}${sep}@`;
                el.messageInput.focus();
                void syncTriggerFromInput(false);
            }
        },
        openGoalCreator,
        setGoal: submitGoalValue,
        refreshGoal,
        togglePlanMode,
        refreshPlanMode,
        toggleStudyMode,
        cycleStudyModeLevel,
        refreshStudyMode,
        compactCurrentSession,
        renderTurnNavigator,
        setTodos(todos) {
            activeTodos = Array.isArray(todos) ? todos : [];
            if (activeTodos.length > 0 && todoCollapsed) {
                todoCollapsed = false;
            }
            renderTodoDock();
        },
        handleTodoUpdate(eventData = {}) {
            if (Array.isArray(eventData.todos)) {
                activeTodos = eventData.todos;
                todoCollapsed = false;
                renderTodoDock();
            }
        },
        handlePlanModeUpdate(eventData = {}) {
            planModeActive = Boolean(eventData.active);
            renderPlanModeButton();
        },
        enqueueFollowUpMessage,
        drainNextQueuedMessage,
        openQuestionComposer,
        openLocalSocraticQuestionComposer,
        handleUserQuestionRequest(eventData) {
            if (!eventData?.questions?.length) return;
            openQuestionComposer({
                mode: 'dsh',
                questionId: eventData.questionId,
                questions: eventData.questions,
            });
        },
        handleTurnComplete(eventData = {}) {
            if (eventData?.contextMetrics) {
                void refreshContextMetrics(eventData.contextMetrics);
            } else {
                void refreshContextMetrics();
            }
            if (eventData?.sessionInsights) {
                void refreshSessionInsights(eventData.sessionInsights);
            } else {
                void refreshSessionInsights();
            }
            void refreshPlanMode();
            renderTurnNavigator();
            syncBusySendButtonVisual();
            const wasInterruptedOrFailed = Boolean(
                eventData?.interrupted === true
                || eventData?.timedOut === true
                || eventData?.error
                || eventData?.finishReason === 'cancelled_by_user'
            );
            if (queuedItems.length > 0 && !wasInterruptedOrFailed) {
                setTimeout(() => {
                    void drainNextQueuedMessage();
                }, 140);
            }
        },
        refreshSessionInsights,
        refreshContextMetrics,
        executeSlashCommand,
        toggleStudyMode,
        cycleStudyModeLevel,
        getStateSnapshot: () => ({
            menuOpen: menuState.open,
            menuTrigger: menuState.hit?.trigger || null,
            activeGoal,
            planModeActive,
            studyModeEnabled,
            studyModeLevel,
            todoCount: activeTodos.length,
            queueCount: queuedItems.length,
            hasActiveQuestion: Boolean(activeQuestion),
            contextMetrics,
        }),
    };
}
