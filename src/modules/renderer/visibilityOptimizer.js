// modules/renderer/visibilityOptimizer.js

/**
 * 视界优化器（融合 VCPChat 2026-09-25 墓碑冻结、事件驱动 rAF/Timer 与 Pixi v8 配额调度）
 *
 * 支持暂停与恢复的动态资源：
 * 1. Web Animations API (element.animate + animationstart 捕获)
 * 2. CSS @keyframes 动画（同步 .render-paused / .vcp-paused 屏障）
 * 3. anime.js（由 animation.js 注册）
 * 4. Three.js（由 animation.js 注册）
 * 5. Pixi v8 Application（每对话根活跃热区配额，离开冻结，超额淘汰冷区）
 * 6. Canvas + 事件驱动可暂停 rAF / setTimeout / setInterval
 * 7. video / audio 媒体元素、SVG SMIL 动画、GIF/WebP 动图
 */

const visibilityOwnerByMessage = new WeakMap();
const animateInterceptorByPrototype = new WeakMap();

function acquireElementAnimateInterceptor(elementPrototype) {
    if (!elementPrototype || typeof elementPrototype.animate !== 'function') return () => {};

    let realmState = animateInterceptorByPrototype.get(elementPrototype);
    if (!realmState) {
        const originalAnimate = elementPrototype.animate;
        realmState = { originalAnimate, users: 0 };
        animateInterceptorByPrototype.set(elementPrototype, realmState);
        elementPrototype.animate = function (keyframes, options) {
            const animation = originalAnimate.call(this, keyframes, options);
            const messageItem = this.closest?.('.message-item');
            visibilityOwnerByMessage.get(messageItem)?.captureWebAnimation(messageItem, animation);
            return animation;
        };
    }
    realmState.users += 1;

    let released = false;
    return () => {
        if (released) return;
        released = true;
        realmState.users = Math.max(0, realmState.users - 1);
        if (realmState.users === 0) {
            if (elementPrototype.animate !== realmState.originalAnimate) {
                elementPrototype.animate = realmState.originalAnimate;
            }
            animateInterceptorByPrototype.delete(elementPrototype);
        }
    };
}

export function createVisibilityOptimizer() {
    let publicApi = null;
    let releaseElementAnimateInterceptor = null;

    const messageAnimationStates = new WeakMap();
    const observedMessages = new Set();
    const scanTimers = new Map();

    let visibilityObserver = null;
    let chatContainerRef = null;
    let ownerWindow = null;

    const CONFIG = {
        rootMargin: '200px 0px',
        threshold: 0,
        batchProcessDelay: 50,
        scanDelay: 150,
        maxStartedPixiBubbles: 3,
    };

    const pendingPause = new Set();
    const pendingResume = new Set();
    let batchTimer = null;

    const startedPixiMessages = new Set();
    const pixiStartOrder = [];

    function initializeVisibilityOptimizer(chatContainer) {
        if (visibilityObserver) {
            [...observedMessages].forEach(unobserveMessage);
            visibilityObserver.disconnect();
        }

        chatContainerRef = chatContainer;
        ownerWindow = chatContainer?.ownerDocument?.defaultView || (typeof window !== 'undefined' ? window : globalThis);

        releaseElementAnimateInterceptor?.();
        releaseElementAnimateInterceptor = acquireElementAnimateInterceptor(ownerWindow?.Element?.prototype);

        visibilityObserver = new IntersectionObserver((entries) => {
            entries.forEach((entry) => {
                const messageItem = entry.target;
                if (entry.isIntersecting) {
                    pendingPause.delete(messageItem);
                    pendingResume.add(messageItem);
                } else {
                    pendingResume.delete(messageItem);
                    pendingPause.add(messageItem);
                }
            });
            scheduleBatchProcess();
        }, {
            root: chatContainer,
            rootMargin: CONFIG.rootMargin,
            threshold: CONFIG.threshold,
        });

        chatContainer?.querySelectorAll?.('.message-item').forEach(observeMessage);
        console.debug('[VisibilityOptimizer] Initialized with global interceptors');
    }

    function captureWebAnimation(messageItem, animation) {
        const state = messageAnimationStates.get(messageItem);
        if (!state) return;
        if (!state.webAnimations.includes(animation)) {
            state.webAnimations.push(animation);
        }
        if (state.isPaused) {
            requestAnimationFrame(() => {
                if (state.isPaused && animation.playState === 'running') {
                    try {
                        animation.pause();
                    } catch (_error) {
                        // ignore
                    }
                }
            });
        }
    }

    function scheduleBatchProcess() {
        if (batchTimer) return;
        batchTimer = setTimeout(() => {
            batchTimer = null;

            // 先暂停离开视界的气泡以优先释放资源
            pendingPause.forEach(pauseMessageAnimations);
            pendingPause.clear();

            pendingResume.forEach(resumeMessageAnimations);
            pendingResume.clear();
        }, CONFIG.batchProcessDelay);
    }

    function rememberMessageHeight(messageItem) {
        if (!messageItem || !messageItem.isConnected) return;
        const messageId = messageItem.dataset?.messageId || messageItem.id;
        let height = 0;
        try {
            height = messageItem.offsetHeight;
        } catch (_error) {
            height = 0;
        }
        if (height > 0) {
            messageItem.dataset.vcpMeasuredHeight = String(height);
            messageItem.style.containIntrinsicSize = `auto ${height}px`;
            if (typeof window !== 'undefined' && typeof window.pretextBridge?.rememberHeight === 'function' && messageId) {
                try {
                    window.pretextBridge.rememberHeight(messageId, height);
                } catch (_error) {
                    // 高度回写失败不影响主流程
                }
            }
            return;
        }

        // 若尚未测量到正高度，兼容 Pretext 预算缓存兜底
        if (!messageItem.style.containIntrinsicSize || messageItem.style.containIntrinsicSize === 'auto 100px') {
            const cachedHeight = typeof window !== 'undefined' && typeof window.pretextBridge?.getCachedHeight === 'function'
                ? window.pretextBridge.getCachedHeight(messageId)
                : null;
            if (cachedHeight != null && cachedHeight > 0) {
                messageItem.style.containIntrinsicSize = `auto ${cachedHeight}px`;
            }
        }
    }

    function observeMessage(messageItem) {
        if (!visibilityObserver || !messageItem) return;
        visibilityOwnerByMessage.set(messageItem, publicApi);
        observedMessages.add(messageItem);

        if (!messageAnimationStates.has(messageItem)) {
            messageAnimationStates.set(messageItem, {
                animeInstances: [],
                threeContexts: [],
                pixiContexts: [],
                webAnimations: [],
                canvasContexts: [],
                mediaElements: [],
                svgElements: [],
                gifImages: [],
                mutationObserver: null,
                animationStartHandler: null,
                pausedRAFCallbacks: [],
                activePausableTimers: new Set(),
                isPaused: false,
                isInitialized: false,
                pixiStarted: false,
            });
        }

        const state = messageAnimationStates.get(messageItem);

        if (!state.mutationObserver && typeof MutationObserver !== 'undefined') {
            state.mutationObserver = new MutationObserver((mutations) => {
                let needsRescan = false;
                mutations.forEach((m) => {
                    m.addedNodes.forEach((node) => {
                        if (node.nodeType !== 1) return;
                        const name = node.nodeName;
                        if (name === 'CANVAS' || name === 'VIDEO' || name === 'AUDIO' || name === 'SVG' || name === 'IMG') {
                            needsRescan = true;
                        }
                        if (!needsRescan && node.querySelector) {
                            if (node.querySelector('canvas, video, audio, svg, img')) {
                                needsRescan = true;
                            }
                        }
                    });
                });

                if (needsRescan) {
                    scanAnimatedElements(messageItem);
                    if (state.isPaused) {
                        applyPauseToState(messageItem, state);
                    }
                }
            });
            state.mutationObserver.observe(messageItem, { childList: true, subtree: true });
        }

        if (!state.animationStartHandler) {
            state.animationStartHandler = () => {
                if (!state.isPaused || !messageItem.isConnected) return;
                try {
                    const currentAnimations = messageItem.getAnimations?.({ subtree: true }) || [];
                    currentAnimations.forEach((animation) => {
                        if (!state.webAnimations.includes(animation)) {
                            state.webAnimations.push(animation);
                        }
                        if (animation.playState === 'running') {
                            animation.pause();
                        }
                    });
                } catch (_error) {
                    // CSS .render-paused / .vcp-paused 屏障会负责兜底暂停
                }
            };
            messageItem.addEventListener('animationstart', state.animationStartHandler, true);
        }

        visibilityObserver.observe(messageItem);
        rememberMessageHeight(messageItem);

        const messageWindow = messageItem.ownerDocument?.defaultView || ownerWindow || globalThis;
        const existingScanTimer = scanTimers.get(messageItem);
        if (existingScanTimer) {
            existingScanTimer.window.clearTimeout(existingScanTimer.id);
        }
        const scanTimer = messageWindow.setTimeout(() => {
            scanTimers.delete(messageItem);
            if (!observedMessages.has(messageItem) || visibilityOwnerByMessage.get(messageItem) !== publicApi) {
                return;
            }
            scanAnimatedElements(messageItem);
            rememberMessageHeight(messageItem);
        }, CONFIG.scanDelay);
        scanTimers.set(messageItem, { id: scanTimer, window: messageWindow });
    }

    function scanAnimatedElements(messageItem) {
        const state = messageAnimationStates.get(messageItem);
        if (!state) return;

        const contentDiv = messageItem.querySelector('.md-content');
        if (!contentDiv) return;

        try {
            const allWebAnims = messageItem.getAnimations?.({ subtree: true }) || [];
            allWebAnims.forEach((anim) => {
                if (!state.webAnimations.includes(anim)) {
                    state.webAnimations.push(anim);
                }
            });
        } catch (_error) {
            // ignore in environments without getAnimations
        }

        state.mediaElements = Array.from(contentDiv.querySelectorAll('video, audio'));
        state.svgElements = Array.from(contentDiv.querySelectorAll('svg'));
        state.gifImages = Array.from(contentDiv.querySelectorAll('img[src$=".gif"], img[src$=".webp"]'));

        const canvases = contentDiv.querySelectorAll('canvas');
        canvases.forEach((canvas) => {
            const existingCtx = state.canvasContexts.find((c) => c.canvas === canvas);
            if (!existingCtx) {
                state.canvasContexts.push({
                    canvas,
                    isRegistered: false,
                    isPaused: false,
                });
            }
        });

        state.isInitialized = true;

        if (typeof window !== 'undefined' && window.__UNISTUDY_DEBUG_VISIBILITY__) {
            const stats = {
                webAnims: state.webAnimations.length,
                anime: state.animeInstances.length,
                three: state.threeContexts.length,
                pixi: state.pixiContexts.length,
                canvas: state.canvasContexts.length,
                media: state.mediaElements.length,
                svg: state.svgElements.length,
                gifs: state.gifImages.length,
            };
            const total = Object.values(stats).reduce((a, b) => a + b, 0);
            if (total > 0) {
                console.debug(`[VisibilityOptimizer] Scanned ${messageItem.dataset?.messageId}:`, stats);
            }
        }
    }

    function destroyPixiContext(context) {
        if (!context || context.isDestroyed) return;
        context.isDestroyed = true;
        try {
            context.destroy?.();
        } catch (error) {
            console.warn('[VisibilityOptimizer] Pixi context destroy failed:', error);
        }
    }

    function releasePixiMessageSlot(messageItem) {
        if (!startedPixiMessages.delete(messageItem)) return;
        const index = pixiStartOrder.indexOf(messageItem);
        if (index >= 0) pixiStartOrder.splice(index, 1);
    }

    function destroyPixiForMessage(messageItem, state, releaseSlot = true) {
        if (!state?.pixiContexts) return;
        state.pixiContexts.forEach(destroyPixiContext);
        state.pixiContexts.length = 0;
        state.pixiStarted = false;
        if (releaseSlot) releasePixiMessageSlot(messageItem);
    }

    function acquirePixiMessageSlot(messageItem, state) {
        if (!messageItem || !state || !isMessageInHotZone(messageItem)) return false;
        if (state.pixiStarted) return true;

        const effectiveLimit = messageItem.dataset?.vcpInitialLoad === 'true'
            ? Math.min(1, CONFIG.maxStartedPixiBubbles)
            : CONFIG.maxStartedPixiBubbles;

        while (startedPixiMessages.size >= effectiveLimit) {
            const candidate = pixiStartOrder.find((item) => {
                const candidateState = messageAnimationStates.get(item);
                return candidateState && !isMessageInHotZone(item);
            });
            if (!candidate) return false;

            const candidateState = messageAnimationStates.get(candidate);
            destroyPixiForMessage(candidate, candidateState);
        }

        state.pixiStarted = true;
        startedPixiMessages.add(messageItem);
        pixiStartOrder.push(messageItem);
        return true;
    }

    function resumePixiIfEligible(messageItem, state) {
        const liveContexts = state.pixiContexts.filter((ctx) => !ctx.isDestroyed);
        if (liveContexts.length === 0) return;

        if (!acquirePixiMessageSlot(messageItem, state)) {
            if (isMessageInHotZone(messageItem)) {
                destroyPixiForMessage(messageItem, state, false);
                messageItem.dataset.vcpPixiSuppressed = 'true';
            }
            return;
        }

        delete messageItem.dataset.vcpPixiSuppressed;
        liveContexts.forEach((ctx) => {
            if (ctx.isReady !== false && ctx.isPaused && !ctx.isDestroyed) {
                ctx.resume?.();
                ctx.isPaused = false;
            }
        });
    }

    function destroyPixiMessage(messageItem) {
        const state = messageAnimationStates.get(messageItem);
        if (!state) return;
        destroyPixiForMessage(messageItem, state);
    }

    function flushPausedRAFCallbacks(messageItem, state) {
        if (!state?.pausedRAFCallbacks?.length || !messageItem?.isConnected) return;
        const callbacks = state.pausedRAFCallbacks.splice(0);
        callbacks.forEach((callback) => {
            requestAnimationFrame((timestamp) => {
                const latestState = messageAnimationStates.get(messageItem);
                if (!latestState || latestState.isPaused || !messageItem.isConnected) {
                    if (latestState && latestState.isPaused && messageItem.isConnected) {
                        latestState.pausedRAFCallbacks.push(callback);
                    }
                    return;
                }
                callback(timestamp);
            });
        });
    }

    function resumePausableTimers(state) {
        if (!state?.activePausableTimers?.size) return;
        state.activePausableTimers.forEach((timer) => {
            if (timer && typeof timer.resume === 'function') {
                timer.resume();
            }
        });
    }

    function cleanupFinishedAnimations(state) {
        if (state.webAnimations.length > 0) {
            state.webAnimations = state.webAnimations.filter((anim) => {
                try {
                    return anim.playState !== 'finished' && anim.playState !== 'idle';
                } catch (_error) {
                    return false;
                }
            });
        }

        if (state.animeInstances.length > 0) {
            state.animeInstances = state.animeInstances.filter((anim) => {
                try {
                    return !anim.completed;
                } catch (_error) {
                    return false;
                }
            });
        }
    }

    function pauseMessageAnimations(messageItem) {
        const state = messageAnimationStates.get(messageItem);
        if (!state || state.isPaused) return;

        if (!state.isInitialized) {
            scanAnimatedElements(messageItem);
        }

        cleanupFinishedAnimations(state);
        rememberMessageHeight(messageItem);
        applyPauseToState(messageItem, state);
        state.isPaused = true;
    }

    function applyPauseToState(messageItem, state) {
        // 1. CSS 同步冻结屏障（同时维护 UniStudy render-paused 与 VCPChat vcp-paused 类名）
        messageItem.classList.add('render-paused', 'vcp-paused');

        // 2. Web Animations API
        try {
            const currentAnims = messageItem.getAnimations?.({ subtree: true }) || [];
            currentAnims.forEach((anim) => {
                if (!state.webAnimations.includes(anim)) {
                    state.webAnimations.push(anim);
                }
            });
        } catch (_error) { /* ignore */ }

        state.webAnimations.forEach((anim) => {
            try {
                if (anim.playState === 'running') {
                    anim.pause();
                }
            } catch (_error) { /* ignore */ }
        });

        // 3. anime.js 实例
        state.animeInstances.forEach((anim) => {
            try {
                if (anim && !anim.paused) {
                    anim.pause();
                }
            } catch (_error) { /* ignore */ }
        });

        // 4. Three.js 渲染循环
        state.threeContexts.forEach((ctx) => {
            if (!ctx.isPaused) {
                if (ctx.animationId) {
                    cancelAnimationFrame(ctx.animationId);
                }
                if (ctx.renderer?.setAnimationLoop) {
                    ctx.renderer.setAnimationLoop(null);
                }
                ctx.isPaused = true;
            }
        });

        // 5. Pixi：冻结 ticker，保留已启动实例配额直到被冷区淘汰或消息销毁
        state.pixiContexts.forEach((ctx) => {
            if (!ctx.isDestroyed) {
                ctx.pause?.();
                ctx.isPaused = true;
            }
        });

        // 6. Canvas + rAF 动画
        state.canvasContexts.forEach((ctx) => {
            if (!ctx.isPaused) {
                if (ctx.pauseCallback) {
                    ctx.pauseCallback();
                }
                ctx.canvas.style.visibility = 'hidden';
                ctx.canvas.dataset.renderPaused = 'true';
                ctx.canvas.dataset.vcpPaused = 'true';
                ctx.isPaused = true;
            }
        });

        // 7. 视频 / 音频
        state.mediaElements.forEach((media) => {
            if (media.isConnected && !media.paused) {
                media.dataset.wasPlayingBeforePause = 'true';
                media.pause();
            }
        });

        // 8. SVG SMIL 动画
        state.svgElements.forEach((svg) => {
            try {
                if (svg.pauseAnimations) svg.pauseAnimations();
            } catch (_error) { /* ignore */ }
        });

        // 9. GIF / WebP 动图
        state.gifImages.forEach((img) => {
            if (img.isConnected) {
                img.style.visibility = 'hidden';
            }
        });
    }

    function resumeMessageAnimations(messageItem) {
        const state = messageAnimationStates.get(messageItem);
        if (!state) return;

        rememberMessageHeight(messageItem);

        if (!state.isPaused) {
            resumePixiIfEligible(messageItem, state);
            return;
        }

        // 1. 移除 CSS 暂停屏障
        messageItem.classList.remove('render-paused', 'vcp-paused');

        // 2. Web Animations API
        state.webAnimations.forEach((anim) => {
            try {
                if (anim.playState === 'paused') {
                    anim.play();
                }
            } catch (_error) { /* ignore */ }
        });

        // 3. anime.js 实例
        state.animeInstances.forEach((anim) => {
            try {
                if (anim?.paused) {
                    anim.play();
                }
            } catch (_error) { /* ignore */ }
        });

        // 4. Three.js 渲染循环
        state.threeContexts.forEach((ctx) => {
            if (ctx.isPaused) {
                ctx.isPaused = false;
                if (ctx.renderLoop) {
                    ctx.renderLoop();
                }
            }
        });

        // 5. Pixi
        resumePixiIfEligible(messageItem, state);

        // 6. Canvas + rAF 动画
        state.canvasContexts.forEach((ctx) => {
            if (ctx.isPaused) {
                if (ctx.resumeCallback) {
                    ctx.resumeCallback();
                }
                ctx.canvas.style.visibility = 'visible';
                delete ctx.canvas.dataset.renderPaused;
                delete ctx.canvas.dataset.vcpPaused;
                ctx.isPaused = false;
            }
        });

        // 7. 视频 / 音频
        state.mediaElements.forEach((media) => {
            if (media.isConnected && media.dataset.wasPlayingBeforePause === 'true') {
                media.play().catch(() => {});
                delete media.dataset.wasPlayingBeforePause;
            }
        });

        // 8. SVG SMIL 动画
        state.svgElements.forEach((svg) => {
            try {
                if (svg.unpauseAnimations) svg.unpauseAnimations();
            } catch (_error) { /* ignore */ }
        });

        // 9. GIF / WebP 动图
        state.gifImages.forEach((img) => {
            if (img.isConnected) {
                img.style.visibility = 'visible';
            }
        });

        state.isPaused = false;
        flushPausedRAFCallbacks(messageItem, state);
        resumePausableTimers(state);
    }

    function registerAnimeInstance(messageItem, animeInstance) {
        if (!messageItem || !animeInstance) return;
        const state = messageAnimationStates.get(messageItem);
        if (!state) return;

        if (!state.animeInstances.includes(animeInstance)) {
            state.animeInstances.push(animeInstance);
        }
        if (state.isPaused) {
            try { animeInstance.pause(); } catch (_error) { /* ignore */ }
        }
    }

    function registerPixiContext(messageItem, context) {
        if (!messageItem || !context) return;
        const state = messageAnimationStates.get(messageItem);
        if (!state) {
            destroyPixiContext(context);
            return;
        }

        if (!state.pixiContexts.includes(context)) {
            context.isPaused = true;
            state.pixiContexts.push(context);
        }

        context.pause?.();
        context.isPaused = true;
        if (!state.isPaused) {
            resumePixiIfEligible(messageItem, state);
        }
    }

    function registerThreeContext(messageItem, context) {
        if (!messageItem || !context) return;
        const state = messageAnimationStates.get(messageItem);
        if (!state) return;

        if (!state.threeContexts.includes(context)) {
            context.isPaused = false;
            state.threeContexts.push(context);
        }
        if (state.isPaused) {
            if (context.animationId) {
                cancelAnimationFrame(context.animationId);
            }
            if (context.renderer?.setAnimationLoop) {
                context.renderer.setAnimationLoop(null);
            }
            context.isPaused = true;
        }
    }

    function registerCanvasAnimation(messageItem, context) {
        if (!messageItem || !context?.canvas) return;
        const state = messageAnimationStates.get(messageItem);
        if (!state) return;

        let canvasCtx = state.canvasContexts.find((c) => c.canvas === context.canvas);
        if (!canvasCtx) {
            canvasCtx = {
                canvas: context.canvas,
                isRegistered: true,
                isPaused: false,
            };
            state.canvasContexts.push(canvasCtx);
        }

        canvasCtx.pauseCallback = context.pauseCallback;
        canvasCtx.resumeCallback = context.resumeCallback;
        canvasCtx.isRegistered = true;

        if (state.isPaused && !canvasCtx.isPaused) {
            if (canvasCtx.pauseCallback) {
                canvasCtx.pauseCallback();
            }
            canvasCtx.canvas.style.visibility = 'hidden';
            canvasCtx.canvas.dataset.renderPaused = 'true';
            canvasCtx.canvas.dataset.vcpPaused = 'true';
            canvasCtx.isPaused = true;
        }
    }

    function isMessagePaused(messageItem) {
        if (!messageItem) return false;
        const state = messageAnimationStates.get(messageItem);
        return state ? state.isPaused : false;
    }

    function createPausableRAF(messageItem) {
        const wrappedRAF = (callback) => {
            const state = messageAnimationStates.get(messageItem);
            if (!state || !messageItem?.isConnected) {
                return 0;
            }

            if (state.isPaused) {
                // 事件驱动挂起：暂停态不空转轮询 rAF，等 resumeMessageAnimations 唤醒
                state.pausedRAFCallbacks.push(callback);
                return state.pausedRAFCallbacks.length;
            }

            return requestAnimationFrame((timestamp) => {
                const latestState = messageAnimationStates.get(messageItem);
                if (!latestState || !messageItem.isConnected) {
                    return;
                }
                if (latestState.isPaused) {
                    latestState.pausedRAFCallbacks.push(callback);
                    return;
                }
                callback(timestamp);
            });
        };
        return wrappedRAF;
    }

    function createPausableTimerAPI(messageItem) {
        const getState = () => messageAnimationStates.get(messageItem);
        const timerHost = messageItem?.ownerDocument?.defaultView || ownerWindow || globalThis;

        const createTimerRecord = (type, callback, delay, args, repeat) => {
            const state = getState();
            const record = {
                type,
                callback,
                delay: Math.max(0, Number(delay) || 0),
                args,
                repeat,
                nativeId: null,
                canceled: false,
                pendingFire: false,
                resume() {
                    if (record.canceled) return;
                    if (record.pendingFire) {
                        record.pendingFire = false;
                        record.fire();
                    } else if (record.repeat && !record.nativeId) {
                        record.schedule();
                    }
                },
                schedule() {
                    if (record.canceled) return;
                    const latestState = getState();
                    if (!latestState || !messageItem?.isConnected) {
                        record.cancel();
                        return;
                    }
                    if (latestState.isPaused) {
                        record.pendingFire = true;
                        return;
                    }
                    record.nativeId = timerHost.setTimeout(() => {
                        record.nativeId = null;
                        record.fire();
                    }, record.delay);
                },
                fire() {
                    if (record.canceled) return;
                    const latestState = getState();
                    if (!latestState || !messageItem?.isConnected) {
                        record.cancel();
                        return;
                    }
                    if (latestState.isPaused) {
                        record.pendingFire = true;
                        return;
                    }
                    try {
                        record.callback(...record.args);
                    } finally {
                        if (record.repeat && !record.canceled) {
                            record.schedule();
                        } else if (!record.repeat) {
                            latestState.activePausableTimers.delete(record);
                        }
                    }
                },
                cancel() {
                    record.canceled = true;
                    record.pendingFire = false;
                    if (record.nativeId) {
                        timerHost.clearTimeout(record.nativeId);
                        record.nativeId = null;
                    }
                    const latestState = getState();
                    latestState?.activePausableTimers?.delete(record);
                },
            };

            state?.activePausableTimers?.add(record);
            record.schedule();
            return record;
        };

        return {
            setTimeout(callback, delay, ...args) {
                return createTimerRecord('timeout', callback, delay, args, false);
            },
            clearTimeout(record) {
                if (record && typeof record.cancel === 'function') {
                    record.cancel();
                } else {
                    timerHost.clearTimeout(record);
                }
            },
            setInterval(callback, delay, ...args) {
                return createTimerRecord('interval', callback, delay, args, true);
            },
            clearInterval(record) {
                if (record && typeof record.cancel === 'function') {
                    record.cancel();
                } else {
                    timerHost.clearInterval(record);
                }
            },
        };
    }

    function unobserveMessage(messageItem) {
        if (visibilityObserver && messageItem) {
            visibilityObserver.unobserve(messageItem);
        }

        const scanTimer = scanTimers.get(messageItem);
        if (scanTimer) {
            scanTimer.window.clearTimeout(scanTimer.id);
            scanTimers.delete(messageItem);
        }

        const state = messageAnimationStates.get(messageItem);
        if (state) {
            if (state.mutationObserver) {
                state.mutationObserver.disconnect();
                state.mutationObserver = null;
            }
            if (state.animationStartHandler) {
                messageItem.removeEventListener('animationstart', state.animationStartHandler, true);
                state.animationStartHandler = null;
            }
            if (state.pausedRAFCallbacks) {
                state.pausedRAFCallbacks.length = 0;
            }
            if (state.activePausableTimers) {
                state.activePausableTimers.forEach((timer) => {
                    if (timer && typeof timer.cancel === 'function') {
                        timer.cancel();
                    }
                });
                state.activePausableTimers.clear();
            }

            state.threeContexts.forEach((ctx) => {
                if (ctx.animationId) cancelAnimationFrame(ctx.animationId);
                if (ctx.renderer?.dispose) ctx.renderer.dispose();
            });

            destroyPixiForMessage(messageItem, state);

            state.webAnimations.forEach((anim) => {
                try { anim.cancel(); } catch (_error) { /* ignore */ }
            });

            messageAnimationStates.delete(messageItem);
        }

        if (visibilityOwnerByMessage.get(messageItem) === publicApi) {
            visibilityOwnerByMessage.delete(messageItem);
        }
        observedMessages.delete(messageItem);
        pendingPause.delete(messageItem);
        pendingResume.delete(messageItem);
    }

    function isMessageInHotZone(messageItem, margin = 200) {
        if (!messageItem || !chatContainerRef || !messageItem.isConnected) return false;
        try {
            const containerRect = chatContainerRef.getBoundingClientRect();
            const rect = messageItem.getBoundingClientRect();
            return (
                rect.bottom > containerRect.top - margin
                && rect.top < containerRect.bottom + margin
            );
        } catch (_error) {
            return false;
        }
    }

    function recheckVisibility() {
        if (!chatContainerRef) return;
        const margin = 200;
        chatContainerRef.querySelectorAll('.message-item').forEach((item) => {
            if (isMessageInHotZone(item, margin)) {
                resumeMessageAnimations(item);
            } else {
                pauseMessageAnimations(item);
            }
        });
    }

    function getVisibilityOptimizerDebugSnapshot() {
        const totals = {
            observedMessages: 0,
            pausedMessages: 0,
            webAnimations: 0,
            animeInstances: 0,
            threeContexts: 0,
            pixiContexts: 0,
            canvasContexts: 0,
            mediaElements: 0,
            svgElements: 0,
            gifImages: 0,
            pendingPause: pendingPause.size,
            pendingResume: pendingResume.size,
        };

        observedMessages.forEach((messageItem) => {
            const state = messageAnimationStates.get(messageItem);
            if (!state) return;

            totals.observedMessages += 1;
            if (state.isPaused) {
                totals.pausedMessages += 1;
            }
            totals.webAnimations += state.webAnimations.length;
            totals.animeInstances += state.animeInstances.length;
            totals.threeContexts += state.threeContexts.length;
            totals.pixiContexts += state.pixiContexts.length;
            totals.canvasContexts += state.canvasContexts.length;
            totals.mediaElements += state.mediaElements.length;
            totals.svgElements += state.svgElements.length;
            totals.gifImages += state.gifImages.length;
        });

        return totals;
    }

    function destroyVisibilityOptimizer() {
        if (visibilityObserver) {
            [...observedMessages].forEach(unobserveMessage);
            visibilityObserver.disconnect();
            visibilityObserver = null;
        }

        releaseElementAnimateInterceptor?.();
        releaseElementAnimateInterceptor = null;

        if (batchTimer) {
            clearTimeout(batchTimer);
            batchTimer = null;
        }

        pendingPause.clear();
        pendingResume.clear();
        startedPixiMessages.clear();
        pixiStartOrder.length = 0;
        [...observedMessages].forEach(unobserveMessage);
        scanTimers.forEach((timer) => timer.window.clearTimeout(timer.id));
        scanTimers.clear();
        chatContainerRef = null;
        ownerWindow = null;

        console.debug('[VisibilityOptimizer] Destroyed');
    }

    publicApi = Object.freeze({
        initializeVisibilityOptimizer,
        observeMessage,
        pauseMessageAnimations,
        resumeMessageAnimations,
        registerAnimeInstance,
        registerThreeContext,
        registerPixiContext,
        registerCanvasAnimation,
        destroyPixiMessage,
        isMessagePaused,
        createPausableRAF,
        createPausableTimerAPI,
        unobserveMessage,
        isMessageInHotZone,
        recheckVisibility,
        getVisibilityOptimizerDebugSnapshot,
        destroyVisibilityOptimizer,
        captureWebAnimation,
    });

    return publicApi;
}

// Default module-level singleton preserving full backwards compatibility with UniStudy imports.
const defaultOptimizer = createVisibilityOptimizer();

export const initializeVisibilityOptimizer = defaultOptimizer.initializeVisibilityOptimizer;
export const observeMessage = defaultOptimizer.observeMessage;
export const pauseMessageAnimations = defaultOptimizer.pauseMessageAnimations;
export const resumeMessageAnimations = defaultOptimizer.resumeMessageAnimations;
export const registerAnimeInstance = defaultOptimizer.registerAnimeInstance;
export const registerThreeContext = defaultOptimizer.registerThreeContext;
export const registerPixiContext = defaultOptimizer.registerPixiContext;
export const registerCanvasAnimation = defaultOptimizer.registerCanvasAnimation;
export const destroyPixiMessage = defaultOptimizer.destroyPixiMessage;
export const isMessagePaused = defaultOptimizer.isMessagePaused;
export const createPausableRAF = defaultOptimizer.createPausableRAF;
export const createPausableTimerAPI = defaultOptimizer.createPausableTimerAPI;
export const unobserveMessage = defaultOptimizer.unobserveMessage;
export const isMessageInHotZone = defaultOptimizer.isMessageInHotZone;
export const recheckVisibility = defaultOptimizer.recheckVisibility;
export const getVisibilityOptimizerDebugSnapshot = defaultOptimizer.getVisibilityOptimizerDebugSnapshot;
export const destroyVisibilityOptimizer = defaultOptimizer.destroyVisibilityOptimizer;
