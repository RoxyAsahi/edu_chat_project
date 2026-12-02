'use strict';

// Pure preferences, validation, and aspect-aware window sizing for UniStudy DeskPet.

const SCALE_MIN = 0.5;
const SCALE_MAX = 2.5;
const OPACITY_MIN = 0.3;
const OPACITY_MAX = 1.0;

// Window layout reserves: top space for speech bubble + session card, bottom space for foot dock pill.
const TOP_RESERVE = 152;
const FOOT_RESERVE = 48;
const BASE_FIGURE_HEIGHT = 216;
const MIN_WINDOW_WIDTH = 290;
const MAX_WINDOW_WIDTH = 440;

const DEFAULT_PREFS = Object.freeze({
    enabled: false,
    outfitId: 'builtin:unico-study',
    scale: 1.0,
    opacity: 1.0,
    doNotDisturb: false,
    clickThrough: false,
    wander: false,
    followCursor: true,
    hideFromCapture: false,
    mirrorChatReplies: true,
    restoreOnLaunch: true,
    animationSpeed: 'normal', // 'slow' | 'normal' | 'fast'
    shortcuts: Object.freeze({
        toggle: 'CommandOrControl+Alt+Shift+P',
        talk: 'CommandOrControl+Alt+Shift+M',
    }),
});

// Third-party outfits that were retired; saved choices migrate seamlessly to UniStudy Unico.
const RETIRED_OUTFIT_IDS = Object.freeze({
    'builtin:nova-chibi': 'builtin:unico-study',
    'builtin:codex-keqing': 'builtin:codex-unico',
    'builtin:codex-rana': 'builtin:codex-unico',
});

function migrateOutfitId(id) {
    return RETIRED_OUTFIT_IDS[id] || id;
}

function clamp(value, lo, hi, fallback) {
    const n = Number(value);
    if (!Number.isFinite(n)) return fallback;
    return Math.min(hi, Math.max(lo, n));
}

function normalizePrefs(raw = {}) {
    const src = raw && typeof raw === 'object' ? raw : {};
    const speed = ['slow', 'normal', 'fast'].includes(src.animationSpeed) ? src.animationSpeed : DEFAULT_PREFS.animationSpeed;
    const rawShortcuts = src.shortcuts && typeof src.shortcuts === 'object' ? src.shortcuts : {};
    return {
        enabled: src.enabled === true,
        outfitId: typeof src.outfitId === 'string' && src.outfitId.trim()
            ? migrateOutfitId(src.outfitId.trim())
            : DEFAULT_PREFS.outfitId,
        scale: Math.round(clamp(src.scale, SCALE_MIN, SCALE_MAX, DEFAULT_PREFS.scale) * 100) / 100,
        opacity: Math.round(clamp(src.opacity, OPACITY_MIN, OPACITY_MAX, DEFAULT_PREFS.opacity) * 100) / 100,
        doNotDisturb: src.doNotDisturb === true,
        clickThrough: src.clickThrough === true,
        wander: src.wander === true,
        followCursor: src.followCursor !== false,
        hideFromCapture: src.hideFromCapture === true,
        mirrorChatReplies: src.mirrorChatReplies !== false,
        restoreOnLaunch: src.restoreOnLaunch !== false,
        animationSpeed: speed,
        shortcuts: {
            toggle: typeof rawShortcuts.toggle === 'string' ? rawShortcuts.toggle.trim() : DEFAULT_PREFS.shortcuts.toggle,
            talk: typeof rawShortcuts.talk === 'string' ? rawShortcuts.talk.trim() : DEFAULT_PREFS.shortcuts.talk,
        },
    };
}

function mergePrefs(current, patch = {}) {
    const base = normalizePrefs(current);
    const next = patch && typeof patch === 'object' ? patch : {};
    return normalizePrefs({
        ...base,
        ...next,
        shortcuts: {
            ...base.shortcuts,
            ...(next.shortcuts && typeof next.shortcuts === 'object' ? next.shortcuts : {}),
        },
    });
}

function windowSizeForScale(scale = 1, aspect = null, kind = 'portrait') {
    const safeScale = clamp(scale, SCALE_MIN, SCALE_MAX, 1);
    const figureHeight = Math.round(BASE_FIGURE_HEIGHT * safeScale);
    const safeAspect = Number.isFinite(aspect) && aspect > 0.35 && aspect < 3.2
        ? aspect
        : (kind === 'sprite' ? 1.08 : kind === 'avatar' ? 1.0 : 1.15);
    const figureWidth = Math.round(figureHeight / safeAspect);
    const width = Math.max(
        MIN_WINDOW_WIDTH,
        Math.min(Math.round(MAX_WINDOW_WIDTH * Math.max(1, safeScale * 0.72)), figureWidth + 72),
    );
    const height = TOP_RESERVE + figureHeight + FOOT_RESERVE;
    return { width, height };
}

function fitScale(requestedScale, workArea, aspect = null, kind = 'portrait') {
    let scale = clamp(requestedScale, SCALE_MIN, SCALE_MAX, 1);
    if (!workArea || !Number.isFinite(workArea.width) || !Number.isFinite(workArea.height)) {
        return scale;
    }
    const maxW = Math.max(MIN_WINDOW_WIDTH, workArea.width - 24);
    const maxH = Math.max(320, workArea.height - 24);
    while (scale > SCALE_MIN) {
        const size = windowSizeForScale(scale, aspect, kind);
        if (size.width <= maxW && size.height <= maxH) break;
        scale = Math.max(SCALE_MIN, Math.round((scale - 0.1) * 100) / 100);
    }
    return scale;
}

/**
 * Resize window while keeping the bottom-center foot point anchored so the pet stays planted on the taskbar.
 */
function resizeAnchored(currentBounds, nextSize, workArea) {
    const footX = currentBounds.x + currentBounds.width / 2;
    const footY = currentBounds.y + currentBounds.height;
    let x = Math.round(footX - nextSize.width / 2);
    let y = Math.round(footY - nextSize.height);
    if (workArea && Number.isFinite(workArea.width) && Number.isFinite(workArea.height)) {
        x = Math.max(workArea.x - 40, Math.min(workArea.x + workArea.width - nextSize.width + 40, x));
        y = Math.max(workArea.y - 20, Math.min(workArea.y + workArea.height - nextSize.height, y));
    }
    return { x, y, width: nextSize.width, height: nextSize.height };
}

function defaultWindowBounds(workArea, size) {
    const area = workArea && Number.isFinite(workArea.width) && Number.isFinite(workArea.height)
        ? workArea
        : { x: 0, y: 0, width: 1280, height: 800 };
    return {
        x: Math.round(area.x + area.width - size.width - 24),
        y: Math.round(area.y + area.height - size.height),
        width: size.width,
        height: size.height,
    };
}

function clampBoundsToWorkArea(bounds, workArea) {
    if (!workArea || !Number.isFinite(workArea.width) || !Number.isFinite(workArea.height)) {
        return bounds;
    }
    const minX = workArea.x - Math.round(bounds.width * 0.45);
    const maxX = workArea.x + workArea.width - Math.round(bounds.width * 0.55);
    const minY = workArea.y - 24;
    const maxY = workArea.y + workArea.height - bounds.height;
    return {
        x: Math.round(Math.max(minX, Math.min(maxX, bounds.x))),
        y: Math.round(Math.max(minY, Math.min(maxY, bounds.y))),
        width: bounds.width,
        height: bounds.height,
    };
}

module.exports = {
    SCALE_MIN,
    SCALE_MAX,
    OPACITY_MIN,
    OPACITY_MAX,
    TOP_RESERVE,
    FOOT_RESERVE,
    BASE_FIGURE_HEIGHT,
    DEFAULT_PREFS,
    RETIRED_OUTFIT_IDS,
    migrateOutfitId,
    normalizePrefs,
    mergePrefs,
    windowSizeForScale,
    fitScale,
    resizeAnchored,
    defaultWindowBounds,
    clampBoundsToWorkArea,
};
