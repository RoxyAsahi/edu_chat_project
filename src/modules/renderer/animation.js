// modules/renderer/animation.js
/**
 * 动画与内联脚本执行沙箱（融合 VCPChat 2026-09-25 消息级 shadowDocument、可暂停 Timer/rAF、Pixi v8 与 Three.js 清理）
 */

import * as defaultVisibilityOptimizer from './visibilityOptimizer.js';
import { installOfflineOrbitControls, normalizeThreeJsCodeImports } from './contentProcessor.js';

const VENDOR_THREE_SRC = '../../vendor/three.min.js';
const VENDOR_ANIME_SRC = '../../vendor/anime.min.js';
const VENDOR_PIXI_SRC = '../../vendor/pixi.min.js';
const VENDOR_PIXI_UNSAFE_EVAL_SRC = '../../vendor/pixi-unsafe-eval.min.js';

function getLoadedScriptsSet() {
    if (typeof window === 'undefined') return new Set();
    if (!window._loadedRendererScripts) {
        window._loadedRendererScripts = new Set();
    }
    if (window.PIXI) {
        window._loadedRendererScripts.add(VENDOR_PIXI_SRC);
    }
    if (window.THREE) {
        window._loadedRendererScripts.add(VENDOR_THREE_SRC);
    }
    return window._loadedRendererScripts;
}

function replaceCdnUrls(scriptContent) {
    if (!scriptContent || typeof scriptContent !== 'string') {
        return scriptContent;
    }

    let processed = scriptContent;

    const threeJsPatterns = [
        /https?:\/\/cdnjs\.cloudflare\.com\/ajax\/libs\/three\.js\/[^'"`);\s]*/gi,
        /https?:\/\/cdn\.jsdelivr\.net\/npm\/three(?:@[^\/'"`);\s]+)?\/[^'"`);\s]*/gi,
        /https?:\/\/unpkg\.com\/three(?:@[^\/'"`);\s]+)?\/[^'"`);\s]*/gi,
    ];
    threeJsPatterns.forEach((pattern) => {
        processed = processed.replace(pattern, VENDOR_THREE_SRC);
    });

    const animeJsPatterns = [
        /https?:\/\/cdnjs\.cloudflare\.com\/ajax\/libs\/animejs\/[^'"`);\s]*/gi,
        /https?:\/\/cdn\.jsdelivr\.net\/npm\/animejs(?:@[^\/'"`);\s]+)?\/[^'"`);\s]*/gi,
        /https?:\/\/unpkg\.com\/animejs(?:@[^\/'"`);\s]+)?\/[^'"`);\s]*/gi,
    ];
    animeJsPatterns.forEach((pattern) => {
        processed = processed.replace(pattern, VENDOR_ANIME_SRC);
    });

    const pixiJsPatterns = [
        /https?:\/\/cdnjs\.cloudflare\.com\/ajax\/libs\/pixi\.js\/[^'"`);\s]*/gi,
        /https?:\/\/cdn\.jsdelivr\.net\/npm\/pixi\.js(?:@[^\/'"`);\s]+)?\/[^'"`);\s]*/gi,
        /https?:\/\/unpkg\.com\/pixi\.js(?:@[^\/'"`);\s]+)?\/[^'"`);\s]*/gi,
    ];
    pixiJsPatterns.forEach((pattern) => {
        processed = processed.replace(pattern, VENDOR_PIXI_SRC);
    });

    const genericCdnPatterns = [
        { pattern: /https?:\/\/[^'"`);\s]*(?:three\.js|three)[^'"`);\s]*\/[^'"`);\s]*\.js(?:\?[^'"`);\s]*)?/gi, replacement: VENDOR_THREE_SRC },
        { pattern: /https?:\/\/[^'"`);\s]*(?:animejs|anime)[^'"`);\s]*\/[^'"`);\s]*\.js(?:\?[^'"`);\s]*)?/gi, replacement: VENDOR_ANIME_SRC },
        { pattern: /https?:\/\/[^'"`);\s]*(?:pixi\.js|pixijs|pixi)[^'"`);\s]*\/[^'"`);\s]*\.js(?:\?[^'"`);\s]*)?/gi, replacement: VENDOR_PIXI_SRC },
    ];
    genericCdnPatterns.forEach(({ pattern, replacement }) => {
        processed = processed.replace(pattern, replacement);
    });

    return processed;
}

const trackedThreeInstances = new Map();
const visibilityOwnerByContent = new WeakMap();
let isThreePatched = false;

function patchThreeJS() {
    if (isThreePatched || typeof window === 'undefined' || !window.THREE || !window.THREE.WebGLRenderer) return;

    const OriginalWebGLRenderer = window.THREE.WebGLRenderer;

    window.THREE.WebGLRenderer = function (...args) {
        const renderer = new OriginalWebGLRenderer(...args);

        const originalRender = renderer.render;
        let associatedScene = null;
        let associatedCamera = null;

        renderer.render = function (scene, camera) {
            if (this._disposed) {
                return;
            }
            if (scene && !associatedScene) {
                associatedScene = scene;
            }
            if (camera && !associatedCamera) {
                associatedCamera = camera;
            }
            if (!document.body.contains(this.domElement)) {
                if (!this._disposed) this.dispose();
                return;
            }

            try {
                return originalRender.call(this, scene, camera);
            } catch (error) {
                console.error('[Three.js Safety] Render error caught:', error);
                if (!this._disposed) this.dispose();
                return;
            }
        };

        const originalDispose = renderer.dispose;
        renderer.dispose = function () {
            if (this._disposed) return;
            this._disposed = true;
            // 释放 GPU 资源前断开 MutationObserver，防止离屏 canvas 持有文档引用或泄漏监听器
            this._vcpMutationObserver?.disconnect?.();
            this._vcpMutationObserver = null;
            if (originalDispose) {
                return originalDispose.call(this);
            }
        };

        const observer = new MutationObserver(() => {
            if (document.body.contains(renderer.domElement)) {
                const contentDiv = renderer.domElement.closest('.md-content');
                if (contentDiv) {
                    const resolvedOptimizer = visibilityOwnerByContent.get(contentDiv) || defaultVisibilityOptimizer;
                    if (!trackedThreeInstances.has(contentDiv)) {
                        trackedThreeInstances.set(contentDiv, []);
                    }
                    trackedThreeInstances.get(contentDiv).push({
                        renderer,
                        getScene: () => associatedScene,
                    });

                    const messageItem = contentDiv.closest('.message-item');
                    if (messageItem) {
                        resolvedOptimizer.registerThreeContext?.(messageItem, {
                            renderer,
                            getScene: () => associatedScene,
                            getCamera: () => associatedCamera,
                        });
                    }
                }
                observer.disconnect();
                renderer._vcpMutationObserver = null;
            }
        });

        renderer._vcpMutationObserver = observer;
        observer.observe(document.body, { childList: true, subtree: true });

        return renderer;
    };

    window.THREE.WebGLRenderer.prototype = OriginalWebGLRenderer.prototype;
    isThreePatched = true;
    console.log('[Three.js Patch] THREE.WebGLRenderer patched with safety checks.');
}

function createMessagePixiFacade(messageItem, visibilityOptimizer) {
    const originalPixi = typeof window !== 'undefined' ? window.PIXI : null;
    if (!originalPixi?.Application || !messageItem || !visibilityOptimizer?.registerPixiContext) {
        return originalPixi;
    }

    const OriginalApplication = originalPixi.Application;

    function MessageOwnedApplication(...args) {
        const app = Reflect.construct(
            OriginalApplication,
            args,
            new.target === MessageOwnedApplication ? OriginalApplication : new.target,
        );
        const originalInit = typeof app.init === 'function' ? app.init.bind(app) : null;
        const originalStart = typeof app.start === 'function' ? app.start.bind(app) : null;
        const originalStop = typeof app.stop === 'function' ? app.stop.bind(app) : null;
        const originalDestroy = typeof app.destroy === 'function' ? app.destroy.bind(app) : null;

        const context = {
            app,
            isReady: !originalInit,
            isPaused: true,
            isDestroyed: false,
            pause() {
                if (context.isDestroyed) return;
                try { originalStop?.(); } catch (_error) { /* partially initialized */ }
                try { app.ticker?.stop?.(); } catch (_error) { /* partially initialized */ }
            },
            resume() {
                if (context.isDestroyed || !context.isReady) return;
                try {
                    if (originalStart) originalStart();
                    else app.ticker?.start?.();
                } catch (error) {
                    console.warn('[Animation] Pixi resume failed:', error);
                }
            },
            destroy() {
                if (context.isDestroyed) return;
                context.isDestroyed = true;
                context.pause();
                const canvas = app.canvas || app.view;
                try {
                    originalDestroy?.(
                        { removeView: true },
                        { children: true, texture: true, textureSource: true },
                    );
                } catch (error) {
                    console.warn('[Animation] Pixi destroy failed:', error);
                }
                canvas?.remove?.();
            },
        };

        app.start = () => {
            visibilityOptimizer.registerPixiContext(messageItem, context);
        };
        app.stop = () => {
            context.pause();
            context.isPaused = true;
        };
        app.destroy = (...destroyArgs) => {
            if (context.isDestroyed) return;
            context.isDestroyed = true;
            try {
                originalStop?.();
                app.ticker?.stop?.();
                return originalDestroy?.(...destroyArgs);
            } finally {
                (app.canvas || app.view)?.remove?.();
            }
        };

        if (originalInit) {
            app.init = async (options = {}) => {
                const result = await originalInit({ ...options, autoStart: false });
                context.isReady = true;
                visibilityOptimizer.registerPixiContext(messageItem, context);
                return result;
            };
        }

        visibilityOptimizer.registerPixiContext(messageItem, context);
        return app;
    }

    MessageOwnedApplication.prototype = OriginalApplication.prototype;
    Object.setPrototypeOf(MessageOwnedApplication, OriginalApplication);

    return new Proxy(originalPixi, {
        get(target, prop, receiver) {
            if (prop === 'Application') return MessageOwnedApplication;
            return Reflect.get(target, prop, receiver);
        },
    });
}

function loadScript(src, onLoad, onError) {
    const loadedScripts = getLoadedScriptsSet();
    if (loadedScripts.has(src)) {
        if (onLoad) onLoad();
        return;
    }
    loadedScripts.add(src);

    const scriptEl = document.createElement('script');
    scriptEl.src = src;
    scriptEl.onload = () => {
        console.log(`[Animation] Library loaded: ${src}`);
        if (onLoad) onLoad();
    };
    scriptEl.onerror = () => {
        console.error(`[Animation] Failed to load: ${src}`);
        loadedScripts.delete(src);
        if (onError) onError();
    };
    document.head.appendChild(scriptEl);
}

// three.min.js has two loaders: this file and vendorLazyLoader.js. A second
// <script> would replace the patched window.THREE, so use the shared one when
// it is installed and fall back to our own only without it.
export function loadThreeRuntime(onLoad, onError, windowObj = (typeof window !== 'undefined' ? window : null)) {
    const finishLoad = () => {
        if (windowObj?.THREE) {
            installOfflineOrbitControls(windowObj);
        }
        onLoad?.();
    };
    if (windowObj?.THREE) {
        finishLoad();
        return;
    }
    const ensureThree = windowObj?.UniStudyLazyVendor?.ensureThree;
    if (typeof ensureThree === 'function') {
        Promise.resolve(ensureThree()).then((ok) => {
            if (ok && windowObj.THREE) {
                getLoadedScriptsSet().add(VENDOR_THREE_SRC);
                finishLoad();
            } else {
                onError?.();
            }
        }, () => onError?.());
        return;
    }
    loadScript(VENDOR_THREE_SRC, finishLoad, onError);
}

function loadPixiRuntime(onReady) {
    if (typeof window !== 'undefined' && window.PIXI) {
        loadScript(VENDOR_PIXI_UNSAFE_EVAL_SRC, onReady, onReady);
        return;
    }
    loadScript(VENDOR_PIXI_SRC, () => {
        loadScript(VENDOR_PIXI_UNSAFE_EVAL_SRC, onReady, onReady);
    }, onReady);
}

function isDisplayOnlyCodeScript(scriptElement) {
    return Boolean(
        scriptElement?.closest?.(
            'pre, code, .unistudy-html-preview-container, .vcp-html-preview-container, .vcp-stream-code-block, .dsh-code-block',
        ),
    );
}

function processScripts(containerElement, visibilityOptimizer = defaultVisibilityOptimizer) {
    const resolvedOptimizer = visibilityOptimizer || defaultVisibilityOptimizer;
    visibilityOwnerByContent.set(containerElement, resolvedOptimizer);
    const messageItem = containerElement.closest?.('.message-item') || null;

    // 仅执行真正属于交互岛的脚本，禁止执行代码块或预览容器内部的展示用 <script>
    const allScripts = Array.from(containerElement.querySelectorAll('script'));
    const executableScripts = allScripts.filter((script) => !isDisplayOnlyCodeScript(script));
    if (executableScripts.length === 0) return;

    const threeScripts = executableScripts.filter((s) => s.src && /(?:three|OrbitControls)/i.test(s.src));
    const pixiScripts = executableScripts.filter((s) => s.src && /pixi/i.test(s.src));
    const otherExternalScripts = executableScripts.filter(
        (s) => s.src && !/(?:three|OrbitControls)/i.test(s.src) && !/pixi/i.test(s.src),
    );
    const inlineScripts = executableScripts
        .filter((s) => !s.src && s.textContent.trim() && String(s.type || '').toLowerCase() !== 'importmap')
        .map((s) => ({
            textContent: s.textContent,
            previousElementSibling: s.previousElementSibling,
            parentElement: s.parentElement,
            parentNode: s.parentNode,
            id: s.id || '',
            className: s.className || '',
            type: s.type || '',
            dataset: { ...s.dataset },
            getAttribute: (name) => s.getAttribute(name),
            hasAttribute: (name) => s.hasAttribute(name),
        }));

    const inlineUsesPixi = inlineScripts.some((s) => /\bPIXI\b/.test(s.textContent));
    const needsPixi = pixiScripts.length > 0 || inlineUsesPixi;

    // 只移除可执行脚本标签；代码块内的展示脚本保持原样
    executableScripts.forEach((s) => {
        if (s.parentNode) s.parentNode.removeChild(s);
    });

    const executeInline = () => {
        const originalAnime = window.anime;
        if (originalAnime && !originalAnime._rendererPatched) {
            window.anime = function (options) {
                const instance = originalAnime(options);
                if (messageItem) {
                    resolvedOptimizer.registerAnimeInstance?.(messageItem, instance);
                }
                return instance;
            };
            Object.assign(window.anime, originalAnime);
            window.anime._rendererPatched = true;
        }

        const originalWrite = document.write;
        const originalOpen = document.open;
        const originalClose = document.close;

        const blockedApiHandler = function (...args) {
            console.warn('[Animation] Blocked document.write/open/close call in inline script:', args);
        };

        document.write = blockedApiHandler;
        document.open = blockedApiHandler;
        document.close = blockedApiHandler;

        try {
            inlineScripts.forEach((script) => {
                try {
                    const canvases = containerElement.querySelectorAll('canvas');
                    canvases.forEach((canvas) => {
                        if (messageItem) {
                            resolvedOptimizer.registerCanvasAnimation?.(messageItem, { canvas });
                        }
                    });

                    const pausableRAF = messageItem && typeof resolvedOptimizer.createPausableRAF === 'function'
                        ? resolvedOptimizer.createPausableRAF(messageItem)
                        : window.requestAnimationFrame.bind(window);
                    const pausableTimerAPI = messageItem && typeof resolvedOptimizer.createPausableTimerAPI === 'function'
                        ? resolvedOptimizer.createPausableTimerAPI(messageItem)
                        : {
                            setTimeout: window.setTimeout.bind(window),
                            clearTimeout: window.clearTimeout.bind(window),
                            setInterval: window.setInterval.bind(window),
                            clearInterval: window.clearInterval.bind(window),
                        };

                    const rand = () => Math.random().toString(36).slice(2, 11);
                    const tempRafId = `_unistudy_raf_${rand()}`;
                    const tempTimerId = `_unistudy_timer_${rand()}`;
                    const tempDocId = `_unistudy_doc_${rand()}`;
                    const tempContainerId = `_unistudy_container_${rand()}`;
                    const tempPixiId = `_unistudy_pixi_${rand()}`;

                    window[tempRafId] = pausableRAF;
                    window[tempTimerId] = pausableTimerAPI;
                    window[tempContainerId] = containerElement;
                    window[tempPixiId] = createMessagePixiFacade(messageItem, resolvedOptimizer);

                    const virtualCurrentScript = {
                        tagName: 'SCRIPT',
                        nodeName: 'SCRIPT',
                        nodeType: 1,
                        id: script.id,
                        className: script.className,
                        type: script.type,
                        dataset: script.dataset,
                        previousElementSibling: script.previousElementSibling,
                        parentElement: script.parentElement,
                        parentNode: script.parentNode,
                        ownerDocument: document,
                        getAttribute: script.getAttribute,
                        hasAttribute: script.hasAttribute,
                    };

                    const shadowDocument = new Proxy(document, {
                        get(target, prop) {
                            if (prop === 'currentScript') {
                                return virtualCurrentScript;
                            }

                            // 消息级 DOM 隔离：优先命中当前消息容器内的元素，避免多条消息重复 ID 互相劫持
                            if (prop === 'querySelector') {
                                return function (selector) {
                                    try {
                                        if (containerElement.matches?.(selector)) {
                                            return containerElement;
                                        }
                                        const localMatch = containerElement.querySelector(selector);
                                        if (localMatch) {
                                            return localMatch;
                                        }
                                    } catch (_error) {
                                        // 交由原生 document 抛出标准语法错误
                                    }
                                    return target.querySelector(selector);
                                };
                            }

                            if (prop === 'querySelectorAll') {
                                return function (selector) {
                                    try {
                                        const localMatches = Array.from(containerElement.querySelectorAll(selector));
                                        if (containerElement.matches?.(selector)) {
                                            localMatches.unshift(containerElement);
                                        }
                                        if (localMatches.length > 0) {
                                            localMatches.item = (index) => localMatches[index] || null;
                                            return localMatches;
                                        }
                                    } catch (_error) {
                                        // 交由原生 document 处理
                                    }
                                    return target.querySelectorAll(selector);
                                };
                            }

                            if (prop === 'getElementById') {
                                return function (id) {
                                    const escapedId = window.CSS?.escape
                                        ? window.CSS.escape(String(id))
                                        : String(id).replace(/([^\w-])/g, '\\$1');
                                    const localMatch = containerElement.querySelector(`#${escapedId}`);
                                    return localMatch || target.getElementById(id);
                                };
                            }

                            if (prop === 'getElementsByTagName') {
                                return function (tagName) {
                                    const normalizedTagName = String(tagName).toLowerCase();
                                    if (normalizedTagName === 'script') {
                                        const elements = Array.from(target.getElementsByTagName(tagName));
                                        const scripts = [...elements, virtualCurrentScript];
                                        scripts.item = (index) => scripts[index] || null;
                                        return scripts;
                                    }
                                    const localElements = Array.from(containerElement.getElementsByTagName(tagName));
                                    if (localElements.length > 0) {
                                        localElements.item = (index) => localElements[index] || null;
                                        return localElements;
                                    }
                                    return target.getElementsByTagName(tagName);
                                };
                            }

                            const value = target[prop];
                            return typeof value === 'function' ? value.bind(target) : value;
                        },
                        set(target, prop, value) {
                            target[prop] = value;
                            return true;
                        },
                    });
                    window[tempDocId] = shadowDocument;

                    let scriptContent = replaceCdnUrls(script.textContent || '');
                    if (/&(?:amp|lt|gt|quot|#39);/.test(scriptContent)) {
                        scriptContent = scriptContent
                            .replace(/&amp;/g, '&')
                            .replace(/&lt;/g, '<')
                            .replace(/&gt;/g, '>')
                            .replace(/&quot;/g, '"')
                            .replace(/&#39;/g, "'");
                    }
                    if (String(script.type || '').toLowerCase() === 'module' || /\bimport\b[\s\S]*?\b(?:three|OrbitControls)\b/i.test(scriptContent)) {
                        scriptContent = normalizeThreeJsCodeImports(scriptContent);
                    }
                    scriptContent = scriptContent
                        .replace(/window\.PIXI/g, `window['${tempPixiId}']`)
                        .replace(/window\.requestAnimationFrame/g, `window['${tempRafId}']`)
                        .replace(/window\.webkitRequestAnimationFrame/g, `window['${tempRafId}']`)
                        .replace(/window\.mozRequestAnimationFrame/g, `window['${tempRafId}']`)
                        .replace(/window\.setTimeout/g, `window['${tempTimerId}'].setTimeout`)
                        .replace(/window\.clearTimeout/g, `window['${tempTimerId}'].clearTimeout`)
                        .replace(/window\.setInterval/g, `window['${tempTimerId}'].setInterval`)
                        .replace(/window\.clearInterval/g, `window['${tempTimerId}'].clearInterval`);

                    const wrappedScript = `
(function() {
    const document = window['${tempDocId}'];
    const PIXI = window['${tempPixiId}'];
    const requestAnimationFrame = window['${tempRafId}'];
    const webkitRequestAnimationFrame = requestAnimationFrame;
    const mozRequestAnimationFrame = requestAnimationFrame;
    const __unistudyTimerAPI = window['${tempTimerId}'];
    const setTimeout = __unistudyTimerAPI.setTimeout;
    const clearTimeout = __unistudyTimerAPI.clearTimeout;
    const setInterval = __unistudyTimerAPI.setInterval;
    const clearInterval = __unistudyTimerAPI.clearInterval;
    const container = window['${tempContainerId}'];
    try {
        ${scriptContent}
    } catch (e) {
        console.error('[Animation] Error in AI script:', e);
    }
})();`;

                    // Pre-validate syntax so malformed AI scripts never surface an uncaught global SyntaxError.
                    try {
                        // eslint-disable-next-line no-new-func
                        new Function(wrappedScript);
                    } catch (syntaxErr) {
                        console.warn('[Animation] Skipping malformed inline AI script:', syntaxErr?.message || syntaxErr);
                        return;
                    }

                    const newScript = document.createElement('script');
                    newScript.textContent = wrappedScript;
                    document.head.appendChild(newScript).parentNode.removeChild(newScript);

                    const cleanupTargetWindow = window;
                    setTimeout(() => {
                        try {
                            delete cleanupTargetWindow[tempRafId];
                            delete cleanupTargetWindow[tempTimerId];
                            delete cleanupTargetWindow[tempDocId];
                            delete cleanupTargetWindow[tempContainerId];
                            delete cleanupTargetWindow[tempPixiId];
                        } catch (_error) {
                            // realm may already be torn down
                        }
                    }, 0);
                } catch (e) {
                    console.error('[Animation] Error executing inline script:', e);
                }
            });
        } finally {
            document.write = originalWrite;
            document.open = originalOpen;
            document.close = originalClose;
        }
    };

    const loadOtherScriptsAndExecuteInline = () => {
        let remaining = otherExternalScripts.length;
        if (remaining === 0) {
            executeInline();
            return;
        }
        const onScriptLoaded = () => {
            remaining -= 1;
            if (remaining === 0) {
                executeInline();
            }
        };
        otherExternalScripts.forEach((s) => {
            loadScript(replaceCdnUrls(s.src), onScriptLoaded, onScriptLoaded);
        });
    };

    const loadPixiThenOthers = () => {
        if (needsPixi) {
            loadPixiRuntime(loadOtherScriptsAndExecuteInline);
        } else {
            loadOtherScriptsAndExecuteInline();
        }
    };

    // three.min.js is no longer loaded at startup, so inline code that uses the
    // global THREE without its own <script src> gets it loaded here first.
    const inlineUsesThree = inlineScripts.some((s) => /THREE/.test(s.textContent || ''));
    if (threeScripts.length > 0 || inlineUsesThree) {
        loadThreeRuntime(() => {
            patchThreeJS();
            loadPixiThenOthers();
        }, loadPixiThenOthers);
    } else {
        if (typeof window !== 'undefined' && window.THREE) {
            patchThreeJS();
        }
        loadPixiThenOthers();
    }
}

export function processAnimationsInContent(containerElement, visibilityOptimizer = null) {
    if (!containerElement) return;
    processScripts(containerElement, visibilityOptimizer || defaultVisibilityOptimizer);
}

export function cleanupAnimationsInContent(contentDiv) {
    if (!contentDiv) return;
    const resolvedOptimizer = visibilityOwnerByContent.get(contentDiv) || defaultVisibilityOptimizer;
    const messageItem = contentDiv.closest?.('.message-item');
    if (messageItem) {
        resolvedOptimizer.destroyPixiMessage?.(messageItem);
    }
    visibilityOwnerByContent.delete(contentDiv);

    if (typeof window !== 'undefined' && window.anime) {
        const animatedElements = contentDiv.querySelectorAll('*');
        if (animatedElements.length > 0) window.anime.remove(animatedElements);
    }

    if (trackedThreeInstances.has(contentDiv)) {
        const instancesToClean = trackedThreeInstances.get(contentDiv);
        console.log(`[Cleanup] Cleaning ${instancesToClean.length} Three.js instance(s)`);

        instancesToClean.forEach((instance) => {
            if (instance.renderer && !instance.renderer._disposed) {
                const scene = instance.getScene();
                if (scene) {
                    scene.traverse((object) => {
                        if (object.isMesh) {
                            if (object.geometry) object.geometry.dispose();
                            if (object.material) {
                                if (Array.isArray(object.material)) {
                                    object.material.forEach((mat) => { if (mat.dispose) mat.dispose(); });
                                } else if (object.material.dispose) {
                                    object.material.dispose();
                                }
                            }
                        }
                    });
                }
                try {
                    instance.renderer.dispose();
                } catch (e) {
                    console.warn('[Cleanup] Error during renderer disposal:', e);
                }
            }
        });

        trackedThreeInstances.delete(contentDiv);
    }
}

export function animateMessageIn(messageItem) {
    if (typeof window === 'undefined' || !window.anime) return;
    messageItem.style.opacity = 0;
    messageItem.style.transform = 'translateY(20px)';
    window.anime({
        targets: messageItem,
        opacity: 1,
        translateY: 0,
        duration: 500,
        easing: 'easeOutExpo',
        complete: () => {
            messageItem.style.opacity = '';
            messageItem.style.transform = '';
        },
    });
}

export function animateMessageOut(messageItem, onComplete) {
    if (typeof window === 'undefined' || !window.anime) {
        if (onComplete) onComplete();
        return;
    }
    window.anime({
        targets: messageItem,
        opacity: 0,
        translateY: -20,
        duration: 400,
        easing: 'easeInExpo',
        complete: onComplete,
    });
}

export { isDisplayOnlyCodeScript, replaceCdnUrls };
