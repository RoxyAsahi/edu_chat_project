const test = require('node:test');
const assert = require('assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

function importFreshFixer(tag) {
    const moduleUrl = pathToFileURL(path.join(__dirname, '../src/modules/renderer/emoticonUrlFixer.js')).href;
    return import(`${moduleUrl}?case=${encodeURIComponent(tag)}_${Date.now()}`);
}

test('isLikelyEmoticonUrl matches raw and percent-encoded emoticon URLs while ignoring data/blob', async () => {
    const { isLikelyEmoticonUrl } = await importFreshFixer('likely');
    assert.equal(isLikelyEmoticonUrl('/表情包/知识点来了.jpg'), true);
    assert.equal(isLikelyEmoticonUrl('file:///D:/%E8%A1%A8%E6%83%85%E5%8C%85/%E6%94%B6%E5%88%B0.jpg'), true);
    assert.equal(isLikelyEmoticonUrl('file:///D:/assets/brand-logo.png'), false);
    assert.equal(isLikelyEmoticonUrl('data:image/svg+xml;utf8,<svg>表情包</svg>'), false);
    assert.equal(isLikelyEmoticonUrl('blob:null/表情包'), false);
    assert.equal(isLikelyEmoticonUrl(''), false);
});

test('fixEmoticonUrl resolves bundled emoticons via fallback even before IPC initialize completes', async () => {
    const { fixEmoticonUrl } = await importFreshFixer('fallback');
    const expectedKnowledgeUrl = pathToFileURL(
        path.join(__dirname, '../src/assets/emoticons/表情包/知识点来了.jpg'),
    ).href;
    const expectedReceivedUrl = pathToFileURL(
        path.join(__dirname, '../src/assets/emoticons/表情包/收到.jpg'),
    ).href;

    assert.equal(fixEmoticonUrl('/表情包/知识点来了.jpg'), expectedKnowledgeUrl);
    assert.equal(
        fixEmoticonUrl('file:///D:/%E8%A1%A8%E6%83%85%E5%8C%85/%E6%94%B6%E5%88%B0.jpg'),
        expectedReceivedUrl,
    );
    // Already-valid bundled asset URL and remote HTTPS URLs are untouched.
    assert.equal(fixEmoticonUrl(expectedKnowledgeUrl), expectedKnowledgeUrl);
    assert.equal(fixEmoticonUrl('https://example.com/表情包/知识点来了.jpg'), 'https://example.com/表情包/知识点来了.jpg');
});

test('fixEmoticonUrlsInHtml rewrites img src pseudo-paths before DOM insertion without touching non-emoticons or data-src', async () => {
    const { fixEmoticonUrlsInHtml } = await importFreshFixer('html');
    const expectedStartUrl = pathToFileURL(
        path.join(__dirname, '../src/assets/emoticons/表情包/开始吧.jpg'),
    ).href;
    const expectedCheerUrl = pathToFileURL(
        path.join(__dirname, '../src/assets/emoticons/表情包/加油.jpg'),
    ).href;

    const rawHtml = [
        '<div class="card">',
        '<img src="/表情包/开始吧.jpg" width="64">',
        "<img data-src='/表情包/ignored.jpg' src='/表情包/加油.jpg' alt='cheer'>",
        '<img src="../assets/brand-logo.png" alt="logo">',
        '</div>',
    ].join('');

    const fixedHtml = fixEmoticonUrlsInHtml(rawHtml);
    assert.ok(fixedHtml.includes(`<img src="${expectedStartUrl}" width="64">`), fixedHtml);
    assert.ok(fixedHtml.includes(`data-src='/表情包/ignored.jpg' src='${expectedCheerUrl}'`), fixedHtml);
    assert.ok(fixedHtml.includes('<img src="../assets/brand-logo.png" alt="logo">'), fixedHtml);
});

test('fixEmoticonUrl prefers loaded emoticon library fuzzy matches after initialize and wires into renderMarkdownFragment', async () => {
    const fixer = await importFreshFixer('initialized');
    const libraryUrl = pathToFileURL(
        path.join(__dirname, '../src/assets/emoticons/表情包/眼睛一亮_懂了.jpg'),
    ).href;
    await fixer.initialize({
        async getEmoticonLibrary() {
            return [
                {
                    filename: '眼睛一亮_懂了.jpg',
                    url: libraryUrl,
                },
            ];
        },
    });

    assert.equal(fixer.fixEmoticonUrl('/表情包/懂了.jpg'), libraryUrl);

    const helpersUrl = pathToFileURL(
        path.join(__dirname, '../src/modules/renderer/app/runtime/rendererRuntimeHelpers.js'),
    ).href;
    const { createMarkdownFragmentRenderer } = await import(helpersUrl);
    const renderFragment = createMarkdownFragmentRenderer({
        renderMarkdownToSafeHtml: (markdown) => markdown,
        getMarkedInstance: () => null,
        postProcessHtml: fixer.fixEmoticonUrlsInHtml,
    });

    const rendered = renderFragment('<p><img src="/表情包/懂了.jpg" width="64"></p>');
    assert.equal(rendered, `<p><img src="${libraryUrl}" width="64"></p>`);
});
