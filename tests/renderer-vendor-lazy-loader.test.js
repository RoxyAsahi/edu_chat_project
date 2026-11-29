import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';

import {
    VENDOR_EMOJI_PICKER_URL,
    VENDOR_THREE_URL,
    createVendorLoader,
    installVendorLoader,
} from '../src/modules/renderer/vendorLazyLoader.js';

async function makeDom() {
    const { JSDOM } = await import('jsdom');
    return new JSDOM('<!doctype html><html><head></head><body></body></html>');
}

const scripts = (doc) => [...doc.head.querySelectorAll('script')];

test('three.js is added once and reports ready when it loads', async () => {
    const dom = await makeDom();
    const win = dom.window;
    const doc = win.document;
    const loader = createVendorLoader({ windowObj: win, documentObj: doc });
    const a = loader.ensureThree();
    const b = loader.ensureThree();
    assert.equal(a, b, 'concurrent calls share one load');
    assert.equal(scripts(doc).length, 1);
    assert.equal(scripts(doc)[0].getAttribute('src'), VENDOR_THREE_URL);
    win.THREE = {};
    scripts(doc)[0].onload();
    assert.equal(await a, true);
    // Already there: nothing more is added.
    assert.equal(await loader.ensureThree(), true);
    assert.equal(scripts(doc).length, 1);
});

test('a failed load is retried on the next call; the emoji picker loads as a module', async () => {
    const dom = await makeDom();
    const doc = dom.window.document;
    const loader = createVendorLoader({ windowObj: dom.window, documentObj: doc });
    const first = loader.ensureEmojiPicker();
    const el = scripts(doc)[0];
    assert.equal(el.type, 'module');
    assert.equal(el.getAttribute('src'), VENDOR_EMOJI_PICKER_URL);
    el.onerror();
    assert.equal(await first, false);
    assert.equal(scripts(doc).length, 0, 'the failed tag is removed');
    void loader.ensureEmojiPicker();
    assert.equal(scripts(doc).length, 1);
});

test('the emoji picker is skipped when the element is already defined', async () => {
    const dom = await makeDom();
    const win = dom.window;
    win.customElements.define('emoji-picker', class extends win.HTMLElement {});
    const loader = createVendorLoader({ windowObj: win, documentObj: win.document });
    assert.equal(await loader.ensureEmojiPicker(), true);
    assert.equal(scripts(win.document).length, 0);
});

test('install puts one loader on window and preloads the picker when idle', async () => {
    const dom = await makeDom();
    const win = dom.window;
    let idle = null;
    win.requestIdleCallback = (fn) => { idle = fn; };
    const loader = installVendorLoader({ windowObj: win, documentObj: win.document });
    assert.equal(win.UniStudyLazyVendor, loader);
    assert.equal(installVendorLoader({ windowObj: win, documentObj: win.document }), loader);
    if (win.document.readyState !== 'complete') win.dispatchEvent(new win.Event('load'));
    assert.equal(typeof idle, 'function', 'preload is scheduled for idle time');
    idle();
    assert.equal(scripts(win.document)[0].getAttribute('src'), VENDOR_EMOJI_PICKER_URL);
});

test('index.html no longer loads three.js or the emoji picker at startup', () => {
    const html = fs.readFileSync(new URL('../src/renderer/index.html', import.meta.url), 'utf8');
    assert.doesNotMatch(html, /<script[^>]+vendor\/three\.min\.js/);
    assert.doesNotMatch(html, /<script[^>]+emoji-picker-element\.bundle\.js/);
    assert.match(html, /<script type="module" src="\.\.\/modules\/renderer\/vendorLazyLoader\.js"><\/script>/);
});

test('animated messages load three.js through the shared loader, not a second script', async () => {
    const { loadThreeRuntime } = await import('../src/modules/renderer/animation.js');
    const calls = [];
    const win = { UniStudyLazyVendor: { ensureThree: async () => { calls.push('ensure'); win.THREE = { patched: false }; return true; } } };
    await new Promise((resolve, reject) => loadThreeRuntime(resolve, () => reject(new Error('failed')), win));
    assert.deepEqual(calls, ['ensure']);
    // Already there: nothing is loaded again, so a patched THREE stays.
    win.THREE.patched = true;
    await new Promise((resolve) => loadThreeRuntime(resolve, resolve, win));
    assert.equal(win.THREE.patched, true);
    assert.deepEqual(calls, ['ensure']);
    // The shared loader failed: the error path runs.
    const bad = { UniStudyLazyVendor: { ensureThree: async () => false } };
    const result = await new Promise((resolve) => loadThreeRuntime(() => resolve('ok'), () => resolve('error'), bad));
    assert.equal(result, 'error');
});
