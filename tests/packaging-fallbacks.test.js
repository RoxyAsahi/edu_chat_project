const test = require('node:test');
const assert = require('assert/strict');
const path = require('path');

const { resolveRceditPath, describeMissingRcedit } = require('../scripts/lib/rcedit-path');
const { loadPdfPoppler, isPdfPopplerSupported, isPdfPopplerUnsupportedError } = require('../src/modules/main/utils/pdfPoppler');
const { createKnowledgeBaseThumbnailService } = require('../src/modules/main/knowledge-base/thumbnailService');

test('rcedit is found in the electron-builder cache when electron-winstaller is absent', () => {
    const cache = path.join('C:', 'cache');
    const wanted = path.join(cache, 'winCodeSign', '222', 'rcedit-x64.exe');
    const present = new Set([path.join(cache, 'winCodeSign'), wanted]);
    const result = resolveRceditPath({
        projectDir: path.join('C:', 'proj'),
        env: { ELECTRON_BUILDER_CACHE: cache },
        exists: (file) => present.has(file),
        readdir: () => ['111.7z', '111', '222'],
    });
    assert.equal(result.path, wanted);
    assert.ok(result.searched[0].includes('electron-winstaller'));
});

test('an explicit rcedit path wins, and a missing one explains where it looked', () => {
    const custom = path.join('D:', 'tools', 'rcedit-x64.exe');
    const found = resolveRceditPath({ projectDir: 'P', env: { UNISTUDY_RCEDIT: custom }, exists: (file) => file === custom, readdir: () => [] });
    assert.equal(found.path, custom);

    const missing = resolveRceditPath({ projectDir: 'P', env: { ELECTRON_BUILDER_CACHE: 'X' }, exists: () => false, readdir: () => [] });
    assert.equal(missing.path, '');
    const message = describeMissingRcedit(missing.searched);
    assert.match(message, /UNISTUDY_RCEDIT/);
    assert.match(message, /electron-winstaller/);
});

test('pdf-poppler is never required on systems it does not support', () => {
    let loads = 0;
    const load = () => { loads += 1; return { convert() {} }; };
    assert.equal(isPdfPopplerSupported('linux'), false);
    assert.equal(isPdfPopplerSupported('win32'), true);
    assert.throws(() => loadPdfPoppler({ platform: 'linux', load }), (error) => isPdfPopplerUnsupportedError(error) && /PDF/.test(error.message));
    assert.equal(loads, 0);
    assert.ok(loadPdfPoppler({ platform: 'darwin', load }).convert);
    assert.equal(loads, 1);
});

test('without Poppler a PDF simply has no preview', async () => {
    const service = createKnowledgeBaseThumbnailService({
        runtime: { getState: () => ({ dataRoot: 'R' }) },
        repository: { getDocumentById: async () => ({ id: 'd1', storedPath: 'a.pdf', mimeType: 'application/pdf', name: 'a.pdf' }) },
        fs: { pathExists: async () => true },
        canRenderPdf: () => false,
        popplerFactory: () => { throw new Error('must not load'); },
    });
    const result = await service.getKnowledgeBaseDocumentThumbnail('d1');
    assert.deepEqual(result, { documentId: 'd1', thumbnailUrl: '', kind: 'none' });
});
