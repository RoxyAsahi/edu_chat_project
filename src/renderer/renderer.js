
import { interrupt as interruptRequest } from '../modules/renderer/interruptHandler.js';
import * as messageRenderer from '../modules/renderer/messageRenderer.js';
import { fixEmoticonUrlsInHtml } from '../modules/renderer/emoticonUrlFixer.js';
import { renderMarkdownToSafeHtml } from '../modules/renderer/safeHtml.js';
import { createComposerController } from '../modules/renderer/app/composer/composerController.js';
import { createDshComposerController } from '../modules/renderer/app/composer/dshComposerController.js';
import { normalizeHistory } from '../modules/renderer/app/composer/composerUtils.js';
import { createFlashcardController } from '../modules/renderer/app/flashcards/flashcardController.js';
import { createAppStore, createInitialAppState } from '../modules/renderer/app/store/appStore.js';
import { collectRootElements } from '../modules/renderer/app/dom/collectRootElements.js';
import { installSvgIconHydrator } from '../modules/renderer/app/dom/svgIconHydrator.js';
import { createLayoutController } from '../modules/renderer/app/layout/layoutController.js';
import { createMobileWorkspaceController } from '../modules/renderer/app/layout/mobileWorkspaceController.js';
import { createDiaryWallController } from '../modules/renderer/app/diaryWall/diaryWallController.js';
import { createCognitiveMemoryCenter } from '../modules/renderer/app/diaryWall/cognitiveMemoryCenter.js';
import { createDynamicIslandController } from '../modules/renderer/app/dynamicIsland/dynamicIslandController.js';
import { createFollowUpController } from '../modules/renderer/app/followUps/followUpController.js';
import { createLogsController } from '../modules/renderer/app/logs/logsController.js';
import { createNotesController } from '../modules/renderer/app/notes/notesController.js';
import { createReaderController } from '../modules/renderer/app/reader/readerController.js';
import { createInitialReaderState } from '../modules/renderer/app/reader/readerUtils.js';
import { createSettingsController } from '../modules/renderer/app/settings/settingsController.js';
import { createShelfController } from '../modules/renderer/app/shelf/shelfController.js';
import { createSourceController } from '../modules/renderer/app/source/sourceController.js';
import { createTopicTitleController } from '../modules/renderer/app/topicTitles/topicTitleController.js';
import { createDshLearningController } from '../modules/renderer/app/dshLearning/dshLearningController.js';
import { createCommandPaletteController } from '../modules/renderer/app/dshLearning/commandPaletteController.js';
import { createSelfTestController } from '../modules/renderer/app/dshLearning/selfTestView.js';
import { createFocusController } from '../modules/renderer/app/dshLearning/focusController.js';
import { createEduSkillsController } from '../modules/renderer/app/dshLearning/eduSkillsView.js';
import { triggerTextFileDownload } from '../modules/renderer/app/artifacts/recallExportUtils.js';
import { buildSessionHandout } from '../modules/renderer/app/artifacts/sessionHandoutModel.js';
import {
    LEARNING_EVENT,
    createFsrsCardRecorder,
    getPlannedCardIds,
    createLearningEventRecorder,
    learningEventFromQuestDraft,
} from '../modules/renderer/app/dshLearning/fsrsCardRecorder.js';
import { createChatSearchController } from '../modules/renderer/app/chat/chatSearchController.js';
import { createDeskpetMainBridge } from '../modules/renderer/app/deskpet/deskpetMainBridge.js';
import { createArtifactCanvasController } from '../modules/renderer/app/artifacts/artifactCanvasController.js';
import { stripHtmlTags } from '../modules/renderer/app/artifacts/artifactCanvasModel.js';
import { createStudyCompanionArtifact } from '../modules/renderer/app/artifacts/studyCompanionView.js';
import { createMindMapArtifact } from '../modules/renderer/app/artifacts/mindMapView.js';
import { createAudioOverviewArtifact } from '../modules/renderer/app/artifacts/audioOverviewView.js';
import { createExamBriefingArtifact } from '../modules/renderer/app/artifacts/examBriefingView.js';
import { unwrapIpc as unwrapDshIpc } from '../modules/renderer/app/dshLearning/dshLearningConstants.js';
import {
    STUDY_ARTIFACT_KIND,
    collectLearnerSignals,
    generateStudyArtifact as runStudyArtifactGeneration,
} from '../modules/renderer/app/artifacts/artifactGeneration.js';
import { createFeynmanCoachArtifact } from '../modules/renderer/app/artifacts/feynmanCoachView.js';
import { createStudyWhiteboardArtifact } from '../modules/renderer/app/artifacts/studyWhiteboardView.js';
import { createEssayGradingArtifact } from '../modules/renderer/app/artifacts/essayGradingView.js';
import { saveCustomEssayMode } from '../modules/renderer/app/artifacts/essayGradingModel.js';
import { hydrateTopicMessageFeedback } from '../modules/renderer/dshMessageBlocks.js';
import { createSelectionActionBarController } from '../modules/renderer/app/artifacts/selectionActionBar.js';
import {
    INLINE_QUEST_DRAFT_EVENT, INLINE_QUEST_FSRS_EVENT, buildPretestRequest, mergePretestDraft,
} from '../modules/renderer/inlineQuestCards.js';
import { INLINE_LAB_TELEMETRY_EVENT, createLabTelemetryThrottle } from '../modules/renderer/inlineLabTelemetry.js';
import { buildStudyTurnTemporaryMessages } from '../modules/renderer/app/composer/studyModeModel.js';
import { DEFAULT_AGENT_AVATAR, createWorkspaceController } from '../modules/renderer/app/workspace/workspaceController.js';
import { buildSubjectCollectionMarkup, buildSubjectOverviewMarkup } from '../modules/renderer/app/workspace/workspaceOverview.js';
import {
    buildFirstRunGuideHtml,
    describeConnectionCheck,
    dismissFirstRunGuide,
    getChatModelReadiness,
    isFirstRunGuideDismissed,
    resolveChatDefaultProvider,
    shouldShowFirstRunGuide,
} from '../modules/renderer/app/workspace/firstRunGuide.js';
import {
    readOnboardingProfile,
    saveOnboardingProfile,
    toggleProfileField,
    effectiveOnboardingProfile,
} from '../modules/renderer/app/workspace/onboardingProfile.js';
import {
    advanceOnboarding,
    buildOnboardingDiagnoseRequest,
    buildOnboardingFlowHtml,
    buildOnboardingTodayButtonHtml,
    currentOnboardingStep,
    readOnboardingFlow,
    saveOnboardingFlow,
    shouldShowOnboardingFlow,
} from '../modules/renderer/app/workspace/onboardingFlow.js';
import {
    PRETEST_COMPLETE_EVENT,
    countDueByTomorrow,
    buildTomorrowLine,
    fillPretestTomorrow,
    countPretestDueByTomorrow,
} from '../modules/renderer/pretestSummary.js';
import { createAppBootstrap, initializeAppRuntime as initializeBootstrapRuntime } from '../modules/renderer/app/bootstrap.js';
import {
    createMarkdownFragmentRenderer,
    createMarkedInitializer,
    extractPromptTextFromConfig,
    normalizeTopic,
} from '../modules/renderer/app/runtime/rendererRuntimeHelpers.js';

const chatAPI = window.chatAPI || window.electronAPI;
const ui = window.uiHelperFunctions;
const store = createAppStore(createInitialAppState());
let markedInstance;
let agentAvatarPreviewObjectUrl = null;
let agentAvatarPreviewListenerCleanup = null;

function getGlobalChatDefaultModel() {
    return String(getSettingsSlice().settings?.defaultModel || '').trim();
}

function normalizeAgentModelOverride(rawModel, globalDefaultModel = getGlobalChatDefaultModel()) {
    return String(rawModel || '').trim();
}

function clearAgentAvatarPreviewListeners() {
    if (typeof agentAvatarPreviewListenerCleanup === 'function') {
        agentAvatarPreviewListenerCleanup();
        agentAvatarPreviewListenerCleanup = null;
    }
}

function revokeAgentAvatarPreviewObjectUrl(url = agentAvatarPreviewObjectUrl) {
    const isCurrentPreviewUrl = url === agentAvatarPreviewObjectUrl;
    if (isCurrentPreviewUrl) {
        clearAgentAvatarPreviewListeners();
    }
    if (!url) return;
    if (typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
        URL.revokeObjectURL(url);
    }
    if (isCurrentPreviewUrl) {
        agentAvatarPreviewObjectUrl = null;
    }
}

const el = collectRootElements(document);
const svgIconHydrator = installSvgIconHydrator(document);
const initializeMarked = createMarkedInitializer(window);
const renderMarkdownFragment = createMarkdownFragmentRenderer({
    renderMarkdownToSafeHtml,
    getMarkedInstance: () => markedInstance,
    postProcessHtml: fixEmoticonUrlsInHtml,
});
let sourceController = null;
let workspaceController = null;
let readerController = null;
let shelfReaderController = null;
let shelfController = null;
let flashcardController = null;
let notesController = null;
let logsController = null;
let diaryWallController = null;
let cognitiveMemoryCenter = null;
let dynamicIslandController = null;
let composerController = null;
let dshComposerController = null;
let followUpController = null;
let topicTitleController = null;
let dshLearningController = null;
let eduSkillsController = null;
let fsrsCardRecorder = null;
let commandPaletteController = null;
let chatSearchController = null;
let artifactCanvasController = null;
let focusController = null;
let shelfReaderActiveTab = 'guide';
let activeManualNotesPanel = 'notes';
const mobileWorkspaceController = createMobileWorkspaceController({
    store,
    el,
    windowObj: window,
    mobileBreakpoint: 920,
});
const {
    bindEvents: bindMobileWorkspaceEvents,
    isNarrowWorkspaceLayout,
    setMobileWorkspaceTab,
    syncMobileWorkspaceLayout,
} = mobileWorkspaceController;
const layoutController = createLayoutController({
    store,
    el,
    chatAPI,
    ui,
    windowObj: window,
    documentObj: document,
    mergeSettingsPatch,
    getPersistedLayoutSettings: () => getSettingsSlice().settings,
});
const {
    normalizeStoredLayoutWidth,
    normalizeStoredLayoutHeight,
    applyLayoutWidths,
    applyLeftSidebarHeights,
    isLeftPanelCollapsed,
    setLeftPanelCollapsed,
    toggleLeftPanelCollapsed,
    isRightPanelCollapsed,
    setRightPanelCollapsed,
    toggleRightPanelCollapsed,
    scheduleLayoutRefresh,
    initializeResizableLayout,
    bindEvents: bindLayoutEvents,
} = layoutController;
const settingsController = createSettingsController({
    store,
    el,
    chatAPI,
    ui,
    windowObj: window,
    documentObj: document,
    messageRendererApi: messageRenderer,
    syncLayoutSettings: applyStoredLayoutSettings,
    getCurrentSelectedItem: () => getSessionSlice().currentSelectedItem,
    resolvePromptText: async () => (
        getPromptModule()
            ? await getPromptModule().getPrompt().catch(() => '')
            : (document.getElementById('unistudyPromptFallback')?.value || '').trim()
    ),
    reloadSelectedAgent: async (agentId) => {
        await workspaceController?.loadAgents?.();
        await workspaceController?.selectAgent?.(agentId, { showSubjectWorkspace: false });
    },
    getBubbleThemePreviewContext: () => {
        const session = getSessionSlice();
        const currentSelectedItem = session.currentSelectedItem || {};
        const currentTopic = session.topics.find((topic) => topic?.id === session.currentTopicId) || null;
        return {
            agentId: currentSelectedItem.id || '',
            agentName: currentSelectedItem.name || '',
            topicId: session.currentTopicId || '',
            topicName: currentTopic?.name || '',
            model: getSettingsSlice().settings.lastModel || getSettingsSlice().settings.defaultModel || '',
        };
    },
    openLogsPanel: async () => {
        setSidePanelTab('notes');
    },
});
const {
    applyTheme,
    applyRendererSettings,
    loadSettings,
    openSettingsModal,
    openSubjectSettingsPanel,
    closeSettingsModal,
    closeSubjectSettingsPanel,
    setPromptVisible,
    bindEvents: bindSettingsEvents,
} = settingsController;
composerController = createComposerController({
    store,
    el,
    chatAPI,
    ui,
    windowObj: window,
    documentObj: document,
    interruptRequest,
    messageRendererApi: messageRenderer,
    openSettingsModal,
    // 断网或超时时，引导卡里给出“先离线复习 N 张”。
    getDueReviewCount: async () => {
        if (typeof chatAPI?.dshGetFsrsDashboard !== 'function') return 0;
        const res = await chatAPI.dshGetFsrsDashboard({ excludeDemo: true });
        const data = res && typeof res === 'object' && 'data' in res ? res.data : res;
        return Number(data?.summary?.dueCount) || 0;
    },
    onOfflineReview: () => setManualNotesLibraryPanel('fsrs'),
    createId: makeId,
    getCurrentSelectedItem: () => getSessionSlice().currentSelectedItem,
    getCurrentTopicId: () => getSessionSlice().currentTopicId,
    getCurrentChatHistory: () => getSessionSlice().currentChatHistory,
    getGlobalSettings: () => getSettingsSlice().settings,
    getCurrentTopic: (...args) => workspaceController?.getCurrentTopic?.(...args),
    loadTopics: (...args) => workspaceController?.loadTopics?.(...args),
    loadAgents: (...args) => workspaceController?.loadAgents?.(...args),
    buildTopicContext,
    persistHistory,
    resolveLivePrompt: async () => (
        getPromptModule()
            ? await getPromptModule().getPrompt().catch(() => '')
            : (document.getElementById('unistudyPromptFallback')?.value || '').trim()
    ),
    autoResizeTextarea: (node) => ui.autoResizeTextarea(node),
    decorateChatMessages: (...args) => {
        followUpController?.decorateChatMessages?.(...args);
        notesController?.decorateChatMessages?.(...args);
        artifactCanvasController?.decorateChatMessages?.(...args);
    },
    generateFollowUpsForAssistantMessage: (...args) => followUpController?.generateForAssistantMessage?.(...args),
    updateCurrentChatHistory,
    onUserQuestionRequest: (eventData) => dshComposerController?.handleUserQuestionRequest?.(eventData),
    onTodoUpdate: (eventData) => dshComposerController?.handleTodoUpdate?.(eventData),
    onPlanModeUpdate: (eventData) => dshComposerController?.handlePlanModeUpdate?.(eventData),
    onTurnComplete: (eventData) => dshComposerController?.handleTurnComplete?.(eventData),
    buildStudyModeTemporaryMessages: buildStudyTurnTemporaryMessages,
});
followUpController = createFollowUpController({
    store,
    el,
    chatAPI,
    windowObj: window,
    documentObj: document,
    sendFollowUp: (...args) => composerController?.sendFollowUp?.(...args),
    updateCurrentChatHistory,
    getCurrentSelectedItem: () => getSessionSlice().currentSelectedItem,
    getCurrentTopicId: () => getSessionSlice().currentTopicId,
    getCurrentChatHistory: () => getSessionSlice().currentChatHistory,
});
topicTitleController = createTopicTitleController({
    store,
    chatAPI,
    windowObj: window,
    normalizeTopic,
    renderTopics: (...args) => workspaceController?.renderTopics?.(...args),
    syncWorkspaceContext: (...args) => workspaceController?.syncWorkspaceContext?.(...args),
    getCurrentSelectedItem: () => getSessionSlice().currentSelectedItem,
    getCurrentTopicId: () => getSessionSlice().currentTopicId,
    getCurrentChatHistory: () => getSessionSlice().currentChatHistory,
});
async function handlePdfRegionAction(payload = {}, options = {}) {
    if (!payload) return;
    const docName = String(payload.documentName || '教材文档').trim();
    const pageNum = Math.max(1, Number(payload.pageNumber || 1));
    const extracted = String(payload.extractedText || '').trim();

    if (payload.action === 'save-card') {
        const frontText = extracted
            ? `【${docName} · 第 ${pageNum} 页】${extracted.slice(0, 220)}`
            : `【${docName} · 第 ${pageNum} 页】PDF 框选题干复习`;
        const backText = '请回忆审题关键条件、易错步骤与完整规范解答，完成后可在对话中让 Unico 核对。';
        try {
            await recordFsrsCard(
                {
                    title: `${docName} 第${pageNum}页`,
                    conceptLabel: docName.replace(/\.pdf$/i, '').slice(0, 28),
                    front: frontText,
                    back: backText,
                    reviewCardId: '',
                },
                { defaultTitle: 'PDF 框选错题卡', source: 'capture' },
            );
            ui?.showToastNotification?.('已将框选题目加入复习计划，可在「复习」页随时巩固。', 'success');
        } catch (_err) {
            ui?.showToastNotification?.('加入复习卡失败，请先选择任意学科后再试。', 'warning');
        }
        return;
    }

    if (options.switchToChat && typeof workspaceController?.showSubjectWorkspace === 'function') {
        workspaceController.showSubjectWorkspace();
    }

    let attachedImage = false;
    try {
        let blob = payload.imageBlob || null;
        if (!blob && payload.imageDataUrl && payload.imageDataUrl.startsWith('data:image/')) {
            const resp = await fetch(payload.imageDataUrl);
            blob = await resp.blob();
        }
        if (blob && typeof File === 'function') {
            const cropFile = new File([blob], payload.fileName || `pdf-p${pageNum}-crop.png`, { type: 'image/png' });
            await composerController?.addFiles?.([cropFile], 'drop');
            attachedImage = true;
        }
    } catch (_err) {
        attachedImage = false;
    }

    const textSnippet = extracted ? `\n\n框选文字参考：\n${extracted.slice(0, 520)}` : '';
    const promptText = `请帮我分步讲解从《${docName}》第 ${pageNum} 页框选的这道题目：先帮我标出已知条件和容易踩坑的地方，再引导我一步步写出完整解答。${textSnippet}`;
    if (el.messageInput) {
        el.messageInput.value = promptText;
        el.messageInput.dispatchEvent(new Event('input', { bubbles: true }));
        el.messageInput.focus();
    }
    ui?.showToastNotification?.(
        attachedImage ? '已将题目截图与文字切入对话框，按 Enter 发送给 Unico 分步批改' : '已将框选题目填入对话框，按 Enter 发送给 Unico',
        'success',
    );
}

readerController = createReaderController({
    store,
    el,
    chatAPI,
    ui,
    windowObj: window,
    documentObj: document,
    renderMarkdownToSafeHtml,
    getMarkedInstance: () => markedInstance,
    setLeftSidebarMode,
    setLeftReaderTab,
    getLeftReaderActiveTab: () => getLayoutSlice().leftReaderActiveTab,
    renderTopicKnowledgeBaseFiles: (...args) => sourceController?.renderTopicKnowledgeBaseFiles?.(...args),
    syncKnowledgeBasePolling: (...args) => sourceController?.syncKnowledgeBasePolling?.(...args),
    hideSourceFileTooltip: (...args) => sourceController?.hideSourceFileTooltip?.(...args),
    onInjectSelection: (selection) => composerController?.injectSelection?.(selection),
    onAskUnico: (promptText) => {
        if (!promptText) return;
        if (el.messageInput) {
            el.messageInput.value = promptText;
            el.messageInput.dispatchEvent(new Event('input', { bubbles: true }));
            el.messageInput.focus();
            ui?.showToastNotification?.('已将来源追问填入对话框，按 Enter 发送给 Unico', 'info');
        }
    },
    onPdfRegionAction: (payload) => handlePdfRegionAction(payload),
    patchDocumentGuideStateInSource,
    patchDocumentNameInSource,
});
sourceController = createSourceController({
    store,
    el,
    chatAPI,
    ui,
    windowObj: window,
    documentObj: document,
    renderTopics: (...args) => workspaceController?.renderTopics?.(...args),
    openSettingsModal,
    closeTopicActionMenu: (...args) => workspaceController?.closeTopicActionMenu?.(...args),
    openReaderDocument: (...args) => readerController?.openReaderDocument?.(...args),
    isReaderDocumentActive: (...args) => readerController?.isDocumentActive?.(...args),
    syncReaderFromDocuments: (...args) => readerController?.syncFromSourceDocuments?.(...args),
    getNativePathForFile: (...args) => composerController?.getNativePathForFile?.(...args),
    openShelfPicker: (...args) => shelfController?.openShelfPicker?.(...args),
    closeShelfPicker: (...args) => shelfController?.closeShelfPicker?.(...args),
    openShelfPage: (...args) => shelfController?.openShelfPage?.(...args),
    loadTopics: (...args) => workspaceController?.loadTopics?.(...args),
    getCurrentSelectedItem: () => getSessionSlice().currentSelectedItem,
    getCurrentTopicId: () => getSessionSlice().currentTopicId,
    getTopics: () => getSessionSlice().topics,
    getLeftSidebarMode: () => getLayoutSlice().leftSidebarMode,
    getSourceListScrollTop,
    setSourceListScrollTop,
    updateTopicKnowledgeBaseBinding,
    updateTopicSourceSelection,
});
const {
    closeSourceFileActionMenu,
    ensureTopicSource,
    hideSourceFileTooltip,
    loadCurrentTopicKnowledgeBaseDocuments,
    loadKnowledgeBases,
    renderTopicKnowledgeBaseFiles,
    syncCurrentTopicKnowledgeBaseControls,
    syncKnowledgeBasePolling,
    bindEvents: bindSourceEvents,
} = sourceController;
flashcardController = createFlashcardController({
    store,
    el,
    chatAPI,
    ui,
    renderMarkdownFragment,
    setRightPanelMode,
    getNoteById: (...args) => notesController?.findNoteById?.(...args),
    normalizeNote: (...args) => notesController?.normalizeNote?.(...args),
    replaceNoteInCollections: (...args) => notesController?.replaceNoteInCollections?.(...args),
    openNoteDetail: (...args) => notesController?.openNoteDetail?.(...args),
    closeNoteDetail: (...args) => notesController?.closeNoteDetail?.(...args),
    renderNotesPanel: (...args) => notesController?.renderNotesPanel?.(...args),
    recordRecall: async (card, note) => {
        return recordFsrsCard(card, {
            agentId: note?.agentId || '',
            topicId: note?.topicId || '',
            defaultTitle: '笔记回忆卡',
            source: 'review',
        });
    },
});
notesController = createNotesController({
    store,
    el,
    chatAPI,
    ui,
    renderMarkdownFragment,
    messageRendererApi: messageRenderer,
    windowObj: window,
    documentObj: document,
    setSidePanelTab,
    setRightPanelMode,
    showManualNotesLibraryPage: (...args) => workspaceController?.showManualNotesLibrary?.(...args),
    syncWorkspaceView: (...args) => workspaceController?.syncWorkspaceView?.(...args),
    getCurrentSelectedItem: () => getSessionSlice().currentSelectedItem,
    getCurrentTopicId: () => getSessionSlice().currentTopicId,
    getCurrentChatHistory: () => getSessionSlice().currentChatHistory,
    getCurrentTopic: (...args) => workspaceController?.getCurrentTopic?.(...args),
    getCurrentTopicDisplayName: (...args) => workspaceController?.getCurrentTopicDisplayName?.(...args),
    persistHistory,
    buildTopicContext,
    createId: makeId,
    flashcardsApi: flashcardController,
    closeTopicActionMenu: (...args) => workspaceController?.closeTopicActionMenu?.(...args),
    closeSourceFileActionMenu,
    updateCurrentChatHistory,
    onManualNotesLibraryFilterChange: (filter) => diaryWallController?.setAgentFilter?.(filter),
    getDiaryWallTabs: () => diaryWallController?.getAgentTabs?.() || [],
    getDiaryWallActiveFilter: () => diaryWallController?.activeAgentFilter || 'all',
    setDiaryWallAgentFilter: (filter) => {
        diaryWallController?.setAgentFilter?.(filter);
        notesController?.renderManualNotesLibrary?.();
        void cognitiveMemoryCenter?.refresh?.();
    },
    onOpenFocus: () => {
        void focusController?.start?.();
    },
    onAskUnicoFromNote: (promptText) => {
        if (!promptText || !el.messageInput) return;
        notesController?.closeManualNotesLibrary?.({ restoreFocus: false });
        el.messageInput.value = promptText;
        el.messageInput.dispatchEvent(new Event('input', { bubbles: true }));
        ui?.autoResizeTextarea?.(el.messageInput);
        el.messageInput.focus();
    },
});
  logsController = createLogsController({
      store,
      el,
      chatAPI,
    ui,
    renderMarkdownFragment,
    getCurrentSelectedItem: () => getSessionSlice().currentSelectedItem,
      getCurrentTopicId: () => getSessionSlice().currentTopicId,
      getCurrentTopicName: () => workspaceController?.getCurrentTopicDisplayName?.() || '',
      selectTopic: (...args) => workspaceController?.selectTopic?.(...args),
      openDiaryWall: () => diaryWallController?.open?.(),
      openDiaryManager: () => diaryWallController?.open?.(),
  });
diaryWallController = createDiaryWallController({
    el,
    chatAPI,
    ui,
    documentObj: document,
    renderMarkdownFragment,
    getCurrentSelectedItem: () => getSessionSlice().currentSelectedItem,
    getCurrentTopicId: () => getSessionSlice().currentTopicId,
    getCurrentTopicName: () => workspaceController?.getCurrentTopicDisplayName?.() || '',
    selectTopic: (...args) => workspaceController?.selectTopic?.(...args),
    showSubjectWorkspace: () => workspaceController?.showSubjectWorkspace?.(),
    openLogsPanel: async () => {
        setSidePanelTab('notes');
    },
    onOpen: () => {
        setManualNotesLibraryPanel('diary', { skipDiaryOpen: true });
        void cognitiveMemoryCenter?.refresh?.();
    },
    onClose: () => {
        if (activeManualNotesPanel === 'diary') {
            setManualNotesLibraryPanel('notes', { skipDiaryClose: true });
        }
    },
    onAfterRefresh: () => {
        notesController?.renderManualNotesLibrary?.();
        void cognitiveMemoryCenter?.refresh?.();
    },
});
cognitiveMemoryCenter = createCognitiveMemoryCenter({
    el,
    chatAPI,
    ui,
    documentObj: document,
    windowObj: window,
    getCurrentSelectedItem: () => getSessionSlice().currentSelectedItem,
    getActiveAgentFilter: () => diaryWallController?.activeAgentFilter || 'all',
    onRefreshDiaryWall: () => diaryWallController?.refresh?.({ force: true }),
});
cognitiveMemoryCenter.bindEvents();

// Click any recalled memory inside chat recall trace capsule -> jump straight to Neural Graph!
document.addEventListener('click', (event) => {
    const btn = event.target instanceof Element ? event.target.closest('[data-memory-recall-open]') : null;
    if (!btn) return;
    const entryId = btn.getAttribute('data-memory-recall-open') || '';
    setManualNotesLibraryPanel('diary');
    diaryWallController?.open?.();
    diaryWallController?.setAgentFilter?.('all');
    void cognitiveMemoryCenter?.refresh?.().then(() => {
        if (entryId) {
            cognitiveMemoryCenter?.focusNodeByEntryId?.(entryId);
        }
    });
});
dynamicIslandController = createDynamicIslandController({
    store,
    el,
    ui,
    windowObj: window,
    documentObj: document,
});
dshLearningController = createDshLearningController({
    chatAPI,
    ui,
    documentObj: document,
    windowObj: window,
    getCurrentSelectedItem: () => getSessionSlice().currentSelectedItem,
    getCurrentTopicId: () => getSessionSlice().currentTopicId,
    getCurrentTopicName: () => workspaceController?.getCurrentTopicDisplayName?.() || '',
    openSubjectWorkspace: () => workspaceController?.showSubjectWorkspace?.(),
    openFsrsTab: () => setManualNotesLibraryPanel('fsrs'),
    sendChatPrompt: async (prompt) => composerController?.sendMessage?.(prompt),
    getSettings: () => store.getState()?.settings?.settings || {},
    mergeSettingsPatch: (patch) => mergeSettingsPatch(patch),
});
async function exportCurrentSessionHandout() {
    const session = getSessionSlice();
    const history = Array.isArray(session.currentChatHistory) ? session.currentChatHistory : [];
    const agentName = String(
        session.currentSelectedItem?.config?.name
        || session.currentSelectedItem?.name
        || '学科辅导'
    ).trim();
    const topicTitle = String(
        workspaceController?.getCurrentTopicDisplayName?.()
        || '学习复盘讲义'
    ).trim();
    let goal = null;
    if (session.currentSelectedItem?.id && session.currentTopicId && typeof chatAPI?.dshGetGoal === 'function') {
        try {
            const rawGoal = await chatAPI.dshGetGoal({
                agentId: session.currentSelectedItem.id,
                topicId: session.currentTopicId,
            });
            goal = unwrapDshIpc(rawGoal)?.goal || null;
        } catch (_err) {
            goal = null;
        }
    }
    const handout = buildSessionHandout({
        agentName,
        topicTitle,
        messages: history,
        goal,
    });
    if (handout.turnCount === 0) {
        ui?.showToastNotification?.('当前话题还没有可整理的对话内容，先学几轮再导出讲义吧。', 'info');
        return;
    }
    if (typeof chatAPI?.dshExportPrintableDocument === 'function') {
        try {
            const raw = await chatAPI.dshExportPrintableDocument({
                title: '导出结构化学习复盘讲义',
                suggestedName: handout.suggestedName,
                html: handout.html,
                markdown: handout.markdown,
                landscape: false,
                preferCSSPageSize: true,
            });
            const data = unwrapDshIpc(raw);
            if (data?.canceled) return;
            ui?.showToastNotification?.(
                `已导出复盘讲义（${handout.turnCount} 轮问答${data?.format === 'md' ? ' · Markdown' : ' · PDF'}）`,
                'success',
            );
            return;
        } catch (err) {
            ui?.showToastNotification?.(`导出失败，已切换为 Markdown 下载：${err?.message || ''}`, 'warning');
        }
    }
    triggerTextFileDownload(`${handout.suggestedName}.md`, handout.markdown, document, window, 'text/markdown;charset=utf-8;');
}

eduSkillsController = createEduSkillsController({
    chatAPI,
    ui,
    documentObj: document,
    windowObj: window,
    getActiveContext: () => ({
        agentId: getSessionSlice().currentSelectedItem?.id || '',
        topicId: getSessionSlice().currentTopicId || '',
    }),
    onFillComposer: (text) => {
        if (!el.messageInput) return;
        el.messageInput.value = text;
        el.messageInput.dispatchEvent(new Event('input', { bubbles: true }));
        ui?.autoResizeTextarea?.(el.messageInput);
        el.messageInput.focus();
    },
    onRegisterPackRubric: (rubric) => {
        if (!rubric) return;
        try {
            saveCustomEssayMode(rubric, window.localStorage);
        } catch (_err) {
            // ignore invalid rubric payload
        }
    },
    onLaunchWorkflowAction: ({ sideAction = '', essayModeId = '', enableStudyMode = false, topic = '' } = {}) => {
        if (enableStudyMode) {
            const studyBtn = document.getElementById('dshStudyModeBtn');
            if (studyBtn && studyBtn.getAttribute('aria-pressed') !== 'true') {
                studyBtn.click();
            }
        }
        const action = String(sideAction || '').trim();
        if (!action) return;
        if (action === 'mindmap') {
            document.dispatchEvent(new CustomEvent('unistudy:open-mindmap'));
        } else if (action === 'briefing') {
            document.dispatchEvent(new CustomEvent('unistudy:open-briefing'));
        } else if (action === 'essay') {
            document.dispatchEvent(new CustomEvent('unistudy:open-essay', { detail: { modeId: essayModeId } }));
        } else if (action.startsWith('companion:')) {
            document.dispatchEvent(new CustomEvent('unistudy:open-companion', {
                detail: { presetId: action.slice('companion:'.length) },
            }));
        } else if (action.startsWith('note:')) {
            const tplId = action.slice('note:'.length) || 'cornell';
            notesController?.createNoteWithTemplate?.(tplId, topic);
        }
    },
});
dshComposerController = createDshComposerController({
    store,
    el,
    chatAPI,
    ui,
    windowObj: window,
    documentObj: document,
    composerController,
    getCurrentSelectedItem: () => getSessionSlice().currentSelectedItem,
    getCurrentTopicId: () => getSessionSlice().currentTopicId,
    getCurrentTopicName: () => workspaceController?.getCurrentTopicDisplayName?.() || '',
    getCurrentChatHistory: () => getSessionSlice().currentChatHistory,
    getTopicDocuments: () => store.getState().source?.topicDocuments || [],
    getTopicNotes: () => store.getState().notes?.topicNotes || [],
    getGlobalSettings: () => getSettingsSlice().settings,
    autoResizeTextarea: (node) => ui.autoResizeTextarea(node),
    onOpenQuest: () => dshLearningController?.setStageMode?.('split'),
    onOpenFsrs: () => setManualNotesLibraryPanel('fsrs'),
    onOpenInspector: (tab) => dshLearningController?.openInspectorModal?.(tab),
    onOpenSkills: (tab) => { void eduSkillsController?.open?.(tab || 'skills'); },
    onExportHandout: () => { void exportCurrentSessionHandout(); },
    onOpenWhiteboard: () => { openStudyWhiteboardCanvas(); },
    onOpenShortcuts: () => { commandPaletteController?.openShortcuts?.(); },
    onTeamSnapshot: (team) => eduSkillsController?.updateTeamDock?.(team),
    onCreateNewTopic: () => el.quickNewTopicBtn?.click?.(),
    onSwitchChatMode: (mode) => composerController?.setChatModelMode?.(mode),
    onForkTopic: (opts) => forkCurrentTopicSession(opts),
});
chatSearchController = createChatSearchController({
    documentObj: document,
    windowObj: window,
    chatAPI,
    getChatStageEl: () => el.chatStage || document.querySelector('.chat-stage'),
    getChatMessagesEl: () => el.chatMessages || document.getElementById('chatMessages'),
    getCurrentAgentId: () => getSessionSlice().currentSelectedItem?.id || '',
    getCurrentTopicId: () => getSessionSlice().currentTopicId || '',
    getTopics: () => getSessionSlice().topics || [],
    getCurrentChatHistory: () => getSessionSlice().currentChatHistory || [],
    onJumpToTopicMessage: ({ topicId, messageId }) => {
        void jumpToSourceMessage({ topicId, messageId });
    },
});
chatSearchController.bindGlobalShortcut();

// Closed-book self-test (/exam) and focus round (/focus).
createSelfTestController({
    chatAPI,
    store,
    ui,
    documentObj: document,
    windowObj: window,
    fillComposer: (text) => {
        if (!el.messageInput) return;
        el.messageInput.value = text;
        el.messageInput.dispatchEvent(new Event('input', { bubbles: true }));
        el.messageInput.focus();
    },
    downloadText: (filename, content) => triggerTextFileDownload(filename, content, document, window, 'text/markdown;charset=utf-8;'),
}).bind();
focusController = createFocusController({
    chatAPI,
    store,
    ui,
    island: dynamicIslandController,
    documentObj: document,
    windowObj: window,
});
focusController.bind();

commandPaletteController = createCommandPaletteController({
    documentObj: document,
    windowObj: window,
    getAgents: () => getSessionSlice().agents || [],
    getTopics: () => getSessionSlice().topics || [],
    getCurrentAgentId: () => getSessionSlice().currentSelectedItem?.id || '',
    getCurrentTopicId: () => getSessionSlice().currentTopicId || '',
    onOpenChatSearch: () => {
        workspaceController?.showSubjectWorkspace?.();
        chatSearchController?.open?.();
    },
    onSelectAgent: async (agentId) => {
        await workspaceController?.selectAgent?.(agentId, { showSubjectWorkspace: true });
    },
    onSelectTopic: async (topicId) => {
        workspaceController?.showSubjectWorkspace?.();
        await workspaceController?.selectTopic?.(topicId);
    },
    onCreateNewTopic: () => el.quickNewTopicBtn?.click?.(),
    onGoOverview: () => el.workspaceBackToOverviewBtn?.click?.(),
    onOpenNotes: () => setManualNotesLibraryPanel('notes'),
    onOpenSources: () => { void shelfController?.openShelfPage?.(); },
    onOpenSettings: () => openSettingsModal(),
    onToggleTheme: () => el.themeToggleBtn?.click?.(),
    onExecuteSlashCommand: (cmd) => {
        workspaceController?.showSubjectWorkspace?.();
        void dshComposerController?.executeSlashCommand?.(cmd, '');
    },
    onOpenInspector: (tab) => { void dshLearningController?.openInspectorModal?.(tab || 'trajectory'); },
    onToggleDeskpet: () => { void deskpetBridge?.togglePet?.(); },
    onTalkDeskpet: () => { void deskpetBridge?.talkToPet?.(); },
    onOpenDeskpetSettings: () => {
        openSettingsModal('deskpet', el.deskpetToggleBtn);
        void deskpetBridge?.refreshStatus?.();
    },
});
const deskpetBridge = createDeskpetMainBridge({
    chatAPI,
    store,
    documentObj: document,
    showToast: (msg) => ui?.showToast?.(msg),
    openSettingsModal,
    ensureSubjectWorkspace: () => workspaceController?.showSubjectWorkspace?.(),
    createNewTopic: async () => {
        const agentId = getSessionSlice().currentSelectedItem?.id;
        if (!agentId) return;
        const created = await chatAPI.createNewTopicForAgent(agentId);
        if (created?.topicId) {
            await workspaceController?.selectTopic?.(created.topicId);
        }
    },
    sendChatPrompt: async (prompt) => composerController?.sendMessage?.(prompt),
    interruptChatStream: () => {
        try {
            interruptRequest();
        } catch (_error) {
            // Ignore when idle.
        }
    },
});
deskpetBridge.initialize();
document.addEventListener('unistudy:deskpet-settings-shown', () => {
    void deskpetBridge.refreshStatus();
});
workspaceController = createWorkspaceController({
    store,
    el,
    chatAPI,
    ui,
    windowObj: window,
    documentObj: document,
    normalizeTopic,
    normalizeHistory,
    renderCurrentHistory,
    renderTopicKnowledgeBaseFiles,
    syncCurrentTopicKnowledgeBaseControls,
    syncComposerAvailability: (...args) => composerController?.syncComposerAvailability?.(...args),
    renderReaderPanel: (...args) => readerController?.renderReaderPanel?.(...args),
    refreshAttachmentPreview: (...args) => composerController?.refreshAttachmentPreview?.(...args),
    resetComposerState: (...args) => composerController?.resetState?.(...args),
    resetNotesState: (...args) => notesController?.resetState?.(...args),
    resetReaderState: (...args) => readerController?.resetReaderState?.(...args),
    setLeftSidebarMode,
    setLeftReaderTab,
    setRightPanelMode,
    openSettingsModal,
    openSubjectSettingsPanel,
    closeSubjectSettingsPanel,
    ensureTopicSource,
    loadCurrentTopicKnowledgeBaseDocuments,
    loadTopicNotes: (...args) => notesController?.loadTopicNotes?.(...args),
    loadAgentNotes: (...args) => notesController?.loadAgentNotes?.(...args),
    refreshLogs: (...args) => logsController?.refreshLogs?.(...args),
    populateAgentForm,
    setPromptVisible: (visible) => settingsController.setPromptVisible(visible),
    messageRendererApi: messageRenderer,
    closeSourceFileActionMenu,
    hideSourceFileTooltip,
    clearTopicKnowledgeBaseDocuments,
    getGlobalSettings: () => getSettingsSlice().settings,
    buildSubjectOverviewMarkup,
    buildSubjectCollectionMarkup,
    syncMobileWorkspaceLayout,
    refreshWorkspaceLayout: scheduleLayoutRefresh,
    toggleLeftPanelCollapsed: () => {
        const collapsed = toggleLeftPanelCollapsed();
        syncLeftPanelCollapsedUi(collapsed);
        return collapsed;
    },
    toggleRightPanelCollapsed: () => {
        const collapsed = toggleRightPanelCollapsed();
        syncRightPanelCollapsedUi(collapsed);
        return collapsed;
    },
});
shelfReaderController = createReaderController({
    store: createScopedReaderStore(),
    el: createShelfReaderElements(),
    chatAPI,
    ui,
    windowObj: window,
    documentObj: document,
    renderMarkdownToSafeHtml,
    getMarkedInstance: () => markedInstance,
    setLeftSidebarMode: setShelfReaderMode,
    setLeftReaderTab: setShelfReaderTab,
    getLeftReaderActiveTab: () => shelfReaderActiveTab,
    renderTopicKnowledgeBaseFiles: (...args) => shelfController?.renderShelfPage?.(...args),
    syncKnowledgeBasePolling: (...args) => shelfController?.syncPolling?.(...args),
    hideSourceFileTooltip: () => {},
    onInjectSelection: (selection) => composerController?.injectSelection?.(selection),
    onPdfRegionAction: (payload) => handlePdfRegionAction(payload, { switchToChat: true }),
    patchDocumentGuideStateInSource: (...args) => shelfController?.patchShelfDocumentGuideState?.(...args),
    patchDocumentNameInSource,
    listenForKnowledgeBaseRefs: false,
});
shelfController = createShelfController({
    store,
    el,
    chatAPI,
    ui,
    windowObj: window,
    documentObj: document,
    getNativePathForFile: (...args) => composerController?.getNativePathForFile?.(...args),
    showSourceShelfPage: (...args) => workspaceController?.showSourceShelf?.(...args),
    ensureTopicSource,
    loadCurrentTopicKnowledgeBaseDocuments,
    loadKnowledgeBases,
    updateTopicSourceSelection,
    openShelfReaderDocument: (...args) => shelfReaderController?.openReaderDocument?.(...args),
    isShelfReaderDocumentActive: (...args) => shelfReaderController?.isDocumentActive?.(...args),
    getCurrentSelectedItem: () => getSessionSlice().currentSelectedItem,
    getCurrentTopicId: () => getSessionSlice().currentTopicId,
    getCurrentTopic: (...args) => workspaceController?.getCurrentTopic?.(...args),
});
artifactCanvasController = createArtifactCanvasController({
    store,
    el,
    ui,
    windowObj: window,
    documentObj: document,
    getMarkedInstance: () => markedInstance,
    setRightPanelCollapsed: (collapsed, options) => {
        const result = setRightPanelCollapsed(collapsed, options);
        syncRightPanelCollapsedUi(result);
        return result;
    },
    isLeftPanelCollapsed: () => isLeftPanelCollapsed(),
    setLeftPanelCollapsed: (collapsed) => {
        const result = setLeftPanelCollapsed(collapsed);
        syncLeftPanelCollapsedUi(result);
        return result;
    },
    onOpenArtifact: () => {
        if (isNarrowWorkspaceLayout()) {
            setMobileWorkspaceTab('studio');
        }
    },
    onOpenNoteModal: (note) => {
        artifactCanvasController?.closeArtifact?.();
        notesController?.openNoteDetail?.(note);
    },
    onAskUnico: (promptText) => {
        if (!el.messageInput) return;
        el.messageInput.value = promptText;
        el.messageInput.focus();
        el.messageInput.dispatchEvent(new Event('input', { bubbles: true }));
    },
    onSyncFSRSCard: async (card) => {
        try {
            // Artifact card ids are local to one artifact, so they are not FSRS ids.
            await recordFsrsCard({ ...card, reviewCardId: '' }, { defaultTitle: '随堂巩固卡', source: 'capture' });
        } catch (_err) {
            // Non-blocking FSRS sync
        }
    },
    onSaveArtifactAsSource: async (artifact) => {
        if (!artifact) return;
        const session = getSessionSlice();
        const agentId = session.currentSelectedItem?.id || '';
        const topicId = session.currentTopicId || '';
        if (!agentId || !topicId) {
            ui.showToastNotification('请先选择一个学习话题后再转为资料。', 'warning');
            return;
        }
        const kbId = workspaceController?.getCurrentTopic?.()?.knowledgeBaseId
            || await ensureTopicSource({ silent: true });
        if (!kbId) {
            ui.showToastNotification('当前话题资料库尚未就绪，请稍后重试。', 'warning');
            return;
        }
        const rawBody = String(artifact.rawContent || '').trim()
            || stripHtmlTags(artifact.renderedHtml || '')
            || artifact.title;
        const safeBaseName = String(artifact.title || '学习产物')
            .replace(/[\\/:*?"<>|]+/g, ' ')
            .replace(/\s+/g, ' ')
            .trim()
            .slice(0, 48) || '学习产物';
        const fileName = safeBaseName.endsWith('.md') ? safeBaseName : `${safeBaseName}.md`;
        const markdownPayload = rawBody.startsWith('#')
            ? rawBody
            : `# ${artifact.title || safeBaseName}\n\n${rawBody}`;

        const result = await chatAPI.importKnowledgeBaseFiles(kbId, [{
            name: fileName,
            type: 'text/markdown',
            contentText: markdownPayload,
        }]).catch((error) => ({ success: false, error: error.message }));

        if (!result?.success) {
            ui.showToastNotification(`转为资料失败：${result?.error || '未知错误'}`, 'error');
            return;
        }

        await sourceController?.loadCurrentTopicKnowledgeBaseDocuments?.({ silent: true, reuseSelected: false });
        await sourceController?.refreshKnowledgeBaseSummaries?.({ silent: true });
        ui.showToastNotification(`已将《${safeBaseName}》转为学科资料，可供后续对话精准引用。`, 'success');
        document.dispatchEvent(new CustomEvent('unistudy:artifact-to-source', {
            detail: { artifact, kbId, items: result.items || [] },
        }));
    },
});
if (typeof window !== 'undefined') {
    window.__unistudyArtifactCanvas = artifactCanvasController;
}
const {
    getCurrentTopic,
    getCurrentTopicDisplayName,
    syncWorkspaceContext,
    renderTopics,
    loadAgents,
    loadTopics,
    renameTopic,
    setTopicUnreadState,
    toggleTopicLockState,
    deleteTopicFromList,
    selectTopic,
    selectAgent,
    createAgent,
    createTopic,
    deleteCurrentAgent,
    exportCurrentTopic,
    closeTopicActionMenu,
    bindEvents: bindWorkspaceEvents,
} = workspaceController;
const {
    bindEvents: bindShelfEvents,
} = shelfController;
const {
    bindEvents: bindShelfReaderEvents,
} = shelfReaderController;
const {
    bindEvents: bindNotesEvents,
} = notesController;
const {
    bindEvents: bindLogsEvents,
    renderLogsPanel,
} = logsController;
const {
    bindEvents: bindDiaryWallEvents,
} = diaryWallController;
const {
    bindEvents: bindFlashcardEvents,
} = flashcardController;
const {
    bindEvents: bindComposerEvents,
    renderSelectionContextPreview,
    syncComposerAvailability,
    updateSendButtonState,
} = composerController;
const {
    renderReaderPanel,
    resetReaderState,
    bindEvents: bindReaderEvents,
} = readerController;
const { bootstrap } = createAppBootstrap({
    store,
    chatAPI,
    ui,
    applyTheme,
    loadSettings,
    initializeResizableLayout,
    loadKnowledgeBases,
    initializeAppRuntime: () => initializeBootstrapRuntime({
        store,
        el,
        chatAPI,
        ui,
        initMarked,
        messageRendererApi: messageRenderer,
        interruptRequest,
        appendAttachments: (...args) => composerController?.appendStoredAttachments?.(...args),
        addEmoticonAttachment: (...args) => composerController?.addEmoticonAttachment?.(...args),
        generateFollowUpsForAssistantMessage: (...args) => followUpController?.generateForAssistantMessage?.(...args),
        createNoteFromMessage: (...args) => notesController?.createNoteFromMessage?.(...args),
        setActiveRequestId: (...args) => composerController?.setActiveRequestId?.(...args),
        windowObj: window,
    }),
    workspaceController,
    setLeftSidebarMode,
    setLeftReaderTab,
    setRightPanelMode,
    renderReaderPanel: (...args) => readerController?.renderReaderPanel?.(...args),
    renderSelectionContextPreview: (...args) => composerController?.renderSelectionContextPreview?.(...args),
    bindFeatureEvents,
    handleStreamEvent: async (eventData) => {
        if (eventData?.type === 'topic-title') {
            await topicTitleController?.handleTopicTitleEvent?.(eventData);
            return;
        }

        await composerController?.handleStreamEvent?.(eventData);
    },
    setPromptVisible,
    renderNotesPanel: (...args) => notesController?.renderNotesPanel?.(...args),
    renderLogsPanel: (...args) => logsController?.renderLogsPanel?.(...args),
    renderCurrentHistory,
    finalizeBootstrap: () => {
        ui.autoResizeTextarea(el.messageInput);
        updateSendButtonState();
    },
});

const DEFAULT_SEND_BUTTON_HTML = el.sendMessageBtn?.innerHTML || '';
const INTERRUPT_SEND_BUTTON_HTML = `
    <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="none" aria-hidden="true">
        <rect x="4" y="4" width="16" height="16" rx="3" fill="currentColor"></rect>
    </svg>
`;
let chatLoadingTicket = 0;

function setAppBootLoading(visible) {
    if (!el.appBootLoading) {
        return;
    }

    el.appBootLoading.setAttribute('aria-hidden', visible ? 'false' : 'true');
    if (visible) {
        el.appBootLoading.classList.remove('is-leaving');
        el.appBootLoading.classList.remove('hidden');
        return;
    }
    // 收起时先淡出再隐藏；系统要求减少动态效果时直接隐藏。
    const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches === true;
    if (reduceMotion || el.appBootLoading.classList.contains('hidden')) {
        el.appBootLoading.classList.add('hidden');
        return;
    }
    el.appBootLoading.classList.add('is-leaving');
    setTimeout(() => {
        if (el.appBootLoading.classList.contains('is-leaving')) {
            el.appBootLoading.classList.remove('is-leaving');
            el.appBootLoading.classList.add('hidden');
        }
    }, 380);
}

function setChatLoading(visible, options = {}) {
    if (!el.chatLoadingOverlay) {
        return () => {};
    }

    if (!visible) {
        el.chatLoadingOverlay.classList.add('hidden');
        el.chatLoadingOverlay.setAttribute('aria-hidden', 'true');
        if (el.chatStage) {
            el.chatStage.classList.remove('chat-stage--loading');
        }
        return () => {};
    }

    const ticket = Number.isFinite(options.ticket) ? options.ticket : ++chatLoadingTicket;
    el.chatLoadingOverlay.classList.remove('hidden');
    el.chatLoadingOverlay.setAttribute('aria-hidden', 'false');
    if (el.chatStage) {
        el.chatStage.classList.add('chat-stage--loading');
    }

    return () => {
        if (ticket !== chatLoadingTicket) {
            return;
        }
        el.chatLoadingOverlay.classList.add('hidden');
        el.chatLoadingOverlay.setAttribute('aria-hidden', 'true');
        if (el.chatStage) {
            el.chatStage.classList.remove('chat-stage--loading');
        }
    };
}

function getAppState() { return store.getState(); }
function getSettingsSlice() { return getAppState().settings; }
function getLayoutSlice() { return getAppState().layout; }
function getSessionSlice() { return getAppState().session; }
// Every learner-made FSRS card goes through here (subject, confidence, card id).
function recordFsrsCard(card, options = {}) {
    if (!fsrsCardRecorder) {
        fsrsCardRecorder = createFsrsCardRecorder({
            chatAPI,
            getSession: getSessionSlice,
            onRecorded: () => { void dshLearningController?.refreshDueBadge?.(); },
        });
    }
    return fsrsCardRecorder(card, options);
}
let learningEventRecorder = null;
// Pretest answers, variant requests, AI-classmate corrections: kept in main, never blocking.
function recordLearningEvent(event) {
    if (!event) return;
    if (!learningEventRecorder) {
        learningEventRecorder = createLearningEventRecorder({ chatAPI, getSession: getSessionSlice });
    }
    void learningEventRecorder(event)?.catch?.(() => {});
}
function getComposerSlice() { return getAppState().composer; }
function getPromptModule() { return getSettingsSlice().promptModule; }

function mergeSettingsPatch(patch = {}) {
    store.patchState('settings', (current) => ({
        ...current,
        settings: {
            ...current.settings,
            ...patch,
        },
    }));
}

function applyStoredLayoutSettings(settings = {}) {
    if (!getLayoutSlice().layoutInitialized) {
        return;
    }

    store.patchState('layout', (current) => ({
        ...current,
        layoutLeftWidth: normalizeStoredLayoutWidth(settings.layoutLeftWidth, current.layoutLeftWidth),
        layoutRightWidth: normalizeStoredLayoutWidth(settings.layoutRightWidth, current.layoutRightWidth),
        layoutLeftTopHeight: normalizeStoredLayoutHeight(settings.layoutLeftTopHeight, current.layoutLeftTopHeight),
    }));
    applyLayoutWidths();
    applyLeftSidebarHeights();
}

function getSourceListScrollTop() {
    return getLayoutSlice().sourceListScrollTop || 0;
}

function setSourceListScrollTop(scrollTop = 0) {
    const nextScrollTop = Number.isFinite(Number(scrollTop)) ? Number(scrollTop) : 0;
    store.patchState('layout', {
        sourceListScrollTop: nextScrollTop,
    });
}

function updateTopicKnowledgeBaseBinding(knowledgeBaseId = null) {
    const session = getSessionSlice();
    if (!session.currentTopicId) {
        return;
    }

    store.patchState('session', (current) => ({
        ...current,
        topics: current.topics.map((topic) => (
            topic.id === current.currentTopicId
                ? { ...topic, knowledgeBaseId }
                : topic
        )),
    }));
}

function updateTopicSourceSelection(selectedKnowledgeBaseDocumentIds = null) {
    const session = getSessionSlice();
    if (!session.currentTopicId) {
        return;
    }

    const normalizedSelection = Array.isArray(selectedKnowledgeBaseDocumentIds)
        ? [...new Set(selectedKnowledgeBaseDocumentIds.map((id) => String(id || '').trim()).filter(Boolean))]
        : null;

    store.patchState('session', (current) => ({
        ...current,
        topics: current.topics.map((topic) => (
            topic.id === current.currentTopicId
                ? { ...topic, selectedKnowledgeBaseDocumentIds: normalizedSelection }
                : topic
        )),
    }));
}

function clearTopicKnowledgeBaseDocuments() {
    store.patchState('source', {
        topicKnowledgeBaseDocuments: [],
    });
}

function patchDocumentGuideStateInSource(documentId, patch = {}) {
    const applyPatch = (items = []) => items.map((item) => (
        item.id === documentId
            ? { ...item, ...patch }
            : item
    ));

    store.patchState('source', (current) => ({
        ...current,
        knowledgeBaseDocuments: applyPatch(current.knowledgeBaseDocuments),
        topicKnowledgeBaseDocuments: applyPatch(current.topicKnowledgeBaseDocuments),
    }));
}

function patchDocumentNameInSource(documentId, patch = {}) {
    const normalizedDocumentId = String(documentId || '').trim();
    if (!normalizedDocumentId) {
        return;
    }

    const nextName = String(patch?.name || '').trim();
    if (!nextName) {
        return;
    }

    const normalizedFileHash = String(patch?.fileHash || '').trim();
    const applyPatch = (items = []) => items.map((item) => {
        const sameDocument = item.id === normalizedDocumentId;
        const sameFile = normalizedFileHash && String(item?.fileHash || '').trim() === normalizedFileHash;
        if (!sameDocument && !sameFile) {
            return item;
        }
        const nextItem = { ...item, ...patch, name: nextName };
        return sameDocument
            ? nextItem
            : { ...nextItem, id: item.id, kbId: item.kbId };
    });

    store.patchState('source', (current) => ({
        ...current,
        knowledgeBaseDocuments: applyPatch(current.knowledgeBaseDocuments),
        topicKnowledgeBaseDocuments: applyPatch(current.topicKnowledgeBaseDocuments),
    }));
    shelfController?.patchShelfDocumentName?.(normalizedDocumentId, {
        ...patch,
        name: nextName,
    });
}

function createScopedReaderStore() {
    const state = {
        reader: createInitialReaderState(),
    };
    return {
        getState() {
            return state;
        },
        patchState(slice, patch) {
            if (slice !== 'reader') {
                return state[slice];
            }
            state.reader = typeof patch === 'function'
                ? patch(state.reader, state)
                : { ...state.reader, ...patch };
            return state.reader;
        },
    };
}

function createShelfReaderElements() {
    return {
        readerDocumentTitle: el.sourceShelfReaderDocumentTitle,
        readerDocumentMeta: el.sourceShelfReaderDocumentMeta,
        readerLocationBadge: el.sourceShelfReaderLocationBadge,
        readerIndexStatusBadge: el.sourceShelfReaderIndexStatusBadge,
        readerProcessingStatusBadge: el.sourceShelfReaderProcessingStatusBadge,
        readerGuideStatusBadge: el.sourceShelfReaderGuideStatusBadge,
        readerPrevBtn: el.sourceShelfReaderPrevBtn,
        readerNextBtn: el.sourceShelfReaderNextBtn,
        injectReaderSelectionBtn: el.sourceShelfInjectReaderSelectionBtn,
        clearReaderSelectionBtn: el.sourceShelfClearReaderSelectionBtn,
        refreshReaderGuideBtn: el.sourceShelfRefreshReaderGuideBtn,
        workspaceReaderBackBtn: el.sourceShelfReaderBackBtn,
        leftReaderGuideTabBtn: el.sourceShelfReaderGuideTabBtn,
        leftReaderContentTabBtn: el.sourceShelfReaderContentTabBtn,
        readerSelectionBar: el.sourceShelfReaderSelectionBar,
        readerSelectionSummary: el.sourceShelfReaderSelectionSummary,
        readerGuideContent: el.sourceShelfReaderGuideContent,
        readerContent: el.sourceShelfReaderContent,
    };
}

function setShelfReaderMode(mode) {
    const readerOpen = mode === 'reader';
    el.sourceShelfDocumentsPanel?.classList.toggle('source-shelf-documents-panel--reader-open', readerOpen);
    el.sourceShelfReaderPanel?.classList.toggle('hidden', !readerOpen);
    el.sourceShelfReaderPanel?.setAttribute('aria-hidden', readerOpen ? 'false' : 'true');
    if (readerOpen) {
        requestAnimationFrame(() => {
            el.sourceShelfReaderBackBtn?.focus?.();
        });
    }
    if (!readerOpen) {
        shelfReaderController?.resetReaderState?.();
    }
}

function setShelfReaderTab(tab) {
    const nextTab = tab === 'content' ? 'content' : 'guide';
    shelfReaderActiveTab = nextTab;
    el.sourceShelfReaderGuideTabBtn?.classList.toggle('workspace-reader-tab--active', nextTab === 'guide');
    el.sourceShelfReaderContentTabBtn?.classList.toggle('workspace-reader-tab--active', nextTab === 'content');
    el.sourceShelfReaderGuidePane?.classList.remove('hidden');
    el.sourceShelfReaderGuidePane?.classList.add('workspace-reader-pane--active');
    el.sourceShelfReaderContentPane?.classList.remove('hidden');
    el.sourceShelfReaderContentPane?.classList.add('workspace-reader-pane--active');
    el.sourceShelfReaderSelectionBar?.classList.add('hidden');
}

function updateCurrentChatHistory(updater) {
    const nextSession = store.patchState('session', (current) => ({
        ...current,
        currentChatHistory: typeof updater === 'function'
            ? updater(current.currentChatHistory, current)
            : updater,
    }));
    return nextSession.currentChatHistory;
}

function makeId(prefix) {
    return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function initMarked() {
    markedInstance = initializeMarked();
    return markedInstance;
}

function setSidePanelTab(tab) {
    const nextTab = 'notes';
    store.patchState('layout', {
        sidePanelTab: nextTab,
    });
    el.notesPanelTab?.classList.toggle('hidden', nextTab !== 'notes');
    el.notesPanelTab?.classList.toggle('side-panel-pane--active', nextTab === 'notes');
    el.sidePanelNotesTabBtn?.classList.toggle('side-panel-tab--active', nextTab === 'notes');
}

function setNotesStudioPanel(panel, options = {}) {
    const nextPanel = panel === 'diary' ? 'diary' : 'notes';
    const showDiary = nextPanel === 'diary';

    setSidePanelTab('notes');
    if (isNarrowWorkspaceLayout()) {
        setMobileWorkspaceTab('studio');
    }

    el.notesWorkspaceCard?.classList.toggle('notes-studio--diary-wall', showDiary);
    el.notesStudioNotesPanel?.classList.toggle('hidden', showDiary);
    el.notesStudioNotesPanel?.classList.toggle('notes-studio__pane--active', !showDiary);
    el.diaryWallModal?.classList.toggle('hidden', !showDiary);
    el.diaryWallModal?.setAttribute('aria-hidden', showDiary ? 'false' : 'true');
    el.notesStudioNotesTabBtn?.classList.toggle('notes-studio-panel-switch__btn--active', !showDiary);
    el.notesStudioDiaryTabBtn?.classList.toggle('notes-studio-panel-switch__btn--active', showDiary);
    el.notesStudioNotesTabBtn?.setAttribute('aria-selected', showDiary ? 'false' : 'true');
    el.notesStudioDiaryTabBtn?.setAttribute('aria-selected', showDiary ? 'true' : 'false');

    if (showDiary && options.skipDiaryOpen !== true) {
        diaryWallController?.open?.();
    }
    if (!showDiary && options.skipDiaryClose !== true) {
        diaryWallController?.close?.();
    }
}

function setManualNotesLibraryPanel(panel, options = {}) {
    const nextPanel = panel === 'diary' ? 'diary' : (panel === 'fsrs' ? 'fsrs' : 'notes');
    activeManualNotesPanel = nextPanel;
    const showDiary = nextPanel === 'diary';
    const showFsrs = nextPanel === 'fsrs';
    const showNotes = nextPanel === 'notes';

    workspaceController?.showManualNotesLibrary?.();
    el.manualNotesLibraryPage?.setAttribute('data-review-panel', nextPanel);
    el.manualNotesLibraryNotesPanel?.classList.toggle('hidden', !showNotes);
    el.manualNotesLibraryNotesPanel?.classList.toggle('manual-notes-library-page__panel--active', showNotes);
    el.diaryWallModal?.classList.toggle('hidden', !showDiary);
    el.diaryWallModal?.setAttribute('aria-hidden', showDiary ? 'false' : 'true');
    el.fsrsCognitivePanel?.classList.toggle('hidden', !showFsrs);
    el.fsrsCognitivePanel?.classList.toggle('manual-notes-library-page__panel--active', showFsrs);
    el.fsrsCognitivePanel?.setAttribute('aria-hidden', showFsrs ? 'false' : 'true');
    el.manualNotesLibraryFilters?.classList.toggle('hidden', !showNotes);
    el.manualNotesLibrarySubjectTabsWrapper?.classList.toggle('hidden', showFsrs);
    el.manualNotesLibraryTools?.classList.toggle('hidden', !showNotes);
    el.manualNotesLibraryPanelSwitch?.classList.toggle('hidden', showDiary);
    if (el.manualNotesLibraryPanelSwitch) {
        el.manualNotesLibraryPanelSwitch.hidden = showDiary;
    }
    el.manualNotesLibraryNotesTabBtn?.classList.toggle('notes-studio-panel-switch__btn--active', showNotes);
    el.manualNotesLibraryDiaryTabBtn?.classList.toggle('notes-studio-panel-switch__btn--active', showDiary);
    el.manualNotesLibraryFsrsTabBtn?.classList.toggle('notes-studio-panel-switch__btn--active', showFsrs);
    el.manualNotesLibraryNotesTabBtn?.setAttribute('aria-selected', showNotes ? 'true' : 'false');
    el.manualNotesLibraryDiaryTabBtn?.setAttribute('aria-selected', showDiary ? 'true' : 'false');
    el.manualNotesLibraryFsrsTabBtn?.setAttribute('aria-selected', showFsrs ? 'true' : 'false');
    el.manualNotesLibraryBtn?.classList.toggle('titlebar__tab--active', !showDiary);
    el.openDiaryWallBtn?.classList.toggle('titlebar__tab--active', showDiary);
    document.body?.classList?.toggle('workspace-view-ai-memory', showDiary);

    if (showFsrs && el.manualNotesLibraryTitle) {
        el.manualNotesLibraryTitle.textContent = '今日复习';
    } else if (showDiary && el.manualNotesLibraryTitle) {
        el.manualNotesLibraryTitle.textContent = '学习记忆';
    }
    if (showFsrs && el.manualNotesLibrarySubtitle) {
        el.manualNotesLibrarySubtitle.textContent = '自动记录错题与遗忘节奏，优先安排快忘的考点。';
    }

    notesController?.setManualNotesLibraryActivePanel?.(nextPanel);

    if (showDiary && options.skipDiaryOpen !== true) {
        diaryWallController?.open?.();
    }
    if (!showDiary && options.skipDiaryClose !== true) {
        diaryWallController?.close?.();
    }
    if (showFsrs) {
        void dshLearningController?.loadFsrsCognitivePanel?.();
    }
}

function setRightPanelMode(mode) {
    const nextMode = mode === 'flashcards' ? 'flashcards' : 'notes';

    store.patchState('layout', {
        rightPanelMode: nextMode,
    });
    setSidePanelTab('notes');
    if (isNarrowWorkspaceLayout()) {
        setMobileWorkspaceTab('studio');
    }
    el.noteEditorCard?.classList.toggle('hidden', nextMode !== 'notes');
    el.flashcardsPracticeCard?.classList.toggle('hidden', nextMode !== 'flashcards');
}

function rememberSourceListScrollPosition() {
    if (el.topicKnowledgeBaseFiles) {
        store.patchState('layout', {
            sourceListScrollTop: el.topicKnowledgeBaseFiles.scrollTop,
        });
    }
}

function restoreSourceListScrollPosition() {
    if (!el.topicKnowledgeBaseFiles) {
        return;
    }
    requestAnimationFrame(() => {
        if (el.topicKnowledgeBaseFiles) {
            el.topicKnowledgeBaseFiles.scrollTop = getLayoutSlice().sourceListScrollTop || 0;
        }
    });
}

function setLeftReaderTab(tab) {
    const nextTab = tab === 'content' ? 'content' : 'guide';
    const hasPendingSelection = readerController?.hasPendingSelection?.() || false;
    store.patchState('layout', {
        leftReaderActiveTab: nextTab,
    });

    el.leftReaderGuideTabBtn?.classList.toggle('workspace-reader-tab--active', nextTab === 'guide');
    el.leftReaderContentTabBtn?.classList.toggle('workspace-reader-tab--active', nextTab === 'content');
    el.readerGuidePane?.classList.remove('hidden');
    el.readerGuidePane?.classList.add('workspace-reader-pane--active');
    el.readerContentPane?.classList.remove('hidden');
    el.readerContentPane?.classList.add('workspace-reader-pane--active');
    el.readerSelectionBar?.classList.add('hidden');
}

function setRightVaultTab(tab = 'library') {
    const nextTab = tab === 'studio' ? 'studio' : (tab === 'activity' ? 'activity' : 'library');
    store.patchState('layout', {
        rightVaultTab: nextTab,
    });
    const isLibrary = nextTab === 'library';
    const isStudio = nextTab === 'studio';
    const isActivity = nextTab === 'activity';

    el.v3VaultTabLibraryBtn?.classList.toggle('v3-vault-tab--active', isLibrary);
    el.v3VaultTabStudioBtn?.classList.toggle('v3-vault-tab--active', isStudio);
    el.v3VaultTabActivityBtn?.classList.toggle('v3-vault-tab--active', isActivity);
    el.v3VaultTabLibraryBtn?.setAttribute('aria-selected', isLibrary ? 'true' : 'false');
    el.v3VaultTabStudioBtn?.setAttribute('aria-selected', isStudio ? 'true' : 'false');
    el.v3VaultTabActivityBtn?.setAttribute('aria-selected', isActivity ? 'true' : 'false');

    el.v3VaultPaneLibrary?.classList.toggle('hidden', !isLibrary);
    el.v3VaultPaneLibrary?.classList.toggle('v3-vault-pane--active', isLibrary);
    el.v3VaultPaneStudio?.classList.toggle('hidden', !isStudio);
    el.v3VaultPaneStudio?.classList.toggle('v3-vault-pane--active', isStudio);
    el.v3VaultPaneActivity?.classList.toggle('hidden', !isActivity);
    el.v3VaultPaneActivity?.classList.toggle('v3-vault-pane--active', isActivity);

    if (isActivity) {
        void refreshVaultActivityMemory();
    }
}

function syncRightVaultHeroMeta() {
    const docs = Array.isArray(store.getState().source?.topicKnowledgeBaseDocuments)
        ? store.getState().source.topicKnowledgeBaseDocuments
        : [];
    const notes = Array.isArray(store.getState().notes?.topicNotes)
        ? store.getState().notes.topicNotes
        : [];
    const topics = Array.isArray(getSessionSlice().topics) ? getSessionSlice().topics : [];
    const parts = [`${docs.length} 份资料`, `${notes.length} 篇笔记`];
    if (topics.length > 1) {
        parts.push(`${topics.length} 条对话`);
    }
    const text = parts.join(' · ');
    if (el.v3VaultHeroMeta) el.v3VaultHeroMeta.textContent = text;
    if (el.v3VaultCompactMeta) {
        el.v3VaultCompactMeta.textContent = '';
        el.v3VaultCompactMeta.classList.add('hidden');
    }
}

async function refreshVaultActivityMemory() {
    if (!el.v3ActivityMemoryList) return;
    const agentId = getSessionSlice().currentSelectedItem?.id || '';
    if (!agentId || typeof chatAPI.listStudyDiaryWallCards !== 'function') {
        el.v3ActivityMemoryList.innerHTML = '<div class="v3-activity-empty">对话中自动沉淀的学习记忆会显示在这里。</div>';
        return;
    }
    try {
        const res = await chatAPI.listStudyDiaryWallCards({
            scope: 'agent',
            agentId,
            topicId: '',
            query: '',
            dateKey: '',
            notebookId: '',
            notebookName: '',
            limit: 4,
        });
        const items = res?.success && Array.isArray(res.items) ? res.items : [];
        if (items.length === 0) {
            el.v3ActivityMemoryList.innerHTML = '<div class="v3-activity-empty">当前学科还没有沉淀 AI 主动记忆，开始学习对话后会自动归纳重点。</div>';
            return;
        }
        const escHtml = (s) => String(s || '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
        el.v3ActivityMemoryList.innerHTML = items.slice(0, 3).map((card) => {
            const topicNames = Object.values(card?.topics || {})
                .map((t) => String(t?.topicName || '').trim())
                .filter(Boolean);
            const heading = topicNames[0] || String(card?.dateKey || card?.notebookName || '学习记忆');
            const dateBadge = card?.dateKey && topicNames[0] ? ` · ${card.dateKey}` : '';
            const rawSnippet = String(card?.previewMarkdown || card?.contentMarkdown || '')
                .replace(/<<<DailyNoteStart>>>/g, '')
                .replace(/<<<DailyNoteEnd>>>/g, '')
                .replace(/<<<\[TOOL_REQUEST\]>>>[\s\S]*?<<<\[END_TOOL_REQUEST\]>>>/g, '')
                .replace(/^#\s*DailyNote\s+\d{4}-\d{2}-\d{2}\s*$/gim, '')
                .replace(/^>\s*日记本：\s*\[?[^\]]*\]?\s*$/gim, '')
                .replace(/^#{1,6}\s*\d{2}:\d{2}(:\d{2})?\s*[·•]\s*.+$/gim, '')
                .replace(/^#{2}\s+.+$/gim, '')
                .replace(/^(?:Subject|Tags?):\s*.+$/gim, '')
                .replace(/\[\d{2}:\d{2}(:\d{2})?\]/g, '')
                .replace(/\[@!?[^\]]+\]\s*/g, '')
                .replace(/[#>*`_\-\[\]]+/g, ' ')
                .replace(/\s+/g, ' ')
                .trim()
                .slice(0, 88);
            return `
                <button type="button" class="v3-activity-memory-card" data-activity-action="open-diary">
                    <strong>${escHtml(heading)}${escHtml(dateBadge)}</strong>
                    <span>${escHtml(rawSnippet || '点击查看完整学习记忆')}</span>
                </button>
            `;
        }).join('');
    } catch (_err) {
        el.v3ActivityMemoryList.innerHTML = '<div class="v3-activity-empty">记忆加载中…</div>';
    }
}

function syncLeftPanelCollapsedUi(collapsed) {
    const isCollapsed = Boolean(collapsed);
    const toggleBtn = el.v3LeftSidebarToggleBtn;
    if (toggleBtn) {
        toggleBtn.classList.toggle('is-sidebar-collapsed', isCollapsed);
        toggleBtn.setAttribute('aria-expanded', isCollapsed ? 'false' : 'true');
        toggleBtn.title = isCollapsed ? '展开左侧学科栏' : '收起左侧学科栏';
        toggleBtn.setAttribute('aria-label', isCollapsed ? '展开左侧学科栏' : '收起左侧学科栏');
        const iconSpan = toggleBtn.querySelector('.material-symbols-outlined');
        if (iconSpan) {
            iconSpan.textContent = isCollapsed ? 'panel_left_open' : 'panel_left_close';
            delete iconSpan.dataset.lucideRendered;
            delete iconSpan.dataset.lucideOriginalIcon;
        }
        window.unistudyLucideIcons?.render?.(toggleBtn);
    }
}

function syncRightPanelCollapsedUi(collapsed) {
    const isCollapsed = Boolean(collapsed);
    document.body.classList.toggle('v3-right-vault-collapsed', isCollapsed);
    el.v3RightPanelExpandBtn?.classList.toggle('hidden', !isCollapsed);
    if (el.v3SubjectCapsuleBtn) {
        el.v3SubjectCapsuleBtn.classList.toggle('is-right-collapsed', isCollapsed);
        el.v3SubjectCapsuleBtn.setAttribute('aria-expanded', isCollapsed ? 'false' : 'true');
        el.v3SubjectCapsuleBtn.title = isCollapsed
            ? '展开右侧学科栏（右键打开快捷菜单）'
            : '收起右侧学科栏（右键打开快捷菜单）';
    }
}

function applyVaultSearchFilter() {
    const keyword = String(el.v3VaultSearchInput?.value || '').trim().toLowerCase();
    // Filter 资料库 rows & sync time-group headers cleanly
    if (el.topicKnowledgeBaseFiles) {
        el.topicKnowledgeBaseFiles.querySelectorAll('.kb-document-row').forEach((row) => {
            const text = (row.dataset.searchText || row.textContent || '').toLowerCase();
            row.hidden = Boolean(keyword) && !text.includes(keyword);
        });
        let currentHeading = null;
        let visibleInGroup = 0;
        Array.from(el.topicKnowledgeBaseFiles.children).forEach((child) => {
            if (child.classList.contains('kb-time-group__label')) {
                if (currentHeading) {
                    currentHeading.hidden = Boolean(keyword) && visibleInGroup === 0;
                }
                currentHeading = child;
                visibleInGroup = 0;
            } else if (child.classList.contains('kb-document-row') && !child.hidden) {
                visibleInGroup += 1;
            }
        });
        if (currentHeading) {
            currentHeading.hidden = Boolean(keyword) && visibleInGroup === 0;
        }
    }
    // Filter 学习台 live artifacts + notes
    document.querySelectorAll('#v3StudioArtifactsFeed .v3-studio-feed-row').forEach((row) => {
        const text = (row.textContent || '').toLowerCase();
        row.hidden = Boolean(keyword) && !text.includes(keyword);
    });
    el.notesList?.querySelectorAll('.note-card, .studio-note-item, [data-note-id]')?.forEach((card) => {
        const text = (card.textContent || '').toLowerCase();
        card.hidden = Boolean(keyword) && !text.includes(keyword);
    });
    // Filter 动态 topics & active memory cards
    el.topicList?.querySelectorAll('li[data-topic-id]')?.forEach((li) => {
        const text = (li.dataset.searchText || li.textContent || '').toLowerCase();
        li.hidden = Boolean(keyword) && !text.includes(keyword);
    });
    el.v3ActivityMemoryList?.querySelectorAll('.v3-activity-memory-card')?.forEach((card) => {
        const text = (card.textContent || '').toLowerCase();
        card.hidden = Boolean(keyword) && !text.includes(keyword);
    });
}

function setLeftSidebarMode(mode) {
    const nextMode = mode === 'reader' ? 'reader' : 'source-list';
    const isReader = nextMode === 'reader';
    if (isReader) {
        if (artifactCanvasController?.isOpen?.()) {
            artifactCanvasController.closeArtifact();
        }
        rememberSourceListScrollPosition();
        if (isRightPanelCollapsed()) {
            setRightPanelCollapsed(false);
            syncRightPanelCollapsedUi(false);
        }
        setRightVaultTab('library');
    }

    store.patchState('layout', {
        leftSidebarMode: nextMode,
    });
    el.workspaceSidebar?.classList.toggle('workspace-sidebar--reader', isReader);
    el.settingsPanel?.classList.toggle('v3-right-vault--reader', isReader);
    el.v3VaultHero?.classList.add('hidden');
    if (isReader) {
        el.v3VaultCompactMeta?.classList.add('hidden');
    } else {
        syncRightVaultHeroMeta();
    }
    el.v3VaultTabs?.classList.toggle('hidden', isReader);
    el.sourceSidebarCard?.classList.toggle('hidden', isReader);
    el.workspaceReaderPanel?.classList.toggle('hidden', !isReader);

    if (!isReader) {
        restoreSourceListScrollPosition();
    }
}

async function ensurePromptModule() {
    if (getPromptModule() || !window.OriginalPromptModule) return;
    store.patchState('settings', (current) => ({
        ...current,
        promptModule: new window.OriginalPromptModule({
            electronAPI: chatAPI,
        }),
    }));
}

async function syncPromptModule(agentId, config) {
    await ensurePromptModule();

    const activePrompt = await chatAPI.getActiveSystemPrompt(agentId).catch(() => null);
    const resolvedPrompt = activePrompt?.success
        ? (activePrompt.systemPrompt || '')
        : extractPromptTextFromConfig(config);
    const promptModule = getPromptModule();

    if (!promptModule) {
        el.systemPromptContainer.innerHTML = `
            <p class="prompt-text-mode-note">UniStudy 当前使用单文本提示词编辑器。</p>
            <textarea id="unistudyPromptFallback" rows="6" placeholder="输入系统提示词...">${resolvedPrompt}</textarea>
        `;
        return;
    }

    promptModule.updateContext(agentId, {
        ...config,
        promptMode: 'original',
        originalSystemPrompt: resolvedPrompt,
        systemPrompt: resolvedPrompt,
    });
    promptModule.render(el.systemPromptContainer);

    const note = document.createElement('p');
    note.className = 'prompt-text-mode-note';
    note.textContent = 'UniStudy 当前使用单文本提示词编辑器。';
    el.systemPromptContainer.prepend(note);
}

async function populateAgentForm(config) {
    const session = getSessionSlice();
    el.editingAgentId.value = session.currentSelectedItem.id;
    el.agentNameInput.value = config.name || '';
    if (el.agentCardEmojiInput) {
        el.agentCardEmojiInput.value = config.cardEmoji || '';
        el.agentCardEmojiInput.dispatchEvent(new Event('input', { bubbles: true }));
    }
    revokeAgentAvatarPreviewObjectUrl();
    el.agentAvatarPreview.src = config.avatarUrl || DEFAULT_AGENT_AVATAR;
    el.agentModel.value = normalizeAgentModelOverride(config.model);
    el.agentModel.placeholder = getGlobalChatDefaultModel();

    await syncPromptModule(session.currentSelectedItem.id, config);
}

function getFirstRunStorage() {
    try {
        return window.localStorage;
    } catch (_error) {
        return null;
    }
}

function currentOnboardingProfile() {
    const item = getSessionSlice().currentSelectedItem;
    return effectiveOnboardingProfile(
        readOnboardingProfile(getFirstRunStorage()),
        item?.config?.name || item?.name || '',
    );
}

function updateProfileChip(stage, btn) {
    const field = btn.getAttribute('data-profile-field');
    const value = btn.getAttribute('data-profile-value');
    const next = saveOnboardingProfile(getFirstRunStorage(), toggleProfileField(currentOnboardingProfile(), field, value));
    stage.querySelectorAll(`[data-profile-field="${field}"]`).forEach((chip) => {
        const on = chip.getAttribute('data-profile-value') === next[field];
        chip.classList.toggle('is-selected', on);
        chip.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
}

function currentSubjectName() {
    const item = getSessionSlice().currentSelectedItem;
    return item?.config?.name || item?.name || '';
}

/** 模型接好后的“3 分钟上手”；返回 true 表示已经画在 slot 里。 */
function renderOnboardingFlowSlot(slot) {
    const storage = getFirstRunStorage();
    const flow = readOnboardingFlow(storage);
    const profile = readOnboardingProfile(storage);
    if (!shouldShowOnboardingFlow({ flow, profile, legacyDismissed: isFirstRunGuideDismissed(storage) })) return false;
    slot.innerHTML = buildOnboardingFlowHtml({
        flow,
        profile,
        suggestedSubject: effectiveOnboardingProfile({}, currentSubjectName()).subject,
    });
    slot.dataset.modelReady = 'true';
    return true;
}

function rerenderOnboardingSlot() {
    const stage = el.chatMessages?.querySelector?.('.chat-empty-stage');
    if (stage) renderFirstRunGuideSlot(stage);
}

function fillComposerDraft(text) {
    if (!el.messageInput) return;
    el.messageInput.value = text;
    el.messageInput.focus();
    el.messageInput.dispatchEvent(new Event('input', { bubbles: true }));
}

/** 年级也写进学习画像，老师的提示里会用到；失败不影响引导。 */
function syncOnboardingGrade(grade) {
    const current = getSettingsSlice().settings?.studyProfile || {};
    if (!grade || current.grade === grade || typeof chatAPI?.saveSettings !== 'function') return;
    const studyProfile = { ...current, grade };
    Promise.resolve(chatAPI.saveSettings({ studyProfile }))
        .then((result) => {
            if (result?.success !== false) mergeSettingsPatch({ studyProfile });
        })
        .catch(() => {});
}

function finishOnboarding(event) {
    const storage = getFirstRunStorage();
    saveOnboardingFlow(storage, advanceOnboarding(readOnboardingFlow(storage), event));
    // 走完或跳过后，旧的“三步开始学习”也不再出现。
    dismissFirstRunGuide(storage);
}

function handleOnboardingAction(btn) {
    const storage = getFirstRunStorage();
    const action = btn.getAttribute('data-onboarding-action');
    const flow = readOnboardingFlow(storage);
    const profile = readOnboardingProfile(storage);
    if (action === 'profile') {
        const field = btn.getAttribute('data-profile-field');
        const next = saveOnboardingProfile(storage, { ...profile, [field]: btn.getAttribute('data-profile-value') || '' });
        if (field === 'grade') syncOnboardingGrade(next.grade);
    } else if (action === 'back') {
        const step = btn.getAttribute('data-onboarding-step');
        if (step === 'grade' || step === 'subject') {
            saveOnboardingProfile(storage, { ...profile, [step]: '' });
        } else {
            saveOnboardingFlow(storage, advanceOnboarding(flow, { type: 'back', step }));
        }
    } else if (action === 'upload') {
        el.importTopicKnowledgeBaseFilesBtn?.click();
        saveOnboardingFlow(storage, advanceOnboarding(flow, { type: 'material', value: 'done' }));
    } else if (action === 'material-skip') {
        saveOnboardingFlow(storage, advanceOnboarding(flow, { type: 'material', value: 'skipped' }));
    } else if (action === 'diagnose') {
        const topic = btn.closest('[data-onboarding-flow]')?.querySelector('[data-onboarding-topic]')?.value || '';
        saveOnboardingFlow(storage, advanceOnboarding(flow, { type: 'diagnose-asked', topic }));
        rerenderOnboardingSlot();
        fillComposerDraft(buildOnboardingDiagnoseRequest(profile, topic));
        ui?.showToastNotification?.(topic.trim() ? '3 道摸底题的请求已填好，确认后发送' : '写上想先测的内容，再发送', 'info');
        return;
    } else if (action === 'today') {
        finishOnboarding({ type: 'finish' });
        document.querySelectorAll('.onboarding-flow__today').forEach((node) => node.remove());
        rerenderOnboardingSlot();
        void dshComposerController?.executeSlashCommand?.('today');
        return;
    } else if (action === 'skip') {
        finishOnboarding({ type: 'skip' });
    }
    rerenderOnboardingSlot();
}

/** 引导里点过“出 3 道题”、而且前测做完了：在小结下面放“开始今天的学习”。 */
function offerOnboardingToday(summaryEl) {
    if (!summaryEl) return;
    const storage = getFirstRunStorage();
    const flow = readOnboardingFlow(storage);
    if (flow.diagnose !== 'asked') return;
    const next = saveOnboardingFlow(storage, advanceOnboarding(flow, { type: 'diagnose-done' }));
    if (currentOnboardingStep(next, readOnboardingProfile(storage)) !== 'today') return;
    if (summaryEl.querySelector('.onboarding-flow__today')) return;
    summaryEl.insertAdjacentHTML('beforeend', buildOnboardingTodayButtonHtml());
}

function renderFirstRunGuideSlot(stage) {
    const slot = stage?.querySelector?.('[data-first-run-slot]');
    if (!slot) return;
    const readiness = getChatModelReadiness(getSettingsSlice().settings || {});
    if (readiness.ready && renderOnboardingFlowSlot(slot)) return;
    const dismissed = isFirstRunGuideDismissed(getFirstRunStorage());
    const visible = shouldShowFirstRunGuide({ readiness, dismissed });
    const canCheck = typeof chatAPI?.checkModelServiceProvider === 'function';
    const profile = currentOnboardingProfile();
    slot.innerHTML = visible ? buildFirstRunGuideHtml({ readiness, canCheck, profile }) : '';
    slot.dataset.modelReady = readiness.ready ? 'true' : 'false';
}

async function runFirstRunConnectionCheck(stage, btn) {
    const status = stage.querySelector('[data-first-run-status]');
    const target = resolveChatDefaultProvider(getSettingsSlice().settings || {});
    const setStatus = (tone, message) => {
        if (!status) return;
        status.textContent = message;
        status.classList.toggle('is-ready', tone === 'ready');
        status.classList.toggle('is-pending', tone !== 'ready');
        const step = status.closest('.first-run-guide__step');
        step?.classList.toggle('is-done', tone === 'ready');
        step?.classList.toggle('is-current', tone !== 'ready');
    };
    if (!target) {
        setStatus('pending', '没找到默认对话模型，请先到设置里选一个。');
        return;
    }
    btn.disabled = true;
    btn.textContent = '正在测试…';
    setStatus('ready', '正在连接模型服务…');
    const result = await chatAPI.checkModelServiceProvider({
        provider: target.provider,
        modelId: target.modelId,
        timeoutMs: 15000,
    }).catch((error) => ({ success: false, error: error?.message || String(error) }));
    const { tone, message } = describeConnectionCheck(result);
    setStatus(tone, message);
    if (btn.isConnected) {
        btn.disabled = false;
        btn.textContent = '测试连接';
    }
}

function mountFirstRunGuide(stage) {
    if (!stage) return;
    renderFirstRunGuideSlot(stage);
    stage.addEventListener('click', (event) => {
        const btn = event.target?.closest?.('[data-first-run-action]');
        if (!btn || btn.disabled) return;
        const action = btn.getAttribute('data-first-run-action');
        if (action === 'settings') {
            openSettingsModal('services', btn);
        } else if (action === 'upload') {
            el.importTopicKnowledgeBaseFilesBtn?.click();
        } else if (action === 'pretest') {
            if (!el.messageInput) return;
            el.messageInput.value = buildPretestRequest(currentOnboardingProfile());
            el.messageInput.focus();
            el.messageInput.dispatchEvent(new Event('input', { bubbles: true }));
        } else if (action === 'profile') {
            updateProfileChip(stage, btn);
        } else if (action === 'check') {
            runFirstRunConnectionCheck(stage, btn);
        } else if (action === 'dismiss') {
            dismissFirstRunGuide(getFirstRunStorage());
            renderFirstRunGuideSlot(stage);
            el.messageInput?.focus?.();
        }
    });
}

function refreshFirstRunGuideIfShown() {
    const stage = el.chatMessages?.querySelector?.('.chat-empty-stage');
    const slot = stage?.querySelector?.('[data-first-run-slot]');
    if (!slot) return;
    const ready = getChatModelReadiness(getSettingsSlice().settings || {}).ready;
    if ((slot.dataset.modelReady === 'true') !== ready) {
        renderFirstRunGuideSlot(stage);
    }
}

async function renderCurrentHistory() {
    const session = getSessionSlice();
    const shouldShowLoading = session.currentChatHistory.length > 0;
    const releaseChatLoading = shouldShowLoading
        ? setChatLoading(true, { ticket: ++chatLoadingTicket })
        : () => {};

    try {
        messageRenderer.clearChat({ preserveHistory: true });
        if (session.currentChatHistory.length === 0) {
            const subjectName = String(
                session.currentSelectedItem?.config?.name
                || session.currentSelectedItem?.name
                || '当前学科'
            ).trim();
            const safeSubjectName = subjectName
                .replace(/&/g, '&amp;')
                .replace(/</g, '&lt;')
                .replace(/>/g, '&gt;');
            el.chatMessages.innerHTML = `<div class="chat-empty-stage">
  <img class="chat-empty-stage__art" src="../assets/拍照片.png" alt="" />
  <strong class="chat-empty-stage__title">${safeSubjectName}</strong>
  <p class="chat-empty-stage__desc">直接提问、拖入题目图片，或挑一个起点开始</p>
  <div class="chat-empty-stage__guide" data-first-run-slot></div>
  <div class="chat-empty-stage__chips">
    <button type="button" class="chat-empty-stage__chip" data-empty-prompt="${buildPretestRequest()}" data-empty-pretest="true">先测 3 题摸底</button>
    <button type="button" class="chat-empty-stage__chip" data-empty-prompt="请帮我按「核心概念 → 易错点 → 练习题」梳理这个主题的重点">梳理核心框架</button>
    <button type="button" class="chat-empty-stage__chip" data-empty-action="upload">上传资料</button>
  </div>
</div>`;
            mountFirstRunGuide(el.chatMessages.querySelector('.chat-empty-stage'));
            el.chatMessages.querySelectorAll('[data-empty-prompt]').forEach((btn) => {
                btn.addEventListener('click', () => {
                    const prompt = btn.hasAttribute('data-empty-pretest')
                        ? buildPretestRequest(currentOnboardingProfile())
                        : (btn.getAttribute('data-empty-prompt') || '');
                    if (!el.messageInput) return;
                    el.messageInput.value = prompt;
                    el.messageInput.focus();
                    el.messageInput.dispatchEvent(new Event('input', { bubbles: true }));
                });
            });
            el.chatMessages.querySelectorAll('[data-empty-action="upload"]').forEach((btn) => {
                btn.addEventListener('click', () => {
                    el.importTopicKnowledgeBaseFilesBtn?.click();
                });
            });
            return;
        }
        if (session.currentSelectedItem?.id && session.currentTopicId && typeof chatAPI?.dshListMessageFeedback === 'function') {
            try {
                const fbRes = unwrapDshIpc(await chatAPI.dshListMessageFeedback({
                    agentId: session.currentSelectedItem.id,
                    topicId: session.currentTopicId,
                }));
                if (fbRes?.byMessageId) {
                    hydrateTopicMessageFeedback(session.currentSelectedItem.id, session.currentTopicId, fbRes.byMessageId);
                }
            } catch (_err) {
                // Non-blocking feedback hydration
            }
        }
        await messageRenderer.renderHistory(session.currentChatHistory, true);
        followUpController?.decorateChatMessages?.();
        notesController?.decorateChatMessages?.();
        artifactCanvasController?.decorateChatMessages?.();
        dshComposerController?.renderTurnNavigator?.();
    } finally {
        releaseChatLoading();
    }
}

async function forkCurrentTopicSession({ upToMessageId = '' } = {}) {
    const session = getSessionSlice();
    const agentId = session.currentSelectedItem?.id || '';
    const topicId = session.currentTopicId || '';
    if (!agentId || !topicId) {
        ui?.showToastNotification?.('请先选择一个学习话题后再分叉会话。', 'warning');
        return null;
    }

    const sourceTopic = workspaceController?.getCurrentTopic?.()
        || (Array.isArray(session.topics) ? session.topics.find((t) => t?.id === topicId) : null);
    const inheritedKbId = sourceTopic?.knowledgeBaseId || null;
    const inheritedSelectedDocIds = Array.isArray(sourceTopic?.selectedKnowledgeBaseDocumentIds)
        ? [...sourceTopic.selectedKnowledgeBaseDocumentIds]
        : null;

    const baseTitle = (workspaceController?.getCurrentTopicDisplayName?.() || '学习会话').replace(/\s*·\s*分支.*$/, '');
    const branchTitle = `${baseTitle} · 分支`;
    const created = await chatAPI.createNewTopicForAgent(
        agentId,
        branchTitle,
        { isBranch: true, parentTopicId: topicId },
        true,
    );
    if (!created?.success || !created?.topicId) {
        ui?.showToastNotification?.(created?.error || '创建分支话题失败', 'error');
        return null;
    }

    if (inheritedKbId && typeof chatAPI.setTopicKnowledgeBase === 'function') {
        const kbBound = await chatAPI.setTopicKnowledgeBase(agentId, created.topicId, inheritedKbId).catch(() => null);
        if (kbBound?.success && inheritedSelectedDocIds && typeof chatAPI.setTopicSourceSelection === 'function') {
            await chatAPI.setTopicSourceSelection(agentId, created.topicId, inheritedSelectedDocIds).catch(() => null);
        }
    }

    const sourceHistory = Array.isArray(session.currentChatHistory) ? session.currentChatHistory : [];
    let clonedHistory = sourceHistory.map((m) => ({ ...m }));
    if (upToMessageId) {
        const cutIdx = clonedHistory.findIndex((m) => m?.id === upToMessageId);
        if (cutIdx >= 0) {
            clonedHistory = clonedHistory.slice(0, cutIdx + 1);
        }
    }
    if (clonedHistory.length > 0) {
        await chatAPI.saveChatHistory(agentId, created.topicId, clonedHistory);
    }

    const forkRes = await chatAPI.dshForkTopicSession?.({
        agentId,
        topicId,
        newTopicId: created.topicId,
    }).catch(() => null);
    const forkData = forkRes?.data || forkRes;

    await workspaceController?.loadTopics?.();
    await workspaceController?.selectTopic?.(created.topicId);
    ui?.showToastNotification?.(
        `已创建探索分支「${branchTitle}」（继承 ${clonedHistory.length} 条消息）`,
        'success',
        3600,
    );
    return { topicId: created.topicId, forkData };
}

async function jumpToSourceMessage({ topicId = '', messageId = '' } = {}) {
    if (!messageId) return;
    notesController?.closeNoteDetail?.();
    workspaceController?.showSubjectWorkspace?.();
    const session = getSessionSlice();
    if (topicId && topicId !== session.currentTopicId) {
        await workspaceController?.selectTopic?.(topicId);
    }
    setTimeout(() => {
        const target = el.chatMessages?.querySelector(`.message-item[data-message-id="${messageId}"]`);
        if (target && typeof target.scrollIntoView === 'function') {
            target.scrollIntoView({ behavior: 'smooth', block: 'center' });
            target.classList.remove('message-item--jump-highlight');
            void target.offsetWidth;
            target.classList.add('message-item--jump-highlight');
            setTimeout(() => target.classList.remove('message-item--jump-highlight'), 1500);
        } else {
            ui?.showToastNotification?.('原消息不在当前话题窗口中，请检查对应话题。', 'info');
        }
    }, 120);
}

function buildTopicContext() {
    const session = getSessionSlice();
    return {
        agentId: session.currentSelectedItem.id,
        topicId: session.currentTopicId,
        agentName: session.currentSelectedItem.name,
        avatarUrl: session.currentSelectedItem.avatarUrl,
        avatarColor: session.currentSelectedItem.config?.avatarCalculatedColor || null,
    };
}

async function persistHistory() {
    const session = getSessionSlice();
    if (!session.currentSelectedItem.id || !session.currentTopicId) return;
    await chatAPI.saveChatHistory(session.currentSelectedItem.id, session.currentTopicId, session.currentChatHistory);
}

window.sendMessage = async (prefillText) => composerController?.sendMessage?.(prefillText);
window.sendFollowUp = async (prompt) => composerController?.sendFollowUp?.(prompt);

window.__unistudyDebugState = () => {
    const session = getSessionSlice();
    const composer = getComposerSlice();
    return {
        currentSelectedItemId: session.currentSelectedItem.id,
        currentTopicId: session.currentTopicId,
        activeRequestId: composer.activeRequestId,
        agentCount: session.agents.length,
        topicCount: session.topics.length,
    };
};

window.updateSendButtonState = (...args) => composerController?.updateSendButtonState?.(...args);

let storeSubscriptionsBound = false;

function bindStoreSubscriptions() {
    if (storeSubscriptionsBound) {
        return;
    }

    storeSubscriptionsBound = true;

    store.subscribe('settings', (nextSettingsSlice) => {
        applyRendererSettings();
        workspaceController?.syncWorkspaceContext?.();
        refreshFirstRunGuideIfShown();
    });

    let lastObservedTopicKey = '';
    store.subscribe('session', () => {
        const session = getSessionSlice();
        const topicKey = `${session.currentSelectedItem?.id || ''}::${session.currentTopicId || ''}`;
        if (lastObservedTopicKey && topicKey !== lastObservedTopicKey) {
            document.dispatchEvent(new CustomEvent('unistudy:topic-changed', {
                detail: { agentId: session.currentSelectedItem?.id || '', topicId: session.currentTopicId || '' },
            }));
        }
        lastObservedTopicKey = topicKey;
        syncComposerAvailability();
        dshLearningController?.onSessionChanged?.();
        syncRightVaultHeroMeta();
        if (getLayoutSlice().rightVaultTab === 'activity') {
            void refreshVaultActivityMemory();
        }
    });

    store.subscribe('source', () => {
        syncCurrentTopicKnowledgeBaseControls();
        syncRightVaultHeroMeta();
    });

    store.subscribe('notes', () => {
        syncRightVaultHeroMeta();
    });

    store.subscribe('composer', () => {
        renderSelectionContextPreview();
        updateSendButtonState();
    });
}

function bindFeatureEvents() {
    bindStoreSubscriptions();
    bindLayoutEvents();
    bindSettingsEvents();
    bindReaderEvents();
    bindShelfReaderEvents();
    bindShelfReaderModalEvents();
    bindSourceEvents();
    bindWorkspaceEvents();
    bindShelfEvents();
    bindNotesEvents();
    bindLogsEvents();
    bindDiaryWallEvents();
    dynamicIslandController?.bindEvents?.();
    dshLearningController?.bindEvents?.();
    bindFlashcardEvents();
    dshComposerController?.bindEvents?.();
    commandPaletteController?.bindEvents?.();
    artifactCanvasController?.bindEvents?.();
    bindComposerEvents();
    bindMobileWorkspaceEvents();
    bindShellEvents();
}

function closeShelfReaderModal() {
    setShelfReaderMode('source-list');
    setShelfReaderTab('guide');
    shelfController?.renderShelfPage?.();
}

function bindShelfReaderModalEvents() {
    el.sourceShelfReaderBackdrop?.addEventListener('click', closeShelfReaderModal);
    document.addEventListener('keydown', (event) => {
        if (event.key !== 'Escape' || el.sourceShelfReaderPanel?.classList.contains('hidden')) {
            return;
        }
        event.preventDefault();
        closeShelfReaderModal();
    });
}

function bindShellEvents() {
    document.addEventListener('keydown', (event) => {
        if (event.key === 'Escape') {
            if (el.settingsModal && !el.settingsModal.classList.contains('hidden')) {
                closeSettingsModal();
            }
        }
    });

    el.agentAvatarInput?.addEventListener('change', () => {
        const file = el.agentAvatarInput.files?.[0];
        revokeAgentAvatarPreviewObjectUrl();
        if (!file) return;

        if (file.path) {
            el.agentAvatarPreview.src = `file://${file.path.replace(/\\/g, '/')}`;
            return;
        }

        const previewUrl = URL.createObjectURL(file);
        agentAvatarPreviewObjectUrl = previewUrl;
        const releasePreviewUrl = () => revokeAgentAvatarPreviewObjectUrl(previewUrl);
        const handlePreviewLoad = () => {
            el.agentAvatarPreview.removeEventListener('error', handlePreviewError);
            releasePreviewUrl();
        };
        const handlePreviewError = () => {
            el.agentAvatarPreview.removeEventListener('load', handlePreviewLoad);
            releasePreviewUrl();
        };
        agentAvatarPreviewListenerCleanup = () => {
            el.agentAvatarPreview.removeEventListener('load', handlePreviewLoad);
            el.agentAvatarPreview.removeEventListener('error', handlePreviewError);
        };
        el.agentAvatarPreview.addEventListener('load', handlePreviewLoad, { once: true });
        el.agentAvatarPreview.addEventListener('error', handlePreviewError, { once: true });
        el.agentAvatarPreview.src = previewUrl;
    });

    window.addEventListener('pagehide', () => revokeAgentAvatarPreviewObjectUrl());
    window.addEventListener('beforeunload', () => revokeAgentAvatarPreviewObjectUrl());

    el.sidePanelNotesTabBtn?.addEventListener('click', () => {
        setSidePanelTab('notes');
    });

    el.manualNotesLibraryBtn?.addEventListener('click', () => {
        setManualNotesLibraryPanel('fsrs');
    });

    el.sourceShelfBtn?.addEventListener('click', () => {
        void shelfController?.openShelfPage?.();
    });

    el.manualNotesLibraryNotesTabBtn?.addEventListener('click', () => {
        setManualNotesLibraryPanel('notes');
    });

    el.manualNotesLibraryDiaryTabBtn?.addEventListener('click', () => {
        setManualNotesLibraryPanel('diary');
    });

    el.manualNotesLibraryFsrsTabBtn?.addEventListener('click', () => {
        setManualNotesLibraryPanel('fsrs');
    });

    el.minimizeBtn?.addEventListener('click', () => chatAPI.minimizeWindow());
    el.maximizeBtn?.addEventListener('click', () => chatAPI.maximizeWindow());
    el.closeBtn?.addEventListener('click', () => chatAPI.closeWindow());

    // V3 Grokbot × DSH Right Subject Vault & Sidebar interactions
    syncLeftPanelCollapsedUi(isLeftPanelCollapsed());
    syncRightPanelCollapsedUi(isRightPanelCollapsed());
    el.v3VaultTabLibraryBtn?.addEventListener('click', () => setRightVaultTab('library'));
    el.v3VaultTabStudioBtn?.addEventListener('click', () => setRightVaultTab('studio'));
    el.v3VaultTabActivityBtn?.addEventListener('click', () => setRightVaultTab('activity'));

    el.v3VaultCollapseBtn?.addEventListener('click', () => {
        const collapsed = setRightPanelCollapsed(true);
        syncRightPanelCollapsedUi(collapsed);
    });
    el.v3RightPanelExpandBtn?.addEventListener('click', () => {
        const collapsed = setRightPanelCollapsed(false);
        syncRightPanelCollapsedUi(collapsed);
    });
    el.v3VaultSettingsBtn?.addEventListener('click', () => {
        if (getSessionSlice().currentSelectedItem?.id) {
            openSubjectSettingsPanel(el.v3VaultSettingsBtn);
        } else {
            openSettingsModal('general', el.v3VaultSettingsBtn);
        }
    });
    el.v3VaultExpandBtn?.addEventListener('click', () => {
        const currentRight = Number(getLayoutSlice().layoutRightWidth || 320);
        const nextWidth = currentRight > 430 ? 320 : 520;
        store.patchState('layout', { layoutRightWidth: nextWidth, rightPanelCollapsed: false });
        syncRightPanelCollapsedUi(false);
        applyLayoutWidths();
    });
    el.v3VaultSearchBtn?.addEventListener('click', () => {
        if (!el.v3VaultSearchWrap) return;
        const willOpen = el.v3VaultSearchWrap.classList.contains('hidden');
        el.v3VaultSearchWrap.classList.toggle('hidden', !willOpen);
        el.v3VaultSearchBtn.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
        if (willOpen) {
            el.v3VaultSearchInput?.focus?.();
        } else if (el.v3VaultSearchInput) {
            el.v3VaultSearchInput.value = '';
            applyVaultSearchFilter();
        }
    });
    el.v3VaultSearchInput?.addEventListener('input', applyVaultSearchFilter);
    el.v3VaultSearchInput?.addEventListener('keydown', (event) => {
        if (event.key === 'Escape') {
            el.v3VaultSearchInput.value = '';
            applyVaultSearchFilter();
            el.v3VaultSearchWrap?.classList.add('hidden');
            el.v3VaultSearchBtn?.setAttribute('aria-expanded', 'false');
        }
    });
    el.v3VaultShelfImportBtn?.addEventListener('click', () => {
        void shelfController?.openShelfPage?.();
    });
    el.v3ActivityForkBtn?.addEventListener('click', () => {
        document.dispatchEvent(new CustomEvent('unistudy:fork-session', { cancelable: true, detail: { messageId: '' } }));
    });
    el.v3SidebarUserBtn?.addEventListener('click', () => {
        openSettingsModal('profile', el.v3SidebarUserBtn);
    });
    el.v3VaultPaneStudio?.addEventListener('click', (event) => {
        const card = event.target?.closest?.('#notesList [data-note-id]');
        if (!card || event.target?.closest?.('[data-note-menu]')) return;
        const noteId = card.dataset.noteId || '';
        const notesSlice = store.getState().notes || {};
        const note = (notesSlice.topicNotes || []).find((n) => n?.id === noteId)
            || (notesSlice.agentNotes || []).find((n) => n?.id === noteId);
        if (note && artifactCanvasController?.openNoteInArtifactPane?.(note, { wide: true })) {
            event.preventDefault();
            event.stopPropagation();
        }
    }, true);

    el.v3VaultPaneActivity?.addEventListener('click', (event) => {
        const btn = event.target?.closest?.('[data-activity-action]');
        if (!btn) return;
        const action = btn.dataset.activityAction;
        if (action === 'open-diary') {
            setManualNotesLibraryPanel('diary');
        } else if (action === 'open-goal') {
            dshComposerController?.openGoalCreator?.();
        } else if (action === 'toggle-plan') {
            void dshComposerController?.togglePlanMode?.();
        } else if (action === 'toggle-study') {
            dshComposerController?.toggleStudyMode?.();
        } else if (action === 'open-inspector') {
            void dshLearningController?.openInspectorModal?.('runtime');
        }
    });
    // Direct drag-and-drop onto Right Vault 资料库 uploads into current subject source!
    el.v3VaultPaneLibrary?.addEventListener('dragover', (event) => {
        if (Array.from(event?.dataTransfer?.types || []).includes('Files')) {
            event.preventDefault();
            el.v3VaultPaneLibrary.classList.add('is-drag-over');
        }
    });
    el.v3VaultPaneLibrary?.addEventListener('dragleave', (event) => {
        if (!el.v3VaultPaneLibrary.contains(event.relatedTarget)) {
            el.v3VaultPaneLibrary.classList.remove('is-drag-over');
        }
    });
    el.v3VaultPaneLibrary?.addEventListener('drop', async (event) => {
        el.v3VaultPaneLibrary.classList.remove('is-drag-over');
        const files = event?.dataTransfer?.files;
        if (!files || files.length === 0) return;
        event.preventDefault();
        const kbId = workspaceController?.getCurrentTopic?.()?.knowledgeBaseId
            || await ensureTopicSource({ silent: true });
        if (kbId) {
            await sourceController?.importKnowledgeBaseFilesForKb?.(kbId, files);
        }
    });

    document.addEventListener('unistudy:fork-session', (event) => {
        event.preventDefault();
        void forkCurrentTopicSession({ upToMessageId: event.detail?.messageId || '' });
    });

    document.addEventListener('unistudy:jump-to-message', (event) => {
        void jumpToSourceMessage({
            topicId: event.detail?.topicId || '',
            messageId: event.detail?.messageId || '',
        });
    });

    function openStudyCompanion(presetId = '') {
        const session = getSessionSlice();
        const subjectName = String(session.currentSelectedItem?.config?.name || session.currentSelectedItem?.name || '当前学科').trim();
        const topicTitle = String(workspaceController?.getCurrentTopicDisplayName?.() || '').trim();
        const artifact = createStudyCompanionArtifact({
            subjectName,
            topicTitle,
            chatHistory: session.currentChatHistory || [],
            topicNotes: store.getState().notes?.topicNotes || [],
            sourceDocs: store.getState().source?.topicKnowledgeBaseDocuments || [],
            presetId,
            getMarkedInstance: () => markedInstance,
            windowObj: window,
            onSwitchPreset: (nextPreset) => openStudyCompanion(nextPreset),
        });
        artifactCanvasController?.registerCustomArtifact?.(artifact);
        artifactCanvasController?.openArtifact?.(artifact, { wide: true });
    }

    const studyArtifactCache = new Map();
    const studyArtifactInFlight = new Set();

    function readStudyArtifactContext() {
        const session = getSessionSlice();
        return {
            session,
            agentId: session.currentSelectedItem?.id || '',
            topicId: session.currentTopicId || '',
            subjectName: String(session.currentSelectedItem?.config?.name || session.currentSelectedItem?.name || '当前学科').trim(),
            topicTitle: String(workspaceController?.getCurrentTopicDisplayName?.() || '').trim(),
            chatHistory: session.currentChatHistory || [],
            topicNotes: store.getState().notes?.topicNotes || [],
            sourceDocs: store.getState().source?.topicKnowledgeBaseDocuments || [],
        };
    }

    // Generates the artifact content from the student's records. Returns
    // { generated, exampleReason }; generated is null when the example
    // template should be shown instead.
    async function generateStudyArtifactContent(kind, ctx) {
        if (typeof chatAPI?.generateStudyArtifact !== 'function') {
            return { generated: null, exampleReason: '' };
        }
        const cacheKey = `${kind}|${ctx.agentId}|${ctx.topicId}`;
        const fingerprint = `${ctx.chatHistory.length}|${ctx.topicNotes.length}`;
        const cached = studyArtifactCache.get(cacheKey);
        if (cached && cached.fingerprint === fingerprint) {
            return { generated: cached.data, exampleReason: '' };
        }
        let signals = null;
        try {
            const dashboard = typeof chatAPI?.dshGetFsrsDashboard === 'function'
                ? unwrapDshIpc(await chatAPI.dshGetFsrsDashboard({ subject: ctx.subjectName })) || {}
                : {};
            signals = collectLearnerSignals(dashboard);
        } catch (_error) {
            signals = null;
        }
        const hasChat = ctx.chatHistory.some((m) => m?.role === 'user');
        if ((!signals || signals.isEmpty) && !hasChat && ctx.topicNotes.length === 0) {
            return { generated: null, exampleReason: '还没有这个话题的学习记录。先聊几句或做几道题，再打开就会按你的情况来写。' };
        }
        ui?.showToastNotification?.('正在根据你的学习记录生成…', 'info');
        const { data, error } = await runStudyArtifactGeneration(kind, { ...ctx, signals }, {
            generate: (payload) => chatAPI.generateStudyArtifact(payload),
            agentId: ctx.agentId,
            topicId: ctx.topicId,
        });
        if (!data) {
            return { generated: null, exampleReason: `这次没能生成（${error}），先给你看通用示例。` };
        }
        studyArtifactCache.set(cacheKey, { fingerprint, data });
        return { generated: data, exampleReason: '' };
    }

    async function openMindMapCanvas() {
        if (studyArtifactInFlight.has(STUDY_ARTIFACT_KIND.MIND_MAP)) return;
        studyArtifactInFlight.add(STUDY_ARTIFACT_KIND.MIND_MAP);
        try {
            const ctx = readStudyArtifactContext();
            const { generated, exampleReason } = await generateStudyArtifactContent(STUDY_ARTIFACT_KIND.MIND_MAP, ctx);
            let concepts = [];
            try {
                if (typeof chatAPI?.dshGetFsrsDashboard === 'function') {
                    const dash = unwrapDshIpc(await chatAPI.dshGetFsrsDashboard({ subject: ctx.subjectName })) || {};
                    concepts = Array.isArray(dash.concepts) ? dash.concepts : [];
                }
            } catch (_err) {
                concepts = [];
            }
            const artifact = createMindMapArtifact({
                subjectName: ctx.subjectName,
                topicTitle: ctx.topicTitle,
                chatHistory: ctx.chatHistory,
                topicNotes: ctx.topicNotes,
                sourceDocs: ctx.sourceDocs,
                concepts,
                generated,
                exampleReason,
                onOpenSourceDoc: (docId) => {
                    if (docId) {
                        void readerController?.openReaderDocument?.(docId);
                    }
                },
            });
            artifactCanvasController?.registerCustomArtifact?.(artifact);
            artifactCanvasController?.openArtifact?.(artifact, { wide: true });
        } finally {
            studyArtifactInFlight.delete(STUDY_ARTIFACT_KIND.MIND_MAP);
        }
    }

    async function openAudioOverviewCanvas() {
        if (studyArtifactInFlight.has(STUDY_ARTIFACT_KIND.AUDIO_OVERVIEW)) return;
        studyArtifactInFlight.add(STUDY_ARTIFACT_KIND.AUDIO_OVERVIEW);
        try {
            const ctx = readStudyArtifactContext();
            const { generated, exampleReason } = await generateStudyArtifactContent(STUDY_ARTIFACT_KIND.AUDIO_OVERVIEW, ctx);
            const artifact = createAudioOverviewArtifact({
                subjectName: ctx.subjectName,
                topicTitle: ctx.topicTitle,
                chatHistory: ctx.chatHistory,
                topicNotes: ctx.topicNotes,
                sourceDocs: ctx.sourceDocs,
                generated,
                exampleReason,
                windowObj: window,
            });
            artifactCanvasController?.registerCustomArtifact?.(artifact);
            artifactCanvasController?.openArtifact?.(artifact, { wide: true });
        } finally {
            studyArtifactInFlight.delete(STUDY_ARTIFACT_KIND.AUDIO_OVERVIEW);
        }
    }

    async function openExamBriefingCanvas() {
        if (studyArtifactInFlight.has(STUDY_ARTIFACT_KIND.EXAM_BRIEFING)) return;
        studyArtifactInFlight.add(STUDY_ARTIFACT_KIND.EXAM_BRIEFING);
        try {
            const ctx = readStudyArtifactContext();
            const { generated, exampleReason } = await generateStudyArtifactContent(STUDY_ARTIFACT_KIND.EXAM_BRIEFING, ctx);
            const artifact = createExamBriefingArtifact({
                subjectName: ctx.subjectName,
                topicTitle: ctx.topicTitle,
                chatHistory: ctx.chatHistory,
                topicNotes: ctx.topicNotes,
                sourceDocs: ctx.sourceDocs,
                generated,
                exampleReason,
                getMarkedInstance: () => markedInstance,
            });
            artifactCanvasController?.registerCustomArtifact?.(artifact);
            artifactCanvasController?.openArtifact?.(artifact, { wide: true });
        } finally {
            studyArtifactInFlight.delete(STUDY_ARTIFACT_KIND.EXAM_BRIEFING);
        }
    }

    async function openFeynmanCoachCanvas() {
        if (studyArtifactInFlight.has(STUDY_ARTIFACT_KIND.FEYNMAN)) return;
        studyArtifactInFlight.add(STUDY_ARTIFACT_KIND.FEYNMAN);
        try {
            const ctx = readStudyArtifactContext();
            const { generated, exampleReason } = await generateStudyArtifactContent(STUDY_ARTIFACT_KIND.FEYNMAN, ctx);
            const artifact = createFeynmanCoachArtifact({
                subjectName: ctx.subjectName,
                topicTitle: ctx.topicTitle,
                chatHistory: ctx.chatHistory,
                topicNotes: ctx.topicNotes,
                generated,
                exampleReason,
            });
            artifactCanvasController?.registerCustomArtifact?.(artifact);
            artifactCanvasController?.openArtifact?.(artifact, { wide: true });
        } finally {
            studyArtifactInFlight.delete(STUDY_ARTIFACT_KIND.FEYNMAN);
        }
    }

    const studioMoreBtn = document.getElementById('v3StudioMoreToolsBtn');
    const studioMoreDrawer = document.getElementById('v3StudioMoreToolsDrawer');
    studioMoreBtn?.addEventListener('click', () => {
        if (!studioMoreDrawer) return;
        const willOpen = studioMoreDrawer.classList.contains('hidden');
        studioMoreDrawer.classList.toggle('hidden', !willOpen);
        studioMoreBtn.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
    });

    document.getElementById('openCompanionStudioBtn')?.addEventListener('click', () => {
        openStudyCompanion('');
    });
    document.addEventListener('unistudy:open-companion', (event) => {
        openStudyCompanion(event.detail?.presetId || '');
    });
    document.getElementById('openMindMapStudioBtn')?.addEventListener('click', () => {
        void openMindMapCanvas();
    });
    document.addEventListener('unistudy:open-mindmap', () => {
        void openMindMapCanvas();
    });
    document.getElementById('openAudioOverviewStudioBtn')?.addEventListener('click', () => {
        void openAudioOverviewCanvas();
    });
    document.getElementById('openFeynmanStudioBtn')?.addEventListener('click', () => {
        void openFeynmanCoachCanvas();
    });
    document.getElementById('openSelfTestStudioBtn')?.addEventListener('click', () => {
        const session = getSessionSlice();
        const subject = String(
            session.currentSelectedItem?.config?.name
            || session.currentSelectedItem?.name
            || ''
        ).trim();
        document.dispatchEvent(new CustomEvent('unistudy:open-selftest', {
            detail: { subject, args: '' },
        }));
    });
    document.getElementById('composerPrivacyToggleBtn')?.addEventListener('click', () => {
        document.dispatchEvent(new CustomEvent('unistudy:toggle-privacy'));
    });
    function openStudyWhiteboardCanvas() {
        const session = getSessionSlice();
        const subjectName = String(
            session.currentSelectedItem?.config?.name
            || session.currentSelectedItem?.name
            || '当前学科'
        ).trim();
        const topicTitle = String(
            workspaceController?.getCurrentTopicDisplayName?.()
            || '草稿白板'
        ).trim();
        const artifact = createStudyWhiteboardArtifact({
            subjectName,
            topicTitle,
            agentId: session.currentSelectedItem?.id || '',
            topicId: session.currentTopicId || '',
            windowObj: window,
            ui,
            onAttachWhiteboardImage: async (pngFile) => {
                if (!pngFile) return;
                await composerController?.addFiles?.([pngFile], 'drop');
            },
            onFillComposer: (promptText) => {
                if (!promptText || !el.messageInput) return;
                el.messageInput.value = promptText;
                el.messageInput.dispatchEvent(new Event('input', { bubbles: true }));
                ui?.autoResizeTextarea?.(el.messageInput);
                el.messageInput.focus();
            },
        });
        artifactCanvasController?.registerCustomArtifact?.(artifact);
        artifactCanvasController?.openArtifact?.(artifact, { wide: true });
    }

    document.getElementById('openEduSkillsStudioBtn')?.addEventListener('click', () => {
        void eduSkillsController?.open?.('skills');
    });
    document.getElementById('subjectSettingsEduSkillsBtn')?.addEventListener('click', () => {
        window.__unistudyCloseSubjectSettingsPanel?.();
        void eduSkillsController?.open?.('skills');
    });
    document.addEventListener('unistudy:open-edu-skills', () => {
        void eduSkillsController?.open?.('skills');
    });
    document.getElementById('exportSessionHandoutStudioBtn')?.addEventListener('click', () => {
        void exportCurrentSessionHandout();
    });
    function openEssayGraderCanvas(initialModeId = '') {
        const ctx = readStudyArtifactContext();
        const artifact = createEssayGradingArtifact({
            subjectName: ctx.subjectName,
            initialModeId: String(initialModeId || ''),
            windowObj: window,
            onGradeWithModel: async ({ prompt }) => {
                if (typeof chatAPI?.generateStudyArtifact !== 'function') return '';
                const res = await chatAPI.generateStudyArtifact({
                    kind: 'essayGrading',
                    prompt,
                    agentId: ctx.agentId,
                    topicId: ctx.topicId,
                });
                return res?.success && res?.content ? String(res.content) : '';
            },
            onSaveNote: async ({ title, contentMarkdown }) => {
                if (!ctx.agentId || !ctx.topicId || typeof chatAPI?.saveTopicNote !== 'function') {
                    ui?.showToastNotification?.('请先选择一个学习课题后再存为笔记。', 'warning');
                    return false;
                }
                const saved = await chatAPI.saveTopicNote(ctx.agentId, ctx.topicId, {
                    title,
                    contentMarkdown,
                    kind: 'note',
                }).catch(() => null);
                if (saved?.success) {
                    await notesController?.refreshNotesData?.();
                    return true;
                }
                return false;
            },
        });
        artifactCanvasController?.registerCustomArtifact?.(artifact);
        artifactCanvasController?.openArtifact?.(artifact, { wide: true });
    }

    document.getElementById('openWhiteboardStudioBtn')?.addEventListener('click', () => {
        openStudyWhiteboardCanvas();
    });
    document.getElementById('openEssayGraderStudioBtn')?.addEventListener('click', () => {
        openEssayGraderCanvas();
    });
    document.addEventListener('unistudy:open-essay', (event) => {
        openEssayGraderCanvas(event?.detail?.modeId || '');
    });

    function syncPrivacyModeUi() {
        const active = window.__unistudyPrivacyMode === true;
        document.body.classList.toggle('is-privacy-mode', active);
        const privacyToggleBtn = document.getElementById('composerPrivacyToggleBtn');
        if (privacyToggleBtn) {
            privacyToggleBtn.classList.toggle('is-active', active);
            privacyToggleBtn.setAttribute('aria-pressed', active ? 'true' : 'false');
        }
        void cognitiveMemoryCenter?.refresh?.();
        const banner = document.getElementById('dshPrivacyBanner');
        if (!banner) return;
        if (!active) {
            banner.classList.add('hidden');
            banner.innerHTML = '';
            return;
        }
        banner.classList.remove('hidden');
        banner.innerHTML = `
            <span class="dsh-privacy-dock__icon material-symbols-outlined" aria-hidden="true">visibility_off</span>
            <span class="dsh-privacy-dock__text">无痕模式已开启 · 本轮对话暂停读取和写入学习记忆</span>
            <button type="button" class="dsh-privacy-dock__exit" id="dshExitPrivacyModeBtn">退出无痕</button>
        `;
        window?.unistudyLucideIcons?.render?.(banner);
        banner.querySelector('#dshExitPrivacyModeBtn')?.addEventListener('click', () => {
            window.__unistudyPrivacyMode = false;
            syncPrivacyModeUi();
            ui?.showToastNotification?.('已退出无痕模式，恢复个性化记忆伴学。', 'info');
        });
    }

    document.addEventListener('unistudy:toggle-privacy', (event) => {
        const explicit = event?.detail?.enabled;
        window.__unistudyPrivacyMode = typeof explicit === 'boolean'
            ? explicit
            : !Boolean(window.__unistudyPrivacyMode);
        syncPrivacyModeUi();
        ui?.showToastNotification?.(
            window.__unistudyPrivacyMode
                ? '已开启无痕模式：本轮对话不读取也不写入学习记忆。'
                : '已关闭无痕模式，恢复个性化记忆伴学。',
            'info',
        );
    });
    document.addEventListener('unistudy:fill-composer-draft', (event) => {
        const text = String(event?.detail?.text || '').trim();
        if (!text || !el.messageInput) return;
        el.messageInput.value = text;
        el.messageInput.dispatchEvent(new Event('input', { bubbles: true }));
        ui?.autoResizeTextarea?.(el.messageInput);
        el.messageInput.focus();
    });
    document.addEventListener('unistudy:open-audio-overview', () => {
        void openAudioOverviewCanvas();
    });
    document.getElementById('openExamBriefingStudioBtn')?.addEventListener('click', () => {
        void openExamBriefingCanvas();
    });
    document.addEventListener('unistudy:open-exam-briefing', () => {
        void openExamBriefingCanvas();
    });
    document.addEventListener('unistudy:open-feynman', () => {
        void openFeynmanCoachCanvas();
    });
    const selectionActionBar = createSelectionActionBarController({
        windowObj: window,
        documentObj: document,
        ui,
        onAskUnico: (promptText) => {
            if (!el.messageInput) return;
            el.messageInput.value = promptText;
            el.messageInput.focus();
            el.messageInput.dispatchEvent(new Event('input', { bubbles: true }));
        },
        onCreateFsrsCard: async (card) => {
            await recordFsrsCard({ ...card, reviewCardId: '' }, { defaultTitle: '划词复习卡', source: 'capture' });
        },
    });
    selectionActionBar.bindEvents();
    // Declarative pedagogical card action buttons (<button data-unistudy-prompt="...">):
    // fill the draft safely without inline onclick or auto-sending behind the learner's back.
    el.chatMessages?.addEventListener('click', (event) => {
        const promptBtn = event.target?.closest?.('[data-unistudy-prompt]');
        if (!promptBtn || !el.messageInput) return;
        const promptText = String(promptBtn.getAttribute('data-unistudy-prompt') || '').trim();
        if (!promptText) return;
        el.messageInput.value = promptText;
        el.messageInput.focus();
        el.messageInput.dispatchEvent(new Event('input', { bubbles: true }));
    });
    // Inline chat Quest cards: answers only fill the draft (never auto-send);
    // recall ratings go to the shared DSH FSRS queue.
    document.addEventListener(INLINE_QUEST_DRAFT_EVENT, (event) => {
        const text = event.detail?.text;
        if (!text || !el.messageInput) return;
        // Pretest cards collect one line each so the learner sends all results at once.
        el.messageInput.value = event.detail?.pretestLine
            ? mergePretestDraft(el.messageInput.value, event.detail.pretestLine)
            : text;
        recordLearningEvent(learningEventFromQuestDraft(event.detail));
        el.messageInput.focus();
        el.messageInput.dispatchEvent(new Event('input', { bubbles: true }));
    });
    document.addEventListener(LEARNING_EVENT, (event) => recordLearningEvent(event.detail));
    // The latest inline card write, so the pretest summary counts after it lands.
    let lastInlineFsrsRecord = Promise.resolve();
    // 这次会话里前测存下的卡，用来在小结里说「其中前测 k 题」。
    const pretestRecordedCardIds = new Set();
    document.addEventListener(INLINE_QUEST_FSRS_EVENT, async (event) => {
        const card = event.detail?.card;
        if (!card?.front) return;
        const pending = (async () => recordFsrsCard(card, { defaultTitle: '对话回忆卡', allowedCardIds: getPlannedCardIds() }))();
        lastInlineFsrsRecord = pending.catch(() => {});
        try {
            const saved = await pending;
            const savedId = unwrapDshIpc(saved)?.card?.id;
            if (card.source === 'pretest' && savedId) pretestRecordedCardIds.add(savedId);
        } catch (_err) {
            // Non-blocking FSRS sync
        }
    });
    document.addEventListener('click', (event) => {
        const btn = event.target?.closest?.('[data-onboarding-action]');
        if (!btn || btn.disabled) return;
        handleOnboardingAction(btn);
    });
    document.addEventListener('keydown', (event) => {
        if (event.key !== 'Enter' || !event.target?.matches?.('[data-onboarding-topic]')) return;
        event.preventDefault();
        event.target.closest('[data-onboarding-flow]')?.querySelector('[data-onboarding-action="diagnose"]')?.click();
    });
    document.addEventListener(PRETEST_COMPLETE_EVENT, async (event) => {
        const summaryEl = event.detail?.summaryEl;
        offerOnboardingToday(summaryEl);
        if (!summaryEl || typeof chatAPI?.dshGetFsrsDashboard !== 'function') {
            fillPretestTomorrow(summaryEl, '做完了，把结果发给老师吧。');
            return;
        }
        await lastInlineFsrsRecord;
        try {
            const dashboard = unwrapDshIpc(await chatAPI.dshGetFsrsDashboard({ excludeDemo: true })) || {};
            const allCards = dashboard.allCards || [];
            fillPretestTomorrow(summaryEl, buildTomorrowLine(
                countDueByTomorrow(allCards),
                countPretestDueByTomorrow(allCards, pretestRecordedCardIds),
            ));
        } catch (_err) {
            fillPretestTomorrow(summaryEl, '做完了，把结果发给老师吧。');
        }
    });
    const inlineLabTelemetry = createLabTelemetryThrottle({
        send: (payload) => {
            void chatAPI.dshRecordLabTelemetry?.(payload)?.catch?.(() => {});
        },
    });
    document.addEventListener(INLINE_LAB_TELEMETRY_EVENT, (event) => {
        const state = event.detail?.state;
        if (!state?.labKind) return;
        const session = getSessionSlice();
        inlineLabTelemetry.push(state.labKind, {
            agentId: session.currentSelectedItem?.id || '',
            topicId: session.currentTopicId || '',
            cardId: `inline_lab:${state.labKind}`,
            state,
        });
    });
    document.getElementById('v3GroundingScopePill')?.addEventListener('click', () => {
        if (artifactCanvasController?.isOpen?.()) {
            artifactCanvasController.closeArtifact();
        }
        if (isRightPanelCollapsed()) {
            setRightPanelCollapsed(false);
            syncRightPanelCollapsedUi(false);
        }
        setLeftSidebarMode('source-list');
        setRightVaultTab('library');
    });
}

function reportRendererFatalError(payload = {}) {
    const reporter = window.chatAPI?.reportRendererFatalError || window.electronAPI?.reportRendererFatalError;
    if (typeof reporter !== 'function') {
        return;
    }

    Promise.resolve(reporter(payload)).catch((error) => {
        console.error('[UniStudyRenderer] failed to report fatal error:', error);
    });
}

function installRendererFatalErrorReporting() {
    window.addEventListener('error', (event) => {
        const error = event.error;
        reportRendererFatalError({
            phase: 'window-error',
            message: error?.message || event.message || 'Unknown window error',
            stack: error?.stack || '',
            source: [event.filename, event.lineno, event.colno].filter(Boolean).join(':'),
        });
    });

    window.addEventListener('unhandledrejection', (event) => {
        const reason = event.reason;
        reportRendererFatalError({
            phase: 'unhandledrejection',
            message: reason?.message || String(reason || 'Unhandled promise rejection'),
            stack: reason?.stack || '',
            source: 'window.unhandledrejection',
        });
    });
}

function installInputModalityTracking() {
    const root = document.documentElement;
    if (!root) return;
    root.dataset.inputModality = 'pointer';
    window.addEventListener('pointerdown', () => {
        if (root.dataset.inputModality !== 'pointer') {
            root.dataset.inputModality = 'pointer';
        }
    }, true);
    window.addEventListener('keydown', (event) => {
        if (event.metaKey || event.ctrlKey || event.altKey) return;
        if (event.key === 'Tab' || event.key.startsWith('Arrow') || event.key === 'Enter' || event.key === ' ') {
            if (root.dataset.inputModality !== 'keyboard') {
                root.dataset.inputModality = 'keyboard';
            }
        }
    }, true);
}

setAppBootLoading(true);
installInputModalityTracking();
installRendererFatalErrorReporting();

bootstrap()
    .catch((error) => {
        console.error('[UniStudyRenderer] bootstrap failed:', error);
        reportRendererFatalError({
            phase: 'bootstrap',
            message: error?.message || 'Renderer bootstrap failed',
            stack: error?.stack || '',
            source: 'bootstrap()',
        });
        ui?.showToastNotification?.(error.message || 'Bootstrap failed', 'error', 5000);
    })
    .finally(() => {
        setAppBootLoading(false);
        syncMobileWorkspaceLayout();
        void dshLearningController?.refreshHomeBannerAndStatus?.();
    });
