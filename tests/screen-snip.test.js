const test = require('node:test');
const assert = require('assert/strict');

const { snipCommand, imageSignature, captureScreenRegion } = require('../src/modules/main/utils/screenSnip');

function fakeClock() {
    let t = 0;
    return { now: () => t, sleep: async (ms) => { t += ms; } };
}

test('each system gets its own snipping tool, or none', () => {
    assert.deepEqual(snipCommand('win32'), { kind: 'url', target: 'ms-screenclip:' });
    assert.equal(snipCommand('darwin').file, 'screencapture');
    assert.equal(snipCommand('linux'), null);
    assert.equal(imageSignature(null), '');
    assert.notEqual(imageSignature(Buffer.from('a')), imageSignature(Buffer.from('b')));
});

test('on Windows the old clipboard image is ignored and the new snip is returned', async () => {
    const clock = fakeClock();
    const old = Buffer.from('old image');
    const snip = Buffer.from('new snip');
    let clipboard = old;
    const opened = [];
    let polls = 0;
    const result = await captureScreenRegion({
        platform: 'win32',
        ...clock,
        pollMs: 100,
        readClipboardPng: () => {
            polls += 1;
            if (polls === 4) clipboard = snip;
            return clipboard;
        },
        openUrl: async (url) => { opened.push(url); },
    });
    assert.deepEqual(opened, ['ms-screenclip:']);
    assert.equal(result.success, true);
    assert.equal(Buffer.from(result.data, 'base64').toString(), 'new snip');
});

test('a snip that never comes times out; an unknown system says unsupported', async () => {
    const clock = fakeClock();
    const timedOut = await captureScreenRegion({
        platform: 'win32',
        ...clock,
        timeoutMs: 2000,
        readClipboardPng: () => Buffer.from('same'),
        openUrl: async () => {},
    });
    assert.deepEqual(timedOut, { success: false, reason: 'timeout' });
    assert.deepEqual(await captureScreenRegion({ platform: 'linux' }), { success: false, reason: 'unsupported' });

    const failed = await captureScreenRegion({ platform: 'win32', ...clock, openUrl: async () => { throw new Error('no handler'); } });
    assert.equal(failed.reason, 'failed');
});

test('on macOS the clipboard is read once the picker exits; Esc gives nothing', async () => {
    let clipboard = null;
    const shot = await captureScreenRegion({
        platform: 'darwin',
        readClipboardPng: () => clipboard,
        runCommand: async (file, args) => {
            assert.equal(file, 'screencapture');
            assert.deepEqual(args, ['-i', '-c']);
            clipboard = Buffer.from('mac snip');
        },
    });
    assert.equal(shot.success, true);

    const canceled = await captureScreenRegion({
        platform: 'darwin',
        readClipboardPng: () => Buffer.from('mac snip'),
        runCommand: async () => {},
    });
    assert.equal(canceled.success, false);
});

test('singleFlight: calls made while one is running share its result', async () => {
    const { singleFlight } = require('../src/modules/main/utils/screenSnip');
    let calls = 0;
    let release;
    const once = singleFlight(() => { calls += 1; return new Promise((resolve) => { release = resolve; }); });
    const a = once();
    const b = once();
    await Promise.resolve();
    release({ success: true, n: calls });
    assert.deepEqual(await a, { success: true, n: 1 });
    assert.equal(await b, await a);
    assert.equal(calls, 1);
    const c = once();
    await Promise.resolve();
    release('again');
    assert.equal(await c, 'again');
    assert.equal(calls, 2);
});
