// UniStudy Native Unico DeskPet Renderer Orchestrator.
// Connects `window.deskpetAPI`, Sprite/Portrait/Avatar backends, race-free foot dock,
// multi-line quick-ask composer, streaming speech bubble, focus & FSRS study sync, and idle life cycle.

import { createSpriteBackend } from './spriteBackend.js';
import { createImageBackend } from './imageBackend.js';
import { createDockVisibility, createCursorHitGate } from './dockVisibility.js';
import { EMOTION_EMOJI, EMOTION_LABEL, inferEmotionFromText } from './emotionLook.js';
import { toBubbleText } from './bubbleText.js';
import { createPetLife } from './lifeModel.js';

const $ = (id) => document.getElementById(id);

async function bootstrapDeskpet() {
    const api = window.deskpetAPI;
    if (!api) {
        console.error('[DeskPet] window.deskpetAPI is unavailable.');
        return;
    }

    const initData = await api.init();
    let prefs = initData?.prefs || {};
    let currentContext = initData?.context || {};
    let currentOutfit = initData?.outfit || null;
    let backend = null;
    let currentFrame = { state: '', emotion: 'neutral', intensity: 0.6 };

    // UI elements
    const stageEl = $('stage');
    const spriteCanvas = $('spriteCanvas');
    const dockEl = $('dock');
    const dockRevealBtn = $('dockReveal');
    const dockEditBtn = $('dockEdit');
    const dockHomeBtn = $('dockHome');
    const dockSessionBtn = $('dockSession');
    const sessionCountEl = $('sessionCount');
    const sessionPanelEl = $('sessionPanel');
    const sessionCardBtn = $('sessionCard');
    const sessionTitleEl = $('sessionTitle');
    const sessionStatusEl = $('sessionStatus');
    const sessionStopBtn = $('sessionStop');
    const composerForm = $('composer');
    const composerNewBtn = $('composerNew');
    const composerInput = $('composerInput');
    const composerSendBtn = $('composerSend');
    const bubbleEl = $('bubble');
    const bubbleTextEl = $('bubbleText');
    const bubbleStateEl = $('bubbleState');
    const bubbleStopBtn = $('bubbleStop');
    const emotionBadgeEl = $('emotionBadge');
    const dndBadgeEl = $('dndBadge');
    const throughBadgeEl = $('throughBadge');
    const lifeFxEl = $('lifeFx');

    // Runtime state
    let dockMode = 'hidden'; // 'hidden' | 'pill' | 'bar'
    let sessionOpen = false;
    let unreadSessionEvents = 0;
    let isStreaming = false;
    let streamRawBuffer = '';
    let bubbleHideTimer = 0;
    let bubbleHover = false;
    let emotionFadeTimer = 0;
    let talkMouthTimer = 0;
    let zzzTimer = 0;
    let zzzStep = 0;
    let isDragging = false;
    let lastDragX = 0;
    let lastDragAt = 0;
    let idlePowerTimer = 0;

    const hitGate = createCursorHitGate();

    function setDockMode(nextMode) {
        if (dockMode === nextMode) return;
        dockMode = nextMode;
        dockEl.dataset.mode = nextMode;
        dockRevealBtn.hidden = nextMode !== 'hidden';
        const interactive = nextMode === 'bar' || sessionOpen;
        api.setInteractive(interactive);
        if (nextMode === 'bar') {
            resizeComposer();
            setTimeout(() => composerInput.focus(), 40);
        }
        dockVis.modeChanged();
    }

    const dockVis = createDockVisibility({
        getMode: () => dockMode,
        setMode: setDockMode,
        suppress: (suppressed) => {
            dockEl.hidden = suppressed;
        },
        showMs: 120,
        hideMs: 800,
    });

    function updateHeadLayout() {
        if (!backend) return;
        const head = backend.head?.();
        const bounds = backend.bounds?.();
        if (head && Number.isFinite(head.y)) {
            document.documentElement.style.setProperty('--pet-head', `${Math.max(96, Math.round(head.y))}px`);
            document.documentElement.style.setProperty('--pet-head-x', `${Math.round(head.x)}px`);
            document.documentElement.style.setProperty('--pet-head-w', `${Math.round(head.width)}px`);
        }
        if (bounds && Number.isFinite(bounds.width)) {
            api.reportFigure({ bounds });
        }
    }

    function applyPrefsToDom() {
        stageEl.style.setProperty('--pet-opacity', String(prefs.opacity ?? 1));
        stageEl.style.setProperty('--pet-scale', String(prefs.scale ?? 1));
        dndBadgeEl.hidden = prefs.doNotDisturb !== true;
        throughBadgeEl.hidden = prefs.clickThrough !== true;
        dockVis.update({ through: prefs.clickThrough === true });
        life.setDnd(prefs.doNotDisturb === true);
        backend?.setSpeed?.(prefs.animationSpeed || 'normal');
    }

    function showFx(symbol) {
        clearInterval(zzzTimer);
        zzzTimer = 0;
        lifeFxEl.className = '';
        lifeFxEl.textContent = symbol;
        lifeFxEl.hidden = false;
        void lifeFxEl.offsetWidth;
        lifeFxEl.classList.add('is-pop');
        setTimeout(() => {
            if (!zzzTimer && lifeFxEl.textContent === symbol) {
                lifeFxEl.hidden = true;
            }
        }, 1550);
    }

    function setSleepZzz(active) {
        clearInterval(zzzTimer);
        zzzTimer = 0;
        if (!active) {
            if (lifeFxEl.classList.contains('is-zzz')) {
                lifeFxEl.hidden = true;
                lifeFxEl.className = '';
            }
            return;
        }
        zzzStep = 0;
        lifeFxEl.className = 'is-zzz';
        lifeFxEl.textContent = 'z';
        lifeFxEl.hidden = false;
        zzzTimer = setInterval(() => {
            zzzStep = (zzzStep + 1) % 3;
            lifeFxEl.textContent = ['z', 'zZ', 'zZz'][zzzStep];
            lifeFxEl.style.transform = `translate(${zzzStep * 3}px, ${-zzzStep * 4}px)`;
        }, 550);
    }

    function showEmotionBadge(emotion, { inferred = false } = {}) {
        if (prefs.doNotDisturb || !emotion || emotion === 'neutral') return;
        const label = EMOTION_LABEL[emotion] || '';
        const emoji = EMOTION_EMOJI[emotion] || '';
        if (!label && !emoji) return;
        clearTimeout(emotionFadeTimer);
        emotionBadgeEl.textContent = `${emoji} ${label}${inferred ? ' · 推测' : ''}`;
        emotionBadgeEl.classList.remove('is-fading');
        emotionBadgeEl.hidden = false;
        emotionFadeTimer = setTimeout(() => {
            emotionBadgeEl.classList.add('is-fading');
            setTimeout(() => { emotionBadgeEl.hidden = true; }, 550);
        }, 3800);
    }

    function setPetFrame(patch = {}, { showBadge = false, inferred = false } = {}) {
        const next = { ...currentFrame, ...patch };
        const changed = next.state !== currentFrame.state || next.emotion !== currentFrame.emotion;
        currentFrame = next;
        backend?.apply?.(currentFrame, { changed });
        if (showBadge) {
            showEmotionBadge(currentFrame.emotion, { inferred });
        }
    }

    function refreshPowerTier(active) {
        clearTimeout(idlePowerTimer);
        if (active) {
            backend?.setActive?.('active');
            idlePowerTimer = setTimeout(() => {
                if (!isStreaming && !isDragging && life.phase !== 'asleep') {
                    backend?.setActive?.('idle');
                }
            }, 30000);
        } else {
            backend?.setActive?.(life.phase === 'asleep' ? 'sleep' : 'idle');
        }
    }

    // ---- Life Model ---------------------------------------------------------

    const life = createPetLife({
        onPhase(nextPhase) {
            backend?.life?.phase?.(nextPhase);
            if (nextPhase === 'asleep') {
                setPetFrame({ emotion: 'tired', state: '' });
                backend?.setActive?.('sleep');
            } else if (nextPhase === 'awake' && currentFrame.emotion === 'tired') {
                setPetFrame({ emotion: 'neutral', state: '' });
                refreshPowerTier(true);
            }
        },
        onAction(name, ms) {
            backend?.life?.act?.(name, ms);
            if (name === 'headTap' || name === 'pat') {
                setPetFrame({ emotion: 'shy' }, { showBadge: true });
            } else if (name === 'poke' || name === 'cheer') {
                setPetFrame({ emotion: 'happy' });
            } else if (name === 'annoyed') {
                setPetFrame({ emotion: 'angry' }, { showBadge: true });
            } else if (name === 'dizzy') {
                setPetFrame({ emotion: 'surprised' }, { showBadge: true });
            }
        },
        onFx: showFx,
        onSleepZzz: setSleepZzz,
    });

    // ---- Speech Bubble & Session Card ---------------------------------------

    function updateSessionUi({ statusText = '', streaming = isStreaming } = {}) {
        const subjectName = currentContext.agentName || 'Unico';
        const topicName = currentContext.topicTitle || '连续学习对话';
        sessionTitleEl.textContent = `${subjectName} · ${topicName}`;
        if (statusText) {
            sessionStatusEl.textContent = statusText;
        } else if (streaming) {
            sessionStatusEl.textContent = '正在思考与回复中…';
        } else if (currentContext.focusStatus === 'running') {
            const goalPart = currentContext.focusGoal ? `：${currentContext.focusGoal}` : '';
            const remPart = currentContext.focusRemainingMinutes > 0 ? `（约剩 ${currentContext.focusRemainingMinutes} 分钟）` : '';
            sessionStatusEl.textContent = `专注学习中${goalPart}${remPart}`;
        } else if (currentContext.focusStatus === 'paused') {
            sessionStatusEl.textContent = '专注已暂停 · 点击回工作台继续';
        } else if (currentContext.fsrsDueCount > 0) {
            sessionStatusEl.textContent = `今日待复习 ${currentContext.fsrsDueCount} 张 · 点击回工作台开练`;
        } else {
            sessionStatusEl.textContent = '待命中 · 双击桌宠快速提问';
        }
        sessionStopBtn.hidden = !streaming;

        const dueBadgeCount = Number(currentContext.fsrsDueCount || 0);
        const hasNotify = streaming || unreadSessionEvents > 0 || dueBadgeCount > 0;
        dockEl.dataset.notifications = hasNotify ? 'true' : 'false';
        if (streaming || unreadSessionEvents > 0) {
            sessionCountEl.textContent = String(Math.max(1, unreadSessionEvents));
            sessionCountEl.hidden = false;
        } else if (dueBadgeCount > 0) {
            sessionCountEl.textContent = String(dueBadgeCount);
            sessionCountEl.hidden = false;
        } else {
            sessionCountEl.hidden = true;
        }
    }

    function setSessionOpen(open) {
        sessionOpen = Boolean(open);
        sessionPanelEl.hidden = !sessionOpen;
        dockSessionBtn.setAttribute('aria-expanded', sessionOpen ? 'true' : 'false');
        dockVis.update({ pinned: sessionOpen });
        if (sessionOpen) {
            unreadSessionEvents = 0;
            updateSessionUi();
        }
        api.setInteractive(dockMode === 'bar' || sessionOpen);
    }

    function stopTalkMouth() {
        clearInterval(talkMouthTimer);
        talkMouthTimer = 0;
        backend?.setMouth?.(0);
    }

    function startTalkMouth() {
        if (talkMouthTimer) return;
        let open = false;
        talkMouthTimer = setInterval(() => {
            open = !open;
            backend?.setMouth?.(open ? 0.65 : 0);
        }, 160);
    }

    function scheduleBubbleHide(textLength = 40) {
        clearTimeout(bubbleHideTimer);
        const stayMs = Math.max(7500, Math.min(22000, 6500 + textLength * 55));
        bubbleHideTimer = setTimeout(() => {
            if (!bubbleHover && !isStreaming) {
                bubbleEl.hidden = true;
            }
        }, stayMs);
    }

    function showBubble({ text = '', stateText = '', streaming = false, error = false, autoHide = true } = {}) {
        clearTimeout(bubbleHideTimer);
        const cleaned = toBubbleText(text);
        if (!cleaned && !stateText) {
            bubbleEl.hidden = true;
            return;
        }
        bubbleTextEl.textContent = cleaned;
        bubbleStateEl.textContent = stateText;
        bubbleEl.classList.toggle('is-streaming', Boolean(streaming));
        bubbleEl.classList.toggle('is-error', Boolean(error));
        bubbleStopBtn.hidden = !streaming;
        bubbleEl.hidden = false;
        bubbleTextEl.scrollTop = bubbleTextEl.scrollHeight;
        if (autoHide && !streaming) {
            scheduleBubbleHide(cleaned.length);
        }
    }

    bubbleEl.addEventListener('pointerenter', () => {
        bubbleHover = true;
        clearTimeout(bubbleHideTimer);
    });
    bubbleEl.addEventListener('pointerleave', () => {
        bubbleHover = false;
        if (!isStreaming && !bubbleEl.hidden) {
            scheduleBubbleHide(bubbleTextEl.textContent.length);
        }
    });
    bubbleEl.addEventListener('click', (event) => {
        if (event.target.closest('#bubbleStop')) return;
        api.focusMain();
    });
    bubbleStopBtn.addEventListener('click', (event) => {
        event.stopPropagation();
        api.interruptStream();
    });

    // ---- Composer Bar -------------------------------------------------------

    function resizeComposer() {
        composerInput.style.height = '28px';
        const nextH = Math.max(28, Math.min(92, composerInput.scrollHeight));
        composerInput.style.height = `${nextH}px`;
        dockEl.style.setProperty('--dock-bar-h', `${nextH + 10}px`);
        const empty = !composerInput.value.trim();
        composerSendBtn.classList.toggle('is-empty', empty);
    }

    function openComposer({ toggle = false } = {}) {
        life.wake(false);
        if (toggle && dockMode === 'bar') {
            closeComposer();
            return;
        }
        setDockMode('bar');
    }

    function closeComposer() {
        if (dockMode !== 'bar') return;
        composerInput.blur();
        setDockMode(dockVis.restingMode());
    }

    async function submitComposer() {
        const text = composerInput.value.trim();
        if (!text) return;
        const newTopic = composerNewBtn.getAttribute('aria-pressed') === 'true';
        composerInput.value = '';
        composerNewBtn.setAttribute('aria-pressed', 'false');
        resizeComposer();
        closeComposer();
        showBubble({
            text: `已发给 ${currentContext.agentName || 'Unico'}：${text.slice(0, 48)}${text.length > 48 ? '…' : ''}`,
            stateText: '正在思考…',
            streaming: true,
            autoHide: false,
        });
        setPetFrame({ state: 'thinking', emotion: 'curious' });
        const result = await api.sendMessage({ text, newTopic });
        if (!result?.success) {
            showBubble({
                text: result?.error || '发送失败，请检查 UniStudy 主窗口状态。',
                error: true,
                autoHide: true,
            });
            setPetFrame({ state: 'error', emotion: 'concerned' });
        }
    }

    composerInput.addEventListener('input', resizeComposer);
    composerInput.addEventListener('keydown', (event) => {
        if (event.key === 'Escape') {
            event.preventDefault();
            closeComposer();
            return;
        }
        if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
            event.preventDefault();
            void submitComposer();
        }
    });
    composerForm.addEventListener('submit', (event) => {
        event.preventDefault();
        void submitComposer();
    });
    composerNewBtn.addEventListener('click', () => {
        const pressed = composerNewBtn.getAttribute('aria-pressed') === 'true';
        composerNewBtn.setAttribute('aria-pressed', pressed ? 'false' : 'true');
        composerInput.focus();
    });

    dockRevealBtn.addEventListener('click', () => {
        dockVis.update({ hover: true });
        setDockMode('pill');
    });
    dockEditBtn.addEventListener('click', () => openComposer());
    dockHomeBtn.addEventListener('click', () => api.focusMain());
    dockSessionBtn.addEventListener('click', () => setSessionOpen(!sessionOpen));
    sessionCardBtn.addEventListener('click', () => {
        setSessionOpen(false);
        api.focusMain();
    });
    sessionStopBtn.addEventListener('click', (event) => {
        event.stopPropagation();
        api.interruptStream();
    });

    // ---- Backend Switching --------------------------------------------------

    async function mountOutfit(outfit) {
        if (!outfit) return;
        currentOutfit = outfit;
        backend?.destroy?.();
        backend = null;
        document.body.dataset.backend = outfit.kind || 'portrait';

        const env = {
            canvas: spriteCanvas,
            frame: currentFrame,
            speed: prefs.animationSpeed || 'normal',
            onLayout: updateHeadLayout,
        };
        try {
            if (outfit.kind === 'sprite' && outfit.sprite?.sheetUrl) {
                backend = await createSpriteBackend(outfit, env);
            } else {
                backend = createImageBackend(outfit, env);
            }
        } catch (error) {
            console.warn('[DeskPet] Outfit backend load failed, falling back to avatar:', error?.message || error);
            backend = createImageBackend({ kind: 'avatar', avatar: currentContext.avatarUrl || '' }, env);
        }

        applyPrefsToDom();
        const aspect = await backend.figureReady?.catch(() => null);
        updateHeadLayout();
        if (Number.isFinite(aspect)) {
            api.reportFigure({ aspect, bounds: backend.bounds?.() });
        }
        refreshPowerTier(true);
    }

    // ---- Pointer Gestures & Pixel Hit Routing -------------------------------

    function isPointInUi(x, y) {
        const uiEls = document.querySelectorAll('.pet-ui:not([hidden])');
        for (const el of uiEls) {
            const rect = el.getBoundingClientRect();
            if (rect.width <= 0 || rect.height <= 0) continue;
            // Expand slightly on hidden dock bar for comfortable hover activation
            const pad = el === dockEl && dockMode === 'hidden' ? 8 : 2;
            if (x >= rect.left - pad && x <= rect.right + pad && y >= rect.top - pad && y <= rect.bottom + pad) {
                return true;
            }
        }
        return false;
    }

    function isPointOnHead(x, y) {
        const h = backend?.head?.();
        if (!h) return false;
        const dx = Math.abs(x - h.x);
        return dx <= Math.max(36, h.width * 0.65) && y >= h.y - 12 && y <= h.y + 84;
    }

    let down = null;
    let lastTapAt = 0;
    let tapTimer = 0;

    window.addEventListener('pointerdown', (event) => {
        if (event.button !== 0 || event.target?.closest?.('.pet-ui')) return;
        api.stopWalk();
        life.noteActivity();
        refreshPowerTier(true);
        down = { x: event.screenX, y: event.screenY, cx: event.clientX, cy: event.clientY, dragging: false };
        try { event.target?.setPointerCapture?.(event.pointerId); } catch (_error) { /* ignore */ }
    });

    window.addEventListener('pointermove', (event) => {
        if (!down) return;
        if (down.dragging) {
            const now = performance.now();
            const dt = Math.max(8, now - lastDragAt);
            const vx = ((event.screenX - lastDragX) / dt) * 1000;
            lastDragX = event.screenX;
            lastDragAt = now;
            backend?.life?.dragVelocity?.(vx);
            return;
        }
        if (Math.hypot(event.screenX - down.x, event.screenY - down.y) > 4) {
            down.dragging = true;
            isDragging = true;
            lastDragX = event.screenX;
            lastDragAt = performance.now();
            dockVis.update({ dragging: true });
            backend?.life?.held?.(true);
            api.dragStart({ x: down.x, y: down.y, local: { x: down.cx, y: down.cy } });
        }
    });

    const finishDrag = (altKey = false) => {
        if (!down?.dragging) return;
        isDragging = false;
        dockVis.update({ dragging: false });
        backend?.life?.held?.(false);
        api.dragEnd({ figure: backend?.bounds?.(), free: altKey });
    };

    window.addEventListener('pointerup', (event) => {
        if (!down) return;
        const point = { x: down.cx, y: down.cy };
        if (down.dragging) {
            finishDrag(event.altKey);
            down = null;
            return;
        }
        const now = Date.now();
        if (now - lastTapAt < 290) {
            clearTimeout(tapTimer);
            lastTapAt = 0;
            openComposer();
        } else {
            lastTapAt = now;
            clearTimeout(tapTimer);
            tapTimer = setTimeout(() => {
                life.recordTap({ isHead: isPointOnHead(point.x, point.y) });
            }, 260);
        }
        down = null;
    });

    const abortDrag = () => {
        if (down?.dragging) finishDrag(false);
        down = null;
    };
    window.addEventListener('pointercancel', abortDrag);
    window.addEventListener('blur', () => {
        abortDrag();
        if (dockMode === 'bar' && !composerInput.value.trim()) {
            closeComposer();
        }
    });

    window.addEventListener('wheel', (event) => {
        if (!(event.ctrlKey || event.metaKey) || event.target?.closest?.('.pet-ui')) return;
        event.preventDefault();
        const delta = event.deltaMode === 1 ? event.deltaY * 40 : event.deltaY;
        api.wheelResize(delta);
    }, { passive: false });

    window.addEventListener('contextmenu', (event) => {
        if (event.target?.closest?.('#composer')) return;
        event.preventDefault();
        abortDrag();
        api.openContextMenu();
    });

    // ---- IPC Event Subscriptions -------------------------------------------

    api.onCursor((cursor = {}) => {
        const overUi = !cursor.outside && isPointInUi(cursor.x, cursor.y);
        hitGate.cursor({ outside: cursor.outside, ui: overUi });
        const hitFigure = !cursor.outside && !overUi && Boolean(backend?.probe?.(cursor.x, cursor.y));
        const hit = hitGate.resolve(hitFigure);

        if (prefs.clickThrough) {
            document.body.classList.toggle('is-ghost-hover', hitFigure);
        } else {
            document.body.classList.remove('is-ghost-hover');
        }
        api.reportHit(hit);
        dockVis.update({ hover: hit });

        if (!cursor.outside && hitFigure) {
            if (isPointOnHead(cursor.x, cursor.y)) {
                life.recordHeadMove(cursor.x);
            } else if (life.phase === 'asleep') {
                life.noteActivity({ gentle: true });
            }
        }
        if (prefs.followCursor && !isDragging) {
            backend?.focus?.(cursor.x, cursor.y);
        }
    });

    api.onPrefs((nextPrefs = {}) => {
        prefs = { ...prefs, ...nextPrefs };
        applyPrefsToDom();
    });

    api.onOutfit((payload = {}) => {
        if (payload.outfit) {
            void mountOutfit(payload.outfit);
        }
    });

    api.onContext((ctx = {}) => {
        currentContext = { ...currentContext, ...ctx };
        if (currentOutfit?.kind === 'avatar' && ctx.avatarUrl && currentOutfit.avatar !== ctx.avatarUrl) {
            void mountOutfit({ ...currentOutfit, avatar: ctx.avatarUrl });
        }
        updateSessionUi();
    });

    api.onStream((ev = {}) => {
        life.wake(false);
        refreshPowerTier(true);
        const phase = ev.phase;
        if (phase === 'thinking') {
            isStreaming = true;
            streamRawBuffer = '';
            unreadSessionEvents += 1;
            setPetFrame({ state: 'thinking', emotion: 'curious' });
            updateSessionUi({ statusText: '正在深度思考中…', streaming: true });
            showBubble({
                text: '正在为你整理思路…',
                stateText: `${ev.agentName || currentContext.agentName || 'Unico'} · 思考中`,
                streaming: true,
                autoHide: false,
            });
            return;
        }
        if (phase === 'tool') {
            isStreaming = true;
            setPetFrame({ state: 'tool', emotion: 'curious' });
            updateSessionUi({ statusText: `正在调用：${ev.toolName || '学习工具'}`, streaming: true });
            showBubble({
                text: streamRawBuffer || `正在调用学习工具：${ev.toolName || '知识检索'}…`,
                stateText: `工具运行中 · ${ev.toolName || 'DSH'}`,
                streaming: true,
                autoHide: false,
            });
            return;
        }
        if (phase === 'chunk') {
            isStreaming = true;
            streamRawBuffer += String(ev.delta || '');
            startTalkMouth();
            const inferred = inferEmotionFromText(streamRawBuffer);
            setPetFrame({ state: 'talk', emotion: inferred.emotion });
            showBubble({
                text: streamRawBuffer,
                stateText: '',
                streaming: true,
                autoHide: false,
            });
            return;
        }
        if (phase === 'done') {
            isStreaming = false;
            stopTalkMouth();
            const finalText = ev.fullContent || streamRawBuffer;
            const inferred = inferEmotionFromText(finalText);
            setPetFrame({ state: '', emotion: inferred.emotion }, { showBadge: true, inferred: inferred.inferred });
            updateSessionUi({ statusText: '刚刚回复完成 · 点击查看完整解析', streaming: false });
            if (finalText) {
                showBubble({
                    text: finalText,
                    stateText: '点击气泡回到 UniStudy 查看完整排版',
                    streaming: false,
                    autoHide: true,
                });
            }
            return;
        }
        if (phase === 'error') {
            isStreaming = false;
            stopTalkMouth();
            setPetFrame({ state: 'error', emotion: 'concerned' }, { showBadge: true });
            updateSessionUi({ statusText: '回复发生错误', streaming: false });
            showBubble({
                text: ev.message || '请求出错了，请回主窗口查看详情。',
                error: true,
                streaming: false,
                autoHide: true,
            });
            return;
        }
        if (phase === 'aborted') {
            isStreaming = false;
            stopTalkMouth();
            setPetFrame({ state: '', emotion: 'calm' });
            updateSessionUi({ statusText: '已停止当前回复', streaming: false });
            showBubble({
                text: streamRawBuffer || '已停止本次回复。',
                stateText: '已中止',
                streaming: false,
                autoHide: true,
            });
        }
    });

    api.onBubble((payload = {}) => {
        life.wake(false);
        if (payload.emotion) {
            setPetFrame({ emotion: payload.emotion }, { showBadge: true });
        }
        showBubble({
            text: payload.text || '',
            stateText: payload.stateText || '',
            error: payload.error === true,
            autoHide: payload.autoHide !== false,
        });
    });

    api.onWalk((payload = {}) => {
        if (payload?.dir) {
            document.body.dataset.walk = payload.dir;
            backend?.setWalk?.(payload.dir);
        } else {
            delete document.body.dataset.walk;
            backend?.setWalk?.('');
        }
    });

    api.onLanded(() => {
        life.triggerAction('landed');
    });

    api.onVisibility((payload = {}) => {
        const visible = payload?.visible !== false;
        document.body.classList.toggle('is-paused', !visible);
        backend?.setPaused?.(!visible);
        dockVis.update({ visible });
    });

    api.onOpenComposer((payload = {}) => {
        openComposer({ toggle: payload?.toggle === true });
    });

    // ---- Idle & Autonomous Wander Scheduler ---------------------------------

    const idleTimer = setInterval(() => {
        if (document.body.classList.contains('is-paused') || isStreaming || isDragging) return;
        life.tickIdle();
        if (prefs.wander && life.phase === 'awake' && dockMode === 'hidden' && !sessionOpen && Math.random() < 0.25) {
            const bounds = backend?.bounds?.();
            if (bounds) api.requestWalk(bounds);
        }
    }, 15000);

    // Expose tiny test hook for Playwright Electron visual verification
    window.__UNISTUDY_DESKPET__ = {
        getState: () => ({
            outfitId: currentOutfit?.id || '',
            backendKind: backend?.kind || '',
            dockMode,
            sessionOpen,
            bubbleVisible: !bubbleEl.hidden,
            bubbleText: bubbleTextEl.textContent,
            phase: life.phase,
            bounds: backend?.bounds?.() || null,
            head: backend?.head?.() || null,
        }),
        openComposer: () => openComposer(),
        closeComposer: () => closeComposer(),
        setDockPill: () => setDockMode('pill'),
        showPreviewBubble: (text, emotion = 'happy') => {
            setPetFrame({ emotion }, { showBadge: true });
            showBubble({ text, stateText: '点击气泡回到 UniStudy 查看完整解析', autoHide: false });
        },
        triggerAction: (name) => life.triggerAction(name),
    };

    window.addEventListener('beforeunload', () => {
        clearInterval(idleTimer);
        clearTimeout(idlePowerTimer);
        clearInterval(zzzTimer);
        stopTalkMouth();
        dockVis.dispose();
        backend?.destroy?.();
    });

    // Initial mount & friendly greeting
    await mountOutfit(currentOutfit);
    updateSessionUi();
    // 亮相：从脚底弹出来，落稳后开心地蹦一下（系统要求减少动态效果时跳过）。
    const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches === true;
    if (!reduceMotion) {
        document.body.classList.add('is-entering');
        setTimeout(() => document.body.classList.remove('is-entering'), 720);
        setTimeout(() => life.triggerAction('cheer'), 520);
    }
    if (!prefs.doNotDisturb) {
        let greetingText = `嗨！我是 ${currentContext.agentName || 'Unico'} 的桌面伴学宠 Unico～双击我可以随时提问，右键可换装哦！`;
        let greetingState = '支持拖到屏幕边缘贴边 / 藏边 · Ctrl+滚轮缩放';
        if (currentContext.focusStatus === 'running') {
            greetingText = `正在陪你专注${currentContext.focusGoal ? `：${currentContext.focusGoal}` : ''}，加油～`;
            greetingState = currentContext.focusRemainingMinutes > 0
                ? `专注中 · 约剩 ${currentContext.focusRemainingMinutes} 分钟`
                : '专注进行中';
        } else if (Number(currentContext.fsrsDueCount || 0) > 0) {
            greetingText = `嗨！今天还有 ${currentContext.fsrsDueCount} 张复习卡到期了，点我可以回工作台开练～`;
            greetingState = '双击随时提问 · 右键可换装';
        }
        showBubble({
            text: greetingText,
            stateText: greetingState,
            autoHide: true,
        });
    }
}

void bootstrapDeskpet();
