const test = require('node:test');
const assert = require('assert/strict');
const { EventEmitter } = require('events');

const { attachNavigationGuard, isExternalUrl, isSameDocument } = require('../src/modules/main/utils/navigationGuard');

const APP_URL = 'file:///C:/app/src/renderer/index.html';

function fakeContents(currentUrl = APP_URL) {
    const contents = new EventEmitter();
    contents.getURL = () => currentUrl;
    contents.setWindowOpenHandler = (handler) => { contents.windowOpenHandler = handler; };
    return contents;
}

function navigate(contents, url) {
    let prevented = false;
    contents.emit('will-navigate', { preventDefault: () => { prevented = true; } }, url);
    return prevented;
}

test('url helpers', () => {
    assert.equal(isExternalUrl('https://example.com/a'), true);
    assert.equal(isExternalUrl('mailto:a@b.c'), true);
    assert.equal(isExternalUrl('file:///C:/x.html'), false);
    assert.equal(isExternalUrl('javascript:alert(1)'), false);
    assert.equal(isExternalUrl('not a url'), false);
    assert.equal(isSameDocument(`${APP_URL}#settings`, APP_URL), true);
    assert.equal(isSameDocument('file:///C:/other.html', APP_URL), false);
});

test('link clicks leave the app window in place and open web links outside', async () => {
    const opened = [];
    const contents = fakeContents();
    assert.equal(attachNavigationGuard(contents, { openExternal: async (url) => opened.push(url) }), true);

    assert.equal(navigate(contents, 'https://example.com/docs'), true);
    assert.equal(navigate(contents, 'file:///C:/Windows/System32/'), true);
    assert.equal(navigate(contents, 'javascript:alert(1)'), true);
    assert.equal(navigate(contents, `${APP_URL}#topic`), false);

    assert.deepEqual(contents.windowOpenHandler({ url: 'https://example.com/new' }), { action: 'deny' });
    assert.deepEqual(contents.windowOpenHandler({ url: 'file:///C:/evil.html' }), { action: 'deny' });

    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(opened, ['https://example.com/docs', 'https://example.com/new']);
});

test('a failing browser launch is logged, not thrown', async () => {
    const warnings = [];
    const contents = fakeContents();
    attachNavigationGuard(contents, {
        openExternal: () => { throw new Error('no browser'); },
        logger: { warn: (...args) => warnings.push(args.join(' ')) },
    });
    assert.equal(navigate(contents, 'https://example.com'), true);
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(warnings.length, 1);
    assert.equal(attachNavigationGuard(null), false);
});
