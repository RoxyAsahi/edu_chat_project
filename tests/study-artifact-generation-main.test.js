const test = require('node:test');
const assert = require('assert/strict');
const fs = require('fs-extra');
const Module = require('module');
const os = require('os');
const path = require('path');

const AgentConfigManager = require('../src/modules/main/utils/agentConfigManager');

const CHAT_HANDLERS_PATH = path.resolve(__dirname, '../src/modules/main/ipc/chatHandlers.js');

function loadChatHandlers(chatClientStub) {
    const handlers = new Map();
    const electronStub = {
        ipcMain: { handle(channel, handler) { handlers.set(channel, handler); } },
        dialog: {},
        BrowserWindow: class BrowserWindow {},
    };
    const originalLoad = Module._load;
    try {
        delete require.cache[require.resolve(CHAT_HANDLERS_PATH)];
        Module._load = function patchedLoad(request, parent, isMain) {
            if (request === 'electron') return electronStub;
            if (request === '../knowledge-base') return {};
            if (request === '../chatClient') return chatClientStub;
            if (request === '../modelUsageTracker') return { async recordModelUsage() {} };
            return originalLoad.call(this, request, parent, isMain);
        };
        return { chatHandlers: require(CHAT_HANDLERS_PATH), handlers };
    } finally {
        Module._load = originalLoad;
    }
}

async function setup(t, chatClientStub, settings) {
    const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'unistudy-study-artifact-'));
    t.after(() => fs.remove(tempRoot));
    const agentDir = path.join(tempRoot, 'agents');
    const { chatHandlers, handlers } = loadChatHandlers(chatClientStub);
    chatHandlers.initialize(null, {
        AGENT_DIR: agentDir,
        USER_DATA_DIR: path.join(tempRoot, 'user'),
        DATA_ROOT: tempRoot,
        fileWatcher: null,
        settingsManager: { async readSettings() { return settings; } },
        agentConfigManager: new AgentConfigManager(agentDir),
    });
    return handlers.get('generate-study-artifact');
}

const SETTINGS = {
    defaultModel: 'global-model',
    chatEndpoint: 'http://example.com/v1/chat/completions',
    chatApiKey: 'secret',
};

test('generate-study-artifact sends the prompt as one non-streaming request and returns the content', async (t) => {
    let captured = null;
    const generate = await setup(t, {
        initialize() {},
        async send(request) {
            captured = request;
            return { response: { choices: [{ message: { content: '{"takeaways":["a"]}' } }] } };
        },
    }, SETTINGS);
    const result = await generate({}, { kind: 'examBriefing', prompt: '写一份考前速查', agentId: 'a1', topicId: 't1' });
    assert.equal(result.success, true);
    assert.equal(result.content, '{"takeaways":["a"]}');
    assert.equal(captured.messages.length, 1);
    assert.equal(captured.messages[0].content, '写一份考前速查');
    assert.equal(captured.modelConfig.stream, false);
    assert.equal(captured.context.source, 'study-artifact-generation');
    assert.equal(captured.context.kind, 'examBriefing');
});

test('generate-study-artifact rejects unknown kinds, empty prompts and missing endpoints in Chinese', async (t) => {
    let calls = 0;
    const stub = { initialize() {}, async send() { calls += 1; return {}; } };
    const generate = await setup(t, stub, SETTINGS);
    assert.deepEqual(await generate({}, { kind: 'poem', prompt: 'x' }), { success: false, error: '不支持的学习产出物类型。' });
    assert.deepEqual(await generate({}, { kind: 'mindMap', prompt: '  ' }), { success: false, error: '缺少生成内容。' });
    assert.equal((await generate({}, null)).success, false);
    const empty = await generate({}, { kind: 'mindMap', prompt: 'x' });
    assert.equal(empty.success, false);
    assert.equal(empty.error, '模型没有返回内容。');
    assert.equal(calls, 1);

    const noEndpoint = await setup(t, stub, { defaultModel: 'm' });
    const res = await noEndpoint({}, { kind: 'mindMap', prompt: 'x' });
    assert.equal(res.success, false);
    assert.equal(res.error, '模型服务配置不完整。');
});

test('generate-study-artifact turns a thrown client error into a failure result', async (t) => {
    const generate = await setup(t, { initialize() {}, async send() { throw new Error('boom'); } }, SETTINGS);
    const result = await generate({}, { kind: 'mindMap', prompt: 'x' });
    assert.deepEqual(result, { success: false, error: 'boom' });
});
