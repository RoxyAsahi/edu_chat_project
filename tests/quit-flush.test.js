const test = require('node:test');
const assert = require('assert/strict');

const { createQuitFlusher } = require('../src/modules/main/utils/quitFlush');

const tick = () => new Promise((resolve) => setImmediate(resolve));

function makeEvent() {
    return { prevented: 0, preventDefault() { this.prevented += 1; } };
}

test('the first quit waits for the save in progress, then quits again', async () => {
    let finish;
    let quits = 0;
    const flusher = createQuitFlusher({
        flushAsync: () => new Promise((resolve) => { finish = resolve; }),
        setTimer: () => null,
        log: () => {},
    });
    const first = makeEvent();
    assert.equal(flusher.shouldProceed(first, () => { quits += 1; }), false);
    assert.equal(first.prevented, 1);
    assert.equal(flusher.isHolding(), true);
    // A second quit while waiting is held too, without a second flush.
    assert.equal(flusher.shouldProceed(makeEvent(), () => { quits += 1; }), false);
    await tick();
    assert.equal(quits, 0);
    finish();
    await tick();
    await tick();
    assert.equal(quits, 1);
    const last = makeEvent();
    assert.equal(flusher.shouldProceed(last, () => {}), true);
    assert.equal(last.prevented, 0);
});

test('a slow or failing save never blocks quitting', async () => {
    let quits = 0;
    let fire;
    const slow = createQuitFlusher({
        flushAsync: () => new Promise(() => {}),
        setTimer: (fn) => { fire = fn; return null; },
        log: () => {},
    });
    slow.shouldProceed(makeEvent(), () => { quits += 1; });
    fire();
    await tick();
    assert.equal(quits, 1);

    const failing = createQuitFlusher({ flushAsync: async () => { throw new Error('disk'); }, setTimer: () => null, log: () => {} });
    failing.shouldProceed(makeEvent(), () => { quits += 1; });
    await tick();
    await tick();
    assert.equal(quits, 2);

    assert.equal(createQuitFlusher({}).shouldProceed(makeEvent(), () => {}), true);
});
