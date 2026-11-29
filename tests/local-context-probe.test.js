const test = require('node:test');
const assert = require('assert/strict');

const {
    detectLocalServerKind,
    probeLocalContextWindow,
    clearLocalContextProbeCache,
} = require('../src/modules/main/utils/localContextProbe');
const { resolveContextWindow, LOCAL_CONTEXT_WINDOW } = require('../src/modules/main/utils/contextWindow');

function fakeFetch(routes) {
    const calls = [];
    const fn = async (url, init = {}) => {
        calls.push({ url, body: init.body ? JSON.parse(init.body) : null });
        const route = routes[url];
        if (route === undefined) return { ok: false, json: async () => ({}) };
        if (route instanceof Error) throw route;
        return { ok: true, json: async () => route };
    };
    fn.calls = calls;
    return fn;
}

test.beforeEach(() => clearLocalContextProbeCache());

test('the server kind comes from the preset or the usual port', () => {
    assert.equal(detectLocalServerKind('http://127.0.0.1:11434/v1/chat/completions'), 'ollama');
    assert.equal(detectLocalServerKind('http://localhost:1234/v1/chat/completions'), 'lmstudio');
    assert.equal(detectLocalServerKind('http://localhost:9000/v1', { presetId: 'ollama' }), 'ollama');
    assert.equal(detectLocalServerKind('http://localhost:8080/v1'), '');
});

test('Ollama: a loaded model reports the window it runs with', async () => {
    const fetchImpl = fakeFetch({
        'http://127.0.0.1:11434/api/ps': { models: [{ name: 'qwen2.5:7b', context_length: 32768 }] },
        'http://127.0.0.1:11434/api/show': { parameters: 'num_ctx 4096', model_info: { 'qwen2.context_length': 131072 } },
    });
    const got = await probeLocalContextWindow({ endpoint: 'http://127.0.0.1:11434/v1/chat/completions', modelId: 'qwen2.5:7b', fetchImpl });
    assert.deepEqual(got, { contextWindow: 32768, maxContextWindow: 131072, how: 'loaded', server: 'ollama' });
    assert.deepEqual(fetchImpl.calls[1].body, { model: 'qwen2.5:7b' });
});

test('Ollama: a model not loaded yet falls back to num_ctx from its Modelfile, and ":latest" matches a bare name', async () => {
    const fetchImpl = fakeFetch({
        'http://127.0.0.1:11434/api/ps': { models: [{ name: 'other:latest', context_length: 2048 }] },
        'http://127.0.0.1:11434/api/show': { parameters: 'stop "<|im_end|>"\nnum_ctx 16384', model_info: {} },
    });
    const got = await probeLocalContextWindow({ endpoint: 'http://127.0.0.1:11434/v1', modelId: 'llama3', fetchImpl });
    assert.equal(got.contextWindow, 16384);
    assert.equal(got.how, 'modelfile');

    clearLocalContextProbeCache();
    const loaded = fakeFetch({
        'http://127.0.0.1:11434/api/ps': { models: [{ name: 'llama3:latest', context_length: 8192 }] },
        'http://127.0.0.1:11434/api/show': {},
    });
    assert.equal((await probeLocalContextWindow({ endpoint: 'http://127.0.0.1:11434/v1', modelId: 'llama3', fetchImpl: loaded })).contextWindow, 8192);
});

test('only the trained maximum is not taken as the running window', async () => {
    const fetchImpl = fakeFetch({
        'http://127.0.0.1:11434/api/ps': { models: [] },
        'http://127.0.0.1:11434/api/show': { model_info: { 'llama.context_length': 4096 } },
    });
    const detected = await probeLocalContextWindow({ endpoint: 'http://127.0.0.1:11434/v1', modelId: 'tiny', fetchImpl });
    assert.equal(detected.contextWindow, 0);
    const resolved = resolveContextWindow({ endpoint: 'http://127.0.0.1:11434/v1', detected });
    assert.deepEqual(resolved, { contextWindow: 4096, source: 'localDefault', local: true });
});

test('LM Studio: loaded_context_length is used, max_context_length alone is not', async () => {
    const loaded = fakeFetch({
        'http://localhost:1234/api/v0/models/qwen%2Fqwen3-8b': { state: 'loaded', max_context_length: 40960, loaded_context_length: 12000 },
    });
    const got = await probeLocalContextWindow({ endpoint: 'http://localhost:1234/v1/chat/completions', modelId: 'qwen/qwen3-8b', fetchImpl: loaded });
    assert.equal(got.contextWindow, 12000);
    assert.equal(got.server, 'lmstudio');

    clearLocalContextProbeCache();
    const notLoaded = fakeFetch({
        'http://localhost:1234/api/v0/models/qwen%2Fqwen3-8b': { state: 'not-loaded', max_context_length: 40960 },
    });
    const idle = await probeLocalContextWindow({ endpoint: 'http://localhost:1234/v1', modelId: 'qwen/qwen3-8b', fetchImpl: notLoaded });
    assert.equal(idle.contextWindow, 0);
    assert.equal(resolveContextWindow({ endpoint: 'http://localhost:1234/v1', detected: idle }).contextWindow, LOCAL_CONTEXT_WINDOW);
});

test('a server that is down or unknown gives no answer, and answers are cached', async () => {
    const down = fakeFetch({ 'http://127.0.0.1:11434/api/ps': new Error('ECONNREFUSED') });
    assert.equal(await probeLocalContextWindow({ endpoint: 'http://127.0.0.1:11434/v1', modelId: 'm', fetchImpl: down }), null);
    assert.equal(await probeLocalContextWindow({ endpoint: 'http://127.0.0.1:8080/v1', modelId: 'm', fetchImpl: down }), null);
    assert.equal(await probeLocalContextWindow({ endpoint: 'http://127.0.0.1:11434/v1', modelId: '', fetchImpl: down }), null);

    const fetchImpl = fakeFetch({ 'http://localhost:1234/api/v0/models/m': { loaded_context_length: 9000 } });
    await probeLocalContextWindow({ endpoint: 'http://localhost:1234/v1', modelId: 'm', fetchImpl, now: 1000 });
    await probeLocalContextWindow({ endpoint: 'http://localhost:1234/v1', modelId: 'm', fetchImpl, now: 2000 });
    assert.equal(fetchImpl.calls.length, 1);
    await probeLocalContextWindow({ endpoint: 'http://localhost:1234/v1', modelId: 'm', fetchImpl, now: 1000 + 61 * 1000 });
    assert.equal(fetchImpl.calls.length, 2);
});

test('a window the user or the model sets wins over the reported one', () => {
    const detected = { contextWindow: 32768, maxContextWindow: 131072 };
    const endpoint = 'http://127.0.0.1:11434/v1';
    assert.equal(resolveContextWindow({ endpoint, detected }).source, 'detected');
    assert.equal(resolveContextWindow({ endpoint, detected, settings: { localContextWindow: 16384 } }).contextWindow, 16384);
    assert.equal(resolveContextWindow({ endpoint, detected, model: { contextWindow: 65536 } }).contextWindow, 65536);
    // A cloud model never uses a reported local window.
    assert.equal(resolveContextWindow({ endpoint: 'https://api.deepseek.com/v1', detected }).contextWindow, 128000);
});

test('Ollama with only a trained maximum runs at its own default, not 8192', () => {
    const endpoint = 'http://127.0.0.1:11434/v1';
    const detected = { contextWindow: 0, maxContextWindow: 131072, how: 'max-only', server: 'ollama' };
    assert.equal(resolveContextWindow({ endpoint, detected, env: {} }).contextWindow, 4096);
    assert.equal(resolveContextWindow({ endpoint, detected, env: { OLLAMA_CONTEXT_LENGTH: '16384' } }).contextWindow, 16384);
    // Never above the trained maximum, and junk in the variable is ignored.
    assert.equal(resolveContextWindow({ endpoint, detected: { ...detected, maxContextWindow: 2048 }, env: { OLLAMA_CONTEXT_LENGTH: '16384' } }).contextWindow, 2048);
    assert.equal(resolveContextWindow({ endpoint, detected, env: { OLLAMA_CONTEXT_LENGTH: 'big' } }).contextWindow, 4096);
    // LM Studio and unknown servers keep the 8192 default.
    const lm = { contextWindow: 0, maxContextWindow: 131072, how: 'max-only', server: 'lm-studio' };
    assert.equal(resolveContextWindow({ endpoint: 'http://127.0.0.1:1234/v1', detected: lm, env: {} }).contextWindow, 8192);
    assert.equal(resolveContextWindow({ endpoint, env: {} }).contextWindow, 8192);
});
