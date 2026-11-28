const test = require('node:test');
const assert = require('assert/strict');
const path = require('path');
const { pathToFileURL } = require('url');

async function load() {
    const modulePath = path.resolve(__dirname, '../src/modules/renderer/inlineLabTelemetry.js');
    return import(pathToFileURL(modulePath).href);
}

test('sanitizeLabTelemetryState keeps a small flat snapshot of primitives', async () => {
    const { sanitizeLabTelemetryState } = await load();
    assert.equal(sanitizeLabTelemetryState(null), null);
    assert.equal(sanitizeLabTelemetryState([1, 2]), null);
    assert.equal(sanitizeLabTelemetryState({ labKind: 'x' }), null);

    const state = sanitizeLabTelemetryState({
        labKind: 'Pendulum Lab!',
        length: 1.234567,
        running: true,
        note: `  ${'a'.repeat(100)}  `,
        bad: Number.NaN,
        nested: { a: 1 },
        'bad-key': 1,
        empty: '   ',
    });
    assert.deepEqual(Object.keys(state).sort(), ['labKind', 'length', 'note', 'running']);
    assert.equal(state.labKind, 'pendulum_lab_');
    assert.equal(state.length, 1.2346);
    assert.equal(state.note.length, 80);
    assert.equal(sanitizeLabTelemetryState({ v: 1 }).labKind, 'inline_lab');

    const many = {};
    for (let i = 0; i < 30; i += 1) many[`k${i}`] = i;
    assert.equal(Object.keys(sanitizeLabTelemetryState(many)).length, 17);
});

test('buildLabBridgeScript posts the telemetry message type with the frame id', async () => {
    const { buildLabBridgeScript, INLINE_LAB_TELEMETRY_MESSAGE } = await load();
    const script = buildLabBridgeScript();
    assert.match(script, /window\.UniStudyLab = Object\.freeze/);
    assert.ok(script.includes(JSON.stringify(INLINE_LAB_TELEMETRY_MESSAGE)));
    assert.match(script, /frameId/);

    const posted = [];
    const fakeWindow = { parent: { postMessage: (data) => posted.push(data) } };
    new Function('window', 'frameId', script)(fakeWindow, 'frame-7');
    fakeWindow.UniStudyLab.report({ labKind: 'lens', f: 2 });
    fakeWindow.UniStudyLab.report('not an object');
    assert.deepEqual(posted, [{ type: INLINE_LAB_TELEMETRY_MESSAGE, frameId: 'frame-7', state: { labKind: 'lens', f: 2 } }]);
});

test('createLabTelemetryThrottle sends only the latest snapshot and drops duplicates', async () => {
    const { createLabTelemetryThrottle } = await load();
    const sent = [];
    const timers = [];
    const throttle = createLabTelemetryThrottle({
        send: (p) => sent.push(p),
        setTimer: (fn) => { timers.push(fn); return timers.length; },
        clearTimer: () => {},
    });
    throttle.push('a', { state: { v: 1 } });
    throttle.push('a', { state: { v: 2 } });
    timers.at(-1)();
    assert.deepEqual(sent, [{ state: { v: 2 } }]);

    throttle.push('a', { state: { v: 2 } });
    throttle.flush();
    assert.equal(sent.length, 1);

    throttle.push('a', { state: { v: 3 } });
    throttle.flush();
    assert.deepEqual(sent.at(-1), { state: { v: 3 } });
});

test('preview sandbox drops same-origin and the storage shim replaces throwing storage', async () => {
    const { PREVIEW_IFRAME_SANDBOX, buildSandboxStorageShimScript } = await load();
    const tokens = PREVIEW_IFRAME_SANDBOX.split(/\s+/);
    assert.ok(tokens.includes('allow-scripts'));
    assert.ok(!tokens.includes('allow-same-origin'));
    assert.ok(!tokens.includes('allow-top-navigation'));
    assert.ok(!tokens.includes('allow-popups'));

    const deny = () => { throw Object.assign(new Error('sandboxed'), { name: 'SecurityError' }); };
    const fakeWindow = {};
    Object.defineProperty(fakeWindow, 'localStorage', { get: deny, configurable: true });
    Object.defineProperty(fakeWindow, 'sessionStorage', { get: deny, configurable: true });
    const fakeDocument = {};
    Object.defineProperty(fakeDocument, 'cookie', { get: deny, set: deny, configurable: true });
    new Function('window', 'document', buildSandboxStorageShimScript())(fakeWindow, fakeDocument);

    fakeWindow.localStorage.setItem('score', 3);
    assert.equal(fakeWindow.localStorage.getItem('score'), '3');
    assert.equal(fakeWindow.localStorage.length, 1);
    assert.equal(fakeWindow.localStorage.key(0), 'score');
    assert.equal(fakeWindow.sessionStorage.getItem('score'), null);
    fakeWindow.localStorage.clear();
    assert.equal(fakeWindow.localStorage.length, 0);
    fakeDocument.cookie = 'a=1; path=/';
    fakeDocument.cookie = 'b=2';
    assert.equal(fakeDocument.cookie, 'a=1; b=2');

    // Working storage is left alone.
    const realStore = { length: 0 };
    const okWindow = { localStorage: realStore, sessionStorage: realStore };
    new Function('window', 'document', buildSandboxStorageShimScript())(okWindow, { cookie: '' });
    assert.equal(okWindow.localStorage, realStore);
});
