/**
 * Lets a save that is already being written finish before the app quits.
 *
 * before-quit cannot wait, so the first quit is held (preventDefault), the
 * async flush runs with a time limit, and then quit is called again; the
 * second before-quit goes through and the usual cleanup (including the
 * synchronous flush for anything still waiting) runs.
 *
 * createQuitFlusher({ flushAsync, timeoutMs, log, setTimer }) -> {
 *   shouldProceed(event, quit) // true: run cleanup now; false: held, quit comes later
 *   isHolding()
 * }
 */
function createQuitFlusher(options = {}) {
    const timeoutMs = Math.max(0, Number(options.timeoutMs ?? 3000));
    const log = typeof options.log === 'function' ? options.log : (...args) => console.warn(...args);
    const setTimer = typeof options.setTimer === 'function' ? options.setTimer : (fn, ms) => setTimeout(fn, ms);
    let phase = 'idle';

    function shouldProceed(event, quit) {
        if (phase === 'done' || typeof options.flushAsync !== 'function') return true;
        event?.preventDefault?.();
        if (phase === 'holding') return false;
        phase = 'holding';
        const limit = new Promise((resolve) => {
            const timer = setTimer(() => resolve('timeout'), timeoutMs);
            timer?.unref?.();
        });
        const flushed = Promise.resolve()
            .then(() => options.flushAsync())
            .then(() => 'flushed')
            .catch((error) => {
                log('[UniStudyQuit] saving before quit failed:', error?.message || error);
                return 'failed';
            });
        Promise.race([flushed, limit]).then((result) => {
            if (result === 'timeout') log('[UniStudyQuit] saving before quit took too long; quitting anyway.');
            phase = 'done';
            quit?.();
        });
        return false;
    }

    return {
        shouldProceed,
        isHolding: () => phase === 'holding',
    };
}

module.exports = { createQuitFlusher };
