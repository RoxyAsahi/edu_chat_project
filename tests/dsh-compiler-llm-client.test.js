const test = require('node:test');
const assert = require('assert/strict');

async function load() {
    return import('../src/modules/main/dsh/compilerLlmClient.mjs');
}

function jsonResponse(status, body, headers = {}) {
    return {
        ok: status >= 200 && status < 300,
        status,
        headers: { get: (name) => headers[name.toLowerCase()] ?? null },
        json: async () => body,
    };
}

function makeCaller(mod, responses, extra = {}) {
    const calls = [];
    const sleeps = [];
    const caller = mod.createCompilerLlmCaller({
        readSettings: async () => ({ chatEndpoint: 'https://llm.test/v1/chat', chatApiKey: 'test-key', defaultModel: 'm1' }),
        fetchImpl: async (url, init) => {
            calls.push({ url, init });
            const next = responses.shift();
            if (next instanceof Error) throw next;
            return next;
        },
        sleep: async (ms) => { sleeps.push(ms); },
        random: () => 0.5,
        ...extra,
    });
    return { caller, calls, sleeps };
}

test('compiler LLM returns content on success with a timeout signal', async () => {
    const mod = await load();
    const { caller, calls } = makeCaller(mod, [jsonResponse(200, { choices: [{ message: { content: 'hi' } }] })]);
    assert.equal(await caller([{ role: 'user', content: 'x' }]), 'hi');
    assert.equal(calls.length, 1);
    assert.ok(calls[0].init.signal instanceof AbortSignal);
    const body = JSON.parse(calls[0].init.body);
    assert.equal(body.model, 'm1');
    assert.equal(body.stream, false);
});

test('compiler LLM retries transient failures with backoff and Retry-After', async () => {
    const mod = await load();
    const timeout = Object.assign(new Error('timed out'), { name: 'TimeoutError' });
    const { caller, calls, sleeps } = makeCaller(mod, [
        jsonResponse(429, {}, { 'retry-after': '2' }),
        timeout,
        jsonResponse(200, { choices: [{ message: { content: 'ok' } }] }),
    ]);
    assert.equal(await caller([]), 'ok');
    assert.equal(calls.length, 3);
    assert.deepEqual(sleeps, [2000, 1600]);
});

test('compiler LLM does not retry client errors and gives up after maxRetries', async () => {
    const mod = await load();
    const bad = makeCaller(mod, [jsonResponse(401, {})]);
    assert.equal(await bad.caller([]), null);
    assert.equal(bad.calls.length, 1);

    const flaky = makeCaller(mod, [jsonResponse(503, {}), jsonResponse(503, {}), jsonResponse(503, {})]);
    assert.equal(await flaky.caller([]), null);
    assert.equal(flaky.calls.length, 3);

    const longWait = makeCaller(mod, [jsonResponse(429, {}, { 'retry-after': '120' })]);
    assert.equal(await longWait.caller([]), null);
    assert.equal(longWait.calls.length, 1);
});

test('compiler LLM returns null without endpoint or key, and helpers behave', async () => {
    const mod = await load();
    const caller = mod.createCompilerLlmCaller({ readSettings: async () => ({}), fetchImpl: async () => { throw new Error('should not fetch'); } });
    assert.equal(await caller([]), null);
    assert.equal(await mod.createCompilerLlmCaller({})([]), null);

    assert.equal(mod.parseRetryAfterMs('3'), 3000);
    assert.equal(mod.parseRetryAfterMs(''), undefined);
    assert.equal(mod.parseRetryAfterMs(new Date(10_000).toUTCString(), 4_000), 6000);
    assert.equal(mod.isRetryableCompilerStatus(500), true);
    assert.equal(mod.isRetryableCompilerStatus(400), false);
    const policy = { initialDelayMs: 100, maxDelayMs: 1000, jitterRatio: 0 };
    assert.equal(mod.computeCompilerBackoffMs(policy, 1), 100);
    assert.equal(mod.computeCompilerBackoffMs(policy, 10), 1000);
});
