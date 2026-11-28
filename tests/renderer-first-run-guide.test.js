import assert from 'node:assert/strict';
import test from 'node:test';

import {
    FIRST_RUN_GUIDE_DISMISS_KEY,
    buildFirstRunGuideHtml,
    dismissFirstRunGuide,
    getChatModelReadiness,
    isFirstRunGuideDismissed,
    describeConnectionCheck,
    isLocalModelEndpoint,
    resolveChatDefaultProvider,
    shouldShowFirstRunGuide,
} from '../src/modules/renderer/app/workspace/firstRunGuide.js';

function memoryStorage() {
    const store = new Map();
    return {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => store.set(k, String(v)),
    };
}

test('getChatModelReadiness reports the first missing piece', () => {
    assert.deepEqual(getChatModelReadiness({}), { ready: false, missing: 'endpoint' });
    assert.deepEqual(
        getChatModelReadiness({ chatEndpoint: 'https://api.deepseek.com/v1/chat/completions' }),
        { ready: false, missing: 'model' }
    );
    assert.deepEqual(
        getChatModelReadiness({ chatEndpoint: 'https://api.deepseek.com/v1/chat/completions', defaultModel: 'deepseek-chat' }),
        { ready: false, missing: 'key' }
    );
    assert.deepEqual(
        getChatModelReadiness({ chatEndpoint: 'https://api.deepseek.com/v1/chat/completions', defaultModel: 'deepseek-chat', chatApiKey: 'k' }),
        { ready: true, missing: '' }
    );
});

test('local model services do not need an API key', () => {
    assert.equal(isLocalModelEndpoint('http://127.0.0.1:11434/v1/chat/completions'), true);
    assert.equal(isLocalModelEndpoint('http://localhost:1234'), true);
    assert.equal(isLocalModelEndpoint('https://api.deepseek.com'), false);
    assert.equal(isLocalModelEndpoint('not a url'), false);
    assert.equal(getChatModelReadiness({ chatEndpoint: 'http://localhost:11434/v1/chat/completions', defaultModel: 'qwen3' }).ready, true);
});

test('guide is always shown until the model works, then only until dismissed', () => {
    const notReady = { ready: false, missing: 'key' };
    const ready = { ready: true, missing: '' };
    assert.equal(shouldShowFirstRunGuide({ readiness: notReady, dismissed: true }), true);
    assert.equal(shouldShowFirstRunGuide({ readiness: ready, dismissed: false }), true);
    assert.equal(shouldShowFirstRunGuide({ readiness: ready, dismissed: true }), false);

    const storage = memoryStorage();
    assert.equal(isFirstRunGuideDismissed(storage), false);
    dismissFirstRunGuide(storage);
    assert.equal(storage.getItem(FIRST_RUN_GUIDE_DISMISS_KEY), '1');
    assert.equal(isFirstRunGuideDismissed(storage), true);
    assert.equal(isFirstRunGuideDismissed(null), false);
    assert.doesNotThrow(() => dismissFirstRunGuide({ setItem: () => { throw new Error('quota'); } }));
});

test('buildFirstRunGuideHtml renders the three steps for both states', async () => {
    const { JSDOM } = await import('jsdom');
    const dom = new JSDOM('<div id="a"></div><div id="b"></div>');
    const a = dom.window.document.getElementById('a');
    a.innerHTML = buildFirstRunGuideHtml({ readiness: { ready: false, missing: 'key' } });
    const steps = a.querySelectorAll('.first-run-guide__step');
    assert.equal(steps.length, 3);
    assert.ok(steps[0].classList.contains('is-current'));
    assert.match(a.textContent, /API Key/);
    assert.match(a.querySelector('.first-run-guide__status').textContent, /还没有填写 API Key/);
    assert.equal(a.querySelector('[data-first-run-action="settings"]').textContent, '去设置');
    assert.equal(a.querySelector('[data-first-run-action="pretest"]').disabled, true);
    assert.equal(a.querySelector('[data-first-run-action="dismiss"]'), null);

    const b = dom.window.document.getElementById('b');
    b.innerHTML = buildFirstRunGuideHtml({ readiness: { ready: true, missing: '' } });
    assert.ok(b.querySelector('.first-run-guide__step').classList.contains('is-done'));
    assert.match(b.querySelector('.first-run-guide__status').textContent, /测试连接/);
    assert.equal(b.querySelector('[data-first-run-action="check"]'), null);
    const c = dom.window.document.createElement('div');
    c.innerHTML = buildFirstRunGuideHtml({ readiness: { ready: true, missing: '' }, canCheck: true });
    assert.equal(c.querySelector('[data-first-run-action="check"]').textContent, '测试连接');
    c.innerHTML = buildFirstRunGuideHtml({ readiness: { ready: false, missing: 'key' }, canCheck: true });
    assert.equal(c.querySelector('[data-first-run-action="check"]'), null);
    assert.equal(b.querySelector('[data-first-run-action="pretest"]').disabled, false);
    assert.ok(b.querySelector('[data-first-run-action="dismiss"]'));
    assert.ok(b.querySelector('[data-first-run-action="upload"]'));
});

test('resolveChatDefaultProvider follows defaults.chat, then falls back to a provider that lists the model', () => {
    const providerA = { id: 'a', enabled: true, models: [{ id: 'deepseek-chat' }] };
    const providerB = { id: 'b', enabled: true, models: [{ id: 'glm-5.1' }] };
    const settings = {
        defaultModel: 'glm-5.1',
        modelService: { providers: [providerA, providerB], defaults: { chat: { providerId: 'a', modelId: 'deepseek-chat' } } },
    };
    assert.deepEqual(resolveChatDefaultProvider(settings), { provider: providerA, modelId: 'deepseek-chat' });
    assert.deepEqual(
        resolveChatDefaultProvider({ defaultModel: 'glm-5.1', modelService: { providers: [providerA, providerB], defaults: {} } }),
        { provider: providerB, modelId: 'glm-5.1' }
    );
    assert.equal(resolveChatDefaultProvider({}), null);
});

test('describeConnectionCheck explains success and failure in Chinese', () => {
    assert.deepEqual(describeConnectionCheck({ success: true, latencyMs: 812.4 }), { tone: 'ready', message: '连接正常，约 812 ms，可以开始学习了。' });
    const failed = describeConnectionCheck({ success: false, error: '401 Unauthorized' });
    assert.equal(failed.tone, 'pending');
    assert.match(failed.message, /连接失败：401 Unauthorized/);
    assert.match(failed.message, /API Key/);
    assert.match(describeConnectionCheck(null).message, /未能完成连接检测/);
    const html = describeConnectionCheck({ success: false, error: '<!doctype html>\n<html><body>blocked</body></html>' });
    assert.match(html.message, /返回了一个网页/);
    assert.doesNotMatch(html.message, /<html/);
    const long = describeConnectionCheck({ success: false, error: 'x'.repeat(500) });
    assert.ok(long.message.length < 200);
});
