const test = require('node:test');
const assert = require('assert/strict');
const fs = require('fs');
const fsp = require('fs/promises');
const os = require('os');
const path = require('path');
const XLSX = require('xlsx');
const { JSDOM } = require('jsdom');

const {
    inferMimeType,
    parseKnowledgeBaseDocument,
    resolveDocumentContentType,
    XLSX_MIME_TYPE,
} = require('../src/modules/main/knowledge-base/parserAdapter');
const { CONTENT_KEYS, LITE_KEYS } = require('../src/preloads/shared/roles');

const REPO_ROOT = path.resolve(__dirname, '..');

async function loadReaderUtilsModule() {
    const modulePath = path.join(REPO_ROOT, 'src/modules/renderer/app/reader/readerUtils.js');
    const source = await fsp.readFile(modulePath, 'utf8');
    return import(`data:text/javascript;charset=utf-8,${encodeURIComponent(source)}`);
}

async function loadReaderControllerModule() {
    const modulePath = path.join(REPO_ROOT, 'src/modules/renderer/app/reader/readerController.js');
    const cache = new Map();
    async function toDataUrl(filePath) {
        const resolved = path.resolve(filePath);
        if (cache.has(resolved)) return cache.get(resolved);
        let source = await fsp.readFile(resolved, 'utf8');
        const matches = [...source.matchAll(/from\s+['"](\.[^'"]+)['"]/g)];
        for (const m of matches) {
            const depUrl = await toDataUrl(path.resolve(path.dirname(resolved), m[1]));
            source = source.replace(`from '${m[1]}'`, `from '${depUrl}'`);
            source = source.replace(`from "${m[1]}"`, `from "${depUrl}"`);
        }
        const url = `data:text/javascript;base64,${Buffer.from(source, 'utf8').toString('base64')}`;
        cache.set(resolved, url);
        return url;
    }
    return import(await toDataUrl(modulePath));
}

test('vendor/office-viewers ships all four ZCode-aligned offline viewer bundles and PDF.js CJK assets', () => {
    const baseDir = path.join(REPO_ROOT, 'vendor', 'office-viewers');
    const manifestPath = path.join(baseDir, 'manifest.json');
    assert.ok(fs.existsSync(manifestPath), 'manifest.json must exist');

    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    assert.ok(manifest.packages['@aiden0z/pptx-renderer'], 'pptx-renderer package version recorded');
    assert.ok(manifest.packages['docx-preview'], 'docx-preview package version recorded');
    assert.ok(manifest.packages['pdfjs-dist'], 'pdfjs-dist package version recorded');
    assert.ok(manifest.packages.xlsx, 'xlsx package version recorded');
    assert.ok(manifest.bundles.pptxRendererKB > 100, 'pptxRendererKB recorded');
    assert.ok(manifest.bundles.docxPreviewKB > 50, 'docxPreviewKB recorded');
    assert.ok(manifest.bundles.xlsxKB > 50, 'xlsxKB recorded');

    for (const rel of [
        'pptx-renderer.mjs',
        'docx-preview.mjs',
        'xlsx.mjs',
        'pdfjs/pdf.min.mjs',
        'pdfjs/pdf.worker.min.mjs',
    ]) {
        const full = path.join(baseDir, rel);
        assert.ok(fs.existsSync(full), `missing viewer asset: ${rel}`);
        assert.ok(fs.statSync(full).size > 1024, `viewer asset appears empty: ${rel}`);
    }

    const cmapsDir = path.join(baseDir, 'pdfjs', 'cmaps');
    const fontsDir = path.join(baseDir, 'pdfjs', 'standard_fonts');
    assert.ok(fs.readdirSync(cmapsDir).length >= 50, 'PDF.js CJK cmaps must be bundled');
    assert.ok(fs.readdirSync(fontsDir).length >= 10, 'PDF.js standard_fonts must be bundled');
});

test('preload CONTENT_KEYS and LITE_KEYS expose getKnowledgeBaseDocumentBinary', () => {
    assert.ok(CONTENT_KEYS.includes('getKnowledgeBaseDocumentBinary'));
    assert.ok(LITE_KEYS.includes('getKnowledgeBaseDocumentBinary'));
});

test('parserAdapter infers and parses multi-sheet .xlsx workbooks into searchable KB paragraphs', async () => {
    assert.equal(inferMimeType({ name: '实验数据.xlsx' }), XLSX_MIME_TYPE);
    assert.equal(resolveDocumentContentType(XLSX_MIME_TYPE), 'docx-text');

    const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'unistudy-xlsx-test-'));
    try {
        const xlsxPath = path.join(tmpDir, 'physics-lab.xlsx');
        const wb = XLSX.utils.book_new();
        const ws1 = XLSX.utils.aoa_to_sheet([
            ['电压(V)', '电流(mA)', '电阻(Ω)'],
            [1.5, 15.0, 100],
            [3.0, 29.8, 100.7],
        ]);
        const ws2 = XLSX.utils.aoa_to_sheet([
            ['结论', '说明'],
            ['欧姆定律成立', '线性拟合 R² = 0.999'],
        ]);
        XLSX.utils.book_append_sheet(wb, ws1, '测量数据');
        XLSX.utils.book_append_sheet(wb, ws2, '误差分析');
        XLSX.writeFile(wb, xlsxPath);

        const parsed = await parseKnowledgeBaseDocument({
            name: 'physics-lab.xlsx',
            mimeType: XLSX_MIME_TYPE,
            storedPath: xlsxPath,
        });

        assert.equal(parsed.contentType, 'docx-text');
        assert.equal(parsed.structure.format, 'xlsx');
        assert.deepEqual(parsed.structure.sheetNames, ['测量数据', '误差分析']);
        assert.equal(parsed.structure.paragraphs.length, 2);
        assert.equal(parsed.structure.paragraphs[0].sectionTitle, '工作表：测量数据');
        assert.match(parsed.structure.paragraphs[0].text, /电压\(V\)/);
        assert.match(parsed.text, /欧姆定律成立/);
    } finally {
        await fsp.rm(tmpDir, { recursive: true, force: true });
    }
});

test('detectVisualOfficeKind and isReaderSupportedDocument classify PPTX, DOCX, PDF, and XLSX accurately', async () => {
    const { detectVisualOfficeKind, isReaderSupportedDocument } = await loadReaderUtilsModule();

    assert.equal(detectVisualOfficeKind({ documentName: '线性代数第3讲.pptx' }), 'pptx');
    assert.equal(detectVisualOfficeKind({ documentName: '课程讲义.docx' }), 'docx');
    assert.equal(detectVisualOfficeKind({ documentName: '真题试卷.pdf' }), 'pdf');
    assert.equal(detectVisualOfficeKind({ documentName: '成绩统计.xlsx' }), 'xlsx');
    assert.equal(detectVisualOfficeKind({ documentName: '旧版表格.xls' }), 'xlsx');
    assert.equal(detectVisualOfficeKind({ documentName: '网课字幕.srt' }), null);
    assert.equal(detectVisualOfficeKind({ documentName: '学习笔记.md' }), null);

    assert.equal(isReaderSupportedDocument({ name: '成绩统计.xlsx' }), true);
    assert.equal(isReaderSupportedDocument({ name: '课件.pptx' }), true);
    assert.equal(isReaderSupportedDocument({ name: '归档.zip', mimeType: 'application/zip' }), false);
});

test('readerController renders visual mode switcher for PPTX/DOCX/PDF/XLSX, falls back cleanly, and auto-switches on search', async () => {
    const { createReaderController } = await loadReaderControllerModule();
    const dom = new JSDOM(`
        <body>
            <h2 id="readerDocumentTitle"></h2>
            <p id="readerDocumentMeta"></p>
            <div id="readerLocationBadge"></div>
            <div id="readerIndexStatusBadge"></div>
            <div id="readerProcessingStatusBadge"></div>
            <div id="readerGuideStatusBadge"></div>
            <button id="readerPrevBtn"></button>
            <button id="readerNextBtn"></button>
            <button id="injectReaderSelectionBtn"></button>
            <button id="clearReaderSelectionBtn"></button>
            <button id="refreshReaderGuideBtn"></button>
            <button id="workspaceReaderBackBtn"></button>
            <button id="leftReaderGuideTabBtn"></button>
            <button id="leftReaderContentTabBtn"></button>
            <div id="readerSelectionBar"></div>
            <div id="readerSelectionSummary"></div>
            <div id="readerGuideContent"></div>
            <div id="readerContent"></div>
            <input id="workspaceReaderSearchInput" />
            <span id="workspaceReaderSearchCount"></span>
            <button id="workspaceReaderSearchPrevBtn"></button>
            <button id="workspaceReaderSearchNextBtn"></button>
        </body>
    `, { pretendToBeVisual: true });

    const { window } = dom;
    window.requestAnimationFrame = (cb) => { cb(); return 1; };
    const doc = window.document;
    const el = {
        readerDocumentTitle: doc.getElementById('readerDocumentTitle'),
        readerDocumentMeta: doc.getElementById('readerDocumentMeta'),
        readerLocationBadge: doc.getElementById('readerLocationBadge'),
        readerIndexStatusBadge: doc.getElementById('readerIndexStatusBadge'),
        readerProcessingStatusBadge: doc.getElementById('readerProcessingStatusBadge'),
        readerGuideStatusBadge: doc.getElementById('readerGuideStatusBadge'),
        readerPrevBtn: doc.getElementById('readerPrevBtn'),
        readerNextBtn: doc.getElementById('readerNextBtn'),
        injectReaderSelectionBtn: doc.getElementById('injectReaderSelectionBtn'),
        clearReaderSelectionBtn: doc.getElementById('clearReaderSelectionBtn'),
        refreshReaderGuideBtn: doc.getElementById('refreshReaderGuideBtn'),
        workspaceReaderBackBtn: doc.getElementById('workspaceReaderBackBtn'),
        leftReaderGuideTabBtn: doc.getElementById('leftReaderGuideTabBtn'),
        leftReaderContentTabBtn: doc.getElementById('leftReaderContentTabBtn'),
        readerSelectionBar: doc.getElementById('readerSelectionBar'),
        readerSelectionSummary: doc.getElementById('readerSelectionSummary'),
        readerGuideContent: doc.getElementById('readerGuideContent'),
        readerContent: doc.getElementById('readerContent'),
    };

    const state = {
        layout: { leftReaderActiveTab: 'content' },
        reader: {
            documentId: null,
            documentName: '',
            mimeType: null,
            contentType: null,
            status: 'idle',
            isIndexed: false,
            view: null,
            guideStatus: 'idle',
            guideMarkdown: '',
        },
    };
    const store = {
        getState: () => state,
        patchState: (slice, patch) => {
            state[slice] = typeof patch === 'function' ? patch(state[slice], state) : { ...state[slice], ...patch };
            return state[slice];
        },
    };

    let binaryCallCount = 0;
    const controller = createReaderController({
        store,
        el,
        chatAPI: {
            async getKnowledgeBaseDocumentViewData(documentId) {
                return {
                    success: true,
                    document: {
                        id: documentId,
                        name: '牛顿力学课件.pptx',
                        mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
                        contentType: 'docx-text',
                        status: 'done',
                        isIndexed: true,
                        guideStatus: 'done',
                        guideMarkdown: '# 导读已就绪',
                    },
                    view: {
                        type: 'docx',
                        format: 'pptx',
                        contentType: 'docx-text',
                        paragraphs: [
                            { index: 1, sectionTitle: '第 1 页：牛顿第二定律', text: 'F = ma 揭示力与加速度的正比关系。' },
                        ],
                    },
                };
            },
            async getKnowledgeBaseDocumentBinary() {
                binaryCallCount += 1;
                // Simulate binary read error to verify clean error card + fallback toggle
                return { success: false, error: '测试模拟文件缺失' };
            },
        },
        ui: { showToastNotification() {} },
        windowObj: window,
        documentObj: doc,
        renderMarkdownToSafeHtml: (v) => `<p>${v}</p>`,
        setLeftSidebarMode: () => {},
        setLeftReaderTab: () => {},
    });

    controller.bindEvents();
    await controller.openReaderDocument('doc-pptx-1');
    await new Promise((r) => setTimeout(r, 15));

    // Visual mode mounted + guide starts collapsed for visual Office docs
    assert.equal(binaryCallCount, 1);
    assert.ok(el.readerContent.querySelector('.reader-view-mode-bar'), 'view mode switcher must render');
    assert.ok(el.readerGuideContent.classList.contains('reader-guide-content--collapsed'), 'guide collapses initially for visual docs');
    assert.match(el.readerContent.textContent, /原版预览暂不可用/);
    assert.match(el.readerContent.textContent, /测试模拟文件缺失/);

    // Subsequent renderReaderPanel (e.g. polling) must NOT re-fetch binary or wipe stage
    controller.renderReaderPanel();
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(binaryCallCount, 1);

    // Clicking fallback button switches cleanly to structured text paragraphs
    el.readerContent.querySelector('[data-ov-fallback-text]').click();
    assert.match(el.readerContent.textContent, /牛顿第二定律/);
    assert.match(el.readerContent.textContent, /F = ma/);

    // Switch back to visual mode, then type into search box → auto-switches to searchable text paragraphs
    el.readerContent.querySelector('[data-reader-view-mode="visual"]').click();
    await new Promise((r) => setTimeout(r, 15));
    const searchInput = doc.getElementById('workspaceReaderSearchInput');
    searchInput.value = '加速度';
    searchInput.dispatchEvent(new window.Event('input', { bubbles: true }));
    assert.equal(doc.getElementById('workspaceReaderSearchCount').textContent, '1/1');
    assert.ok(el.readerContent.querySelector('.reader-paragraph--search-active'));
});
