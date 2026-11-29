const test = require('node:test');
const assert = require('assert/strict');
const { EventEmitter } = require('events');

const { attachRendererRecovery, RECOVERY_DIALOG } = require('../src/modules/main/utils/rendererRecovery');

function makeWindow() {
    const webContents = new EventEmitter();
    webContents.reloads = 0;
    webContents.reload = () => { webContents.reloads += 1; };
    return { webContents, destroyed: false, isDestroyed() { return this.destroyed; } };
}

const flush = () => new Promise((resolve) => setImmediate(resolve));

test('a crashed page reloads quietly a few times, then the student is asked', async () => {
    const win = makeWindow();
    let clock = 0;
    const asked = [];
    let answer = 'reload';
    let quits = 0;
    attachRendererRecovery(win, {
        crashLimit: 2,
        crashWindowMs: 60_000,
        now: () => clock,
        setTimer: (fn) => fn(),
        log: () => {},
        askToRecover: async (info) => { asked.push(info); return answer; },
        onQuit: () => { quits += 1; },
    });

    win.webContents.emit('render-process-gone', {}, { reason: 'crashed' });
    win.webContents.emit('render-process-gone', {}, { reason: 'oom' });
    assert.equal(win.webContents.reloads, 2);
    assert.equal(asked.length, 0);

    win.webContents.emit('render-process-gone', {}, { reason: 'crashed' });
    await flush();
    assert.equal(asked.length, 1);
    assert.equal(win.webContents.reloads, 3);

    // After the student chose to recover, the count starts over.
    win.webContents.emit('render-process-gone', {}, { reason: 'crashed' });
    assert.equal(win.webContents.reloads, 4);
    assert.equal(asked.length, 1);

    // Crashes far apart in time never reach the limit.
    clock += 120_000;
    win.webContents.emit('render-process-gone', {}, { reason: 'crashed' });
    assert.equal(win.webContents.reloads, 5);

    answer = 'quit';
    win.webContents.emit('render-process-gone', {}, { reason: 'crashed' });
    win.webContents.emit('render-process-gone', {}, { reason: 'crashed' });
    await flush();
    assert.equal(quits, 1);
    assert.equal(win.webContents.reloads, 6);
});

test('a clean exit or a closed window is left alone', () => {
    const win = makeWindow();
    attachRendererRecovery(win, { setTimer: (fn) => fn(), log: () => {} });
    win.webContents.emit('render-process-gone', {}, { reason: 'clean-exit' });
    win.destroyed = true;
    win.webContents.emit('render-process-gone', {}, { reason: 'crashed' });
    assert.equal(win.webContents.reloads, 0);
});

test('the recovery dialog speaks plain Chinese and offers recover first', () => {
    assert.equal(RECOVERY_DIALOG.buttons[0], '点此恢复');
    assert.match(RECOVERY_DIALOG.detail, /导出诊断包/);
});
