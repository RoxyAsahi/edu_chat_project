import { unicoArtHtml } from '../dom/unicoArt.js';
import {
    applyFlashcardResult,
    buildFlashcardDeckCheer,
    buildFlashcardRecallCard,
    buildFlashcardPersistPayload,
    buildFlashcardSummaryMarkdown,
    createInitialFlashcardProgress,
    getFlashcardSourceCount,
    hasStructuredFlashcards,
    navigateFlashcardProgress,
    normalizeFlashcardProgress,
    parseFlashcardDeckFromResponse,
    toggleFlashcardProgressFlipped,
} from './flashcardUtils.js';

function createFlashcardController(deps = {}) {
    const store = deps.store;
    const el = deps.el;
    const chatAPI = deps.chatAPI;
    const ui = deps.ui;
    const renderMarkdownFragment = deps.renderMarkdownFragment || ((value) => value);
    const setRightPanelMode = deps.setRightPanelMode || (() => {});
    const getNoteById = deps.getNoteById || (() => null);
    const normalizeNote = deps.normalizeNote || ((note) => note);
    const replaceNoteInCollections = deps.replaceNoteInCollections || ((note) => note);
    const openNoteDetail = deps.openNoteDetail || (() => {});
    const closeNoteDetail = deps.closeNoteDetail || (() => {});
    const renderNotesPanel = deps.renderNotesPanel || (() => {});
    // Sends a self-rating to the spaced-review queue; resolves to the scheduled card.
    const recordRecall = deps.recordRecall || null;
    let lastScheduleNote = null;
    // 演示时最常看到的两个瞬间：换到下一张卡、记一张“记住了/没记住”。
    // 记下上一次画的是哪张卡和计数，只在真正变化时播放一次小动效。
    let lastShownCard = null;
    let lastShownCounts = null;

    function replayClass(node, className) {
        if (!node?.classList) return;
        node.classList.remove(className);
        void node.offsetWidth;
        node.classList.add(className);
        node.addEventListener('animationend', () => node.classList.remove(className), { once: true });
    }

    function playPracticeMotion(noteId, currentIndex, knownCount, unknownCount) {
        const card = el.flashcardCardButton;
        if (lastShownCard?.noteId === noteId && lastShownCard.index !== currentIndex) {
            const forward = currentIndex > lastShownCard.index;
            card?.classList.remove('flashcard-card--enter-next', 'flashcard-card--enter-prev');
            replayClass(card, forward ? 'flashcard-card--enter-next' : 'flashcard-card--enter-prev');
        }
        if (lastShownCounts?.noteId === noteId) {
            if (knownCount > lastShownCounts.known) replayClass(el.flashcardsKnownCount, 'flashcards-practice__stat--bump');
            if (unknownCount > lastShownCounts.unknown) replayClass(el.flashcardsUnknownCount, 'flashcards-practice__stat--bump');
        }
        lastShownCard = { noteId, index: currentIndex };
        lastShownCounts = { noteId, known: knownCount, unknown: unknownCount };
    }

    function getNotesSlice() {
        return store.getState().notes;
    }

    function patchNotes(patch) {
        return store.patchState('notes', (current, rootState) => ({
            ...current,
            ...(typeof patch === 'function' ? patch(current, rootState) : patch),
        }));
    }

    const state = {};
    Object.defineProperties(state, {
        activeNoteId: {
            get: () => getNotesSlice().activeNoteId,
            set: (value) => patchNotes({ activeNoteId: value }),
        },
        activeFlashcardNoteId: {
            get: () => getNotesSlice().activeFlashcardNoteId,
            set: (value) => patchNotes({ activeFlashcardNoteId: value }),
        },
        pendingFlashcardGeneration: {
            get: () => getNotesSlice().pendingFlashcardGeneration,
            set: (value) => patchNotes({ pendingFlashcardGeneration: value }),
        },
        pendingFlashcardGenerations: {
            get: () => {
                const pending = getNotesSlice().pendingFlashcardGenerations;
                return Array.isArray(pending) ? pending : [];
            },
            set: (value) => patchNotes({ pendingFlashcardGenerations: Array.isArray(value) ? value : [] }),
        },
    });

    function getActiveFlashcardNote() {
        const note = getNoteById(state.activeFlashcardNoteId);
        return note ? normalizeNote(note) : null;
    }

    function normalizePendingGeneration(payload = {}) {
        return {
            requestId: String(payload.requestId || `flashcards_${Date.now()}`).trim(),
            agentId: String(payload.agentId || ''),
            topicId: String(payload.topicId || ''),
            title: String(payload.title || '闪卡生成中').trim() || '闪卡生成中',
            cardCount: Number(payload.cardCount || 0),
            difficulty: String(payload.difficulty || 'medium'),
            sourceCount: Number(payload.sourceCount || 0),
            focus: String(payload.focus || ''),
            startedAt: Number(payload.startedAt || Date.now()),
        };
    }

    function getPendingGenerations() {
        if (state.pendingFlashcardGenerations.length > 0) {
            return state.pendingFlashcardGenerations;
        }
        return state.pendingFlashcardGeneration
            ? [normalizePendingGeneration(state.pendingFlashcardGeneration)]
            : [];
    }

    function syncLegacyPendingGeneration(nextPending = getPendingGenerations()) {
        state.pendingFlashcardGeneration = nextPending[0] || null;
    }

    function getPendingGeneration() {
        return getPendingGenerations()[0] || null;
    }

    function beginPendingGeneration(payload = {}) {
        const pending = normalizePendingGeneration(payload);
        if (!pending.requestId) {
            return;
        }
        state.activeFlashcardNoteId = null;
        const nextPending = [
            ...getPendingGenerations().filter((item) => item?.requestId !== pending.requestId),
            pending,
        ];
        state.pendingFlashcardGenerations = nextPending;
        syncLegacyPendingGeneration(nextPending);
        setRightPanelMode('notes');
        renderNotesPanel();
    }

    function updatePendingGeneration(requestId, patch = {}) {
        const normalizedRequestId = String(requestId || '').trim();
        if (!normalizedRequestId) {
            return;
        }

        let changed = false;
        const nextPending = getPendingGenerations().map((pending) => {
            if (pending?.requestId !== normalizedRequestId) {
                return pending;
            }
            changed = true;
            return {
                ...pending,
                ...patch,
            };
        });
        if (!changed) {
            return;
        }
        state.pendingFlashcardGenerations = nextPending;
        syncLegacyPendingGeneration(nextPending);
        renderNotesPanel();
    }

    function clearPendingGeneration(requestId = '') {
        const normalizedRequestId = String(requestId || '').trim();
        const nextPending = normalizedRequestId
            ? getPendingGenerations().filter((pending) => pending?.requestId !== normalizedRequestId)
            : [];
        if (nextPending.length === getPendingGenerations().length) {
            return;
        }
        state.pendingFlashcardGenerations = nextPending;
        syncLegacyPendingGeneration(nextPending);
        renderNotesPanel();
    }

    function resetState(options = {}) {
        if (options.clearActive !== false) {
            state.activeFlashcardNoteId = null;
        }
        if (options.clearPending !== false) {
            state.pendingFlashcardGeneration = null;
            state.pendingFlashcardGenerations = [];
        }
        if (options.render === true) {
            renderNotesPanel();
            renderPractice();
        }
    }

    function activateNote(note) {
        const normalized = normalizeNote(note);
        if (!hasStructuredFlashcards(normalized)) {
            return null;
        }

        replaceNoteInCollections(normalized);
        state.activeNoteId = null;
        state.activeFlashcardNoteId = normalized.id;
        setRightPanelMode('flashcards');
        return normalized;
    }

    function renderFlashcardContent(target, markdown) {
        if (!target) {
            return;
        }

        target.innerHTML = renderMarkdownFragment(markdown);
    }

    function renderPractice() {
        const pending = getPendingGeneration();
        if (pending && !state.activeFlashcardNoteId) {
            if (el.flashcardsDeckTitle) {
                el.flashcardsDeckTitle.textContent = pending.title;
            }
            if (el.flashcardsDeckMeta) {
                el.flashcardsDeckMeta.textContent = `${pending.sourceCount > 0 ? `${pending.sourceCount} 个来源` : '正在整理学习材料'} · 正在生成闪卡`;
            }
            if (el.flashcardsDeckProgress) {
                el.flashcardsDeckProgress.textContent = '生成中';
            }
            if (el.flashcardsKnownCount?.lastElementChild) {
                el.flashcardsKnownCount.lastElementChild.textContent = '—';
            }
            if (el.flashcardsUnknownCount?.lastElementChild) {
                el.flashcardsUnknownCount.lastElementChild.textContent = '—';
            }
            if (el.flashcardFrontContent) {
                el.flashcardFrontContent.innerHTML = `
                    <div class="flashcards-skeleton">
                        ${unicoArtHtml('cards', 'sm')}
                        <div class="flashcards-skeleton__pill"></div>
                        <div class="flashcards-skeleton__line flashcards-skeleton__line--short"></div>
                        <div class="flashcards-skeleton__line"></div>
                        <div class="flashcards-skeleton__line flashcards-skeleton__line--wide"></div>
                        <div class="flashcards-skeleton__card"></div>
                    </div>
                `;
            }
            if (el.flashcardBackContent) {
                el.flashcardBackContent.innerHTML = '';
            }
            el.flashcardCardButton?.classList.remove('flashcard-card--flipped');
            el.flashcardCardButton?.classList.add('flashcard-card--pending');
            el.flashcardsPrevBtn?.toggleAttribute('disabled', true);
            el.flashcardsNextBtn?.toggleAttribute('disabled', true);
            el.flashcardsMarkKnownBtn?.toggleAttribute('disabled', true);
            el.flashcardsMarkUnknownBtn?.toggleAttribute('disabled', true);
            el.flashcardsMarkKnownBtn?.classList.remove('flashcards-practice__result-btn--active');
            el.flashcardsMarkUnknownBtn?.classList.remove('flashcards-practice__result-btn--active');
            syncDeckCheer(null);
            return;
        }

        const note = getActiveFlashcardNote();
        if (!hasStructuredFlashcards(note)) {
            setRightPanelMode('notes');
            state.activeFlashcardNoteId = null;
            return;
        }

        const deck = note.flashcardDeck;
        const progress = note.flashcardProgress || createInitialFlashcardProgress(deck);
        const currentIndex = Number(progress?.currentIndex || 0);
        const currentCard = deck.cards[currentIndex];
        const currentState = progress?.cardStates?.find((item) => item.cardId === currentCard.id)?.result || null;

        if (el.flashcardsDeckTitle) {
            el.flashcardsDeckTitle.textContent = deck.title || note.title || '闪卡练习';
        }
        if (el.flashcardsDeckMeta) {
            const scheduleText = lastScheduleNote?.noteId === note.id ? ` · ${lastScheduleNote.text}` : '';
            el.flashcardsDeckMeta.textContent = `基于 ${getFlashcardSourceCount(note)} 个来源 · 共 ${deck.cards.length} 张卡${scheduleText}`;
        }
        if (el.flashcardsDeckProgress) {
            el.flashcardsDeckProgress.textContent = `${currentIndex + 1} / ${deck.cards.length}`;
        }
        if (el.flashcardsKnownCount?.lastElementChild) {
            el.flashcardsKnownCount.lastElementChild.textContent = String(progress?.knownCount ?? 0);
        }
        if (el.flashcardsUnknownCount?.lastElementChild) {
            el.flashcardsUnknownCount.lastElementChild.textContent = String(progress?.unknownCount ?? 0);
        }

        renderFlashcardContent(el.flashcardFrontContent, currentCard.front);
        renderFlashcardContent(el.flashcardBackContent, currentCard.back);

        el.flashcardCardButton?.classList.remove('flashcard-card--pending');
        el.flashcardCardButton?.classList.toggle('flashcard-card--flipped', progress?.flipped === true);
        el.flashcardsPrevBtn?.toggleAttribute('disabled', currentIndex <= 0);
        el.flashcardsNextBtn?.toggleAttribute('disabled', currentIndex >= deck.cards.length - 1);
        el.flashcardsMarkKnownBtn?.toggleAttribute('disabled', false);
        el.flashcardsMarkUnknownBtn?.toggleAttribute('disabled', false);
        el.flashcardsMarkKnownBtn?.classList.toggle('flashcards-practice__result-btn--active', currentState === 'known');
        el.flashcardsMarkUnknownBtn?.classList.toggle('flashcards-practice__result-btn--active', currentState === 'unknown');
        syncDeckCheer(buildFlashcardDeckCheer(progress, deck.cards.length));
        playPracticeMotion(note.id, currentIndex, Number(progress?.knownCount ?? 0), Number(progress?.unknownCount ?? 0));
    }

    function syncDeckCheer(cheer) {
        const card = el.flashcardsPracticeCard;
        if (!card) return;
        let banner = card.querySelector(':scope > .flashcards-practice__cheer');
        if (!cheer) {
            banner?.remove();
            return;
        }
        if (!banner) {
            banner = card.ownerDocument.createElement('div');
            banner.className = 'flashcards-practice__cheer';
            card.appendChild(banner);
        }
        if (banner.dataset.scene === cheer.scene && banner.dataset.text === cheer.text) return;
        banner.dataset.scene = cheer.scene;
        banner.dataset.text = cheer.text;
        banner.innerHTML = `${unicoArtHtml(cheer.scene, 'xs')}<span></span>`;
        banner.lastElementChild.textContent = cheer.text;
    }

    async function persistProgress(note, nextProgress) {
        const request = buildFlashcardPersistPayload(note, nextProgress);
        if (!request) {
            return false;
        }

        const result = await chatAPI.saveTopicNote(request.agentId, request.topicId, request.payload).catch((error) => ({
            success: false,
            error: error.message,
        }));

        if (!result?.success) {
            ui.showToastNotification(`保存闪卡进度失败：${result?.error || '未知错误'}`, 'error');
            return false;
        }

        replaceNoteInCollections(result.item || request.payload);
        renderNotesPanel();
        renderPractice();
        return true;
    }

    async function updateProgress(mutator) {
        const note = getActiveFlashcardNote();
        if (!hasStructuredFlashcards(note)) {
            return;
        }

        const currentProgress = note.flashcardProgress || createInitialFlashcardProgress(note.flashcardDeck);
        const nextProgress = mutator({
            ...currentProgress,
            cardStates: Array.isArray(currentProgress?.cardStates)
                ? currentProgress.cardStates.map((item) => ({ ...item }))
                : [],
        }, note.flashcardDeck);

        if (!nextProgress) {
            return;
        }

        await persistProgress(note, normalizeFlashcardProgress(nextProgress, note.flashcardDeck));
    }

    function buildGeneratedFlashcardContent(responseText, fallbackTitle, fallbackRefs = []) {
        const flashcardDeck = parseFlashcardDeckFromResponse(responseText, fallbackTitle, fallbackRefs);
        if (!flashcardDeck) {
            return null;
        }

        return {
            flashcardDeck,
            flashcardProgress: createInitialFlashcardProgress(flashcardDeck),
            contentMarkdown: buildFlashcardSummaryMarkdown(flashcardDeck),
        };
    }

    function openPractice(note, options = {}) {
        const normalized = normalizeNote(note);
        if (!hasStructuredFlashcards(normalized)) {
            return false;
        }

        openNoteDetail(normalized, {
            ...options,
            kind: 'flashcards',
        });
        renderNotesPanel();
        return true;
    }

    function returnToNotesPanel() {
        closeNoteDetail();
        renderNotesPanel();
    }

    function toggleFlip() {
        if (getPendingGeneration()) {
            return;
        }

        void updateProgress((progress, deck) => toggleFlashcardProgressFlipped(progress, deck));
    }

    async function navigate(direction) {
        await updateProgress((progress, deck) => navigateFlashcardProgress(progress, deck, direction));
    }

    async function setResult(result) {
        const note = getActiveFlashcardNote();
        const recallCard = hasStructuredFlashcards(note)
            ? buildFlashcardRecallCard(note.flashcardProgress, note.flashcardDeck, result, note)
            : null;
        await updateProgress((progress, deck) => applyFlashcardResult(progress, deck, result));
        if (!recallCard || typeof recordRecall !== 'function') {
            return;
        }
        try {
            const scheduled = await recordRecall(recallCard, note);
            const label = scheduled?.card?.intervalLabel || scheduled?.intervalLabel;
            if (label) {
                lastScheduleNote = { noteId: note.id, text: `上一张已排进复习，${label}再练` };
                renderPractice();
            }
        } catch (_error) {
            // Spaced review sync is best-effort; local progress is already saved.
        }
    }

    async function syncAllToFsrs() {
        const note = getActiveFlashcardNote();
        if (!hasStructuredFlashcards(note) || typeof recordRecall !== 'function') {
            ui?.showToastNotification?.('当前没有可同步的闪卡组。', 'warning');
            return 0;
        }
        const cards = Array.isArray(note.flashcardDeck?.cards) ? note.flashcardDeck.cards : [];
        if (cards.length === 0) return 0;

        const btn = el.flashcardsSyncAllFsrsBtn;
        if (btn) btn.disabled = true;
        let synced = 0;
        try {
            for (let i = 0; i < cards.length; i += 1) {
                const progressAtIndex = {
                    ...(note.flashcardProgress || createInitialFlashcardProgress(note.flashcardDeck)),
                    currentIndex: i,
                };
                const recallCard = buildFlashcardRecallCard(progressAtIndex, note.flashcardDeck, 'unknown', note);
                if (!recallCard) continue;
                try {
                    await recordRecall(recallCard, note);
                    synced += 1;
                } catch (_err) {
                    // Best-effort per card
                }
            }
            if (synced > 0) {
                lastScheduleNote = { noteId: note.id, text: `已将本组 ${synced} 张闪卡加入「今日复习」计划` };
                renderPractice();
                ui?.showToastNotification?.(`已将 ${synced} 张闪卡同步到「今日复习」间隔重复队列`, 'success');
            }
            return synced;
        } finally {
            if (btn) btn.disabled = false;
        }
    }

    function bindEvents() {
        el.flashcardsBackToNotesBtn?.addEventListener('click', returnToNotesPanel);
        el.flashcardCardButton?.addEventListener('click', toggleFlip);
        el.flashcardsSyncAllFsrsBtn?.addEventListener('click', () => {
            void syncAllToFsrs();
        });
        el.flashcardsPrevBtn?.addEventListener('click', () => {
            void navigate(-1);
        });
        el.flashcardsNextBtn?.addEventListener('click', () => {
            void navigate(1);
        });
        el.flashcardsMarkUnknownBtn?.addEventListener('click', () => {
            void setResult('unknown');
        });
        el.flashcardsMarkKnownBtn?.addEventListener('click', () => {
            void setResult('known');
        });
    }

    return {
        activateNote,
        beginPendingGeneration,
        bindEvents,
        buildGeneratedFlashcardContent,
        clearPendingGeneration,
        getActiveFlashcardNote,
        getFlashcardSourceCount,
        getPendingGenerations,
        getPendingGeneration,
        hasStructuredFlashcards,
        openPractice,
        renderPractice,
        resetState,
        syncAllToFsrs,
        updatePendingGeneration,
    };
}

export {
    createFlashcardController,
};
