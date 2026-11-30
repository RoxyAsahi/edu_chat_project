/**
 * Interactive Zoomable / Pannable / Collapsible SVG Mind Map View (NotebookLM Parity).
 *
 * Upgraded with:
 * - True 2D Auto-Fit (width & height aware — zero vertical clipping!)
 * - Scroll-preserving node selection/toggling
 * - Ctrl/Meta + Wheel smooth zoom & double-click viewport to reset/fit
 * - IME-safe live node search filter (in-place SVG highlight/dim without input recreation)
 * - 1-click crisp standalone `.svg` vector export
 */
import {
    buildMindMapTree,
    computeMindMapLayout,
    mindMapTreeToMarkdown,
} from './mindMapModel.js';
import { triggerTextFileDownload } from './recallExportUtils.js';

function escapeHtml(text) {
    return String(text || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function buildCubicPath(edge) {
    const midX = Math.round((edge.x1 + edge.x2) / 2);
    return `M ${edge.x1} ${edge.y1} C ${midX} ${edge.y1}, ${midX} ${edge.y2}, ${edge.x2} ${edge.y2}`;
}

function buildStandaloneSvg(svgEl, darkMode = false) {
    if (!svgEl) return '';
    const bg = darkMode ? '#181a1f' : '#ffffff';
    const textCol = darkMode ? '#e5e7eb' : '#1f2329';
    const nodeFill = darkMode ? '#222631' : '#f7f9fc';
    const strokeCol = darkMode ? '#3f495e' : '#cbd5e1';
    const clone = svgEl.cloneNode(true);
    const style = svgEl.ownerDocument.createElementNS('http://www.w3.org/2000/svg', 'style');
    style.textContent = `
        svg { background: ${bg}; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", sans-serif; }
        .dsh-mm-edge { stroke: #6488ea; stroke-width: 1.8; fill: none; opacity: 0.72; }
        .dsh-mm-node__rect { fill: ${nodeFill}; stroke: ${strokeCol}; stroke-width: 1.2; }
        .dsh-mm-node--d0 .dsh-mm-node__rect { fill: #3964fe; stroke: #3964fe; }
        .dsh-mm-node__label { fill: ${textCol}; font-size: 12.5px; font-weight: 500; }
        .dsh-mm-node--d0 .dsh-mm-node__label { fill: #ffffff; font-weight: 700; }
        .dsh-mm-toggle__bg { fill: ${bg}; stroke: ${strokeCol}; }
        .dsh-mm-toggle__text { fill: ${textCol}; font-size: 10px; font-weight: 700; }
    `;
    clone.prepend(style);
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    return `<?xml version="1.0" encoding="UTF-8"?>\n${clone.outerHTML}`;
}

export function createMindMapArtifact({
    subjectName = '当前学科',
    topicTitle = '',
    chatHistory = [],
    topicNotes = [],
    sourceDocs = [],
    generated = null,
    exampleReason = '',
    onOpenSourceDoc = null,
    windowObj = window,
} = {}) {
    const tree = buildMindMapTree({
        subjectName,
        topicTitle,
        chatHistory,
        topicNotes,
        sourceDocs,
        generated,
    });
    const markdownOutline = mindMapTreeToMarkdown(tree);

    const viewState = {
        zoom: null,
        selectedId: tree.children?.[0]?.id || tree.id,
        collapsedIds: new Set(),
        searchQuery: '',
    };

    function computeFitZoom(bodyEl, layout) {
        const availableWidth = Math.max(360, (bodyEl?.clientWidth || 580) - 36);
        const availableHeight = Math.max(320, Math.min(440, (bodyEl?.clientHeight || 640) - 235));
        if (!layout?.width || !layout?.height) return 1;
        const scaleW = availableWidth / layout.width;
        const scaleH = availableHeight / layout.height;
        return Number(Math.max(0.58, Math.min(1, scaleW, scaleH)).toFixed(2));
    }

    function applySearchHighlight(bodyEl) {
        const query = String(viewState.searchQuery || '').trim().toLowerCase();
        const nodes = bodyEl.querySelectorAll('.dsh-mm-node');
        let matchCount = 0;
        nodes.forEach((nodeEl) => {
            const label = String(nodeEl.getAttribute('aria-label') || '').toLowerCase();
            const matched = Boolean(query) && label.includes(query);
            if (matched) matchCount += 1;
            nodeEl.classList.toggle('is-search-match', matched);
            nodeEl.classList.toggle('is-search-dimmed', Boolean(query) && !matched);
        });
        const badge = bodyEl.querySelector('[data-mm-search-count]');
        if (badge) {
            badge.textContent = query ? (matchCount ? `找到 ${matchCount} 个` : '没找到') : '';
            badge.classList.toggle('hidden', !query);
        }
    }

    function renderMindMap(bodyEl, helpers = {}) {
        const prevViewport = bodyEl.querySelector('[data-mm-viewport]');
        const prevScrollLeft = prevViewport ? prevViewport.scrollLeft : 0;
        const prevScrollTop = prevViewport ? prevViewport.scrollTop : 0;

        const layout = computeMindMapLayout(tree, viewState.collapsedIds);
        if (viewState.zoom === null) {
            viewState.zoom = computeFitZoom(bodyEl, layout);
        }
        const selectedNode = layout.nodes.find((n) => n.id === viewState.selectedId) || layout.nodes[0];
        if (selectedNode) {
            viewState.selectedId = selectedNode.id;
        }
        const zoomPct = Math.round(viewState.zoom * 100);
        const allBranchIds = (tree.children || []).filter((b) => Array.isArray(b.children) && b.children.length > 0).map((b) => b.id);
        const allCollapsed = allBranchIds.length > 0 && allBranchIds.every((id) => viewState.collapsedIds.has(id));

        const svgMarkup = `
            <svg
                class="dsh-mm-svg"
                width="${Math.round(layout.width * viewState.zoom)}"
                height="${Math.round(layout.height * viewState.zoom)}"
                viewBox="0 0 ${layout.width} ${layout.height}"
                role="img"
                aria-label="${escapeHtml(tree.label)} 交互式思维导图"
            >
                <g class="dsh-mm-edges">
                    ${layout.edges.map((edge) => `
                        <path
                            class="dsh-mm-edge dsh-mm-tone--${escapeHtml(edge.tone)}"
                            d="${buildCubicPath(edge)}"
                            fill="none"
                        />
                    `).join('')}
                </g>
                <g class="dsh-mm-nodes">
                    ${layout.nodes.map((node) => {
                        const isSelected = selectedNode && node.id === selectedNode.id;
                        const rx = node.depth === 0 ? 14 : (node.depth === 1 ? 11 : 9);
                        const labelX = node.x + (node.depth === 0 ? 18 : 14);
                        const labelY = node.y + node.height / 2 + 4.5;
                        const toggleCx = node.x + node.width - 14;
                        const toggleCy = node.y + node.height / 2;
                        return `
                            <g
                                class="dsh-mm-node dsh-mm-node--d${node.depth} dsh-mm-tone--${escapeHtml(node.tone)} ${isSelected ? 'is-selected' : ''}"
                                data-mm-node-id="${escapeHtml(node.id)}"
                                tabindex="0"
                                role="button"
                                aria-label="${escapeHtml(node.label)}"
                                aria-pressed="${isSelected ? 'true' : 'false'}"
                            >
                                <rect
                                    class="dsh-mm-node__rect"
                                    x="${node.x}"
                                    y="${node.y}"
                                    width="${node.width}"
                                    height="${node.height}"
                                    rx="${rx}"
                                />
                                <text class="dsh-mm-node__label" x="${labelX}" y="${labelY}">${escapeHtml(node.label)}</text>
                                ${node.hasChildren && node.depth > 0 ? `
                                    <g class="dsh-mm-toggle" data-mm-toggle-id="${escapeHtml(node.id)}" role="button" aria-label="${node.isCollapsed ? '展开子节点' : '折叠子节点'}">
                                        <circle cx="${toggleCx}" cy="${toggleCy}" r="10" class="dsh-mm-toggle__bg" />
                                        <text x="${toggleCx}" y="${toggleCy + 3.5}" text-anchor="middle" class="dsh-mm-toggle__text">${node.isCollapsed ? `+${node.hiddenCount}` : '−'}</text>
                                    </g>
                                ` : ''}
                            </g>
                        `;
                    }).join('')}
                </g>
            </svg>
        `;

        bodyEl.innerHTML = `
            <div class="dsh-mindmap-shell">
                <div class="dsh-mm-toolbar">
                    <div class="dsh-mm-toolbar__info">
                        <span class="dsh-mm-badge">交互式思维导图</span>${tree.isExample ? `<span class="dsh-artifact-example-badge" data-artifact-example="true" title="${escapeHtml(exampleReason || '部分分支是通用示例，不是根据你的记录生成的')}">示例</span>` : ''}
                        <span class="dsh-mm-stats">${layout.visibleNodeCount} / ${layout.totalNodeCount} 节点</span>
                    </div>
                    <div class="dsh-mm-toolbar__controls">
                        <div class="dsh-mm-search-wrap">
                            <input type="search" class="dsh-mm-search" data-mm-search="true" value="${escapeHtml(viewState.searchQuery)}" placeholder="筛选节点…" aria-label="筛选导图节点" />
                            <span class="dsh-mm-search-count hidden" data-mm-search-count="true"></span>
                        </div>
                        <button type="button" class="dsh-mm-ctrl-btn" data-mm-zoom="-0.15" title="缩小" aria-label="缩小">−</button>
                        <span class="dsh-mm-zoom-label">${zoomPct}%</span>
                        <button type="button" class="dsh-mm-ctrl-btn" data-mm-zoom="0.15" title="放大" aria-label="放大">+</button>
                        <button type="button" class="dsh-mm-ctrl-btn" data-mm-fit="true" title="自动适应完整导图">适应</button>
                        <button type="button" class="dsh-mm-ctrl-btn" data-mm-toggle-all="true">${allCollapsed ? '展开' : '折叠'}</button>
                        <button type="button" class="dsh-mm-ctrl-btn" data-mm-export-svg="true" title="导出高清矢量 SVG 图片">SVG</button>
                    </div>
                </div>

                <div class="dsh-mm-viewport" data-mm-viewport="true" title="拖动画布平移 · Ctrl+滚轮缩放 · 双击自适应">
                    ${svgMarkup}
                </div>

                ${selectedNode ? `
                    <div class="dsh-mm-inspector" data-mm-inspector="true">
                        <div class="dsh-mm-inspector__head">
                            <div class="dsh-mm-inspector__crumb">${selectedNode.path.map((seg) => escapeHtml(seg)).join(' <span aria-hidden="true">›</span> ')}</div>
                            <strong class="dsh-mm-inspector__title">${escapeHtml(selectedNode.label)}</strong>
                        </div>
                        <p class="dsh-mm-inspector__summary">${escapeHtml(selectedNode.summary || '点下面的按钮，让 Unico 围绕这个概念细讲一遍，或者出几道题帮你巩固。')}</p>
                        <div class="dsh-mm-inspector__actions">
                            <button type="button" class="dsh-btn dsh-btn--primary" data-mm-ask="explain">让 Unico 深入讲解</button>
                            <button type="button" class="dsh-btn dsh-btn--secondary" data-mm-ask="quiz">出 2 道针对性考题</button>
                            ${selectedNode.sourceDocId && typeof onOpenSourceDoc === 'function'
                                ? `<button type="button" class="dsh-btn dsh-btn--secondary" data-mm-open-source="${escapeHtml(selectedNode.sourceDocId)}">定位原文资料 ↗</button>`
                                : ''}
                            ${selectedNode.hasChildren && selectedNode.depth > 0
                                ? `<button type="button" class="dsh-btn dsh-btn--secondary" data-mm-toggle-selected="${escapeHtml(selectedNode.id)}">${selectedNode.isCollapsed ? '展开子节点' : '折叠子节点'}</button>`
                                : ''}
                        </div>
                    </div>
                ` : ''}
            </div>
        `;

        // Restore scroll position cleanly
        const viewport = bodyEl.querySelector('[data-mm-viewport]');
        if (viewport) {
            viewport.scrollLeft = prevScrollLeft;
            viewport.scrollTop = prevScrollTop;
        }
        applySearchHighlight(bodyEl);

        // IME-safe live node search filter (no DOM recreation!)
        const searchInput = bodyEl.querySelector('[data-mm-search]');
        searchInput?.addEventListener('input', () => {
            viewState.searchQuery = searchInput.value;
            applySearchHighlight(bodyEl);
        });

        // Wire toolbar controls
        bodyEl.querySelectorAll('[data-mm-zoom]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const delta = Number(btn.dataset.mmZoom || 0);
                viewState.zoom = Math.max(0.5, Math.min(1.65, Number((viewState.zoom + delta).toFixed(2))));
                renderMindMap(bodyEl, helpers);
            });
        });
        bodyEl.querySelector('[data-mm-fit]')?.addEventListener('click', () => {
            viewState.zoom = computeFitZoom(bodyEl, layout);
            renderMindMap(bodyEl, helpers);
        });
        bodyEl.querySelector('[data-mm-toggle-all]')?.addEventListener('click', () => {
            if (allCollapsed) {
                viewState.collapsedIds.clear();
            } else {
                allBranchIds.forEach((id) => viewState.collapsedIds.add(id));
            }
            renderMindMap(bodyEl, helpers);
        });
        bodyEl.querySelector('[data-mm-export-svg]')?.addEventListener('click', () => {
            const svgEl = bodyEl.querySelector('.dsh-mm-svg');
            const isDark = bodyEl.ownerDocument?.body?.classList?.contains('dark-theme');
            const payload = buildStandaloneSvg(svgEl, isDark);
            if (!payload) return;
            const safeName = String(tree.label || 'mindmap').replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 40);
            const ok = triggerTextFileDownload(`${safeName}_mindmap.svg`, payload, bodyEl.ownerDocument, windowObj, 'image/svg+xml;charset=utf-8;');
            helpers.ui?.showToastNotification?.(ok ? '已导出矢量思维导图 (.svg)' : '导出失败', ok ? 'success' : 'error');
        });

        // Wire SVG node clicks & collapse toggles
        bodyEl.querySelectorAll('[data-mm-toggle-id]').forEach((toggleEl) => {
            toggleEl.addEventListener('click', (ev) => {
                ev.stopPropagation();
                const id = toggleEl.dataset.mmToggleId || '';
                if (!id) return;
                if (viewState.collapsedIds.has(id)) {
                    viewState.collapsedIds.delete(id);
                } else {
                    viewState.collapsedIds.add(id);
                }
                renderMindMap(bodyEl, helpers);
            });
        });
        bodyEl.querySelectorAll('[data-mm-node-id]').forEach((nodeEl) => {
            const selectThisNode = () => {
                viewState.selectedId = nodeEl.dataset.mmNodeId || '';
                renderMindMap(bodyEl, helpers);
            };
            nodeEl.addEventListener('click', selectThisNode);
            nodeEl.addEventListener('keydown', (ev) => {
                if (ev.key === 'Enter' || ev.key === ' ') {
                    ev.preventDefault();
                    selectThisNode();
                }
            });
        });

        // Drag-to-pan + Ctrl/Meta wheel zoom + double-click fit on viewport
        if (viewport) {
            let dragging = false;
            let startX = 0;
            let startY = 0;
            let scrollLeft = 0;
            let scrollTop = 0;
            viewport.addEventListener('mousedown', (ev) => {
                if (ev.target?.closest?.('[data-mm-node-id]')) return;
                dragging = true;
                viewport.classList.add('is-dragging');
                startX = ev.clientX;
                startY = ev.clientY;
                scrollLeft = viewport.scrollLeft;
                scrollTop = viewport.scrollTop;
            });
            viewport.addEventListener('mousemove', (ev) => {
                if (!dragging) return;
                viewport.scrollLeft = scrollLeft - (ev.clientX - startX);
                viewport.scrollTop = scrollTop - (ev.clientY - startY);
            });
            const endDrag = () => {
                dragging = false;
                viewport.classList.remove('is-dragging');
            };
            viewport.addEventListener('mouseup', endDrag);
            viewport.addEventListener('mouseleave', endDrag);
            viewport.addEventListener('wheel', (ev) => {
                if (!ev.ctrlKey && !ev.metaKey) return;
                ev.preventDefault();
                const delta = ev.deltaY < 0 ? 0.1 : -0.1;
                viewState.zoom = Math.max(0.5, Math.min(1.65, Number((viewState.zoom + delta).toFixed(2))));
                renderMindMap(bodyEl, helpers);
            }, { passive: false });
            viewport.addEventListener('dblclick', (ev) => {
                if (ev.target?.closest?.('[data-mm-node-id]')) return;
                viewState.zoom = computeFitZoom(bodyEl, layout);
                renderMindMap(bodyEl, helpers);
            });
        }

        // Wire contextual NotebookLM inspector actions
        bodyEl.querySelector('[data-mm-ask="explain"]')?.addEventListener('click', () => {
            if (!selectedNode) return;
            const crumb = selectedNode.path.join(' → ');
            helpers.onAskUnico?.(`请结合思维导图节点「${crumb}」，用清晰直观的例子深入讲解核心原理与常见应用：`);
        });
        bodyEl.querySelector('[data-mm-ask="quiz"]')?.addEventListener('click', () => {
            if (!selectedNode) return;
            helpers.onAskUnico?.(`请围绕思维导图节点「${selectedNode.label}」，为我出 2 道由浅入深的针对性选择题并附易错点解析。`);
        });
        bodyEl.querySelector('[data-mm-open-source]')?.addEventListener('click', (ev) => {
            const docId = ev.currentTarget?.dataset?.mmOpenSource || '';
            if (docId && typeof onOpenSourceDoc === 'function') {
                onOpenSourceDoc(docId);
            }
        });
        bodyEl.querySelector('[data-mm-toggle-selected]')?.addEventListener('click', (ev) => {
            const id = ev.currentTarget?.dataset?.mmToggleSelected || '';
            if (!id) return;
            if (viewState.collapsedIds.has(id)) {
                viewState.collapsedIds.delete(id);
            } else {
                viewState.collapsedIds.add(id);
            }
            renderMindMap(bodyEl, helpers);
        });
    }

    return {
        id: `custom:mindmap:${tree.label}`,
        kind: 'mindmap',
        title: `${tree.label} · 思维导图`,
        subtitle: `知识图谱 · ${1 + (tree.children || []).reduce((n, b) => n + 1 + (b.children?.length || 0), 0)} 个节点`,
        rawContent: markdownOutline,
        renderCustom: renderMindMap,
    };
}
