import {
    buildInstantSourceGuide,
    buildLevelRewriteRequest,
    buildReaderSelectionPayload,
    createInitialReaderState,
    detectVisualOfficeKind,
    getReaderLocatorLabel,
    getReaderNavigationTarget,
    resolveReaderInitialLocation,
    shouldRefreshReaderGuide,
} from './readerUtils.js';
import { mountOfficeVisualViewer } from './officeVisualViewer.js';
import { unicoArtHtml } from '../dom/unicoArt.js';

function escapeHtml(text) {
    return String(text || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function isMarkdownReaderDocument(reader = {}) {
    const name = String(reader.documentName || '').toLowerCase();
    const contentType = String(reader.contentType || '').toLowerCase();
    return name.endsWith('.md')
        || name.endsWith('.markdown')
        || contentType.includes('markdown')
        || contentType === 'text/markdown';
}

function renderReaderMarkdown(markdown, renderMarkdownToSafeHtml, getMarkedInstance) {
    return renderMarkdownToSafeHtml(
        markdown,
        getMarkedInstance() || {
            parse(value) {
                return `<pre>${escapeHtml(value)}</pre>`;
            },
        },
    );
}

function renderReaderImagePreviewMarkup(reader = {}) {
    const imagePreviewUrl = String(reader.imagePreviewUrl || reader.view?.imagePreviewUrl || '').trim();
    if (!imagePreviewUrl) {
        return '';
    }

    return `
        <figure class="reader-image-preview">
            <img
                src="${escapeHtml(imagePreviewUrl)}"
                alt="${escapeHtml(reader.documentName || '图片预览')}"
                loading="lazy"
                data-reader-image-preview
            />
        </figure>
    `;
}

function splitDocumentNameForRename(name = '') {
    const documentName = String(name || '').trim();
    const dotIndex = documentName.lastIndexOf('.');
    if (dotIndex <= 0 || dotIndex === documentName.length - 1) {
        return {
            baseName: documentName,
            extension: '',
        };
    }

    return {
        baseName: documentName.slice(0, dotIndex),
        extension: documentName.slice(dotIndex),
    };
}

function enhanceReaderRenderedContent(container, windowObj) {
    if (!container || !windowObj?.renderMathInElement) {
        return;
    }

    try {
        windowObj.renderMathInElement(container, {
            delimiters: [
                { left: '$$', right: '$$', display: true },
                { left: '$', right: '$', display: false },
                { left: '\\(', right: '\\)', display: false },
                { left: '\\[', right: '\\]', display: true },
            ],
            throwOnError: false,
        });
    } catch (error) {
        console.error('Reader math rendering error:', error);
    }
}

function createReaderController(deps = {}) {
    const store = deps.store;
    const el = deps.el;
    const chatAPI = deps.chatAPI;
    const ui = deps.ui;
    const windowObj = deps.windowObj || window;
    const documentObj = deps.documentObj || document;
    const renderMarkdownToSafeHtml = deps.renderMarkdownToSafeHtml || ((value) => value);
    const getMarkedInstance = deps.getMarkedInstance || (() => null);
    const setLeftSidebarMode = deps.setLeftSidebarMode || (() => {});
    const setLeftReaderTab = deps.setLeftReaderTab || (() => {});
    const renderTopicKnowledgeBaseFiles = deps.renderTopicKnowledgeBaseFiles || (() => {});
    const syncKnowledgeBasePolling = deps.syncKnowledgeBasePolling || (() => {});
    const hideSourceFileTooltip = deps.hideSourceFileTooltip || (() => {});
    const onInjectSelection = deps.onInjectSelection || (() => {});
    const onAskUnico = deps.onAskUnico || null;
    const onPdfRegionAction = deps.onPdfRegionAction || null;
    const patchDocumentGuideStateInSource = deps.patchDocumentGuideStateInSource || (() => {});
    const patchDocumentNameInSource = deps.patchDocumentNameInSource || (() => {});
    const getLeftReaderActiveTab = deps.getLeftReaderActiveTab || (() => store.getState().layout.leftReaderActiveTab);
    const listenForKnowledgeBaseRefs = deps.listenForKnowledgeBaseRefs !== false;

    const scheduleFrame = typeof windowObj.requestAnimationFrame === 'function'
        ? windowObj.requestAnimationFrame.bind(windowObj)
        : (callback) => setTimeout(callback, 0);
    const selectionApi = typeof windowObj.getSelection === 'function'
        ? windowObj.getSelection.bind(windowObj)
        : () => null;
    const NodeCtor = windowObj.Node || globalThis.Node;
    let activeReaderTitleRename = null;
    let guideCollapsed = false;
    let readerSearchQuery = '';
    let readerSearchMatches = [];
    let readerSearchIndex = -1;
    let activeVisualHandle = null;
    let activeVisualDocId = null;
    let activeVisualMode = 'visual'; // 'visual' | 'text'
    let visualMountToken = 0;
    let pendingVisualJumpPage = null;

    function disposeActiveVisualViewer() {
        visualMountToken += 1;
        pendingVisualJumpPage = null;
        if (activeVisualHandle) {
            try {
                activeVisualHandle.dispose?.();
            } catch (_err) {
                // Ignore viewer cleanup errors.
            }
            activeVisualHandle = null;
        }
        activeVisualDocId = null;
    }

    function getActiveVisualKind(reader = state.reader) {
        return detectVisualOfficeKind(reader);
    }

    function supportsVisualPreview(reader = state.reader) {
        return Boolean(
            reader?.documentId
            && getActiveVisualKind(reader)
            && typeof chatAPI?.getKnowledgeBaseDocumentBinary === 'function'
        );
    }

    function buildVisualModeSwitchHtml(visualKind, mode) {
        const formatLabels = {
            pptx: 'PPTX 幻灯片',
            docx: 'Word 原版',
            pdf: 'PDF 原版',
            xlsx: 'Excel 表格',
        };
        const visualLabel = formatLabels[visualKind] || '原版预览';
        return `
            <div class="reader-view-mode-bar" role="tablist" aria-label="文档阅读模式">
                <button type="button" role="tab" class="reader-view-mode-bar__btn ${mode === 'visual' ? 'is-active' : ''}" aria-selected="${mode === 'visual' ? 'true' : 'false'}" data-reader-view-mode="visual">${escapeHtml(visualLabel)}</button>
                <button type="button" role="tab" class="reader-view-mode-bar__btn ${mode === 'text' ? 'is-active' : ''}" aria-selected="${mode === 'text' ? 'true' : 'false'}" data-reader-view-mode="text">纯文本 / 检索分段</button>
            </div>
        `;
    }

    function bindVisualModeSwitchEvents() {
        el.readerContent?.querySelectorAll?.('[data-reader-view-mode]')?.forEach((btn) => {
            btn.addEventListener('click', () => {
                const nextMode = btn.dataset.readerViewMode === 'text' ? 'text' : 'visual';
                if (nextMode === activeVisualMode) {
                    return;
                }
                if (nextMode === 'text') {
                    disposeActiveVisualViewer();
                }
                activeVisualMode = nextMode;
                renderReaderPanel();
            });
        });
    }

    async function mountActiveVisualViewer(reader, visualKind, stageEl) {
        const mountToken = ++visualMountToken;
        const docId = reader.documentId;
        activeVisualDocId = docId;

        try {
            const binaryRes = await chatAPI.getKnowledgeBaseDocumentBinary(docId);
            if (mountToken !== visualMountToken) {
                return;
            }
            if (!binaryRes?.success || !binaryRes?.bytes) {
                throw new Error(binaryRes?.error || '无法读取原始文档内容。');
            }
            const handle = await mountOfficeVisualViewer({
                kind: visualKind,
                container: stageEl,
                bytes: binaryRes.bytes,
                documentId: docId,
                documentName: reader.documentName || '未命名文档',
                initialPage: pendingVisualJumpPage || reader.activePageNumber || 1,
                onAskUnico,
                onPdfRegionAction,
                onInjectSelection: (payload) => {
                    onInjectSelection({
                        ...payload,
                        contentType: reader.contentType,
                        sourceType: 'reader-selection',
                    });
                    ui?.showToastNotification?.('已将选中内容引用到当前对话。', 'success');
                },
                onPageChange: (pageNumber) => {
                    if (state.reader.documentId !== docId) {
                        return;
                    }
                    state.reader.activePageNumber = pageNumber;
                    if (el.readerLocationBadge) {
                        el.readerLocationBadge.textContent = getReaderLocatorLabel({
                            pageNumber,
                            paragraphIndex: state.reader.activeParagraphIndex,
                            sectionTitle: state.reader.activeSectionTitle,
                        });
                    }
                },
                windowObj,
            });
            if (mountToken !== visualMountToken) {
                handle?.dispose?.();
                return;
            }
            activeVisualHandle = handle;
            if (pendingVisualJumpPage) {
                const targetPage = pendingVisualJumpPage;
                pendingVisualJumpPage = null;
                handle?.jumpToPage?.(targetPage);
            }
        } catch (error) {
            if (mountToken !== visualMountToken) {
                return;
            }
            activeVisualHandle = null;
            stageEl.innerHTML = `
                <div class="office-viewer__error">
                    <strong>原版预览暂不可用</strong>
                    <span>${escapeHtml(error?.message || '原始文件缺失或格式解析失败，可先阅读纯文本分段。')}</span>
                    <button type="button" class="office-viewer__btn office-viewer__btn--primary" data-ov-fallback-text>切换到纯文本阅读</button>
                </div>
            `;
            stageEl.querySelector('[data-ov-fallback-text]')?.addEventListener('click', () => {
                disposeActiveVisualViewer();
                activeVisualMode = 'text';
                renderReaderPanel();
            });
        }
    }

    function syncReaderSearchUi() {
        const countEl = documentObj?.getElementById?.('workspaceReaderSearchCount');
        const prevBtn = documentObj?.getElementById?.('workspaceReaderSearchPrevBtn');
        const nextBtn = documentObj?.getElementById?.('workspaceReaderSearchNextBtn');
        const hasQuery = Boolean(String(readerSearchQuery || '').trim());
        if (countEl) {
            countEl.textContent = hasQuery
                ? (readerSearchMatches.length > 0 ? `${readerSearchIndex + 1}/${readerSearchMatches.length}` : '0')
                : '';
            countEl.classList.toggle('hidden', !hasQuery);
        }
        const showNav = hasQuery && readerSearchMatches.length > 1;
        prevBtn?.classList.toggle('hidden', !showNav);
        nextBtn?.classList.toggle('hidden', !showNav);
    }

    function applyReaderContentSearch(query, jumpDelta = 0) {
        readerSearchQuery = String(query || '');
        const needle = readerSearchQuery.trim().toLowerCase();
        if (needle && supportsVisualPreview(state.reader) && activeVisualMode === 'visual') {
            disposeActiveVisualViewer();
            activeVisualMode = 'text';
            renderReaderPanel();
        }
        if (!el.readerContent) {
            readerSearchMatches = [];
            readerSearchIndex = -1;
            syncReaderSearchUi();
            return;
        }
        const blocks = Array.from(el.readerContent.querySelectorAll('.reader-paragraph, .reader-markdown-doc p, .reader-markdown-doc li, .reader-markdown-doc h1, .reader-markdown-doc h2, .reader-markdown-doc h3, .reader-markdown-doc blockquote'));
        blocks.forEach((b) => {
            b.classList.remove('reader-paragraph--search-hit', 'reader-paragraph--search-active');
        });
        if (!needle) {
            readerSearchMatches = [];
            readerSearchIndex = -1;
            syncReaderSearchUi();
            return;
        }
        readerSearchMatches = blocks.filter((b) => String(b.textContent || '').toLowerCase().includes(needle));
        readerSearchMatches.forEach((b) => b.classList.add('reader-paragraph--search-hit'));
        if (readerSearchMatches.length > 0) {
            if (jumpDelta !== 0 && readerSearchIndex >= 0) {
                readerSearchIndex = (readerSearchIndex + jumpDelta + readerSearchMatches.length) % readerSearchMatches.length;
            } else {
                readerSearchIndex = 0;
            }
            const active = readerSearchMatches[readerSearchIndex];
            active?.classList.add('reader-paragraph--search-active');
            active?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
        } else {
            readerSearchIndex = -1;
        }
        syncReaderSearchUi();
    }

    function getReaderSlice() {
        return store.getState().reader;
    }

    function patchReader(patch) {
        return store.patchState('reader', (current, rootState) => ({
            ...current,
            ...(typeof patch === 'function' ? patch(current, rootState) : patch),
        }));
    }

    const readerProxy = new Proxy({}, {
        get(_target, prop) {
            return getReaderSlice()[prop];
        },
        set(_target, prop, value) {
            patchReader({
                [prop]: value,
            });
            return true;
        },
        ownKeys() {
            return Reflect.ownKeys(getReaderSlice());
        },
        getOwnPropertyDescriptor(_target, prop) {
            return {
                configurable: true,
                enumerable: true,
                writable: true,
                value: getReaderSlice()[prop],
            };
        },
    });

    const state = {};
    Object.defineProperties(state, {
        reader: {
            get: () => readerProxy,
            set: (value) => patchReader(value),
        },
        leftReaderActiveTab: {
            get: () => getLeftReaderActiveTab(),
        },
    });

    function resetReaderState() {
        disposeActiveVisualViewer();
        activeVisualMode = 'visual';
        state.reader = createInitialReaderState();
    }

    function clearPendingSelection() {
        state.reader.pendingSelection = null;
        renderReaderPanel();
    }

    function patchDocumentGuideState(documentId, patch = {}) {
        patchDocumentGuideStateInSource(documentId, patch);
    }

    function bindReaderImagePreviewFallback() {
        const image = el.readerContent?.querySelector?.('[data-reader-image-preview]');
        if (!image) {
            return;
        }
        image.addEventListener('error', () => {
            image.closest('.reader-image-preview')?.remove();
        }, { once: true });
    }

    function mergeActiveDocumentIntoReader(documentItem = {}) {
        if (!documentItem || documentItem.id !== state.reader.documentId) {
            return false;
        }

        state.reader = {
            ...state.reader,
            status: documentItem.status || state.reader.status,
            isIndexed: documentItem.status === 'done',
            documentName: documentItem.name || state.reader.documentName,
            contentType: documentItem.contentType || state.reader.contentType,
            guideStatus: documentItem.guideStatus || state.reader.guideStatus || 'idle',
            guideMarkdown: documentItem.guideMarkdown || '',
            guideGeneratedAt: documentItem.guideGeneratedAt || null,
            guideError: documentItem.guideError || null,
        };
        return true;
    }

    function renderReaderPanel() {
        if (!el.readerContent || !el.readerGuideContent) {
            return;
        }

        const reader = state.reader;
        const guideStatusLabels = {
            idle: '指南未生成',
            pending: '指南排队中',
            processing: '指南生成中',
            done: '指南已生成',
            failed: '指南生成失败',
        };

        if (el.readerDocumentTitle && !activeReaderTitleRename) {
            el.readerDocumentTitle.textContent = reader.documentName || '选择一份资料开始阅读';
            el.readerDocumentTitle.classList.toggle('reader-document-title--editable', Boolean(reader.documentId));
            if (reader.documentId) {
                el.readerDocumentTitle.tabIndex = 0;
                el.readerDocumentTitle.title = '点击重命名';
            } else {
                el.readerDocumentTitle.removeAttribute('tabindex');
                el.readerDocumentTitle.removeAttribute('title');
            }
        }
        const visualKind = getActiveVisualKind(reader);
        const canUseVisualMode = supportsVisualPreview(reader);
        if (el.readerDocumentMeta) {
            const visualMetaMap = {
                pptx: 'PPTX 原版幻灯片',
                docx: 'Word 原版排版',
                pdf: 'PDF 原版分页',
                xlsx: 'Excel 多工作表预览',
            };
            el.readerDocumentMeta.textContent = reader.documentId
                ? (visualMetaMap[visualKind]
                    || (reader.contentType === 'pdf-text'
                        ? 'PDF 分页阅读'
                        : (reader.contentType === 'docx-text' ? 'Word 文档' : '文本阅读模式')))
                : '可以打开 PPTX、Word、PDF、Excel 和文本资料，划选文字或点击幻灯片元素就能带到当前对话里问。';
        }
        if (el.readerLocationBadge) {
            el.readerLocationBadge.textContent = reader.documentId
                ? getReaderLocatorLabel({
                    pageNumber: reader.activePageNumber,
                    paragraphIndex: reader.activeParagraphIndex,
                    sectionTitle: reader.activeSectionTitle,
                })
                : '未打开文档';
        }
        if (el.readerIndexStatusBadge) {
            el.readerIndexStatusBadge.textContent = reader.documentId
                ? (reader.isIndexed ? '已入库' : '未入库')
                : '尚未入库';
        }
        if (el.readerProcessingStatusBadge) {
            const statusLabels = {
                idle: '等待中',
                pending: '排队中',
                processing: '处理中',
                done: '已完成',
                failed: '失败',
            };
            el.readerProcessingStatusBadge.textContent = statusLabels[reader.status] || reader.status || '等待中';
        }
        if (el.readerGuideStatusBadge) {
            el.readerGuideStatusBadge.textContent = guideStatusLabels[reader.guideStatus] || reader.guideStatus || '指南未生成';
        }
        if (el.readerSelectionBar) {
            el.readerSelectionBar.classList.add('hidden');
        }
        if (el.readerSelectionSummary) {
            el.readerSelectionSummary.textContent = reader.pendingSelection
                ? `${getReaderLocatorLabel(reader.pendingSelection)} · ${String(reader.pendingSelection.selectionText || '').slice(0, 160)}`
                : '当前没有选中内容。';
        }
        if (el.readerPrevBtn) {
            el.readerPrevBtn.disabled = !reader.documentId;
        }
        if (el.readerNextBtn) {
            el.readerNextBtn.disabled = !reader.documentId;
        }
        if (el.injectReaderSelectionBtn) {
            el.injectReaderSelectionBtn.disabled = !reader.pendingSelection;
        }
        if (el.clearReaderSelectionBtn) {
            el.clearReaderSelectionBtn.disabled = !reader.pendingSelection;
        }
        if (el.refreshReaderGuideBtn) {
            el.refreshReaderGuideBtn.disabled = !reader.documentId || reader.guideStatus === 'processing';
        }

        setLeftReaderTab(state.leftReaderActiveTab);

        if (!reader.documentId) {
            el.readerGuideContent.classList?.remove?.('reader-guide-content--collapsed');
            el.readerGuideContent.innerHTML = `
                <div class="reader-guide-content__title">来源指南</div>
                <div class="empty-list-state empty-list-state--art">
                    ${unicoArtHtml('source', 'sm')}
                    <strong>来源指南会显示在这里</strong>
                    <span>从右侧「资料库」打开一份资料，这里就会整理出它的目录、关键概念和可以接着问的问题。</span>
                </div>
            `;
        } else if (reader.guideStatus === 'processing' || reader.guideStatus === 'pending') {
            el.readerGuideContent.classList?.remove?.('reader-guide-content--collapsed');
            el.readerGuideContent.innerHTML = `
                <div class="reader-guide-content__title">来源指南</div>
                <div class="reader-guide-skeleton">
                    <div class="reader-guide-skeleton__pill"></div>
                    <div class="reader-guide-skeleton__line"></div>
                    <div class="reader-guide-skeleton__line reader-guide-skeleton__line--wide"></div>
                    <div class="reader-guide-skeleton__line"></div>
                    <div class="reader-guide-skeleton__card"></div>
                </div>
            `;
        } else {
            const instantGuide = buildInstantSourceGuide(reader);
            const hasAiGuide = Boolean(String(reader.guideMarkdown || '').trim());
            const aiSectionHtml = hasAiGuide
                ? `<article class="reader-guide-card">${renderReaderMarkdown(reader.guideMarkdown, renderMarkdownToSafeHtml, getMarkedInstance)}</article>`
                : (instantGuide.leadExcerpt
                    ? `<p class="reader-instant-guide__lead">${escapeHtml(instantGuide.leadExcerpt)}${instantGuide.totalChars > 140 ? '…' : ''}</p>`
                    : '');
            const unitLabel = instantGuide.pageCount > 0
                ? `${instantGuide.pageCount} 页`
                : `${instantGuide.paragraphCount} 段`;
            const outlineHtml = instantGuide.outline.length > 0
                ? `
                    <div class="reader-instant-guide__block">
                        <div class="reader-instant-guide__label">章节跳读</div>
                        <div class="reader-instant-guide__outline">
                            ${instantGuide.outline.map((item, idx) => `
                                <button type="button" class="reader-instant-outline-btn" data-reader-jump-index="${idx}">
                                    <span class="reader-instant-outline-btn__idx">${idx + 1}</span>
                                    <span>${escapeHtml(item.label)}</span>
                                </button>
                            `).join('')}
                        </div>
                    </div>
                `
                : '';
            const termsHtml = instantGuide.keyTerms.length > 0
                ? `
                    <div class="reader-instant-guide__block">
                        <div class="reader-instant-guide__label">核心概念（点按追问）</div>
                        <div class="reader-instant-guide__terms">
                            ${instantGuide.keyTerms.map((term) => `
                                <button type="button" class="reader-instant-term-chip" data-reader-ask-term="${escapeHtml(term)}">${escapeHtml(term)}</button>
                            `).join('')}
                        </div>
                    </div>
                `
                : '';
            const levelRewriteHtml = typeof onAskUnico === 'function'
                ? `
                    <div class="reader-instant-guide__block">
                        <div class="reader-instant-guide__label">按我的水平学</div>
                        <div class="reader-instant-guide__questions">
                            <button type="button" class="reader-instant-question-btn" data-reader-level-rewrite="true">
                                <span>按我的水平改写这份资料，每节读完考我一题</span>
                                <span class="material-symbols-outlined" aria-hidden="true">arrow_forward</span>
                            </button>
                        </div>
                    </div>
                `
                : '';
            const questionsHtml = instantGuide.suggestedQuestions.length > 0
                ? `
                    <div class="reader-instant-guide__block">
                        <div class="reader-instant-guide__label">推荐追问 Unico</div>
                        <div class="reader-instant-guide__questions">
                            ${instantGuide.suggestedQuestions.map((q) => `
                                <button type="button" class="reader-instant-question-btn" data-reader-ask-question="${escapeHtml(q)}">
                                    <span>${escapeHtml(q)}</span>
                                    <span class="material-symbols-outlined" aria-hidden="true">arrow_forward</span>
                                </button>
                            `).join('')}
                        </div>
                    </div>
                `
                : '';

            el.readerGuideContent.classList?.toggle?.('reader-guide-content--collapsed', guideCollapsed);
            el.readerGuideContent.innerHTML = `
                <div class="reader-guide-content__head">
                    <div class="reader-guide-content__title">来源指南</div>
                    <div class="reader-guide-content__head-right">
                        <span class="reader-instant-guide__badge">${hasAiGuide ? 'AI 精读指南' : '即时离线导读'}</span>
                        <button type="button" class="reader-instant-collapse-btn" data-reader-toggle-guide="true" aria-expanded="${guideCollapsed ? 'false' : 'true'}">${guideCollapsed ? '展开' : '收起'}</button>
                    </div>
                </div>
                <div class="reader-instant-guide__kpis">
                    <span>约 ${instantGuide.totalChars} 字</span>
                    <span>精读 ${instantGuide.readingMinutes} 分钟</span>
                    <span>${escapeHtml(unitLabel)}</span>
                </div>
                <div class="reader-instant-guide__body ${guideCollapsed ? 'hidden' : ''}">
                    ${aiSectionHtml}
                    ${levelRewriteHtml}
                    ${outlineHtml}
                    ${termsHtml}
                    ${questionsHtml}
                </div>
            `;

            el.readerGuideContent.querySelector('[data-reader-toggle-guide]')?.addEventListener('click', () => {
                guideCollapsed = !guideCollapsed;
                renderReaderPanel();
            });

            el.readerGuideContent.querySelector('[data-reader-level-rewrite]')?.addEventListener('click', () => {
                if (typeof onAskUnico === 'function') {
                    onAskUnico(buildLevelRewriteRequest(instantGuide));
                }
            });

            el.readerGuideContent.querySelectorAll('[data-reader-jump-index]').forEach((btn) => {
                btn.addEventListener('click', () => {
                    const idx = Number(btn.dataset.readerJumpIndex);
                    const target = instantGuide.outline[idx];
                    if (!target) return;
                    setLeftReaderTab('content');
                    scheduleFrame(() => {
                        scrollReaderToLocator({
                            pageNumber: target.pageNumber,
                            paragraphIndex: target.paragraphIndex,
                            sectionTitle: target.sectionTitle,
                        });
                    });
                });
            });
            el.readerGuideContent.querySelectorAll('[data-reader-ask-term]').forEach((btn) => {
                btn.addEventListener('click', () => {
                    const term = btn.dataset.readerAskTerm || '';
                    if (!term) return;
                    const prompt = `请结合《${instantGuide.documentName}》原文，帮我用通俗直观的方式讲清「${term}」，并举一个常考例子。`;
                    if (typeof onAskUnico === 'function') {
                        onAskUnico(prompt);
                    } else {
                        onInjectSelection({
                            documentId: reader.documentId,
                            documentName: reader.documentName,
                            contentType: reader.contentType,
                            selectionText: term,
                            snippet: term,
                            sourceType: 'reader-guide',
                        });
                    }
                });
            });
            el.readerGuideContent.querySelectorAll('[data-reader-ask-question]').forEach((btn) => {
                btn.addEventListener('click', () => {
                    const prompt = btn.dataset.readerAskQuestion || '';
                    if (!prompt) return;
                    if (typeof onAskUnico === 'function') {
                        onAskUnico(prompt);
                    } else {
                        onInjectSelection({
                            documentId: reader.documentId,
                            documentName: reader.documentName,
                            contentType: reader.contentType,
                            selectionText: prompt,
                            snippet: prompt,
                            sourceType: 'reader-guide',
                        });
                    }
                });
            });
            enhanceReaderRenderedContent(el.readerGuideContent, windowObj);
            windowObj?.unistudyLucideIcons?.render?.(el.readerGuideContent);
        }

        if (!reader.documentId || !reader.view) {
            disposeActiveVisualViewer();
            el.readerContent.innerHTML = `
                <div class="empty-list-state empty-list-state--art">
                    ${unicoArtHtml('point', 'sm')}
                    <strong>在这里读原文</strong>
                    <span>从右侧「资料库」打开 PPTX、Word、PDF、Excel 或文本资料，原版排版会显示在这里，点引用可以直接跳到对应位置。</span>
                </div>
            `;
            return;
        }

        if (canUseVisualMode && activeVisualMode === 'visual') {
            if (activeVisualDocId === reader.documentId && el.readerContent.querySelector?.('[data-reader-visual-stage]')) {
                return;
            }
            disposeActiveVisualViewer();
            el.readerContent.className = 'reader-content reader-content--visual';
            el.readerContent.innerHTML = `
                ${buildVisualModeSwitchHtml(visualKind, 'visual')}
                <div class="reader-visual-stage" data-reader-visual-stage>
                    <div class="office-viewer__loading">正在加载原版预览…</div>
                </div>
            `;
            bindVisualModeSwitchEvents();
            const stageEl = el.readerContent.querySelector('[data-reader-visual-stage]');
            if (stageEl) {
                void mountActiveVisualViewer(reader, visualKind, stageEl);
            }
            return;
        }

        disposeActiveVisualViewer();
        const modeSwitchPrefix = canUseVisualMode ? buildVisualModeSwitchHtml(visualKind, 'text') : '';

        if (reader.view.type === 'pdf') {
            const pages = Array.isArray(reader.view.pages) ? reader.view.pages : [];
            el.readerContent.className = 'reader-content reader-content--pdf';
            el.readerContent.innerHTML = `${modeSwitchPrefix}${pages.map((page) => `
                <article class="reader-page ${Number(page.pageNumber) === Number(reader.activePageNumber) ? 'reader-page--active' : ''}" data-reader-page="${page.pageNumber}">
                    <header class="reader-page__header">
                        <strong class="reader-page__title">第 ${page.pageNumber} 页</strong>
                        <span>${Array.isArray(page.paragraphs) ? page.paragraphs.length : 0} 段</span>
                    </header>
                    <div class="reader-page__paragraphs">
                        ${(Array.isArray(page.paragraphs) ? page.paragraphs : []).map((paragraph) => `
                            <p class="reader-paragraph ${Number(paragraph.index) === Number(reader.activeParagraphIndex) ? 'reader-paragraph--active' : ''}" data-reader-page="${page.pageNumber}" data-reader-paragraph-index="${paragraph.index}">${escapeHtml(paragraph.text || '')}</p>
                        `).join('')}
                    </div>
                </article>
            `).join('')}`;
            if (canUseVisualMode) bindVisualModeSwitchEvents();
            return;
        }

        const paragraphs = Array.isArray(reader.view.paragraphs) ? reader.view.paragraphs : [];
        const treatAsMarkdown = isMarkdownReaderDocument(reader);

        if (treatAsMarkdown) {
            const markdownSource = paragraphs
                .map((paragraph) => String(paragraph.text || ''))
                .join('\n\n')
                .trim();
            const renderedMarkdown = renderReaderMarkdown(markdownSource, renderMarkdownToSafeHtml, getMarkedInstance);
            el.readerContent.className = 'reader-content reader-content--markdown';
            el.readerContent.innerHTML = `
                ${modeSwitchPrefix}
                <article class="reader-markdown-doc">
                    ${renderedMarkdown}
                </article>
                ${renderReaderImagePreviewMarkup(reader)}
            `;
            if (canUseVisualMode) bindVisualModeSwitchEvents();
            bindReaderImagePreviewFallback();
            enhanceReaderRenderedContent(el.readerContent, windowObj);
            return;
        }

        const grouped = [];
        let currentGroup = null;
        paragraphs.forEach((paragraph) => {
            const sectionTitle = paragraph.sectionTitle || '正文';
            if (!currentGroup || currentGroup.sectionTitle !== sectionTitle) {
                currentGroup = {
                    key: `${grouped.length}_${sectionTitle}`,
                    sectionTitle,
                    paragraphs: [],
                };
                grouped.push(currentGroup);
            }
            currentGroup.paragraphs.push(paragraph);
        });

        el.readerContent.className = 'reader-content reader-content--docx';
        el.readerContent.innerHTML = `${modeSwitchPrefix}${grouped.map((group) => `
            <article class="reader-docx-block ${group.paragraphs.some((paragraph) => Number(paragraph.index) === Number(reader.activeParagraphIndex)) ? 'reader-docx-block--active' : ''}" data-reader-section-title="${escapeHtml(group.sectionTitle)}">
                <header class="reader-docx-block__header">
                    <strong>${escapeHtml(group.sectionTitle)}</strong>
                    <span>${group.paragraphs.length} 段</span>
                </header>
                <div class="reader-docx-block__content">
                    ${group.paragraphs.map((paragraph) => `
                        <p class="reader-paragraph ${Number(paragraph.index) === Number(reader.activeParagraphIndex) ? 'reader-paragraph--active' : ''}" data-reader-paragraph-index="${paragraph.index}" data-reader-section-title="${escapeHtml(group.sectionTitle)}">${escapeHtml(paragraph.text || '')}</p>
                    `).join('')}
                </div>
            </article>
        `).join('')}${renderReaderImagePreviewMarkup(reader)}`;
        if (canUseVisualMode) bindVisualModeSwitchEvents();
        bindReaderImagePreviewFallback();
    }

    function scrollReaderToLocator(locator = {}) {
        if (!el.readerContent) {
            return;
        }

        const pageNumber = Number(locator.pageNumber || 0) || null;
        const paragraphIndex = Number(locator.paragraphIndex || 0) || null;
        if (paragraphIndex) {
            state.reader.activeParagraphIndex = paragraphIndex;
        }
        if (pageNumber) {
            state.reader.activePageNumber = pageNumber;
        }
        if (locator.sectionTitle) {
            state.reader.activeSectionTitle = locator.sectionTitle || null;
        }

        renderReaderPanel();

        if (supportsVisualPreview(state.reader) && activeVisualMode === 'visual') {
            if (pageNumber) {
                if (activeVisualHandle?.jumpToPage) {
                    activeVisualHandle.jumpToPage(pageNumber);
                } else {
                    pendingVisualJumpPage = pageNumber;
                }
                return;
            }
            if ((locator.snippet || locator.sectionTitle) && activeVisualHandle?.jumpToText) {
                activeVisualHandle.jumpToText(locator.snippet || locator.sectionTitle);
                return;
            }
            return;
        }

        let target = null;
        if (paragraphIndex) {
            target = el.readerContent.querySelector(`[data-reader-paragraph-index="${paragraphIndex}"]`);
        }
        if (!target && pageNumber) {
            target = el.readerContent.querySelector(`[data-reader-page="${pageNumber}"]`);
        }
        if (!target && locator.sectionTitle) {
            const allSectionNodes = Array.from(el.readerContent.querySelectorAll('[data-reader-section-title]'));
            target = allSectionNodes.find((node) => node.dataset.readerSectionTitle === locator.sectionTitle) || null;
        }
        if (!target && el.readerContent.classList?.contains?.('reader-content--markdown')) {
            const mdBlocks = Array.from(el.readerContent.querySelectorAll('.reader-markdown-doc p, .reader-markdown-doc li, .reader-markdown-doc blockquote, .reader-markdown-doc h2, .reader-markdown-doc h3'));
            const needle = String(locator.snippet || locator.selectionText || '')
                .replace(/\s+/g, ' ')
                .trim()
                .slice(0, 24)
                .toLowerCase();
            if (needle) {
                target = mdBlocks.find((node) => String(node.textContent || '').replace(/\s+/g, ' ').toLowerCase().includes(needle)) || null;
            }
            if (!target && paragraphIndex && mdBlocks.length > 0) {
                target = mdBlocks[Math.max(0, Math.min(mdBlocks.length - 1, paragraphIndex - 1))] || null;
            }
        }

        if (target) {
            el.readerContent.querySelectorAll('.reader-paragraph--citation-flash').forEach((node) => {
                node.classList.remove('reader-paragraph--citation-flash');
            });
            target.classList?.add?.('reader-paragraph--active');
            target.classList?.add?.('reader-paragraph--citation-flash');
            target.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
    }

    function getSelectionAnchorElement(range) {
        const anchorNode = range.commonAncestorContainer?.nodeType === NodeCtor?.TEXT_NODE
            ? range.commonAncestorContainer.parentElement
            : range.commonAncestorContainer;
        return anchorNode?.closest?.('[data-reader-page], [data-reader-paragraph-index], .office-viewer__docx-host, .office-viewer__xlsx-table') || null;
    }

    function syncReaderSelectionFromDom() {
        if (!el.readerContent) {
            return;
        }

        const selection = selectionApi();
        if (!selection || selection.rangeCount === 0 || selection.isCollapsed) {
            clearPendingSelection();
            return;
        }

        const range = selection.getRangeAt(0);
        const target = getSelectionAnchorElement(range);
        if (!target || !el.readerContent.contains(target)) {
            clearPendingSelection();
            return;
        }

        const nextSelection = buildReaderSelectionPayload(state.reader, {
            selectionText: selection.toString(),
            pageNumber: target.dataset.readerPage || target.closest('[data-reader-page]')?.dataset.readerPage || null,
            paragraphIndex: target.dataset.readerParagraphIndex || null,
            sectionTitle: target.dataset.readerSectionTitle || target.closest('[data-reader-section-title]')?.dataset.readerSectionTitle || null,
        });

        state.reader.pendingSelection = nextSelection;
        renderReaderPanel();
    }

    async function ensureReaderGuide(documentId, options = {}) {
        if (!documentId) {
            return null;
        }

        const current = await chatAPI.getKnowledgeBaseDocumentGuide(documentId).catch((error) => ({
            success: false,
            error: error.message,
        }));

        if (current?.success) {
            patchDocumentGuideState(documentId, {
                guideStatus: current.guideStatus || 'idle',
                guideMarkdown: current.guideMarkdown || '',
                guideGeneratedAt: current.guideGeneratedAt || null,
                guideError: current.guideError || null,
            });
            if (state.reader.documentId === documentId) {
                state.reader = {
                    ...state.reader,
                    guideStatus: current.guideStatus || 'idle',
                    guideMarkdown: current.guideMarkdown || '',
                    guideGeneratedAt: current.guideGeneratedAt || null,
                    guideError: current.guideError || null,
                };
                renderReaderPanel();
            }
        }

        if (!shouldRefreshReaderGuide(current, options)) {
            return current;
        }

        const result = await chatAPI.generateKnowledgeBaseDocumentGuide(documentId, {
            forceRefresh: options.forceRefresh === true,
        }).catch((error) => ({
            success: false,
            error: error.message,
        }));

        if (result?.success) {
            patchDocumentGuideState(documentId, {
                guideStatus: result.guideStatus || 'processing',
                guideMarkdown: result.guideMarkdown || '',
                guideGeneratedAt: result.guideGeneratedAt || null,
                guideError: result.guideError || null,
            });
        }

        if (result?.success && state.reader.documentId === documentId) {
            state.reader = {
                ...state.reader,
                guideStatus: result.guideStatus || 'processing',
                guideMarkdown: result.guideMarkdown || '',
                guideGeneratedAt: result.guideGeneratedAt || null,
                guideError: result.guideError || null,
            };
            renderReaderPanel();
        } else if (!result?.success && state.reader.documentId === documentId) {
            patchDocumentGuideState(documentId, {
                guideStatus: 'failed',
                guideError: result?.error || '来源指南生成失败。',
            });
            state.reader = {
                ...state.reader,
                guideStatus: 'failed',
                guideError: result?.error || '来源指南生成失败。',
            };
            renderReaderPanel();
        }

        renderTopicKnowledgeBaseFiles();
        syncKnowledgeBasePolling();
        return result;
    }

    async function openReaderDocument(documentId, locator = {}) {
        hideSourceFileTooltip();
        if (!documentId) {
            resetReaderState();
            setLeftSidebarMode('source-list');
            setLeftReaderTab('guide');
            renderReaderPanel();
            renderTopicKnowledgeBaseFiles();
            return;
        }

        const result = await chatAPI.getKnowledgeBaseDocumentViewData(documentId);
        if (!result?.success) {
            ui.showToastNotification(`打开阅读区失败：${result?.error || '未知错误'}`, 'error');
            return;
        }

        const view = result.view || {};
        const documentItem = result.document || {};
        const initialLocation = resolveReaderInitialLocation({ locator, view });
        const switchingDoc = state.reader.documentId !== documentId;
        if (switchingDoc) {
            disposeActiveVisualViewer();
            activeVisualMode = 'visual';
            const nextVisualKind = detectVisualOfficeKind({
                documentName: documentItem.name || '',
                mimeType: documentItem.mimeType || view.mimeType || '',
                view,
            });
            guideCollapsed = Boolean(nextVisualKind && typeof chatAPI?.getKnowledgeBaseDocumentBinary === 'function');
        }

        state.reader = {
            ...createInitialReaderState(),
            documentId,
            documentName: documentItem.name || '未命名文档',
            mimeType: documentItem.mimeType || view.mimeType || null,
            contentType: documentItem.contentType || view.contentType || null,
            status: documentItem.status || 'done',
            isIndexed: documentItem.isIndexed === true,
            view,
            imagePreviewUrl: view.imagePreviewUrl || null,
            activePageNumber: initialLocation.activePageNumber,
            activeParagraphIndex: initialLocation.activeParagraphIndex,
            activeSectionTitle: initialLocation.activeSectionTitle,
            guideStatus: documentItem.guideStatus || 'idle',
            guideMarkdown: documentItem.guideMarkdown || '',
            guideGeneratedAt: documentItem.guideGeneratedAt || null,
            guideError: documentItem.guideError || null,
        };

        setLeftSidebarMode('reader');
        setLeftReaderTab(initialLocation.preferredTab);
        renderReaderPanel();
        renderTopicKnowledgeBaseFiles();
        scheduleFrame(() => {
            scrollReaderToLocator(locator);
        });
        if (!String(documentItem.guideMarkdown || '').trim()) {
            void ensureReaderGuide(documentId);
        }
    }

    async function openReaderFromRef(ref = {}) {
        if (!ref?.documentId) {
            return;
        }

        await openReaderDocument(ref.documentId, {
            ...ref,
            preferTab: 'content',
        });
    }

    function injectReaderSelectionIntoComposer() {
        const selection = state.reader.pendingSelection;
        if (!selection) {
            return;
        }

        onInjectSelection({
            ...selection,
            sourceType: 'reader-selection',
        });
        ui.showToastNotification('已将当前选段注入本轮对话上下文。', 'success');
    }

    function navigateReader(step) {
        if (supportsVisualPreview(state.reader) && activeVisualMode === 'visual' && activeVisualHandle?.jumpToPage) {
            const current = Number(state.reader.activePageNumber || 1);
            const next = Math.max(1, current + Number(step || 0));
            activeVisualHandle.jumpToPage(next);
            return;
        }

        const nextTarget = getReaderNavigationTarget(state.reader, step);
        if (!nextTarget) {
            return;
        }

        if (state.reader.view?.type === 'pdf') {
            state.reader.activePageNumber = nextTarget.pageNumber;
            state.reader.activeParagraphIndex = nextTarget.paragraphIndex ?? state.reader.activeParagraphIndex;
            scrollReaderToLocator({ pageNumber: nextTarget.pageNumber });
            return;
        }

        state.reader.activeParagraphIndex = nextTarget.paragraphIndex;
        state.reader.activeSectionTitle = nextTarget.sectionTitle || null;
        scrollReaderToLocator({
            paragraphIndex: nextTarget.paragraphIndex,
            sectionTitle: nextTarget.sectionTitle || null,
        });
    }

    function syncFromSourceDocuments(documents = [], options = {}) {
        const activeDocument = Array.isArray(documents)
            ? documents.find((item) => item.id === state.reader.documentId) || null
            : null;

        if (activeDocument) {
            mergeActiveDocumentIntoReader(activeDocument);
            renderReaderPanel();
            return;
        }

        if (options.resetIfMissing !== false && state.reader.documentId) {
            resetReaderState();
            setLeftSidebarMode('source-list');
            setLeftReaderTab('guide');
            renderReaderPanel();
        }
    }

    function isDocumentActive(documentId) {
        return Boolean(documentId) && documentId === state.reader.documentId;
    }

    function hasPendingSelection() {
        return Boolean(state.reader.pendingSelection);
    }

    function startReaderTitleRename() {
        const reader = state.reader;
        if (!reader.documentId || activeReaderTitleRename || !el.readerDocumentTitle) {
            return;
        }

        if (typeof chatAPI.renameKnowledgeBaseDocument !== 'function') {
            ui.showToastNotification?.('当前版本暂不支持重命名来源文件。', 'warning');
            return;
        }

        const titleElement = el.readerDocumentTitle;
        const { baseName, extension } = splitDocumentNameForRename(reader.documentName);
        const session = {
            documentId: reader.documentId,
            originalName: reader.documentName || '',
            extension,
            committing: false,
            cancelled: false,
        };
        activeReaderTitleRename = session;

        titleElement.classList.add('reader-document-title--editing');
        titleElement.innerHTML = '';

        const input = documentObj.createElement('input');
        input.className = 'reader-document-title__input';
        input.type = 'text';
        input.value = baseName;
        input.setAttribute('aria-label', '重命名来源文件');

        titleElement.appendChild(input);
        if (extension) {
            const suffix = documentObj.createElement('span');
            suffix.className = 'reader-document-title__extension';
            suffix.textContent = extension;
            titleElement.appendChild(suffix);
        }

        const restoreTitle = () => {
            if (activeReaderTitleRename === session) {
                activeReaderTitleRename = null;
            }
            renderReaderPanel();
        };

        const validateBaseName = (value) => {
            const nextBaseName = String(value || '').trim();
            if (!nextBaseName) {
                return '文件名不能为空。';
            }
            if (/[\\/]/.test(nextBaseName)) {
                return '文件名不能包含路径分隔符。';
            }
            return '';
        };

        const commitRename = async () => {
            if (activeReaderTitleRename !== session || session.committing || session.cancelled) {
                return;
            }

            const validationMessage = validateBaseName(input.value);
            if (validationMessage) {
                ui.showToastNotification?.(validationMessage, 'warning');
                scheduleFrame(() => {
                    input.focus();
                    input.select();
                });
                return;
            }

            const nextName = `${input.value.trim()}${session.extension}`;
            if (nextName === session.originalName) {
                restoreTitle();
                return;
            }

            session.committing = true;
            input.disabled = true;
            const result = await chatAPI.renameKnowledgeBaseDocument(session.documentId, { name: nextName })
                .catch((error) => ({
                    success: false,
                    error: error.message,
                }));
            session.committing = false;
            input.disabled = false;

            if (activeReaderTitleRename !== session || session.cancelled) {
                return;
            }

            if (!result?.success) {
                ui.showToastNotification?.(`重命名来源文件失败：${result?.error || '未知错误'}`, 'error');
                scheduleFrame(() => {
                    input.focus();
                    input.select();
                });
                return;
            }

            const renamedDocument = result.item || {
                id: session.documentId,
                name: nextName,
            };
            state.reader.documentName = renamedDocument.name || nextName;
            activeReaderTitleRename = null;
            patchDocumentNameInSource(session.documentId, renamedDocument);
            renderReaderPanel();
            renderTopicKnowledgeBaseFiles();
            ui.showToastNotification?.('已重命名来源文件。', 'success');
        };

        input.addEventListener('click', (event) => {
            event.stopPropagation();
        });
        input.addEventListener('keydown', (event) => {
            if (event.key === 'Enter') {
                event.preventDefault();
                void commitRename();
            } else if (event.key === 'Escape') {
                event.preventDefault();
                session.cancelled = true;
                restoreTitle();
            }
        });
        input.addEventListener('blur', () => {
            void commitRename();
        });

        scheduleFrame(() => {
            input.focus();
            input.select();
        });
    }

    function bindEvents() {
        el.workspaceReaderBackBtn?.addEventListener('click', () => {
            disposeActiveVisualViewer();
            readerSearchQuery = '';
            readerSearchMatches = [];
            readerSearchIndex = -1;
            const searchInput = documentObj?.getElementById?.('workspaceReaderSearchInput');
            if (searchInput) searchInput.value = '';
            syncReaderSearchUi();
            setLeftSidebarMode('source-list');
            setLeftReaderTab('guide');
            renderTopicKnowledgeBaseFiles();
        });
        const readerSearchInput = documentObj?.getElementById?.('workspaceReaderSearchInput');
        readerSearchInput?.addEventListener('input', () => {
            applyReaderContentSearch(readerSearchInput.value, 0);
        });
        readerSearchInput?.addEventListener('keydown', (ev) => {
            if (ev.key === 'Enter') {
                ev.preventDefault();
                applyReaderContentSearch(readerSearchInput.value, ev.shiftKey ? -1 : 1);
            } else if (ev.key === 'Escape') {
                readerSearchInput.value = '';
                applyReaderContentSearch('', 0);
                readerSearchInput.blur();
            }
        });
        documentObj?.getElementById?.('workspaceReaderSearchPrevBtn')?.addEventListener('click', () => {
            applyReaderContentSearch(readerSearchQuery, -1);
        });
        documentObj?.getElementById?.('workspaceReaderSearchNextBtn')?.addEventListener('click', () => {
            applyReaderContentSearch(readerSearchQuery, 1);
        });
        el.leftReaderGuideTabBtn?.addEventListener('click', () => setLeftReaderTab('guide'));
        el.leftReaderContentTabBtn?.addEventListener('click', () => setLeftReaderTab('content'));
        el.refreshReaderGuideBtn?.addEventListener('click', () => {
            if (!state.reader.documentId) {
                return;
            }
            void ensureReaderGuide(state.reader.documentId, { forceRefresh: true });
        });
        el.readerPrevBtn?.addEventListener('click', () => navigateReader(-1));
        el.readerNextBtn?.addEventListener('click', () => navigateReader(1));
        el.clearReaderSelectionBtn?.addEventListener('click', clearPendingSelection);
        el.injectReaderSelectionBtn?.addEventListener('click', injectReaderSelectionIntoComposer);
        el.readerDocumentTitle?.addEventListener('click', () => {
            startReaderTitleRename();
        });
        el.readerDocumentTitle?.addEventListener('keydown', (event) => {
            if (event.key === 'Enter' || event.key === 'F2') {
                event.preventDefault();
                startReaderTitleRename();
            }
        });
        el.readerContent?.addEventListener('mouseup', () => {
            scheduleFrame(() => {
                syncReaderSelectionFromDom();
            });
        });
        if (listenForKnowledgeBaseRefs) {
            documentObj.addEventListener('unistudy-open-kb-ref', (event) => {
                void openReaderFromRef(event.detail || {});
            });
        }
    }

    return {
        bindEvents,
        ensureReaderGuide,
        hasPendingSelection,
        isDocumentActive,
        navigateReader,
        openReaderDocument,
        openReaderFromRef,
        renderReaderPanel,
        resetReaderState,
        syncFromSourceDocuments,
        syncReaderSelectionFromDom,
    };
}

export {
    createReaderController,
};
