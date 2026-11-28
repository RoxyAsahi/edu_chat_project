const test = require('node:test');
const assert = require('assert/strict');
const Module = require('node:module');

const HANDLERS_PATH = '../src/modules/main/ipc/dshHandlers.js';

function loadHandlers() {
    const handlers = new Map();
    const electronStub = {
        ipcMain: { handle(channel, handler) { handlers.set(channel, handler); } },
        shell: {},
    };
    const originalLoad = Module._load;
    try {
        delete require.cache[require.resolve(HANDLERS_PATH)];
        Module._load = function patchedLoad(request, parent, isMain) {
            if (request === 'electron') return electronStub;
            return originalLoad.call(this, request, parent, isMain);
        };
        return { dshHandlers: require(HANDLERS_PATH), handlers };
    } finally {
        Module._load = originalLoad;
    }
}

test('only the main window can record learning events', async () => {
    const { dshHandlers, handlers } = loadHandlers();
    const mainContents = { id: 1 };
    const recorded = [];
    dshHandlers.initialize({
        getMainWindow: () => ({ isDestroyed: () => false, webContents: mainContents }),
        dshBridge: {
            ensureReady: async () => ({ memory: { recordLearningEvent: async (params) => { recorded.push(params); return { ok: true }; } } }),
        },
    });
    const handler = handlers.get('dsh:record-learning-event');

    const fromPet = await handler({ sender: { id: 2 } }, { type: 'study.unlock', question: '圆锥体积？' });
    assert.equal(fromPet.success, false);
    assert.equal(recorded.length, 0);

    const fromMain = await handler({ sender: mainContents }, { type: 'study.unlock', question: '圆锥体积？' });
    assert.equal(fromMain.success, true);
    assert.equal(recorded.length, 1);
});

test('a closed main window accepts nothing', () => {
    const { dshHandlers } = loadHandlers();
    dshHandlers.initialize({ getMainWindow: () => null, dshBridge: null });
    assert.equal(dshHandlers.isMainWindowSender({ sender: {} }), false);
});

test('without a window getter every sender is refused', () => {
    const { dshHandlers } = loadHandlers();
    dshHandlers.initialize({ dshBridge: null });
    assert.equal(dshHandlers.isMainWindowSender({ sender: {} }), false);
});
