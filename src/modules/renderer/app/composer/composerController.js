import { getReaderLocatorLabel } from '../reader/readerUtils.js';
import {
    buildAttachmentTransferPayload,
    buildKnowledgeBaseQuery,
    buildSelectionContextTemporaryMessages,
    normalizeAttachmentList,
    normalizeStoredAttachment,
    resolveComposerAvailabilityState,
    resolveComposerSendAction,
} from './composerUtils.js';
import { pickUnlockQuestion } from './studyModeModel.js';
import { showRequestErrorGuide } from './requestErrorGuide.js';
import { needsClipboardFallback, pickScreenshotImage, screenshotDraft } from './screenshotQuestion.js';

function escapeHtml(text) {
    return String(text || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function inferImageMimeTypeFromName(fileName = '') {
    const normalized = String(fileName || '').trim().toLowerCase();
    if (normalized.endsWith('.png')) return 'image/png';
    if (normalized.endsWith('.jpg') || normalized.endsWith('.jpeg')) return 'image/jpeg';
    if (normalized.endsWith('.gif')) return 'image/gif';
    if (normalized.endsWith('.webp')) return 'image/webp';
    if (normalized.endsWith('.bmp')) return 'image/bmp';
    if (normalized.endsWith('.svg')) return 'image/svg+xml';
    return 'image/png';
}

function isEmoticonAttachment(attachment = {}) {
    const renderPath = typeof attachment?.renderPath === 'string' ? attachment.renderPath.trim() : '';
    if (!renderPath) {
        return false;
    }

    return attachment?.attachmentKind === 'emoticon'
        || Boolean(attachment?.emoticonId)
        || Boolean(attachment?.emoticonCategory)
        || attachment?.source === 'bundled';
}

function buildEmoticonMarkup(renderPath = '', width = 80) {
    const normalizedPath = String(renderPath || '').trim();
    if (!normalizedPath) {
        return '';
    }

    return `<img src="${normalizedPath}" width="${width}">`;
}

function extractTextFromResponseCandidate(candidate) {
    if (typeof candidate === 'string') {
        return candidate;
    }

    if (Array.isArray(candidate)) {
        return candidate
            .map((part) => extractTextFromResponseCandidate(part?.text ?? part?.content ?? part))
            .filter(Boolean)
            .join('');
    }

    if (candidate && typeof candidate === 'object') {
        if (typeof candidate.text === 'string') {
            return candidate.text;
        }
        if (typeof candidate.content === 'string') {
            return candidate.content;
        }
        if (Array.isArray(candidate.content)) {
            return extractTextFromResponseCandidate(candidate.content);
        }
    }

    return '';
}

function extractReasoningContentFromResponseMessage(message = {}) {
    const candidates = [
        message?.reasoning_content,
        message?.reasoning,
    ];

    for (const candidate of candidates) {
        const text = extractTextFromResponseCandidate(candidate);
        if (text) {
            return text;
        }
    }

    return '';
}

function normalizeAgentModelOverride(rawModel, globalDefaultModel = '') {
    return String(rawModel || '').trim();
}

function getReasoningContentForRequest(message = {}) {
    return typeof message?.reasoning_content === 'string' && message.reasoning_content.trim()
        ? message.reasoning_content
        : undefined;
}

const PLACEHOLDER_TOPIC_BASE_NAME = '新对话';

const CHAT_MODEL_MODE_META = Object.freeze({
    fast: {
        label: '快速',
        icon: 'bolt',
        purpose: 'chat',
    },
    thinking: {
        label: '思考',
        icon: 'psychology',
        purpose: 'thinkingChat',
    },
});

function normalizeChatModelMode(value) {
    return value === 'thinking' ? 'thinking' : 'fast';
}

function normalizeTopicName(name = '') {
    return String(name || '')
        .replace(/\s+/g, ' ')
        .trim();
}

function isPlaceholderTopicName(name = '') {
    const normalized = normalizeTopicName(name);
    if (!normalized) {
        return false;
    }

    return new RegExp(`^${PLACEHOLDER_TOPIC_BASE_NAME}(?:\\s+\\d+)?$`).test(normalized);
}

function createComposerController(deps = {}) {
    const store = deps.store;
    const el = deps.el;
    const chatAPI = deps.chatAPI;
    const ui = deps.ui;
    const windowObj = deps.windowObj || window;
    const documentObj = deps.documentObj || document;
    const interruptRequest = deps.interruptRequest || (async () => ({ success: false, error: 'Interrupt unavailable' }));
    const messageRendererApi = deps.messageRendererApi;
    const createId = deps.createId || ((prefix) => `${prefix}_${Date.now()}`);
    const getCurrentTopic = deps.getCurrentTopic || (() => null);
    const loadTopics = deps.loadTopics || (async () => {});
    const loadAgents = deps.loadAgents || (async () => {});
    const buildTopicContext = deps.buildTopicContext || (() => ({}));
    const persistHistory = deps.persistHistory || (async () => {});
    const resolveLivePrompt = deps.resolveLivePrompt || (async () => '');
    const autoResizeTextarea = deps.autoResizeTextarea || (() => {});
    let screenshotBusy = false;
    const decorateChatMessages = deps.decorateChatMessages || (() => {});
    const generateFollowUpsForAssistantMessage = deps.generateFollowUpsForAssistantMessage || (async () => []);
    const updateCurrentChatHistory = deps.updateCurrentChatHistory || (() => []);
    const getCurrentSelectedItem = deps.getCurrentSelectedItem || (() => store.getState().session.currentSelectedItem);
    const getCurrentTopicId = deps.getCurrentTopicId || (() => store.getState().session.currentTopicId);
    const getCurrentChatHistory = deps.getCurrentChatHistory || (() => store.getState().session.currentChatHistory);
    const getGlobalSettings = deps.getGlobalSettings || (() => store.getState().settings.settings);
    const onUserQuestionRequest = deps.onUserQuestionRequest || null;
    const onTodoUpdate = deps.onTodoUpdate || null;
    const onPlanModeUpdate = deps.onPlanModeUpdate || null;
    const onTurnComplete = deps.onTurnComplete || null;
    const openSettingsModal = deps.openSettingsModal || null;
    const getDueReviewCount = deps.getDueReviewCount || null;
    const onOfflineReview = deps.onOfflineReview || null;

    // 没配模型、密钥失效、超时、断网时，在出错的回复下面给出中文引导和「去设置」。
    function showErrorGuide(messageId, error, { timedOut = false } = {}) {
        try {
            showRequestErrorGuide({
                container: el.chatMessages || documentObj.getElementById?.('chatMessages') || documentObj.body,
                messageId,
                error,
                timedOut,
                offline: windowObj?.navigator?.onLine === false,
                documentObj,
                getDueReviewCount,
                onOfflineReview,
                onOpenSettings: openSettingsModal ? (trigger) => openSettingsModal('services', trigger) : null,
            });
        } catch (_error) {
            // 引导卡只是辅助，出问题时保留原来的提示条即可。
        }
    }
    const buildStudyModeTemporaryMessages = deps.buildStudyModeTemporaryMessages || (() => []);
    const defaultSendButtonHtml = deps.defaultSendButtonHtml ?? (el.sendMessageBtn?.innerHTML || '');
    const interruptSendButtonHtml = deps.interruptSendButtonHtml || `
    <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="none" aria-hidden="true">
        <rect x="4" y="4" width="16" height="16" rx="3" fill="currentColor"></rect>
    </svg>
`;

    function getComposerSlice() {
        return store.getState().composer;
    }

    function patchComposer(patch) {
        return store.patchState('composer', (current, rootState) => ({
            ...current,
            ...(typeof patch === 'function' ? patch(current, rootState) : patch),
        }));
    }

    const state = {};
    Object.defineProperties(state, {
        pendingAttachments: {
            get: () => getComposerSlice().pendingAttachments,
            set: (value) => patchComposer({ pendingAttachments: value }),
        },
        pendingSelectionContextRefs: {
            get: () => getComposerSlice().pendingSelectionContextRefs,
            set: (value) => patchComposer({ pendingSelectionContextRefs: value }),
        },
        activeRequestId: {
            get: () => getComposerSlice().activeRequestId,
            set: (value) => patchComposer({ activeRequestId: value }),
        },
        chatModelMode: {
            get: () => normalizeChatModelMode(getComposerSlice().chatModelMode),
            set: (value) => patchComposer({ chatModelMode: normalizeChatModelMode(value) }),
        },
        currentSelectedItem: {
            get: () => getCurrentSelectedItem() || { id: null, name: null, avatarUrl: null, config: null },
        },
        currentTopicId: {
            get: () => getCurrentTopicId(),
        },
        currentChatHistory: {
            get: () => {
                const history = getCurrentChatHistory();
                return Array.isArray(history) ? history : [];
            },
        },
        settings: {
            get: () => getGlobalSettings() || {},
        },
    });

    const preparingRequestIds = new Set();
    const locallyCancelledBeforeSendRequestIds = new Set();
    const continuingPrefixByRequestId = new Map();
    const continuingSeededRequestIds = new Set();
    let selectedChatModelId = '';

    function listAvailableChatModels() {
        const providers = Array.isArray(state.settings?.modelService?.providers)
            ? state.settings.modelService.providers
            : [];
        const seen = new Set();
        const models = [];
        for (const provider of providers) {
            if (!provider || provider.enabled === false) continue;
            const list = Array.isArray(provider.models) ? provider.models : [];
            for (const item of list) {
                const id = String(item?.id || '').trim();
                if (!id || seen.has(id)) continue;
                const isChat = item?.capabilities?.chat === true || item?.group === 'chat';
                if (!isChat) continue;
                seen.add(id);
                const shortName = String(item?.name || id).split('/').pop() || id;
                models.push({
                    id,
                    shortName,
                    providerName: String(provider.name || '').trim(),
                    reasoning: item?.capabilities?.reasoning === true,
                    vision: item?.capabilities?.vision === true,
                });
            }
        }
        return models;
    }

    function formatShortModelLabel(modelId = '') {
        const clean = String(modelId || '').trim();
        if (!clean) return '';
        const tail = clean.split('/').pop() || clean;
        return tail.length > 22 ? `${tail.slice(0, 21)}…` : tail;
    }

    function forceScrollToLatestMessage() {
        if (typeof ui?.scrollToBottom === 'function') {
            ui.scrollToBottom({ force: true });
        }
    }

    function refreshAttachmentPreview() {
        ui.updateAttachmentPreview(state.pendingAttachments, el.attachmentPreviewArea);
    }

    function syncComposerAvailability() {
        const availability = resolveComposerAvailabilityState({
            hasAgentId: Boolean(state.currentSelectedItem.id),
            hasTopicId: Boolean(state.currentTopicId),
            activeRequestId: state.activeRequestId,
        });

        el.messageInput.disabled = availability.disableInput;
        el.attachFileBtn.disabled = availability.disableAttachments;
        if (el.screenshotAskBtn) {
            el.screenshotAskBtn.disabled = availability.disableAttachments || screenshotBusy;
        }
        el.emoticonTriggerBtn.disabled = availability.disableEmoticons;
        el.composerQuickNewTopicBtn.disabled = availability.disableQuickNewTopic;
        el.sendMessageBtn.disabled = availability.disableSend;
        if (el.chatModelModeBtn) {
            el.chatModelModeBtn.disabled = availability.disableInput;
        }

        if (availability.shouldClearDragOver) {
            el.chatInputCard?.classList.remove('drag-over');
        }

        return availability;
    }

    function isChatModelModeMenuOpen() {
        return Boolean(el.chatModelModeMenu && !el.chatModelModeMenu.classList.contains('hidden'));
    }

    function closeChatModelModeMenu() {
        el.chatModelModeMenu?.classList.add('hidden');
        el.chatModelModeBtn?.setAttribute('aria-expanded', 'false');
    }

    function renderChatModelModeControl() {
        const mode = state.chatModelMode;
        const meta = CHAT_MODEL_MODE_META[mode] || CHAT_MODEL_MODE_META.fast;
        const hasConcreteOverride = Boolean(selectedChatModelId);
        if (el.chatModelModeLabel) {
            el.chatModelModeLabel.textContent = hasConcreteOverride
                ? formatShortModelLabel(selectedChatModelId)
                : meta.label;
        }
        const icon = el.chatModelModeBtn?.querySelector('.material-symbols-outlined');
        if (icon) {
            icon.textContent = meta.icon;
        }
        el.chatModelModeBtn?.setAttribute(
            'title',
            hasConcreteOverride ? `当前指定模型：${selectedChatModelId}` : `当前：${meta.label}`
        );

        // Update mode radio items
        el.chatModelModeMenu?.querySelectorAll('[data-chat-model-mode]').forEach((item) => {
            const itemMode = normalizeChatModelMode(item.dataset.chatModelMode);
            const active = !hasConcreteOverride && itemMode === mode;
            item.classList.toggle('chat-model-mode__item--active', active);
            item.setAttribute('aria-checked', active ? 'true' : 'false');
        });

        // Dynamically populate configured concrete Chat models section if available
        if (el.chatModelModeMenu) {
            let modelSection = el.chatModelModeMenu.querySelector('.chat-model-mode__models-section');
            const models = listAvailableChatModels();
            if (models.length > 0) {
                if (!modelSection) {
                    modelSection = documentObj.createElement('div');
                    modelSection.className = 'chat-model-mode__models-section';
                    el.chatModelModeMenu.appendChild(modelSection);
                }
                modelSection.innerHTML = `
                    <div class="chat-model-mode__divider"></div>
                    <div class="chat-model-mode__group-label">直接切换模型</div>
                    <div class="chat-model-mode__models-list">
                        ${models.map((m) => {
                            const active = selectedChatModelId === m.id;
                            const tags = [
                                m.reasoning ? '<em class="chat-model-mode__tag">思考</em>' : '',
                                m.vision ? '<em class="chat-model-mode__tag">视觉</em>' : '',
                            ].filter(Boolean).join('');
                            return `
                                <button class="chat-model-mode__item chat-model-mode__item--model ${active ? 'chat-model-mode__item--active' : ''}"
                                    type="button" role="menuitemradio" aria-checked="${active ? 'true' : 'false'}"
                                    data-chat-model-id="${escapeHtml(m.id)}"
                                    data-chat-model-reasoning="${m.reasoning ? '1' : '0'}"
                                    title="${escapeHtml(m.id)}">
                                    <span class="chat-model-mode__model-copy">
                                        <strong>${escapeHtml(m.shortName)}</strong>
                                        ${tags ? `<span class="chat-model-mode__tags">${tags}</span>` : ''}
                                    </span>
                                    <span class="material-symbols-outlined chat-model-mode__check" aria-hidden="true">check</span>
                                </button>
                            `;
                        }).join('')}
                    </div>
                `;
                windowObj?.UniStudyIcons?.sync?.(modelSection);
            } else if (modelSection) {
                modelSection.remove();
            }
        }
    }

    function setChatModelMode(mode) {
        selectedChatModelId = '';
        state.chatModelMode = mode;
        renderChatModelModeControl();
        closeChatModelModeMenu();
        el.messageInput?.focus?.();
    }

    function setChatModelOverride(modelId, isReasoning = false) {
        selectedChatModelId = String(modelId || '').trim();
        if (selectedChatModelId && isReasoning) {
            state.chatModelMode = 'thinking';
        }
        renderChatModelModeControl();
        closeChatModelModeMenu();
        el.messageInput?.focus?.();
    }

    function toggleChatModelModeMenu() {
        if (!el.chatModelModeMenu || !el.chatModelModeBtn || el.chatModelModeBtn.disabled) {
            return;
        }
        const nextOpen = !isChatModelModeMenuOpen();
        if (nextOpen) {
            renderChatModelModeControl();
        }
        el.chatModelModeMenu.classList.toggle('hidden', !nextOpen);
        el.chatModelModeBtn.setAttribute('aria-expanded', nextOpen ? 'true' : 'false');
    }

    function clearPendingSelectionContext() {
        state.pendingSelectionContextRefs = [];
        renderSelectionContextPreview();
    }

    function injectSelection(selection) {
        state.pendingSelectionContextRefs = selection ? [{ ...selection }] : [];
        renderSelectionContextPreview();
    }

    function renderSelectionContextPreview() {
        if (!el.selectionContextPreview) {
            return;
        }

        const current = state.pendingSelectionContextRefs[0] || null;
        if (!current) {
            el.selectionContextPreview.innerHTML = '';
            el.selectionContextPreview.classList.add('hidden');
            return;
        }

        el.selectionContextPreview.classList.remove('hidden');
        el.selectionContextPreview.innerHTML = `
        <div>
            <strong>本轮已注入 1 段资料上下文</strong>
            <div>${escapeHtml(current.documentName || '未知文档')} · ${escapeHtml(getReaderLocatorLabel(current))}</div>
            <div>${escapeHtml(current.selectionText || current.snippet || '')}</div>
        </div>
        <button type="button" class="ghost-button icon-text-btn" data-selection-context-action="clear">
            <span class="material-symbols-outlined">close</span> 清空
        </button>
    `;

        el.selectionContextPreview.querySelector('[data-selection-context-action="clear"]')
            ?.addEventListener('click', () => clearPendingSelectionContext());
    }

    function summarizeAttachmentErrors(results) {
        const failures = results.filter((item) => item?.error);
        if (failures.length === 0) {
            return;
        }

        const names = failures.map((item) => item.name || '未命名文件').join(', ');
        ui.showToastNotification(`部分附件导入失败：${names}`, 'warning', 4500);
    }

    function appendStoredAttachments(attachments) {
        const normalized = normalizeAttachmentList(attachments);
        if (normalized.length === 0) {
            return;
        }

        state.pendingAttachments = [...state.pendingAttachments, ...normalized];
        refreshAttachmentPreview();
    }

    async function addEmoticonAttachment(emoticon = {}) {
        const previewSrc = typeof emoticon?.url === 'string' ? emoticon.url.trim() : '';
        if (!previewSrc) {
            return { success: false, error: '表情资源地址无效。' };
        }

        const fileName = typeof emoticon?.filename === 'string' && emoticon.filename.trim()
            ? emoticon.filename.trim()
            : `${String(emoticon?.name || 'emoticon').trim() || 'emoticon'}.png`;
        const attachment = normalizeStoredAttachment({
            id: `emoticon_attachment_${String(emoticon?.id || Date.now())}_${Date.now()}`,
            name: fileName,
            originalName: fileName,
            type: inferImageMimeTypeFromName(fileName),
            src: previewSrc,
            internalPath: previewSrc.startsWith('file://') ? previewSrc : '',
            attachmentKind: 'emoticon',
            renderPath: typeof emoticon?.renderPath === 'string' ? emoticon.renderPath : '',
            emoticonId: typeof emoticon?.id === 'string' ? emoticon.id : '',
            emoticonCategory: typeof emoticon?.category === 'string' ? emoticon.category : '',
            source: typeof emoticon?.source === 'string' ? emoticon.source : 'emoticon',
        });

        if (!attachment) {
            return { success: false, error: '表情附件创建失败。' };
        }

        appendStoredAttachments([attachment]);
        el.messageInput?.focus?.();

        return {
            success: true,
            attachment,
        };
    }

    function resetState(options = {}) {
        const {
            clearAttachments = true,
            clearSelectionContext = true,
            syncAvailability = true,
        } = options;

        if (clearAttachments) {
            state.pendingAttachments = [];
            refreshAttachmentPreview();
        }

        if (clearSelectionContext) {
            state.pendingSelectionContextRefs = [];
            renderSelectionContextPreview();
        }

        if (syncAvailability) {
            syncComposerAvailability();
        }
    }

    function getComposerContext() {
        if (!state.currentSelectedItem.id || !state.currentTopicId) {
            ui.showToastNotification('请先选择一个智能体和话题。', 'warning');
            return null;
        }

        return {
            agentId: state.currentSelectedItem.id,
            topicId: state.currentTopicId,
        };
    }

    async function getNativePathForFile(file) {
        if (!file) {
            return '';
        }

        if (typeof file.path === 'string' && file.path.trim()) {
            return file.path.trim();
        }

        if (typeof windowObj.electronPath?.getPathForFile === 'function') {
            const nativePath = await windowObj.electronPath.getPathForFile(file);
            if (typeof nativePath === 'string' && nativePath.trim()) {
                return nativePath.trim();
            }
        }

        return '';
    }

    async function fileToTransferPayload(file, index = 0) {
        const nativePath = await getNativePathForFile(file);
        const buffer = nativePath ? null : new Uint8Array(await file.arrayBuffer());
        return buildAttachmentTransferPayload({
            fileName: file?.name,
            fileType: file?.type,
            nativePath,
            buffer,
            index,
        });
    }

    async function addFiles(filesOrList, source = 'drop') {
        const context = getComposerContext();
        if (!context) {
            return;
        }

        if (source === 'picker') {
            const result = await chatAPI.selectFilesToSend(context.agentId, context.topicId);
            if (!result?.success) {
                if (result?.error) {
                    ui.showToastNotification(`添加附件失败：${result.error}`, 'error');
                }
                return;
            }

            const attachments = Array.isArray(result.attachments)
                ? result.attachments.filter((item) => !item?.error)
                : [];
            appendStoredAttachments(attachments);
            summarizeAttachmentErrors(Array.isArray(result.attachments) ? result.attachments : []);
            return;
        }

        const files = Array.from(filesOrList || []);
        if (files.length === 0) {
            return;
        }

        const payload = await Promise.all(files.map((file, index) => fileToTransferPayload(file, index)));
        const result = await chatAPI.handleFileDrop(context.agentId, context.topicId, payload);
        const entries = Array.isArray(result) ? result : [];
        const attachments = entries
            .filter((item) => item?.success && item.attachment)
            .map((item) => item.attachment);

        appendStoredAttachments(attachments);
        summarizeAttachmentErrors(entries);
    }

    // "截图提问": box the question on screen, attach it, and draft a guided ask.
    async function askWithScreenshot() {
        const context = getComposerContext();
        if (!context || screenshotBusy) {
            return;
        }
        screenshotBusy = true;
        if (el.screenshotAskBtn) el.screenshotAskBtn.disabled = true;
        try {
            let snip = null;
            if (typeof chatAPI.captureScreenRegion === 'function') {
                ui.showToastNotification('框选题目所在的区域，截好后会自动加进来。', 'info', 3000);
                snip = await chatAPI.captureScreenRegion();
            }
            const clip = needsClipboardFallback(snip) && typeof chatAPI.readImageFromClipboard === 'function'
                ? await chatAPI.readImageFromClipboard()
                : null;
            const picked = pickScreenshotImage(snip, clip);
            if (!picked.image) {
                ui.showToastNotification(picked.message, 'warning', 4500);
                return;
            }
            const result = await chatAPI.handleFilePaste(context.agentId, context.topicId, {
                type: 'base64',
                data: picked.image.data,
                extension: picked.image.extension,
            });
            if (!result?.success || !result.attachment) {
                ui.showToastNotification(`截图没能加进来：${result?.error || '请再试一次'}`, 'error');
                return;
            }
            appendStoredAttachments([result.attachment]);
            const draft = screenshotDraft(el.messageInput?.value);
            if (draft && el.messageInput) {
                el.messageInput.value = draft;
                autoResizeTextarea(el.messageInput);
            }
            el.messageInput?.focus?.();
        } catch (error) {
            ui.showToastNotification(`截图提问失败：${error?.message || error}`, 'error');
        } finally {
            screenshotBusy = false;
            syncComposerAvailability();
        }
    }

    function materializeAttachments() {
        return normalizeAttachmentList(state.pendingAttachments);
    }

    async function buildApiMessages(options = {}) {
        const temporarySystemMessages = Array.isArray(options.temporarySystemMessages)
            ? options.temporarySystemMessages.filter((item) => item && item.content)
            : [];
        const history = Array.isArray(options.historyOverride)
            ? options.historyOverride
            : state.currentChatHistory;
        const agentId = typeof options.agentIdOverride === 'string' && options.agentIdOverride
            ? options.agentIdOverride
            : state.currentSelectedItem.id;
        const activePrompt = await chatAPI.getActiveSystemPrompt(agentId).catch(() => ({ success: false, systemPrompt: '' }));
        const livePrompt = await resolveLivePrompt();
        const systemPrompt = livePrompt || (activePrompt?.success ? activePrompt.systemPrompt : '');
        const messages = [];
        const mergedTemporarySystemContent = temporarySystemMessages
            .map((item) => (typeof item?.content === 'string' ? item.content.trim() : ''))
            .filter(Boolean)
            .join('\n\n')
            .trim();
        const mergedSystemContent = [systemPrompt, mergedTemporarySystemContent]
            .map((item) => String(item || '').trim())
            .filter(Boolean)
            .join('\n\n')
            .trim();

        if (mergedSystemContent) {
            messages.push({ role: 'system', content: mergedSystemContent });
        }

        for (const message of history.filter((item) => !item.isThinking)) {
            if (message.role !== 'user') {
                const messageForApi = { role: message.role, content: message.content, name: message.name };
                const reasoningContent = getReasoningContentForRequest(message);
                if (reasoningContent) {
                    messageForApi.reasoning_content = reasoningContent;
                }
                messages.push(messageForApi);
                continue;
            }

            if (!Array.isArray(message.attachments) || message.attachments.length === 0) {
                messages.push({ role: 'user', content: message.content });
                continue;
            }

            const parts = [];
            if (message.content?.trim()) {
                parts.push({ type: 'text', text: message.content });
            }

            for (const attachment of normalizeAttachmentList(message.attachments)) {
                if (isEmoticonAttachment(attachment)) {
                    const emoticonMarkup = buildEmoticonMarkup(attachment.renderPath, 80);
                    if (emoticonMarkup) {
                        parts.push({ type: 'text', text: emoticonMarkup });
                        continue;
                    }
                }

                if (attachment.type?.startsWith('image/')) {
                    const fileResult = await chatAPI.getFileAsBase64(attachment.internalPath || attachment.src).catch(() => null);
                    const base64Frames = Array.isArray(fileResult?.base64Frames) ? fileResult.base64Frames : [];

                    if (base64Frames.length > 0) {
                        base64Frames.forEach((frame) => {
                            parts.push({ type: 'image_url', image_url: { url: `data:image/jpeg;base64,${frame}` } });
                        });
                        continue;
                    }

                    if (attachment.src?.startsWith('data:')) {
                        parts.push({ type: 'image_url', image_url: { url: attachment.src } });
                        continue;
                    }

                    parts.push({ type: 'text', text: `Image attachment: ${attachment.name}` });
                    continue;
                }

                if (Array.isArray(attachment.imageFrames) && attachment.imageFrames.length > 0) {
                    attachment.imageFrames.forEach((frame) => {
                        parts.push({ type: 'image_url', image_url: { url: `data:image/jpeg;base64,${frame}` } });
                    });
                    if (attachment.extractedText) {
                        parts.push({ type: 'text', text: `Attachment: ${attachment.name}\n${attachment.extractedText}` });
                    }
                } else if (attachment.extractedText) {
                    parts.push({ type: 'text', text: `Attachment: ${attachment.name}\n${attachment.extractedText}` });
                } else {
                    parts.push({ type: 'text', text: `Attachment reference: ${attachment.name}` });
                }
            }

            messages.push({ role: 'user', content: parts.length === 1 && parts[0].type === 'text' ? parts[0].text : parts });
        }

        return messages;
    }

    async function buildKnowledgeBaseRetrieval(userMessage, topicOverride = null) {
        const currentTopic = topicOverride || getCurrentTopic();
        const kbId = currentTopic?.knowledgeBaseId;
        const query = buildKnowledgeBaseQuery(userMessage);

        if (!kbId || !query) {
            return {
                refs: [],
                temporarySystemMessages: [],
            };
        }

        const result = await chatAPI.retrieveKnowledgeBaseContext({
            kbId,
            query,
            ...(Array.isArray(currentTopic?.selectedKnowledgeBaseDocumentIds)
                ? { documentIds: currentTopic.selectedKnowledgeBaseDocumentIds }
                : {}),
        }).catch((error) => ({
            success: false,
            error: error.message,
            refs: [],
            contextText: '',
        }));

        if (!result?.success) {
            ui.showToastNotification(`跳过 Source 检索：${result?.error || '未知错误'}`, 'warning', 4500);
            return {
                refs: [],
                temporarySystemMessages: [],
            };
        }

        return {
            refs: Array.isArray(result.refs) ? result.refs : [],
            temporarySystemMessages: result.contextText
                ? [{ role: 'system', content: result.contextText }]
                : [],
        };
    }

    function updateSendButtonState() {
        const interrupting = Boolean(state.activeRequestId);
        el.sendMessageBtn.dataset.mode = interrupting ? 'interrupt' : 'send';
        el.sendMessageBtn.classList.toggle('interrupt-mode', interrupting);
        el.sendMessageBtn.innerHTML = interrupting ? interruptSendButtonHtml : defaultSendButtonHtml;
        el.sendMessageBtn.title = interrupting ? '中止回复' : '发送消息';
        syncComposerAvailability();
    }

    function setActiveRequestId(requestId = null) {
        state.activeRequestId = requestId || null;
        updateSendButtonState();
    }

    function isPreparingRequest(requestId = '') {
        return Boolean(requestId && preparingRequestIds.has(requestId));
    }

    function markPreparedRequestCancelled(requestId = '') {
        if (requestId && preparingRequestIds.has(requestId)) {
            locallyCancelledBeforeSendRequestIds.add(requestId);
            return true;
        }
        return false;
    }

    function clearPreparedRequestState(requestId = '') {
        if (!requestId) return;
        preparingRequestIds.delete(requestId);
        locallyCancelledBeforeSendRequestIds.delete(requestId);
    }

    function finishPreparedRequestIfCancelled(requestId = '') {
        if (!requestId || !locallyCancelledBeforeSendRequestIds.has(requestId)) {
            return false;
        }

        clearPreparedRequestState(requestId);
        if (state.activeRequestId === requestId) {
            setActiveRequestId(null);
        }
        return true;
    }

    function patchCurrentHistoryMessage(messageId, updater) {
        let nextMessage = null;
        updateCurrentChatHistory((history = []) => history.map((item) => {
            if (item?.id !== messageId) {
                return item;
            }

            nextMessage = updater({ ...item });
            return nextMessage;
        }));
        return nextMessage;
    }

    function isCurrentViewContext(context = {}) {
        return context?.agentId === state.currentSelectedItem.id
            && context?.topicId === state.currentTopicId;
    }

    function buildTurnContextSnapshot(topic = null) {
        return {
            selectedItem: {
                ...state.currentSelectedItem,
                config: state.currentSelectedItem?.config ? { ...state.currentSelectedItem.config } : null,
            },
            topicId: state.currentTopicId,
            topicName: topic?.name || getCurrentTopic()?.name || '',
            settings: { ...state.settings },
        };
    }

    function buildRequestContext(snapshot, extra = {}) {
        const studyLogPolicy = snapshot?.settings?.studyLogPolicy || {};
        const shouldUseStudyToolLoop = studyLogPolicy.enabled !== false;

        return {
            agentId: snapshot?.selectedItem?.id || '',
            topicId: snapshot?.topicId || '',
            agentName: snapshot?.selectedItem?.name || '',
            avatarUrl: snapshot?.selectedItem?.avatarUrl || '',
            avatarColor: snapshot?.selectedItem?.config?.avatarCalculatedColor || null,
            source: 'main-chat',
            executionMode: shouldUseStudyToolLoop ? 'tool-orchestrated' : 'direct-stream',
            ...extra,
        };
    }

    function selectVisibleConversationMessages(history = []) {
        return (Array.isArray(history) ? history : [])
            .filter((message) => (
                message
                && (message.role === 'user' || message.role === 'assistant')
                && message.isThinking !== true
            ));
    }

    function buildBackgroundTasksForTurn(topic = null, historySnapshot = []) {
        if (state.settings.enableTopicTitleGeneration === false) {
            return {};
        }

        if (!isPlaceholderTopicName(topic?.name)) {
            return {};
        }

        const visibleMessages = selectVisibleConversationMessages(historySnapshot);
        if (
            visibleMessages.length !== 1
            || visibleMessages[0]?.role !== 'user'
            || !String(visibleMessages[0]?.content || '').trim()
        ) {
            return {};
        }

        return {
            topicTitle: {
                enabled: true,
                expectedTopicName: normalizeTopicName(topic.name),
            },
        };
    }

    function triggerPostReplyTasks({
        agentId = '',
        topicId = '',
        messageId = '',
        model = '',
        historySnapshot = null,
    }) {
        const tasks = [
            generateFollowUpsForAssistantMessage({
                agentId,
                topicId,
                messageId,
                model,
                historySnapshot,
            }),
        ];

        void Promise.allSettled(tasks);
    }

    function applyAssistantResponseMetadata(messageId, payload = {}) {
        if (!messageId) {
            return;
        }

        const unresolvedTokens = Array.isArray(payload?.promptVariableResolution?.unresolvedTokens)
            ? payload.promptVariableResolution.unresolvedTokens
            : [];
        if (unresolvedTokens.length > 0) {
            ui.showToastNotification(
                `提示词变量未解析：${unresolvedTokens.join(', ')}`,
                'warning',
                5000
            );
        }

        if (payload?.streamingStarted !== true && payload?.fallbackMeta?.used === true) {
            const fallbackModelLabel = payload?.fallbackMeta?.fallback?.modelId || '备用模型';
            ui.showToastNotification(`主模型请求失败，已自动切换到备用模型：${fallbackModelLabel}`, 'warning', 4200);
        }

        patchCurrentHistoryMessage(messageId, (entry) => ({
            ...entry,
            toolEvents: Array.isArray(payload?.toolEvents) ? payload.toolEvents : (entry.toolEvents || []),
            studyMemoryRefs: Array.isArray(payload?.studyMemoryRefs) ? payload.studyMemoryRefs : (entry.studyMemoryRefs || []),
            ...(payload?.studyMemoryTrace ? { studyMemoryTrace: payload.studyMemoryTrace } : {}),
            ...(payload?.fallbackMeta ? { fallbackMeta: payload.fallbackMeta } : {}),
            ...(extractReasoningContentFromResponseMessage(payload?.response?.choices?.[0]?.message || payload?.response?.message || {})
                ? {
                    reasoning_content: extractReasoningContentFromResponseMessage(
                        payload?.response?.choices?.[0]?.message || payload?.response?.message || {}
                    ),
                }
                : {}),
        }));
    }

    async function submitTurn({
        text,
        attachments = [],
        selectionContextRefs = [],
        clearComposerDraft = false,
        topicOverride = null,
    }) {
        const trimmedText = String(text || '').trim();
        const requestTopic = topicOverride || getCurrentTopic();
        const requestContext = buildTurnContextSnapshot(requestTopic);
        if (!requestContext.selectedItem.id || !requestContext.topicId) {
            ui.showToastNotification('请先选择一个智能体和话题。', 'warning');
            return;
        }

        const userMessage = {
            id: createId('user'),
            role: 'user',
            content: trimmedText,
            timestamp: Date.now(),
            attachments: normalizeAttachmentList(attachments),
            selectionContextRefs: Array.isArray(selectionContextRefs)
                ? selectionContextRefs.map((item) => ({ ...item }))
                : [],
        };

        updateCurrentChatHistory((history = []) => [...history, userMessage]);
        await messageRendererApi.renderMessage(userMessage, false, true);
        forceScrollToLatestMessage();
        decorateChatMessages();

        if (clearComposerDraft) {
            el.messageInput.value = '';
            autoResizeTextarea(el.messageInput);
            resetState({
                clearAttachments: true,
                clearSelectionContext: true,
                syncAvailability: false,
            });
        }

        const assistantMessage = {
            id: createId('assistant'),
            role: 'assistant',
            name: requestContext.selectedItem.name,
            agentId: requestContext.selectedItem.id,
            avatarUrl: requestContext.selectedItem.avatarUrl,
            avatarColor: requestContext.selectedItem.config?.avatarCalculatedColor || null,
            content: 'Thinking',
            timestamp: Date.now(),
            isThinking: true,
            topicId: requestContext.topicId,
            toolEvents: [],
            studyMemoryRefs: [],
        };

        updateCurrentChatHistory((history = []) => [...history, assistantMessage]);
        preparingRequestIds.add(assistantMessage.id);
        setActiveRequestId(assistantMessage.id);
        await messageRendererApi.startStreamingMessage(assistantMessage);
        forceScrollToLatestMessage();
        decorateChatMessages();

        const chatMode = state.chatModelMode;
        const modeMeta = CHAT_MODEL_MODE_META[chatMode] || CHAT_MODEL_MODE_META.fast;
        const agentModel = normalizeAgentModelOverride(
            requestContext.selectedItem.config?.model,
            requestContext.settings?.defaultModel
        );
        const concreteModelOverride = selectedChatModelId ? String(selectedChatModelId).trim() : '';
        const modelConfig = {
            purpose: modeMeta.purpose,
            ...(concreteModelOverride ? { model: concreteModelOverride } : {}),
            ...(agentModel ? { fallbackModel: agentModel } : {}),
            stream: requestContext.selectedItem.config?.streamOutput !== false,
        };

        const studyModeState = {
            enabled: getComposerSlice()?.studyModeEnabled === true,
            level: getComposerSlice()?.studyModeLevel === 'strict' ? 'strict' : 'gentle',
            // During /focus replies stay short; during a closed-book test no answers are given.
            focus: getComposerSlice()?.focusActive === true,
            exam: getComposerSlice()?.examActive === true,
        };
        // "看完整解析" applies to this one turn only. It is taken now so a second
        // send cannot reuse it, handed back if the request fails or is stopped,
        // and logged (with a redo card for tomorrow) only once the reply starts.
        let unlockPending = false;
        if (studyModeState.enabled && !studyModeState.exam && getComposerSlice()?.studyModeUnlockNext === true) {
            studyModeState.unlocked = true;
            unlockPending = true;
            patchComposer({ studyModeUnlockNext: false });
        }
        const unlockQuestion = unlockPending
            ? pickUnlockQuestion(state.currentChatHistory.filter((m) => m?.id !== userMessage.id), trimmedText)
            : '';
        const restoreUnlock = () => {
            if (!unlockPending) return;
            unlockPending = false;
            patchComposer({ studyModeUnlockNext: true });
        };
        const recordUnlock = () => {
            if (!unlockPending) return;
            unlockPending = false;
            try {
                Promise.resolve(chatAPI?.dshRecordLearningEvent?.({
                    type: 'study.unlock',
                    agentId: requestContext.selectedItem.id,
                    topicId: requestContext.topicId,
                    subject: String(requestContext.selectedItem.name || '').slice(0, 40),
                    question: unlockQuestion.slice(0, 2000),
                })).catch(() => {});
            } catch (_error) { /* logging must not block the reply */ }
        };
        const stoppedBeforeSend = () => {
            if (!finishPreparedRequestIfCancelled(assistantMessage.id)) return false;
            restoreUnlock();
            return true;
        };
        const requestPayloadContext = buildRequestContext(requestContext, {
            topicName: requestContext.topicName,
            lastUserMessageId: userMessage.id,
            assistantMessageId: assistantMessage.id,
            model: concreteModelOverride || agentModel,
            chatModelMode: chatMode,
            modelPurpose: modelConfig.purpose,
            ...(windowObj?.__unistudyPrivacyMode === true ? { privacyMode: true } : {}),
            ...(studyModeState.enabled ? { studyMode: studyModeState } : {}),
        });
        let retrieval = { refs: [], temporarySystemMessages: [] };
        let response = null;

        try {
            await persistHistory();
            if (stoppedBeforeSend()) {
                return;
            }

            retrieval = await buildKnowledgeBaseRetrieval(userMessage, requestTopic);
            if (stoppedBeforeSend()) {
                return;
            }

            const selectionRefsForCitation = userMessage.selectionContextRefs.map((ref) => ({
                ...ref,
                score: null,
                sourceType: 'reader-selection',
                snippet: ref.selectionText || ref.snippet || '',
            }));
            const combinedRefs = [...selectionRefsForCitation, ...retrieval.refs];
            if (combinedRefs.length > 0) {
                assistantMessage.kbContextRefs = combinedRefs;
                patchCurrentHistoryMessage(assistantMessage.id, (entry) => ({
                    ...entry,
                    kbContextRefs: combinedRefs,
                }));
            }

            await persistHistory();
            if (stoppedBeforeSend()) {
                return;
            }

            const historyForRequest = state.currentChatHistory
                .filter((message) => message?.id !== assistantMessage.id);
            const apiMessages = await buildApiMessages({
                agentIdOverride: requestContext.selectedItem.id,
                historyOverride: historyForRequest,
                temporarySystemMessages: [
                    ...buildSelectionContextTemporaryMessages(userMessage.selectionContextRefs, getReaderLocatorLabel),
                    ...retrieval.temporarySystemMessages,
                    ...buildStudyModeTemporaryMessages(studyModeState),
                ],
            });
            const backgroundTasks = buildBackgroundTasksForTurn(requestTopic, historyForRequest);
            if (stoppedBeforeSend()) {
                return;
            }

            preparingRequestIds.delete(assistantMessage.id);
            response = await chatAPI.sendChatRequest({
                requestId: assistantMessage.id,
                endpoint: requestContext.settings.chatEndpoint,
                apiKey: requestContext.settings.chatApiKey,
                executionMode: requestPayloadContext.executionMode,
                messages: apiMessages,
                modelConfig,
                context: requestPayloadContext,
                backgroundTasks,
            });
        } catch (error) {
            restoreUnlock();
            const wasPreparing = isPreparingRequest(assistantMessage.id);
            const wasCancelled = locallyCancelledBeforeSendRequestIds.has(assistantMessage.id);
            clearPreparedRequestState(assistantMessage.id);
            if (state.activeRequestId === assistantMessage.id) {
                setActiveRequestId(null);
            }
            if (wasCancelled) {
                return;
            }
            if (wasPreparing) {
                const errorMessage = error?.message || String(error || '请求准备失败');
                await messageRendererApi.finalizeStreamedMessage(assistantMessage.id, 'error', requestPayloadContext, {
                    error: errorMessage,
                });
                decorateChatMessages();
                await persistHistory();
                showErrorGuide(assistantMessage.id, errorMessage);
                ui.showToastNotification(`请求准备失败：${errorMessage}`, 'error');
                return;
            }
            throw error;
        }

        if (response?.error) {
            restoreUnlock();
            await messageRendererApi.finalizeStreamedMessage(assistantMessage.id, 'error', requestPayloadContext, {
                error: response.error,
                fallbackMeta: response?.fallbackMeta || null,
            });
            state.activeRequestId = null;
            updateSendButtonState();
            showErrorGuide(assistantMessage.id, response.error);
            ui.showToastNotification(`请求失败：${response.error}`, 'error');
            return;
        }
        recordUnlock();

        applyAssistantResponseMetadata(assistantMessage.id, response);
        await persistHistory();

        if (!modelConfig.stream && response?.response) {
            const responseMessage = response.response?.choices?.[0]?.message || response.response?.message || {};
            const content = extractTextFromResponseCandidate(responseMessage?.content);
            const reasoningContent = extractReasoningContentFromResponseMessage(responseMessage);
            patchCurrentHistoryMessage(assistantMessage.id, (entry) => ({
                ...entry,
                isThinking: false,
                content,
                ...(reasoningContent ? { reasoning_content: reasoningContent } : {}),
            }));
            await persistHistory();
            await messageRendererApi.finalizeStreamedMessage(assistantMessage.id, 'completed', requestPayloadContext, {
                fullResponse: content,
                reasoningContent,
                fallbackMeta: response?.fallbackMeta || null,
            });
            decorateChatMessages();
            state.activeRequestId = null;
            updateSendButtonState();
            onTurnComplete?.({ contextMetrics: response?.contextMetrics || null });
            triggerPostReplyTasks({
                agentId: requestContext.selectedItem.id,
                topicId: requestContext.topicId,
                messageId: assistantMessage.id,
                model: modelConfig.model,
                historySnapshot: isCurrentViewContext(requestPayloadContext) ? state.currentChatHistory : null,
            });
        }
    }

    async function sendMessage(prefillText) {
        if (typeof prefillText === 'string') {
            el.messageInput.value = prefillText;
            autoResizeTextarea(el.messageInput);
        }

        return handleSend();
    }

    async function sendFollowUp(prompt) {
        if (state.activeRequestId) {
            return;
        }

        const text = String(prompt || '').trim();
        if (!text) {
            return;
        }

        return submitTurn({
            text,
            attachments: [],
            selectionContextRefs: [],
            clearComposerDraft: false,
        });
    }

    async function handleSend() {
        const sendAction = resolveComposerSendAction({
            hasAgentId: Boolean(state.currentSelectedItem.id),
            hasTopicId: Boolean(state.currentTopicId),
            activeRequestId: state.activeRequestId,
            text: el.messageInput.value,
            pendingAttachmentCount: state.pendingAttachments.length,
        });

        if (sendAction.kind === 'interrupt') {
            const requestId = state.activeRequestId;
            if (markPreparedRequestCancelled(requestId)) {
                await messageRendererApi.finalizeStreamedMessage(requestId, 'cancelled_by_user', buildTopicContext(), {
                    fullResponse: '已取消',
                });
                decorateChatMessages();
                if (state.activeRequestId === requestId) {
                    setActiveRequestId(null);
                }
                await persistHistory();
                return;
            }

            const result = await interruptRequest(requestId);
            if (!result?.success) {
                await messageRendererApi.finalizeStreamedMessage(requestId, 'error', buildTopicContext(), {
                    error: result?.error || 'Interrupt failed',
                });
                ui.showToastNotification(result?.error || '中断失败', 'error');
                state.activeRequestId = null;
                updateSendButtonState();
            } else if (result.warning) {
                ui.showToastNotification(result.warning, 'warning');
            }
            return;
        }

        if (sendAction.kind === 'blocked') {
            ui.showToastNotification('请先选择一个智能体和话题。', 'warning');
            return;
        }

        if (sendAction.kind === 'noop') {
            return;
        }

        const text = el.messageInput.value.trim();
        const attachments = materializeAttachments();
        const selectionContextRefsForTurn = Array.isArray(state.pendingSelectionContextRefs)
            ? state.pendingSelectionContextRefs.map((item) => ({ ...item }))
            : [];

        return submitTurn({
            text,
            attachments,
            selectionContextRefs: selectionContextRefsForTurn,
            clearComposerDraft: true,
        });
    }

    async function handleStreamEvent(eventData) {
        const {
            type,
            requestId,
            context,
            chunk,
            error,
            partialResponse,
            accumulatedResponse,
            fullResponse,
            finishReason,
            interrupted,
            reasoning_content,
            dshToolEvents,
            studyMemoryRefs,
            studyMemoryTrace,
            timedOut,
            fallbackMeta,
        } = eventData || {};

        if (!requestId) {
            return;
        }

        if (type === 'tool_status') {
            messageRendererApi.appendToolStatusEvent?.(requestId, eventData, context);
            return;
        }

        if (type === 'user_question_request') {
            onUserQuestionRequest?.(eventData);
            return;
        }

        if (type === 'todo_update') {
            onTodoUpdate?.(eventData);
            return;
        }

        if (type === 'plan_mode_update') {
            onPlanModeUpdate?.(eventData);
            return;
        }

        if (type === 'silence-warning') {
            const silentSeconds = Math.max(1, Number(eventData?.silentSeconds || 90));
            ui.showToastNotification(
                `模型已静默等待约 ${silentSeconds} 秒，仍在连接输出中；如长时间无响应可点击停止按钮。`,
                'warning',
                5000,
            );
            return;
        }

        if (type === 'data') {
            if (continuingPrefixByRequestId.has(requestId) && !continuingSeededRequestIds.has(requestId)) {
                continuingSeededRequestIds.add(requestId);
                const prefix = continuingPrefixByRequestId.get(requestId) || '';
                if (prefix) {
                    messageRendererApi.appendStreamChunk(requestId, `${prefix}\n`, context);
                }
            }
            messageRendererApi.appendStreamChunk(requestId, chunk, context);
            return;
        }

        if (type === 'end') {
            const continuePrefix = continuingPrefixByRequestId.get(requestId) || '';
            continuingPrefixByRequestId.delete(requestId);
            continuingSeededRequestIds.delete(requestId);
            const mergedFullResponse = continuePrefix
                ? `${continuePrefix}\n${String(fullResponse || '')}`.trim()
                : fullResponse;
            const resolvedFinishReason = finishReason || (timedOut ? 'timed_out' : interrupted ? 'cancelled_by_user' : 'completed');
            await messageRendererApi.finalizeStreamedMessage(requestId, resolvedFinishReason, context, {
                fullResponse: mergedFullResponse,
                reasoningContent: typeof reasoning_content === 'string' ? reasoning_content : '',
                dshToolEvents: Array.isArray(dshToolEvents) ? dshToolEvents : [],
                studyMemoryRefs: Array.isArray(studyMemoryRefs) ? studyMemoryRefs : [],
                studyMemoryTrace: studyMemoryTrace && typeof studyMemoryTrace === 'object' ? studyMemoryTrace : null,
                error: error || (timedOut ? '等待回复超时了。' : ''),
                fallbackMeta: fallbackMeta || null,
            });
            decorateChatMessages();
            state.activeRequestId = null;
            updateSendButtonState();
            await persistHistory();
            onTurnComplete?.(eventData);
            if (fallbackMeta?.used === true) {
                const fallbackModelLabel = fallbackMeta?.fallback?.modelId || '备用模型';
                ui.showToastNotification(`主模型请求失败，已自动切换到备用模型：${fallbackModelLabel}`, 'warning', 4200);
            }
            if (!error && !timedOut && !interrupted && resolvedFinishReason === 'completed') {
                triggerPostReplyTasks({
                    agentId: context?.agentId || '',
                    topicId: context?.topicId || '',
                    messageId: requestId,
                    model: context?.model || '',
                    historySnapshot: isCurrentViewContext(context) ? state.currentChatHistory : null,
                });
            }
            await loadTopics();
            await loadAgents();
            return;
        }

        if (type === 'error') {
            const recoveredPartial = String(partialResponse || fullResponse || accumulatedResponse || '').trim();
            const errorLabel = error || (timedOut ? '响应超时' : '网络连接意外断开');
            const finalRecoveredText = recoveredPartial
                ? (recoveredPartial.includes('流式响应中断')
                    ? recoveredPartial
                    : `${recoveredPartial}\n\n> **流式响应中断**：${errorLabel}。已保留已接收的部分内容。`)
                : '';
            await messageRendererApi.finalizeStreamedMessage(requestId, 'error', context, {
                fullResponse: finalRecoveredText,
                reasoningContent: typeof reasoning_content === 'string' ? reasoning_content : '',
                dshToolEvents: Array.isArray(dshToolEvents) ? dshToolEvents : [],
                error,
                fallbackMeta: fallbackMeta || null,
            });
            decorateChatMessages();
            state.activeRequestId = null;
            updateSendButtonState();
            await persistHistory();
            onTurnComplete?.(eventData);
            showErrorGuide(requestId, errorLabel, { timedOut: Boolean(timedOut) });
            ui.showToastNotification(
                recoveredPartial ? `${errorLabel}（已保留部分内容）` : (error || '流式输出错误'),
                timedOut || recoveredPartial ? 'warning' : 'error',
            );
        }
    }

    async function continueInterruptedMessage(messageId) {
        if (!messageId || state.activeRequestId) {
            if (state.activeRequestId) {
                ui.showToastNotification('当前已有回复正在生成，请稍候。', 'info');
            }
            return;
        }
        const history = Array.isArray(state.currentChatHistory) ? state.currentChatHistory : [];
        const msgIdx = history.findIndex((m) => m && m.id === messageId && m.role === 'assistant');
        if (msgIdx < 0) return;

        const targetMsg = history[msgIdx];
        const existingPrefix = String(targetMsg.content || '').trim();
        if (!existingPrefix) return;

        const requestContext = buildTurnContextSnapshot(getCurrentTopic());
        if (!requestContext?.selectedItem?.id || !requestContext?.topicId) {
            ui.showToastNotification('请先选择一个学科和课题后再继续生成。', 'warning');
            return;
        }

        const chatMode = state.chatModelMode;
        const modeMeta = CHAT_MODEL_MODE_META[chatMode] || CHAT_MODEL_MODE_META.fast;
        const agentModel = normalizeAgentModelOverride(
            requestContext.selectedItem.config?.model,
            requestContext.settings?.defaultModel
        );
        const concreteModelOverride = selectedChatModelId ? String(selectedChatModelId).trim() : '';
        const modelConfig = {
            purpose: modeMeta.purpose,
            ...(concreteModelOverride ? { model: concreteModelOverride } : {}),
            ...(agentModel ? { fallbackModel: agentModel } : {}),
            stream: requestContext.selectedItem.config?.streamOutput !== false,
        };

        continuingPrefixByRequestId.set(messageId, existingPrefix);
        continuingSeededRequestIds.delete(messageId);
        setActiveRequestId(messageId);
        updateSendButtonState();

        patchCurrentHistoryMessage(messageId, (entry) => ({
            ...entry,
            isThinking: true,
            finishReason: '',
        }));

        const historyUpToTarget = history.slice(0, msgIdx + 1);
        const apiMessages = await buildApiMessages({
            agentIdOverride: requestContext.selectedItem.id,
            historyOverride: historyUpToTarget,
            temporarySystemMessages: [{
                role: 'system',
                content: '你的上一条回复在中途被中断或截断。请紧接上一条助手回复的末尾原地无缝续写剩余内容，不要重复已输出的文字，不要输出多余致歉或过渡寒暄。',
            }],
        });

        const requestPayloadContext = buildRequestContext(requestContext, {
            topicName: requestContext.topicName,
            assistantMessageId: messageId,
            model: concreteModelOverride || agentModel,
            chatModelMode: chatMode,
            modelPurpose: modelConfig.purpose,
            inPlaceContinue: true,
            ...(windowObj?.__unistudyPrivacyMode === true ? { privacyMode: true } : {}),
        });

        ui.showToastNotification('正在原地无缝续写剩余回答…', 'info');
        const response = await chatAPI.sendChatRequest({
            requestId: messageId,
            endpoint: requestContext.settings.chatEndpoint,
            apiKey: requestContext.settings.chatApiKey,
            executionMode: requestPayloadContext.executionMode,
            messages: apiMessages,
            modelConfig,
            context: requestPayloadContext,
        }).catch((err) => ({ error: err?.message || String(err) }));

        if (response?.error) {
            continuingPrefixByRequestId.delete(messageId);
            continuingSeededRequestIds.delete(messageId);
            await messageRendererApi.finalizeStreamedMessage(messageId, 'error', requestPayloadContext, {
                fullResponse: existingPrefix,
                error: response.error,
            });
            setActiveRequestId(null);
            updateSendButtonState();
            ui.showToastNotification(`继续生成失败：${response.error}`, 'error');
            return;
        }

        if (!modelConfig.stream && response?.response) {
            const responseMessage = response.response?.choices?.[0]?.message || response.response?.message || {};
            const delta = extractTextFromResponseCandidate(responseMessage?.content);
            const merged = `${existingPrefix}\n${delta}`.trim();
            continuingPrefixByRequestId.delete(messageId);
            continuingSeededRequestIds.delete(messageId);
            patchCurrentHistoryMessage(messageId, (entry) => ({
                ...entry,
                isThinking: false,
                content: merged,
                finishReason: 'completed',
            }));
            await persistHistory();
            await messageRendererApi.finalizeStreamedMessage(messageId, 'completed', requestPayloadContext, {
                fullResponse: merged,
            });
            decorateChatMessages();
            setActiveRequestId(null);
            updateSendButtonState();
        }
    }

    function bindEvents() {
        documentObj.addEventListener('unistudy:continue-interrupted-message', (event) => {
            const msgId = String(event?.detail?.messageId || '').trim();
            if (msgId) {
                void continueInterruptedMessage(msgId);
            }
        });
        el.attachFileBtn?.addEventListener('click', async () => {
            await addFiles([], 'picker');
        });

        el.screenshotAskBtn?.addEventListener('click', () => {
            void askWithScreenshot();
        });

        el.messageInput?.addEventListener('keydown', async (event) => {
            if (event.defaultPrevented || event.isComposing) {
                return;
            }

            if (event.key === 'Enter' && !event.shiftKey) {
                event.preventDefault();
                await handleSend();
            }
        });

        el.sendMessageBtn?.addEventListener('click', () => {
            void handleSend();
        });

        el.emoticonTriggerBtn?.addEventListener('click', () => {
            if (el.emoticonTriggerBtn.disabled || !windowObj.emoticonManager) {
                return;
            }

            windowObj.emoticonManager.togglePanel(el.emoticonTriggerBtn, el.messageInput);
        });

        el.chatModelModeBtn?.addEventListener('click', (event) => {
            event.stopPropagation();
            toggleChatModelModeMenu();
        });

        el.chatModelModeMenu?.addEventListener('click', (event) => {
            const modelBtn = event.target.closest('[data-chat-model-id]');
            if (modelBtn) {
                event.stopPropagation();
                setChatModelOverride(
                    modelBtn.dataset.chatModelId,
                    modelBtn.dataset.chatModelReasoning === '1'
                );
                return;
            }
            const button = event.target.closest('[data-chat-model-mode]');
            if (!button) {
                return;
            }
            event.stopPropagation();
            setChatModelMode(button.dataset.chatModelMode);
        });

        documentObj.addEventListener('click', (event) => {
            if (!isChatModelModeMenuOpen()) {
                return;
            }
            if (el.chatModelModeRoot?.contains(event.target)) {
                return;
            }
            closeChatModelModeMenu();
        });

        documentObj.addEventListener('keydown', (event) => {
            if (event.key === 'Escape') {
                closeChatModelModeMenu();
            }
        });

        renderChatModelModeControl();
    }

    return {
        addFiles,
        addEmoticonAttachment,
        appendStoredAttachments,
        bindEvents,
        buildApiMessages,
        buildKnowledgeBaseRetrieval,
        clearPendingSelectionContext,
        getNativePathForFile,
        handleSend,
        handleStreamEvent,
        injectSelection,
        refreshAttachmentPreview,
        renderSelectionContextPreview,
        resetState,
        sendMessage,
        sendFollowUp,
        setChatModelMode,
        setActiveRequestId,
        syncComposerAvailability,
        updateSendButtonState,
    };
}

export {
    createComposerController,
};
