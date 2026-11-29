const path = require('path');

let runtimeInstance = null;
let initPromise = null;
let initOptions = null;

async function initialize(options = {}) {
    if (runtimeInstance) {
        return runtimeInstance;
    }
    if (initPromise) {
        return initPromise;
    }

    initOptions = options;
    initPromise = (async () => {
        try {
            const { createUnistudyDshRuntime } = await import('./runtime.mjs');
            runtimeInstance = await createUnistudyDshRuntime(options);
            console.log(
                `[UniStudyDSH] Real DeepSeek Harness Cordis runtime booted (sessions: ${runtimeInstance.sessionsRoot}).`,
            );
            return runtimeInstance;
        } catch (error) {
            initPromise = null;
            console.warn('[UniStudyDSH] Failed to initialize DeepSeek Harness runtime:', error?.message || error);
            throw error;
        }
    })();

    return initPromise;
}

function isReady() {
    return Boolean(runtimeInstance);
}

function getRuntime() {
    return runtimeInstance;
}

async function ensureReady() {
    if (runtimeInstance) {
        return runtimeInstance;
    }
    if (initPromise) {
        return initPromise;
    }
    if (initOptions) {
        return initialize(initOptions);
    }
    return null;
}

async function runChatTurn(turnOptions = {}) {
    const rt = await ensureReady();
    if (!rt) {
        throw new Error('DeepSeek Harness runtime is not initialized.');
    }
    return rt.runChatTurn(turnOptions);
}

function abortTurn(requestId) {
    if (!runtimeInstance) {
        return false;
    }
    return runtimeInstance.abortTurn(requestId);
}

// Waits for a save already being written, then writes one still waiting.
// Used to hold the first quit briefly (see utils/quitFlush.js).
async function flush() {
    await runtimeInstance?.memory?.flush?.();
}

// Called from before-quit, which cannot wait: writes learning progress that
// was waiting to be saved (answers are saved in batches) before the app exits.
function flushSync() {
    try {
        return Boolean(runtimeInstance?.memory?.flushSync?.());
    } catch (_error) {
        return false;
    }
}

async function dispose() {
    const current = runtimeInstance;
    runtimeInstance = null;
    initPromise = null;
    if (current && typeof current.dispose === 'function') {
        await current.dispose();
    }
}

module.exports = {
    initialize,
    isReady,
    getRuntime,
    ensureReady,
    runChatTurn,
    abortTurn,
    dispose,
    flush,
    flushSync,
    resolveDefaultSessionsDir(dataRoot) {
        return path.join(dataRoot, 'DshSessions');
    },
};
