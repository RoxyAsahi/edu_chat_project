'use strict';

// Main-process transparent DeskPet companion orchestrator for UniStudy (Unico).
// Owns custom protocol (`unistudy-deskpet://`), transparent always-on-top BrowserWindow,
// pixel-exact click-through polling, drag/throw/edge-snap/tuck/wander motion loops,
// native right-click menu, global shortcuts, persistence, and study/chat state sync.

const fs = require('fs-extra');
const path = require('path');
const { pathToFileURL } = require('url');
const edgeSnap = require('./edgeSnap');
const throwMotion = require('./throwMotion');
const wander = require('./wander');
const petPrefs = require('./petPrefs');
const { createPetAssets, DESKPET_SCHEME } = require('./petAssets');

const HIT_POLL_MS = 50;
const DRAG_TICK_MS = 16;
const DRAG_MAX_MS = 60000;
const TUCK_BACK_MS = 1200;
const TOPMOST_GUARD_MS = 10000;
const CRASH_WINDOW_MS = 60000;
const CRASH_LIMIT = 3;

function sanitizeBoundsNumber(value, fallback = 0) {
    return Number.isFinite(value) ? Math.round(value) : fallback;
}

function createDeskpetService({
    electron,
    srcRoot,
    dataRoot,
    getMainWindow,
    resolvePreload,
    dialogOverride = null,
} = {}) {
    const {
        BrowserWindow,
        Menu,
        nativeImage,
        screen,
        globalShortcut,
        protocol,
        net,
        dialog,
    } = electron;

    const assets = createPetAssets({ srcRoot, dataRoot });
    const stateDir = path.join(dataRoot, 'deskpet');
    const prefsFile = path.join(stateDir, 'settings.json');
    const stateFile = path.join(stateDir, 'state.json');

    let prefs = petPrefs.normalizePrefs({});
    let state = {
        position: null, // { x, y }
        tuck: null, // { side, tucked, outPos }
        aspects: {}, // outfitId -> number
    };
    let activeContext = {
        agentId: '',
        agentName: 'Unico',
        topicId: '',
        topicTitle: '',
        avatarUrl: '',
        fsrsDueCount: 0,
        focusStatus: 'idle',
        focusGoal: '',
        focusRemainingMinutes: 0,
    };

    let pet = null; // { win, ready, scale, outfit, aspect, ignoringMouse, interactive, drag, snap, walk, tuck, tuckTimer, hitPoll, lastGaze, figure, crashTimes }
    let topmostGuard = null;
    let ipcRegistered = false;
    let protocolRegistered = false;
    let displayListenersBound = false;
    let shuttingDown = false;
    let writeChain = Promise.resolve();
    let nameIconCache = null;

    // ---- Persistence ---------------------------------------------------------

    async function loadFromDisk() {
        await fs.ensureDir(stateDir);
        try {
            if (await fs.pathExists(prefsFile)) {
                const rawPrefs = await fs.readJson(prefsFile);
                prefs = petPrefs.normalizePrefs(rawPrefs);
                if (rawPrefs && typeof rawPrefs.outfitId === 'string' && rawPrefs.outfitId.trim() !== prefs.outfitId) {
                    // a retired outfit id was migrated; write it back so the saved choice matches
                    await persistPrefs();
                }
            }
        } catch (error) {
            console.warn('[DeskPet] Failed to load settings.json, using defaults:', error?.message || error);
        }
        try {
            if (await fs.pathExists(stateFile)) {
                const raw = await fs.readJson(stateFile);
                if (raw && typeof raw === 'object') {
                    state = {
                        position: raw.position && Number.isFinite(raw.position.x) && Number.isFinite(raw.position.y)
                            ? { x: Math.round(raw.position.x), y: Math.round(raw.position.y) }
                            : null,
                        tuck: raw.tuck && raw.tuck.side && raw.tuck.tucked && raw.tuck.outPos
                            ? raw.tuck
                            : null,
                        aspects: raw.aspects && typeof raw.aspects === 'object' ? { ...raw.aspects } : {},
                    };
                }
            }
        } catch (error) {
            console.warn('[DeskPet] Failed to load state.json, using defaults:', error?.message || error);
        }
    }

    function queueWrite(filePath, data) {
        writeChain = writeChain.then(async () => {
            await fs.ensureDir(stateDir);
            const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
            await fs.writeJson(tmp, data, { spaces: 2 });
            await fs.move(tmp, filePath, { overwrite: true });
        }).catch((error) => {
            console.warn('[DeskPet] Atomic write failed:', error?.message || error);
        });
        return writeChain;
    }

    function persistPrefs() {
        return queueWrite(prefsFile, prefs);
    }

    function persistState() {
        return queueWrite(stateFile, state);
    }

    // ---- Custom Protocol -----------------------------------------------------

    function registerProtocol() {
        if (protocolRegistered || !protocol || typeof protocol.handle !== 'function') {
            return;
        }
        try {
            protocol.handle(DESKPET_SCHEME, async (request) => {
                const resolved = assets.resolveProtocolFile(request.url);
                if (!resolved || !(await fs.pathExists(resolved.filePath))) {
                    return new Response('Not Found', { status: 404 });
                }
                if (net && typeof net.fetch === 'function') {
                    const response = await net.fetch(pathToFileURL(resolved.filePath).toString());
                    const headers = new Headers(response.headers);
                    headers.set('Content-Type', resolved.mimeType);
                    headers.set('Cache-Control', 'no-store');
                    return new Response(response.body, {
                        status: response.status,
                        headers,
                    });
                }
                const buffer = await fs.readFile(resolved.filePath);
                return new Response(buffer, {
                    status: 200,
                    headers: {
                        'Content-Type': resolved.mimeType,
                        'Cache-Control': 'no-store',
                    },
                });
            });
            protocolRegistered = true;
        } catch (error) {
            console.warn('[DeskPet] Protocol registration warning:', error?.message || error);
        }
    }

    // ---- Display Geometry Helpers -------------------------------------------

    function workAreaAt(rect) {
        try {
            if (rect && Number.isFinite(rect.x) && Number.isFinite(rect.y)) {
                const match = screen.getDisplayMatching({
                    x: sanitizeBoundsNumber(rect.x),
                    y: sanitizeBoundsNumber(rect.y),
                    width: Math.max(1, sanitizeBoundsNumber(rect.width, 300)),
                    height: Math.max(1, sanitizeBoundsNumber(rect.height, 400)),
                });
                if (match?.workArea) return match.workArea;
            }
            return screen.getPrimaryDisplay().workArea;
        } catch (_error) {
            return { x: 0, y: 0, width: 1280, height: 800 };
        }
    }

    function isOuterEdge(area, side, centerY) {
        try {
            const displays = screen.getAllDisplays();
            if (displays.length <= 1) return true;
            const probeX = side === 'left' ? area.x - 16 : area.x + area.width + 16;
            return !displays.some((display) => {
                const b = display.bounds;
                return probeX >= b.x && probeX <= b.x + b.width && centerY >= b.y && centerY <= b.y + b.height;
            });
        } catch (_error) {
            return true;
        }
    }

    function applyBounds(targetPet, bounds) {
        if (!targetPet || targetPet.win.isDestroyed()) return;
        const safe = {
            x: sanitizeBoundsNumber(bounds.x),
            y: sanitizeBoundsNumber(bounds.y),
            width: Math.max(240, sanitizeBoundsNumber(bounds.width, 320)),
            height: Math.max(300, sanitizeBoundsNumber(bounds.height, 420)),
        };
        try {
            targetPet.win.setBounds(safe, false);
        } catch (_error) {
            // Ignore transient display geometry errors.
        }
    }

    // ---- Main Window Notification -------------------------------------------

    function getPublicStatus() {
        const isOpen = Boolean(pet && !pet.win.isDestroyed());
        const isVisible = Boolean(isOpen && pet.win.isVisible());
        return {
            open: isOpen,
            visible: isVisible,
            prefs: { ...prefs, shortcuts: { ...prefs.shortcuts } },
            activeContext: { ...activeContext },
        };
    }

    function broadcastStatus() {
        const status = getPublicStatus();
        const mainWin = typeof getMainWindow === 'function' ? getMainWindow() : null;
        if (mainWin && !mainWin.isDestroyed()) {
            mainWin.webContents.send('deskpet:status-changed', status);
        }
    }

    function sendToPet(channel, payload) {
        if (!pet || pet.win.isDestroyed()) return false;
        try {
            pet.win.webContents.send(channel, payload);
            return true;
        } catch (_error) {
            return false;
        }
    }

    // ---- Mouse Pass-Through & Topmost Guard ---------------------------------

    const TOPMOST_LEVEL = process.platform === 'darwin' ? 'floating' : 'screen-saver';

    function reassertTopmost(targetPet) {
        if (!targetPet || targetPet.win.isDestroyed() || !targetPet.win.isVisible() || targetPet.drag || shuttingDown) {
            return;
        }
        try {
            targetPet.win.setAlwaysOnTop(true, TOPMOST_LEVEL);
        } catch (_error) {
            // Ignore platform restrictions.
        }
    }

    function syncTopmostGuard() {
        const shouldRun = Boolean(pet && !pet.win.isDestroyed());
        if (shouldRun && !topmostGuard) {
            topmostGuard = setInterval(() => {
                if (pet) reassertTopmost(pet);
            }, TOPMOST_GUARD_MS);
            topmostGuard.unref?.();
        } else if (!shouldRun && topmostGuard) {
            clearInterval(topmostGuard);
            topmostGuard = null;
        }
    }

    function setIgnoreMouse(targetPet, ignore) {
        if (!targetPet || targetPet.win.isDestroyed()) return;
        if (ignore && targetPet.drag) return;
        if (targetPet.ignoringMouse === 'through') return;
        if (ignore === targetPet.ignoringMouse) return;
        targetPet.ignoringMouse = ignore;
        try {
            targetPet.win.setIgnoreMouseEvents(Boolean(ignore), { forward: true });
        } catch (_error) {
            // Ignore unsupported environments.
        }
    }

    function applyClickThrough(targetPet) {
        if (!targetPet || targetPet.win.isDestroyed()) return;
        const through = prefs.clickThrough === true && !targetPet.interactive;
        if (through) {
            if (targetPet.ignoringMouse === 'through') return;
            targetPet.ignoringMouse = 'through';
            try {
                targetPet.win.setIgnoreMouseEvents(true);
            } catch (_error) {
                // Ignore unsupported environments.
            }
        } else if (targetPet.ignoringMouse === 'through') {
            targetPet.ignoringMouse = null;
            setIgnoreMouse(targetPet, true);
        }
    }

    function applyCaptureProtection(win) {
        if (!win || win.isDestroyed()) return;
        try {
            win.setContentProtection(prefs.hideFromCapture === true);
        } catch (_error) {
            // Platform may not support content protection.
        }
    }

    function startHitPoll(targetPet) {
        clearInterval(targetPet.hitPoll);
        targetPet.hitPoll = setInterval(() => {
            if (!targetPet || targetPet.win.isDestroyed() || targetPet.drag || !targetPet.win.isVisible()) {
                return;
            }
            let cursor;
            let bounds;
            try {
                cursor = screen.getCursorScreenPoint();
                bounds = targetPet.win.getBounds();
            } catch (_error) {
                return;
            }
            const inside = cursor.x >= bounds.x
                && cursor.y >= bounds.y
                && cursor.x < bounds.x + bounds.width
                && cursor.y < bounds.y + bounds.height;
            if (!inside) {
                if (!targetPet.interactive) {
                    setIgnoreMouse(targetPet, true);
                }
                const gazeKey = `${cursor.x},${cursor.y}`;
                if (prefs.followCursor && targetPet.lastGaze !== gazeKey) {
                    targetPet.lastGaze = gazeKey;
                    sendToPet('deskpet:cursor', {
                        x: cursor.x - bounds.x,
                        y: cursor.y - bounds.y,
                        outside: true,
                    });
                }
                return;
            }
            targetPet.lastGaze = null;
            sendToPet('deskpet:cursor', {
                x: cursor.x - bounds.x,
                y: cursor.y - bounds.y,
                outside: false,
            });
        }, HIT_POLL_MS);
        targetPet.hitPoll.unref?.();
    }

    // ---- Motion Loops (Drag / Throw / Edge-Snap / Tuck / Wander) ------------

    function stopSnap(targetPet) {
        if (!targetPet) return;
        if (targetPet.snap) {
            clearInterval(targetPet.snap);
            targetPet.snap = null;
        }
    }

    function stopWalk(targetPet, { save = true } = {}) {
        if (!targetPet || !targetPet.walk) return;
        clearInterval(targetPet.walk);
        targetPet.walk = null;
        if (targetPet.win.isDestroyed()) return;
        sendToPet('deskpet:walk', { dir: null });
        if (save) {
            const [x, y] = targetPet.win.getPosition();
            state.position = { x, y };
            void persistState();
        }
    }

    function stopDrag(targetPet, { save = false } = {}) {
        if (!targetPet || !targetPet.drag) return;
        clearInterval(targetPet.drag.timer);
        targetPet.drag = null;
        if (save && !targetPet.win.isDestroyed()) {
            const [x, y] = targetPet.win.getPosition();
            state.position = { x, y };
            void persistState();
        }
    }

    function untuck(targetPet) {
        if (!targetPet) return;
        clearTimeout(targetPet.tuckTimer);
        targetPet.tuck = null;
        stopSnap(targetPet);
        stopWalk(targetPet, { save: false });
    }

    function playFrames(targetPet, frames, { stop, halted = () => false, done } = {}) {
        const size = targetPet.win.getBounds();
        const queue = Array.isArray(frames) ? [...frames] : [];
        let finished = false;
        const finish = () => {
            if (finished) return;
            finished = true;
            clearInterval(id);
            stop?.();
        };
        const id = setInterval(() => {
            if (finished) return;
            const next = queue.shift();
            if (!next || targetPet.win.isDestroyed() || targetPet.drag || halted()) {
                finish();
                return;
            }
            applyBounds(targetPet, { x: next.x, y: next.y, width: size.width, height: size.height });
            if (!queue.length) {
                finish();
                done?.(next);
            }
        }, DRAG_TICK_MS);
        return id;
    }

    function startSnap(targetPet, frames, done) {
        stopSnap(targetPet);
        const id = playFrames(targetPet, frames, {
            halted: () => targetPet.snap !== id,
            stop: () => {
                if (targetPet.snap === id) targetPet.snap = null;
            },
            done,
        });
        targetPet.snap = id;
        return id;
    }

    function slideTo(targetPet, to, done) {
        stopSnap(targetPet);
        if (!targetPet || targetPet.win.isDestroyed()) return;
        const cur = targetPet.win.getBounds();
        if (cur.x === to.x && cur.y === to.y) {
            done?.();
            return;
        }
        startSnap(targetPet, edgeSnap.snapFrames(cur, to), done);
    }

    function setWantOut(targetPet, want) {
        const tuck = targetPet?.tuck;
        if (!tuck || targetPet.drag || targetPet.win.isDestroyed()) return;
        clearTimeout(targetPet.tuckTimer);
        if (want) {
            if (!tuck.isOut) {
                tuck.isOut = true;
                slideTo(targetPet, tuck.outPos);
            }
        } else if (tuck.isOut) {
            targetPet.tuckTimer = setTimeout(() => {
                if (targetPet.tuck !== tuck || targetPet.drag || targetPet.win.isDestroyed()) return;
                tuck.isOut = false;
                slideTo(targetPet, tuck.tucked);
            }, TUCK_BACK_MS);
        }
    }

    function moveWithCursor(targetPet, drag) {
        let cursor;
        try {
            cursor = screen.getCursorScreenPoint();
        } catch (_error) {
            return;
        }
        const samples = drag.samples || (drag.samples = []);
        const last = samples[samples.length - 1];
        if (!last || last.x !== cursor.x || last.y !== cursor.y) {
            samples.push({ t: Date.now(), x: cursor.x, y: cursor.y });
        }
        if (samples.length > 12) samples.shift();
        const cur = targetPet.win.getBounds();
        applyBounds(targetPet, {
            x: Math.round(cursor.x - drag.dx),
            y: Math.round(cursor.y - drag.dy),
            width: cur.width,
            height: cur.height,
        });
    }

    function startDrag(targetPet, origin = {}) {
        if (!targetPet || targetPet.win.isDestroyed() || targetPet.ignoringMouse === 'through') return;
        stopDrag(targetPet);
        stopSnap(targetPet);
        clearTimeout(targetPet.tuckTimer);
        targetPet.tuck = null;
        stopWalk(targetPet, { save: false });

        const bounds = targetPet.win.getBounds();
        const local = origin?.local;
        const validLocal = local
            && Number.isFinite(local.x)
            && Number.isFinite(local.y)
            && local.x >= 0
            && local.y >= 0
            && local.x <= bounds.width
            && local.y <= bounds.height;
        const p = validLocal
            ? { x: bounds.x + local.x, y: bounds.y + local.y }
            : (Number.isFinite(origin?.x) && Number.isFinite(origin?.y) ? origin : screen.getCursorScreenPoint());
        const drag = {
            dx: p.x - bounds.x,
            dy: p.y - bounds.y,
            startedAt: Date.now(),
            samples: [],
            timer: null,
        };
        drag.timer = setInterval(() => {
            if (targetPet.win.isDestroyed() || targetPet.drag !== drag) {
                clearInterval(drag.timer);
                return;
            }
            if (Date.now() - drag.startedAt > DRAG_MAX_MS) {
                stopDrag(targetPet, { save: true });
                return;
            }
            moveWithCursor(targetPet, drag);
        }, DRAG_TICK_MS);
        targetPet.drag = drag;
        setIgnoreMouse(targetPet, false);
        moveWithCursor(targetPet, drag);
    }

    function endDrag(targetPet, report = {}) {
        if (!targetPet || !targetPet.drag || targetPet.win.isDestroyed()) return;
        moveWithCursor(targetPet, targetPet.drag);
        const samples = targetPet.drag.samples;
        stopDrag(targetPet, { save: true });

        const figure = report?.figure && Number.isFinite(report.figure.width) ? report.figure : targetPet.figure;
        const free = report?.free === true;
        const winBounds = targetPet.win.getBounds();
        const area = workAreaAt(winBounds);
        const tuck = !free && figure
            ? edgeSnap.tuckPosition(winBounds, figure, area, (side, y) => isOuterEdge(area, side, y))
            : null;

        if (!free && figure && !tuck) {
            const vel = throwMotion.releaseVelocity(samples, Date.now());
            const frames = throwMotion.throwPath(winBounds, figure, area, vel, DRAG_TICK_MS);
            if (frames && frames.length) {
                startSnap(targetPet, frames, (last) => {
                    state.position = { x: last.x, y: last.y };
                    state.tuck = null;
                    void persistState();
                    sendToPet('deskpet:landed', {});
                });
                return;
            }
        }

        if (tuck) {
            targetPet.tuck = {
                side: tuck.side,
                tucked: tuck.tucked,
                outPos: tuck.out,
                isOut: false,
            };
            slideTo(targetPet, tuck.tucked, () => {
                state.position = { ...tuck.tucked };
                state.tuck = { side: tuck.side, tucked: tuck.tucked, outPos: tuck.out };
                void persistState();
            });
            return;
        }

        state.tuck = null;
        if (!free && figure) {
            const snap = edgeSnap.snapPosition(winBounds, figure, area);
            if (snap && (snap.x !== winBounds.x || snap.y !== winBounds.y)) {
                slideTo(targetPet, snap, () => {
                    state.position = { x: snap.x, y: snap.y };
                    void persistState();
                });
                return;
            }
        }
        state.position = { x: winBounds.x, y: winBounds.y };
        void persistState();
    }

    function startWalk(targetPet, figure) {
        if (!targetPet || !prefs.wander || targetPet.walk || targetPet.drag || targetPet.snap || targetPet.tuck || targetPet.interactive) {
            return false;
        }
        if (targetPet.win.isDestroyed() || !targetPet.win.isVisible()) return false;
        const winBounds = targetPet.win.getBounds();
        const area = workAreaAt(winBounds);
        const target = wander.wanderTarget(winBounds, figure || targetPet.figure, area);
        if (!target) return false;
        sendToPet('deskpet:walk', { dir: target.dir });
        targetPet.walk = playFrames(targetPet, wander.walkFrames(winBounds, target, DRAG_TICK_MS), {
            stop: () => stopWalk(targetPet),
            halted: () => !targetPet.win.isVisible(),
        });
        return true;
    }

    // ---- Outfit & Scale Management ------------------------------------------

    async function resolveCurrentOutfit() {
        const outfits = await assets.listOutfits({ agentAvatarUrl: activeContext.avatarUrl });
        const picked = assets.pickOutfit(outfits, prefs.outfitId);
        return { outfits, picked };
    }

    async function buildInitPayload() {
        const { outfits, picked } = await resolveCurrentOutfit();
        return {
            prefs: { ...prefs, shortcuts: { ...prefs.shortcuts } },
            outfit: picked,
            outfits: outfits.map(({ id, name, kind, badge, previewUrl, description }) => ({
                id, name, kind, badge, previewUrl, description,
            })),
            context: { ...activeContext },
        };
    }

    function applyWindowScale(nextScale, { aspect = null, kind = null } = {}) {
        if (!pet || pet.win.isDestroyed()) return;
        untuck(pet);
        const curBounds = pet.win.getBounds();
        const area = workAreaAt(curBounds);
        const effAspect = Number.isFinite(aspect) ? aspect : pet.aspect;
        const effKind = kind || pet.outfit?.kind || 'portrait';
        const fitted = petPrefs.fitScale(nextScale, area, effAspect, effKind);
        const nextSize = petPrefs.windowSizeForScale(fitted, effAspect, effKind);
        const anchored = petPrefs.resizeAnchored(curBounds, nextSize, area);
        pet.scale = fitted;
        applyBounds(pet, anchored);
        state.position = { x: anchored.x, y: anchored.y };
        state.tuck = null;
        void persistState();
        sendToPet('deskpet:prefs', { ...prefs, scale: fitted });
    }

    async function setOutfit(outfitId, { openIfClosed = false } = {}) {
        const { outfits } = await resolveCurrentOutfit();
        const target = outfits.find((item) => item.id === outfitId);
        if (!target) {
            return { success: false, error: '未找到指定形象。' };
        }
        prefs = petPrefs.mergePrefs(prefs, { outfitId: target.id });
        await persistPrefs();

        if (!pet || pet.win.isDestroyed()) {
            if (openIfClosed) {
                return openPet();
            }
            broadcastStatus();
            return { success: true, status: getPublicStatus() };
        }

        pet.outfit = target;
        pet.aspect = state.aspects[target.id] || null;
        applyWindowScale(prefs.scale, { aspect: pet.aspect, kind: target.kind });
        sendToPet('deskpet:outfit', { outfit: target });
        broadcastStatus();
        return { success: true, status: getPublicStatus() };
    }

    async function updatePrefs(patch = {}) {
        const prev = prefs;
        prefs = petPrefs.mergePrefs(prefs, patch);
        await persistPrefs();

        if (pet && !pet.win.isDestroyed()) {
            if (patch.scale != null && prefs.scale !== prev.scale) {
                applyWindowScale(prefs.scale);
            }
            if (patch.outfitId && prefs.outfitId !== prev.outfitId) {
                await setOutfit(prefs.outfitId);
            }
            if (patch.clickThrough != null) {
                applyClickThrough(pet);
            }
            if (patch.hideFromCapture != null) {
                applyCaptureProtection(pet.win);
            }
            if (patch.wander === false) {
                stopWalk(pet, { save: true });
            }
            sendToPet('deskpet:prefs', { ...prefs });
        }
        if (patch.shortcuts) {
            registerShortcuts();
        }
        broadcastStatus();
        return { success: true, status: getPublicStatus() };
    }

    // ---- Native Right-Click Context Menu ------------------------------------

    function getStarIcon() {
        if (nameIconCache || !nativeImage || typeof nativeImage.createFromBitmap !== 'function') {
            return nameIconCache;
        }
        try {
            const size = 16;
            const pixels = Buffer.alloc(size * size * 4);
            for (let y = 0; y < size; y += 1) {
                for (let x = 0; x < size; x += 1) {
                    const dx = Math.abs(x - 7.5);
                    const dy = Math.abs(y - 7.5);
                    const alpha = Math.max(0, Math.min(1, 7.5 - dx - dy - 2 * Math.min(dx, dy)));
                    const offset = (y * size + x) * 4;
                    pixels[offset] = Math.round(235 * alpha);
                    pixels[offset + 1] = Math.round(145 * alpha);
                    pixels[offset + 2] = Math.round(77 * alpha);
                    pixels[offset + 3] = Math.round(255 * alpha);
                }
            }
            nameIconCache = nativeImage.createFromBitmap(pixels, { width: size, height: size, scaleFactor: 1 });
        } catch (_error) {
            nameIconCache = null;
        }
        return nameIconCache;
    }

    async function showContextMenu() {
        if (!pet || pet.win.isDestroyed() || !Menu) return;
        stopWalk(pet);
        const { outfits } = await resolveCurrentOutfit();
        if (!pet || pet.win.isDestroyed()) return;

        const icon = getStarIcon();
        const template = [
            {
                label: `${activeContext.agentName || 'Unico'} · UniStudy 桌宠`,
                ...(icon ? { icon } : {}),
                enabled: false,
            },
            { type: 'separator' },
            {
                label: '和 TA 说话',
                click: () => {
                    if (!pet || pet.win.isDestroyed()) return;
                    pet.win.focus();
                    sendToPet('deskpet:open-composer', {});
                },
            },
            {
                label: '打开 UniStudy 主窗口',
                click: () => focusMainWindow(),
            },
            { type: 'separator' },
            {
                label: '换装',
                submenu: outfits.map((item) => ({
                    label: `${item.name}${item.badge ? ` (${item.badge})` : ''}`,
                    type: 'radio',
                    checked: item.id === prefs.outfitId,
                    click: () => {
                        void setOutfit(item.id);
                    },
                })),
            },
            {
                label: '大小',
                submenu: [0.75, 1.0, 1.25, 1.5, 2.0].map((val) => ({
                    label: `${Math.round(val * 100)}%`,
                    type: 'radio',
                    checked: Math.abs(prefs.scale - val) < 0.06,
                    click: () => {
                        void updatePrefs({ scale: val });
                    },
                })),
            },
            { type: 'separator' },
            {
                label: '免打扰',
                type: 'checkbox',
                checked: prefs.doNotDisturb === true,
                click: (item) => {
                    void updatePrefs({ doNotDisturb: item.checked });
                },
            },
            {
                label: '只看不点（鼠标穿透）',
                type: 'checkbox',
                checked: prefs.clickThrough === true,
                click: (item) => {
                    void updatePrefs({ clickThrough: item.checked });
                },
            },
            {
                label: '沿任务栏溜达',
                type: 'checkbox',
                checked: prefs.wander === true,
                click: (item) => {
                    void updatePrefs({ wander: item.checked });
                },
            },
            { type: 'separator' },
            {
                label: '桌宠设置…',
                click: () => openSettingsSection(),
            },
            {
                label: '隐藏桌宠',
                click: () => hidePet(),
            },
        ];

        Menu.buildFromTemplate(template).popup({ window: pet.win });
    }

    // ---- Main Window Focus & Settings Bridge --------------------------------

    function focusMainWindow() {
        const mainWin = typeof getMainWindow === 'function' ? getMainWindow() : null;
        if (!mainWin || mainWin.isDestroyed()) return false;
        if (mainWin.isMinimized()) mainWin.restore();
        if (!mainWin.isVisible()) mainWin.show();
        mainWin.focus();
        return true;
    }

    function openSettingsSection() {
        focusMainWindow();
        const mainWin = typeof getMainWindow === 'function' ? getMainWindow() : null;
        if (mainWin && !mainWin.isDestroyed()) {
            mainWin.webContents.send('deskpet:open-settings', { section: 'deskpet' });
        }
    }

    // ---- Window Lifecycle ---------------------------------------------------

    async function openPet() {
        registerProtocol();
        if (pet && !pet.win.isDestroyed()) {
            pet.win.showInactive();
            reassertTopmost(pet);
            prefs = petPrefs.mergePrefs(prefs, { enabled: true });
            await persistPrefs();
            broadcastStatus();
            return { success: true, status: getPublicStatus() };
        }

        const { picked } = await resolveCurrentOutfit();
        const savedAspect = picked?.id ? state.aspects[picked.id] || null : null;
        const primaryArea = workAreaAt(state.position ? { ...state.position, width: 320, height: 420 } : null);
        const scale = petPrefs.fitScale(prefs.scale, primaryArea, savedAspect, picked?.kind || 'portrait');
        const size = petPrefs.windowSizeForScale(scale, savedAspect, picked?.kind || 'portrait');

        let initialBounds;
        if (state.position && Number.isFinite(state.position.x) && Number.isFinite(state.position.y)) {
            initialBounds = petPrefs.clampBoundsToWorkArea(
                { x: state.position.x, y: state.position.y, width: size.width, height: size.height },
                primaryArea,
            );
        } else {
            initialBounds = petPrefs.defaultWindowBounds(primaryArea, size);
        }

        const preloadPath = typeof resolvePreload === 'function' ? resolvePreload() : undefined;
        const win = new BrowserWindow({
            ...initialBounds,
            frame: false,
            transparent: true,
            backgroundColor: '#00000000',
            hasShadow: false,
            resizable: false,
            maximizable: false,
            minimizable: false,
            fullscreenable: false,
            skipTaskbar: true,
            alwaysOnTop: true,
            ...(process.platform === 'win32' ? { type: 'toolbar' } : {}),
            show: false,
            title: 'UniStudy 桌面桌宠',
            webPreferences: {
                preload: preloadPath,
                contextIsolation: true,
                nodeIntegration: false,
                sandbox: true,
                backgroundThrottling: false,
            },
        });

        applyCaptureProtection(win);
        win.setAlwaysOnTop(true, TOPMOST_LEVEL);
        try {
            win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
        } catch (_error) {
            // Optional platform feature.
        }
        try {
            win.setIgnoreMouseEvents(true, { forward: true });
        } catch (_error) {
            // Optional platform feature.
        }

        pet = {
            win,
            ready: false,
            scale,
            outfit: picked,
            aspect: savedAspect,
            ignoringMouse: true,
            interactive: false,
            drag: null,
            snap: null,
            walk: null,
            tuck: null,
            tuckTimer: null,
            hitPoll: null,
            lastGaze: null,
            figure: null,
            crashTimes: [],
        };

        prefs = petPrefs.mergePrefs(prefs, { enabled: true, scale });
        await persistPrefs();

        win.once('ready-to-show', () => {
            if (!pet || pet.win !== win || win.isDestroyed()) return;
            win.showInactive();
            reassertTopmost(pet);
            broadcastStatus();
        });

        win.on('show', () => {
            sendToPet('deskpet:visibility', { visible: true });
            broadcastStatus();
        });

        win.on('hide', () => {
            sendToPet('deskpet:visibility', { visible: false });
            broadcastStatus();
        });

        win.on('always-on-top-changed', (_event, onTop) => {
            if (!onTop && !shuttingDown && pet && pet.win === win) {
                setImmediate(() => reassertTopmost(pet));
            }
        });

        win.webContents.on('render-process-gone', (_event, details) => {
            console.warn('[DeskPet] renderer gone:', details?.reason);
            if (!pet || pet.win !== win || win.isDestroyed()) return;
            stopDrag(pet, { save: true });
            pet.interactive = false;
            if (details?.reason === 'clean-exit') return;
            const now = Date.now();
            pet.crashTimes = [...pet.crashTimes.filter((t) => now - t < CRASH_WINDOW_MS), now];
            if (pet.crashTimes.length <= CRASH_LIMIT) {
                setTimeout(() => {
                    if (!win.isDestroyed()) win.reload();
                }, 250);
            } else {
                win.close();
            }
        });

        win.on('closed', () => {
            if (pet && pet.win === win) {
                clearInterval(pet.hitPoll);
                clearTimeout(pet.tuckTimer);
                stopSnap(pet);
                stopWalk(pet, { save: false });
                stopDrag(pet, { save: false });
                pet = null;
            }
            syncTopmostGuard();
            if (!shuttingDown) {
                prefs = petPrefs.mergePrefs(prefs, { enabled: false });
                void persistPrefs();
            }
            broadcastStatus();
        });

        await win.loadURL(assets.pageUrl());
        if (pet && pet.win === win && !win.isDestroyed()) {
            startHitPoll(pet);
            applyClickThrough(pet);
            syncTopmostGuard();
        }
        broadcastStatus();
        return { success: true, status: getPublicStatus() };
    }

    function hidePet() {
        if (!pet || pet.win.isDestroyed()) {
            return { success: true, status: getPublicStatus() };
        }
        stopWalk(pet, { save: true });
        pet.win.hide();
        prefs = petPrefs.mergePrefs(prefs, { enabled: false });
        void persistPrefs();
        broadcastStatus();
        return { success: true, status: getPublicStatus() };
    }

    function closePet() {
        if (pet && !pet.win.isDestroyed()) {
            pet.win.close();
        }
        return { success: true, status: getPublicStatus() };
    }

    async function togglePet() {
        if (pet && !pet.win.isDestroyed() && pet.win.isVisible()) {
            return hidePet();
        }
        return openPet();
    }

    async function talkToPet() {
        if (!pet || pet.win.isDestroyed() || !pet.win.isVisible()) {
            await openPet();
        }
        if (pet && !pet.win.isDestroyed()) {
            pet.win.focus();
            sendToPet('deskpet:open-composer', { toggle: true });
        }
        return { success: true, status: getPublicStatus() };
    }

    // ---- Global Shortcuts & Display Listeners -------------------------------

    function unregisterShortcuts() {
        if (!globalShortcut || typeof globalShortcut.unregister !== 'function') return;
        try {
            if (prefs.shortcuts.toggle) globalShortcut.unregister(prefs.shortcuts.toggle);
            if (prefs.shortcuts.talk) globalShortcut.unregister(prefs.shortcuts.talk);
        } catch (_error) {
            // Ignore shortcut cleanup errors.
        }
    }

    function registerShortcuts() {
        if (!globalShortcut || typeof globalShortcut.register !== 'function') return;
        try {
            if (prefs.shortcuts.toggle) {
                globalShortcut.unregister(prefs.shortcuts.toggle);
                globalShortcut.register(prefs.shortcuts.toggle, () => {
                    void togglePet();
                });
            }
            if (prefs.shortcuts.talk) {
                globalShortcut.unregister(prefs.shortcuts.talk);
                globalShortcut.register(prefs.shortcuts.talk, () => {
                    void talkToPet();
                });
            }
        } catch (error) {
            console.warn('[DeskPet] Global shortcut registration skipped:', error?.message || error);
        }
    }

    function bindDisplayListeners() {
        if (displayListenersBound || !screen || typeof screen.on !== 'function') return;
        const onDisplayChange = () => {
            if (!pet || pet.win.isDestroyed()) return;
            untuck(pet);
            const bounds = pet.win.getBounds();
            const clamped = petPrefs.clampBoundsToWorkArea(bounds, workAreaAt(bounds));
            applyBounds(pet, clamped);
        };
        screen.on('display-metrics-changed', onDisplayChange);
        screen.on('display-removed', onDisplayChange);
        displayListenersBound = true;
    }

    // ---- Live Chat Stream Mirror Hook ---------------------------------------

    function handleChatStreamEvent(payload = {}, context = {}) {
        if (!pet || pet.win.isDestroyed() || !pet.win.isVisible()) return;
        if (!prefs.mirrorChatReplies) return;
        if (prefs.doNotDisturb && !context.fromDeskpet) return;

        const type = payload?.type || '';
        if (type === 'start' || type === 'thinking' || type === 'reasoning') {
            sendToPet('deskpet:stream', {
                phase: 'thinking',
                requestId: payload.requestId || '',
                topicTitle: context.topicTitle || activeContext.topicTitle || '',
                agentName: context.agentName || activeContext.agentName || '',
            });
            return;
        }
        if (type === 'tool-call' || type === 'tool_start' || type === 'tool-start') {
            sendToPet('deskpet:stream', {
                phase: 'tool',
                requestId: payload.requestId || '',
                toolName: payload.toolName || payload.name || '学习工具',
                topicTitle: context.topicTitle || activeContext.topicTitle || '',
            });
            return;
        }
        if (type === 'chunk' || type === 'delta' || type === 'content') {
            const delta = payload.content ?? payload.delta ?? payload.text ?? '';
            if (delta) {
                sendToPet('deskpet:stream', {
                    phase: 'chunk',
                    requestId: payload.requestId || '',
                    delta: String(delta),
                    topicTitle: context.topicTitle || activeContext.topicTitle || '',
                });
            }
            return;
        }
        if (type === 'done' || type === 'end' || type === 'complete') {
            sendToPet('deskpet:stream', {
                phase: 'done',
                requestId: payload.requestId || '',
                fullContent: typeof payload.content === 'string' ? payload.content : '',
                topicTitle: context.topicTitle || activeContext.topicTitle || '',
            });
            return;
        }
        if (type === 'error') {
            sendToPet('deskpet:stream', {
                phase: 'error',
                requestId: payload.requestId || '',
                message: payload.error || payload.message || '请求出错了',
            });
            return;
        }
        if (type === 'aborted' || type === 'interrupted') {
            sendToPet('deskpet:stream', {
                phase: 'aborted',
                requestId: payload.requestId || '',
            });
        }
    }

    // ---- IPC Registration ---------------------------------------------------

    function registerIpc(ipcMain) {
        if (ipcRegistered || !ipcMain) return;

        // Main window -> DeskPet controls
        ipcMain.handle('deskpet:get-status', async () => {
            const { outfits } = await resolveCurrentOutfit();
            return {
                success: true,
                ...getPublicStatus(),
                outfits: outfits.map(({ id, name, kind, badge, previewUrl, description, builtin }) => ({
                    id, name, kind, badge, previewUrl, description, builtin,
                })),
            };
        });
        ipcMain.handle('deskpet:open', () => openPet());
        ipcMain.handle('deskpet:hide', () => hidePet());
        ipcMain.handle('deskpet:close', () => closePet());
        ipcMain.handle('deskpet:toggle', () => togglePet());
        ipcMain.handle('deskpet:talk', () => talkToPet());
        ipcMain.handle('deskpet:update-prefs', (_event, patch) => updatePrefs(patch));
        ipcMain.handle('deskpet:set-outfit', (_event, payload) => {
            const outfitId = typeof payload === 'string' ? payload : payload?.outfitId;
            const openIfClosed = typeof payload === 'object' && payload?.openIfClosed === true;
            return setOutfit(outfitId, { openIfClosed });
        });
        ipcMain.handle('deskpet:list-outfits', async () => {
            const { outfits } = await resolveCurrentOutfit();
            return {
                success: true,
                outfits: outfits.map(({ id, name, kind, badge, previewUrl, description, builtin }) => ({
                    id, name, kind, badge, previewUrl, description, builtin,
                })),
            };
        });
        ipcMain.handle('deskpet:import-outfit', async (_event, payload = {}) => {
            let filePaths = Array.isArray(payload?.filePaths) ? payload.filePaths : null;
            if (!filePaths) {
                const activeDialog = dialogOverride || dialog;
                const mainWin = typeof getMainWindow === 'function' ? getMainWindow() : null;
                const picked = await activeDialog.showOpenDialog(mainWin || undefined, {
                    title: '导入自定义桌宠形象（立绘图片或 Codex 精灵 pet.json）',
                    properties: ['openFile', 'multiSelections'],
                    filters: [
                        { name: '桌宠形象文件', extensions: ['png', 'webp', 'jpg', 'jpeg', 'gif', 'json'] },
                    ],
                });
                if (picked.canceled || !picked.filePaths?.length) {
                    return { success: false, canceled: true };
                }
                filePaths = picked.filePaths;
            }
            const result = await assets.importOutfitFiles(filePaths, { name: payload?.name || '' });
            if (result.success && result.outfit) {
                await setOutfit(result.outfit.id, { openIfClosed: false });
            }
            return result;
        });
        ipcMain.handle('deskpet:delete-outfit', async (_event, outfitId) => {
            const result = await assets.deleteCustomOutfit(outfitId);
            if (result.success && prefs.outfitId === outfitId) {
                await setOutfit(petPrefs.DEFAULT_PREFS.outfitId);
            }
            return result;
        });
        ipcMain.handle('deskpet:sync-context', (_event, nextCtx = {}) => {
            if (nextCtx && typeof nextCtx === 'object') {
                const prevFocusStatus = activeContext.focusStatus;
                activeContext = {
                    ...activeContext,
                    ...nextCtx,
                };
                sendToPet('deskpet:context', { ...activeContext });
                if (
                    activeContext.focusStatus === 'running'
                    && prevFocusStatus !== 'running'
                    && pet
                    && !pet.win.isDestroyed()
                    && !prefs.doNotDisturb
                ) {
                    const goalLabel = activeContext.focusGoal ? `：${activeContext.focusGoal}` : '';
                    const mins = Number(activeContext.focusRemainingMinutes || 0);
                    sendToPet('deskpet:bubble', {
                        text: `专注模式已开启${goalLabel}${mins > 0 ? `（${mins} 分钟）` : ''}，我安静陪你一起学～`,
                        stateText: '专注中 · 尽量不打扰你',
                        emotion: 'calm',
                        autoHide: true,
                    });
                }
            }
            return { success: true };
        });
        ipcMain.handle('deskpet:notify-bubble', (_event, payload = {}) => {
            if (!pet || pet.win.isDestroyed()) return { success: false };
            sendToPet('deskpet:bubble', payload);
            return { success: true };
        });

        // DeskPet window -> Main process & Main window bridge
        ipcMain.handle('deskpet:window-init', async () => {
            if (pet) pet.ready = true;
            return buildInitPayload();
        });
        ipcMain.on('deskpet:hit', (_event, hit) => {
            if (!pet) return;
            setIgnoreMouse(pet, !hit);
            setWantOut(pet, Boolean(hit));
        });
        ipcMain.on('deskpet:interactive', (_event, interactive) => {
            if (!pet) return;
            pet.interactive = Boolean(interactive);
            applyClickThrough(pet);
            if (pet.interactive) {
                setIgnoreMouse(pet, false);
                setWantOut(pet, true);
            }
        });
        ipcMain.on('deskpet:drag-start', (_event, origin) => {
            if (pet) startDrag(pet, origin);
        });
        ipcMain.on('deskpet:drag-end', (_event, report) => {
            if (pet) endDrag(pet, report);
        });
        ipcMain.on('deskpet:wheel-resize', (_event, deltaY) => {
            if (!pet || !Number.isFinite(deltaY)) return;
            const step = deltaY < 0 ? 0.08 : -0.08;
            const nextScale = Math.round(Math.max(petPrefs.SCALE_MIN, Math.min(petPrefs.SCALE_MAX, prefs.scale + step)) * 100) / 100;
            if (nextScale !== prefs.scale) {
                void updatePrefs({ scale: nextScale });
            }
        });
        ipcMain.on('deskpet:report-figure', (_event, report = {}) => {
            if (!pet) return;
            if (report.bounds && Number.isFinite(report.bounds.width)) {
                pet.figure = report.bounds;
            }
            if (Number.isFinite(report.aspect) && report.aspect > 0.35 && report.aspect < 3.2 && pet.outfit?.id) {
                const prevAspect = state.aspects[pet.outfit.id];
                if (!prevAspect || Math.abs(prevAspect - report.aspect) > 0.04) {
                    state.aspects[pet.outfit.id] = Math.round(report.aspect * 1000) / 1000;
                    pet.aspect = state.aspects[pet.outfit.id];
                    void persistState();
                }
            }
        });
        ipcMain.on('deskpet:request-walk', (_event, figure) => {
            if (pet) startWalk(pet, figure);
        });
        ipcMain.on('deskpet:stop-walk', () => {
            if (pet) stopWalk(pet, { save: true });
        });
        ipcMain.on('deskpet:context-menu', () => {
            void showContextMenu();
        });
        ipcMain.on('deskpet:focus-main', () => {
            focusMainWindow();
        });
        ipcMain.on('deskpet:open-settings-request', () => {
            openSettingsSection();
        });
        ipcMain.handle('deskpet:send-message', (_event, payload = {}) => {
            const text = typeof payload?.text === 'string' ? payload.text.trim() : '';
            if (!text) return { success: false, error: '消息内容为空。' };
            const mainWin = typeof getMainWindow === 'function' ? getMainWindow() : null;
            if (!mainWin || mainWin.isDestroyed()) {
                return { success: false, error: 'UniStudy 主窗口不可用。' };
            }
            mainWin.webContents.send('deskpet:send-message', {
                text,
                newTopic: payload.newTopic === true,
                fromDeskpet: true,
            });
            return { success: true };
        });
        ipcMain.on('deskpet:interrupt-stream', () => {
            const mainWin = typeof getMainWindow === 'function' ? getMainWindow() : null;
            if (mainWin && !mainWin.isDestroyed()) {
                mainWin.webContents.send('deskpet:interrupt-stream', {});
            }
        });

        ipcRegistered = true;
    }

    async function initialize({ ipcMain } = {}) {
        registerProtocol();
        await loadFromDisk();
        bindDisplayListeners();
        registerShortcuts();
        if (ipcMain) {
            registerIpc(ipcMain);
        }
        if (prefs.restoreOnLaunch && prefs.enabled) {
            setTimeout(() => {
                if (!shuttingDown) {
                    void openPet();
                }
            }, 900);
        }
        return getPublicStatus();
    }

    function dispose() {
        shuttingDown = true;
        unregisterShortcuts();
        if (topmostGuard) {
            clearInterval(topmostGuard);
            topmostGuard = null;
        }
        if (pet && !pet.win.isDestroyed()) {
            clearInterval(pet.hitPoll);
            clearTimeout(pet.tuckTimer);
            stopSnap(pet);
            stopWalk(pet, { save: false });
            stopDrag(pet, { save: false });
            try {
                pet.win.close();
            } catch (_error) {
                // Ignore window teardown errors.
            }
            pet = null;
        }
    }

    return {
        initialize,
        registerProtocol,
        registerIpc,
        openPet,
        hidePet,
        closePet,
        togglePet,
        talkToPet,
        updatePrefs,
        setOutfit,
        getPublicStatus,
        handleChatStreamEvent,
        dispose,
        assets,
    };
}

module.exports = {
    DESKPET_SCHEME,
    createDeskpetService,
};
