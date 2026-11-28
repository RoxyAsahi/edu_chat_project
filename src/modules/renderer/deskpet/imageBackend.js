// Differential portrait & Avatar-ring backend with alpha silhouette placement,
// per-pixel hit probing, power-saving variable FPS breathing, and pendulum drag physics
// (ported from VCPChat DeskPetmodules/imageBackend.js).

import { measureSilhouette, silhouetteAspect, fitSilhouette } from './figure.js';
import { EMOTION_EMOJI, EMOTION_RING, resolvePortraitUrl } from './emotionLook.js';
import { createLifeMotion } from './lifeModel.js';

const TOP_RESERVE = 152;
const FOOT_RESERVE = 48;
const HIT_ALPHA = 24;
const BREATH_FPS = { active: 15, idle: 10, sleep: 6 };
const BREATH_PERIOD_MS = { awake: 4000, drowsy: 6000, asleep: 7500 };

const $ = (id) => document.getElementById(id);

function createCssLife() {
    const body = $('lifeBody');
    const stage = $('stage');
    const motion = createLifeMotion();
    let raf = 0;
    let last = 0;
    let paused = false;
    let disposed = false;
    let actTimer = 0;
    let breathTimer = 0;
    let breathFps = BREATH_FPS.active;
    let breathPeriod = BREATH_PERIOD_MS.awake;
    let breathPhase = 0;
    let breathAt = 0;

    const breathe = () => {
        breathTimer = 0;
        if (paused || disposed) return;
        const now = performance.now();
        breathPhase = (breathPhase + (breathAt ? (now - breathAt) / breathPeriod : 0)) % 1;
        breathAt = now;
        const factor = (1 - Math.cos(breathPhase * 2 * Math.PI)) / 2;
        stage.style.setProperty('--breath', factor.toFixed(3));
        breathTimer = setTimeout(breathe, Math.round(1000 / breathFps));
    };

    const restartBreath = () => {
        clearTimeout(breathTimer);
        breathTimer = 0;
        breathAt = 0;
        if (!paused && !disposed) breathe();
    };
    restartBreath();

    const loop = (ts) => {
        raf = 0;
        if (paused || disposed) return;
        const dt = last ? (ts - last) / 1000 : 1 / 60;
        last = ts;
        const { swing, hop } = motion.step(dt);
        stage.style.setProperty('--life-swing', `${swing.toFixed(2)}deg`);
        stage.style.setProperty('--life-hop', `${(-hop).toFixed(1)}px`);
        if (!motion.settled) {
            raf = requestAnimationFrame(loop);
        } else {
            last = 0;
            stage.style.removeProperty('--life-swing');
            stage.style.removeProperty('--life-hop');
        }
    };

    const kick = () => {
        if (!raf && !paused && !disposed) raf = requestAnimationFrame(loop);
    };

    return {
        phase(nextPhase) {
            body.dataset.lifePhase = nextPhase;
            motion.setPhase(nextPhase);
            breathPeriod = BREATH_PERIOD_MS[nextPhase] || BREATH_PERIOD_MS.awake;
        },
        setActive(level) {
            const fps = BREATH_FPS[level] || BREATH_FPS.active;
            if (fps === breathFps) return;
            breathFps = fps;
            restartBreath();
        },
        act(name, ms = 1000) {
            clearTimeout(actTimer);
            delete body.dataset.lifeAct;
            void body.offsetWidth;
            body.style.setProperty('--life-ms', `${ms}ms`);
            body.dataset.lifeAct = name;
            actTimer = setTimeout(() => {
                delete body.dataset.lifeAct;
            }, ms);
            motion.play(name, ms);
            kick();
        },
        held(on) {
            motion.setHeld(on);
            kick();
        },
        dragVelocity(vx) {
            motion.dragVelocity(vx);
            kick();
        },
        setPaused(p) {
            paused = Boolean(p);
            if (!paused) kick();
            restartBreath();
        },
        destroy() {
            disposed = true;
            clearTimeout(actTimer);
            clearTimeout(breathTimer);
            if (raf) cancelAnimationFrame(raf);
            delete body.dataset.lifeAct;
            delete body.dataset.lifePhase;
            stage.style.removeProperty('--life-swing');
            stage.style.removeProperty('--life-hop');
        },
    };
}

export function createImageBackend(outfit, env) {
    const cssLife = createCssLife();
    const samplerCanvas = document.createElement('canvas');
    const sampler = samplerCanvas.getContext('2d', { willReadFrequently: true });

    if (outfit.kind === 'portrait' && outfit.portraits) {
        const portraits = outfit.portraits;
        const portraitRoot = $('portrait');
        const layers = [$('portraitA'), $('portraitB')];
        const talkImg = $('portraitTalk');
        portraitRoot.hidden = false;
        $('avatar').hidden = true;

        let front = 0;
        let activeImg = null;
        let currentSrc = '';
        let disposed = false;
        const failed = new Set();
        const measured = new Map();
        let reference = null;
        let resolveFigure = null;
        const figureReady = new Promise((resolve) => { resolveFigure = resolve; });

        const drawnRect = (img) => {
            if (!img) return null;
            const box = img.getBoundingClientRect();
            if (!img.naturalWidth || !box.width) return null;
            return { x: box.x, y: box.y, width: box.width, height: box.height, scale: box.width / img.naturalWidth };
        };

        const measureImage = (img) => {
            if (measured.has(img.src)) return measured.get(img.src);
            const canvas = document.createElement('canvas');
            canvas.width = img.naturalWidth;
            canvas.height = img.naturalHeight;
            const ctx = canvas.getContext('2d', { willReadFrequently: true });
            ctx.drawImage(img, 0, 0);
            let sil = null;
            try {
                sil = measureSilhouette(ctx.getImageData(0, 0, img.naturalWidth, img.naturalHeight).data, img.naturalWidth, img.naturalHeight);
            } catch (_error) {
                sil = null;
            }
            sil ||= {
                left: 0,
                top: 0,
                right: img.naturalWidth,
                bottom: img.naturalHeight,
                head: { x: img.naturalWidth / 2, y: 0, width: img.naturalWidth * 0.5 },
            };
            measured.set(img.src, sil);
            return sil;
        };

        const silhouetteOf = (img) => {
            if (!img?.naturalWidth) return null;
            if (reference && reference.width === img.naturalWidth && reference.height === img.naturalHeight) {
                return reference.silhouette;
            }
            return measureImage(img);
        };

        const place = (img) => {
            const sil = silhouetteOf(img);
            if (!sil) return;
            const fit = fitSilhouette(sil, {
                width: window.innerWidth,
                height: window.innerHeight,
                topReserve: TOP_RESERVE,
                bottomReserve: FOOT_RESERVE,
            });
            if (!fit) return;
            img.style.left = `${fit.x}px`;
            img.style.top = `${fit.y}px`;
            img.style.width = `${img.naturalWidth * fit.scale}px`;
            img.style.height = `${img.naturalHeight * fit.scale}px`;
        };

        const onResize = () => {
            [...layers, talkImg].forEach(place);
            env.onLayout?.();
        };
        window.addEventListener('resize', onResize);

        const pop = () => {
            portraitRoot.classList.remove('is-pop');
            void portraitRoot.offsetWidth;
            portraitRoot.classList.add('is-pop');
        };

        const show = async (src, withPop) => {
            if (!src || src === currentSrc || failed.has(src) || disposed) return;
            currentSrc = src;
            const next = layers[1 - front];
            next.src = src;
            try {
                await next.decode();
            } catch (_error) {
                failed.add(src);
                if (!reference) resolveFigure(null);
                return;
            }
            if (disposed || src !== currentSrc) return;
            if (!reference) {
                reference = {
                    width: next.naturalWidth,
                    height: next.naturalHeight,
                    silhouette: measureImage(next),
                };
                resolveFigure(silhouetteAspect(reference.silhouette));
                if (talkImg.naturalWidth) place(talkImg);
            }
            place(next);
            next.classList.add('is-active');
            layers[front].classList.remove('is-active');
            front = 1 - front;
            activeImg = next;

            samplerCanvas.width = next.naturalWidth;
            samplerCanvas.height = next.naturalHeight;
            sampler.clearRect(0, 0, next.naturalWidth, next.naturalHeight);
            sampler.drawImage(next, 0, 0);
            if (withPop) pop();
            env.onLayout?.();
        };

        if (portraits.talk) {
            talkImg.src = portraits.talk;
            talkImg.decode().then(() => { if (!disposed) place(talkImg); }).catch(() => {});
        }

        const initialUrl = resolvePortraitUrl(portraits, env.frame);
        void show(initialUrl, false);

        let talking = false;
        const inWindow = (img) => {
            const r = drawnRect(img);
            const sil = r && silhouetteOf(img);
            return sil ? { r, sil } : null;
        };

        return {
            kind: 'portrait',
            figureReady,
            probe(x, y) {
                const r = drawnRect(activeImg);
                if (!r || x < r.x || y < r.y || x >= r.x + r.width || y >= r.y + r.height) return false;
                try {
                    const px = Math.min(samplerCanvas.width - 1, Math.max(0, Math.floor((x - r.x) / r.scale)));
                    const py = Math.min(samplerCanvas.height - 1, Math.max(0, Math.floor((y - r.y) / r.scale)));
                    const alphaVal = sampler.getImageData(px, py, 1, 1).data[3];
                    return alphaVal >= HIT_ALPHA;
                } catch (_error) {
                    return true;
                }
            },
            focus() {},
            bounds() {
                const got = inWindow(activeImg);
                if (!got) return null;
                const { r, sil } = got;
                return {
                    x: r.x + sil.left * r.scale,
                    y: r.y + sil.top * r.scale,
                    width: (sil.right - sil.left) * r.scale,
                    height: (sil.bottom - sil.top) * r.scale,
                };
            },
            head() {
                const got = inWindow(activeImg);
                if (!got) return null;
                const { r, sil } = got;
                return {
                    x: r.x + sil.head.x * r.scale,
                    y: r.y + sil.head.y * r.scale,
                    width: sil.head.width * r.scale,
                };
            },
            apply(nextFrame, { changed = true } = {}) {
                if (changed) {
                    void show(resolvePortraitUrl(portraits, nextFrame), true);
                }
            },
            setMouth(open) {
                if (!portraits.talk) return;
                const next = open > 0.2;
                if (next === talking) return;
                talking = next;
                portraitRoot.classList.toggle('is-talking', talking);
            },
            setWalk() {},
            setActive(level) { cssLife.setActive(level); },
            setSpeed() {},
            setPaused(p) { cssLife.setPaused(p); },
            life: cssLife,
            destroy() {
                disposed = true;
                window.removeEventListener('resize', onResize);
                cssLife.destroy();
                portraitRoot.hidden = true;
                portraitRoot.classList.remove('is-talking', 'is-pop');
                layers.forEach((img) => { img.classList.remove('is-active'); img.src = ''; });
                talkImg.src = '';
            },
        };
    }

    // Fallback: Avatar + Emotion Ring
    const avatarEl = $('avatar');
    const avatarImg = $('avatarImg');
    const avatarBadge = $('avatarBadge');
    $('portrait').hidden = true;
    avatarEl.hidden = false;
    if (outfit.avatar) {
        avatarImg.src = outfit.avatar;
        avatarImg.hidden = false;
    } else {
        avatarImg.hidden = true;
    }

    const applyAvatarFrame = (frame = {}) => {
        avatarEl.style.setProperty('--deskpet-ring', EMOTION_RING[frame.emotion] || EMOTION_RING.neutral);
        avatarBadge.textContent = frame.state === 'thinking' || frame.state === 'tool'
            ? '💭'
            : (EMOTION_EMOJI[frame.emotion] || '🙂');
    };
    applyAvatarFrame(env.frame);

    return {
        kind: 'avatar',
        figureReady: Promise.resolve(1.0),
        probe(x, y) {
            const b = avatarEl.getBoundingClientRect();
            return Math.hypot(x - (b.x + b.width / 2), y - (b.y + b.height / 2)) <= b.width / 2 + 4;
        },
        focus() {},
        bounds() {
            const b = avatarEl.getBoundingClientRect();
            return { x: b.x - 6, y: b.y - 6, width: b.width + 12, height: b.height + 12 };
        },
        head() {
            const b = avatarEl.getBoundingClientRect();
            return { x: b.x + b.width / 2, y: b.y, width: b.width * 0.8 };
        },
        apply(frame) { applyAvatarFrame(frame); },
        setMouth() {},
        setWalk() {},
        setActive(level) { cssLife.setActive(level); },
        setSpeed() {},
        setPaused(p) { cssLife.setPaused(p); },
        life: cssLife,
        destroy() {
            cssLife.destroy();
            avatarEl.hidden = true;
        },
    };
}
