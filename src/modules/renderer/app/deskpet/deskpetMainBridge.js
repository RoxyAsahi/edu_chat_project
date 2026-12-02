/**
 * Main-window DeskPet bridge & DSH Settings「桌面桌宠」panel controller.
 * Connects Topbar toggle, Ctrl+K Command Palette, Settings gallery/controls,
 * live subject/topic context sync, and DeskPet quick-ask -> main chat forwarding.
 */

function escapeHtml(text = '') {
    return String(text ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

export function createDeskpetMainBridge({
    chatAPI,
    store,
    documentObj = document,
    showToast = () => {},
    openSettingsModal = () => {},
    ensureSubjectWorkspace = () => {},
    createNewTopic = async () => {},
    sendChatPrompt = async () => {},
    interruptChatStream = () => {},
} = {}) {
    let lastStatus = null;
    let outfits = [];
    let loadError = '';
    let isLoading = false;
    let unsubSession = null;
    let unsubLayout = null;
    let lastSyncedKey = '';
    let cachedFsrsDueCount = 0;
    let lastFsrsFetchAt = 0;

    const sectionEl = () => documentObj.getElementById('settingsModalSectionDeskpet');
    const topbarBtn = () => documentObj.getElementById('deskpetToggleBtn');

    function syncTopbarButton() {
        const btn = topbarBtn();
        if (!btn) return;
        const active = Boolean(lastStatus?.open && lastStatus?.visible);
        btn.classList.toggle('is-active', active);
        btn.setAttribute('aria-pressed', active ? 'true' : 'false');
        btn.title = active
            ? '隐藏桌面桌宠 (Ctrl+Alt+Shift+P)'
            : '开启桌面伴学桌宠 (Ctrl+Alt+Shift+P)';
    }

    function renderSettingsPanel() {
        const root = sectionEl();
        if (!root) return;

        const prefs = lastStatus?.prefs || {};
        const active = Boolean(lastStatus?.open && lastStatus?.visible);
        const currentOutfitId = prefs.outfitId || 'builtin:unico-study';
        const scalePct = Math.round((prefs.scale ?? 1) * 100);
        const opacityPct = Math.round((prefs.opacity ?? 1) * 100);

        const toggleBtn = root.querySelector('#deskpetSettingsToggleBtn');
        if (toggleBtn) {
            toggleBtn.textContent = active ? '隐藏桌宠' : '开启桌宠';
            toggleBtn.classList.toggle('dsh-btn--primary', !active);
            toggleBtn.classList.toggle('dsh-btn--secondary', active);
        }

        const statusBadge = root.querySelector('#deskpetSettingsStatusBadge');
        if (statusBadge) {
            statusBadge.textContent = active ? '运行中' : '已隐藏';
            statusBadge.classList.toggle('is-online', active);
        }

        const scaleInput = root.querySelector('#deskpetScaleRange');
        const scaleLabel = root.querySelector('#deskpetScaleValue');
        if (scaleInput) scaleInput.value = String(scalePct);
        if (scaleLabel) scaleLabel.textContent = `${scalePct}%`;

        const opacityInput = root.querySelector('#deskpetOpacityRange');
        const opacityLabel = root.querySelector('#deskpetOpacityValue');
        if (opacityInput) opacityInput.value = String(opacityPct);
        if (opacityLabel) opacityLabel.textContent = `${opacityPct}%`;

        const boolBindings = [
            ['#deskpetPrefDnd', prefs.doNotDisturb === true],
            ['#deskpetPrefClickThrough', prefs.clickThrough === true],
            ['#deskpetPrefWander', prefs.wander === true],
            ['#deskpetPrefFollowCursor', prefs.followCursor !== false],
            ['#deskpetPrefHideFromCapture', prefs.hideFromCapture === true],
            ['#deskpetPrefMirrorChat', prefs.mirrorChatReplies !== false],
            ['#deskpetPrefRestoreOnLaunch', prefs.restoreOnLaunch !== false],
        ];
        boolBindings.forEach(([selector, checked]) => {
            const input = root.querySelector(selector);
            if (input) input.checked = checked;
        });

        const gallery = root.querySelector('#deskpetOutfitGrid');
        if (gallery) {
            if (!outfits.length) {
                const emptyCopy = loadError
                    ? `未能读取桌宠形象（${escapeHtml(loadError)}）`
                    : (isLoading ? '正在读取可用桌宠形象…' : '暂未检测到可用桌宠形象，请点击重新加载或导入自定义形象。');
                gallery.innerHTML = `
                    <div class="deskpet-outfit-empty">
                        <span>${emptyCopy}</span>
                        <button type="button" class="dsh-btn dsh-btn--secondary" data-deskpet-retry-outfits>重新加载形象</button>
                    </div>
                `;
            } else {
                gallery.innerHTML = outfits.map((outfit) => {
                    const selected = outfit.id === currentOutfitId;
                    const customDel = !outfit.builtin
                        ? `<button type="button" class="deskpet-outfit-card__delete" data-deskpet-delete="${escapeHtml(outfit.id)}" title="删除此自定义形象" aria-label="删除形象">×</button>`
                        : '';
                    return `
                        <div class="deskpet-outfit-card${selected ? ' is-selected' : ''}" data-deskpet-outfit="${escapeHtml(outfit.id)}" role="button" tabindex="0" aria-pressed="${selected ? 'true' : 'false'}">
                            ${customDel}
                            <div class="deskpet-outfit-card__thumb">
                                <img src="${escapeHtml(outfit.previewUrl || '')}" alt="${escapeHtml(outfit.name)}" loading="lazy" />
                            </div>
                            <div class="deskpet-outfit-card__meta">
                                <div class="deskpet-outfit-card__title-row">
                                    <strong>${escapeHtml(outfit.name)}</strong>
                                    ${outfit.badge ? `<span class="deskpet-outfit-card__badge">${escapeHtml(outfit.badge)}</span>` : ''}
                                </div>
                                <p>${escapeHtml(outfit.description || '')}</p>
                            </div>
                        </div>
                    `;
                }).join('');
            }
        }
    }

    async function refreshStatus() {
        if (isLoading) return;
        if (!chatAPI?.deskpetGetStatus) {
            loadError = '桌宠预加载接口未就绪，请完全重启应用';
            renderSettingsPanel();
            return;
        }
        isLoading = true;
        loadError = '';
        if (!outfits.length) {
            renderSettingsPanel();
        }
        try {
            const result = await chatAPI.deskpetGetStatus();
            if (result && result.success !== false) {
                lastStatus = {
                    open: Boolean(result.open),
                    visible: Boolean(result.visible),
                    prefs: result.prefs || {},
                    activeContext: result.activeContext || {},
                };
                if (Array.isArray(result.outfits) && result.outfits.length > 0) {
                    outfits = result.outfits;
                } else if (typeof chatAPI.deskpetListOutfits === 'function') {
                    const listed = await chatAPI.deskpetListOutfits().catch(() => null);
                    if (Array.isArray(listed?.outfits)) {
                        outfits = listed.outfits;
                    }
                }
            } else {
                loadError = result?.error || '主进程未返回桌宠状态';
            }
        } catch (error) {
            loadError = error?.message || String(error || '加载失败');
            console.warn('[DeskPetBridge] Failed to load status:', loadError);
        } finally {
            isLoading = false;
            syncTopbarButton();
            renderSettingsPanel();
        }
    }

    async function refreshFsrsDueCount({ force = false } = {}) {
        if (typeof chatAPI?.dshGetFsrsDashboard !== 'function') return;
        const now = Date.now();
        if (!force && now - lastFsrsFetchAt < 30000) return;
        lastFsrsFetchAt = now;
        try {
            const res = await chatAPI.dshGetFsrsDashboard({ excludeDemo: true });
            const data = res && typeof res === 'object' && 'data' in res ? res.data : res;
            const nextDue = Math.max(0, Number(data?.summary?.dueCount) || 0);
            if (nextDue !== cachedFsrsDueCount) {
                cachedFsrsDueCount = nextDue;
                syncActiveStudyContext();
            }
        } catch (_error) {
            // Keep previous due count if runtime is still warming up.
        }
    }

    function syncActiveStudyContext() {
        if (!chatAPI?.deskpetSyncContext || !store?.getState) return;
        const state = store.getState() || {};
        const session = state.session || {};
        const layout = state.layout || {};
        const agent = session.currentSelectedItem || null;
        const topicId = session.currentTopicId || '';
        const topic = (session.topics || []).find((t) => t.id === topicId) || null;
        const focusStatus = layout.focusSessionId
            ? (layout.pomodoroStatus === 'running' || layout.pomodoroStatus === 'paused' ? layout.pomodoroStatus : 'idle')
            : 'idle';
        const focusRemainingMinutes = focusStatus !== 'idle'
            ? Math.max(1, Math.ceil(Number(layout.pomodoroRemainingSeconds || 0) / 60))
            : 0;
        const payload = {
            agentId: agent?.id || '',
            agentName: agent?.name || 'Unico',
            topicId,
            topicTitle: topic?.name || '连续学习对话',
            avatarUrl: agent?.avatarUrl || '',
            fsrsDueCount: cachedFsrsDueCount,
            focusStatus,
            focusGoal: focusStatus !== 'idle' ? String(layout.focusGoal || '') : '',
            focusRemainingMinutes,
        };
        const key = JSON.stringify(payload);
        if (key === lastSyncedKey) return;
        lastSyncedKey = key;
        void chatAPI.deskpetSyncContext(payload).catch(() => {});
    }

    async function togglePet() {
        if (!chatAPI?.deskpetToggle) return;
        const result = await chatAPI.deskpetToggle();
        if (result?.status) {
            lastStatus = result.status;
            syncTopbarButton();
            renderSettingsPanel();
        }
    }

    async function talkToPet() {
        if (!chatAPI?.deskpetTalk) return;
        const result = await chatAPI.deskpetTalk();
        if (result?.status) {
            lastStatus = result.status;
            syncTopbarButton();
            renderSettingsPanel();
        }
    }

    function bindDomEvents() {
        const btn = topbarBtn();
        if (btn && !btn.dataset.deskpetBound) {
            btn.dataset.deskpetBound = 'true';
            btn.addEventListener('click', () => {
                void togglePet();
            });
            btn.addEventListener('contextmenu', (event) => {
                event.preventDefault();
                openSettingsModal('deskpet', btn);
            });
        }

        const root = sectionEl();
        if (!root || root.dataset.deskpetBound) return;
        root.dataset.deskpetBound = 'true';

        root.addEventListener('click', async (event) => {
            if (event.target.closest?.('[data-deskpet-retry-outfits]')) {
                await refreshStatus();
                return;
            }
            const deleteBtn = event.target.closest?.('[data-deskpet-delete]');
            if (deleteBtn) {
                event.stopPropagation();
                const outfitId = deleteBtn.dataset.deskpetDelete;
                const res = await chatAPI?.deskpetDeleteOutfit?.(outfitId);
                if (res?.success) {
                    showToast('已删除自定义桌宠形象');
                    await refreshStatus();
                } else if (res?.error) {
                    showToast(res.error);
                }
                return;
            }

            const outfitCard = event.target.closest?.('[data-deskpet-outfit]');
            if (outfitCard) {
                const outfitId = outfitCard.dataset.deskpetOutfit;
                const res = await chatAPI?.deskpetSetOutfit?.({ outfitId, openIfClosed: true });
                if (res?.status) {
                    lastStatus = res.status;
                    syncTopbarButton();
                    renderSettingsPanel();
                }
                return;
            }

            if (event.target.closest?.('#deskpetSettingsToggleBtn')) {
                await togglePet();
                return;
            }
            if (event.target.closest?.('#deskpetSettingsTalkBtn')) {
                await talkToPet();
                return;
            }
            if (event.target.closest?.('#deskpetImportOutfitBtn')) {
                const res = await chatAPI?.deskpetImportOutfit?.({});
                if (res?.success) {
                    showToast(`已导入桌宠形象：${res.outfit?.name || '自定义形象'}`);
                    await refreshStatus();
                } else if (res && !res.canceled && res.error) {
                    showToast(res.error);
                }
            }
        });

        root.addEventListener('keydown', (event) => {
            if (event.key !== 'Enter' && event.key !== ' ') return;
            const outfitCard = event.target.closest?.('[data-deskpet-outfit]');
            if (outfitCard) {
                event.preventDefault();
                outfitCard.click();
            }
        });

        const bindRange = (id, labelId, key) => {
            const input = root.querySelector(id);
            const label = root.querySelector(labelId);
            if (!input) return;
            input.addEventListener('input', () => {
                if (label) label.textContent = `${input.value}%`;
            });
            input.addEventListener('change', () => {
                const val = Number.parseFloat(input.value) / 100;
                if (Number.isFinite(val)) {
                    void chatAPI?.deskpetUpdatePrefs?.({ [key]: val });
                }
            });
        };
        bindRange('#deskpetScaleRange', '#deskpetScaleValue', 'scale');
        bindRange('#deskpetOpacityRange', '#deskpetOpacityValue', 'opacity');

        const toggleMap = [
            ['#deskpetPrefDnd', 'doNotDisturb'],
            ['#deskpetPrefClickThrough', 'clickThrough'],
            ['#deskpetPrefWander', 'wander'],
            ['#deskpetPrefFollowCursor', 'followCursor'],
            ['#deskpetPrefHideFromCapture', 'hideFromCapture'],
            ['#deskpetPrefMirrorChat', 'mirrorChatReplies'],
            ['#deskpetPrefRestoreOnLaunch', 'restoreOnLaunch'],
        ];
        toggleMap.forEach(([selector, prefKey]) => {
            const checkbox = root.querySelector(selector);
            if (!checkbox) return;
            checkbox.addEventListener('change', () => {
                void chatAPI?.deskpetUpdatePrefs?.({ [prefKey]: Boolean(checkbox.checked) });
            });
        });
    }

    function bindIpcSubscriptions() {
        chatAPI?.onDeskpetStatusChanged?.((status) => {
            if (!status) return;
            lastStatus = status;
            syncTopbarButton();
            renderSettingsPanel();
        });

        chatAPI?.onDeskpetOpenSettings?.(() => {
            openSettingsModal('deskpet', topbarBtn());
            void refreshStatus();
        });

        chatAPI?.onDeskpetSendMessage?.(async (payload = {}) => {
            const text = String(payload?.text || '').trim();
            if (!text) return;
            try {
                ensureSubjectWorkspace();
                if (payload.newTopic) {
                    await createNewTopic();
                }
                await sendChatPrompt(text);
            } catch (error) {
                console.warn('[DeskPetBridge] Failed to forward pet message:', error?.message || error);
            }
        });

        chatAPI?.onDeskpetInterruptStream?.(() => {
            try {
                interruptChatStream();
            } catch (_error) {
                // Ignore if no active stream.
            }
        });
    }

    function initialize() {
        bindDomEvents();
        bindIpcSubscriptions();
        if (store?.subscribe) {
            unsubSession = store.subscribe('session', () => {
                syncActiveStudyContext();
                void refreshFsrsDueCount();
            });
            unsubLayout = store.subscribe('layout', () => syncActiveStudyContext());
        }
        syncActiveStudyContext();
        void refreshFsrsDueCount({ force: true });
        void refreshStatus();
    }

    return {
        initialize,
        refreshStatus,
        togglePet,
        talkToPet,
        dispose() {
            unsubSession?.();
            unsubSession = null;
            unsubLayout?.();
            unsubLayout = null;
        },
    };
}
