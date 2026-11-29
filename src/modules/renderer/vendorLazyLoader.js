// modules/renderer/vendorLazyLoader.js
/**
 * 按需加载体积大的 vendor 脚本（three.min.js 约 670KB、emoji-picker 约 1MB），
 * 不再在 index.html 启动时同步加载，首屏更快。
 * - ensureThree(): 需要 3D 时加载，完成后 window.THREE 可用
 * - ensureEmojiPicker(): 打开表情选择前加载；启动后空闲时也会预取
 * 同一个脚本只加载一次，失败后下次调用会重试。不引入 Node / Electron。
 */

export const VENDOR_THREE_URL = '../../vendor/three.min.js';
export const VENDOR_EMOJI_PICKER_URL = '../../vendor/emoji-picker-element.bundle.js';

export function createVendorLoader({ windowObj = globalThis.window, documentObj = globalThis.document } = {}) {
    const pending = new Map();

    function ensureScript(src, { module = false, isReady = () => false } = {}) {
        if (isReady()) return Promise.resolve(true);
        if (pending.has(src)) return pending.get(src);
        if (!documentObj?.createElement) return Promise.resolve(false);
        const promise = new Promise((resolve) => {
            const el = documentObj.createElement('script');
            if (module) el.type = 'module';
            el.src = src;
            el.async = true;
            el.onload = () => resolve(true);
            el.onerror = () => {
                pending.delete(src);
                el.remove?.();
                resolve(false);
            };
            (documentObj.head || documentObj.documentElement).appendChild(el);
        });
        pending.set(src, promise);
        return promise;
    }

    function ensureThree() {
        return ensureScript(VENDOR_THREE_URL, { isReady: () => Boolean(windowObj?.THREE) });
    }

    function ensureEmojiPicker() {
        return ensureScript(VENDOR_EMOJI_PICKER_URL, {
            module: true,
            isReady: () => Boolean(windowObj?.customElements?.get?.('emoji-picker')),
        });
    }

    return { ensureScript, ensureThree, ensureEmojiPicker };
}

/** 挂到 window.UniStudyLazyVendor，并在启动空闲后预取表情选择器。 */
export function installVendorLoader({ windowObj = globalThis.window, documentObj = globalThis.document, preloadDelayMs = 1500 } = {}) {
    if (!windowObj) return null;
    if (windowObj.UniStudyLazyVendor) return windowObj.UniStudyLazyVendor;
    const loader = createVendorLoader({ windowObj, documentObj });
    windowObj.UniStudyLazyVendor = loader;
    const preload = () => { void loader.ensureEmojiPicker(); };
    const schedule = () => {
        if (typeof windowObj.requestIdleCallback === 'function') {
            windowObj.requestIdleCallback(preload, { timeout: preloadDelayMs * 2 });
        } else {
            windowObj.setTimeout?.(preload, preloadDelayMs);
        }
    };
    if (documentObj?.readyState === 'complete') schedule();
    else windowObj.addEventListener?.('load', schedule, { once: true });
    return loader;
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
    installVendorLoader();
}
