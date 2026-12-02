import { positionFloatingElement } from '../dom/positionFloatingElement.js';
import { isReaderSupportedDocument } from '../reader/readerUtils.js';
import { unicoArtHtml } from '../dom/unicoArt.js';
import {
    buildStaleEmbeddingNotice,
    escapeHtml,
    formatDocumentStatus,
    getKnowledgeBaseDocumentVisual,
    isImageDocument,
} from './sourceModel.js';

function createSourceDom(deps = {}) {
    const state = deps.state;
    const el = deps.el;
    const windowObj = deps.windowObj || window;
    const documentObj = deps.documentObj || document;
    const openReaderDocument = deps.openReaderDocument || (async () => {});
    const isReaderDocumentActive = deps.isReaderDocumentActive || (() => false);
    const closeTopicActionMenu = deps.closeTopicActionMenu || (() => {});
    const formatRelativeTime = deps.formatRelativeTime || (() => '');
    const getSourceFileActions = deps.getSourceFileActions || (() => []);
    const getCurrentTopic = deps.getCurrentTopic || (() => null);
    const getCurrentTopicKnowledgeBaseId = deps.getCurrentTopicKnowledgeBaseId || (() => null);
    const getKnowledgeBaseName = deps.getKnowledgeBaseName || (() => '准备中');
    const getLeftSidebarMode = deps.getLeftSidebarMode || (() => 'source-list');
    const getSourceListScrollTop = deps.getSourceListScrollTop || (() => 0);
    const setSourceListScrollTop = deps.setSourceListScrollTop || (() => {});
    const onRetryDocument = deps.onRetryDocument || (async () => {});
    const onReprocessStaleDocuments = deps.onReprocessStaleDocuments || (async () => {});
    const getFacade = deps.getFacade || (() => ({}));
    const scheduleFrame = deps.scheduleFrame || ((callback) => setTimeout(callback, 0));

    function rememberSourceListScrollPosition() {
        if (el.topicKnowledgeBaseFiles) {
            setSourceListScrollTop(el.topicKnowledgeBaseFiles.scrollTop);
        }
    }

    function restoreSourceListScrollPosition() {
        if (!el.topicKnowledgeBaseFiles || getLeftSidebarMode() !== 'source-list') {
            return;
        }
        scheduleFrame(() => {
            if (el.topicKnowledgeBaseFiles) {
                el.topicKnowledgeBaseFiles.scrollTop = getSourceListScrollTop() || 0;
            }
        });
    }

    function hideSourceFileTooltip() {
        if (!el.sourceFileTooltip) {
            return;
        }
        el.sourceFileTooltip.classList.add('hidden');
        el.sourceFileTooltip.innerHTML = '';
        el.sourceFileTooltip.style.left = '0px';
        el.sourceFileTooltip.style.top = '0px';
        el.sourceFileTooltip.style.visibility = '';
    }

    function closeSourceFileActionMenu() {
        state.activeSourceFileMenu = null;
        if (!el.sourceFileActionMenu) {
            return;
        }
        el.sourceFileActionMenu.classList.add('hidden');
        el.sourceFileActionMenu.innerHTML = '';
        el.sourceFileActionMenu.style.left = '0px';
        el.sourceFileActionMenu.style.top = '0px';
        el.sourceFileActionMenu.style.visibility = '';
    }

    function showSourceFileTooltip(documentItem, anchorElement) {
        if (!el.sourceFileTooltip || !anchorElement) {
            return;
        }

        const meta = [
            formatDocumentStatus(documentItem),
            `时间：${formatRelativeTime(documentItem.updatedAt || documentItem.createdAt) || '未知'}`,
        ];

        el.sourceFileTooltip.innerHTML = `
            <div class="source-file-tooltip__meta">
                ${meta.map((item) => `<span>${escapeHtml(item)}</span>`).join('')}
            </div>
        `;
        el.sourceFileTooltip.classList.remove('hidden');
        el.sourceFileTooltip.style.visibility = 'hidden';
        positionFloatingElement(el.sourceFileTooltip, anchorElement.getBoundingClientRect(), 'right', windowObj);
        el.sourceFileTooltip.style.visibility = 'visible';
    }

    function renderSourceFileActionMenu() {
        if (!el.sourceFileActionMenu) {
            return;
        }

        const activeMenu = state.activeSourceFileMenu;
        if (!activeMenu?.documentItem || !activeMenu?.anchorRect) {
            closeSourceFileActionMenu();
            return;
        }

        const baseActions = getSourceFileActions(activeMenu.documentItem);
        const shelfAction = getShelfMenuAction(activeMenu.documentItem);
        const actions = [
            ...baseActions.filter((action) => action.key === 'open'),
            shelfAction,
            ...baseActions.filter((action) => action.key !== 'open'),
        ];
        el.sourceFileActionMenu.innerHTML = actions.map((action) => `
            <button
                type="button"
                class="source-file-action-menu__item"
                data-source-file-action="${escapeHtml(action.key)}"
                ${action.disabled ? 'disabled' : ''}
            >
                <span class="material-symbols-outlined">${escapeHtml(action.icon)}</span>
                <span>${escapeHtml(action.label)}</span>
            </button>
        `).join('');

        el.sourceFileActionMenu.classList.remove('hidden');
        el.sourceFileActionMenu.style.visibility = 'hidden';
        positionFloatingElement(el.sourceFileActionMenu, activeMenu.anchorRect, 'left', windowObj);
        el.sourceFileActionMenu.style.visibility = 'visible';

        el.sourceFileActionMenu.querySelectorAll('[data-source-file-action]').forEach((button) => {
            button.addEventListener('click', async (event) => {
                event.stopPropagation();
                const action = button.dataset.sourceFileAction;
                if (!action || button.disabled) {
                    return;
                }

                if (action === 'open') {
                    await openReaderDocument(activeMenu.documentItem.id);
                } else if (action === 'addToShelf') {
                    closeSourceFileActionMenu();
                    await getFacade().addTopicSourceDocumentToShelf(activeMenu.documentItem);
                    return;
                } else if (action === 'openShelfGroup') {
                    closeSourceFileActionMenu();
                    await getFacade().openShelfGroupFromSource(activeMenu.documentItem);
                    return;
                } else if (action === 'rename') {
                    closeSourceFileActionMenu();
                    await getFacade().renameKnowledgeBaseDocument(activeMenu.documentItem);
                    return;
                } else if (action === 'retry') {
                    await onRetryDocument(activeMenu.documentItem.id);
                }

                closeSourceFileActionMenu();
            });
        });
    }

    function toggleSourceFileActionMenu(documentItem, anchorElement) {
        if (!documentItem || !anchorElement) {
            return;
        }

        if (state.activeSourceFileMenu?.documentId === documentItem.id) {
            closeSourceFileActionMenu();
            return;
        }

        hideSourceFileTooltip();
        closeTopicActionMenu();
        state.activeSourceFileMenu = {
            documentId: documentItem.id,
            documentItem,
            anchorRect: anchorElement.getBoundingClientRect(),
        };
        renderSourceFileActionMenu();
    }

    function getSelectedTopicDocumentIdSet() {
        const currentTopic = getCurrentTopic();
        const selectedIds = currentTopic?.selectedKnowledgeBaseDocumentIds;
        if (!Array.isArray(selectedIds)) {
            return null;
        }
        return new Set(selectedIds.map((id) => String(id || '').trim()).filter(Boolean));
    }

    function isTopicDocumentSelected(documentItem) {
        const selectedSet = getSelectedTopicDocumentIdSet();
        return selectedSet === null || selectedSet.has(documentItem?.id);
    }

    function getShelfLinkForDocument(documentItem = {}) {
        const links = state.sourceShelfLinksByDocumentId || {};
        return links[String(documentItem.id || '').trim()] || null;
    }

    function getShelfMenuAction(documentItem = {}) {
        const link = getShelfLinkForDocument(documentItem);
        if (link) {
            return {
                key: 'openShelfGroup',
                label: link.shelfKbName ? `已入书架 · ${link.shelfKbName}` : '已入书架',
                icon: 'shelves',
                disabled: false,
            };
        }
        if (documentItem.status !== 'done') {
            return {
                key: 'addToShelf',
                label: '待解析 · 暂不能加入',
                icon: 'hourglass_top',
                disabled: true,
            };
        }
        return {
            key: 'addToShelf',
            label: '未入书架 · 加入',
            icon: 'add',
            disabled: false,
        };
    }

    function renderSourceCheckbox({ checked = true, indeterminate = false, label = '选择来源', documentId = '' } = {}) {
        const button = documentObj.createElement('button');
        button.type = 'button';
        button.className = 'source-selection-checkbox';
        button.classList.toggle('source-selection-checkbox--checked', checked);
        button.classList.toggle('source-selection-checkbox--indeterminate', indeterminate);
        button.setAttribute('aria-label', label);
        button.setAttribute('aria-pressed', checked ? 'true' : 'false');
        if (documentId) {
            button.dataset.sourceDocumentToggle = documentId;
        } else {
            button.dataset.sourceSelectAllToggle = 'true';
        }
        button.innerHTML = `<span class="material-symbols-outlined">${indeterminate ? 'remove' : (checked ? 'check' : '')}</span>`;
        return button;
    }

    function syncGroundingScopePill(documents = []) {
        const pill = documentObj?.getElementById?.('v3GroundingScopePill');
        const labelEl = documentObj?.getElementById?.('v3GroundingScopeLabel');
        if (!pill || !labelEl) {
            return;
        }
        const docs = Array.isArray(documents) ? documents.filter(Boolean) : [];
        if (docs.length === 0) {
            pill.classList.add('hidden');
            pill.dataset.selectedCount = '0';
            pill.dataset.totalCount = '0';
            return;
        }
        const selectedSet = getSelectedTopicDocumentIdSet();
        const allIds = docs.map((item) => item.id).filter(Boolean);
        const selectedCount = selectedSet === null
            ? allIds.length
            : allIds.filter((id) => selectedSet.has(id)).length;
        pill.classList.remove('hidden');
        pill.classList.toggle('is-muted', selectedCount === 0);
        pill.dataset.selectedCount = String(selectedCount);
        pill.dataset.totalCount = String(allIds.length);
        labelEl.textContent = selectedCount === 0
            ? `未选来源 (0/${allIds.length})`
            : (selectedCount === allIds.length ? `依据 ${allIds.length} 份资料` : `依据 ${selectedCount}/${allIds.length} 份资料`);
    }

    function renderStaleEmbeddingNotice(documents = [], kbId = '') {
        const text = buildStaleEmbeddingNotice(documents);
        if (!text || !kbId) return null;
        const notice = documentObj.createElement('div');
        notice.className = 'kb-stale-notice';
        notice.setAttribute('role', 'status');
        notice.innerHTML = `
            <span class="kb-stale-notice__text">${escapeHtml(text)}</span>
            <button class="kb-stale-notice__action" type="button" data-reprocess-stale>全部重新处理</button>
        `;
        const button = notice.querySelector('[data-reprocess-stale]');
        button?.addEventListener('click', async (event) => {
            event.stopPropagation();
            button.disabled = true;
            try {
                await onReprocessStaleDocuments(kbId);
            } finally {
                button.disabled = false;
            }
        });
        return notice;
    }

    function renderSelectAllTopicSourcesRow(documents = []) {
        const selectedSet = getSelectedTopicDocumentIdSet();
        const allIds = documents.map((item) => item.id).filter(Boolean);
        const selectedCount = selectedSet === null
            ? allIds.length
            : allIds.filter((id) => selectedSet.has(id)).length;
        const checked = allIds.length > 0 && selectedCount === allIds.length;
        const indeterminate = selectedCount > 0 && selectedCount < allIds.length;

        const row = documentObj.createElement('div');
        row.className = 'source-select-all-row';
        row.innerHTML = `
            <span>选择所有来源 <small class="source-select-all-row__scope">已选 ${selectedCount}/${allIds.length} 份</small></span>
        `;
        const checkbox = renderSourceCheckbox({
            checked,
            indeterminate,
            label: checked && !indeterminate ? '取消选择所有来源' : '选择所有来源',
        });
        checkbox.addEventListener('click', (event) => {
            event.stopPropagation();
            void getFacade().setAllTopicSourceDocumentsSelected(!(checked && !indeterminate));
        });
        row.appendChild(checkbox);
        return row;
    }

    function inferFileExtBadge(documentItem = {}) {
        const name = String(documentItem?.name || '').trim().toLowerCase();
        const extMatch = name.match(/\.([a-z0-9]{1,8})$/);
        const ext = extMatch ? extMatch[1] : '';
        if (ext === 'pdf') return { code: 'PDF', tone: 'pdf' };
        if (ext === 'doc' || ext === 'docx') return { code: 'DOC', tone: 'doc' };
        if (ext === 'ppt' || ext === 'pptx') return { code: 'PPT', tone: 'doc' };
        if (ext === 'srt' || ext === 'vtt') return { code: 'SUB', tone: 'doc' };
        if (ext === 'md' || ext === 'markdown') return { code: 'MD', tone: 'md' };
        if (ext === 'txt' || ext === 'rtf') return { code: 'TXT', tone: 'txt' };
        if (['zip', 'rar', '7z', 'tar', 'gz'].includes(ext)) return { code: 'ZIP', tone: 'zip' };
        if (['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'svg'].includes(ext)) return { code: 'IMG', tone: 'img' };
        if (['csv', 'xls', 'xlsx'].includes(ext)) return { code: 'XLS', tone: 'sheet' };
        if (['js', 'ts', 'py', 'java', 'cpp', 'c', 'json', 'html', 'css'].includes(ext)) return { code: ext.toUpperCase().slice(0, 3), tone: 'code' };
        return { code: 'FILE', tone: 'default' };
    }

    function resolveDocumentTimeBucket(documentItem = {}, nowMs = Date.now()) {
        const rawTs = Number(documentItem?.updatedAt || documentItem?.createdAt || 0);
        if (!Number.isFinite(rawTs) || rawTs <= 0) {
            return 'recent';
        }
        const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;
        return (nowMs - rawTs) <= sevenDaysMs ? 'recent' : 'earlier';
    }

    function renderKnowledgeBaseDocumentRow(documentItem, options = {}) {
        const row = documentObj.createElement('div');
        row.className = 'kb-document-row';
        const selectable = options.selectable === true;
        const selected = isTopicDocumentSelected(documentItem);
        const readable = isReaderSupportedDocument(documentItem)
            && (documentItem.status === 'done' || !isImageDocument(documentItem));
        const visual = getKnowledgeBaseDocumentVisual(documentItem);
        const extBadge = inferFileExtBadge(documentItem);
        const menuOpen = state.activeSourceFileMenu?.documentId === documentItem.id;
        const processing = visual.spinning === true;
        row.dataset.documentId = String(documentItem.id || '');
        row.dataset.searchText = String(documentItem.name || '').toLowerCase();
        row.classList.toggle('kb-document-row--clickable', readable);
        row.classList.toggle('kb-document-row--active', isReaderDocumentActive(documentItem.id));
        row.classList.toggle('kb-document-row--menu-open', menuOpen);
        row.classList.toggle('kb-document-row--processing', processing);
        row.classList.toggle('kb-document-row--source-disabled', selectable && !selected);

        row.innerHTML = `
            <div class="kb-document-row__leading">
                <button
                    class="kb-document-row__menu-btn"
                    type="button"
                    data-doc-menu-button
                    title="更多操作"
                    aria-label="更多操作"
                >
                    <span class="kb-file-badge kb-file-badge--${escapeHtml(extBadge.tone)} kb-document-row__file-icon kb-document-row__file-icon--${escapeHtml(visual.tone)} ${processing ? 'kb-document-row__file-icon--spinning' : ''}" data-file-ext="${escapeHtml(extBadge.code)}">
                        ${processing ? '<span class="material-symbols-outlined">progress_activity</span>' : `<span class="kb-file-badge__code">${escapeHtml(extBadge.code)}</span>`}
                    </span>
                    <span class="material-symbols-outlined kb-document-row__menu-icon">more_vert</span>
                </button>
            </div>
            <div class="kb-document-row__body ${readable ? 'kb-document-row__body--readable' : ''}">
                <strong>${escapeHtml(documentItem.name)}</strong>
                ${documentItem.embeddingStale ? '<span class="kb-document-row__stale" title="用之前的向量模型整理，检索不准">需重新处理</span>' : ''}
            </div>
        `;

        if (selectable) {
            const checkbox = renderSourceCheckbox({
                checked: selected,
                label: selected ? `不使用 ${documentItem.name}` : `使用 ${documentItem.name}`,
                documentId: documentItem.id,
            });
            checkbox.addEventListener('click', (event) => {
                event.stopPropagation();
                void getFacade().toggleTopicSourceDocument(documentItem.id);
            });
            row.appendChild(checkbox);
        }

        row.addEventListener('mouseenter', () => {
            showSourceFileTooltip(documentItem, row);
        });
        row.addEventListener('mouseleave', () => {
            hideSourceFileTooltip();
        });

        if (readable) {
            row.addEventListener('click', () => {
                hideSourceFileTooltip();
                void openReaderDocument(documentItem.id);
            });
        }

        row.querySelector('[data-doc-menu-button]')?.addEventListener('click', (event) => {
            event.stopPropagation();
            toggleSourceFileActionMenu(documentItem, event.currentTarget);
        });

        return row;
    }

    function renderKnowledgeBaseDebugResults() {
        if (!el.knowledgeBaseDebugResults) {
            return;
        }

        const result = state.knowledgeBaseDebugResult;
        if (!result) {
            el.knowledgeBaseDebugResults.innerHTML = `<div class="empty-list-state empty-list-state--art">${unicoArtHtml('search', 'sm')}<strong>还没有检索结果</strong><span>选一份资料并输入想查的内容，这里就会显示找到的段落。</span></div>`;
            return;
        }

        if (result.mode === 'search') {
            const items = Array.isArray(result.items) ? result.items : [];
            el.knowledgeBaseDebugResults.innerHTML = `
                <div class="kb-debug-summary">
                    <strong>Search</strong>
                    <span>${escapeHtml(result.query || '')}</span>
                    <span>${items.length} hits${result.rerankApplied ? ' · rerank' : ''}${result.rerankFallbackReason ? ` · fallback: ${escapeHtml(result.rerankFallbackReason)}` : ''}</span>
                </div>
            `;

            if (items.length === 0) {
                const empty = documentObj.createElement('div');
                empty.className = 'empty-list-state';
                empty.innerHTML = '<strong>没有命中结果</strong><span>当前 query 没有检索到满足阈值的 chunk。</span>';
                el.knowledgeBaseDebugResults.appendChild(empty);
                return;
            }

            items.forEach((item) => {
                const card = documentObj.createElement('div');
                card.className = 'kb-debug-card';
                card.innerHTML = `
                    <strong>${escapeHtml(item.documentName)}</strong>
                    <span>score ${item.score}${typeof item.vectorScore === 'number' ? ` · vec ${item.vectorScore}` : ''}${typeof item.rerankScore === 'number' ? ` · rerank ${item.rerankScore}` : ''}</span>
                    ${item.sectionTitle ? `<span>${escapeHtml(item.sectionTitle)}</span>` : ''}
                    <pre>${escapeHtml(item.content || '')}</pre>
                `;
                el.knowledgeBaseDebugResults.appendChild(card);
            });
            return;
        }

        const vectorCandidates = Array.isArray(result.vectorCandidates) ? result.vectorCandidates : [];
        const finalItems = Array.isArray(result.finalItems) ? result.finalItems : [];
        el.knowledgeBaseDebugResults.innerHTML = `
            <div class="kb-debug-summary">
                <strong>Debug</strong>
                <span>${escapeHtml(result.query || '')}</span>
                <span>threshold ${result.threshold} · topK ${result.topK} · candidate ${result.candidateTopK}</span>
                <span>${result.rerankApplied ? `rerank ${escapeHtml(result.rerankModel || '')}` : 'vector only'}${result.rerankFallbackReason ? ` · fallback: ${escapeHtml(result.rerankFallbackReason)}` : ''}</span>
            </div>
        `;

        if (finalItems.length === 0) {
            const empty = documentObj.createElement('div');
            empty.className = 'empty-list-state';
            empty.innerHTML = '<strong>没有调试结果</strong><span>当前 query 没有命中满足条件的 chunk。</span>';
            el.knowledgeBaseDebugResults.appendChild(empty);
            return;
        }

        if (result.contextText) {
            const contextCard = documentObj.createElement('div');
            contextCard.className = 'kb-debug-card kb-debug-card--context';
            contextCard.innerHTML = `
                <strong>最终注入上下文</strong>
                <pre>${escapeHtml(result.contextText)}</pre>
            `;
            el.knowledgeBaseDebugResults.appendChild(contextCard);
        }

        const finalCard = documentObj.createElement('div');
        finalCard.className = 'kb-debug-card';
        finalCard.innerHTML = '<strong>最终命中</strong>';
        finalItems.forEach((item) => {
            const row = documentObj.createElement('div');
            row.className = 'kb-debug-hit';
            row.innerHTML = `
                <span>${escapeHtml(item.documentName)}${item.sectionTitle ? ` · ${escapeHtml(item.sectionTitle)}` : ''}</span>
                <span>score ${item.score}${typeof item.vectorScore === 'number' ? ` · vec ${item.vectorScore}` : ''}${typeof item.rerankScore === 'number' ? ` · rerank ${item.rerankScore}` : ''}</span>
                <pre>${escapeHtml(item.content || '')}</pre>
            `;
            finalCard.appendChild(row);
        });
        el.knowledgeBaseDebugResults.appendChild(finalCard);

        const candidateCard = documentObj.createElement('div');
        candidateCard.className = 'kb-debug-card';
        candidateCard.innerHTML = '<strong>向量候选</strong>';
        vectorCandidates.slice(0, 12).forEach((item) => {
            const row = documentObj.createElement('div');
            row.className = 'kb-debug-hit';
            row.innerHTML = `
                <span>${escapeHtml(item.documentName)}${item.sectionTitle ? ` · ${escapeHtml(item.sectionTitle)}` : ''}</span>
                <span>vec ${item.vectorScore}</span>
                <pre>${escapeHtml(item.content || '')}</pre>
            `;
            candidateCard.appendChild(row);
        });
        el.knowledgeBaseDebugResults.appendChild(candidateCard);
    }

    function renderKnowledgeBaseManager() {
        if (!el.knowledgeBaseList || !el.knowledgeBaseDocuments) {
            return;
        }

        const selectedKb = state.knowledgeBases.find((item) => item.id === state.selectedKnowledgeBaseId) || null;
        if (el.knowledgeBaseNameInput) {
            el.knowledgeBaseNameInput.value = selectedKb?.name || '';
        }
        if (el.runKnowledgeBaseSearchBtn) {
            el.runKnowledgeBaseSearchBtn.disabled = !selectedKb;
        }
        if (el.runKnowledgeBaseDebugBtn) {
            el.runKnowledgeBaseDebugBtn.disabled = !selectedKb;
        }
        if (el.knowledgeBaseSelectionSummary) {
            el.knowledgeBaseSelectionSummary.textContent = selectedKb
                ? `已选中：${selectedKb.name} · ${selectedKb.documentCount || 0} docs · ${selectedKb.failedCount || 0} failed`
                : '先创建一个 Source，再导入文档并绑定到话题。';
        }

        el.knowledgeBaseList.innerHTML = '';
        if (state.knowledgeBases.length === 0) {
            el.knowledgeBaseList.innerHTML = `<div class="empty-list-state empty-list-state--art">${unicoArtHtml('source')}<strong>还没有资料库</strong><span>新建一个资料库后，这里会显示里面的文档和状态。</span></div>`;
        } else {
            state.knowledgeBases.forEach((kb) => {
                const button = documentObj.createElement('button');
                button.type = 'button';
                button.className = `knowledge-base-item ${kb.id === state.selectedKnowledgeBaseId ? 'knowledge-base-item--active' : ''}`;
                button.innerHTML = `
                    <span class="knowledge-base-item__name">${escapeHtml(kb.name)}</span>
                    <span class="knowledge-base-item__meta">${kb.documentCount || 0} docs · ${kb.failedCount || 0} failed · ${kb.pendingCount || 0} pending</span>
                `;
                button.addEventListener('click', async () => {
                    state.selectedKnowledgeBaseId = kb.id;
                    state.knowledgeBaseDebugResult = null;
                    await getFacade().loadKnowledgeBaseDocuments(kb.id, { silent: true });
                });
                el.knowledgeBaseList.appendChild(button);
            });
        }

        if (el.renameKnowledgeBaseBtn) {
            el.renameKnowledgeBaseBtn.disabled = !selectedKb;
        }
        if (el.deleteKnowledgeBaseBtn) {
            el.deleteKnowledgeBaseBtn.disabled = !selectedKb;
        }
        if (el.importKnowledgeBaseFilesBtn) {
            el.importKnowledgeBaseFilesBtn.disabled = !selectedKb;
        }

        el.knowledgeBaseDocuments.innerHTML = '';
        if (!selectedKb) {
            el.knowledgeBaseDocuments.innerHTML = '<div class="empty-list-state"><strong>未选择 Source</strong><span>选择一个来源后即可查看文档任务状态。</span></div>';
            renderKnowledgeBaseDebugResults();
            getFacade().syncKnowledgeBasePolling();
            return;
        }

        if (state.knowledgeBaseDocuments.length === 0) {
            el.knowledgeBaseDocuments.innerHTML = `<div class="empty-list-state empty-list-state--art">${unicoArtHtml('source')}<strong>还没有文档</strong><span>导入文本、PDF 或 Word 文件后就能检索。</span></div>`;
            renderKnowledgeBaseDebugResults();
            getFacade().syncKnowledgeBasePolling();
            return;
        }

        state.knowledgeBaseDocuments.forEach((documentItem) => {
            const row = renderKnowledgeBaseDocumentRow(documentItem);
            el.knowledgeBaseDocuments.appendChild(row);
        });

        renderKnowledgeBaseDebugResults();
        getFacade().syncKnowledgeBasePolling();
    }

    function renderTopicKnowledgeBaseFiles() {
        if (!el.topicKnowledgeBaseFiles) {
            return;
        }

        const hasTopic = Boolean(state.currentSelectedItem.id && state.currentTopicId);
        const kbId = getCurrentTopicKnowledgeBaseId();

        if (!hasTopic) {
            el.topicKnowledgeBaseFiles.innerHTML = '';
            syncGroundingScopePill([]);
            getFacade().syncKnowledgeBasePolling();
            return;
        }

        rememberSourceListScrollPosition();
        el.topicKnowledgeBaseFiles.innerHTML = '';
        const uploadBtnInVaultHeader = Boolean(el.importTopicKnowledgeBaseFilesBtn?.closest?.('.v3-vault-source-actions'));
        if (el.importTopicKnowledgeBaseFilesBtn && !uploadBtnInVaultHeader) {
            el.importTopicKnowledgeBaseFilesBtn.classList.add('workspace-card__cta--list-item');
            el.topicKnowledgeBaseFiles.appendChild(el.importTopicKnowledgeBaseFilesBtn);
        }

        if (!kbId) {
            syncGroundingScopePill([]);
            getFacade().syncKnowledgeBasePolling();
            restoreSourceListScrollPosition();
            return;
        }

        if (state.topicKnowledgeBaseDocuments.length === 0) {
            syncGroundingScopePill([]);
            const emptyState = documentObj.createElement('div');
            emptyState.className = 'empty-list-state empty-list-state--compact empty-list-state--art v3-vault-empty';
            emptyState.innerHTML = `${unicoArtHtml('source', 'sm')}<strong>还没有学科资料</strong><span>上传 PDF、Word、PPTX、网课字幕（.srt/.vtt）、Markdown 或图片，点击即可阅读并向 AI 提问。</span>`;
            el.topicKnowledgeBaseFiles.appendChild(emptyState);
            getFacade().syncKnowledgeBasePolling();
            restoreSourceListScrollPosition();
            return;
        }

        syncGroundingScopePill(state.topicKnowledgeBaseDocuments);
        const staleNotice = renderStaleEmbeddingNotice(state.topicKnowledgeBaseDocuments, kbId);
        if (staleNotice) el.topicKnowledgeBaseFiles.appendChild(staleNotice);
        el.topicKnowledgeBaseFiles.appendChild(renderSelectAllTopicSourcesRow(state.topicKnowledgeBaseDocuments));

        const nowMs = Date.now();
        const recentDocs = [];
        const earlierDocs = [];
        state.topicKnowledgeBaseDocuments.forEach((documentItem) => {
            if (resolveDocumentTimeBucket(documentItem, nowMs) === 'recent') {
                recentDocs.push(documentItem);
            } else {
                earlierDocs.push(documentItem);
            }
        });

        const appendTimeGroup = (label, docs) => {
            if (!docs.length) return;
            const heading = documentObj.createElement('div');
            heading.className = 'kb-time-group__label';
            heading.textContent = label;
            el.topicKnowledgeBaseFiles.appendChild(heading);
            docs.forEach((documentItem) => {
                const row = renderKnowledgeBaseDocumentRow(documentItem, { selectable: true });
                el.topicKnowledgeBaseFiles.appendChild(row);
            });
        };

        appendTimeGroup('本周', recentDocs);
        appendTimeGroup('更早', earlierDocs);

        if (state.activeSourceFileMenu && !state.topicKnowledgeBaseDocuments.some((item) => item.id === state.activeSourceFileMenu.documentId)) {
            closeSourceFileActionMenu();
        }

        getFacade().syncKnowledgeBasePolling();
        restoreSourceListScrollPosition();
    }

    function syncCurrentTopicKnowledgeBaseControls() {
        const hasTopic = Boolean(state.currentSelectedItem.id && state.currentTopicId);
        const currentTopic = getCurrentTopic();
        const currentKbId = currentTopic?.knowledgeBaseId || '';

        if (el.currentTopicKnowledgeBaseStatus) {
            el.currentTopicKnowledgeBaseStatus.textContent = hasTopic
                ? (currentKbId ? `当前 Source：${getKnowledgeBaseName(currentKbId)}` : '当前 Source 正在自动准备')
                : '选择话题后会自动准备独立 Source';
        }

        if (el.sourcePanelBindingStatus) {
            el.sourcePanelBindingStatus.textContent = hasTopic
                ? (currentKbId ? `当前 Source：${getKnowledgeBaseName(currentKbId)}` : '当前话题 Source 准备中')
                : '选择话题后会自动切换到它自己的 Source';
        }

        if (el.currentTopicKnowledgeBaseSelect) {
            el.currentTopicKnowledgeBaseSelect.disabled = !hasTopic;
            el.currentTopicKnowledgeBaseSelect.value = currentKbId;
        }
        if (el.sourcePanelKnowledgeBaseSelect) {
            el.sourcePanelKnowledgeBaseSelect.disabled = !hasTopic;
            el.sourcePanelKnowledgeBaseSelect.value = currentKbId;
        }

        renderTopicKnowledgeBaseFiles();
    }

    return {
        closeSourceFileActionMenu,
        hideSourceFileTooltip,
        renderKnowledgeBaseDebugResults,
        renderKnowledgeBaseManager,
        renderTopicKnowledgeBaseFiles,
        syncCurrentTopicKnowledgeBaseControls,
    };
}

export {
    createSourceDom,
};
