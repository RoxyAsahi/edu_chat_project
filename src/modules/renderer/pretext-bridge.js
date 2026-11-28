/**
 * pretext-bridge.js
 * UniStudy × VCPChat 2026-09-25 Pretext 集成适配层（ESM 版本）
 *
 * 优先使用 ./pretext.esm.js（@chenglou/pretext），并兼容 window.Pretext 回退。
 * 暴露：window.pretextBridge
 */

import { prepare as esmPrepare, layout as esmLayout } from './pretext.esm.js';

const prepare = typeof esmPrepare === 'function' ? esmPrepare : window.Pretext?.prepare;
const layout = typeof esmLayout === 'function' ? esmLayout : window.Pretext?.layout;

if (typeof prepare !== 'function' || typeof layout !== 'function') {
    console.warn('[pretext-bridge] Pretext exports not found. Bridge disabled.');
    window.pretextBridge = { isReady: () => false };
} else {
    // ─── 缓存层 ───

    /** @type {Map<string, object>} messageId → PreparedText */
    const preparedCache = new Map();

    /** @type {Map<string, {height: number, maxWidth: number, lineHeight: number, measured?: boolean}>} */
    const heightCache = new Map();

    /** @type {Map<string, string>} messageId → 上次 prepare 的原始文本 */
    const textSnapshot = new Map();

    let currentPresentationMode = 'bubble';
    const PRESENTATION_MODES = new Set(['bubble', 'panel', 'immersive']);
    const IMMERSIVE_MAX_WIDTH = 880;

    // ─── 字体常量（UniStudy 实际使用的字体） ───

    const FONTS = {
        body: "15px 'Segoe UI'",
        code: "14px 'UniStudy Code'",
        system: "14px 'Segoe UI'",
        viewer: "15px 'Segoe UI'",
        widget: "14px 'Segoe UI'",
        memo: "14px 'Segoe UI'",
        rag: "14px 'JetBrains Mono', monospace",
        note: "15px 'Segoe UI'",
    };

    const LINE_HEIGHTS = {
        body: 1.6 * 15,      // 24px
        code: 1.5 * 14,      // 21px
        system: 1.5 * 14,    // 21px
        viewer: 1.6 * 15,    // 24px
        widget: 1.5 * 14,    // 21px
        memo: 1.5 * 14,      // 21px
        rag: 1.6 * 14,       // 22.4px
        note: 1.6 * 15,      // 24px
    };

    // ─── 布局间距计算 ───

    const PADDINGS = {
        body: { left: 16, right: 16 },
        code: { left: 16, right: 16 },
        system: { left: 14, right: 14 },
        viewer: { left: 20, right: 20 },
        widget: { left: 12, right: 12 },
        memo: { left: 15, right: 15 },
        rag: { left: 16, right: 16 },
        note: { left: 20, right: 20 },
    };

    /**
     * 根据容器宽度和类型计算文本可用宽度
     */
    function getContentWidth(containerWidth, type) {
        const padding = PADDINGS[type] || PADDINGS.body;
        let maxWidth;

        const fullWidthTypes = ['viewer', 'widget', 'memo', 'rag', 'note'];
        if (fullWidthTypes.includes(type)) {
            maxWidth = containerWidth;
        } else if (currentPresentationMode === 'panel') {
            maxWidth = containerWidth;
        } else if (currentPresentationMode === 'immersive') {
            maxWidth = Math.min(containerWidth, IMMERSIVE_MAX_WIDTH);
        } else {
            maxWidth = Math.floor(containerWidth * 0.8);
        }

        return Math.max(0, maxWidth - padding.left - padding.right);
    }

    // ─── 核心 API ───

    function estimateHeight(messageId, text, messageType, containerWidth) {
        messageType = messageType || 'body';

        const font = FONTS[messageType] || FONTS.body;
        const lineHeight = LINE_HEIGHTS[messageType] || LINE_HEIGHTS.body;
        const maxWidth = getContentWidth(containerWidth, messageType);
        const whiteSpace = (messageType === 'code' || messageType === 'rag') ? 'pre-wrap' : 'normal';

        // 缓存命中检查
        const cached = heightCache.get(messageId);
        const prevText = textSnapshot.get(messageId);
        if (cached && cached.maxWidth === maxWidth && cached.lineHeight === lineHeight && prevText === text) {
            return cached.height;
        }

        // prepare + layout
        const prepared = prepare(text, font, { whiteSpace });
        preparedCache.set(messageId, prepared);
        textSnapshot.set(messageId, text);

        const result = layout(prepared, maxWidth, lineHeight);
        heightCache.set(messageId, { height: result.height, maxWidth, lineHeight, measured: false });

        return result.height;
    }

    /**
     * 回写实测 DOM 高度（供 visibilityOptimizer 在墓碑冻结时固化准确高度）
     */
    function rememberHeight(messageId, height) {
        const numericHeight = Number(height);
        if (!messageId || !Number.isFinite(numericHeight) || numericHeight <= 0) {
            return;
        }
        const prev = heightCache.get(messageId);
        heightCache.set(messageId, {
            height: Math.round(numericHeight),
            maxWidth: prev?.maxWidth || 0,
            lineHeight: prev?.lineHeight || LINE_HEIGHTS.body,
            measured: true,
        });
    }

    function getCachedHeight(messageId) {
        const cached = heightCache.get(messageId);
        return cached ? cached.height : null;
    }

    function recalculateAll(newContainerWidth) {
        const updates = new Map();

        preparedCache.forEach((prepared, messageId) => {
            const prev = heightCache.get(messageId);
            const lineHeight = prev ? prev.lineHeight : LINE_HEIGHTS.body;

            let messageType = 'body';
            if (lineHeight === LINE_HEIGHTS.code) messageType = 'code';
            else if (lineHeight === LINE_HEIGHTS.system) messageType = 'system';
            else if (lineHeight === LINE_HEIGHTS.viewer) messageType = 'viewer';
            else if (lineHeight === LINE_HEIGHTS.widget) messageType = 'widget';
            else if (lineHeight === LINE_HEIGHTS.memo) messageType = 'memo';
            else if (lineHeight === LINE_HEIGHTS.rag) messageType = 'rag';
            else if (lineHeight === LINE_HEIGHTS.note) messageType = 'note';

            const maxWidth = getContentWidth(newContainerWidth, messageType);
            const result = layout(prepared, maxWidth, lineHeight);

            heightCache.set(messageId, { height: result.height, maxWidth, lineHeight, measured: false });
            updates.set(messageId, result.height);
        });

        return updates;
    }

    function evict(messageId) {
        preparedCache.delete(messageId);
        heightCache.delete(messageId);
        textSnapshot.delete(messageId);
    }

    function clearAll() {
        preparedCache.clear();
        heightCache.clear();
        textSnapshot.clear();
    }

    function clearHeightCache() {
        heightCache.clear();
    }

    function setPresentationMode(mode) {
        const normalizedMode = PRESENTATION_MODES.has(mode) ? mode : 'bubble';
        if (normalizedMode === currentPresentationMode) return;
        currentPresentationMode = normalizedMode;
        clearHeightCache();
    }

    function setChatFonts(bodyFontFamily, codeFontFamily) {
        const resolvedBody = bodyFontFamily && String(bodyFontFamily).trim()
            ? String(bodyFontFamily).trim()
            : "'Segoe UI'";
        const resolvedCode = codeFontFamily && String(codeFontFamily).trim()
            ? String(codeFontFamily).trim()
            : "'UniStudy Code', 'Cascadia Code', 'Consolas', monospace";

        FONTS.body = `15px ${resolvedBody}`;
        FONTS.system = `14px ${resolvedBody}`;
        FONTS.code = `14px ${resolvedCode}`;
        clearAll();
    }

    // ─── 暴露全局 API ───

    window.pretextBridge = {
        estimateHeight,
        rememberHeight,
        getCachedHeight,
        recalculateAll,
        evict,
        clearAll,
        clearHeightCache,
        setPresentationMode,
        getPresentationMode: () => currentPresentationMode,
        setChatFonts,
        isReady: () => true,
        getContentWidth,
        FONTS,
        LINE_HEIGHTS,
    };

    console.log('[pretext-bridge] Bridge ready (ESM). API available at window.pretextBridge');
}
