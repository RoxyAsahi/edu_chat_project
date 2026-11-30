const test = require('node:test');
const assert = require('assert/strict');
const path = require('path');
const { pathToFileURL } = require('url');

async function loadDeskpetModule(relName) {
    const abs = path.resolve(__dirname, '../src/modules/renderer/deskpet', relName);
    return import(pathToFileURL(abs).href);
}

test('figure.measureSilhouette computes opaque bounds, head width ignoring separated wings, and fits feet to bottom reserve', async () => {
    const { measureSilhouette, silhouetteAspect, fitSilhouette } = await loadDeskpetModule('figure.js');
    const w = 100;
    const h = 100;
    const pixels = new Uint8ClampedArray(w * h * 4);
    const paint = (x, y) => {
        pixels[(y * w + x) * 4 + 3] = 255;
    };
    // Body silhouette from x=35..64, y=20..89
    for (let y = 20; y < 90; y += 1) {
        for (let x = 35; x < 65; x += 1) paint(x, y);
    }
    // Separate floating wing on far right at head height (should not inflate head width)
    for (let y = 22; y < 32; y += 1) {
        for (let x = 85; x < 95; x += 1) paint(x, y);
    }

    const sil = measureSilhouette(pixels, w, h);
    assert.ok(sil);
    assert.equal(sil.top, 20);
    assert.equal(sil.bottom, 90);
    assert.ok(sil.head.width <= 36, `expected head width <= 36, got ${sil.head.width}`);
    assert.ok(silhouetteAspect(sil) > 1.0);

    const fit = fitSilhouette(sil, { width: 320, height: 420, topReserve: 152, bottomReserve: 48 });
    assert.ok(fit);
    assert.equal(Math.round(fit.y + sil.bottom * fit.scale), 420 - 48);
});

test('spriteAnimation prioritizes drag/approval/error/thinking states and computes v2 16-direction gaze', async () => {
    const { spriteState, lookCell, spriteFps, animationCell } = await loadDeskpetModule('spriteAnimation.js');

    assert.equal(spriteState({ held: true, velocity: 120 }), 'right');
    assert.equal(spriteState({ held: true, velocity: -90 }), 'left');
    assert.equal(spriteState({ frame: { state: 'error' } }), 'failed');
    assert.equal(spriteState({ frame: { state: 'thinking' } }), 'running');
    assert.equal(spriteState({ walk: 'left' }), 'left');
    assert.equal(spriteState({ action: 'jumping' }), 'jumping');
    assert.equal(spriteState({}), 'idle');

    assert.equal(lookCell(0.8, 0.2, 1), null);
    const v2Look = lookCell(0.8, 0.0, 2);
    assert.ok(v2Look && v2Look.row >= 9 && v2Look.row <= 10);

    assert.ok(spriteFps('active', 'fast') > spriteFps('idle', 'normal'));
    assert.ok(spriteFps('sleep', 'normal') <= spriteFps('idle', 'normal'));
    assert.deepEqual(animationCell('jumping', 500, 10), { row: 4, column: 0 });
});

test('emotionLook parses VCPChat emotion tags, infers Chinese sentiment, and resolves portrait fallbacks', async () => {
    const { extractEmotionTag, inferEmotionFromText, resolvePortraitUrl } = await loadDeskpetModule('emotionLook.js');

    const tagged = extractEmotionTag('太棒啦 <!--emo:excited 0.9--> 继续加油');
    assert.deepEqual(tagged, { emotion: 'excited', intensity: 0.9, inferred: false });

    const inferredWarn = inferEmotionFromText('注意！这道泊松分布题有坑！');
    assert.equal(inferredWarn.emotion, 'concerned');
    assert.equal(inferredWarn.inferred, true);

    const portraits = { neutral: 'u/neutral.webp', happy: 'u/happy.webp', thinking: 'u/thinking.webp' };
    assert.equal(resolvePortraitUrl(portraits, { state: 'thinking', emotion: 'happy' }), 'u/thinking.webp');
    assert.equal(resolvePortraitUrl(portraits, { state: '', emotion: 'excited' }), 'u/happy.webp');
    assert.equal(resolvePortraitUrl(portraits, { state: '', emotion: 'angry' }), 'u/neutral.webp');
});

test('bubbleText strips Markdown, HTML, think chains, protocol blocks, and code fences cleanly', async () => {
    const { toBubbleText } = await loadDeskpetModule('bubbleText.js');

    const raw = [
        '<think>内部推理过程</think>',
        '<!--emo:happy 0.8-->',
        '### 核心结论',
        '当 $n \\ge 20, p \\le 0.05$ 时，使用 **泊松分布** 近似 `Poi(λ)`：',
        '```python',
        'print(1)',
        '```',
        '![示意图](foo.png)',
        '- 第一步：计算期望',
    ].join('\n');

    const cleaned = toBubbleText(raw);
    assert.ok(!cleaned.includes('内部推理'));
    assert.ok(!cleaned.includes('emo:happy'));
    assert.ok(!cleaned.includes('###'));
    assert.ok(!cleaned.includes('**'));
    assert.ok(cleaned.includes('n ≥ 20, p ≤ 0.05'));
    assert.ok(cleaned.includes('[代码]'));
    assert.ok(cleaned.includes('[图片]'));
    assert.ok(cleaned.includes('• 第一步：计算期望'));
});

test('dockVisibility handles hover show/hide delays, focused composer pin, and stale hit gating', async () => {
    const { createDockVisibility, createCursorHitGate } = await loadDeskpetModule('dockVisibility.js');
    const tasks = new Map();
    let nextId = 1;
    let mode = 'hidden';
    let suppressed = false;

    const vis = createDockVisibility({
        getMode: () => mode,
        setMode: (m) => { mode = m; },
        suppress: (s) => { suppressed = s; },
        showMs: 100,
        hideMs: 500,
        schedule: (fn) => { const id = nextId++; tasks.set(id, fn); return id; },
        cancel: (id) => { tasks.delete(id); },
    });

    vis.update({ hover: true });
    assert.equal(mode, 'hidden');
    for (const fn of [...tasks.values()]) fn();
    tasks.clear();
    assert.equal(mode, 'pill');

    // Dragging immediately suppresses dock
    vis.update({ dragging: true });
    assert.equal(suppressed, true);
    assert.equal(mode, 'hidden');

    // Focused composer bar survives mouse leave
    vis.update({ dragging: false });
    mode = 'bar';
    vis.modeChanged();
    vis.update({ hover: false });
    for (const fn of [...tasks.values()]) fn();
    assert.equal(mode, 'bar');

    const gate = createCursorHitGate();
    gate.cursor({ outside: true, ui: false });
    assert.equal(gate.resolve(true), false);
    gate.cursor({ outside: false, ui: true });
    assert.equal(gate.resolve(false), true);
});

test('lifeModel progresses idle->drowsy->asleep, recognizes 3-tap/6-tap/head-pat, and settles swing physics', async () => {
    const { createPetLife, createLifeMotion } = await loadDeskpetModule('lifeModel.js');
    let clock = 10000;
    const actions = [];
    const fx = [];
    const phases = [];

    const life = createPetLife({
        now: () => clock,
        random: () => 0.1,
        onPhase: (p) => phases.push(p),
        onAction: (a) => actions.push(a),
        onFx: (s) => fx.push(s),
    });

    // Rapid 3 taps -> annoyed, 6 taps -> dizzy
    assert.equal(life.recordTap({ isHead: false }), 'poke');
    clock += 120;
    assert.equal(life.recordTap({ isHead: true }), 'headTap');
    clock += 120;
    assert.equal(life.recordTap({ isHead: false }), 'annoyed');
    clock += 120;
    life.recordTap({});
    clock += 120;
    life.recordTap({});
    clock += 120;
    assert.equal(life.recordTap({}), 'dizzy');
    assert.ok(fx.includes('💢') && fx.includes('💫'));

    // Idle progression: 3 min drowsy, 4 min asleep
    clock += 3 * 60 * 1000 + 500;
    life.tickIdle();
    assert.equal(life.phase, 'drowsy');

    clock += 65 * 1000;
    life.tickIdle();
    assert.equal(life.phase, 'asleep');

    // Head rub while asleep triggers sleepPat WITHOUT waking up!
    for (const x of [100, 120, 95, 125, 92, 122]) {
        clock += 50;
        life.recordHeadMove(x);
    }
    assert.equal(life.phase, 'asleep');
    assert.ok(actions.includes('sleepPat'));

    // Pendulum drag physics settles cleanly
    const motion = createLifeMotion();
    motion.setHeld(true);
    motion.dragVelocity(600);
    const duringDrag = motion.step(0.05);
    assert.ok(Math.abs(duringDrag.swing) > 0.1);
    motion.setHeld(false);
    for (let i = 0; i < 160; i += 1) motion.step(0.03);
    assert.equal(motion.settled, true);
});

test('deskpet pops in on first appearance and cheers once, skipped when the system asks for less motion', () => {
    const fs = require('fs');
    const dir = path.resolve(__dirname, '../src/modules/renderer/deskpet');
    const js = fs.readFileSync(path.join(dir, 'deskpet.js'), 'utf8');
    const css = fs.readFileSync(path.join(dir, 'deskpet.css'), 'utf8');
    assert.match(js, /prefers-reduced-motion: reduce[\s\S]{0,120}if \(!reduceMotion\) \{[\s\S]{0,200}classList\.add\('is-entering'\)[\s\S]{0,200}life\.triggerAction\('cheer'\)/);
    assert.match(css, /body\.is-entering #stage \{\s*animation: deskpet-enter/);
    assert.match(css, /prefers-reduced-motion: reduce\)\s*\{\s*body\.is-entering #stage \{\s*animation: none;/);
});
