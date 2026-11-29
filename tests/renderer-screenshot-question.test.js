const test = require('node:test');
const assert = require('assert/strict');
const fs = require('fs/promises');
const path = require('path');

const load = () => import('../src/modules/renderer/app/composer/screenshotQuestion.js');

test('the draft asks for the student\'s approach first, and never overwrites typed text', async () => {
    const { screenshotDraft, SCREENSHOT_GUIDED_PROMPT } = await load();
    assert.equal(screenshotDraft(''), SCREENSHOT_GUIDED_PROMPT);
    assert.equal(screenshotDraft('   '), SCREENSHOT_GUIDED_PROMPT);
    assert.equal(screenshotDraft('第二问怎么做'), null);
    assert.match(SCREENSHOT_GUIDED_PROMPT, /先别直接给答案/);
    assert.match(SCREENSHOT_GUIDED_PROMPT, /怎么想/);
});

test('a region snip wins; the clipboard is only a fallback when there is no snipping tool', async () => {
    const { pickScreenshotImage, needsClipboardFallback } = await load();
    const clip = { data: 'CLIP', extension: 'png' };
    assert.deepEqual(pickScreenshotImage({ success: true, data: 'SNIP' }, clip).image, { data: 'SNIP', extension: 'png' });
    assert.equal(pickScreenshotImage({ success: false, reason: 'unsupported' }, clip).image.data, 'CLIP');
    assert.equal(pickScreenshotImage(null, clip).image.data, 'CLIP');
    // A snip the student gave up on is not replaced by an old clipboard picture.
    assert.match(pickScreenshotImage({ success: false, reason: 'timeout' }, clip).message, /没等到截图/);
    assert.match(pickScreenshotImage({ success: false, reason: 'unsupported' }, null).message, /剪贴板/);
    assert.equal(needsClipboardFallback({ success: false, reason: 'timeout' }), false);
    assert.equal(needsClipboardFallback(null), true);
});

test('the composer has a 截图提问 button wired to the snip and the paste store', async () => {
    const root = path.resolve(__dirname, '..');
    const html = await fs.readFile(path.join(root, 'src/renderer/index.html'), 'utf8');
    const controller = await fs.readFile(path.join(root, 'src/modules/renderer/app/composer/composerController.js'), 'utf8');
    assert.match(html, /id="screenshotAskBtn"[^>]*>[\s\S]*?截图提问/);
    assert.match(controller, /chatAPI\.captureScreenRegion\(\)/);
    assert.match(controller, /chatAPI\.handleFilePaste\(/);
});
