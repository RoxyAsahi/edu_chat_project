/**
 * Native pure-JS Visual Office & PDF Viewer for UniStudy's Source Reader.
 *
 * Reuses ZCode's exact lightweight offline browser engines bundled under
 * `vendor/office-viewers/` (zero LibreOffice, zero native binaries):
 * - PPTX: `@aiden0z/pptx-renderer` (slide layout + interactive element click-to-ask)
 * - DOCX: `docx-preview` (true Word pagination, margins, tables, headers/footers)
 * - PDF:  `pdfjs-dist` (crisp HiDPI canvas + CJK CMap font support + page jumps)
 * - XLSX: `xlsx` (multi-sheet interactive data grid with keyboard tab switching)
 */

function escapeHtml(text = '') {
    return String(text ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function vendorUrl(relPath) {
    return new URL(`../../../../../vendor/office-viewers/${relPath}`, import.meta.url).href;
}

function toArrayBuffer(bytes) {
    if (!bytes) return null;
    if (bytes instanceof ArrayBuffer) return bytes;
    if (ArrayBuffer.isView(bytes)) {
        return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    }
    if (Array.isArray(bytes)) {
        return new Uint8Array(bytes).buffer;
    }
    if (typeof bytes === 'string') {
        const binary = atob(bytes);
        const out = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
        return out.buffer;
    }
    return null;
}

const loaderCache = {
    pptx: null,
    docx: null,
    pdfjs: null,
    xlsx: null,
};

async function loadPptxRenderer() {
    if (!loaderCache.pptx) {
        loaderCache.pptx = import(vendorUrl('pptx-renderer.mjs'));
    }
    return loaderCache.pptx;
}

async function loadDocxPreview() {
    if (!loaderCache.docx) {
        loaderCache.docx = import(vendorUrl('docx-preview.mjs'));
    }
    return loaderCache.docx;
}

async function loadPdfJs() {
    if (!loaderCache.pdfjs) {
        loaderCache.pdfjs = Promise.all([
            import(vendorUrl('pdfjs/pdf.min.mjs')),
            import(vendorUrl('pdfjs/pdf.worker.min.mjs')),
        ]).then(([mod, workerMod]) => {
            if (workerMod?.WorkerMessageHandler) {
                globalThis.pdfjsWorker = workerMod;
            }
            if (mod?.GlobalWorkerOptions) {
                mod.GlobalWorkerOptions.workerSrc = vendorUrl('pdfjs/pdf.worker.min.mjs');
            }
            return mod;
        });
    }
    return loaderCache.pdfjs;
}

async function loadXlsx() {
    if (!loaderCache.xlsx) {
        loaderCache.xlsx = import(vendorUrl('xlsx.mjs'));
    }
    return loaderCache.xlsx;
}

function getDefaultWindow() {
    return typeof window !== 'undefined' ? window : globalThis;
}

/**
 * Prevent links inside rendered Office documents from navigating the Electron window.
 */
function installLinkSafety(rootEl, windowObj = getDefaultWindow()) {
    if (!rootEl) return () => {};
    const handler = (event) => {
        const anchor = event.target?.closest?.('a[href]');
        if (!anchor) return;
        const href = String(anchor.getAttribute('href') || '').trim();
        if (!href || href.startsWith('#')) return;
        event.preventDefault();
        if (/^https?:\/\//i.test(href)) {
            windowObj?.chatAPI?.sendOpenExternalLink?.(href);
        }
    };
    rootEl.addEventListener('click', handler);
    return () => rootEl.removeEventListener('click', handler);
}

function readNodeText(node) {
    if (!node) return '';
    if (node.textBody?.paragraphs) {
        return node.textBody.paragraphs
            .map((p) => (p.runs || []).map((r) => r.text || '').join(''))
            .join('\n')
            .trim();
    }
    if (Array.isArray(node.rows)) {
        return node.rows
            .map((row) => (row.cells || [])
                .map((cell) => readNodeText({ textBody: cell.textBody }))
                .filter(Boolean)
                .join(' | '))
            .filter(Boolean)
            .join('\n')
            .trim();
    }
    return '';
}

function extractSlideElements(presentation, slide, pptxMod) {
    try {
        pptxMod.materializeSlideNodes?.(presentation, slide);
    } catch (_err) {
        // Ignore if already materialized.
    }
    const items = [];
    const nodes = Array.isArray(slide?.nodes) ? slide.nodes : [];
    for (const node of nodes) {
        if (!node?.position || !node?.size) continue;
        if (node.size.w <= 4 || node.size.h <= 4) continue;
        const text = readNodeText(node);
        const kind = node.nodeType || 'shape';
        if (!text && kind !== 'picture' && kind !== 'chart' && kind !== 'table') continue;
        items.push({
            id: String(node.id || `el_${items.length}`),
            name: String(node.name || kind),
            kind,
            text,
            x: Number(node.position.x) || 0,
            y: Number(node.position.y) || 0,
            w: Number(node.size.w) || 0,
            h: Number(node.size.h) || 0,
        });
    }
    return items;
}

/**
 * 1. PPTX Visual Viewer (ZCode `@aiden0z/pptx-renderer` + element click-to-ask bar).
 */
async function mountPptxVisualView({
    container,
    arrayBuffer,
    documentId,
    documentName,
    initialPage = 1,
    onAskUnico,
    onInjectSelection,
    onPageChange,
    windowObj = getDefaultWindow(),
}) {
    const pptxMod = await loadPptxRenderer();
    const files = await pptxMod.parseZipLazyMedia(arrayBuffer, pptxMod.RECOMMENDED_ZIP_LIMITS);
    const presentation = pptxMod.buildPresentation(files, { lazySlides: true });
    const totalSlides = Array.isArray(presentation?.slides) ? presentation.slides.length : 0;
    if (totalSlides === 0) {
        throw new Error('这份 PPTX 文件中没有可渲染的幻灯片页面。');
    }

    const slideWidth = Math.max(320, Number(presentation.width) || 960);
    const slideHeight = Math.max(180, Number(presentation.height) || 540);
    let currentIndex = Math.max(0, Math.min(totalSlides - 1, Number(initialPage || 1) - 1));
    let zoomFactor = 1;
    let activeSlideHandle = null;
    let selectedElement = null;
    let currentElements = [];
    let disposed = false;

    container.innerHTML = `
        <div class="office-viewer office-viewer--pptx">
            <div class="office-viewer__toolbar">
                <div class="office-viewer__nav">
                    <button type="button" class="office-viewer__btn" data-ov-prev title="上一页" aria-label="上一页">‹</button>
                    <span class="office-viewer__counter" data-ov-counter>1 / ${totalSlides}</span>
                    <button type="button" class="office-viewer__btn" data-ov-next title="下一页" aria-label="下一页">›</button>
                </div>
                <div class="office-viewer__actions">
                    <button type="button" class="office-viewer__btn" data-ov-zoom-out title="缩小" aria-label="缩小">−</button>
                    <button type="button" class="office-viewer__btn office-viewer__btn--text" data-ov-zoom-reset title="适应宽度">适应</button>
                    <button type="button" class="office-viewer__btn" data-ov-zoom-in title="放大" aria-label="放大">+</button>
                    <button type="button" class="office-viewer__btn office-viewer__btn--text" data-ov-export-pdf title="将全部幻灯片导出为 PDF 讲义">导出 PDF</button>
                    <button type="button" class="office-viewer__btn office-viewer__btn--primary" data-ov-ask-slide title="让 Unico 讲解当前幻灯片重点">讲透本页</button>
                </div>
            </div>
            <div class="office-viewer__selection-bar hidden" data-ov-selection-bar>
                <span class="office-viewer__selection-label" data-ov-selection-label></span>
                <div class="office-viewer__selection-btns">
                    <button type="button" class="office-viewer__btn office-viewer__btn--primary" data-ov-ask-el>问 Unico</button>
                    <button type="button" class="office-viewer__btn office-viewer__btn--text" data-ov-inject-el>引用到对话</button>
                    <button type="button" class="office-viewer__btn office-viewer__btn--text" data-ov-copy-el title="复制选中元素文本">复制</button>
                    <button type="button" class="office-viewer__btn" data-ov-clear-el title="取消选中" aria-label="取消选中">×</button>
                </div>
            </div>
            <div class="office-viewer__viewport" data-ov-viewport>
                <div class="office-viewer__slide-frame" data-ov-slide-frame>
                    <div class="office-viewer__slide-host" data-ov-slide-host></div>
                    <div class="office-viewer__slide-overlay" data-ov-slide-overlay title="点击幻灯片上的文本框或图表可直接向 Unico 提问"></div>
                </div>
            </div>
            <div class="office-viewer__filmstrip" data-ov-filmstrip role="tablist" aria-label="幻灯片页码">
                ${Array.from({ length: totalSlides }, (_, idx) => `
                    <button type="button" class="office-viewer__page-pill ${idx === currentIndex ? 'is-active' : ''}" data-ov-jump="${idx}" role="tab" aria-selected="${idx === currentIndex ? 'true' : 'false'}">${idx + 1}</button>
                `).join('')}
            </div>
        </div>
    `;

    const viewportEl = container.querySelector('[data-ov-viewport]');
    const frameEl = container.querySelector('[data-ov-slide-frame]');
    const hostEl = container.querySelector('[data-ov-slide-host]');
    const overlayEl = container.querySelector('[data-ov-slide-overlay]');
    const counterEl = container.querySelector('[data-ov-counter]');
    const prevBtn = container.querySelector('[data-ov-prev]');
    const nextBtn = container.querySelector('[data-ov-next]');
    const selectionBarEl = container.querySelector('[data-ov-selection-bar]');
    const selectionLabelEl = container.querySelector('[data-ov-selection-label]');
    const filmstripEl = container.querySelector('[data-ov-filmstrip]');

    function updateSlideScale() {
        if (!viewportEl || !frameEl) return;
        const availW = Math.max(240, viewportEl.clientWidth - 20);
        const fitScale = availW / slideWidth;
        const finalScale = Math.max(0.2, Math.min(2.4, fitScale * zoomFactor));
        frameEl.style.width = `${Math.round(slideWidth * finalScale)}px`;
        frameEl.style.height = `${Math.round(slideHeight * finalScale)}px`;
        if (hostEl) {
            hostEl.style.width = `${slideWidth}px`;
            hostEl.style.height = `${slideHeight}px`;
            hostEl.style.transform = `scale(${finalScale})`;
        }
    }

    function renderSelectionBar() {
        if (!selectionBarEl || !selectionLabelEl) return;
        if (!selectedElement) {
            selectionBarEl.classList.add('hidden');
            return;
        }
        const preview = selectedElement.text
            ? selectedElement.text.replace(/\s+/g, ' ').slice(0, 64)
            : `${selectedElement.kind === 'picture' ? '图片元素' : '幻灯片元素'}（${selectedElement.name}）`;
        selectionLabelEl.textContent = `第 ${currentIndex + 1} 页 · ${preview}${selectedElement.text && selectedElement.text.length > 64 ? '…' : ''}`;
        selectionBarEl.classList.remove('hidden');
    }

    function renderElementOverlays() {
        if (!overlayEl) return;
        overlayEl.innerHTML = currentElements.map((el, idx) => {
            const leftPct = Math.max(0, Math.min(100, (el.x / slideWidth) * 100));
            const topPct = Math.max(0, Math.min(100, (el.y / slideHeight) * 100));
            const widthPct = Math.max(2, Math.min(100 - leftPct, (el.w / slideWidth) * 100));
            const heightPct = Math.max(2, Math.min(100 - topPct, (el.h / slideHeight) * 100));
            const isSel = selectedElement && selectedElement.id === el.id;
            return `<button type="button" class="office-viewer__el-hit ${isSel ? 'is-selected' : ''}" data-ov-el-idx="${idx}" style="left:${leftPct}%;top:${topPct}%;width:${widthPct}%;height:${heightPct}%;" title="${escapeHtml((el.text || el.name || '点击提问').slice(0, 80))}" aria-label="选中幻灯片元素"></button>`;
        }).join('');
    }

    function renderCurrentSlide() {
        if (disposed || !hostEl) return;
        if (activeSlideHandle) {
            try {
                activeSlideHandle.dispose?.();
            } catch (_err) {
                // Ignore upstream dispose errors.
            }
            activeSlideHandle = null;
        }
        hostEl.innerHTML = '';
        selectedElement = null;
        renderSelectionBar();

        const slide = presentation.slides[currentIndex];
        currentElements = extractSlideElements(presentation, slide, pptxMod);
        activeSlideHandle = pptxMod.renderSlide(presentation, slide, {
            onNavigate(target) {
                if (typeof target?.slideIndex === 'number' && target.slideIndex >= 0 && target.slideIndex < totalSlides) {
                    currentIndex = target.slideIndex;
                    renderCurrentSlide();
                } else if (target?.url && /^https?:\/\//i.test(target.url)) {
                    windowObj?.chatAPI?.sendOpenExternalLink?.(target.url);
                }
            },
        });
        hostEl.appendChild(activeSlideHandle.element);
        updateSlideScale();
        renderElementOverlays();

        if (counterEl) counterEl.textContent = `${currentIndex + 1} / ${totalSlides}`;
        if (prevBtn) prevBtn.disabled = currentIndex <= 0;
        if (nextBtn) nextBtn.disabled = currentIndex >= totalSlides - 1;
        filmstripEl?.querySelectorAll('[data-ov-jump]').forEach((btn) => {
            const active = Number(btn.dataset.ovJump) === currentIndex;
            btn.classList.toggle('is-active', active);
            btn.setAttribute('aria-selected', active ? 'true' : 'false');
        });
        onPageChange?.(currentIndex + 1);
    }

    function currentSlideSummaryText() {
        const joined = currentElements
            .map((e) => e.text)
            .filter(Boolean)
            .join('\n')
            .trim();
        return joined.slice(0, 900);
    }

    prevBtn?.addEventListener('click', () => {
        if (currentIndex > 0) {
            currentIndex -= 1;
            renderCurrentSlide();
        }
    });
    nextBtn?.addEventListener('click', () => {
        if (currentIndex < totalSlides - 1) {
            currentIndex += 1;
            renderCurrentSlide();
        }
    });
    container.querySelector('[data-ov-zoom-out]')?.addEventListener('click', () => {
        zoomFactor = Math.max(0.6, Number((zoomFactor - 0.15).toFixed(2)));
        updateSlideScale();
    });
    container.querySelector('[data-ov-zoom-in]')?.addEventListener('click', () => {
        zoomFactor = Math.min(2.0, Number((zoomFactor + 0.15).toFixed(2)));
        updateSlideScale();
    });
    container.querySelector('[data-ov-zoom-reset]')?.addEventListener('click', () => {
        zoomFactor = 1;
        updateSlideScale();
    });
    container.querySelector('[data-ov-ask-slide]')?.addEventListener('click', () => {
        const text = currentSlideSummaryText();
        const prompt = text
            ? `请结合课件《${documentName}》第 ${currentIndex + 1} 页内容，帮我讲透核心知识点与易错点：\n\n${text}`
            : `请结合课件《${documentName}》第 ${currentIndex + 1} 页，帮我梳理解读本页重点。`;
        if (typeof onAskUnico === 'function') {
            onAskUnico(prompt);
        } else {
            onInjectSelection?.({
                documentId,
                documentName,
                pageNumber: currentIndex + 1,
                selectionText: text || `第 ${currentIndex + 1} 页`,
                snippet: (text || `第 ${currentIndex + 1} 页`).slice(0, 180),
            });
        }
    });
    overlayEl?.addEventListener('click', (event) => {
        const hit = event.target?.closest?.('[data-ov-el-idx]');
        if (!hit) {
            selectedElement = null;
            renderSelectionBar();
            renderElementOverlays();
            return;
        }
        const idx = Number(hit.dataset.ovElIdx);
        selectedElement = currentElements[idx] || null;
        renderSelectionBar();
        renderElementOverlays();
    });
    container.querySelector('[data-ov-ask-el]')?.addEventListener('click', () => {
        if (!selectedElement) return;
        const snippet = selectedElement.text || `第 ${currentIndex + 1} 页中的「${selectedElement.name}」`;
        const prompt = `我在看课件《${documentName}》第 ${currentIndex + 1} 页，请帮我通俗讲懂选中这一块的内容，并举个常考例题：\n\n「${snippet.slice(0, 600)}」`;
        if (typeof onAskUnico === 'function') {
            onAskUnico(prompt);
        } else {
            onInjectSelection?.({
                documentId,
                documentName,
                pageNumber: currentIndex + 1,
                selectionText: snippet,
                snippet: snippet.slice(0, 180),
            });
        }
    });
    container.querySelector('[data-ov-inject-el]')?.addEventListener('click', () => {
        if (!selectedElement) return;
        const snippet = selectedElement.text || `第 ${currentIndex + 1} 页 · ${selectedElement.name}`;
        onInjectSelection?.({
            documentId,
            documentName,
            pageNumber: currentIndex + 1,
            selectionText: snippet,
            snippet: snippet.slice(0, 180),
        });
    });
    container.querySelector('[data-ov-clear-el]')?.addEventListener('click', () => {
        selectedElement = null;
        renderSelectionBar();
        renderElementOverlays();
    });
    container.querySelector('[data-ov-copy-el]')?.addEventListener('click', async () => {
        if (!selectedElement?.text) return;
        try {
            await windowObj?.navigator?.clipboard?.writeText?.(selectedElement.text);
        } catch (_err) {
            // Best-effort clipboard copy
        }
    });
    // ZCode presentationPdfPrintExport-inspired all-slides printable PDF export with CJK font fallback
    const exportPdfBtn = container.querySelector('[data-ov-export-pdf]');
    if (exportPdfBtn && typeof windowObj?.chatAPI?.dshExportPrintableDocument !== 'function') {
        exportPdfBtn.classList.add('hidden');
    }
    exportPdfBtn?.addEventListener('click', async () => {
        if (typeof windowObj?.chatAPI?.dshExportPrintableDocument !== 'function') return;
        const originalLabel = exportPdfBtn.textContent;
        exportPdfBtn.disabled = true;
        exportPdfBtn.textContent = '导出中…';
        try {
            const pageBlocks = [];
            for (let idx = 0; idx < totalSlides; idx += 1) {
                const s = presentation.slides[idx];
                const rendered = pptxMod.renderSlide(presentation, s);
                try {
                    const elHtml = rendered?.element?.outerHTML || '';
                    pageBlocks.push(`<section class="pptx-print-page">${elHtml}</section>`);
                } finally {
                    try { rendered?.dispose?.(); } catch (_err) { /* ignore */ }
                }
            }
            const safeDocTitle = String(documentName || '课件').replace(/\.pptx$/i, '');
            const printHtml = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8" />
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data: blob:;" />
<title>${escapeHtml(safeDocTitle)}</title>
<style>
  @page { size: ${slideWidth}px ${slideHeight}px; margin: 0; }
  * { box-sizing: border-box; font-family: "Microsoft YaHei", "Hiragino Sans GB", "Noto Sans CJK SC", "Segoe UI", Arial, sans-serif !important; }
  html, body { margin: 0; padding: 0; background: #ffffff; }
  .pptx-print-page {
    position: relative;
    width: ${slideWidth}px;
    height: ${slideHeight}px;
    overflow: hidden;
    page-break-after: always;
    break-after: page;
    background: #ffffff;
  }
  .pptx-print-page:last-child { page-break-after: auto; break-after: auto; }
</style>
</head>
<body>${pageBlocks.join('\n')}</body>
</html>`;
            await windowObj.chatAPI.dshExportPrintableDocument({
                title: '导出 PPTX 为 PDF 讲义',
                suggestedName: `${safeDocTitle}-课件讲义`,
                html: printHtml,
                landscape: slideWidth >= slideHeight,
                preferCSSPageSize: true,
            });
        } catch (err) {
            console.error('[OfficeVisualViewer] PPTX PDF export failed:', err);
        } finally {
            exportPdfBtn.disabled = false;
            exportPdfBtn.textContent = originalLabel;
        }
    });
    filmstripEl?.addEventListener('click', (event) => {
        const pill = event.target?.closest?.('[data-ov-jump]');
        if (!pill) return;
        const targetIdx = Number(pill.dataset.ovJump);
        if (Number.isInteger(targetIdx) && targetIdx >= 0 && targetIdx < totalSlides && targetIdx !== currentIndex) {
            currentIndex = targetIdx;
            renderCurrentSlide();
        }
    });

    const resizeObserver = typeof ResizeObserver === 'function'
        ? new ResizeObserver(() => updateSlideScale())
        : null;
    if (resizeObserver && viewportEl) resizeObserver.observe(viewportEl);
    const uninstallLinks = installLinkSafety(hostEl, windowObj);

    renderCurrentSlide();

    return {
        kind: 'pptx',
        jumpToPage(pageNumber) {
            const idx = Math.max(0, Math.min(totalSlides - 1, Number(pageNumber || 1) - 1));
            if (idx !== currentIndex) {
                currentIndex = idx;
                renderCurrentSlide();
            }
        },
        dispose() {
            disposed = true;
            resizeObserver?.disconnect();
            uninstallLinks();
            if (activeSlideHandle) {
                try {
                    activeSlideHandle.dispose?.();
                } catch (_err) {
                    // Ignore dispose errors.
                }
                activeSlideHandle = null;
            }
        },
    };
}

/**
 * 2. DOCX Visual Viewer (ZCode `docx-preview` configuration + responsive page scaling).
 */
async function mountDocxVisualView({
    container,
    arrayBuffer,
    documentId,
    documentName,
    onAskUnico,
    onInjectSelection,
    windowObj = getDefaultWindow(),
}) {
    const docxMod = await loadDocxPreview();
    let zoomFactor = 1;
    let selectedText = '';

    container.innerHTML = `
        <div class="office-viewer office-viewer--docx">
            <div class="office-viewer__toolbar">
                <span class="office-viewer__hint">Word 原版排版 · 划选段落可追问</span>
                <div class="office-viewer__actions">
                    <button type="button" class="office-viewer__btn" data-ov-zoom-out title="缩小" aria-label="缩小">−</button>
                    <button type="button" class="office-viewer__btn office-viewer__btn--text" data-ov-zoom-reset title="适应宽度">适应</button>
                    <button type="button" class="office-viewer__btn" data-ov-zoom-in title="放大" aria-label="放大">+</button>
                    <button type="button" class="office-viewer__btn office-viewer__btn--primary" data-ov-ask-doc>梳理重点</button>
                </div>
            </div>
            <div class="office-viewer__selection-bar hidden" data-ov-selection-bar>
                <span class="office-viewer__selection-label" data-ov-selection-label></span>
                <div class="office-viewer__selection-btns">
                    <button type="button" class="office-viewer__btn office-viewer__btn--primary" data-ov-ask-sel>问 Unico</button>
                    <button type="button" class="office-viewer__btn office-viewer__btn--text" data-ov-inject-sel>引用到对话</button>
                    <button type="button" class="office-viewer__btn" data-ov-clear-sel title="取消选中" aria-label="取消选中">×</button>
                </div>
            </div>
            <div class="office-viewer__viewport office-viewer__viewport--scroll" data-ov-viewport>
                <div class="office-viewer__docx-scaler" data-ov-scaler>
                    <div class="office-viewer__docx-host" data-ov-docx-host></div>
                </div>
            </div>
        </div>
    `;

    const viewportEl = container.querySelector('[data-ov-viewport]');
    const scalerEl = container.querySelector('[data-ov-scaler]');
    const hostEl = container.querySelector('[data-ov-docx-host]');
    const selectionBarEl = container.querySelector('[data-ov-selection-bar]');
    const selectionLabelEl = container.querySelector('[data-ov-selection-label]');

    function syncDocxSelectionBar() {
        if (!selectionBarEl || !selectionLabelEl) return;
        if (!selectedText) {
            selectionBarEl.classList.add('hidden');
            return;
        }
        const preview = selectedText.slice(0, 64);
        selectionLabelEl.textContent = `已选：${preview}${selectedText.length > 64 ? '…' : ''}`;
        selectionBarEl.classList.remove('hidden');
    }

    // Exact battle-tested ZCode docx-preview options (preserves OOXML sections & margins)
    await docxMod.renderAsync(arrayBuffer, hostEl, null, {
        breakPages: true,
        debug: false,
        experimental: true,
        ignoreFonts: false,
        ignoreHeight: false,
        ignoreLastRenderedPageBreak: true,
        ignoreWidth: false,
        inWrapper: true,
        renderAltChunks: false,
        renderChanges: false,
        renderComments: false,
        renderEndnotes: true,
        renderFooters: true,
        renderFootnotes: true,
        renderHeaders: true,
        useBase64URL: true,
    });

    function updateDocxScale() {
        if (!viewportEl || !scalerEl || !hostEl) return;
        const pageEl = hostEl.querySelector('section.docx, .docx-wrapper > section');
        const naturalW = Math.max(
            pageEl?.offsetWidth || 0,
            pageEl?.scrollWidth || 0,
            794,
        );
        hostEl.style.width = `${naturalW}px`;
        const naturalH = Math.max(hostEl.scrollHeight || 0, hostEl.offsetHeight || 0, 600);
        const availW = Math.max(220, viewportEl.clientWidth - 20);
        const baseScale = Math.min(1, availW / Math.max(1, naturalW));
        const finalScale = Math.max(0.22, Math.min(1.8, baseScale * zoomFactor));
        hostEl.style.transformOrigin = 'top left';
        hostEl.style.transform = `scale(${finalScale})`;
        scalerEl.style.width = `${Math.round(naturalW * finalScale)}px`;
        scalerEl.style.height = `${Math.round(naturalH * finalScale)}px`;
    }

    container.querySelector('[data-ov-zoom-out]')?.addEventListener('click', () => {
        zoomFactor = Math.max(0.6, Number((zoomFactor - 0.15).toFixed(2)));
        updateDocxScale();
    });
    container.querySelector('[data-ov-zoom-in]')?.addEventListener('click', () => {
        zoomFactor = Math.min(1.8, Number((zoomFactor + 0.15).toFixed(2)));
        updateDocxScale();
    });
    container.querySelector('[data-ov-zoom-reset]')?.addEventListener('click', () => {
        zoomFactor = 1;
        updateDocxScale();
    });
    container.querySelector('[data-ov-ask-doc]')?.addEventListener('click', () => {
        if (typeof onAskUnico === 'function') {
            onAskUnico(`请结合讲义《${documentName}》的原版内容，帮我提炼核心知识框架和 3 道常考自测题。`);
        }
    });
    hostEl?.addEventListener('mouseup', () => {
        const sel = windowObj?.getSelection?.();
        const raw = sel && !sel.isCollapsed ? String(sel.toString() || '').replace(/\s+/g, ' ').trim() : '';
        selectedText = raw.length >= 2 ? raw.slice(0, 700) : '';
        syncDocxSelectionBar();
    });
    container.querySelector('[data-ov-ask-sel]')?.addEventListener('click', () => {
        if (!selectedText) return;
        const prompt = `我在看文档《${documentName}》，请结合原文帮我通俗讲清这一段并举一个易懂的例子：\n\n「${selectedText}」`;
        if (typeof onAskUnico === 'function') {
            onAskUnico(prompt);
        } else {
            onInjectSelection?.({
                documentId,
                documentName,
                selectionText: selectedText,
                snippet: selectedText.slice(0, 180),
            });
        }
    });
    container.querySelector('[data-ov-inject-sel]')?.addEventListener('click', () => {
        if (!selectedText) return;
        onInjectSelection?.({
            documentId,
            documentName,
            selectionText: selectedText,
            snippet: selectedText.slice(0, 180),
        });
    });
    container.querySelector('[data-ov-clear-sel]')?.addEventListener('click', () => {
        selectedText = '';
        syncDocxSelectionBar();
        try {
            windowObj?.getSelection?.()?.removeAllRanges?.();
        } catch (_err) {
            // Ignore selection clear errors.
        }
    });

    const resizeObserver = typeof ResizeObserver === 'function'
        ? new ResizeObserver(() => updateDocxScale())
        : null;
    if (resizeObserver && viewportEl) resizeObserver.observe(viewportEl);
    const uninstallLinks = installLinkSafety(hostEl, windowObj);

    updateDocxScale();

    return {
        kind: 'docx',
        jumpToPage() {},
        jumpToText(snippet) {
            const needle = String(snippet || '').replace(/\s+/g, ' ').trim().slice(0, 24).toLowerCase();
            if (!needle || !hostEl) return;
            const blocks = hostEl.querySelectorAll('p, h1, h2, h3, h4, td, li');
            for (const block of blocks) {
                const txt = String(block.textContent || '').replace(/\s+/g, ' ').toLowerCase();
                if (txt.includes(needle)) {
                    block.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
                    break;
                }
            }
        },
        dispose() {
            resizeObserver?.disconnect();
            uninstallLinks();
        },
    };
}

/**
 * 3. PDF Visual Viewer (ZCode `pdfjs-dist` with CJK CMaps + HiDPI canvas + page jumps).
 */
async function mountPdfVisualView({
    container,
    arrayBuffer,
    documentName,
    initialPage = 1,
    onAskUnico,
    onPageChange,
    windowObj = getDefaultWindow(),
}) {
    const pdfjs = await loadPdfJs();
    const loadingTask = pdfjs.getDocument({
        data: new Uint8Array(arrayBuffer),
        cMapUrl: vendorUrl('pdfjs/cmaps/'),
        cMapPacked: true,
        standardFontDataUrl: vendorUrl('pdfjs/standard_fonts/'),
    });
    const pdfDoc = await loadingTask.promise;
    const totalPages = pdfDoc.numPages || 1;
    let currentPage = Math.max(1, Math.min(totalPages, Number(initialPage || 1)));
    let zoomFactor = 1;
    let activeRenderTask = null;
    let disposed = false;

    container.innerHTML = `
        <div class="office-viewer office-viewer--pdf">
            <div class="office-viewer__toolbar">
                <div class="office-viewer__nav">
                    <button type="button" class="office-viewer__btn" data-ov-prev title="上一页" aria-label="上一页">‹</button>
                    <span class="office-viewer__counter" data-ov-counter>${currentPage} / ${totalPages}</span>
                    <button type="button" class="office-viewer__btn" data-ov-next title="下一页" aria-label="下一页">›</button>
                </div>
                <div class="office-viewer__actions">
                    <button type="button" class="office-viewer__btn" data-ov-zoom-out title="缩小" aria-label="缩小">−</button>
                    <button type="button" class="office-viewer__btn office-viewer__btn--text" data-ov-zoom-reset title="适应宽度">适应</button>
                    <button type="button" class="office-viewer__btn" data-ov-zoom-in title="放大" aria-label="放大">+</button>
                    <button type="button" class="office-viewer__btn office-viewer__btn--primary" data-ov-ask-page>讲透本页</button>
                </div>
            </div>
            <div class="office-viewer__viewport office-viewer__viewport--scroll" data-ov-viewport>
                <div class="office-viewer__pdf-page-wrap">
                    <canvas class="office-viewer__pdf-canvas" data-ov-canvas></canvas>
                </div>
            </div>
        </div>
    `;

    const viewportEl = container.querySelector('[data-ov-viewport]');
    const canvas = container.querySelector('[data-ov-canvas]');
    const counterEl = container.querySelector('[data-ov-counter]');
    const prevBtn = container.querySelector('[data-ov-prev]');
    const nextBtn = container.querySelector('[data-ov-next]');

    async function renderPage() {
        if (disposed || !canvas || !viewportEl) return;
        if (activeRenderTask) {
            try {
                activeRenderTask.cancel();
            } catch (_err) {
                // Ignore cancel errors.
            }
            activeRenderTask = null;
        }
        const page = await pdfDoc.getPage(currentPage);
        if (disposed) return;

        const baseVp = page.getViewport({ scale: 1 });
        const availW = Math.max(240, viewportEl.clientWidth - 24);
        const cssScale = Math.max(0.35, Math.min(2.5, (availW / baseVp.width) * zoomFactor));
        const dpr = Math.min(2, Number(windowObj?.devicePixelRatio || 1));
        const cssVp = page.getViewport({ scale: cssScale });
        const renderVp = page.getViewport({ scale: cssScale * dpr });

        canvas.width = Math.ceil(renderVp.width);
        canvas.height = Math.ceil(renderVp.height);
        canvas.style.width = `${Math.round(cssVp.width)}px`;
        canvas.style.height = `${Math.round(cssVp.height)}px`;

        const ctx = canvas.getContext('2d');
        activeRenderTask = page.render({ canvasContext: ctx, viewport: renderVp });
        try {
            await activeRenderTask.promise;
        } catch (err) {
            if (err?.name !== 'RenderingCancelledException') throw err;
        }

        if (counterEl) counterEl.textContent = `${currentPage} / ${totalPages}`;
        if (prevBtn) prevBtn.disabled = currentPage <= 1;
        if (nextBtn) nextBtn.disabled = currentPage >= totalPages;
        onPageChange?.(currentPage);
    }

    prevBtn?.addEventListener('click', () => {
        if (currentPage > 1) {
            currentPage -= 1;
            void renderPage();
        }
    });
    nextBtn?.addEventListener('click', () => {
        if (currentPage < totalPages) {
            currentPage += 1;
            void renderPage();
        }
    });
    container.querySelector('[data-ov-zoom-out]')?.addEventListener('click', () => {
        zoomFactor = Math.max(0.6, Number((zoomFactor - 0.15).toFixed(2)));
        void renderPage();
    });
    container.querySelector('[data-ov-zoom-in]')?.addEventListener('click', () => {
        zoomFactor = Math.min(2.2, Number((zoomFactor + 0.15).toFixed(2)));
        void renderPage();
    });
    container.querySelector('[data-ov-zoom-reset]')?.addEventListener('click', () => {
        zoomFactor = 1;
        void renderPage();
    });
    container.querySelector('[data-ov-ask-page]')?.addEventListener('click', async () => {
        try {
            const page = await pdfDoc.getPage(currentPage);
            const content = await page.getTextContent();
            const text = (content.items || []).map((item) => item.str || '').join(' ').replace(/\s+/g, ' ').trim();
            const prompt = text
                ? `请结合 PDF《${documentName}》第 ${currentPage} 页的内容，帮我讲解这一页的核心概念与易错点：\n\n${text.slice(0, 750)}`
                : `请结合 PDF《${documentName}》第 ${currentPage} 页，帮我解读这一页的重点。`;
            onAskUnico?.(prompt);
        } catch (_err) {
            onAskUnico?.(`请结合 PDF《${documentName}》第 ${currentPage} 页帮我讲解重点。`);
        }
    });

    let resizeTimer = null;
    const resizeObserver = typeof ResizeObserver === 'function'
        ? new ResizeObserver(() => {
            clearTimeout(resizeTimer);
            resizeTimer = setTimeout(() => {
                if (!disposed) void renderPage();
            }, 90);
        })
        : null;
    if (resizeObserver && viewportEl) resizeObserver.observe(viewportEl);

    await renderPage();

    return {
        kind: 'pdf',
        jumpToPage(pageNumber) {
            const target = Math.max(1, Math.min(totalPages, Number(pageNumber || 1)));
            if (target !== currentPage) {
                currentPage = target;
                void renderPage();
            }
        },
        dispose() {
            disposed = true;
            clearTimeout(resizeTimer);
            resizeObserver?.disconnect();
            if (activeRenderTask) {
                try {
                    activeRenderTask.cancel();
                } catch (_err) {
                    // Ignore cancel errors.
                }
            }
            void pdfDoc.destroy?.();
        },
    };
}

/**
 * 4. XLSX Multi-Sheet Visual Viewer (ZCode-style Sheet tablist + clean tabular grid).
 */
async function mountXlsxVisualView({
    container,
    arrayBuffer,
    documentName,
    onAskUnico,
}) {
    const XLSX = await loadXlsx();
    const workbook = XLSX.read(arrayBuffer, { type: 'array' });
    const sheetNames = Array.isArray(workbook?.SheetNames) ? workbook.SheetNames : [];
    if (!sheetNames.length) {
        throw new Error('这份表格文件不包含任何工作表。');
    }

    let activeIdx = 0;
    const MAX_PREVIEW_ROWS = 400;

    function getSheetMatrix(index) {
        const sheetName = sheetNames[index];
        const sheet = workbook.Sheets[sheetName];
        const raw = sheet ? XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' }) : [];
        return {
            sheetName,
            totalRows: raw.length,
            rows: raw.slice(0, MAX_PREVIEW_ROWS),
        };
    }

    function renderSheet() {
        const { sheetName, totalRows, rows } = getSheetMatrix(activeIdx);
        const colCount = rows.reduce((max, r) => Math.max(max, Array.isArray(r) ? r.length : 0), 0);
        const headerRow = rows[0] || [];
        const bodyRows = rows.slice(1);

        const tabsMarkup = sheetNames.length > 1
            ? `<div class="office-viewer__sheet-tabs" role="tablist" aria-label="工作表切换">
                ${sheetNames.map((name, i) => `
                    <button type="button" role="tab" class="office-viewer__sheet-tab ${i === activeIdx ? 'is-active' : ''}" aria-selected="${i === activeIdx ? 'true' : 'false'}" data-ov-sheet="${i}">${escapeHtml(name)}</button>
                `).join('')}
            </div>`
            : '';

        const tableMarkup = colCount === 0
            ? '<div class="office-viewer__empty">当前工作表暂无数据。</div>'
            : `
                <table class="office-viewer__xlsx-table">
                    <thead>
                        <tr>
                            <th class="office-viewer__xlsx-rownum">#</th>
                            ${Array.from({ length: colCount }, (_, c) => `<th>${escapeHtml(String(headerRow[c] ?? `列 ${c + 1}`))}</th>`).join('')}
                        </tr>
                    </thead>
                    <tbody>
                        ${bodyRows.map((row, rIdx) => `
                            <tr>
                                <td class="office-viewer__xlsx-rownum">${rIdx + 2}</td>
                                ${Array.from({ length: colCount }, (_, c) => `<td>${escapeHtml(String(row?.[c] ?? ''))}</td>`).join('')}
                            </tr>
                        `).join('')}
                    </tbody>
                </table>
                ${totalRows > MAX_PREVIEW_ROWS ? `<div class="office-viewer__footnote">为保持流畅仅预览前 ${MAX_PREVIEW_ROWS} 行（共 ${totalRows} 行）。</div>` : ''}
            `;

        container.innerHTML = `
            <div class="office-viewer office-viewer--xlsx">
                <div class="office-viewer__toolbar">
                    <span class="office-viewer__counter">${escapeHtml(sheetName)} · ${totalRows} 行 × ${colCount} 列</span>
                    <div class="office-viewer__actions">
                        <button type="button" class="office-viewer__btn office-viewer__btn--primary" data-ov-ask-sheet>分析此表</button>
                    </div>
                </div>
                ${tabsMarkup}
                <div class="office-viewer__viewport office-viewer__viewport--scroll office-viewer__viewport--table">
                    ${tableMarkup}
                </div>
            </div>
        `;

        container.querySelectorAll('[data-ov-sheet]').forEach((tabBtn) => {
            tabBtn.addEventListener('click', () => {
                activeIdx = Number(tabBtn.dataset.ovSheet) || 0;
                renderSheet();
            });
            tabBtn.addEventListener('keydown', (e) => {
                if (e.key === 'ArrowRight') {
                    e.preventDefault();
                    activeIdx = (activeIdx + 1) % sheetNames.length;
                    renderSheet();
                } else if (e.key === 'ArrowLeft') {
                    e.preventDefault();
                    activeIdx = (activeIdx - 1 + sheetNames.length) % sheetNames.length;
                    renderSheet();
                }
            });
        });

        container.querySelector('[data-ov-ask-sheet]')?.addEventListener('click', () => {
            const sample = rows.slice(0, 12).map((r) => (Array.isArray(r) ? r.join(' | ') : '')).join('\n');
            onAskUnico?.(`请结合表格《${documentName}》工作表「${sheetName}」的数据，帮我总结规律、指出异常值或关键结论：\n\n${sample.slice(0, 800)}`);
        });
    }

    renderSheet();

    return {
        kind: 'xlsx',
        jumpToPage() {},
        dispose() {},
    };
}

/**
 * Main entrypoint: mounts the matching pure-JS visual Office/PDF viewer into `container`.
 */
export async function mountOfficeVisualViewer({
    kind,
    container,
    bytes,
    documentId,
    documentName,
    initialPage = 1,
    onAskUnico,
    onInjectSelection,
    onPageChange,
    windowObj = getDefaultWindow(),
}) {
    const arrayBuffer = toArrayBuffer(bytes);
    if (!arrayBuffer || arrayBuffer.byteLength === 0) {
        throw new Error('未能读取文档二进制内容。');
    }

    if (kind === 'pptx') {
        return mountPptxVisualView({
            container,
            arrayBuffer,
            documentId,
            documentName,
            initialPage,
            onAskUnico,
            onInjectSelection,
            onPageChange,
            windowObj,
        });
    }
    if (kind === 'docx') {
        return mountDocxVisualView({
            container,
            arrayBuffer,
            documentId,
            documentName,
            onAskUnico,
            onInjectSelection,
            windowObj,
        });
    }
    if (kind === 'pdf') {
        return mountPdfVisualView({
            container,
            arrayBuffer,
            documentName,
            initialPage,
            onAskUnico,
            onPageChange,
            windowObj,
        });
    }
    if (kind === 'xlsx') {
        return mountXlsxVisualView({
            container,
            arrayBuffer,
            documentName,
            onAskUnico,
        });
    }
    throw new Error(`不支持原版预览的文件类型：${kind}`);
}
