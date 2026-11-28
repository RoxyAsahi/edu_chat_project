// Canvas2D Codex spritesheet backend (1536x1872 v1 / 1536x2288 v2) with cached alpha hit mask
// and power-saving variable FPS (ported from VCPChat DeskPetmodules/spriteBackend.js).

import { measureSilhouette, silhouetteAspect, fitSilhouette } from './figure.js';
import { CELL, SPRITE_ROWS, animationCell, lookCell, spriteFps, spriteState } from './spriteAnimation.js';

const TOP_RESERVE = 152;
const FOOT_RESERVE = 48;
const HIT_ALPHA = 24;

export async function createSpriteBackend(outfit, env) {
    const image = new Image();
    image.src = outfit.sprite.sheetUrl;
    await image.decode();

    const version = Number(outfit.sprite.version) === 2 ? 2 : 1;
    const cellW = Math.round(image.naturalWidth / CELL.columns) || CELL.width;
    const totalRows = version === 2 ? 11 : 9;
    const cellH = Math.round(image.naturalHeight / totalRows) || CELL.height;

    const atlas = document.createElement('canvas');
    atlas.width = image.naturalWidth;
    atlas.height = image.naturalHeight;
    const atlasCtx = atlas.getContext('2d', { willReadFrequently: true });
    atlasCtx.drawImage(image, 0, 0);

    const atlasWidth = atlas.width;
    let alpha = new Uint8Array(atlas.width * atlas.height);
    {
        const pixels = atlasCtx.getImageData(0, 0, atlas.width, atlas.height).data;
        for (let i = 0; i < alpha.length; i += 1) {
            alpha[i] = pixels[i * 4 + 3];
        }
    }

    const first = atlasCtx.getImageData(0, 0, cellW, cellH);
    const idleBox = measureSilhouette(first.data, cellW, cellH)
        || { left: 0, top: 0, right: cellW, bottom: cellH, head: { x: cellW / 2, y: 0, width: cellW * 0.6 } };

    const box = {
        left: idleBox.left,
        right: idleBox.right,
        top: idleBox.top,
        bottom: idleBox.bottom,
    };
    const rows = [...Object.values(SPRITE_ROWS), ...(version === 2 ? [[9, 8], [10, 8]] : [])];
    for (const [row, frames] of rows) {
        if ((row + 1) * cellH > atlas.height) continue;
        for (let col = 0; col < frames; col += 1) {
            if ((col + 1) * cellW > atlas.width) continue;
            const data = atlasCtx.getImageData(col * cellW, row * cellH, cellW, cellH);
            const b = measureSilhouette(data.data, cellW, cellH);
            if (!b) continue;
            box.left = Math.min(box.left, b.left);
            box.right = Math.max(box.right, b.right);
            box.top = Math.min(box.top, b.top);
            box.bottom = Math.max(box.bottom, b.bottom);
        }
    }
    atlas.width = 0;
    atlas.height = 0;

    const canvas = env.canvas;
    const ctx = canvas.getContext('2d');
    canvas.hidden = false;

    let fit = null;
    let timer = 0;
    let paused = false;
    let disposed = false;
    let frame = { state: '', emotion: 'neutral' };
    let action = '';
    let actionUntil = 0;
    let held = false;
    let velocity = 0;
    let velocityAt = 0;
    let walkDir = '';
    let phase = 'awake';
    let level = 'active';
    let speed = env.speed || 'normal';
    let fps = spriteFps(level, speed);
    let state = '';
    let stateAt = 0;
    let gaze = { x: 0, y: 0 };
    let gazeAt = 0;
    let cell = { row: 0, column: 0 };
    let lastKey = '';

    const layout = () => {
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        canvas.width = Math.max(1, Math.round(window.innerWidth * dpr));
        canvas.height = Math.max(1, Math.round(window.innerHeight * dpr));
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        fit = fitSilhouette(box, {
            width: window.innerWidth,
            height: window.innerHeight,
            topReserve: TOP_RESERVE,
            bottomReserve: FOOT_RESERVE,
        });
        lastKey = '';
    };

    const draw = () => {
        if (!fit || disposed) return;
        const now = performance.now();
        const next = spriteState({
            frame,
            held,
            velocity: now - velocityAt < 160 ? velocity : 0,
            walk: walkDir,
            action: now < actionUntil ? action : '',
            sleeping: phase === 'asleep',
        });
        if (next !== state) {
            state = next;
            stateAt = now;
        }
        const look = state === 'idle' && phase === 'awake' && now - gazeAt < 1200
            ? lookCell(gaze.x, gaze.y, version)
            : null;
        const curFps = phase === 'asleep' ? spriteFps('sleep', speed) : fps;
        cell = look || animationCell(state, now - stateAt, curFps);
        const key = `${cell.row}:${cell.column}`;
        if (key === lastKey) return;
        lastKey = key;
        ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
        ctx.drawImage(
            image,
            cell.column * cellW,
            cell.row * cellH,
            cellW,
            cellH,
            fit.x,
            fit.y,
            cellW * fit.scale,
            cellH * fit.scale,
        );
        canvas.dataset.spriteState = state;
        canvas.dataset.spriteCell = key;
    };

    const tick = () => {
        timer = 0;
        if (paused || disposed) return;
        draw();
        const curFps = phase === 'asleep' ? spriteFps('sleep', speed) : fps;
        timer = setTimeout(tick, Math.round(1000 / Math.max(1, curFps)));
    };

    const restart = () => {
        clearTimeout(timer);
        timer = 0;
        if (!paused && !disposed) tick();
    };

    const resize = () => {
        layout();
        draw();
        env.onLayout?.();
    };

    const act = (name, ms = 1400) => {
        const mapped = {
            poke: 'jumping',
            headTap: 'jumping',
            pat: 'waving',
            sleepPat: 'waving',
            cheer: 'jumping',
            startle: 'failed',
            annoyed: 'failed',
            dizzy: 'failed',
            stretch: 'jumping',
            hum: 'waving',
            tilt: 'waving',
            lookAround: 'waving',
            landed: 'review',
        }[name] || (SPRITE_ROWS[name] ? name : 'waving');
        action = mapped;
        actionUntil = performance.now() + Math.max(500, ms);
        state = '';
        restart();
    };

    layout();
    tick();
    window.addEventListener('resize', resize);

    const bounds = () => (fit ? {
        x: fit.x + box.left * fit.scale,
        y: fit.y + box.top * fit.scale,
        width: (box.right - box.left) * fit.scale,
        height: (box.bottom - box.top) * fit.scale,
    } : null);

    const head = () => (fit ? {
        x: fit.x + idleBox.head.x * fit.scale,
        y: fit.y + idleBox.head.y * fit.scale,
        width: idleBox.head.width * fit.scale,
    } : null);

    return {
        kind: 'sprite',
        bounds,
        head,
        figureReady: Promise.resolve(silhouetteAspect(box)),
        probe(x, y) {
            if (disposed || !fit || !alpha) return false;
            const u = Math.floor((x - fit.x) / fit.scale);
            const v = Math.floor((y - fit.y) / fit.scale);
            if (u < 0 || u >= cellW || v < 0 || v >= cellH) return false;
            return alpha[(cell.row * cellH + v) * atlasWidth + cell.column * cellW + u] >= HIT_ALPHA;
        },
        focus(x, y) {
            const h = head();
            if (!h) return;
            gaze = {
                x: (x - h.x) / (window.innerWidth * 0.5),
                y: (h.y - y) / (window.innerHeight * 0.5),
            };
            gazeAt = performance.now();
        },
        apply(next) {
            if (['thinking', 'tool'].includes(frame.state) && !next.state) {
                act('review', 1600);
            }
            frame = { ...frame, ...next };
            restart();
        },
        setWalk(dir) {
            walkDir = dir || '';
            restart();
        },
        setMouth() {},
        setActive(nextLevel) {
            level = nextLevel;
            fps = spriteFps(level, speed);
            restart();
        },
        setSpeed(nextSpeed) {
            speed = nextSpeed || 'normal';
            fps = spriteFps(level, speed);
            restart();
        },
        setPaused(value) {
            paused = Boolean(value);
            restart();
        },
        life: {
            phase(nextPhase) {
                phase = nextPhase;
                restart();
            },
            act,
            held(value) {
                held = Boolean(value);
                velocity = 0;
                restart();
            },
            dragVelocity(vx) {
                velocity = vx;
                velocityAt = performance.now();
            },
        },
        destroy() {
            disposed = true;
            clearTimeout(timer);
            window.removeEventListener('resize', resize);
            alpha = null;
            image.src = '';
            canvas.width = 0;
            canvas.height = 0;
            canvas.hidden = true;
        },
    };
}
