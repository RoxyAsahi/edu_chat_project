'use strict';

// Edge snapping & outer-screen-edge tuck math for UniStudy DeskPet (ported from VCPChat DeskPetmodules).
// Pure functions in DIP coordinates.

const SNAP_DIP = 24;
const TUCK_FROM = 0.4;
const TUCK_SHOW = 0.3;

function isRect(rect) {
    return Boolean(
        rect
        && [rect.x, rect.y, rect.width, rect.height].every(Number.isFinite)
        && rect.width > 0
        && rect.height > 0,
    );
}

/**
 * Snap figure silhouette bounds to nearby left/right/bottom edges of display work area.
 */
function snapPosition(win, figure, area, threshold = SNAP_DIP) {
    if (!isRect(win) || !isRect(figure) || !isRect(area)) return null;
    const left = win.x + figure.x;
    const right = left + figure.width;
    const bottom = win.y + figure.y + figure.height;
    const areaRight = area.x + area.width;
    const areaBottom = area.y + area.height;
    let dx = 0;
    let dy = 0;
    const edges = [];

    if (Math.abs(left - area.x) <= threshold) {
        dx = area.x - left;
        edges.push('left');
    } else if (Math.abs(areaRight - right) <= threshold) {
        dx = areaRight - right;
        edges.push('right');
    }
    if (Math.abs(areaBottom - bottom) <= threshold) {
        dy = areaBottom - bottom;
        edges.push('bottom');
    }
    if (!edges.length) return null;
    return {
        x: Math.round(win.x + dx),
        y: Math.round(win.y + dy),
        edges,
    };
}

/**
 * If dragged >40% off an outer screen edge, tuck partially behind that edge and peek back out on hover/speech.
 */
function tuckPosition(win, figure, area, isOuterEdge = () => true) {
    if (!isRect(win) || !isRect(figure) || !isRect(area)) return null;
    const left = win.x + figure.x;
    const right = left + figure.width;
    const areaRight = area.x + area.width;
    let side = null;

    if (area.x - left >= figure.width * TUCK_FROM) side = 'left';
    else if (right - areaRight >= figure.width * TUCK_FROM) side = 'right';
    if (!side) return null;

    const top = win.y + figure.y;
    const minY = area.y - figure.y;
    const maxY = area.y + area.height - figure.y - figure.height;
    const y = Math.round(Math.max(minY, Math.min(maxY, win.y)));
    if (!isOuterEdge(side, top + figure.height / 2)) return null;

    const hidden = Math.round(figure.width * (1 - TUCK_SHOW));
    const tuckedLeft = side === 'left' ? area.x - hidden : areaRight - figure.width + hidden;
    const outLeft = side === 'left' ? area.x : areaRight - figure.width;
    return {
        side,
        tucked: { x: Math.round(tuckedLeft - figure.x), y },
        out: { x: Math.round(outLeft - figure.x), y },
    };
}

/**
 * Cubic ease-out slide frames from `from` to `to`.
 */
function snapFrames(from, to, count = 6) {
    const steps = Math.max(1, Math.round(count));
    const frames = [];
    for (let i = 1; i <= steps; i += 1) {
        const t = 1 - ((1 - i / steps) ** 3);
        frames.push({
            x: Math.round(from.x + (to.x - from.x) * t),
            y: Math.round(from.y + (to.y - from.y) * t),
        });
    }
    return frames;
}

module.exports = {
    SNAP_DIP,
    TUCK_FROM,
    TUCK_SHOW,
    snapPosition,
    tuckPosition,
    snapFrames,
};
