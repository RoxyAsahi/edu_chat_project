'use strict';

// Parabolic throw & taskbar landing physics for UniStudy DeskPet (ported from VCPChat DeskPetmodules).
// Pure functions in DIP & DIP/s.

const THROW_MIN_SPEED = 900;
const SAMPLE_MS = 100;
const STILL_MS = 60;
const FRICTION = 3.2;
const GRAVITY = 2600;
const MAX_SPEED = 4000;
const MAX_MS = 2500;

function isRect(rect) {
    return Boolean(
        rect
        && [rect.x, rect.y, rect.width, rect.height].every(Number.isFinite)
        && rect.width > 0
        && rect.height > 0,
    );
}

function releaseVelocity(samples, now) {
    if (!Array.isArray(samples) || samples.length < 2) return { vx: 0, vy: 0 };
    const last = samples[samples.length - 1];
    if (!last || now - last.t > STILL_MS) return { vx: 0, vy: 0 };

    let first = last;
    for (let i = samples.length - 2; i >= 0 && last.t - samples[i].t <= SAMPLE_MS; i -= 1) {
        first = samples[i];
    }
    const dt = (last.t - first.t) / 1000;
    if (dt <= 0) return { vx: 0, vy: 0 };

    const clamp = (value) => Math.max(-MAX_SPEED, Math.min(MAX_SPEED, value));
    return {
        vx: clamp((last.x - first.x) / dt),
        vy: clamp((last.y - first.y) / dt),
    };
}

function throwPath(win, figure, area, velocity, tickMs = 16) {
    if (!isRect(win) || !isRect(figure) || !isRect(area) || !velocity) return null;
    if (Math.hypot(velocity.vx, velocity.vy) < THROW_MIN_SPEED) return null;

    const minX = area.x - figure.x;
    const maxX = area.x + area.width - figure.x - figure.width;
    const minY = area.y - figure.y;
    const floorY = area.y + area.height - figure.y - figure.height;
    if (minX > maxX || minY > floorY) return null;

    let x = Math.max(minX, Math.min(maxX, win.x));
    let y = Math.max(minY, Math.min(floorY, win.y));
    let { vx, vy } = velocity;
    const dt = Math.max(4, tickMs) / 1000;
    const frames = [];

    for (let t = 0; t < MAX_MS; t += tickMs) {
        vx *= Math.exp(-FRICTION * dt);
        vy += GRAVITY * dt;
        x += vx * dt;
        y += vy * dt;
        if (x <= minX) {
            x = minX;
            vx = 0;
        }
        if (x >= maxX) {
            x = maxX;
            vx = 0;
        }
        if (y <= minY) {
            y = minY;
            vy = Math.max(0, vy);
        }
        const landed = y >= floorY;
        if (landed) y = floorY;
        frames.push({ x: Math.round(x), y: Math.round(y) });
        if (landed) break;
    }

    if (frames.length) {
        frames[frames.length - 1] = {
            x: frames[frames.length - 1].x,
            y: Math.round(floorY),
        };
    }
    return frames;
}

module.exports = {
    THROW_MIN_SPEED,
    releaseVelocity,
    throwPath,
};
