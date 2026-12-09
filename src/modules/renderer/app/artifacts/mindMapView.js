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
    buildAutoReciteBlankMap,
    buildMindMapFlashcardPayloads,
    buildMindMapTree,
    computeMindMapLayout,
    computeMindMapMasteryHeat,
    computeSpotlightLineageIds,
    countReciteProgress,
    flattenMindMapOutline,
    mindMapTreeToMarkdown,
    splitTextByBlankRanges,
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
    concepts = [],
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
    const masteryHeatMap = computeMindMapMasteryHeat(tree, concepts);

    const viewState = {
        viewMode: 'mindmap', // 'mindmap' | 'outline'
        zoom: null,
        selectedId: tree.children?.[0]?.id || tree.id,
        focusedOutlineId: '',
        collapsedIds: new Set(),
        searchQuery: '',
        reciteMode: false,
        heatMode: false,
        spotlightMode: false,
        blankMap: {},
        revealedMap: {},
    };
    let activeKeydownHandler = null;

    function ensureAutoBlanks() {
        if (Object.keys(viewState.blankMap).length === 0) {
            viewState.blankMap = buildAutoReciteBlankMap(tree);
            viewState.revealedMap = {};
        }
    }

    function isNodeFullyHiddenInRecite(nodeId) {
        if (!viewState.reciteMode) return false;
        const ranges = viewState.blankMap[nodeId];
        if (!Array.isArray(ranges) || ranges.length === 0) return false;
        const rev = viewState.revealedMap[nodeId] || {};
        return ranges.some((_r, idx) => !rev[idx]);
    }

    function isNodeBlanked(nodeId) {
        const ranges = viewState.blankMap[nodeId];
        return Array.isArray(ranges) && ranges.length > 0;
    }

    function toggleNodeBlank(nodeId, label = '') {
        if (isNodeBlanked(nodeId)) {
            delete viewState.blankMap[nodeId];
            delete viewState.revealedMap[nodeId];
        } else if (String(label || '').trim().length >= 2) {
            viewState.blankMap[nodeId] = [{ start: 0, end: String(label).length }];
            viewState.revealedMap[nodeId] = {};
        }
    }

    function toggleRevealBlank(nodeId, rangeIndex = -1) {
        const ranges = viewState.blankMap[nodeId];
        if (!Array.isArray(ranges) || ranges.length === 0) return;
        const next = { ...(viewState.revealedMap[nodeId] || {}) };
        if (rangeIndex >= 0) {
            next[rangeIndex] = !next[rangeIndex];
        } else {
            const anyHidden = ranges.some((_r, idx) => !next[idx]);
            ranges.forEach((_r, idx) => { next[idx] = anyHidden; });
        }
        viewState.revealedMap[nodeId] = next;
    }

    function revealAllBlanks(reveal = true) {
        const nextMap = {};
        if (reveal) {
            for (const [nodeId, ranges] of Object.entries(viewState.blankMap)) {
                const entry = {};
                (ranges || []).forEach((_r, idx) => { entry[idx] = true; });
                nextMap[nodeId] = entry;
            }
        }
        viewState.revealedMap = nextMap;
    }

    function renderBlankedHtml(nodeId, label) {
        const ranges = viewState.blankMap[nodeId];
        if (!viewState.reciteMode || !Array.isArray(ranges) || ranges.length === 0) {
            return escapeHtml(label);
        }
        const rev = viewState.revealedMap[nodeId] || {};
        return splitTextByBlankRanges(label, ranges).map((seg) => {
            if (!seg.blanked) return escapeHtml(seg.text);
            const isRevealed = Boolean(rev[seg.rangeIndex]);
            return `<span class="dsh-mm-blank ${isRevealed ? 'is-revealed' : 'is-masked'}" data-mm-blank-node="${escapeHtml(nodeId)}" data-mm-blank-idx="${seg.rangeIndex}" role="button" tabindex="0" title="${isRevealed ? '点击重新遮盖' : '点击揭示背诵答案'}">${escapeHtml(seg.text)}</span>`;
        }).join('');
    }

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
        const nodes = bodyEl.querySelectorAll('.dsh-mm-node, .dsh-mm-outline-row');
        let matchCount = 0;
        nodes.forEach((nodeEl) => {
            const label = String(nodeEl.getAttribute('aria-label') || nodeEl.dataset.mmRowLabel || '').toLowerCase();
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
        const prevViewport = bodyEl.querySelector('[data-mm-viewport], [data-mm-outline]');
        const prevScrollLeft = prevViewport ? prevViewport.scrollLeft : 0;
        const prevScrollTop = prevViewport ? prevViewport.scrollTop : 0;

        const layout = computeMindMapLayout(tree, viewState.collapsedIds);
        if (viewState.zoom === null) {
            viewState.zoom = computeFitZoom(bodyEl, layout);
        }
        const outlineData = flattenMindMapOutline(tree, viewState.collapsedIds, viewState.focusedOutlineId);
        const allNodesPool = viewState.viewMode === 'outline' ? outlineData.rows : layout.nodes;
        const selectedNode = allNodesPool.find((n) => n.id === viewState.selectedId)
            || layout.nodes.find((n) => n.id === viewState.selectedId)
            || allNodesPool[0];
        if (selectedNode) {
            viewState.selectedId = selectedNode.id;
        }
        const zoomPct = Math.round(viewState.zoom * 100);
        const allBranchIds = (tree.children || []).filter((b) => Array.isArray(b.children) && b.children.length > 0).map((b) => b.id);
        const allCollapsed = allBranchIds.length > 0 && allBranchIds.every((id) => viewState.collapsedIds.has(id));
        const reciteProgress = viewState.reciteMode
            ? countReciteProgress(viewState.blankMap, viewState.revealedMap)
            : { total: 0, revealed: 0, percent: 0 };
        const selectedSpoilerHidden = selectedNode ? isNodeFullyHiddenInRecite(selectedNode.id) : false;
        const spotlightIds = viewState.spotlightMode && selectedNode
            ? computeSpotlightLineageIds(tree, selectedNode.id)
            : null;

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
                    ${layout.edges.map((edge) => {
                        const edgeDimmed = Boolean(spotlightIds && (!spotlightIds.has(edge.from) || !spotlightIds.has(edge.to)));
                        return `
                        <path
                            class="dsh-mm-edge dsh-mm-tone--${escapeHtml(edge.tone)} ${edgeDimmed ? 'is-spotlight-dimmed' : ''}"
                            d="${buildCubicPath(edge)}"
                            fill="none"
                        />
                    `;
                    }).join('')}
                </g>
                <g class="dsh-mm-nodes">
                    ${layout.nodes.map((node) => {
                        const isSelected = selectedNode && node.id === selectedNode.id;
                        const rx = node.depth === 0 ? 14 : (node.depth === 1 ? 11 : 9);
                        const labelX = node.x + (node.depth === 0 ? 18 : 14);
                        const labelY = node.y + node.height / 2 + 4.5;
                        const toggleCx = node.x + node.width - 14;
                        const toggleCy = node.y + node.height / 2;
                        const nodeHidden = isNodeFullyHiddenInRecite(node.id);
                        const nodeRevealed = viewState.reciteMode && isNodeBlanked(node.id) && !nodeHidden;
                        const nodeDimmed = Boolean(spotlightIds && !spotlightIds.has(node.id));
                        const heatInfo = viewState.heatMode ? masteryHeatMap[node.id] : null;
                        const heatClass = heatInfo ? `dsh-mm-heat--${heatInfo.tier}` : '';
                        const maskX = node.x + 8;
                        const maskW = Math.max(48, node.width - (node.hasChildren && node.depth > 0 ? 34 : 16));
                        const maskY = node.y + 6;
                        const maskH = Math.max(18, node.height - 12);
                        return `
                            <g
                                class="dsh-mm-node dsh-mm-node--d${node.depth} dsh-mm-tone--${escapeHtml(node.tone)} ${heatClass} ${isSelected ? 'is-selected' : ''} ${nodeHidden ? 'is-recite-masked' : ''} ${nodeRevealed ? 'is-recite-revealed' : ''} ${nodeDimmed ? 'is-spotlight-dimmed' : ''}"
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
                                ${heatInfo ? `<circle class="dsh-mm-heat-dot dsh-mm-heat-dot--${heatInfo.tier}" cx="${node.x + 8}" cy="${node.y + node.height / 2}" r="3.5" />` : ''}
                                ${nodeHidden ? `
                                    <rect class="dsh-mm-node__mask" x="${maskX}" y="${maskY}" width="${maskW}" height="${maskH}" rx="6" />
                                    <text class="dsh-mm-node__mask-hint" x="${maskX + maskW / 2}" y="${labelY - 0.5}" text-anchor="middle">点击揭示</text>
                                ` : `
                                    <text class="dsh-mm-node__label" x="${labelX + (heatInfo ? 4 : 0)}" y="${labelY}">${escapeHtml(node.label)}</text>
                                `}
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

        const outlineMarkup = `
            <div class="dsh-mm-outline" data-mm-outline="true">
                ${outlineData.breadcrumb.length > 1 ? `
                    <div class="dsh-mm-outline__crumb" role="navigation" aria-label="大纲聚焦路径">
                        ${outlineData.breadcrumb.map((seg, i) => `
                            <button type="button" class="dsh-mm-outline__crumb-btn ${i === outlineData.breadcrumb.length - 1 ? 'is-current' : ''}" data-mm-focus-id="${i === 0 ? '' : escapeHtml(seg.id)}">${escapeHtml(seg.label)}</button>
                            ${i < outlineData.breadcrumb.length - 1 ? '<span class="dsh-mm-outline__crumb-sep" aria-hidden="true">›</span>' : ''}
                        `).join('')}
                    </div>
                ` : ''}
                <div class="dsh-mm-outline__list" role="tree" aria-label="${escapeHtml(tree.label)} 大纲视图">
                    ${outlineData.rows.map((row) => {
                        const isSelected = selectedNode && row.id === selectedNode.id;
                        const rowHidden = isNodeFullyHiddenInRecite(row.id);
                        const rowBlanked = isNodeBlanked(row.id);
                        const rowDimmed = Boolean(spotlightIds && !spotlightIds.has(row.id));
                        const heatInfo = viewState.heatMode ? masteryHeatMap[row.id] : null;
                        const indentPx = Math.min(row.depth, 3) * 20;
                        return `
                            <div
                                class="dsh-mm-outline-row dsh-mm-outline-row--d${Math.min(row.depth, 2)} dsh-mm-tone--${escapeHtml(row.tone)} ${heatInfo ? `dsh-mm-heat--${heatInfo.tier}` : ''} ${isSelected ? 'is-selected' : ''} ${rowDimmed ? 'is-spotlight-dimmed' : ''}"
                                data-mm-outline-row="${escapeHtml(row.id)}"
                                data-mm-row-label="${escapeHtml(row.label)}"
                                style="padding-left:${12 + indentPx}px"
                                role="treeitem"
                                aria-selected="${isSelected ? 'true' : 'false'}"
                            >
                                ${row.hasChildren ? `
                                    <button type="button" class="dsh-mm-outline__chev" data-mm-toggle-id="${escapeHtml(row.id)}" aria-label="${row.isCollapsed ? '展开分支' : '折叠分支'}">${row.isCollapsed ? '▸' : '▾'}</button>
                                ` : '<span class="dsh-mm-outline__bullet" aria-hidden="true"></span>'}
                                <div class="dsh-mm-outline__main">
                                    <div class="dsh-mm-outline__line">
                                        ${heatInfo ? `<span class="dsh-mm-heat-pill dsh-mm-heat-pill--${heatInfo.tier}">${heatInfo.percent}%</span>` : ''}
                                        <span class="dsh-mm-outline__label">${renderBlankedHtml(row.id, row.label)}</span>
                                        ${row.isCollapsed && row.hiddenCount > 0 ? `<span class="dsh-mm-outline__count">+${row.hiddenCount}</span>` : ''}
                                    </div>
                                    ${row.summary && row.depth > 0 && !rowHidden ? `<p class="dsh-mm-outline__summary">${escapeHtml(row.summary)}</p>` : ''}
                                </div>
                                <div class="dsh-mm-outline__ops">
                                    ${viewState.reciteMode && row.depth > 0 ? `
                                        <button type="button" class="dsh-mm-outline__op-btn" data-mm-blank-toggle="${escapeHtml(row.id)}" data-mm-blank-label="${escapeHtml(row.label)}" title="${rowBlanked ? '取消该节点挖空' : '将此节点加入背诵挖空'}">${rowBlanked ? '取消挖空' : '挖空'}</button>
                                    ` : ''}
                                    ${row.hasChildren && row.depth === 1 ? `
                                        <button type="button" class="dsh-mm-outline__op-btn" data-mm-focus-id="${escapeHtml(row.id)}" title="仅聚焦此分支">聚焦</button>
                                    ` : ''}
                                </div>
                            </div>
                        `;
                    }).join('')}
                </div>
            </div>
        `;

        const reciteBarMarkup = viewState.reciteMode ? `
            <div class="dsh-mm-recite-bar" data-mm-recite-bar="true" role="status">
                <div class="dsh-mm-recite-bar__left">
                    <span class="dsh-mm-recite-bar__badge">背诵模式</span>
                    <div class="dsh-mm-recite-bar__track" aria-hidden="true"><span style="width:${reciteProgress.percent}%"></span></div>
                    <span class="dsh-mm-recite-bar__stat" data-mm-recite-progress="true">${reciteProgress.revealed} / ${reciteProgress.total}</span>
                </div>
                <div class="dsh-mm-recite-bar__actions">
                    <button type="button" class="dsh-mm-ctrl-btn" data-mm-project-cards="true" title="把挖空考点一键转为复习闪卡">投影为闪卡</button>
                    <button type="button" class="dsh-mm-ctrl-btn" data-mm-recite-reveal-all="true">全部揭示</button>
                    <button type="button" class="dsh-mm-ctrl-btn" data-mm-recite-hide-all="true">重新遮盖</button>
                    <button type="button" class="dsh-mm-ctrl-btn" data-mm-recite-exit="true">退出</button>
                </div>
            </div>
        ` : '';

        bodyEl.innerHTML = `
            <div class="dsh-mindmap-shell ${viewState.reciteMode ? 'is-recite-mode' : ''} ${viewState.heatMode ? 'is-heat-mode' : ''} ${viewState.spotlightMode ? 'is-spotlight-mode' : ''}">
                <div class="dsh-mm-toolbar">
                    <div class="dsh-mm-toolbar__info">
                        <div class="dsh-mm-view-switch" role="tablist" aria-label="视图切换">
                            <button type="button" class="dsh-mm-view-switch__btn ${viewState.viewMode === 'mindmap' ? 'is-active' : ''}" data-mm-view="mindmap" role="tab" aria-selected="${viewState.viewMode === 'mindmap' ? 'true' : 'false'}">导图</button>
                            <button type="button" class="dsh-mm-view-switch__btn ${viewState.viewMode === 'outline' ? 'is-active' : ''}" data-mm-view="outline" role="tab" aria-selected="${viewState.viewMode === 'outline' ? 'true' : 'false'}">大纲</button>
                        </div>
                        <button type="button" class="dsh-mm-ctrl-btn dsh-mm-recite-btn ${viewState.reciteMode ? 'is-active' : ''}" data-mm-recite-toggle="true" aria-pressed="${viewState.reciteMode ? 'true' : 'false'}" title="遮盖核心知识点进行主动回忆背诵">背诵模式</button>
                        <button type="button" class="dsh-mm-ctrl-btn dsh-mm-heat-btn ${viewState.heatMode ? 'is-active' : ''}" data-mm-heat-toggle="true" aria-pressed="${viewState.heatMode ? 'true' : 'false'}" title="按掌握度叠加薄弱/巩固/稳固热力提示">掌握热力</button>
                        <button type="button" class="dsh-mm-ctrl-btn dsh-mm-spotlight-btn ${viewState.spotlightMode ? 'is-active' : ''}" data-mm-spotlight-toggle="true" aria-pressed="${viewState.spotlightMode ? 'true' : 'false'}" title="聚光灯专注当前选中支线 (Shift+F)">聚光灯</button>
                        <button type="button" class="dsh-mm-ctrl-btn" data-mm-project-cards="true" title="将选中分支或挖空节点一键投影为复习闪卡">投影为闪卡</button>
                        ${tree.isExample ? `<span class="dsh-artifact-example-badge" data-artifact-example="true" title="${escapeHtml(exampleReason || '部分分支是通用示例，不是根据你的记录生成的')}">示例</span>` : ''}
                        <span class="dsh-mm-stats">${layout.visibleNodeCount} / ${layout.totalNodeCount} 节点</span>
                    </div>
                    <div class="dsh-mm-toolbar__controls">
                        <div class="dsh-mm-search-wrap">
                            <input type="search" class="dsh-mm-search" data-mm-search="true" value="${escapeHtml(viewState.searchQuery)}" placeholder="筛选节点…" aria-label="筛选导图节点" />
                            <span class="dsh-mm-search-count hidden" data-mm-search-count="true"></span>
                        </div>
                        ${viewState.viewMode === 'mindmap' ? `
                            <button type="button" class="dsh-mm-ctrl-btn" data-mm-zoom="-0.15" title="缩小" aria-label="缩小">−</button>
                            <span class="dsh-mm-zoom-label">${zoomPct}%</span>
                            <button type="button" class="dsh-mm-ctrl-btn" data-mm-zoom="0.15" title="放大" aria-label="放大">+</button>
                            <button type="button" class="dsh-mm-ctrl-btn" data-mm-fit="true" title="自动适应完整导图">适应</button>
                            <button type="button" class="dsh-mm-ctrl-btn" data-mm-export-svg="true" title="导出高清矢量图">矢量图</button>
                        ` : ''}
                        <button type="button" class="dsh-mm-ctrl-btn" data-mm-toggle-all="true">${allCollapsed ? '展开' : '折叠'}</button>
                    </div>
                </div>

                ${reciteBarMarkup}

                ${viewState.viewMode === 'outline'
                    ? outlineMarkup
                    : `<div class="dsh-mm-viewport" data-mm-viewport="true" title="拖动画布平移 · Ctrl+滚轮缩放 · 双击自适应">${svgMarkup}</div>`}

                ${selectedNode ? `
                    <div class="dsh-mm-inspector" data-mm-inspector="true">
                        <div class="dsh-mm-inspector__head">
                            <div class="dsh-mm-inspector__crumb">${selectedNode.path.map((seg, i) => (selectedSpoilerHidden && i === selectedNode.path.length - 1 ? '██████' : escapeHtml(seg))).join(' <span aria-hidden="true">›</span> ')}</div>
                            <strong class="dsh-mm-inspector__title">${selectedSpoilerHidden ? '已遮盖 · 先在脑中默背再揭示' : escapeHtml(selectedNode.label)}</strong>
                        </div>
                        ${selectedSpoilerHidden ? `
                            <p class="dsh-mm-inspector__summary">背诵模式已隐藏节点解析，先尝试复述核心要点，再点击下方按钮核对。</p>
                            <div class="dsh-mm-inspector__actions">
                                <button type="button" class="dsh-btn dsh-btn--primary" data-mm-reveal-selected="${escapeHtml(selectedNode.id)}">揭示答案并核对</button>
                            </div>
                        ` : `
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
                        `}
                    </div>
                ` : ''}
            </div>
        `;

        // Restore scroll position cleanly
        const viewport = bodyEl.querySelector('[data-mm-viewport], [data-mm-outline]');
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

        // Wire Mind Map ↔ Outline view toggle & Recitation Mode controls
        bodyEl.querySelectorAll('[data-mm-view]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const nextMode = btn.dataset.mmView === 'outline' ? 'outline' : 'mindmap';
                if (nextMode !== viewState.viewMode) {
                    viewState.viewMode = nextMode;
                    renderMindMap(bodyEl, helpers);
                }
            });
        });
        bodyEl.querySelector('[data-mm-recite-toggle]')?.addEventListener('click', () => {
            viewState.reciteMode = !viewState.reciteMode;
            if (viewState.reciteMode) ensureAutoBlanks();
            renderMindMap(bodyEl, helpers);
        });
        bodyEl.querySelector('[data-mm-heat-toggle]')?.addEventListener('click', () => {
            viewState.heatMode = !viewState.heatMode;
            renderMindMap(bodyEl, helpers);
        });
        bodyEl.querySelector('[data-mm-spotlight-toggle]')?.addEventListener('click', () => {
            viewState.spotlightMode = !viewState.spotlightMode;
            renderMindMap(bodyEl, helpers);
        });
        bodyEl.querySelectorAll('[data-mm-project-cards]').forEach((btn) => {
            btn.addEventListener('click', async () => {
                const cards = buildMindMapFlashcardPayloads(tree, {
                    blankMap: viewState.reciteMode ? viewState.blankMap : {},
                    selectedId: viewState.selectedId,
                    subjectName,
                    maxCards: 6,
                });
                if (cards.length === 0) {
                    helpers.ui?.showToastNotification?.('当前导图没有可投影的知识节点。', 'warning');
                    return;
                }
                if (typeof helpers.syncFsrs === 'function') {
                    for (const card of cards) {
                        await helpers.syncFsrs(card);
                    }
                }
                helpers.ui?.showToastNotification?.(`已将 ${cards.length} 个导图节点投影到复习队列，稍后可在「复习」页巩固。`, 'success');
            });
        });

        // Shift+F Spotlight Focus keyboard shortcut (cleaned up on artifact close)
        if (activeKeydownHandler && bodyEl.ownerDocument) {
            bodyEl.ownerDocument.removeEventListener('keydown', activeKeydownHandler);
        }
        activeKeydownHandler = (ev) => {
            if (!ev.shiftKey || ev.ctrlKey || ev.metaKey || ev.altKey) return;
            if (String(ev.key || '').toLowerCase() !== 'f') return;
            const tag = String(ev.target?.tagName || '').toLowerCase();
            if (tag === 'input' || tag === 'textarea' || ev.target?.isContentEditable) return;
            ev.preventDefault();
            viewState.spotlightMode = !viewState.spotlightMode;
            renderMindMap(bodyEl, helpers);
        };
        bodyEl.ownerDocument?.addEventListener('keydown', activeKeydownHandler);
        bodyEl.querySelector('[data-mm-recite-reveal-all]')?.addEventListener('click', () => {
            revealAllBlanks(true);
            renderMindMap(bodyEl, helpers);
        });
        bodyEl.querySelector('[data-mm-recite-hide-all]')?.addEventListener('click', () => {
            revealAllBlanks(false);
            renderMindMap(bodyEl, helpers);
        });
        bodyEl.querySelector('[data-mm-recite-exit]')?.addEventListener('click', () => {
            viewState.reciteMode = false;
            renderMindMap(bodyEl, helpers);
        });
        bodyEl.querySelector('[data-mm-reveal-selected]')?.addEventListener('click', (ev) => {
            const id = ev.currentTarget?.dataset?.mmRevealSelected || '';
            if (id) {
                toggleRevealBlank(id, -1);
                renderMindMap(bodyEl, helpers);
            }
        });

        // Wire Outline view specific interactions (zoom-in focus, blank clicks, manual blank toggle)
        bodyEl.querySelectorAll('[data-mm-focus-id]').forEach((btn) => {
            btn.addEventListener('click', (ev) => {
                ev.stopPropagation();
                viewState.focusedOutlineId = btn.dataset.mmFocusId || '';
                renderMindMap(bodyEl, helpers);
            });
        });
        bodyEl.querySelectorAll('[data-mm-blank-node]').forEach((spanEl) => {
            const handleFlip = (ev) => {
                ev.stopPropagation();
                const nodeId = spanEl.dataset.mmBlankNode || '';
                const idx = Number.parseInt(spanEl.dataset.mmBlankIdx || '-1', 10);
                if (!nodeId) return;
                toggleRevealBlank(nodeId, idx);
                viewState.selectedId = nodeId;
                renderMindMap(bodyEl, helpers);
            };
            spanEl.addEventListener('click', handleFlip);
            spanEl.addEventListener('keydown', (ev) => {
                if (ev.key === 'Enter' || ev.key === ' ') {
                    ev.preventDefault();
                    handleFlip(ev);
                }
            });
        });
        bodyEl.querySelectorAll('[data-mm-blank-toggle]').forEach((btn) => {
            btn.addEventListener('click', (ev) => {
                ev.stopPropagation();
                const id = btn.dataset.mmBlankToggle || '';
                const label = btn.dataset.mmBlankLabel || '';
                if (!id) return;
                toggleNodeBlank(id, label);
                renderMindMap(bodyEl, helpers);
            });
        });
        bodyEl.querySelectorAll('[data-mm-outline-row]').forEach((rowEl) => {
            rowEl.addEventListener('click', () => {
                const id = rowEl.dataset.mmOutlineRow || '';
                if (!id) return;
                viewState.selectedId = id;
                renderMindMap(bodyEl, helpers);
            });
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
            helpers.ui?.showToastNotification?.(ok ? '已导出矢量思维导图' : '导出失败', ok ? 'success' : 'error');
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
                const id = nodeEl.dataset.mmNodeId || '';
                if (viewState.reciteMode && isNodeFullyHiddenInRecite(id)) {
                    toggleRevealBlank(id, -1);
                }
                viewState.selectedId = id;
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

        // Drag-to-pan + Ctrl/Meta wheel zoom + double-click fit on SVG viewport
        const svgViewport = bodyEl.querySelector('[data-mm-viewport]');
        if (svgViewport) {
            let dragging = false;
            let startX = 0;
            let startY = 0;
            let scrollLeft = 0;
            let scrollTop = 0;
            svgViewport.addEventListener('mousedown', (ev) => {
                if (ev.target?.closest?.('[data-mm-node-id]')) return;
                dragging = true;
                svgViewport.classList.add('is-dragging');
                startX = ev.clientX;
                startY = ev.clientY;
                scrollLeft = svgViewport.scrollLeft;
                scrollTop = svgViewport.scrollTop;
            });
            svgViewport.addEventListener('mousemove', (ev) => {
                if (!dragging) return;
                svgViewport.scrollLeft = scrollLeft - (ev.clientX - startX);
                svgViewport.scrollTop = scrollTop - (ev.clientY - startY);
            });
            const endDrag = () => {
                dragging = false;
                svgViewport.classList.remove('is-dragging');
            };
            svgViewport.addEventListener('mouseup', endDrag);
            svgViewport.addEventListener('mouseleave', endDrag);
            svgViewport.addEventListener('wheel', (ev) => {
                if (!ev.ctrlKey && !ev.metaKey) return;
                ev.preventDefault();
                const delta = ev.deltaY < 0 ? 0.1 : -0.1;
                viewState.zoom = Math.max(0.5, Math.min(1.65, Number((viewState.zoom + delta).toFixed(2))));
                renderMindMap(bodyEl, helpers);
            }, { passive: false });
            svgViewport.addEventListener('dblclick', (ev) => {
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
        onCleanup: () => {
            if (activeKeydownHandler && typeof document !== 'undefined') {
                document.removeEventListener('keydown', activeKeydownHandler);
                activeKeydownHandler = null;
            }
        },
    };
}
