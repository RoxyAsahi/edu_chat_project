const test = require('node:test');
const assert = require('assert/strict');
const fs = require('fs-extra');
const os = require('os');
const path = require('path');

const edgeSnap = require('../src/modules/main/deskpet/edgeSnap');
const throwMotion = require('../src/modules/main/deskpet/throwMotion');
const wander = require('../src/modules/main/deskpet/wander');
const petPrefs = require('../src/modules/main/deskpet/petPrefs');
const { createPetAssets, DESKPET_SCHEME } = require('../src/modules/main/deskpet/petAssets');
const { createDeskpetService } = require('../src/modules/main/deskpet/petService');

const SRC_ROOT = path.resolve(__dirname, '../src');

test('edgeSnap snaps figure silhouette to nearby edges and tucks when dragged >40% off outer edge', () => {
    const area = { x: 0, y: 0, width: 1920, height: 1040 };
    const figure = { x: 50, y: 150, width: 200, height: 240 };

    const nearRightBottom = { x: 1658, y: 640, width: 300, height: 420 };
    const snapped = edgeSnap.snapPosition(nearRightBottom, figure, area);
    assert.deepEqual(snapped.edges.sort(), ['bottom', 'right']);
    assert.equal(snapped.x + figure.x + figure.width, area.width);
    assert.equal(snapped.y + figure.y + figure.height, area.height);

    const draggedOffRight = { x: 1760, y: 500, width: 300, height: 420 };
    const tucked = edgeSnap.tuckPosition(draggedOffRight, figure, area, () => true);
    assert.equal(tucked.side, 'right');
    assert.ok(tucked.tucked.x > tucked.out.x);

    const innerMonitor = edgeSnap.tuckPosition(draggedOffRight, figure, area, () => false);
    assert.equal(innerMonitor, null);

    const frames = edgeSnap.snapFrames({ x: 100, y: 100 }, { x: 200, y: 150 }, 5);
    assert.equal(frames.length, 5);
    assert.deepEqual(frames[4], { x: 200, y: 150 });
});

test('throwMotion computes release velocity and parabolic landing frames on taskbar', () => {
    const now = 1000;
    const fastSamples = [
        { t: 920, x: 200, y: 300 },
        { t: 980, x: 320, y: 270 },
    ];
    const vel = throwMotion.releaseVelocity(fastSamples, now);
    assert.ok(Math.hypot(vel.vx, vel.vy) > throwMotion.THROW_MIN_SPEED);

    const stale = throwMotion.releaseVelocity([{ t: 100, x: 0, y: 0 }, { t: 200, x: 500, y: 0 }], now);
    assert.deepEqual(stale, { vx: 0, vy: 0 });

    const area = { x: 0, y: 0, width: 1280, height: 760 };
    const figure = { x: 40, y: 120, width: 180, height: 220 };
    const win = { x: 300, y: 100, width: 260, height: 380 };
    const frames = throwMotion.throwPath(win, figure, area, { vx: 1500, vy: -200 }, 16);
    assert.ok(Array.isArray(frames) && frames.length > 5);
    assert.equal(frames[frames.length - 1].y + figure.y + figure.height, area.height);
});

test('wander selects taskbar horizontal walk targets and rejects airborne positions', () => {
    const area = { x: 0, y: 0, width: 1280, height: 760 };
    const figure = { x: 50, y: 140, width: 180, height: 220 };
    const onFloor = { x: 500, y: 400, width: 280, height: 400 };
    const target = wander.wanderTarget(onFloor, figure, area, () => 0.75);
    assert.ok(target);
    assert.equal(target.dir, 'right');
    assert.equal(target.y, onFloor.y);

    const airborne = { x: 500, y: 200, width: 280, height: 400 };
    assert.equal(wander.wanderTarget(airborne, figure, area), null);

    const frames = wander.walkFrames({ x: 500, y: 400 }, { x: 620, y: 400 }, 16);
    assert.ok(frames.length >= 20);
    assert.deepEqual(frames[frames.length - 1], { x: 620, y: 400 });
});

test('petPrefs clamps preferences and keeps feet anchored on resize', () => {
    const prefs = petPrefs.normalizePrefs({ scale: 9, opacity: 0.05, wander: true });
    assert.equal(prefs.scale, petPrefs.SCALE_MAX);
    assert.equal(prefs.opacity, petPrefs.OPACITY_MIN);
    assert.equal(prefs.wander, true);

    const cur = { x: 800, y: 400, width: 300, height: 400 };
    const nextSize = petPrefs.windowSizeForScale(1.4, 1.15, 'portrait');
    const anchored = petPrefs.resizeAnchored(cur, nextSize, { x: 0, y: 0, width: 1920, height: 1040 });
    assert.equal(anchored.y + anchored.height, cur.y + cur.height);
});

test('petAssets lists UniStudy native Unico outfits, retires third-party Nova/sprites, blocks traversal, and imports/deletes custom outfits', async () => {
    const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'unistudy-deskpet-assets-'));
    try {
        const assets = createPetAssets({ srcRoot: SRC_ROOT, dataRoot: tmpRoot });
        const outfits = await assets.listOutfits();
        const ids = outfits.map((o) => o.id);

        assert.equal(ids[0], 'builtin:unico-study', 'expected UniStudy native Unico portrait as default first outfit');
        assert.ok(ids.includes('builtin:codex-unico'), 'expected built-in Unico sprite');
        assert.ok(!ids.some((id) => /nova|keqing|rana/.test(id)), 'retired third-party outfits are gone');
        assert.equal(assets.pickOutfit(outfits, 'builtin:nova-chibi').id, 'builtin:unico-study', 'old Nova choice migrates to Unico portrait');
        assert.equal(assets.pickOutfit(outfits, 'builtin:codex-keqing').id, 'builtin:codex-unico', 'old choice moves to Unico');
        assert.ok(ids.includes('builtin:agent-avatar'), 'expected fallback agent avatar');

        // Strict protocol resolution
        const okFile = assets.resolveProtocolFile(`${DESKPET_SCHEME}://pet/app/deskpet.html`);
        assert.ok(okFile && okFile.filePath.endsWith(path.join('deskpet', 'deskpet.html')));
        assert.equal(assets.resolveProtocolFile(`${DESKPET_SCHEME}://pet/app/../../main/main.js`), null);
        assert.equal(assets.resolveProtocolFile(`${DESKPET_SCHEME}://pet/unknown/file.png`), null);
        assert.equal(assets.resolveProtocolFile('https://example.com/a.png'), null);

        // Import & delete custom outfit
        const sampleSrc = path.join(SRC_ROOT, 'assets', 'deskpet', 'unico', 'portrait.webp');
        const imported = await assets.importOutfitFiles([sampleSrc], { name: '测试自定义立绘' });
        assert.equal(imported.success, true);
        assert.ok(imported.outfit.id.startsWith('custom:'));

        const afterImport = await assets.listOutfits();
        assert.ok(afterImport.some((o) => o.id === imported.outfit.id));

        const delBuiltin = await assets.deleteCustomOutfit('builtin:unico-study');
        assert.equal(delBuiltin.success, false);

        const delCustom = await assets.deleteCustomOutfit(imported.outfit.id);
        assert.equal(delCustom.success, true);
    } finally {
        await fs.remove(tmpRoot);
    }
});

test('petService registers IPC handlers, updates prefs, and mirrors chat stream events respectfully', async () => {
    const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'unistudy-deskpet-svc-'));
    try {
        const ipcHandlers = new Map();
        const ipcListeners = new Map();
        const petSent = [];
        const mainSent = [];
        let createdWin = null;

        class FakeBrowserWindow {
            constructor(opts) {
                this.bounds = { x: opts.x || 0, y: opts.y || 0, width: opts.width || 320, height: opts.height || 420 };
                this.visible = false;
                this.destroyed = false;
                this.handlers = {};
                this.webContents = {
                    send: (ch, payload) => petSent.push([ch, payload]),
                    on: () => {},
                    reload: () => {},
                };
                createdWin = this;
            }
            isDestroyed() { return this.destroyed; }
            isVisible() { return this.visible; }
            getBounds() { return { ...this.bounds }; }
            getPosition() { return [this.bounds.x, this.bounds.y]; }
            setBounds(b) { this.bounds = { ...b }; }
            setAlwaysOnTop() {}
            setVisibleOnAllWorkspaces() {}
            setIgnoreMouseEvents() {}
            setContentProtection() {}
            showInactive() { this.visible = true; }
            hide() { this.visible = false; }
            focus() {}
            close() { this.destroyed = true; this.handlers.closed?.(); }
            once(ev, fn) { this.handlers[ev] = fn; }
            on(ev, fn) { this.handlers[ev] = fn; }
            async loadURL() {
                this.visible = true;
                this.handlers['ready-to-show']?.();
            }
        }

        const service = createDeskpetService({
            electron: {
                BrowserWindow: FakeBrowserWindow,
                Menu: { buildFromTemplate: () => ({ popup: () => {} }) },
                nativeImage: null,
                screen: {
                    getPrimaryDisplay: () => ({ workArea: { x: 0, y: 0, width: 1440, height: 860 } }),
                    getDisplayMatching: () => ({ workArea: { x: 0, y: 0, width: 1440, height: 860 } }),
                    getAllDisplays: () => [{ bounds: { x: 0, y: 0, width: 1440, height: 900 } }],
                    getCursorScreenPoint: () => ({ x: 100, y: 100 }),
                    on: () => {},
                },
                globalShortcut: { register: () => true, unregister: () => {} },
                protocol: { handle: () => {} },
                net: null,
                dialog: null,
            },
            srcRoot: SRC_ROOT,
            dataRoot: tmpRoot,
            getMainWindow: () => ({
                isDestroyed: () => false,
                isMinimized: () => false,
                isVisible: () => true,
                show: () => {},
                focus: () => {},
                webContents: { send: (ch, payload) => mainSent.push([ch, payload]) },
            }),
        });

        await service.initialize({
            ipcMain: {
                handle: (ch, fn) => ipcHandlers.set(ch, fn),
                on: (ch, fn) => ipcListeners.set(ch, fn),
            },
        });

        assert.ok(ipcHandlers.has('deskpet:get-status'));
        assert.ok(ipcHandlers.has('deskpet:open'));
        assert.ok(ipcHandlers.has('deskpet:set-outfit'));

        const openRes = await ipcHandlers.get('deskpet:open')({});
        assert.equal(openRes.success, true);
        assert.ok(createdWin);

        // Stream mirroring works when visible & not DND
        service.handleChatStreamEvent({ type: 'start', requestId: 'r1' }, { agentName: '数学导师' });
        service.handleChatStreamEvent({ type: 'chunk', requestId: 'r1', content: '你好！' }, {});
        service.handleChatStreamEvent({ type: 'done', requestId: 'r1', content: '你好！今天学微积分' }, {});
        const streamEvents = petSent.filter(([ch]) => ch === 'deskpet:stream').map(([, p]) => p.phase);
        assert.deepEqual(streamEvents, ['thinking', 'chunk', 'done']);

        // Study sync: focus start & FSRS due count propagate to DeskPet context + calm focus bubble
        await ipcHandlers.get('deskpet:sync-context')({}, {
            agentName: '数学导师',
            fsrsDueCount: 4,
            focusStatus: 'running',
            focusGoal: '微积分例题',
            focusRemainingMinutes: 25,
        });
        const ctxMsg = petSent.filter(([ch]) => ch === 'deskpet:context').pop();
        assert.equal(ctxMsg?.[1]?.fsrsDueCount, 4);
        assert.equal(ctxMsg?.[1]?.focusStatus, 'running');
        const focusBubble = petSent.filter(([ch]) => ch === 'deskpet:bubble').pop();
        assert.match(focusBubble?.[1]?.text || '', /专注模式已开启.*微积分例题/);

        // DND suppresses unsolicited main-window chat stream mirroring
        await ipcHandlers.get('deskpet:update-prefs')({}, { doNotDisturb: true });
        const beforeCount = petSent.length;
        service.handleChatStreamEvent({ type: 'chunk', requestId: 'r2', content: '静默' }, {});
        assert.equal(petSent.length, beforeCount);

        service.dispose();
    } finally {
        await fs.remove(tmpRoot);
    }
});

test('retired third-party outfit ids are rewritten when prefs are normalized', () => {
    const petPrefs = require('../src/modules/main/deskpet/petPrefs');
    assert.equal(petPrefs.normalizePrefs({ outfitId: 'builtin:codex-keqing' }).outfitId, 'builtin:codex-unico');
    assert.equal(petPrefs.normalizePrefs({ outfitId: 'builtin:codex-rana' }).outfitId, 'builtin:codex-unico');
    assert.equal(petPrefs.normalizePrefs({ outfitId: 'builtin:nova-chibi' }).outfitId, 'builtin:unico-study');
    assert.equal(petPrefs.normalizePrefs({}).outfitId, 'builtin:unico-study');
});
