/**
 * UniStudy 2.0 In-Place DeepSeek Harness (dsh) Learning Controller
 * Powers:
 *  1) Duolingo + NotebookLM + Brilliant Polymorphic Quest Arena (inside .chat-stage)
 *     Supports all 5 card types: interactive_lab, spot_bug, assemble, choice_scaffold, active_recall
 *  2) Real Three.js 3D Cone & Ghost Cylinder Volume Sandbox with bidirectional dsh telemetry
 *  3) Anki FSRS-6 Review Queue + SVG Concept Mastery Graph + Multi-Factor Recall Simulator
 *  4) DeepSeek Harness (dsh) Cordis Inspector Modal & JSONL Experiment Export
 */

import {
    escapeHtml,
    renderInlineRichText,
    unwrapIpc,
    stickerUrl,
    formatSourceBadge,
    getCardHowToTip,
    iconHtml,
    goalMarkup,
    QUEST_PRESET_GROUPS,
    GUIDE_GRADE_TABS,
    GUIDED_DEMO_CASES,
} from './dshLearningConstants.js';
import {
    buildFsrsMasteryReportMarkdown,
    buildFsrsNextStepsMarkup,
    buildSelfTestHistoryMarkup,
    buildSevenDayForecastMarkup,
    countFsrsMasteryTiers,
    filterFsrsMasteryNodes,
    flashcardsToAnkiCsv,
    triggerTextFileDownload,
} from '../artifacts/recallExportUtils.js';
import { mountThreeConeLab as mountThreeConeLabModule } from './labs/coneThreeLab.js';
import {
    buildOpticsLabSvg,
    mountOpticsLab as mountOpticsLabModule,
    buildChickenRabbitSvg,
    mountChickenRabbitLab as mountChickenRabbitLabModule,
    buildCalculusLabSvg,
    mountCalculusLab as mountCalculusLabModule,
} from './labs/stemInteractiveLabs.js';
import { createInspectorModalController } from './inspectorModalView.js';
import { buildRecoveryNoticeMarkup, dismissRecoveryNotice } from './recoveryNotice.js';
import { buildReviewInsightsMarkup } from './reviewInsightsView.js';
import { buildWeeklyReportMarkup } from './weeklyReportView.js';
import { normalizeWeeklyGoals, readWeeklyGoalsForm, weeklyGoalsPromptLine } from './weeklyGoals.js';
import { buildMistakeBookMarkup, flattenMistakeBook, mistakeAskPrompt, mistakeVariantPrompt } from './mistakeBookView.js';
import { unicoArtHtml } from '../dom/unicoArt.js';
import {
    buildExamPlannerMarkup,
    dropPastExams,
    formatExamCountdown,
    removeExamPlan,
    upcomingExam,
    upsertExamPlan,
} from './examCountdown.js';

export function createDshLearningController(deps = {}) {
    const {
        chatAPI,
        ui,
        documentObj = document,
        windowObj = window,
        getCurrentSelectedItem = () => null,
        getCurrentTopicId = () => null,
        getCurrentTopicName = () => '',
        openSubjectWorkspace = () => {},
        openFsrsTab = () => {},
        sendChatPrompt = null,
        getSettings = () => ({}),
        mergeSettingsPatch = () => {},
    } = deps;

    let stageMode = 'chat'; // 'chat' | 'quest' | 'split'
    let theaterMode = false;
    let autoTheaterForSplit = false;
    let questBundle = null;
    let activeCardIndex = 0;
    let selectedOptionId = '';
    let selectedBugStepId = '';
    let selectedFixId = '';
    let assembledTokenIds = [];
    let lastEvaluation = null;
    let lastHint = null;
    let showCardSource = false;
    let showCardHowTo = false;
    let fsrsLabExpanded = false;
    let fsrsConceptTier = 'all';
    let fsrsConceptQuery = '';
    let fsrsReviewMode = 'overview'; // 'overview' (RemNote Deck Hub) | 'session' (Mochi Focused Queue)
    let fsrsSessionSubjectFilter = '';
    let selfTestHistory = [];

    function syncIcons(root = documentObj) {
        try {
            windowObj?.unistudyLucideIcons?.render?.(root || documentObj);
        } catch (_err) {
            // Non-blocking icon render sync.
        }
    }

    function setLabGoalState(el, done, labelText) {
        if (!el) return;
        const wasDone = el.dataset.goalDone === '1';
        if (wasDone !== Boolean(done) || !el.querySelector('.ui-icon--goal')) {
            el.dataset.goalDone = done ? '1' : '0';
            el.innerHTML = goalMarkup(done, escapeHtml(labelText));
            syncIcons(el);
        }
        el.classList.toggle('quest-goal-done', Boolean(done));
    }
    let selectedConceptId = '';
    let studioDeckMode = 'list'; // 'list' | 'fsrs_mini'
    let studioMiniFlipped = false;
    let studioMiniUseVariant = false;
    let studioMiniCardIndex = 0;
    let labState = {
        radius: 1.5,
        height: 3.0,
        showCylinder: false,
        initialVolume: 7.07,
        coneVolume: 7.07,
        cylinderVolume: 21.21,
        volumeRatio: 1.0,
        goalDoubleRadius: false,
        goalCompareCylinder: false,
    };
    let opticsState = {
        labKind: 'optics_lens',
        focalLength: 10,
        objectDist: 28,
        imageDist: 15.56,
        magnification: 0.56,
        imageNature: '倒立缩小实像（照相机）',
        goalProjector: false,
        goalMagnifier: false,
    };
    let chickenRabbitState = {
        labKind: 'chicken_rabbit',
        totalHeads: 10,
        targetLegs: 28,
        rabbits: 0,
        chickens: 10,
        totalLegs: 20,
        legDiff: 8,
        goalAllChicken: true,
        goalMatched: false,
    };
    let calculusState = {
        labKind: 'calculus_tangent',
        x0: -1.8,
        fx: -0.14,
        slope: 2.24,
        trend: '单调递增 (f\' > 0)',
        goalStationary: false,
        goalDecreasing: false,
    };
    let guideGradeFilter = 'all';
    let threeLabCleanup = null;
    let toolStatusClearTimer = null;
    let fsrsDashboard = null;
    let fsrsCardFlipped = false;
    let fsrsUseVariant = false;
    let fsrsActiveCardIndex = 0;
    let recallWeights = { alpha: 0.45, beta: 0.20, gamma: 0.20, delta: 0.15 };
    let recallQuery = '圆锥 直径 半径 体积';
    let recallResults = [];
    let lastTopicKey = '';
    let telemetryTimer = null;

    const getEl = (id) => documentObj.getElementById(id);

    function getActiveContextParams() {
        const agent = getCurrentSelectedItem?.() || {};
        const topicId = getCurrentTopicId?.() || '';
        const topicName = getCurrentTopicName?.() || '';
        return {
            agentId: agent.id || 'default-agent',
            agentName: agent.name || '',
            topicId: topicId || 'default-topic',
            topicName,
        };
    }

    function disposeThreeLab() {
        if (typeof threeLabCleanup === 'function') {
            try {
                threeLabCleanup();
            } catch (_err) {
                // Ignore WebGL cleanup warnings.
            }
            threeLabCleanup = null;
        }
    }

    function showToast(msg, type = 'info') {
        ui?.showToastNotification?.(msg, type, 3200);
    }

    // -------------------------------------------------------------------------
    // Exam dates: the countdown chip in the header and the planner on the review page.
    // -------------------------------------------------------------------------
    function currentExamPlans() {
        return getSettings?.()?.examPlans || [];
    }

    function updateExamCountdownChip() {
        const chip = getEl('examCountdownChip');
        if (!chip) return;
        const exam = upcomingExam(currentExamPlans(), { subject: getActiveContextParams().agentName });
        const text = formatExamCountdown(exam);
        chip.textContent = text;
        chip.title = exam ? `${exam.subject || '全部学科'} · ${exam.date}` : '';
        chip.classList.toggle('hidden', !text);
        chip.classList.toggle('exam-countdown-chip--sprint', Boolean(exam && exam.days <= 3));
    }

    async function saveExamPlans(plans) {
        const examPlans = dropPastExams(plans);
        const result = await chatAPI?.saveSettings?.({ examPlans });
        if (result && result.success === false) {
            showToast(`考试安排没保存上：${result.error || '请稍后再试'}`, 'error');
            return false;
        }
        mergeSettingsPatch?.({ examPlans });
        updateExamCountdownChip();
        return true;
    }

    // -------------------------------------------------------------------------
    // 7-day goals inside "这周学得怎么样".
    // -------------------------------------------------------------------------
    let weeklyGoalsEditing = false;

    function currentWeeklyGoals() {
        return normalizeWeeklyGoals(getSettings?.()?.weeklyGoals);
    }

    async function saveWeeklyGoals(goals) {
        const weeklyGoals = normalizeWeeklyGoals(goals);
        const result = await chatAPI?.saveSettings?.({ weeklyGoals });
        if (result && result.success === false) {
            showToast(`目标没保存上：${result.error || '请稍后再试'}`, 'error');
            return false;
        }
        mergeSettingsPatch?.({ weeklyGoals });
        return true;
    }

    function bindWeeklyGoals(panel) {
        const box = panel.querySelector('[data-weekly-goals]');
        if (!box) return;
        box.addEventListener('click', async (event) => {
            const target = event.target;
            if (target?.closest?.('[data-weekly-goals-edit]')) {
                weeklyGoalsEditing = true;
                renderFsrsCognitivePanel();
                panel.querySelector('[data-weekly-goals-form] input')?.focus?.();
            } else if (target?.closest?.('[data-weekly-goals-cancel]')) {
                weeklyGoalsEditing = false;
                renderFsrsCognitivePanel();
            } else if (target?.closest?.('[data-weekly-goals-clear]')) {
                if (await saveWeeklyGoals({})) {
                    showToast('7 天目标已清空', 'info');
                    renderFsrsCognitivePanel();
                }
            }
        });
        box.querySelector('[data-weekly-goals-form]')?.addEventListener('submit', async (event) => {
            event.preventDefault();
            const goals = readWeeklyGoalsForm(event.currentTarget.elements);
            if (await saveWeeklyGoals(goals)) {
                weeklyGoalsEditing = false;
                showToast('7 天目标定好了，每天会更新完成度', 'success');
                renderFsrsCognitivePanel();
            }
        });
    }

    // -------------------------------------------------------------------------
    // Learning-record backup (.zip): the file picker and the confirm step are
    // in main; here only the buttons and, after a restore, the settings part.
    // -------------------------------------------------------------------------
    function bindLearningBackup(panel) {
        panel.querySelector('[data-fsrs-backup-export]')?.addEventListener('click', async (event) => {
            const btn = event.currentTarget;
            if (btn.disabled) return;
            btn.disabled = true;
            try {
                const settings = getSettings?.() || {};
                const res = await chatAPI.dshExportBackup({
                    settings: { examPlans: settings.examPlans || [], weeklyGoals: settings.weeklyGoals || {} },
                });
                const data = unwrapIpc(res);
                if (data?.path) showToast('学习记录已备份，文件夹已打开', 'success');
                else if (!data?.canceled) showToast(`备份没成功：${res?.error || '请再试一次'}`, 'error');
            } finally {
                btn.disabled = false;
            }
        });
        panel.querySelector('[data-fsrs-backup-import]')?.addEventListener('click', async (event) => {
            const btn = event.currentTarget;
            if (btn.disabled || !chatAPI?.dshImportBackup) return;
            btn.disabled = true;
            try {
                const res = await chatAPI.dshImportBackup();
                const data = unwrapIpc(res);
                if (!data?.restored) {
                    if (!data?.canceled) showToast(`恢复没成功：${res?.error || '请再试一次'}`, 'error');
                    return;
                }
                const patch = {};
                if (Array.isArray(data.settings?.examPlans)) patch.examPlans = data.settings.examPlans;
                if (data.settings?.weeklyGoals) patch.weeklyGoals = normalizeWeeklyGoals(data.settings.weeklyGoals);
                if (Object.keys(patch).length) {
                    const saved = await chatAPI?.saveSettings?.(patch);
                    if (!saved || saved.success !== false) {
                        mergeSettingsPatch?.(patch);
                        updateExamCountdownChip();
                    }
                }
                const cards = Number(data.summary?.cards) || 0;
                showToast(`已从备份恢复（${cards} 张复习卡）`, 'success');
                await loadFsrsCognitivePanel();
            } finally {
                btn.disabled = false;
            }
        });
    }

    function bindExamPlanner(panel) {
        panel.querySelector('[data-exam-form]')?.addEventListener('submit', async (event) => {
            event.preventDefault();
            const form = event.currentTarget;
            const date = String(form.elements?.date?.value || '');
            if (!date) {
                showToast('先选考试日期', 'warning');
                return;
            }
            const subject = form.elements?.thisSubject?.checked ? getActiveContextParams().agentName : '';
            const plan = {
                id: `exam_${Date.now().toString(36)}`,
                title: String(form.elements?.title?.value || '').trim() || '考试',
                subject,
                date,
            };
            if (await saveExamPlans(upsertExamPlan(currentExamPlans(), plan))) {
                showToast(`已添加：${formatExamCountdown(upcomingExam([plan], { subject })) || plan.title}`, 'success');
                renderFsrsCognitivePanel();
            }
        });
        panel.querySelectorAll('[data-exam-remove]').forEach((btn) => {
            btn.addEventListener('click', async () => {
                if (await saveExamPlans(removeExamPlan(currentExamPlans(), btn.getAttribute('data-exam-remove')))) {
                    renderFsrsCognitivePanel();
                }
            });
        });
    }

    function computeLabMetrics(radius, height, showCylinder, baseVol = 7.07) {
        const r = Number(Number(radius).toFixed(1));
        const h = Number(Number(height).toFixed(1));
        const cyl = Number((Math.PI * r * r * h).toFixed(2));
        const cone = Number((cyl / 3).toFixed(2));
        const ratio = Number((cone / Math.max(0.01, baseVol)).toFixed(2));
        labState = {
            radius: r,
            height: h,
            showCylinder: Boolean(showCylinder),
            initialVolume: baseVol,
            coneVolume: cone,
            cylinderVolume: cyl,
            volumeRatio: ratio,
            goalDoubleRadius: labState.goalDoubleRadius || r >= 2.95,
            goalCompareCylinder: labState.goalCompareCylinder || Boolean(showCylinder),
        };
    }

    function computeOpticsMetrics(objectDist, focalLength = 10) {
        const f = Number(Number(focalLength || 10).toFixed(1));
        const u = Number(Math.max(4, Math.min(34, Number(objectDist))).toFixed(1));
        let v = null;
        let mag = null;
        let nature = '不成像（平行光）';
        if (Math.abs(u - f) > 0.35) {
            v = Number(((u * f) / (u - f)).toFixed(2));
            mag = Number(Math.abs(v / u).toFixed(2));
            if (u > 2 * f + 0.35) {
                nature = '倒立缩小实像（照相机）';
            } else if (Math.abs(u - 2 * f) <= 0.35) {
                nature = '倒立等大实像';
            } else if (u > f) {
                nature = '倒立放大实像（投影仪）';
            } else {
                nature = '正立放大虚像（放大镜）';
            }
        }
        opticsState = {
            labKind: 'optics_lens',
            focalLength: f,
            objectDist: u,
            imageDist: v,
            magnification: mag,
            imageNature: nature,
            goalProjector: opticsState.goalProjector || (u > 10.5 && u < 19.5),
            goalMagnifier: opticsState.goalMagnifier || u < 9.6,
        };
    }

    function computeChickenRabbitMetrics(rabbitsVal, totalHeads = 10, targetLegs = 28) {
        const heads = Math.max(2, Number(totalHeads || 10));
        const target = Number(targetLegs || 28);
        const r = Math.max(0, Math.min(heads, Math.round(Number(rabbitsVal || 0))));
        const c = heads - r;
        const legs = c * 2 + r * 4;
        chickenRabbitState = {
            labKind: 'chicken_rabbit',
            totalHeads: heads,
            targetLegs: target,
            rabbits: r,
            chickens: c,
            totalLegs: legs,
            legDiff: target - legs,
            goalAllChicken: chickenRabbitState.goalAllChicken || r === 0,
            goalMatched: chickenRabbitState.goalMatched || legs === target,
        };
    }

    function computeCalculusMetrics(xVal) {
        const x = Number(Math.max(-2.2, Math.min(2.2, Number(xVal))).toFixed(2));
        const fx = Number(((x * x * x) / 3 - x).toFixed(2));
        const slope = Number((x * x - 1).toFixed(2));
        let trend = '单调递增 (f\' > 0)';
        if (Math.abs(slope) <= 0.08) {
            trend = x < 0 ? '水平切线 · 极大值点 (f\'=0)' : '水平切线 · 极小值点 (f\'=0)';
        } else if (slope < 0) {
            trend = '单调递减 (f\' < 0)';
        }
        calculusState = {
            labKind: 'calculus_tangent',
            x0: x,
            fx,
            slope,
            trend,
            goalStationary: calculusState.goalStationary || Math.abs(Math.abs(x) - 1) <= 0.08,
            goalDecreasing: calculusState.goalDecreasing || (x > -0.9 && x < 0.9),
        };
    }

    function toggleTheaterMode(forceVal = null, { isAuto = false, skipRerender = false } = {}) {
        theaterMode = typeof forceVal === 'boolean' ? forceVal : !theaterMode;
        if (!isAuto) {
            autoTheaterForSplit = false;
        }
        const page = getEl('workspaceSubjectPage');
        page?.classList.toggle('workspace-subject-page--theater', theaterMode);
        const btn = getEl('stageTheaterToggleBtn');
        if (btn) {
            btn.classList.toggle('is-active', theaterMode);
            btn.title = theaterMode ? '展开左右侧栏' : '宽屏专注模式（收起/展开两侧栏）';
            const icon = btn.querySelector('.material-symbols-outlined');
            if (icon) icon.textContent = theaterMode ? 'close_fullscreen' : 'open_in_full';
        }
        if (!skipRerender && stageMode !== 'chat' && questBundle?.quest) {
            // ResizeObserver inside Three.js lab syncs canvas size cleanly without dispatching a global window resize
            // (a synthetic global window resize while sidebars are hidden can collapse --unistudy-left-top-height to 0).
            windowObj.requestAnimationFrame(() => {
                const host = getEl('coneLabCanvasHost');
                if (host && typeof host.__unistudySyncViewport === 'function') {
                    host.__unistudySyncViewport();
                }
            });
        }
    }

    // -------------------------------------------------------------------------
    // 1. Center Stage Mode Switch (NotebookLM: 对话 | 闯关 | 分屏伴学)
    // -------------------------------------------------------------------------
    function syncStageHeaderTitle() {
        const titleEl = getEl('chatStagePrimaryTitle');
        const backBtn = getEl('stageBackToChatBtn');
        if (!titleEl) return;
        if (stageMode === 'chat') {
            titleEl.textContent = '对话';
            backBtn?.classList.add('hidden');
        } else {
            const label = questBundle?.quest?.title
                ? questBundle.quest.title.split('：')[0]
                : '闯关实验';
            titleEl.textContent = stageMode === 'split' ? `${label} · 分屏伴学` : label;
            backBtn?.classList.toggle('hidden', stageMode !== 'quest');
        }
    }

    async function setStageMode(nextMode = 'chat', options = {}) {
        const mode = nextMode === 'quest' ? 'quest' : (nextMode === 'split' ? 'split' : 'chat');
        const prevMode = stageMode;
        stageMode = mode;

        // First-principles Split UX: auto-expand into spacious widescreen split on laptop/standard screens
        const vw = Number(windowObj?.innerWidth || 1480);
        if (mode === 'split' && !theaterMode && vw < 1680) {
            autoTheaterForSplit = true;
            toggleTheaterMode(true, { isAuto: true, skipRerender: true });
        } else if (mode === 'chat' && autoTheaterForSplit && theaterMode) {
            autoTheaterForSplit = false;
            toggleTheaterMode(false, { isAuto: true, skipRerender: true });
        }

        const chatStage = documentObj.querySelector('.chat-stage');
        const chatContainer = documentObj.querySelector('.chat-stage .chat-messages-container');
        const chatFooter = documentObj.querySelector('.chat-stage .chat-input-area');
        const questPane = getEl('questStagePane');
        const chatBtn = getEl('stageModeChatBtn');
        const questBtn = getEl('stageModeQuestBtn');
        const splitBtn = getEl('stageModeSplitBtn');

        const showChat = mode === 'chat' || mode === 'split';
        const showQuest = mode === 'quest' || mode === 'split';

        chatStage?.classList.toggle('chat-stage--split', mode === 'split');
        chatStage?.classList.toggle('chat-stage--quest', mode === 'quest');
        chatContainer?.classList.toggle('hidden', !showChat);
        chatFooter?.classList.toggle('hidden', !showChat);
        questPane?.classList.toggle('hidden', !showQuest);

        chatBtn?.classList.toggle('dsh-stage-switch__btn--active', mode === 'chat');
        questBtn?.classList.toggle('dsh-stage-switch__btn--active', mode === 'quest');
        splitBtn?.classList.toggle('dsh-stage-switch__btn--active', mode === 'split');
        chatBtn?.setAttribute('aria-selected', mode === 'chat' ? 'true' : 'false');
        questBtn?.setAttribute('aria-selected', mode === 'quest' ? 'true' : 'false');
        splitBtn?.setAttribute('aria-selected', mode === 'split' ? 'true' : 'false');

        syncStageHeaderTitle();

        if (showQuest) {
            await loadTopicQuest({ force: options.force === true });
            if (questBundle?.quest) {
                windowObj.requestAnimationFrame(() => {
                    const host = getEl('coneLabCanvasHost');
                    if (host && typeof host.__unistudySyncViewport === 'function') {
                        host.__unistudySyncViewport();
                    }
                });
            }
        } else {
            disposeThreeLab();
        }
        renderStudioInteractiveDeck();
    }

    async function loadTopicQuest({ force = false } = {}) {
        if (!chatAPI?.dshGetTopicQuest) return;
        const params = getActiveContextParams();
        const key = `${params.agentId}::${params.topicId}`;
        if (!force && questBundle && lastTopicKey === key) {
            renderQuestArena();
            return;
        }
        lastTopicKey = key;
        const res = await chatAPI.dshGetTopicQuest(params);
        const data = unwrapIpc(res);
        if (!data?.quest) {
            renderQuestArenaError(res?.error || '无法加载闯关路线');
            return;
        }
        questBundle = data;
        activeCardIndex = Number(data.progress?.activeCardIndex || 0);
        resetCardLocalUi();
        renderQuestArena();
    }

    function getActiveNode() {
        if (!questBundle?.quest?.nodes?.length) return null;
        const activeNodeId = questBundle.progress?.activeNodeId;
        return questBundle.quest.nodes.find((n) => n.id === activeNodeId) || questBundle.quest.nodes[0];
    }

    function resetCardLocalUi() {
        selectedOptionId = '';
        selectedBugStepId = '';
        selectedFixId = '';
        assembledTokenIds = [];
        lastEvaluation = null;
        lastHint = null;
        showCardSource = false;
        showCardHowTo = false;
        const node = getActiveNode();
        const card = node?.cards?.[activeCardIndex];
        if (card?.type === 'interactive_lab') {
            if (card.labKind === 'optics_lens') {
                const f = card.labConfig?.focalLength ?? 10;
                const initU = card.labConfig?.initialObjectDist ?? 28;
                opticsState = {
                    labKind: 'optics_lens',
                    focalLength: f,
                    objectDist: initU,
                    imageDist: 0,
                    magnification: 1,
                    imageNature: '',
                    goalProjector: false,
                    goalMagnifier: false,
                };
                computeOpticsMetrics(initU, f);
            } else if (card.labKind === 'chicken_rabbit') {
                const heads = card.labConfig?.totalHeads ?? 10;
                const target = card.labConfig?.targetLegs ?? 28;
                const initR = card.labConfig?.initialRabbits ?? 0;
                chickenRabbitState = {
                    labKind: 'chicken_rabbit',
                    totalHeads: heads,
                    targetLegs: target,
                    rabbits: initR,
                    chickens: heads - initR,
                    totalLegs: (heads - initR) * 2 + initR * 4,
                    legDiff: target - ((heads - initR) * 2 + initR * 4),
                    goalAllChicken: initR === 0,
                    goalMatched: false,
                };
                computeChickenRabbitMetrics(initR, heads, target);
            } else if (card.labKind === 'calculus_tangent') {
                const initX = card.labConfig?.initialX ?? -1.8;
                calculusState = {
                    labKind: 'calculus_tangent',
                    x0: initX,
                    fx: 0,
                    slope: 0,
                    trend: '',
                    goalStationary: false,
                    goalDecreasing: false,
                };
                computeCalculusMetrics(initX);
            } else {
                const initR = card.labConfig?.initialRadius ?? 1.5;
                const initH = card.labConfig?.initialHeight ?? 3.0;
                const baseVol = Number(((Math.PI * initR * initR * initH) / 3).toFixed(2));
                labState = {
                    radius: initR,
                    height: initH,
                    showCylinder: false,
                    initialVolume: baseVol,
                    coneVolume: baseVol,
                    cylinderVolume: Number((baseVol * 3).toFixed(2)),
                    volumeRatio: 1.0,
                    goalDoubleRadius: false,
                    goalCompareCylinder: false,
                };
            }
        }
    }

    function renderQuestArenaError(message) {
        const pane = getEl('questStagePane');
        if (!pane) return;
        pane.innerHTML = `<div class="dsh-empty-card dsh-empty-card--art">${unicoArtHtml('oops', 'sm')}<strong>闯关路线暂时打不开</strong><p>稍等一下再点开试试，或者先在对话里继续学习。</p></div>`;
        if (message) console.warn('[quest] arena unavailable:', message);
    }

    function renderQuestArena() {
        const pane = getEl('questStagePane');
        if (!pane || !questBundle?.quest) return;
        disposeThreeLab();

        const { quest, progress } = questBundle;
        const node = getActiveNode();
        const cards = node?.cards || [];
        if (activeCardIndex >= cards.length) {
            activeCardIndex = Math.max(0, cards.length - 1);
        }
        const card = cards[activeCardIndex] || null;
        const completedNodes = new Set(progress?.completedNodeIds || []);
        const unlockedNodes = new Set(progress?.unlockedNodeIds || []);
        const completedCards = new Set(progress?.completedCardIds || []);

        const unicoSticker = lastEvaluation?.unico?.sticker
            || lastHint?.unico?.sticker
            || (card?.type === 'spot_bug' ? '这题有坑.jpg' : '开始吧.jpg');
        const unicoSpeech = lastEvaluation?.unico?.message
            || (lastHint ? `【${lastHint.tierName}】${lastHint.hintText}` : `欢迎来到「${node?.title || '本关'}」！先看看上方课本依据或动手试试，卡壳随时点「给点提示」，我会一步步引导你～`);

        const nodePathHtml = quest.nodes.map((n, idx) => {
            const isDone = completedNodes.has(n.id);
            const isUnlocked = unlockedNodes.has(n.id) || idx === 0;
            const isActive = node?.id === n.id;
            const offsetClass = idx % 2 === 1 ? 'quest-node-pill--offset' : '';
            const stateClass = isDone
                ? 'quest-node-pill--done'
                : (isActive ? 'quest-node-pill--active' : (isUnlocked ? 'quest-node-pill--open' : 'quest-node-pill--locked'));
            return `
                <button type="button" class="quest-node-pill ${stateClass}" data-quest-node-id="${escapeHtml(n.id)}" title="${escapeHtml(n.subtitle || n.title)}" ${!isUnlocked ? 'disabled' : ''}>
                    <span class="quest-node-pill__index">${isDone ? '✓' : (n.icon || idx + 1)}</span>
                    <span class="quest-node-pill__copy"><strong>${escapeHtml(n.title)}</strong></span>
                </button>
            `;
        }).join('<span class="quest-node-connector" aria-hidden="true"></span>');

        const cardDotsHtml = cards.map((c, idx) => {
            const done = completedCards.has(c.id);
            const active = idx === activeCardIndex;
            return `<button type="button" class="quest-card-dot ${active ? 'quest-card-dot--active' : ''} ${done ? 'quest-card-dot--done' : ''}" data-quest-card-idx="${idx}" title="${escapeHtml(c.title)}">${done ? '✓' : idx + 1}</button>`;
        }).join('');

        const totalCards = quest.nodes.reduce((sum, n) => sum + (n.cards?.length || 0), 0);
        const doneCardCount = completedCards.size;
        const progressPct = totalCards > 0 ? Math.min(100, Math.round((doneCardCount / totalCards) * 100)) : 0;
        const activeHintTier = lastHint?.level || 0;
        const showUnicoCallout = Boolean(lastEvaluation || lastHint);

        const activePresetItem = QUEST_PRESET_GROUPS
            .flatMap((g) => g.items)
            .find((it) => it.questId && it.questId === quest.id) || null;
        const activePresetIcon = activePresetItem?.icon || 'layers';
        const activePresetLabel = activePresetItem?.title || '切换专题';
        const hiddenSelectOptionsHtml = QUEST_PRESET_GROUPS.map((g) => `
            <optgroup label="${escapeHtml(g.label)}">
                ${g.items.map((it) => `<option value="${escapeHtml(it.id)}"${it.questId && it.questId === quest.id ? ' selected' : ''}>${escapeHtml(it.title)}</option>`).join('')}
            </optgroup>
        `).join('');
        const presetMenuHtml = QUEST_PRESET_GROUPS.map((g, gi) => `
            ${gi > 0 ? '<div class="ui-popover__divider" role="separator"></div>' : ''}
            <div class="ui-popover__group" role="group" aria-label="${escapeHtml(g.label)}">
                <div class="ui-popover__group-label">${escapeHtml(g.label)}</div>
                ${g.items.map((it) => {
                    const isActive = Boolean(it.questId && it.questId === quest.id);
                    return `
                        <button type="button" class="ui-popover__item ${isActive ? 'ui-popover__item--active' : ''}" role="menuitemradio" aria-checked="${isActive ? 'true' : 'false'}" data-quest-preset-value="${escapeHtml(it.id)}">
                            ${iconHtml(it.icon, 'ui-popover__item-icon')}
                            <span class="ui-popover__item-title">${escapeHtml(it.title)}</span>
                            <span class="ui-popover__item-tag">${escapeHtml(it.tag)}</span>
                            ${iconHtml('check', 'ui-popover__item-check')}
                        </button>
                    `;
                }).join('')}
            </div>
        `).join('');

        pane.innerHTML = `
            <div class="quest-arena">
                <div class="quest-topbar quest-topbar--compact">
                    <div class="quest-topbar__title">
                        <span class="quest-subject-badge">${escapeHtml(quest.subject || '综合')}</span>
                        <div class="quest-progress-inline" title="${escapeHtml(quest.title)}">
                            <div class="quest-progress-bar"><span style="width:${progressPct}%"></span></div>
                            <small>${doneCardCount}/${totalCards}</small>
                        </div>
                    </div>
                    <div class="quest-topbar__stats">
                        <span class="quest-stat-chip quest-stat-chip--combo" title="连对次数">${iconHtml('local_fire_department', 'ui-icon--stat')}<span>${progress?.combo || 0}</span></span>
                        <span class="quest-stat-chip quest-stat-chip--hearts" title="剩余精力">${iconHtml('favorite', 'ui-icon--stat')}<span>${progress?.hearts ?? 5}</span></span>
                        <div class="ui-popover quest-preset-popover" id="questPresetPopover">
                            <button type="button" class="ui-popover__trigger quest-preset-trigger" id="questPresetTriggerBtn" aria-haspopup="menu" aria-expanded="false" aria-controls="questPresetMenu" title="切换分年级学科闯关">
                                ${iconHtml(activePresetIcon, 'ui-popover__trigger-icon')}
                                <span class="quest-preset-trigger__label">${escapeHtml(activePresetLabel)}</span>
                                ${iconHtml('chevron_down', 'ui-popover__chevron')}
                            </button>
                            <div id="questPresetMenu" class="ui-popover__menu quest-preset-menu hidden" role="menu" aria-label="分年级学科闯关专题">
                                ${presetMenuHtml}
                            </div>
                            <select id="questPresetSelect" class="sr-only" tabindex="-1" aria-hidden="true">
                                <option value="">切换专题…</option>
                                ${hiddenSelectOptionsHtml}
                            </select>
                        </div>
                        <button type="button" class="ghost-button quest-guide-icon-btn" id="questOpenGuideBtn" title="新手引导与使用案例" aria-label="新手引导与使用案例">${iconHtml('help')}</button>
                    </div>
                </div>

                ${Array.isArray(quest.nodes) && quest.nodes.length > 1 ? `
                <div class="quest-map-strip quest-map-strip--compact" role="navigation" aria-label="闯关路线">
                    ${nodePathHtml}
                </div>
                ` : ''}

                ${showUnicoCallout ? `
                    <div class="quest-unico-banner quest-unico-banner--animated">
                        <img class="quest-unico-banner__avatar" src="${stickerUrl(unicoSticker)}" alt="Unico" />
                        <div class="quest-unico-banner__bubble">
                            <div class="quest-unico-banner__meta">
                                <strong>Unico 启发</strong>
                                <span class="quest-tier-pills">
                                    <em class="${activeHintTier >= 1 ? 'is-lit' : ''}">1 点拨</em>
                                    <em class="${activeHintTier >= 2 ? 'is-lit' : ''}">2 线索</em>
                                    <em class="${activeHintTier >= 3 ? 'is-lit' : ''}">3 拆解</em>
                                </span>
                            </div>
                            <p>${renderInlineRichText(unicoSpeech)}</p>
                        </div>
                    </div>
                ` : ''}

                <div class="quest-card-shell">
                    <div class="quest-card-shell__header">
                        <div class="quest-card-dots">${cardDotsHtml}</div>
                        <div class="quest-card-micro-tools">
                            ${card?.sourceRef?.excerpt ? `
                                <button type="button" class="quest-micro-chip ${showCardSource ? 'is-open' : ''}" id="questToggleSourceBtn" title="${escapeHtml(formatSourceBadge(card.sourceRef))}">
                                    ${iconHtml('menu_book')}<span>课本依据</span>
                                </button>
                            ` : ''}
                            ${card ? `
                                <button type="button" class="quest-micro-chip ${showCardHowTo ? 'is-open' : ''}" id="questToggleHowToBtn" title="查看操作说明">
                                    ${iconHtml('help')}<span>玩法</span>
                                </button>
                            ` : ''}
                        </div>
                    </div>
                    ${showCardSource && card?.sourceRef?.excerpt ? `<blockquote class="quest-source-quote"><strong>${escapeHtml(formatSourceBadge(card.sourceRef))}：</strong>“${renderInlineRichText(card.sourceRef.excerpt)}”</blockquote>` : ''}
                    ${showCardHowTo && card ? `<div class="quest-howto-bar"><span class="quest-howto-bar__badge">玩法</span><span>${escapeHtml(getCardHowToTip(card))}</span></div>` : ''}
                    <div class="quest-card-shell__body" id="questCardBody">
                        ${card ? buildCardBodyMarkup(card) : `<div class="dsh-empty-card dsh-empty-card--art">${unicoArtHtml('chest', 'sm')}<span>这一关还没有题目卡片，先换一关试试。</span></div>`}
                    </div>
                    ${lastEvaluation ? buildEvaluationBannerMarkup(lastEvaluation) : ''}
                    <div class="quest-card-shell__footer">
                        <div class="quest-card-shell__footer-left">
                            <button type="button" class="ghost-button quest-hint-btn" id="questRequestHintBtn" title="三阶渐进启发，不直接泄题">
                                <span class="material-symbols-outlined" aria-hidden="true">psychology_alt</span>
                                <span>提示 ${Math.min(3, (lastHint?.level || 0) + 1)}/3</span>
                            </button>
                            <button type="button" class="ghost-button quest-copilot-btn" id="questAskCopilotBtn" title="带着当前题目和参数去问 Unico">
                                <span class="material-symbols-outlined" aria-hidden="true">forum</span>
                                <span>问 Unico</span>
                            </button>
                        </div>
                        <div class="quest-card-shell__footer-right">
                            ${card?.type !== 'active_recall' ? `
                                <button type="button" class="accent-button quest-submit-btn" id="questSubmitCardBtn">
                                    <span>检查答案</span>
                                </button>
                            ` : ''}
                            ${activeCardIndex + 1 < cards.length ? `
                                <button type="button" class="ghost-button quest-next-btn" id="questNextCardBtn">下一题 →</button>
                            ` : ''}
                        </div>
                    </div>
                </div>
            </div>
        `;

        bindQuestArenaDomEvents(node, card);
        syncStageHeaderTitle();
        renderStudioInteractiveDeck();
        if (card?.type === 'interactive_lab') {
            if (card.labKind === 'optics_lens') {
                mountOpticsLab();
            } else if (card.labKind === 'chicken_rabbit') {
                mountChickenRabbitLab();
            } else if (card.labKind === 'calculus_tangent') {
                mountCalculusLab();
            } else {
                mountThreeConeLab();
            }
        }
    }

    function buildCardBodyMarkup(card) {
        const showPrompt = card.type !== 'interactive_lab' && card.prompt;
        const head = `
            <h3 class="quest-card-title">${escapeHtml(card.title)}</h3>
            ${showPrompt ? `<p class="quest-card-prompt">${escapeHtml(card.prompt)}</p>` : ''}
        `;

        if (card.type === 'choice_scaffold') {
            const ctxBox = card.contextExcerpt ? `<div class="quest-context-pill">${renderInlineRichText(card.contextExcerpt)}</div>` : '';
            const opts = (card.options || []).map((opt, idx) => `
                <button type="button" class="quest-option-btn ${selectedOptionId === opt.id ? 'quest-option-btn--selected' : ''}" data-choice-option="${escapeHtml(opt.id)}">
                    <span class="quest-option-btn__key">${escapeHtml(opt.label || String.fromCharCode(65 + idx))}</span>
                    <span class="quest-option-btn__text">${renderInlineRichText(opt.text)}</span>
                </button>
            `).join('');
            return `${head}${ctxBox}<div class="quest-options-grid">${opts}</div>`;
        }

        if (card.type === 'spot_bug') {
            const problem = card.problemStatement ? `<div class="quest-context-pill">${renderInlineRichText(card.problemStatement)}</div>` : '';
            const steps = (card.steps || []).map((step) => `
                <button type="button" class="quest-bug-step ${selectedBugStepId === step.id ? 'quest-bug-step--selected' : ''}" data-bug-step="${escapeHtml(step.id)}">
                    <span class="quest-bug-step__badge">${escapeHtml(step.label)}</span>
                    <span class="quest-bug-step__text">${renderInlineRichText(step.content)}</span>
                </button>
            `).join('');
            const fixes = Array.isArray(card.fixOptions) && card.fixOptions.length > 0 ? `
                <div class="quest-fix-section">
                    <small class="quest-fix-label">② 选择正确的修正方案：</small>
                    <div class="quest-options-grid quest-options-grid--compact">
                        ${card.fixOptions.map((fix, idx) => `
                            <button type="button" class="quest-option-btn ${selectedFixId === fix.id ? 'quest-option-btn--selected' : ''}" data-fix-option="${escapeHtml(fix.id)}">
                                <span class="quest-option-btn__key">${String.fromCharCode(65 + idx)}</span>
                                <span class="quest-option-btn__text">${renderInlineRichText(fix.text)}</span>
                            </button>
                        `).join('')}
                    </div>
                </div>
            ` : '';
            return `${head}${problem}<div class="quest-bug-steps">${steps}</div>${fixes}`;
        }

        if (card.type === 'assemble') {
            const tokenById = new Map((card.tokens || []).map((t) => [t.id, t]));
            const chosenSlots = assembledTokenIds.length > 0
                ? assembledTokenIds.map((id, i) => `
                    <button type="button" class="quest-tile quest-tile--placed" data-remove-tile-idx="${i}">
                        <span>${escapeHtml(tokenById.get(id)?.text || id)}</span>
                        <small>×</small>
                    </button>
                `).join('<span class="quest-tile-arrow">→</span>')
                : '<span class="quest-tile-placeholder">按顺序点击下方积木块拼装到这里…</span>';

            const remaining = (card.tokens || []).filter((t) => !assembledTokenIds.includes(t.id));
            const bank = remaining.map((tok) => `
                <button type="button" class="quest-tile quest-tile--bank" data-add-token-id="${escapeHtml(tok.id)}">${escapeHtml(tok.text)}</button>
            `).join('');
            return `${head}<div class="quest-tile-tray">${chosenSlots}</div><div class="quest-tile-bank">${bank}</div>`;
        }

        if (card.type === 'interactive_lab') {
            const opts = (card.checkQuestion?.options || []).map((opt, idx) => `
                <button type="button" class="quest-option-btn ${selectedOptionId === opt.id ? 'quest-option-btn--selected' : ''}" data-choice-option="${escapeHtml(opt.id)}">
                    <span class="quest-option-btn__key">${String.fromCharCode(65 + idx)}</span>
                    <span class="quest-option-btn__text">${renderInlineRichText(opt.text)}</span>
                </button>
            `).join('');

            if (card.labKind === 'optics_lens') {
                const isVirtual = opticsState.imageDist !== null && opticsState.imageDist < 0;
                const isFocal = opticsState.imageDist === null;
                const natureCls = isVirtual ? 'optics-badge--virtual' : (isFocal ? 'optics-badge--focal' : 'optics-badge--real');
                const vText = opticsState.imageDist === null
                    ? '∞（平行光）'
                    : (opticsState.imageDist < 0 ? `同侧 ${Math.abs(opticsState.imageDist)} cm` : `${opticsState.imageDist} cm`);
                return `
                    ${head}
                    <div class="quest-lab-grid">
                        <div class="quest-lab-stage">
                            <div class="quest-lab-viewport">
                                <div id="opticsLabHost" class="quest-lab-canvas-host optics-lab-host" aria-label="凸透镜成像实时光路交互实验台">
                                    ${buildOpticsLabSvg(opticsState)}
                                </div>
                                <div class="quest-lab-formula-overlay" id="opticsFormulaOverlay">
                                    <code>1/u + 1/v = 1/f (f=${opticsState.focalLength}cm)</code>
                                    <span id="opticsFormulaLive">u=${opticsState.objectDist}cm · v=<strong>${vText}</strong>${opticsState.magnification ? ` · ${opticsState.magnification}×` : ''}</span>
                                </div>
                                <span class="quest-lab-drag-hint">${iconHtml('move_horizontal')}<span>可左右拖动蜡烛</span></span>
                            </div>
                            <div class="quest-lab-hud">
                                <span id="opticsMetricU">物距 u=${opticsState.objectDist}cm</span>
                                <span id="opticsMetricV">像距 v=${vText}</span>
                                <span id="opticsMetricNature" class="${natureCls}">${escapeHtml(opticsState.imageNature)}</span>
                            </div>
                            <div class="quest-lab-goals">
                                <span id="opticsGoalProjector" class="${opticsState.goalProjector ? 'quest-goal-done' : ''}" data-goal-done="${opticsState.goalProjector ? '1' : '0'}">${goalMarkup(opticsState.goalProjector, '拖到 f &lt; u &lt; 2f（10~20cm）观察放大实像')}</span>
                                <span id="opticsGoalMagnifier" class="${opticsState.goalMagnifier ? 'quest-goal-done' : ''}" data-goal-done="${opticsState.goalMagnifier ? '1' : '0'}">${goalMarkup(opticsState.goalMagnifier, '拖到 u &lt; f（&lt;10cm）观察正立放大虚像')}</span>
                            </div>
                        </div>
                        <div class="quest-lab-controls">
                            <label class="quest-slider-row quest-slider-row--highlight">
                                <span>蜡烛物距 u = <strong id="opticsValU">${opticsState.objectDist}</strong> cm（焦距 f = ${opticsState.focalLength} cm）</span>
                                <input id="opticsSliderU" class="dsh-range-slider" type="range" min="4" max="34" step="0.5" value="${opticsState.objectDist}" />
                            </label>
                            <div class="optics-quick-zones">
                                <button type="button" class="quest-micro-chip" data-optics-jump="28">${iconHtml('camera_alt')}<span>u=28cm</span></button>
                                <button type="button" class="quest-micro-chip" data-optics-jump="15">${iconHtml('projector')}<span>u=15cm</span></button>
                                <button type="button" class="quest-micro-chip" data-optics-jump="10">${iconHtml('bolt')}<span>u=10cm</span></button>
                                <button type="button" class="quest-micro-chip" data-optics-jump="6.5">${iconHtml('zoom_in')}<span>u=6.5cm</span></button>
                            </div>
                            <p class="quest-lab-stem"><strong>${renderInlineRichText(card.checkQuestion?.stem || '')}</strong></p>
                            <div class="quest-options-grid quest-options-grid--compact">${opts}</div>
                        </div>
                    </div>
                `;
            }

            if (card.labKind === 'chicken_rabbit') {
                const st = chickenRabbitState;
                const diffText = st.legDiff === 0
                    ? '正好 28 只脚'
                    : (st.legDiff > 0 ? `还差 ${st.legDiff} 只脚` : `多了 ${Math.abs(st.legDiff)} 只脚`);
                const diffCls = st.legDiff === 0 ? 'optics-badge--real' : 'optics-badge--focal';
                return `
                    ${head}
                    <div class="quest-lab-grid">
                        <div class="quest-lab-stage">
                            <div class="quest-lab-viewport">
                                <div id="crLabHost" class="quest-lab-canvas-host cr-lab-host" aria-label="鸡兔同笼假设法交互实验台">
                                    ${buildChickenRabbitSvg(st)}
                                </div>
                            </div>
                            <div class="quest-lab-hud">
                                <span id="crMetricAnimals">${iconHtml('bird')} ${st.chickens} 只鸡 · ${iconHtml('rabbit')} ${st.rabbits} 只兔</span>
                                <span id="crMetricLegs">总脚数 ${st.totalLegs} / ${st.targetLegs}</span>
                                <span id="crMetricDiff" class="${diffCls}">${st.legDiff === 0 ? `${iconHtml('check_circle')} ` : ''}${diffText}</span>
                            </div>
                            <div class="quest-lab-goals">
                                <span id="crGoalAllChicken" class="${st.goalAllChicken ? 'quest-goal-done' : ''}" data-goal-done="${st.goalAllChicken ? '1' : '0'}">${goalMarkup(st.goalAllChicken, '观察「假设全是鸡（0只兔）」少算 8 只脚')}</span>
                                <span id="crGoalMatched" class="${st.goalMatched ? 'quest-goal-done' : ''}" data-goal-done="${st.goalMatched ? '1' : '0'}">${goalMarkup(st.goalMatched, '调出恰好 28 只脚的鸡兔组合')}</span>
                            </div>
                        </div>
                        <div class="quest-lab-controls">
                            <label class="quest-slider-row quest-slider-row--highlight">
                                <span>把鸡换成兔：<strong id="crValRabbits">${st.rabbits}</strong> 只兔（每换 1 只，脚数 +2）</span>
                                <input id="crSliderRabbits" class="dsh-range-slider" type="range" min="0" max="${st.totalHeads}" step="1" value="${st.rabbits}" />
                            </label>
                            <div class="optics-quick-zones">
                                <button type="button" class="quest-micro-chip" data-cr-jump="0">${iconHtml('bird')}<span>假设全是鸡 (0兔)</span></button>
                                <button type="button" class="quest-micro-chip" data-cr-delta="-1">−1 只兔</button>
                                <button type="button" class="quest-micro-chip" data-cr-delta="1">+1 只兔（脚+2）</button>
                                <button type="button" class="quest-micro-chip" data-cr-jump="4">${iconHtml('target')}<span>4只兔 (28脚)</span></button>
                            </div>
                            <p class="quest-lab-stem"><strong>${renderInlineRichText(card.checkQuestion?.stem || '')}</strong></p>
                            <div class="quest-options-grid quest-options-grid--compact">${opts}</div>
                        </div>
                    </div>
                `;
            }

            if (card.labKind === 'calculus_tangent') {
                const st = calculusState;
                const trendCls = Math.abs(st.slope) <= 0.08
                    ? 'optics-badge--focal'
                    : (st.slope > 0 ? 'optics-badge--real' : 'optics-badge--virtual');
                return `
                    ${head}
                    <div class="quest-lab-grid">
                        <div class="quest-lab-stage">
                            <div class="quest-lab-viewport">
                                <div id="calculusLabHost" class="quest-lab-canvas-host calculus-lab-host" aria-label="高中导数切线斜率实时交互实验台">
                                    ${buildCalculusLabSvg(st)}
                                </div>
                                <div class="quest-lab-formula-overlay" id="calcFormulaOverlay">
                                    <code>f(x) = ⅓x³ - x · f'(x) = x² - 1</code>
                                    <span id="calcFormulaLive">x₀=${st.x0} · f'(x₀)=<strong>${st.slope}</strong></span>
                                </div>
                                <span class="quest-lab-drag-hint">${iconHtml('move_horizontal')}<span>可左右拖动切点 x₀</span></span>
                            </div>
                            <div class="quest-lab-hud">
                                <span id="calcMetricX">切点 x₀=${st.x0}</span>
                                <span id="calcMetricSlope">斜率 f'(x₀)=${st.slope}</span>
                                <span id="calcMetricTrend" class="${trendCls}">${escapeHtml(st.trend)}</span>
                            </div>
                            <div class="quest-lab-goals">
                                <span id="calcGoalStationary" class="${st.goalStationary ? 'quest-goal-done' : ''}" data-goal-done="${st.goalStationary ? '1' : '0'}">${goalMarkup(st.goalStationary, "拖到驻点 x₀ = -1 或 1（金色水平切线 f'=0）")}</span>
                                <span id="calcGoalDecreasing" class="${st.goalDecreasing ? 'quest-goal-done' : ''}" data-goal-done="${st.goalDecreasing ? '1' : '0'}">${goalMarkup(st.goalDecreasing, '拖进 (-1, 1) 观察红色负斜率递减段')}</span>
                            </div>
                        </div>
                        <div class="quest-lab-controls">
                            <label class="quest-slider-row quest-slider-row--highlight">
                                <span>切点横坐标 x₀ = <strong id="calcValX">${st.x0}</strong>（切线斜率 f'(x₀) = <strong id="calcValSlopeInline">${st.slope}</strong>）</span>
                                <input id="calcSliderX" class="dsh-range-slider" type="range" min="-2.2" max="2.2" step="0.1" value="${st.x0}" />
                            </label>
                            <div class="optics-quick-zones">
                                <button type="button" class="quest-micro-chip" data-calc-jump="-1.5">${iconHtml('trending_up')}<span>x=-1.5</span></button>
                                <button type="button" class="quest-micro-chip" data-calc-jump="-1">${iconHtml('star')}<span>x=-1 极大</span></button>
                                <button type="button" class="quest-micro-chip" data-calc-jump="0">${iconHtml('activity')}<span>x=0 递减</span></button>
                                <button type="button" class="quest-micro-chip" data-calc-jump="1">${iconHtml('star')}<span>x=1 极小</span></button>
                            </div>
                            <p class="quest-lab-stem"><strong>${renderInlineRichText(card.checkQuestion?.stem || '')}</strong></p>
                            <div class="quest-options-grid quest-options-grid--compact">${opts}</div>
                        </div>
                    </div>
                `;
            }

            return `
                ${head}
                <div class="quest-lab-grid">
                    <div class="quest-lab-stage">
                        <div class="quest-lab-viewport">
                            <div id="coneLabCanvasHost" class="quest-lab-canvas-host" aria-label="圆锥与同底等高圆柱 3D 交互实验台"></div>
                            <div class="quest-lab-formula-overlay" id="labFormulaOverlay">
                                <code>V = ⅓πr²h</code>
                                <span id="labFormulaLive">⅓π × ${labState.radius}² × ${labState.height} = <strong>${labState.coneVolume}</strong></span>
                            </div>
                            <span class="quest-lab-drag-hint">${iconHtml('rotate_3d')}<span>拖动可旋转视角</span></span>
                        </div>
                        <div class="quest-lab-hud">
                            <span id="labMetricCone">圆锥 ${labState.coneVolume}</span>
                            <span id="labMetricCyl">圆柱 ${labState.cylinderVolume}</span>
                            <span id="labMetricRatio">${labState.volumeRatio}×</span>
                        </div>
                        <div class="quest-lab-goals">
                            <span id="labGoalDouble" class="${labState.goalDoubleRadius ? 'quest-goal-done' : ''}" data-goal-done="${labState.goalDoubleRadius ? '1' : '0'}">${goalMarkup(labState.goalDoubleRadius, '半径 r 调至 3.0')}</span>
                            <span id="labGoalCyl" class="${labState.goalCompareCylinder ? 'quest-goal-done' : ''}" data-goal-done="${labState.goalCompareCylinder ? '1' : '0'}">${goalMarkup(labState.goalCompareCylinder, '打开圆柱对比框')}</span>
                        </div>
                    </div>
                    <div class="quest-lab-controls">
                        <label class="quest-slider-row quest-slider-row--highlight">
                            <span>半径 r = <strong id="labValRadius">${labState.radius}</strong></span>
                            <input id="labSliderRadius" class="dsh-range-slider" type="range" min="1.0" max="3.5" step="0.5" value="${labState.radius}" />
                        </label>
                        <label class="quest-slider-row">
                            <span>高度 h = <strong id="labValHeight">${labState.height}</strong></span>
                            <input id="labSliderHeight" class="dsh-range-slider" type="range" min="1.5" max="5.0" step="0.5" value="${labState.height}" />
                        </label>
                        <label class="quest-toggle-row">
                            <input id="labToggleCylinder" type="checkbox" ${labState.showCylinder ? 'checked' : ''} />
                            <span>显示等底等高圆柱框（1/3 对比）</span>
                        </label>
                        <p class="quest-lab-stem"><strong>${renderInlineRichText(card.checkQuestion?.stem || '')}</strong></p>
                        <div class="quest-options-grid quest-options-grid--compact">${opts}</div>
                    </div>
                </div>
            `;
        }

        if (card.type === 'active_recall') {
            const showVar = fsrsUseVariant && card.variant?.front;
            const qText = showVar ? card.variant.front : card.front;
            const aText = showVar ? card.variant.back : card.back;
            return `
                ${head}
                <div class="quest-transfer-card">
                    <div class="quest-transfer-card__toolbar">
                        ${card.variant ? `
                            <button type="button" class="ghost-button" id="questToggleVariantBtn">
                                ${showVar ? `${iconHtml('undo')}<span>切回原题概念卡</span>` : `${iconHtml('dices')}<span>切换动态迁移变式题（打破机械背诵）</span>`}
                            </button>
                        ` : ''}
                    </div>
                    <div class="quest-transfer-card__face">
                        <p class="quest-transfer-card__q">${renderInlineRichText(qText)}</p>
                        <details class="quest-transfer-card__reveal" open>
                            <summary>点击核对解析，再按四档给自己打分</summary>
                            <div class="quest-transfer-card__a">${renderInlineRichText(aText)}</div>
                        </details>
                    </div>
                    <div class="fsrs-rating-row">
                        <button type="button" class="fsrs-rate-btn fsrs-rate-btn--1" data-quest-fsrs-rate="1">1 · 忘了<small>10分钟后</small></button>
                        <button type="button" class="fsrs-rate-btn fsrs-rate-btn--2" data-quest-fsrs-rate="2">2 · 模糊<small>缩短间隔</small></button>
                        <button type="button" class="fsrs-rate-btn fsrs-rate-btn--3" data-quest-fsrs-rate="3">3 · 记得<small>最推荐</small></button>
                        <button type="button" class="fsrs-rate-btn fsrs-rate-btn--4" data-quest-fsrs-rate="4">4 · 秒杀<small>大幅延长</small></button>
                    </div>
                </div>
            `;
        }

        return head;
    }

    function buildEvaluationBannerMarkup(evaluation) {
        const cls = evaluation.isCorrect ? 'quest-eval-banner--ok' : 'quest-eval-banner--warn';
        const badgeHtml = evaluation.isCorrect
            ? `${iconHtml('check_circle')}<span>思路通关 · +${evaluation.xpDelta || 0} XP</span>`
            : `${iconHtml('puzzle')}<span>错因定位${evaluation.misconceptionTag ? `（${escapeHtml(evaluation.misconceptionTag)}）` : ''} · 已加入复习计划</span>`;
        let celebrationCta = '';
        if (evaluation.nodeJustCompleted) {
            celebrationCta = evaluation.newlyUnlockedNodeId
                ? `<div class="quest-eval-cta-row"><span class="quest-eval-celebrate-tag">${iconHtml('trophy')}<span>本关全部拿下！已同步至 AI 主动记忆</span></span><button type="button" class="accent-button quest-eval-cta" data-quest-advance-node="${escapeHtml(evaluation.newlyUnlockedNodeId)}">进入下一关 →</button></div>`
                : `<div class="quest-eval-cta-row"><span class="quest-eval-celebrate-tag">${iconHtml('trophy')}<span>专题闯关圆满通关！</span></span><button type="button" class="accent-button quest-eval-cta" id="questEvalOpenFsrsBtn">查看掌握图谱 →</button></div>`;
        }
        return `<div class="quest-eval-banner ${cls}"><strong class="quest-eval-banner__title">${badgeHtml}</strong><p>${renderInlineRichText(evaluation.feedback)}</p>${celebrationCta}</div>`;
    }

    function bindQuestArenaDomEvents(node, card) {
        const pane = getEl('questStagePane');
        if (!pane) return;

        pane.querySelectorAll('[data-quest-node-id]').forEach((btn) => {
            btn.addEventListener('click', async () => {
                const nodeId = btn.getAttribute('data-quest-node-id');
                if (!nodeId || !chatAPI?.dshStartQuestNode) return;
                const res = await chatAPI.dshStartQuestNode({ ...getActiveContextParams(), nodeId });
                const data = unwrapIpc(res);
                if (data?.quest) {
                    questBundle = data;
                    activeCardIndex = 0;
                    resetCardLocalUi();
                    renderQuestArena();
                }
            });
        });

        pane.querySelectorAll('[data-quest-card-idx]').forEach((btn) => {
            btn.addEventListener('click', () => {
                activeCardIndex = Number(btn.getAttribute('data-quest-card-idx') || 0);
                resetCardLocalUi();
                renderQuestArena();
            });
        });

        pane.querySelectorAll('[data-choice-option]').forEach((btn) => {
            btn.addEventListener('click', () => {
                selectedOptionId = btn.getAttribute('data-choice-option') || '';
                pane.querySelectorAll('[data-choice-option]').forEach((el) => {
                    el.classList.toggle('quest-option-btn--selected', el === btn);
                });
            });
        });

        pane.querySelectorAll('[data-bug-step]').forEach((btn) => {
            btn.addEventListener('click', () => {
                selectedBugStepId = btn.getAttribute('data-bug-step') || '';
                pane.querySelectorAll('[data-bug-step]').forEach((el) => {
                    el.classList.toggle('quest-bug-step--selected', el === btn);
                });
            });
        });

        pane.querySelectorAll('[data-fix-option]').forEach((btn) => {
            btn.addEventListener('click', () => {
                selectedFixId = btn.getAttribute('data-fix-option') || '';
                pane.querySelectorAll('[data-fix-option]').forEach((el) => {
                    el.classList.toggle('quest-option-btn--selected', el === btn);
                });
            });
        });

        pane.querySelectorAll('[data-add-token-id]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const id = btn.getAttribute('data-add-token-id');
                if (id && !assembledTokenIds.includes(id)) {
                    assembledTokenIds.push(id);
                    renderQuestArena();
                }
            });
        });

        pane.querySelectorAll('[data-remove-tile-idx]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const idx = Number(btn.getAttribute('data-remove-tile-idx'));
                if (Number.isInteger(idx)) {
                    assembledTokenIds.splice(idx, 1);
                    renderQuestArena();
                }
            });
        });

        getEl('questToggleVariantBtn')?.addEventListener('click', () => {
            fsrsUseVariant = !fsrsUseVariant;
            renderQuestArena();
        });

        pane.querySelectorAll('[data-quest-fsrs-rate]').forEach((btn) => {
            btn.addEventListener('click', async () => {
                const rating = Number(btn.getAttribute('data-quest-fsrs-rate') || 3);
                await submitActiveCard({ rating, usedVariant: fsrsUseVariant }, node, card);
            });
        });

        getEl('questSubmitCardBtn')?.addEventListener('click', async () => {
            if (!card) return;
            if (card.type === 'choice_scaffold') {
                if (!selectedOptionId) { showToast('请先选择一个选项再检验～', 'info'); return; }
                await submitActiveCard({ optionId: selectedOptionId }, node, card);
            } else if (card.type === 'spot_bug') {
                if (!selectedBugStepId) { showToast('请先点击找出出错的那一步！', 'info'); return; }
                await submitActiveCard({ stepId: selectedBugStepId, fixId: selectedFixId }, node, card);
            } else if (card.type === 'assemble') {
                await submitActiveCard({ order: assembledTokenIds }, node, card);
            } else if (card.type === 'interactive_lab') {
                const activeLabState = card.labKind === 'optics_lens'
                    ? opticsState
                    : (card.labKind === 'chicken_rabbit'
                        ? chickenRabbitState
                        : (card.labKind === 'calculus_tangent' ? calculusState : labState));
                await submitActiveCard({ optionId: selectedOptionId, labState: activeLabState }, node, card);
            }
        });

        pane.querySelectorAll('[data-quest-advance-node]').forEach((btn) => {
            btn.addEventListener('click', async () => {
                const nextNodeId = btn.getAttribute('data-quest-advance-node');
                if (!nextNodeId || !chatAPI?.dshStartQuestNode) return;
                const res = await chatAPI.dshStartQuestNode({ ...getActiveContextParams(), nodeId: nextNodeId });
                const data = unwrapIpc(res);
                if (data?.quest) {
                    questBundle = data;
                    activeCardIndex = 0;
                    resetCardLocalUi();
                    renderQuestArena();
                }
            });
        });

        getEl('questEvalOpenFsrsBtn')?.addEventListener('click', () => {
            openFsrsTab?.();
        });

        getEl('questNextCardBtn')?.addEventListener('click', () => {
            if (node && activeCardIndex + 1 < node.cards.length) {
                activeCardIndex += 1;
                resetCardLocalUi();
                renderQuestArena();
            }
        });

        getEl('questRequestHintBtn')?.addEventListener('click', async () => {
            if (!node || !card || !chatAPI?.dshRequestSocraticHint) return;
            const nextLevel = Math.min(3, (lastHint?.level || 0) + 1);
            const res = await chatAPI.dshRequestSocraticHint({
                ...getActiveContextParams(),
                nodeId: node.id,
                cardId: card.id,
                hintLevel: nextLevel,
            });
            const data = unwrapIpc(res);
            if (data) {
                lastHint = data;
                renderQuestArena();
            }
        });

        getEl('questAskCopilotBtn')?.addEventListener('click', async () => {
            if (!card) return;
            let prompt = `我在闯关活卡片「${card.title}」卡壳了：${card.prompt}。请用三阶苏格拉底脚手架引导我思考，不要直接给答案！`;
            if (card.type === 'interactive_lab') {
                if (card.labKind === 'optics_lens') {
                    prompt = `我正在做「${card.title}」凸透镜光路实验（当前焦距 f=${opticsState.focalLength}cm，物距 u=${opticsState.objectDist}cm，像距 v=${opticsState.imageDist ?? '∞'}cm，成像=${opticsState.imageNature}），请用苏格拉底提问的方式启发我理解实像和虚像的变化规律，不要直接告诉我选项！`;
                } else if (card.labKind === 'chicken_rabbit') {
                    prompt = `我正在做小学数学「鸡兔同笼」假设法沙盒（共 ${chickenRabbitState.totalHeads} 个头，当前 ${chickenRabbitState.chickens} 只鸡、${chickenRabbitState.rabbits} 只兔，共 ${chickenRabbitState.totalLegs} 只脚，目标 ${chickenRabbitState.targetLegs} 只脚），请用小学生容易听懂的比喻启发我理解为什么差脚数除以 2 算出的是兔子，不要直接报答案！`;
                } else if (card.labKind === 'calculus_tangent') {
                    prompt = `我正在做高中数学导数切线沙盒（f(x)=⅓x³-x，当前切点 x₀=${calculusState.x0}，切线斜率 f'(x₀)=${calculusState.slope}，${calculusState.trend}），请用苏格拉底方式启发我理解极值判定中“导数过零且左右变号”的充要关系，不要直接剧透选项！`;
                } else {
                    prompt = `我正在做「${card.title}」3D 实验（当前 r=${labState.radius}, h=${labState.height}, 圆锥体积 V=${labState.coneVolume}, 圆柱对比=${labState.showCylinder ? '开启' : '关闭'}），请用苏格拉底提问的方式启发我理解半径翻倍的体积规律，不要直接告诉我选项！`;
                }
            }
            // NotebookLM Split Co-Pilot: keep the lab/quest live on the left while chatting with Unico on the right!
            await setStageMode('split');
            if (typeof sendChatPrompt === 'function') {
                await sendChatPrompt(prompt);
            } else {
                const input = getEl('messageInput');
                if (input) { input.value = prompt; input.focus(); }
            }
        });

        getEl('questToggleSourceBtn')?.addEventListener('click', () => {
            showCardSource = !showCardSource;
            renderQuestArena();
        });

        getEl('questToggleHowToBtn')?.addEventListener('click', () => {
            showCardHowTo = !showCardHowTo;
            renderQuestArena();
        });

        getEl('questOpenGuideBtn')?.addEventListener('click', () => openGuideModal());

        const switchQuestPreset = async (val) => {
            if (!val || !chatAPI?.dshCompileTopicQuest) return;
            const params = getActiveContextParams();
            const res = val === '__compile__'
                ? await chatAPI.dshCompileTopicQuest({ ...params, sourceText: `围绕「${params.topicName || params.agentName}」生成循证闯关路线。` })
                : await chatAPI.dshCompileTopicQuest({ ...params, seedPresetId: val });
            const data = unwrapIpc(res);
            if (data?.quest) {
                questBundle = data;
                activeCardIndex = 0;
                resetCardLocalUi();
                renderQuestArena();
                showToast(`已切换闯关路线：${data.quest.title}`, 'success');
            }
        };

        const presetTrigger = getEl('questPresetTriggerBtn');
        const presetMenu = getEl('questPresetMenu');
        const closePresetMenu = () => {
            if (!presetMenu || presetMenu.classList.contains('hidden')) return;
            presetMenu.classList.add('hidden');
            presetTrigger?.setAttribute('aria-expanded', 'false');
        };
        const openPresetMenu = () => {
            if (!presetMenu) return;
            presetMenu.classList.remove('hidden');
            presetTrigger?.setAttribute('aria-expanded', 'true');
            syncIcons(presetMenu);
            const activeItem = presetMenu.querySelector('.ui-popover__item--active') || presetMenu.querySelector('.ui-popover__item');
            activeItem?.focus?.({ preventScroll: true });
        };

        presetTrigger?.addEventListener('click', (e) => {
            e.stopPropagation();
            if (presetMenu?.classList.contains('hidden')) {
                openPresetMenu();
            } else {
                closePresetMenu();
            }
        });

        presetMenu?.addEventListener('click', (e) => {
            e.stopPropagation();
            const itemBtn = e.target instanceof Element ? e.target.closest('[data-quest-preset-value]') : null;
            if (!itemBtn) return;
            const val = itemBtn.getAttribute('data-quest-preset-value');
            closePresetMenu();
            const hiddenSel = getEl('questPresetSelect');
            if (hiddenSel && val) hiddenSel.value = val;
            void switchQuestPreset(val);
        });

        presetMenu?.addEventListener('keydown', (e) => {
            const items = Array.from(presetMenu.querySelectorAll('[data-quest-preset-value]'));
            if (!items.length) return;
            const idx = items.indexOf(documentObj.activeElement);
            if (e.key === 'ArrowDown') {
                e.preventDefault();
                items[(idx + 1 + items.length) % items.length]?.focus();
            } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                items[(idx - 1 + items.length) % items.length]?.focus();
            } else if (e.key === 'Escape') {
                e.preventDefault();
                closePresetMenu();
                presetTrigger?.focus();
            }
        });

        getEl('questPresetSelect')?.addEventListener('change', (e) => {
            void switchQuestPreset(e.target.value);
        });

        syncIcons(pane);
    }

    async function submitActiveCard(answer, node, card) {
        if (!node || !card || !chatAPI?.dshSubmitQuestAnswer) return;
        const activeTelemetry = card.type === 'interactive_lab'
            ? (card.labKind === 'optics_lens'
                ? opticsState
                : (card.labKind === 'chicken_rabbit'
                    ? chickenRabbitState
                    : (card.labKind === 'calculus_tangent' ? calculusState : labState)))
            : undefined;
        const res = await chatAPI.dshSubmitQuestAnswer({
            ...getActiveContextParams(),
            nodeId: node.id,
            cardId: card.id,
            answer,
            telemetry: activeTelemetry,
        });
        const data = unwrapIpc(res);
        if (data?.quest) {
            questBundle = data;
            lastEvaluation = data.evaluation || null;
            renderQuestArena();
            void refreshHomeBannerAndStatus();
            if (data.evaluation?.nodeJustCompleted) {
                showToast(`通关「${node.title}」！已自动写入 AI 主动记忆并解锁下一关`, 'success');
            }
        }
    }

    // -------------------------------------------------------------------------
    // 2. Interactive STEM Sandboxes (delegated to modular labs/* controllers)
    // -------------------------------------------------------------------------
    function emitLabTelemetry(stateSnapshot, delayMs = 160) {
        clearTimeout(telemetryTimer);
        telemetryTimer = setTimeout(() => {
            const node = getActiveNode();
            const card = node?.cards?.[activeCardIndex];
            if (chatAPI?.dshRecordLabTelemetry && card) {
                void chatAPI.dshRecordLabTelemetry({
                    ...getActiveContextParams(),
                    cardId: card.id,
                    state: stateSnapshot,
                });
            }
        }, delayMs);
    }

    function mountThreeConeLab() {
        const mount = () => mountThreeConeLabModule({
            documentObj,
            windowObj,
            getEl,
            getStageMode: () => stageMode,
            getLabState: () => labState,
            computeLabMetrics,
            setLabGoalState,
            emitLabTelemetry,
        });
        const cleanup = mount();
        threeLabCleanup = cleanup;
        // three.js loads on demand: show the flat version now, then switch to 3D
        // once it arrives, if the same lab is still open.
        if (!windowObj.THREE && typeof windowObj.UniStudyLazyVendor?.ensureThree === 'function') {
            void windowObj.UniStudyLazyVendor.ensureThree().then((ok) => {
                if (!ok || !windowObj.THREE || threeLabCleanup !== cleanup) return;
                try { if (typeof cleanup === 'function') cleanup(); } catch (_error) { /* ignore */ }
                threeLabCleanup = mount();
            });
        }
    }

    function mountOpticsLab() {
        threeLabCleanup = mountOpticsLabModule({
            documentObj,
            windowObj,
            getEl,
            getOpticsState: () => opticsState,
            computeOpticsMetrics,
            setLabGoalState,
            emitLabTelemetry,
        });
    }

    function mountChickenRabbitLab() {
        threeLabCleanup = mountChickenRabbitLabModule({
            documentObj,
            getEl,
            getChickenRabbitState: () => chickenRabbitState,
            computeChickenRabbitMetrics,
            setLabGoalState,
            syncIcons,
            emitLabTelemetry,
        });
    }

    function mountCalculusLab() {
        threeLabCleanup = mountCalculusLabModule({
            documentObj,
            windowObj,
            getEl,
            getCalculusState: () => calculusState,
            computeCalculusMetrics,
            setLabGoalState,
            emitLabTelemetry,
        });
    }

    // -------------------------------------------------------------------------
    // 3. FSRS-6 Cognitive Graph & Multi-Factor Recall Panel
    // -------------------------------------------------------------------------
    async function loadFsrsCognitivePanel() {
        if (!chatAPI?.dshGetFsrsDashboard) return;
        const [dashRes, rankRes, testsRes] = await Promise.all([
            chatAPI.dshGetFsrsDashboard({}),
            chatAPI.dshRankCognitiveMemory({ query: recallQuery, weights: recallWeights }),
            typeof chatAPI?.dshListSelfTests === 'function'
                ? chatAPI.dshListSelfTests({ limit: 6 }).catch(() => null)
                : Promise.resolve(null),
        ]);
        fsrsDashboard = unwrapIpc(dashRes);
        const rankData = unwrapIpc(rankRes);
        recallResults = Array.isArray(rankData) ? rankData : (Array.isArray(rankData?.items) ? rankData.items : []);
        const testsData = unwrapIpc(testsRes);
        selfTestHistory = Array.isArray(testsData?.items) ? testsData.items : [];
        renderFsrsCognitivePanel();
    }

    function buildConceptEmptyMarkup(totalConcepts) {
        if (!Number(totalConcepts)) {
            return `<div class="dsh-concept-empty">${unicoArtHtml('map', 'sm')}<span>还没有知识点掌握数据。做几张卡片或几道题后，这里会画出你的知识地图。</span></div>`;
        }
        return `<div class="dsh-concept-empty">${unicoArtHtml('search', 'xs')}<span>没有符合筛选的知识点，可以切回「全部」或清空关键词。</span></div>`;
    }

    function buildConceptGraphSvg(concepts = [], dueCards = []) {
        const list = Array.isArray(concepts) ? concepts.slice(0, 24) : [];
        if (list.length === 0) return buildConceptEmptyMarkup(0);

        const dueCountBySubject = new Map();
        const dueCountByConcept = new Map();
        for (const card of (Array.isArray(dueCards) ? dueCards : [])) {
            const subj = String(card?.subject || '综合').split('·')[0].trim() || '综合';
            dueCountBySubject.set(subj, (dueCountBySubject.get(subj) || 0) + 1);
            if (card?.conceptId) {
                dueCountByConcept.set(card.conceptId, (dueCountByConcept.get(card.conceptId) || 0) + 1);
            }
        }

        const groupMap = new Map();
        for (const node of list) {
            const subject = String(node.subject || '综合').trim() || '综合';
            if (!groupMap.has(subject)) groupMap.set(subject, []);
            groupMap.get(subject).push(node);
        }

        const groups = Array.from(groupMap.entries()).map(([subject, items]) => {
            const avgPct = Math.round(
                items.reduce((sum, item) => sum + Math.round((item.mastery || 0) * 100), 0) / Math.max(1, items.length),
            );
            const sortedItems = [...items].sort((a, b) => (a.mastery || 0) - (b.mastery || 0));
            const baseSubj = subject.split('·')[0].trim();
            const dueCount = items.reduce((s, item) => s + (dueCountByConcept.get(item.id) || 0), 0)
                || dueCountBySubject.get(subject)
                || dueCountBySubject.get(baseSubj)
                || 0;
            return { subject, items: sortedItems, avgPct, dueCount };
        }).sort((a, b) => (b.dueCount - a.dueCount) || (a.avgPct - b.avgPct));

        const groupsHtml = groups.map((group) => {
            const groupTone = group.avgPct >= 75 ? 'mastered' : (group.avgPct >= 50 ? 'growing' : 'weak');
            const rowsHtml = group.items.map((node) => {
                const pct = Math.round((node.mastery || 0) * 100);
                const tone = pct >= 75 ? 'mastered' : (pct >= 50 ? 'growing' : 'weak');
                const isSelected = selectedConceptId === node.id;
                const dueForNode = dueCountByConcept.get(node.id) || 0;
                return `
                    <button
                        type="button"
                        class="fsrs-graph-node fsrs-mastery-tile fsrs-deck-concept-row fsrs-mastery-tile--${tone}${isSelected ? ' fsrs-graph-node--selected' : ''}"
                        data-concept-id="${escapeHtml(node.id)}"
                        data-concept-label="${escapeHtml(node.label)}"
                        aria-pressed="${isSelected ? 'true' : 'false'}"
                        aria-label="${escapeHtml(node.label)} 掌握度 ${pct}%"
                    >
                        <span class="fsrs-deck-concept-row__dot fsrs-deck-concept-row__dot--${tone}" aria-hidden="true"></span>
                        <span class="fsrs-deck-concept-row__name">${escapeHtml(node.label)}</span>
                        ${dueForNode > 0 ? `<span class="fsrs-deck-concept-row__due">待练</span>` : ''}
                        <span class="fsrs-deck-concept-row__bar" aria-hidden="true">
                            <span class="fsrs-mastery-tile__fill fsrs-mastery-tile__fill--${tone}" style="width:${Math.max(6, Math.min(100, pct))}%"></span>
                        </span>
                        <span class="fsrs-deck-concept-row__pct fsrs-mastery-tile__pct--${tone}">${pct}%</span>
                        <span class="fsrs-deck-concept-row__cta">练习</span>
                    </button>
                `;
            }).join('');

            return `
                <article class="fsrs-mastery-group remnote-deck-card">
                    <div class="remnote-deck-card__head">
                        <div class="remnote-deck-card__title-wrap">
                            <strong class="fsrs-mastery-group__subject">${escapeHtml(group.subject)}</strong>
                            <span class="fsrs-mastery-group__meta">${group.items.length} 个考点</span>
                            ${group.dueCount > 0 ? `<span class="remnote-deck-card__due-badge">待复习 ${group.dueCount}</span>` : ''}
                        </div>
                        <div class="remnote-deck-card__head-right">
                            <span class="fsrs-mastery-group__avg fsrs-mastery-group__avg--${groupTone}">掌握 ${group.avgPct}%</span>
                            <button type="button" class="remnote-deck-card__study-btn" data-fsrs-start-subject="${escapeHtml(group.subject)}">
                                <span>复习本组</span>
                                <span class="material-symbols-outlined" aria-hidden="true">chevron_right</span>
                            </button>
                        </div>
                    </div>
                    <div class="remnote-deck-card__rows">${rowsHtml}</div>
                </article>
            `;
        }).join('');

        return `
            <div class="fsrs-mastery-matrix remnote-deck-list" role="region" aria-label="学科牌组与知识点掌握列表">
                ${groupsHtml}
            </div>
        `;
    }

    function renderFsrsCognitivePanel() {
        const panel = getEl('fsrsCognitivePanel');
        if (!panel || !fsrsDashboard) return;

        const summary = fsrsDashboard.summary || {};
        const actualDueCards = Array.isArray(fsrsDashboard.dueCards) ? fsrsDashboard.dueCards : [];
        const baseQueue = actualDueCards.length > 0 ? actualDueCards : (fsrsDashboard.allCards || []);
        const subjectFilteredQueue = fsrsSessionSubjectFilter
            ? baseQueue.filter((c) => {
                const subj = String(c?.subject || '').trim();
                const filterBase = fsrsSessionSubjectFilter.split('·')[0].trim();
                return subj === fsrsSessionSubjectFilter || subj.startsWith(filterBase) || filterBase.startsWith(subj.split('·')[0].trim());
            })
            : baseQueue;
        const queue = subjectFilteredQueue.length > 0 ? subjectFilteredQueue : baseQueue;
        if (fsrsActiveCardIndex >= queue.length) fsrsActiveCardIndex = 0;
        const activeCard = queue[fsrsActiveCardIndex] || null;
        const cardFront = fsrsUseVariant && activeCard?.variant?.front ? activeCard.variant.front : activeCard?.front;
        const cardBack = fsrsUseVariant && activeCard?.variant?.back ? activeCard.variant.back : activeCard?.back;
        const previews = activeCard?.ratingPreviews || [];
        const tierCounts = countFsrsMasteryTiers(fsrsDashboard.concepts);
        const filteredConcepts = filterFsrsMasteryNodes(fsrsDashboard.concepts, {
            tier: fsrsConceptTier,
            query: fsrsConceptQuery,
        });

        const recallRows = (recallResults || []).slice(0, 5).map((item, idx) => {
            const sem = Number(item.scoreBreakdown?.semantic || 0) * 100;
            const grp = Number(item.scoreBreakdown?.graph || 0) * 100;
            const fgt = Number(item.scoreBreakdown?.forgetting || 0) * 100;
            const err = Number(item.scoreBreakdown?.error || 0) * 100;
            const tagsHtml = Array.isArray(item.activatedTags) && item.activatedTags.length > 0
                ? `<div class="fsrs-recall-tags">${iconHtml('waves')}<span>自动联想到这些考点：</span>${item.activatedTags.map((t) => `<span class="vcp-tag-pill">${escapeHtml(t.tag)} <em>${Number(t.energy).toFixed(2)}</em></span>`).join('')}</div>`
                : '';
            return `
                <div class="fsrs-recall-row ${idx === 0 ? 'fsrs-recall-row--top' : ''}">
                    <div class="fsrs-recall-row__head">
                        <span class="fsrs-recall-rank">#${idx + 1}</span>
                        <strong>${escapeHtml(item.conceptLabel || item.title)}</strong>
                        <span class="fsrs-recall-score">推荐优先级 ${(Number(item.cognitiveScore || 0) * 100).toFixed(1)}</span>
                    </div>
                    <div class="fsrs-stacked-bar" aria-label="推荐理由占比（满宽=100分）">
                        <span class="fsrs-stacked-seg fsrs-stacked-seg--sem" style="width:${Math.min(100, sem).toFixed(1)}%" title="题目相关 ${sem.toFixed(1)}"></span>
                        <span class="fsrs-stacked-seg fsrs-stacked-seg--wave" style="width:${Math.min(100, grp).toFixed(1)}%" title="考点联想 ${grp.toFixed(1)}"></span>
                        <span class="fsrs-stacked-seg fsrs-stacked-seg--fgt" style="width:${Math.min(100, fgt).toFixed(1)}%" title="急需复习 ${fgt.toFixed(1)}"></span>
                        <span class="fsrs-stacked-seg fsrs-stacked-seg--err" style="width:${Math.min(100, err).toFixed(1)}%" title="历史易错 ${err.toFixed(1)}"></span>
                    </div>
                    <div class="fsrs-recall-bars">
                        <span><i class="fsrs-dot fsrs-dot--sem"></i>题目相关 ${sem.toFixed(1)}</span>
                        <span><i class="fsrs-dot fsrs-dot--wave"></i>考点联想 ${grp.toFixed(1)}</span>
                        <span><i class="fsrs-dot fsrs-dot--fgt"></i>急需复习 ${fgt.toFixed(1)}</span>
                        <span><i class="fsrs-dot fsrs-dot--err"></i>历史易错 ${err.toFixed(1)}</span>
                        <span>记住率 ${Math.round((item.retrievability || 0) * 100)}%</span>
                    </div>
                    ${tagsHtml}
                </div>
            `;
        }).join('');

        const recoveryStorage = typeof localStorage !== 'undefined' ? localStorage : null;
        const dueTotal = summary.dueCount ?? baseQueue.length;
        const avgRetPct = Math.round((summary.avgRetrievability || 0) * 100);
        const ringCirc = 2 * Math.PI * 20;
        const ringOffset = (ringCirc * (1 - Math.min(100, Math.max(0, avgRetPct)) / 100)).toFixed(1);
        const queueProgressPct = queue.length > 0 ? Math.round(((fsrsActiveCardIndex + 1) / queue.length) * 100) : 100;
        const activeRetPct = Math.round((activeCard?.retrievability || 0) * 100);
        const activeRetTone = activeRetPct >= 75 ? 'mastered' : (activeRetPct >= 50 ? 'growing' : 'weak');
        const queueChipsHtml = queue.slice(0, 8).map((card, idx) => {
            const pct = Math.round((card.retrievability || 0) * 100);
            const tone = pct >= 75 ? 'mastered' : (pct >= 50 ? 'growing' : 'weak');
            const shortTitle = String(card.conceptLabel || card.subject || `卡片 ${idx + 1}`).split('·')[0].trim();
            return `
                <button type="button" class="fsrs-queue-chip${idx === fsrsActiveCardIndex ? ' is-active' : ''}" data-fsrs-queue-idx="${idx}" title="${escapeHtml(card.front || shortTitle)}">
                    <span class="fsrs-queue-chip__dot fsrs-queue-chip__dot--${tone}"></span>
                    <span class="fsrs-queue-chip__name">${idx + 1}. ${escapeHtml(shortTitle)}</span>
                    <span class="fsrs-queue-chip__pct">${pct}%</span>
                </button>
            `;
        }).join('');

        if (fsrsReviewMode === 'session') {
            // MODE B: Mochi × RemNote × Readwise Distraction-Free Focused Review Session
            panel.innerHTML = `
                <div class="fsrs-dashboard mochi-session" data-review-mode="session">
                    <div class="mochi-session__bar">
                        <div class="mochi-session__bar-left">
                            <button type="button" class="mochi-back-btn" id="fsrsExitSessionBtn">
                                <span class="material-symbols-outlined" aria-hidden="true">arrow_back</span>
                                <span>返回牌组总览</span>
                            </button>
                            ${fsrsSessionSubjectFilter ? `
                            <span class="mochi-scope-chip">
                                <span>${escapeHtml(fsrsSessionSubjectFilter)}</span>
                                <button type="button" id="fsrsClearScopeBtn" title="切回全部待复习卡片" aria-label="切回全部">×</button>
                            </span>` : ''}
                        </div>
                        <div class="mochi-session__progress">
                            <div class="mochi-session__track" aria-hidden="true"><span style="width:${queueProgressPct}%"></span></div>
                            <span class="mochi-session__count">${queue.length > 0 ? `${fsrsActiveCardIndex + 1} / ${queue.length}` : '0 / 0'}</span>
                        </div>
                        <div class="mochi-session__bar-right">
                            ${queue.length > 1 ? `
                            <div class="fsrs-deck-nav" role="group" aria-label="切换复习卡">
                                <button type="button" class="fsrs-deck-nav__btn" id="fsrsPrevCardBtn" title="上一张复习卡" aria-label="上一张复习卡"><span class="material-symbols-outlined" aria-hidden="true">chevron_left</span></button>
                                <button type="button" class="fsrs-deck-nav__btn" id="fsrsNextCardBtn" title="下一张复习卡" aria-label="下一张复习卡"><span class="material-symbols-outlined" aria-hidden="true">chevron_right</span></button>
                            </div>` : ''}
                            <button type="button" class="ghost-button fsrs-variant-btn" id="fsrsPanelToggleVariantBtn" title="换一道同考点变式题测真懂">
                                ${fsrsUseVariant ? `${iconHtml('undo')}<span>原题</span>` : `${iconHtml('dices')}<span>换变式题</span>`}
                            </button>
                        </div>
                    </div>

                    ${activeCard ? `
                        <article class="mochi-card ${fsrsCardFlipped ? 'mochi-card--flipped' : ''}">
                            <div class="mochi-card__head">
                                <div class="mochi-card__breadcrumb">
                                    <span class="quest-subject-badge">${escapeHtml(activeCard.subject)}</span>
                                    <span class="mochi-card__sep" aria-hidden="true">/</span>
                                    <span class="mochi-card__source">${escapeHtml(activeCard.sourceCitation || '学习资料')}</span>
                                    ${activeCard.demo ? '<span class="fsrs-demo-badge" title="内置示例卡，可以删掉">演示</span>' : ''}
                                </div>
                                <span class="fsrs-ret-pill fsrs-ret-pill--${activeRetTone}">记忆保持 ${activeRetPct}%</span>
                            </div>

                            <div class="mochi-card__body">
                                <div class="mochi-card__question">
                                    ${renderInlineRichText(cardFront)}
                                </div>
                                ${fsrsCardFlipped ? `
                                    <div class="mochi-card__answer">
                                        <span class="fsrs-review-card__back-label">参考解析与关键要点</span>
                                        <div class="mochi-card__answer-text">${renderInlineRichText(cardBack)}</div>
                                    </div>
                                ` : `
                                    <p class="mochi-card__hint">先在脑中完整回忆解题步骤与关键公式，再翻卡核对</p>
                                `}
                            </div>

                            <div class="mochi-card__meta-foot">
                                <div class="fsrs-card-shortcuts">
                                    <span><kbd>Space</kbd> 翻卡</span>
                                    <span><kbd>1</kbd>–<kbd>4</kbd> 自评</span>
                                    <span><kbd>V</kbd> 变式题</span>
                                    <span><kbd>Esc</kbd> 总览</span>
                                </div>
                                <div class="fsrs-card-manage-row">
                                    <button type="button" class="ghost-button fsrs-card-delete-btn" id="fsrsDeleteActiveCardBtn" title="不再复习这张卡">${iconHtml('delete')}<span>删除</span></button>
                                    ${(fsrsDashboard.allCards || []).some((c) => c.demo) ? `<button type="button" class="ghost-button fsrs-card-delete-btn" id="fsrsClearDemoCardsBtn" title="删掉全部内置示例卡">${iconHtml('delete')}<span>清演示</span></button>` : ''}
                                </div>
                            </div>
                        </article>

                        <div class="mochi-dock" role="region" aria-label="复习操作区">
                            ${fsrsCardFlipped ? `
                                <div class="fsrs-rating-row mochi-dock__ratings">
                                    ${[1, 2, 3, 4].map((r) => {
                                        const pv = previews.find((p) => p.rating === r);
                                        const labels = { 1: '忘了', 2: '模糊', 3: '记得', 4: '秒杀' };
                                        return `<button type="button" class="fsrs-rate-btn fsrs-rate-btn--${r}" data-fsrs-panel-rate="${r}"><span>${r} · ${labels[r]}</span><small>${escapeHtml(pv?.intervalLabel || '')}</small></button>`;
                                    }).join('')}
                                </div>
                            ` : `
                                <button type="button" class="accent-button fsrs-flip-btn mochi-dock__flip" id="fsrsFlipCardBtn">
                                    <span>显示解析与答案</span>
                                    <kbd>Space</kbd>
                                </button>
                            `}
                        </div>

                        ${queue.length > 1 ? `
                        <div class="fsrs-queue-strip mochi-queue-strip" aria-label="本轮复习队列">
                            <span class="fsrs-queue-strip__label">本轮队列</span>
                            <div class="fsrs-queue-strip__list">${queueChipsHtml}</div>
                        </div>` : ''}
                    ` : `
                        <div class="mochi-done-card">
                            ${unicoArtHtml('done', 'md')}
                            <h3>今日复习队列已全部清空</h3>
                            <p>所有到期卡片都已重新排好下次复习间隔，保持这种节奏！</p>
                            <button type="button" class="accent-button fsrs-flip-btn" id="fsrsDoneBackBtn">返回牌组总览</button>
                        </div>
                    `}
                </div>
            `;
        } else {
            // MODE A: RemNote Flashcard Home × Mochi Deck Overview (Calm, Centered 1080px Hub)
            panel.innerHTML = `
                <div class="fsrs-dashboard v4-review-studio remnote-home" data-review-mode="overview">
                    ${buildRecoveryNoticeMarkup(fsrsDashboard.lastRecovery, recoveryStorage, escapeHtml)}

                    <section class="remnote-launch-card">
                        <div class="remnote-launch-card__left">
                            <div class="remnote-launch-ring" title="当前平均记忆保持率">
                                <svg viewBox="0 0 48 48">
                                    <circle cx="24" cy="24" r="20" class="ring-bg" />
                                    <circle cx="24" cy="24" r="20" class="ring-fg" stroke-dasharray="${ringCirc.toFixed(1)}" stroke-dashoffset="${ringOffset}" />
                                </svg>
                                <span>${avgRetPct}%</span>
                            </div>
                            <div class="remnote-launch-card__copy">
                                <div class="remnote-launch-card__headline">
                                    <h2>${(() => {
                                        if (dueTotal > 0) return `今日待复习 ${dueTotal} 张卡片`;
                                        const nowMs = Date.now();
                                        const endOfToday = new Date();
                                        endOfToday.setHours(23, 59, 59, 999);
                                        const laterToday = (fsrsDashboard.allCards || []).filter((c) => {
                                            const rawDue = c?.dueAt ?? c?.due ?? 0;
                                            const d = typeof rawDue === 'number' ? rawDue : new Date(rawDue).getTime();
                                            return Number.isFinite(d) && d > nowMs && d <= endOfToday.getTime();
                                        }).length;
                                        return laterToday > 0 ? `今天稍后还有 ${laterToday} 张待巩固` : '今日到期卡片已全部复习完';
                                    })()}</h2>
                                </div>
                                <div class="remnote-launch-card__stats">
                                    <span>平均记忆保持 <strong>${avgRetPct}%</strong></span>
                                    <i aria-hidden="true">·</i>
                                    <span>平均巩固周期 <strong>${summary.avgStability ?? 0} 天</strong></span>
                                    <i aria-hidden="true">·</i>
                                    <span class="ui-inline-stat">${iconHtml('local_fire_department', 'ui-icon--warm')}<strong>${Number(fsrsDashboard.streakDays) || 0} 天</strong> · ${fsrsDashboard.xp || 0} XP</span>
                                </div>
                            </div>
                        </div>
                        <div class="remnote-launch-card__actions">
                            <button type="button" class="remnote-primary-start-btn" id="fsrsStartSessionBtn">
                                <span class="material-symbols-outlined" aria-hidden="true">play_arrow</span>
                                <span>${(() => {
                                    if (dueTotal > 0) return `开始今日复习 (${dueTotal})`;
                                    const nowMs = Date.now();
                                    const endOfToday = new Date();
                                    endOfToday.setHours(23, 59, 59, 999);
                                    const laterToday = (fsrsDashboard.allCards || []).filter((c) => {
                                        const rawDue = c?.dueAt ?? c?.due ?? 0;
                                        const d = typeof rawDue === 'number' ? rawDue : new Date(rawDue).getTime();
                                        return Number.isFinite(d) && d > nowMs && d <= endOfToday.getTime();
                                    }).length;
                                    return laterToday > 0 ? `提前开始复习 (${laterToday})` : '自由复习卡片';
                                })()}</span>
                            </button>
                            <div class="fsrs-graph-actions">
                                ${chatAPI?.dshExportStudyBrief ? `
                                <button type="button" class="ghost-button" id="fsrsExportStudyBriefBtn" title="导出供家长/教师查看的一页纸脱敏学情简报（不含聊天记录）">
                                    <span class="material-symbols-outlined" aria-hidden="true">summarize</span>
                                    <span>家校简报</span>
                                </button>` : ''}
                                ${chatAPI?.dshImportDeck ? `
                                <button type="button" class="ghost-button" id="fsrsImportDeckBtn" title="导入 Anki TSV / CSV / Markdown 开源闪卡包到复习队列">
                                    <span class="material-symbols-outlined" aria-hidden="true">upload_file</span>
                                    <span>导入卡包</span>
                                </button>` : ''}
                                <details class="fsrs-export-menu">
                                    <summary class="ghost-button fsrs-export-menu__trigger" title="导出报告、Anki 卡包或备份学习记录">
                                        <span class="material-symbols-outlined" aria-hidden="true">download</span>
                                        <span>导出与备份</span>
                                    </summary>
                                    <div class="fsrs-export-menu__panel" role="menu">
                                        <button type="button" class="fsrs-export-menu__item" id="fsrsExportReportMdBtn" role="menuitem" title="导出知识点掌握度报告（Markdown 文件）">
                                            <span class="material-symbols-outlined" aria-hidden="true">description</span>
                                            <span>掌握度报告 (.md)</span>
                                        </button>
                                        <button type="button" class="fsrs-export-menu__item" id="fsrsExportAnkiCsvBtn" role="menuitem" title="把全部复习卡导出为 Anki / RemNote 通用 CSV">
                                            <span class="material-symbols-outlined" aria-hidden="true">style</span>
                                            <span>Anki 闪卡包 (.csv)</span>
                                        </button>
                                        <button type="button" class="fsrs-export-menu__item" id="fsrsExportJsonlBtn" role="menuitem" title="导出完整学习记录用于归档分析">
                                            <span class="material-symbols-outlined" aria-hidden="true">download</span>
                                            <span>学习记录归档</span>
                                        </button>
                                        ${chatAPI?.dshExportBackup ? `
                                        <div class="fsrs-export-menu__divider" role="separator"></div>
                                        <button type="button" class="fsrs-export-menu__item" data-fsrs-backup-export role="menuitem" title="将全部复习卡、错题、考试日期和目标备份到一个文件">
                                            <span class="material-symbols-outlined" aria-hidden="true">download</span>
                                            <span>备份全部学习记录</span>
                                        </button>
                                        <button type="button" class="fsrs-export-menu__item" data-fsrs-backup-import role="menuitem" title="从备份文件恢复学习记录">
                                            <span class="material-symbols-outlined" aria-hidden="true">undo</span>
                                            <span>从备份恢复</span>
                                        </button>` : ''}
                                    </div>
                                </details>
                            </div>
                        </div>
                    </section>

                    <div class="fsrs-main-grid remnote-home-grid">
                        <section class="fsrs-graph-section remnote-decks-panel">
                            <div class="fsrs-section-header">
                                <h3>学科牌组与知识点</h3>
                                <input id="fsrsConceptSearchInput" class="fsrs-concept-search" type="search" value="${escapeHtml(fsrsConceptQuery)}" placeholder="筛选知识点…" aria-label="筛选知识点" autocomplete="off" />
                            </div>
                            <div class="fsrs-graph-filter-bar" role="toolbar" aria-label="按掌握度筛选知识点">
                                <div class="fsrs-tier-pills">
                                    <button type="button" class="fsrs-tier-pill ${fsrsConceptTier === 'all' ? 'is-active' : ''}" data-fsrs-tier="all" aria-pressed="${fsrsConceptTier === 'all' ? 'true' : 'false'}">全部 <span class="fsrs-tier-pill__count">${tierCounts.all}</span></button>
                                    <button type="button" class="fsrs-tier-pill ${fsrsConceptTier === 'weak' ? 'is-active' : ''}" data-fsrs-tier="weak" aria-pressed="${fsrsConceptTier === 'weak' ? 'true' : 'false'}"><i class="fsrs-tier-pill__dot" style="background:#df3c30"></i>薄弱 <span class="fsrs-tier-pill__count">${tierCounts.weak}</span></button>
                                    <button type="button" class="fsrs-tier-pill ${fsrsConceptTier === 'growing' ? 'is-active' : ''}" data-fsrs-tier="growing" aria-pressed="${fsrsConceptTier === 'growing' ? 'true' : 'false'}"><i class="fsrs-tier-pill__dot" style="background:#e69500"></i>巩固 <span class="fsrs-tier-pill__count">${tierCounts.growing}</span></button>
                                    <button type="button" class="fsrs-tier-pill ${fsrsConceptTier === 'mastered' ? 'is-active' : ''}" data-fsrs-tier="mastered" aria-pressed="${fsrsConceptTier === 'mastered' ? 'true' : 'false'}"><i class="fsrs-tier-pill__dot" style="background:#2e9e4f"></i>已稳固 <span class="fsrs-tier-pill__count">${tierCounts.mastered}</span></button>
                                </div>
                            </div>
                            <div id="fsrsConceptGraphHost" class="fsrs-mastery-host">
                                ${filteredConcepts.length > 0 ? buildConceptGraphSvg(filteredConcepts, actualDueCards) : buildConceptEmptyMarkup(tierCounts.all)}
                            </div>
                        </section>

                        <aside class="remnote-plan-rail">
                            <section class="fsrs-next-steps" aria-labelledby="fsrsNextStepsTitle">
                                <div class="fsrs-section-header">
                                    <h3 id="fsrsNextStepsTitle" class="ui-inline-stat">${iconHtml('chart_line')}<span>下一步优先练</span></h3>
                                    <small class="fsrs-next-steps__hint">按遗忘与掌握实时计算</small>
                                </div>
                                ${buildFsrsNextStepsMarkup(fsrsDashboard.nextSteps)}
                            </section>

                            ${buildSevenDayForecastMarkup(fsrsDashboard.allCards || fsrsDashboard.dueCards || [])}

                            <details class="remnote-more-tools" id="fsrsMoreToolsAccordion" ${fsrsLabExpanded ? 'open' : ''}>
                                <summary class="remnote-more-tools__summary">
                                    <span>更多复习工具（错题本 · 考试计划 · 自测与周报）</span>
                                    ${iconHtml('chevron_down', 'ui-accordion-chevron')}
                                </summary>
                                <div class="remnote-more-tools__body">
                                    ${buildSelfTestHistoryMarkup(selfTestHistory)}
                                    ${buildExamPlannerMarkup(currentExamPlans(), { subject: getActiveContextParams().agentName })}
                                    ${buildMistakeBookMarkup(fsrsDashboard)}
                                    ${buildReviewInsightsMarkup(fsrsDashboard)}
                                    ${buildWeeklyReportMarkup(fsrsDashboard, { goals: currentWeeklyGoals(), editingGoals: weeklyGoalsEditing })}

                                    <details class="fsrs-simulator-section fsrs-lab-accordion" id="fsrsLabAccordion" ${fsrsLabExpanded ? 'open' : ''}>
                                <summary class="fsrs-lab-accordion__summary">
                                    <span class="ui-inline-meta">${iconHtml('search')}<span>探索：AI 如何排序复习优先级</span></span>
                                    <span class="fsrs-lab-accordion__hint"><span>调参实验</span>${iconHtml('chevron_down', 'ui-accordion-chevron')}</span>
                                </summary>
                                <div class="fsrs-lab-accordion__body">
                                    <div class="fsrs-section-header fsrs-section-header--wrap">
                                        <div class="fsrs-recall-presets">
                                            <button type="button" class="ghost-button vcp-preset-btn" data-fsrs-query-preset="鸡兔同笼 假设法 脚数差">${iconHtml('bird')}<span>鸡兔</span></button>
                                            <button type="button" class="ghost-button vcp-preset-btn" data-fsrs-query-preset="圆锥 直径 半径 体积">${iconHtml('cone_3d')}<span>圆锥</span></button>
                                            <button type="button" class="ghost-button vcp-preset-btn" data-fsrs-query-preset="凸透镜 虚像 光屏 焦距">${iconHtml('telescope')}<span>凸透镜</span></button>
                                            <button type="button" class="ghost-button vcp-preset-btn" data-fsrs-query-preset="导数 极值 驻点 切线">${iconHtml('chart_line')}<span>导数</span></button>
                                            <button type="button" class="ghost-button vcp-preset-btn" data-fsrs-query-preset="秋思 落字 古诗">${iconHtml('history_edu')}<span>古诗</span></button>
                                            <button type="button" class="ghost-button vcp-preset-btn" data-fsrs-query-preset="did 一般过去时 动词原形">${iconHtml('languages')}<span>过去时</span></button>
                                        </div>
                                        <input id="fsrsRecallQueryInput" class="fsrs-recall-input" type="text" value="${escapeHtml(recallQuery)}" placeholder="搜知识点…" />
                                    </div>
                                    <div class="fsrs-weights-grid">
                                        <label><span><i class="fsrs-dot fsrs-dot--sem"></i>题目相关 (α)</span><strong>${recallWeights.alpha.toFixed(2)}</strong><input class="dsh-range-slider" type="range" data-recall-weight="alpha" min="0" max="1" step="0.05" value="${recallWeights.alpha}" /></label>
                                        <label><span><i class="fsrs-dot fsrs-dot--wave"></i>考点联想 (β)</span><strong>${recallWeights.beta.toFixed(2)}</strong><input class="dsh-range-slider" type="range" data-recall-weight="beta" min="0" max="1" step="0.05" value="${recallWeights.beta}" /></label>
                                        <label><span><i class="fsrs-dot fsrs-dot--fgt"></i>快要忘了 (γ)</span><strong>${recallWeights.gamma.toFixed(2)}</strong><input class="dsh-range-slider" type="range" data-recall-weight="gamma" min="0" max="1" step="0.05" value="${recallWeights.gamma}" /></label>
                                        <label><span><i class="fsrs-dot fsrs-dot--err"></i>历史爱错 (δ)</span><strong>${recallWeights.delta.toFixed(2)}</strong><input class="dsh-range-slider" type="range" data-recall-weight="delta" min="0" max="1" step="0.05" value="${recallWeights.delta}" /></label>
                                    </div>
                                    <div class="fsrs-recall-list">${recallRows}</div>
                                </div>
                                    </details>
                                </div>
                            </details>
                        </aside>
                    </div>
                </div>
            `;
        }

        bindExamPlanner(panel);
        bindWeeklyGoals(panel);
        bindLearningBackup(panel);
        panel.querySelector('[data-fsrs-recovery-dismiss]')?.addEventListener('click', (event) => {
            dismissRecoveryNotice(fsrsDashboard?.lastRecovery, recoveryStorage);
            event.currentTarget.closest('.fsrs-recovery-notice')?.remove();
        });
        panel.querySelector('[data-fsrs-mistake-export]')?.addEventListener('click', async (event) => {
            const btn = event.currentTarget;
            if (!chatAPI?.dshExportMistakeBook || btn.disabled) return;
            btn.disabled = true;
            try {
                const res = await chatAPI.dshExportMistakeBook({});
                const data = unwrapIpc(res);
                if (data?.path) {
                    showToast(`错题本已导出（${data.count} 题）`, 'success');
                } else if (data?.empty) {
                    showToast('还没有错题可以导出。', 'info');
                } else if (!data?.canceled) {
                    showToast('导出没成功，请再试一次。', 'error');
                }
            } finally {
                btn.disabled = false;
            }
        });
        panel.querySelectorAll('[data-fsrs-next-step], [data-fsrs-leech], [data-fsrs-weekly-plan], [data-fsrs-mistake-ask], [data-fsrs-mistake-variant]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const isVariant = btn.hasAttribute('data-fsrs-mistake-variant');
                const mistake = btn.hasAttribute('data-fsrs-mistake-ask') || isVariant
                    ? flattenMistakeBook(fsrsDashboard?.mistakeBook)[Number(btn.getAttribute(isVariant ? 'data-fsrs-mistake-variant' : 'data-fsrs-mistake-ask'))]
                    : null;
                const leech = btn.hasAttribute('data-fsrs-leech')
                    ? (fsrsDashboard?.leechCards || [])[Number(btn.getAttribute('data-fsrs-leech'))]
                    : null;
                const leechMode = btn.getAttribute('data-fsrs-leech-mode');
                const step = mistake
                    ? { prompt: isVariant ? mistakeVariantPrompt(mistake) : mistakeAskPrompt(mistake) }
                    : btn.hasAttribute('data-fsrs-weekly-plan')
                    ? { prompt: [fsrsDashboard?.weeklyReport?.prompt, weeklyGoalsPromptLine(currentWeeklyGoals())].filter(Boolean).join('') }
                    : leech
                        ? { prompt: (leechMode === 'feynman' && leech.feynmanPrompt)
                            || (leechMode === 'variant' && leech.variantPrompt)
                            || leech.prompt }
                        : (fsrsDashboard?.nextSteps || [])[Number(btn.getAttribute('data-fsrs-next-step'))];
                if (!step?.prompt) return;
                // Only fill the draft: the learner decides whether to send it.
                openSubjectWorkspace?.();
                const input = getEl('messageInput');
                if (!input) return;
                input.value = step.prompt;
                input.focus();
                input.dispatchEvent(new Event('input', { bubbles: true }));
                if (!getCurrentTopicId?.()) {
                    showToast('已填进输入框。先选一个学习话题，再发送给 Unico。', 'info');
                }
            });
        });

        getEl('fsrsStartSessionBtn')?.addEventListener('click', () => {
            fsrsSessionSubjectFilter = '';
            fsrsActiveCardIndex = 0;
            fsrsCardFlipped = false;
            fsrsUseVariant = false;
            fsrsReviewMode = 'session';
            renderFsrsCognitivePanel();
        });

        getEl('fsrsExitSessionBtn')?.addEventListener('click', () => {
            fsrsReviewMode = 'overview';
            fsrsSessionSubjectFilter = '';
            fsrsCardFlipped = false;
            renderFsrsCognitivePanel();
        });

        getEl('fsrsDoneBackBtn')?.addEventListener('click', () => {
            fsrsReviewMode = 'overview';
            fsrsSessionSubjectFilter = '';
            fsrsCardFlipped = false;
            renderFsrsCognitivePanel();
        });

        getEl('fsrsClearScopeBtn')?.addEventListener('click', () => {
            fsrsSessionSubjectFilter = '';
            fsrsActiveCardIndex = 0;
            fsrsCardFlipped = false;
            renderFsrsCognitivePanel();
        });

        getEl('fsrsFlipCardBtn')?.addEventListener('click', () => {
            fsrsCardFlipped = true;
            renderFsrsCognitivePanel();
        });

        getEl('fsrsPrevCardBtn')?.addEventListener('click', () => {
            if (queue.length <= 1) return;
            fsrsActiveCardIndex = (fsrsActiveCardIndex - 1 + queue.length) % queue.length;
            fsrsCardFlipped = false;
            fsrsUseVariant = false;
            renderFsrsCognitivePanel();
        });

        getEl('fsrsNextCardBtn')?.addEventListener('click', () => {
            if (queue.length <= 1) return;
            fsrsActiveCardIndex = (fsrsActiveCardIndex + 1) % queue.length;
            fsrsCardFlipped = false;
            fsrsUseVariant = false;
            renderFsrsCognitivePanel();
        });

        panel.querySelectorAll('[data-fsrs-queue-idx]').forEach((chip) => {
            chip.addEventListener('click', () => {
                const idx = Number(chip.getAttribute('data-fsrs-queue-idx'));
                if (!Number.isInteger(idx) || idx < 0 || idx >= queue.length) return;
                fsrsActiveCardIndex = idx;
                fsrsCardFlipped = false;
                fsrsUseVariant = false;
                renderFsrsCognitivePanel();
            });
        });

        async function deleteFsrsCards(params, confirmText, doneText) {
            if (!chatAPI?.dshDeleteFsrsCards) return;
            const confirmed = ui?.showConfirmDialog
                ? await ui.showConfirmDialog(confirmText, '删除复习卡', '删除', '取消', true)
                : true;
            if (!confirmed) return;
            const data = unwrapIpc(await chatAPI.dshDeleteFsrsCards(params));
            if (!data) {
                showToast('删除没成功，请稍后再试。', 'error');
                return;
            }
            if (data.dashboard) fsrsDashboard = data.dashboard;
            fsrsCardFlipped = false;
            fsrsActiveCardIndex = 0;
            showToast(doneText(Number(data.removed) || 0), 'success');
            await loadFsrsCognitivePanel();
            void refreshHomeBannerAndStatus();
        }

        getEl('fsrsDeleteActiveCardBtn')?.addEventListener('click', () => {
            if (!activeCard) return;
            void deleteFsrsCards(
                { cardIds: [activeCard.id] },
                '删掉这张复习卡吗？它的复习记录也会一起删除。',
                (n) => (n ? '已删除这张卡' : '这张卡已经不在了'),
            );
        });

        getEl('fsrsClearDemoCardsBtn')?.addEventListener('click', () => {
            void deleteFsrsCards(
                { demoOnly: true },
                '删掉全部内置演示卡吗？你自己的卡不受影响，演示卡以后也不会再出现。',
                (n) => `已清除 ${n} 张演示卡`,
            );
        });

        getEl('fsrsPanelToggleVariantBtn')?.addEventListener('click', () => {
            fsrsUseVariant = !fsrsUseVariant;
            renderFsrsCognitivePanel();
        });

        panel.querySelectorAll('[data-fsrs-panel-rate]').forEach((btn) => {
            btn.addEventListener('click', async () => {
                if (!activeCard || !chatAPI?.dshReviewFsrsCard) return;
                const rating = Number(btn.getAttribute('data-fsrs-panel-rate') || 3);
                const res = await chatAPI.dshReviewFsrsCard({
                    cardId: activeCard.id,
                    rating,
                    usedVariant: fsrsUseVariant,
                });
                const data = unwrapIpc(res);
                if (data?.dashboard) {
                    fsrsDashboard = data.dashboard;
                    fsrsCardFlipped = false;
                    fsrsActiveCardIndex = (fsrsActiveCardIndex + 1) % Math.max(1, fsrsDashboard.dueCards?.length || fsrsDashboard.allCards?.length || 1);
                    showToast(`已排好下次复习：${data.card?.intervalLabel || `${data.card?.scheduledDays}天后`}`, 'success');
                    await loadFsrsCognitivePanel();
                    void refreshHomeBannerAndStatus();
                }
            });
        });

        panel.querySelectorAll('[data-fsrs-open-selftest]').forEach((btn) => {
            btn.addEventListener('click', () => {
                documentObj.dispatchEvent(new CustomEvent('unistudy:open-selftest', {
                    detail: { subject: getActiveContextParams().agentName || '', args: '' },
                }));
            });
        });

        getEl('fsrsLabAccordion')?.addEventListener('toggle', (e) => {
            fsrsLabExpanded = Boolean(e.currentTarget?.open);
        });

        const exportMenu = panel.querySelector('.fsrs-export-menu');
        const closeExportMenu = () => {
            if (exportMenu) exportMenu.open = false;
        };
        if (exportMenu && !panel.__fsrsExportDismissBound) {
            panel.__fsrsExportDismissBound = true;
            documentObj.addEventListener('click', (event) => {
                const openMenu = panel.querySelector('.fsrs-export-menu[open]');
                if (openMenu && !openMenu.contains(event.target)) {
                    openMenu.open = false;
                }
            });
            documentObj.addEventListener('keydown', (event) => {
                if (event.key === 'Escape') {
                    const openMenu = panel.querySelector('.fsrs-export-menu[open]');
                    if (openMenu) openMenu.open = false;
                }
            });
        }
        getEl('fsrsExportJsonlBtn')?.addEventListener('click', (event) => {
            closeExportMenu();
            return handleExportJsonl(event);
        });
        getEl('fsrsExportReportMdBtn')?.addEventListener('click', () => {
            closeExportMenu();
            const reportMd = buildFsrsMasteryReportMarkdown(fsrsDashboard);
            const ok = triggerTextFileDownload(
                'UniStudy_掌握度报告.md',
                `\uFEFF${reportMd}`,
                documentObj,
                windowObj,
                'text/markdown;charset=utf-8;',
            );
            showToast(ok ? '已导出知识点掌握度报告' : '导出失败，请重试', ok ? 'success' : 'error');
        });
        getEl('fsrsExportAnkiCsvBtn')?.addEventListener('click', () => {
            closeExportMenu();
            const allCards = Array.isArray(fsrsDashboard?.allCards) && fsrsDashboard.allCards.length > 0
                ? fsrsDashboard.allCards
                : (fsrsDashboard?.dueCards || []);
            if (allCards.length === 0) {
                showToast('当前复习队列暂无可导出的闪卡。', 'warning');
                return;
            }
            const csv = flashcardsToAnkiCsv(allCards, 'UniStudy_FSRS');
            const ok = triggerTextFileDownload('UniStudy_FSRS_anki.csv', csv, documentObj, windowObj);
            showToast(ok ? `已导出 ${allCards.length} 张复习卡（Anki 表格格式）` : '导出失败，请重试', ok ? 'success' : 'error');
        });

        getEl('fsrsExportStudyBriefBtn')?.addEventListener('click', async (event) => {
            const btn = event.currentTarget;
            if (!chatAPI?.dshExportStudyBrief || btn.disabled) return;
            btn.disabled = true;
            try {
                const settings = getSettings?.() || {};
                const studentName = settings?.studyProfile?.studentName || settings?.userName || '';
                const res = await chatAPI.dshExportStudyBrief({ studentName });
                const data = unwrapIpc(res);
                if (data?.path) {
                    const previewNote = data.isDemoPreview ? '，内置演示预览版，不含聊天记录' : '，已脱敏无聊天记录';
                    showToast(`家校学情简报已导出（${String(data.format || 'pdf').toUpperCase()}${previewNote}）`, 'success');
                } else if (!data?.canceled) {
                    showToast('导出简报失败，请稍后再试。', 'error');
                }
            } finally {
                btn.disabled = false;
            }
        });

        getEl('fsrsImportDeckBtn')?.addEventListener('click', async (event) => {
            const btn = event.currentTarget;
            if (!chatAPI?.dshImportDeck || btn.disabled) return;
            btn.disabled = true;
            try {
                const subject = getCurrentSelectedItem?.()?.name || '综合';
                const res = await chatAPI.dshImportDeck({ subject });
                const data = unwrapIpc(res);
                if (data?.canceled) return;
                if (data && typeof data.imported === 'number') {
                    if (data.dashboard) fsrsDashboard = data.dashboard;
                    showToast(
                        data.imported > 0
                            ? `已导入 ${data.imported} 张闪卡进入复习队列${data.skipped > 0 ? `（跳过 ${data.skipped} 条重复/空行）` : ''}`
                            : '未检测到可新增的有效闪卡（可能已存在或格式不匹配）。',
                        data.imported > 0 ? 'success' : 'info',
                    );
                    await loadFsrsCognitivePanel();
                    void refreshHomeBannerAndStatus();
                } else {
                    showToast('导入卡包失败，请检查文件格式。', 'error');
                }
            } finally {
                btn.disabled = false;
            }
        });

        const rerunRecall = async () => {
            if (!chatAPI?.dshRankCognitiveMemory) return;
            const res = await chatAPI.dshRankCognitiveMemory({ query: recallQuery, weights: recallWeights });
            const rankData = unwrapIpc(res);
            recallResults = Array.isArray(rankData) ? rankData : (Array.isArray(rankData?.items) ? rankData.items : []);
            renderFsrsCognitivePanel();
        };

        getEl('fsrsRecallQueryInput')?.addEventListener('change', (e) => {
            recallQuery = e.target.value;
            void rerunRecall();
        });

        panel.querySelectorAll('[data-fsrs-query-preset]').forEach((btn) => {
            btn.addEventListener('click', () => {
                recallQuery = btn.getAttribute('data-fsrs-query-preset') || '';
                void rerunRecall();
            });
        });

        panel.querySelectorAll('[data-recall-weight]').forEach((slider) => {
            slider.addEventListener('change', (e) => {
                const key = slider.getAttribute('data-recall-weight');
                recallWeights = { ...recallWeights, [key]: Number(e.target.value) };
                void rerunRecall();
            });
        });

        const bindConceptNodeClicks = (rootEl) => {
            if (!rootEl) return;
            rootEl.querySelectorAll('[data-fsrs-start-subject]').forEach((btn) => {
                btn.addEventListener('click', (ev) => {
                    ev.stopPropagation();
                    fsrsSessionSubjectFilter = btn.getAttribute('data-fsrs-start-subject') || '';
                    fsrsActiveCardIndex = 0;
                    fsrsCardFlipped = false;
                    fsrsUseVariant = false;
                    fsrsReviewMode = 'session';
                    renderFsrsCognitivePanel();
                });
            });
            rootEl.querySelectorAll('.fsrs-graph-node[data-concept-id]').forEach((nodeEl) => {
                const focusConcept = () => {
                    const cid = nodeEl.getAttribute('data-concept-id') || '';
                    const label = nodeEl.getAttribute('data-concept-label') || cid;
                    selectedConceptId = cid;
                    fsrsSessionSubjectFilter = '';
                    const matchIdx = baseQueue.findIndex((c) => c.conceptId === cid);
                    if (matchIdx >= 0) {
                        fsrsActiveCardIndex = matchIdx;
                        fsrsCardFlipped = false;
                        fsrsUseVariant = false;
                        fsrsReviewMode = 'session';
                        renderFsrsCognitivePanel();
                        return;
                    }
                    recallQuery = label;
                    showToast(`已聚焦考点「${label}」（当前未到期，可从顶部开始自由复习）`, 'info');
                    void rerunRecall();
                };
                nodeEl.addEventListener('click', focusConcept);
                nodeEl.addEventListener('keydown', (e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        focusConcept();
                    }
                });
            });
        };

        const updateConceptGraphInPlace = () => {
            const host = getEl('fsrsConceptGraphHost');
            if (!host) return;
            const nextList = filterFsrsMasteryNodes(fsrsDashboard?.concepts, {
                tier: fsrsConceptTier,
                query: fsrsConceptQuery,
            });
            host.innerHTML = nextList.length > 0
                ? buildConceptGraphSvg(nextList, actualDueCards)
                : buildConceptEmptyMarkup((fsrsDashboard?.concepts || []).length);
            panel.querySelectorAll('[data-fsrs-tier]').forEach((pill) => {
                const active = pill.getAttribute('data-fsrs-tier') === fsrsConceptTier;
                pill.classList.toggle('is-active', active);
                pill.setAttribute('aria-pressed', active ? 'true' : 'false');
            });
            bindConceptNodeClicks(host);
            syncIcons(host);
        };

        panel.querySelectorAll('[data-fsrs-tier]').forEach((pill) => {
            pill.addEventListener('click', () => {
                fsrsConceptTier = pill.getAttribute('data-fsrs-tier') || 'all';
                updateConceptGraphInPlace();
            });
        });

        const conceptSearchInput = getEl('fsrsConceptSearchInput');
        if (conceptSearchInput) {
            let conceptComposing = false;
            conceptSearchInput.addEventListener('compositionstart', () => {
                conceptComposing = true;
            });
            conceptSearchInput.addEventListener('compositionend', (e) => {
                conceptComposing = false;
                fsrsConceptQuery = e.target?.value || '';
                updateConceptGraphInPlace();
            });
            conceptSearchInput.addEventListener('input', (e) => {
                if (conceptComposing || e.isComposing) return;
                fsrsConceptQuery = e.target?.value || '';
                updateConceptGraphInPlace();
            });
        }

        bindConceptNodeClicks(getEl('fsrsConceptGraphHost') || panel);

        syncIcons(panel);
    }

    // -------------------------------------------------------------------------
    // 4. DeepSeek Harness (dsh) Inspector Modal & Homepage Banner
    // -------------------------------------------------------------------------
    async function handleExportJsonl() {
        if (!chatAPI?.dshExportExperimentJsonl) return;
        const res = await chatAPI.dshExportExperimentJsonl({ revealInFolder: true });
        const data = unwrapIpc(res);
        if (data?.path) {
            showToast(`已导出实证实验日志（${data.lineCount} 行）：${data.path}`, 'success');
        } else {
            showToast(res?.error || '导出失败', 'error');
        }
    }

    const inspectorModalController = createInspectorModalController({
        chatAPI,
        documentObj,
        getEl,
        getActiveContextParams,
        syncIcons,
        showToast,
        handleExportJsonl,
    });
    const { openInspectorModal, closeInspectorModal } = inspectorModalController;

    // -------------------------------------------------------------------------
    // 5. Zero-Friction Interactive Onboarding & Playable Demo Cases Modal
    // -------------------------------------------------------------------------
    function ensureGuideModalElement() {
        let modal = getEl('unistudyGuideModal');
        if (modal) return modal;
        modal = documentObj.createElement('div');
        modal.id = 'unistudyGuideModal';
        modal.className = 'dsh-inspector-modal hidden';
        modal.setAttribute('aria-hidden', 'true');
        modal.innerHTML = `
            <div id="unistudyGuideBackdrop" class="dsh-inspector-modal__backdrop"></div>
            <section class="dsh-inspector-modal__dialog unistudy-guide-dialog" role="dialog" aria-modal="true" aria-labelledby="unistudyGuideTitle">
                <header class="dsh-inspector-modal__header">
                    <div class="unistudy-guide-header-brand">
                        <img class="unistudy-guide-avatar" src="${stickerUrl('开始吧.jpg')}" alt="Unico" />
                        <div>
                            <h2 id="unistudyGuideTitle" class="ui-inline-heading">${iconHtml('sparkles', 'ui-title-icon')}<span>快速上手 · 使用案例</span></h2>
                            <p class="settings-caption">零配置开箱体验，点选下方任意场景直接试玩</p>
                        </div>
                    </div>
                    <button id="unistudyGuideCloseBtn" class="ghost-button icon-btn" type="button" aria-label="关闭使用引导">
                        <span class="material-symbols-outlined">close</span>
                    </button>
                </header>
                <div id="unistudyGuideBody" class="unistudy-guide-body"></div>
            </section>
        `;
        documentObj.body.appendChild(modal);
        syncIcons(modal);
        getEl('unistudyGuideCloseBtn')?.addEventListener('click', closeGuideModal);
        getEl('unistudyGuideBackdrop')?.addEventListener('click', closeGuideModal);
        return modal;
    }

    function closeGuideModal() {
        const modal = getEl('unistudyGuideModal');
        modal?.classList.add('hidden');
        modal?.setAttribute('aria-hidden', 'true');
    }

    async function launchDemoCase(caseId) {
        closeGuideModal();
        const presetMeta = {
            case_elem_chicken_rabbit: {
                preset: 'elem_chicken_rabbit',
                toast: '已进入小学趣味沙盒！先点「假设全是鸡」，再调兔数凑出 28 只脚～',
            },
            case_math_cone: {
                preset: 'math_cone',
                toast: '已进入初中数学 3D 实验！试试把底面半径 r 拖到 3.0，再勾选圆柱对比框～',
            },
            case_physics_optics: {
                preset: 'physics_optics',
                toast: '已进入初中物理光学实验！把蜡烛拖进 10~20cm 再拖进 <10cm，观察实像变虚像～',
            },
            case_chinese_poetry: {
                preset: 'chinese_poetry',
                toast: '已进入小学语文古诗闯关！先辨析“落”字妙处，再拼装赏析思路～',
            },
            case_english_past: {
                preset: 'english_past',
                toast: '已进入初中英语一般过去时排雷！帮小明揪出 Did you went 里的动词陷阱～',
            },
            case_high_calculus: {
                preset: 'high_calculus',
                toast: '已进入高中导数切线实验室！拖切点到驻点 x=±1 与递减区间观察斜率变号～',
            },
            case_uni_paper_reading: {
                preset: 'uni_paper_reading',
                toast: '已进入大学/科创论文精读排雷！找出数据泄露并拼装严谨消融闭环～',
            },
        };

        if (presetMeta[caseId]) {
            const { preset, toast } = presetMeta[caseId];
            openSubjectWorkspace?.();
            await setStageMode('quest', { force: true });
            if (chatAPI?.dshCompileTopicQuest) {
                const params = getActiveContextParams();
                const res = await chatAPI.dshCompileTopicQuest({ ...params, seedPresetId: preset });
                const data = unwrapIpc(res);
                if (data?.quest) {
                    questBundle = data;
                    activeCardIndex = 0;
                    resetCardLocalUi();
                    renderQuestArena();
                }
            }
            showToast(toast, 'success');
            return;
        }

        if (caseId === 'case_fsrs_review') {
            openFsrsTab?.();
            showToast('已打开智能复习与掌握图！点「换变式题」测测是不是真懂了～', 'success');
            return;
        }

        if (caseId === 'case_vcp_wave') {
            await openInspectorModal('vcp');
            showToast('点「测闲聊不打扰」再点「测数学联想」，现场对比 AI 记忆过滤效果！', 'info');
        }
    }

    function openGuideModal(initialGrade = null) {
        if (initialGrade && GUIDE_GRADE_TABS.some((t) => t.id === initialGrade)) {
            guideGradeFilter = initialGrade;
        }
        const modal = ensureGuideModalElement();
        const body = getEl('unistudyGuideBody');
        if (!modal || !body) return;

        const filteredCases = guideGradeFilter === 'all'
            ? GUIDED_DEMO_CASES
            : GUIDED_DEMO_CASES.filter((c) => Array.isArray(c.grades) && c.grades.includes(guideGradeFilter));

        const gradeTabsHtml = GUIDE_GRADE_TABS.map((t) => {
            const count = t.id === 'all'
                ? GUIDED_DEMO_CASES.length
                : GUIDED_DEMO_CASES.filter((c) => c.grades?.includes(t.id)).length;
            return `
                <button type="button" class="unistudy-grade-tab ${guideGradeFilter === t.id ? 'unistudy-grade-tab--active' : ''}" data-guide-grade="${t.id}">
                    ${iconHtml(t.icon)}
                    <span>${escapeHtml(t.label)}</span>
                    <em>${count}</em>
                </button>
            `;
        }).join('');

        const casesHtml = filteredCases.map((item) => `
            <button type="button" class="unistudy-case-card unistudy-case-card--${item.accent} unistudy-case-card--clickable" data-launch-demo-case="${escapeHtml(item.id)}">
                <div class="unistudy-case-card__row">
                    <div class="unistudy-case-tags">
                        <span class="unistudy-case-badge">${iconHtml(item.badgeIcon || 'layers')}<span>${escapeHtml(item.badge)}</span></span>
                        <span class="unistudy-case-scenario">${escapeHtml(item.scenario)}</span>
                    </div>
                    <span class="unistudy-case-go">${iconHtml('play_arrow')}<span>${escapeHtml(item.cta)}</span></span>
                </div>
                <h4>${escapeHtml(item.title)}</h4>
                <p class="unistudy-case-steps">${escapeHtml(item.desc)}</p>
            </button>
        `).join('');

        body.innerHTML = `
            <section class="unistudy-guide-steps unistudy-guide-steps--lean">
                <div class="unistudy-step-pill"><span class="unistudy-step-num">1</span><div><strong>传资料</strong><p>AI 按课本讲</p></div></div>
                <div class="unistudy-step-pill"><span class="unistudy-step-num">2</span><div><strong>玩闯关</strong><p>动手 + 渐进提示</p></div></div>
                <div class="unistudy-step-pill"><span class="unistudy-step-num">3</span><div><strong>记牢它</strong><p>错题快忘前复检</p></div></div>
            </section>
            <div class="unistudy-grade-tabs" role="tablist" aria-label="按学段筛选使用案例">
                ${gradeTabsHtml}
            </div>
            <div class="unistudy-cases-grid">${casesHtml}</div>
            <div class="unistudy-guide-footer-link">
                <span>需要核验底层记忆防打扰与浪潮联想？</span>
                <button type="button" class="ghost-button unistudy-guide-footer-btn" data-launch-demo-case="case_vcp_wave">${iconHtml('bolt')}<span>打开引擎实测台</span>${iconHtml('chevron_right')}</button>
            </div>
        `;
        syncIcons(body);

        body.querySelectorAll('[data-guide-grade]').forEach((btn) => {
            btn.addEventListener('click', () => {
                guideGradeFilter = btn.getAttribute('data-guide-grade') || 'all';
                openGuideModal();
            });
        });

        body.querySelectorAll('[data-launch-demo-case]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const id = btn.getAttribute('data-launch-demo-case');
                if (id) void launchDemoCase(id);
            });
        });

        modal.classList.remove('hidden');
        modal.setAttribute('aria-hidden', 'false');
    }

    // -------------------------------------------------------------------------
    // 6. NotebookLM-Style Right Studio Interactive Artifacts & In-Studio FSRS Player
    // -------------------------------------------------------------------------
    async function openStudioFsrsMiniPlayer() {
        studioDeckMode = 'fsrs_mini';
        studioMiniFlipped = false;
        if (chatAPI?.dshGetFsrsDashboard) {
            fsrsDashboard = unwrapIpc(await chatAPI.dshGetFsrsDashboard({}));
        }
        renderStudioInteractiveDeck();
    }

    function renderStudioInteractiveDeck() {
        const host = getEl('studioInteractiveDeck');
        if (!host) return;

        const dueCount = fsrsDashboard?.summary?.dueCount ?? 0;
        const badgeEl = getEl('studioFsrsDueBadge');
        if (badgeEl) {
            if (dueCount > 0) {
                badgeEl.textContent = String(dueCount);
                badgeEl.classList.remove('hidden');
            } else {
                badgeEl.classList.add('hidden');
            }
        }

        if (studioDeckMode !== 'fsrs_mini') {
            // First-principles Right Studio simplification:
            // Interactive labs live in Center Header (练习 / 边练边问) and FSRS lives in Top Nav (复习),
            // so the Right Studio stays calm and immediately surfaces this lesson's Notes & Artifacts.
            host.innerHTML = '';
            host.classList.add('hidden');
            return;
        }
        host.classList.remove('hidden');

        if (studioDeckMode === 'fsrs_mini') {
            const queue = fsrsDashboard?.dueCards?.length > 0
                ? fsrsDashboard.dueCards
                : (fsrsDashboard?.allCards || []);
            if (studioMiniCardIndex >= queue.length) studioMiniCardIndex = 0;
            const card = queue[studioMiniCardIndex] || null;
            const frontText = studioMiniUseVariant && card?.variant?.front ? card.variant.front : card?.front;
            const backText = studioMiniUseVariant && card?.variant?.back ? card.variant.back : card?.back;

            host.innerHTML = `
                <div class="studio-mini-player">
                    <div class="studio-mini-player__head">
                        <button type="button" class="ghost-button studio-mini-back" id="studioMiniBackBtn">${iconHtml('arrow_back')}<span>返回</span></button>
                        <span class="studio-mini-counter">${queue.length > 0 ? `${studioMiniCardIndex + 1}/${queue.length}` : '0/0'}</span>
                        <button type="button" class="ghost-button studio-mini-expand" id="studioMiniExpandBtn" title="展开完整掌握图与调参台">${iconHtml('open_in_full')}<span>掌握图</span></button>
                    </div>
                    ${card ? `
                        <div class="studio-mini-card">
                            <div class="studio-mini-card__top">
                                <span class="quest-subject-badge">${escapeHtml(card.subject)}</span>
                                <button type="button" class="quest-micro-chip" id="studioMiniVariantBtn">${studioMiniUseVariant ? `${iconHtml('undo')}<span>原题</span>` : `${iconHtml('dices')}<span>变式</span>`}</button>
                            </div>
                            <p class="studio-mini-card__q">${renderInlineRichText(frontText || '')}</p>
                            ${studioMiniFlipped ? `
                                <div class="studio-mini-card__a">${renderInlineRichText(backText || '')}</div>
                                <div class="studio-mini-ratings">
                                    <button type="button" class="fsrs-rate-btn fsrs-rate-btn--1" data-studio-rate="1">忘了</button>
                                    <button type="button" class="fsrs-rate-btn fsrs-rate-btn--2" data-studio-rate="2">模糊</button>
                                    <button type="button" class="fsrs-rate-btn fsrs-rate-btn--3" data-studio-rate="3">记得</button>
                                    <button type="button" class="fsrs-rate-btn fsrs-rate-btn--4" data-studio-rate="4">秒杀</button>
                                </div>
                            ` : `
                                <button type="button" class="accent-button studio-mini-flip" id="studioMiniFlipBtn">核对解析</button>
                            `}
                        </div>
                    ` : `<div class="studio-mini-empty ui-inline-empty">${unicoArtHtml('done', 'sm')}<span>今日薄弱卡已全部巩固</span></div>`}
                </div>
            `;
            syncIcons(host);

            getEl('studioMiniBackBtn')?.addEventListener('click', () => {
                studioDeckMode = 'list';
                renderStudioInteractiveDeck();
            });
            getEl('studioMiniExpandBtn')?.addEventListener('click', () => openFsrsTab?.());
            getEl('studioMiniVariantBtn')?.addEventListener('click', () => {
                studioMiniUseVariant = !studioMiniUseVariant;
                renderStudioInteractiveDeck();
            });
            getEl('studioMiniFlipBtn')?.addEventListener('click', () => {
                studioMiniFlipped = true;
                renderStudioInteractiveDeck();
            });
            host.querySelectorAll('[data-studio-rate]').forEach((btn) => {
                btn.addEventListener('click', async () => {
                    if (!card || !chatAPI?.dshReviewFsrsCard) return;
                    const rating = Number(btn.getAttribute('data-studio-rate') || 3);
                    const res = await chatAPI.dshReviewFsrsCard({
                        cardId: card.id,
                        rating,
                        usedVariant: studioMiniUseVariant,
                    });
                    const data = unwrapIpc(res);
                    if (data?.dashboard) {
                        fsrsDashboard = data.dashboard;
                        studioMiniFlipped = false;
                        studioMiniCardIndex = (studioMiniCardIndex + 1) % Math.max(1, fsrsDashboard.dueCards?.length || fsrsDashboard.allCards?.length || 1);
                        showToast(`已记录，下次复习：${data.card?.intervalLabel || '已排期'}`, 'success');
                        renderStudioInteractiveDeck();
                        void refreshHomeBannerAndStatus();
                    }
                });
            });
            return;
        }

        const activeQuestId = stageMode !== 'chat' ? (questBundle?.quest?.id || '') : '';
        const artifacts = [
            { preset: 'elem_chicken_rabbit', questId: 'quest_elem_chicken_rabbit', icon: 'bird', tone: 'amber', title: '鸡兔同笼', meta: '小学' },
            { preset: 'math_cone', questId: 'quest_math_cone', icon: 'cone_3d', tone: 'blue', title: '圆锥 3D', meta: '小学' },
            { preset: 'physics_optics', questId: 'quest_physics_optics', icon: 'telescope', tone: 'cyan', title: '凸透镜光路', meta: '初中' },
            { preset: 'high_calculus', questId: 'quest_high_calculus', icon: 'chart_line', tone: 'indigo', title: '导数切线', meta: '高中' },
        ];

        host.innerHTML = `
            <div class="studio-deck__head">
                <span>快捷实验台</span>
                <button type="button" class="studio-deck__more" id="studioDeckGuideBtn" title="按学段浏览全部 8 大互动案例"><span>全部 8 例</span>${iconHtml('chevron_right')}</button>
            </div>
            <div class="studio-deck__grid">
                ${artifacts.map((a) => `
                    <button type="button" class="studio-artifact-chip ${activeQuestId === a.questId ? 'studio-artifact-row--active' : ''}" data-studio-quest-preset="${a.preset}">
                        <span class="studio-artifact-row__icon studio-artifact-row__icon--${a.tone}">${iconHtml(a.icon)}</span>
                        <span class="studio-artifact-row__copy">
                            <strong>${escapeHtml(a.title)}</strong>
                            <small>${escapeHtml(a.meta)}</small>
                        </span>
                    </button>
                `).join('')}
            </div>
            <button type="button" class="studio-artifact-row studio-artifact-row--fsrs" id="studioArtifactOpenFsrsBtn">
                <span class="studio-artifact-row__icon studio-artifact-row__icon--violet">${iconHtml('neurology')}</span>
                <span class="studio-artifact-row__copy">
                    <strong>今日薄弱卡快刷</strong>
                    <small>${dueCount} 张待复习 · 不离对话原地翻卡</small>
                </span>
            </button>
        `;
        syncIcons(host);

        getEl('studioDeckGuideBtn')?.addEventListener('click', () => openGuideModal());
        getEl('studioArtifactOpenFsrsBtn')?.addEventListener('click', () => void openStudioFsrsMiniPlayer());
        host.querySelectorAll('[data-studio-quest-preset]').forEach((btn) => {
            btn.addEventListener('click', async () => {
                const preset = btn.getAttribute('data-studio-quest-preset');
                if (!preset) return;
                await setStageMode(stageMode === 'split' ? 'split' : 'quest', { force: true });
                if (chatAPI?.dshCompileTopicQuest) {
                    const res = await chatAPI.dshCompileTopicQuest({ ...getActiveContextParams(), seedPresetId: preset });
                    const data = unwrapIpc(res);
                    if (data?.quest) {
                        questBundle = data;
                        activeCardIndex = 0;
                        resetCardLocalUi();
                        renderQuestArena();
                    }
                }
            });
        });
    }

    async function refreshHomeBannerAndStatus() {
        if (!chatAPI?.dshGetStatus) return;
        try {
            const res = await chatAPI.dshGetStatus(getActiveContextParams());
            const status = unwrapIpc(res);
            if (!status) return;
            if (!fsrsDashboard && status.fsrsSummary) {
                fsrsDashboard = { summary: status.fsrsSummary, dueCards: [], allCards: [] };
            }
            renderStudioInteractiveDeck();

            const pill = getEl('dshStatusPillBtn');
            const pluginCount = status.mountedPlugins?.length || 29;
            if (pill) {
                pill.title = `学习引擎在线（已加载 ${pluginCount} 个插件，点击打开监控中心）`;
            }
            const pluginBadge = getEl('v3HarnessPluginBadge');
            if (pluginBadge) {
                pluginBadge.textContent = String(pluginCount);
            }

            const banner = getEl('homeDshFsrsBanner');
            if (banner) {
                const due = status.fsrsSummary?.dueCount ?? 0;
                const ret = Math.round((status.fsrsSummary?.avgRetrievability ?? 0) * 100);
                const xp = Number(status.xp || 0);
                const hasDue = due > 0;
                const circumference = 2 * Math.PI * 16;
                const dashOffset = (circumference * (1 - Math.min(100, Math.max(0, ret)) / 100)).toFixed(1);
                banner.innerHTML = `
                    <div class="home-dsh-banner__left">
                        <span class="home-dsh-banner__brand">UniStudy</span>
                        <span class="home-dsh-banner__sep" aria-hidden="true"></span>
                        <div class="home-dsh-retention-ring" title="当前知识点平均记住率">
                            <svg viewBox="0 0 40 40">
                                <circle cx="20" cy="20" r="16" class="ring-bg" />
                                <circle cx="20" cy="20" r="16" class="ring-fg" stroke-dasharray="${circumference.toFixed(1)}" stroke-dashoffset="${dashOffset}" />
                            </svg>
                            <span>${ret}%</span>
                        </div>
                        <div class="home-dsh-banner__copy home-dsh-banner__copy--lean">
                            <strong>${hasDue ? `今日待复习 ${due} 张` : '今日复习已完成'}</strong>
                            <span class="home-dsh-banner__sub">掌握率 ${ret}%</span>
                            ${xp > 0 ? `<span class="dsh-streak-badge">${iconHtml('local_fire_department', 'ui-icon--stat')}<span>${xp} XP</span></span>` : ''}
                        </div>
                    </div>
                    <div class="home-dsh-banner__actions">
                        <button type="button" class="ghost-button home-dsh-action-pill home-dsh-action-pill--guide" id="homeBannerOpenGuideBtn">
                            <span class="material-symbols-outlined" aria-hidden="true">auto_awesome</span>
                            <span>新手引导</span>
                        </button>
                        <button type="button" class="accent-button home-dsh-cta" id="homeBannerOpenFsrsBtn" data-has-due="${hasDue ? 'true' : 'false'}">
                            <span class="material-symbols-outlined" aria-hidden="true">${hasDue ? 'neurology' : 'chat_bubble'}</span>
                            <span>${hasDue ? `开始复习 (${due})` : '进入学习'}</span>
                        </button>
                    </div>
                `;
                syncIcons(banner);
                getEl('homeBannerOpenGuideBtn')?.addEventListener('click', () => {
                    openGuideModal();
                });
                getEl('homeBannerStartQuestBtn')?.addEventListener('click', async () => {
                    openSubjectWorkspace?.();
                    await setStageMode('quest', { force: true });
                });
                getEl('homeBannerOpenFsrsBtn')?.addEventListener('click', () => {
                    if (hasDue) {
                        openFsrsTab?.();
                    } else {
                        openSubjectWorkspace?.();
                    }
                });
            }
        } catch (_err) {
            // Non-blocking banner refresh.
        }
    }

    function syncComposerSourceBadge() {
        const badge = getEl('composerSourceBadge');
        const listEl = getEl('topicKnowledgeBaseFiles');
        if (!badge || !listEl) return;
        const allRows = listEl.querySelectorAll('.kb-document-row, .knowledge-base-document-item, .topic-source-item, [data-document-id]');
        const activeRows = listEl.querySelectorAll('.kb-document-row:not(.kb-document-row--source-disabled)');
        const total = allRows.length;
        const active = total > 0 && activeRows.length >= 0
            ? (listEl.querySelector('.kb-document-row') ? activeRows.length : total)
            : 0;
        badge.classList.toggle('dsh-source-pill--has-docs', active > 0);
        if (total > 0) {
            const label = active === total ? `${total} 份资料` : `${active}/${total} 份资料`;
            badge.innerHTML = `<span class="material-symbols-outlined" aria-hidden="true">description</span><span>${label}</span>`;
            badge.title = `当前对话已启用 ${active} / ${total} 份资料（点击继续上传）`;
        } else {
            badge.innerHTML = '<span class="material-symbols-outlined" aria-hidden="true">upload_file</span><span>添加资料</span>';
            badge.title = '上传 PDF / Word / 图片资料，让 Unico 按资料讲';
        }
        syncIcons(badge);
    }

    function ensureComposerEnhancements() {
        // V3 First-Principles Composer: uploaded sources live prominently inside the
        // Right Sidebar's 资料库 tab, so we avoid duplicating a source badge inside the composer bar.
        getEl('composerSourceBadge')?.remove();
        getEl('dshLiveToolBanner')?.remove();
    }

    function bindEvents() {
        updateExamCountdownChip();
        // The day changes while the app stays open; a minute is plenty for a day count.
        windowObj?.setInterval?.(updateExamCountdownChip, 60_000);
        getEl('examCountdownChip')?.addEventListener('click', () => {
            openFsrsTab?.();
            void loadFsrsCognitivePanel();
        });
        getEl('workspaceBackToOverviewBtn')?.addEventListener('click', () => {
            void refreshHomeBannerAndStatus();
        });
        getEl('stageBackToChatBtn')?.addEventListener('click', () => void setStageMode('chat'));
        getEl('stageModeChatBtn')?.addEventListener('click', () => void setStageMode('chat'));
        getEl('stageModeQuestBtn')?.addEventListener('click', () => void setStageMode('quest'));
        getEl('stageModeSplitBtn')?.addEventListener('click', () => void setStageMode('split'));
        getEl('stageTheaterToggleBtn')?.addEventListener('click', () => toggleTheaterMode());
        getEl('openQuestStudioBtn')?.addEventListener('click', () => void setStageMode(stageMode === 'split' ? 'split' : 'quest', { force: true }));
        getEl('openFsrsStudioBtn')?.addEventListener('click', () => void openStudioFsrsMiniPlayer());
        getEl('dshStatusPillBtn')?.addEventListener('click', () => void openInspectorModal('runtime'));
        getEl('dshOpenInspectorSettingsBtn')?.addEventListener('click', () => void openInspectorModal('runtime'));
        getEl('dshOpenTrajectorySettingsBtn')?.addEventListener('click', () => void openInspectorModal('trajectory'));
        getEl('dshOpenVcpHubBtn')?.addEventListener('click', () => void openInspectorModal('vcp'));
        getEl('dshOpenShortcutsSettingsBtn')?.addEventListener('click', () => {
            documentObj.dispatchEvent(new CustomEvent('unistudy:open-shortcuts'));
        });
        getEl('dshInspectorCloseBtn')?.addEventListener('click', closeInspectorModal);
        getEl('dshInspectorBackdrop')?.addEventListener('click', closeInspectorModal);
        renderStudioInteractiveDeck();
        ensureComposerEnhancements();

        documentObj.addEventListener('click', (e) => {
            const menu = getEl('questPresetMenu');
            const popover = getEl('questPresetPopover');
            if (menu && !menu.classList.contains('hidden')) {
                const inside = popover && e.target instanceof Node && popover.contains(e.target);
                if (!inside) {
                    menu.classList.add('hidden');
                    getEl('questPresetTriggerBtn')?.setAttribute('aria-expanded', 'false');
                }
            }
        });

        documentObj.addEventListener('keydown', (e) => {
            if ((e.ctrlKey || e.metaKey) && e.shiftKey && String(e.key || '').toLowerCase() === 'd') {
                e.preventDefault();
                if (!getEl('dshInspectorModal')?.classList.contains('hidden')) {
                    closeInspectorModal();
                } else {
                    void openInspectorModal('runtime');
                }
                return;
            }
            if (e.key === 'Escape') {
                const presetMenu = getEl('questPresetMenu');
                if (presetMenu && !presetMenu.classList.contains('hidden')) {
                    presetMenu.classList.add('hidden');
                    getEl('questPresetTriggerBtn')?.setAttribute('aria-expanded', 'false');
                    getEl('questPresetTriggerBtn')?.focus?.();
                    return;
                }
                const guideModal = getEl('unistudyGuideModal');
                if (guideModal && !guideModal.classList.contains('hidden')) {
                    closeGuideModal();
                    return;
                }
                const inspectorModal = getEl('dshInspectorModal');
                if (inspectorModal && !inspectorModal.classList.contains('hidden')) {
                    closeInspectorModal();
                    return;
                }
                if (theaterMode) {
                    toggleTheaterMode(false);
                    return;
                }
            }

            if (e.ctrlKey || e.metaKey || e.altKey) return;
            const tag = String(e.target?.tagName || '').toUpperCase();
            if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.target?.isContentEditable) return;
            const guideModalOpen = getEl('unistudyGuideModal') && !getEl('unistudyGuideModal').classList.contains('hidden');
            const inspectorModalOpen = getEl('dshInspectorModal') && !getEl('dshInspectorModal').classList.contains('hidden');
            if (guideModalOpen || inspectorModalOpen) return;

            // Quest / Split keyboard shortcuts: 1-4 select option, H hint, Enter submit/next
            const subjectPage = getEl('workspaceSubjectPage');
            if (subjectPage && !subjectPage.classList.contains('hidden') && (stageMode === 'quest' || stageMode === 'split')) {
                const pane = getEl('questStagePane');
                if (pane && !pane.classList.contains('hidden')) {
                    if (/^[1-4]$/.test(e.key)) {
                        const idx = Number(e.key) - 1;
                        const choiceBtns = pane.querySelectorAll('[data-choice-option]');
                        if (choiceBtns[idx]) {
                            e.preventDefault();
                            choiceBtns[idx].click();
                            return;
                        }
                        const bugBtns = pane.querySelectorAll('[data-bug-step]');
                        if (!selectedBugStepId && bugBtns[idx]) {
                            e.preventDefault();
                            bugBtns[idx].click();
                            return;
                        }
                    } else if (e.key === 'h' || e.key === 'H') {
                        const hintBtn = getEl('questRequestHintBtn');
                        if (hintBtn) { e.preventDefault(); hintBtn.click(); return; }
                    } else if (e.key === 'Enter') {
                        if (lastEvaluation?.isCorrect && getEl('questNextCardBtn')) {
                            e.preventDefault();
                            getEl('questNextCardBtn').click();
                            return;
                        }
                        if (getEl('questSubmitCardBtn')) {
                            e.preventDefault();
                            getEl('questSubmitCardBtn').click();
                            return;
                        }
                    }
                }
            }

            // Smart Review (FSRS) keyboard shortcuts: Space flips card, 1-4 rates when flipped, V toggles variant, Esc returns to Deck Overview
            const fsrsPanel = getEl('fsrsCognitivePanel');
            if (fsrsPanel?.classList.contains('manual-notes-library-page__panel--active')) {
                const notesPage = getEl('manualNotesLibraryPage');
                if (notesPage && !notesPage.classList.contains('hidden')) {
                    if (e.key === 'Escape' && fsrsReviewMode === 'session') {
                        const exitBtn = getEl('fsrsExitSessionBtn') || getEl('fsrsDoneBackBtn');
                        if (exitBtn) { e.preventDefault(); exitBtn.click(); return; }
                    }
                    if ((e.key === 'v' || e.key === 'V') && fsrsReviewMode === 'session') {
                        const varBtn = getEl('fsrsPanelToggleVariantBtn');
                        if (varBtn) { e.preventDefault(); varBtn.click(); return; }
                    }
                    if (e.key === ' ' && !fsrsCardFlipped) {
                        const flipBtn = getEl('fsrsFlipCardBtn');
                        if (flipBtn) { e.preventDefault(); flipBtn.click(); return; }
                    }
                    if (fsrsCardFlipped && /^[1-4]$/.test(e.key)) {
                        const rateBtn = fsrsPanel.querySelector(`[data-fsrs-panel-rate="${e.key}"]`);
                        if (rateBtn) { e.preventDefault(); rateBtn.click(); return; }
                    }
                }
            }
        });
    }

    function onSessionChanged() {
        syncComposerSourceBadge();
        updateExamCountdownChip();
        if (stageMode === 'quest' || stageMode === 'split') {
            void loadTopicQuest({ force: true });
        }
    }

    return {
        bindEvents,
        setStageMode,
        toggleTheaterMode,
        loadTopicQuest,
        loadFsrsCognitivePanel,
        refreshHomeBannerAndStatus,
        openInspectorModal,
        closeInspectorModal,
        openGuideModal,
        closeGuideModal,
        launchDemoCase,
        onSessionChanged,
        updateExamCountdownChip,
    };
}
