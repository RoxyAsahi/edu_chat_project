const test = require('node:test');
const assert = require('assert/strict');
const path = require('path');
const { pathToFileURL } = require('url');
const { JSDOM } = require('jsdom');

const load = () => import(pathToFileURL(path.resolve(__dirname, '../src/modules/renderer/app/composer/requestErrorGuide.js')).href);

test('request errors are sorted into the kinds a student can fix themselves', async () => {
    const { classifyRequestError, describeRequestError } = await load();
    assert.equal(classifyRequestError('模型服务地址（endpoint）未配置，请先在设置中配置模型服务。'), 'no-model');
    assert.equal(classifyRequestError('模型服务错误（HTTP 401 Unauthorized）：Incorrect API key provided'), 'auth');
    assert.equal(classifyRequestError('模型服务错误（HTTP 429）：Rate limit reached'), 'quota');
    assert.equal(classifyRequestError('响应超时'), 'timeout');
    assert.equal(classifyRequestError('', { timedOut: true }), 'timeout');
    assert.equal(classifyRequestError(new Error('fetch failed: getaddrinfo ENOTFOUND api.example.com')), 'network');
    assert.equal(classifyRequestError('网络连接意外断开'), 'network');
    assert.equal(classifyRequestError('模型服务错误（HTTP 400）：context length exceeded'), '');
    assert.equal(describeRequestError('something odd'), null);
    const guide = describeRequestError('HTTP 401');
    assert.equal(guide.action, '去设置');
    assert.doesNotMatch(`${guide.title}${guide.hint}`, /endpoint|HTTP|undefined/);
});

test('the guide card lands once in the failed reply and its button opens settings', async () => {
    const { showRequestErrorGuide } = await load();
    const dom = new JSDOM('<div id="chat"><div class="message-item" data-message-id="m1"><div class="md-content">x</div></div></div>');
    const container = dom.window.document.getElementById('chat');
    const clicks = [];
    const options = { container, messageId: 'm1', error: '响应超时', onOpenSettings: (btn) => clicks.push(btn) };
    showRequestErrorGuide(options);
    showRequestErrorGuide(options);
    const cards = container.querySelectorAll('.request-error-guide');
    assert.equal(cards.length, 1);
    assert.equal(cards[0].previousElementSibling.className, 'md-content');
    cards[0].querySelector('button').click();
    assert.equal(clicks.length, 1);

    assert.equal(showRequestErrorGuide({ container, messageId: 'm1', error: 'unexpected' }), null);
    assert.equal(showRequestErrorGuide({ container, messageId: 'missing', error: '响应超时' }), null);
    dom.window.close();
});
