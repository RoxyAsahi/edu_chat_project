'use strict';

// Autonomous taskbar wandering math for UniStudy DeskPet (ported from VCPChat DeskPetmodules).

const WANDER = Object.freeze({
    minStep: 80,
    maxStep: 220,
    speed: 60,
    floorSlack: 10,
    wallGap: 12,
});

function isRect(rect) {
    return Boolean(
        rect
        && [rect.x, rect.y, rect.width, rect.height].every(Number.isFinite)
        && rect.width > 0
        && rect.height > 0,
    );
}

function wanderTarget(win, figure, area, rand = Math.random) {
    if (!isRect(win) || !isRect(figure) || !isRect(area)) return null;
    const bottom = win.y + figure.y + figure.height;
    if (Math.abs(area.y + area.height - bottom) > WANDER.floorSlack) return null;

    const left = win.x + figure.x;
    const room = {
        left: left - (area.x + WANDER.wallGap),
        right: area.x + area.width - WANDER.wallGap - (left + figure.width),
    };

    let dir = rand() < 0.5 ? 'left' : 'right';
    if (room[dir] < WANDER.minStep) dir = dir === 'left' ? 'right' : 'left';
    if (room[dir] < WANDER.minStep) return null;

    const step = Math.min(room[dir], WANDER.minStep + rand() * (WANDER.maxStep - WANDER.minStep));
    return {
        x: Math.round(win.x + (dir === 'left' ? -step : step)),
        y: win.y,
        dir,
    };
}

function walkFrames(from, to, tickMs = 16, speed = WANDER.speed) {
    const distance = Math.hypot(to.x - from.x, to.y - from.y);
    const count = Math.max(1, Math.ceil(distance / (Math.max(10, speed) * Math.max(4, tickMs) / 1000)));
    const frames = [];
    for (let i = 1; i <= count; i += 1) {
        frames.push({
            x: Math.round(from.x + (to.x - from.x) * (i / count)),
            y: Math.round(from.y + (to.y - from.y) * (i / count)),
        });
    }
    return frames;
}

module.exports = {
    WANDER,
    wanderTarget,
    walkFrames,
};
