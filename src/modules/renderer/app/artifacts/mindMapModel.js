/**
 * Pure mind map model and tidy horizontal tree layout.
 *
 * Builds a 3-level concept tree. The knowledge branches come from the model
 * (generatedBranches, made from the student's records by artifactGeneration.js);
 * the topic's sources, notes and chat headings fill the rest. Without generated
 * branches, a generic structure is added and the tree is marked isExample.
 * Computes deterministic SVG coordinates, Bezier edges, and collapse counts.
 */

export const MINDMAP_BRANCH_TONES = ['indigo', 'emerald', 'amber', 'rose', 'sky'];

function cleanLabel(text = '', maxLen = 30) {
    const cleaned = String(text || '')
        .replace(/<[^>]+>/g, ' ')
        .replace(/[`*_>#~[\]()]/g, ' ')
        .replace(/\$+/g, '')
        .replace(/\s+/g, ' ')
        .trim();
    if (!cleaned) return '';
    return cleaned.length > maxLen ? `${cleaned.slice(0, Math.max(4, maxLen - 1)).trim()}…` : cleaned;
}

function extractHeadingsAndBullets(markdown = '', limit = 5) {
    const lines = String(markdown || '').split(/\r?\n/);
    const items = [];
    const seen = new Set();
    for (const rawLine of lines) {
        const line = rawLine.trim();
        let candidate = '';
        const hMatch = line.match(/^#{2,4}\s+(.+)$/);
        if (hMatch) {
            candidate = cleanLabel(hMatch[1], 28);
        } else {
            const boldBullet = line.match(/^[-*•\d.]+\s+\*\*([^*]{2,36})\*\*/);
            if (boldBullet) {
                candidate = cleanLabel(boldBullet[1], 28);
            }
        }
        if (candidate && candidate.length >= 2 && !seen.has(candidate.toLowerCase())) {
            seen.add(candidate.toLowerCase());
            items.push(candidate);
            if (items.length >= limit) break;
        }
    }
    return items;
}

export function buildMindMapTree({
    subjectName = '当前学科',
    topicTitle = '',
    chatHistory = [],
    topicNotes = [],
    sourceDocs = [],
    generated = null,
} = {}) {
    const safeSubject = cleanLabel(subjectName, 22) || '当前学科';
    const safeTopic = cleanLabel(topicTitle, 26);
    const generatedBranches = Array.isArray(generated?.branches) ? generated.branches.slice(0, 4) : [];
    const hasGenerated = generatedBranches.length >= 2;

    const branches = hasGenerated ? [...generatedBranches] : [];

    // 1. Grounded Source Documents branch (if topic has uploaded sources)
    const docs = Array.isArray(sourceDocs) ? sourceDocs.filter(Boolean) : [];
    if (docs.length > 0) {
        branches.push({
            id: 'br-sources',
            label: `已关联学习资料 (${docs.length})`,
            summary: '当前学科已导入的 PDF / DOCX / Markdown 来源，可供对话精准溯源引用。',
            tone: 'sky',
            children: docs.slice(0, 5).map((doc, idx) => ({
                id: `lf-src-${idx}`,
                label: cleanLabel(doc.name || `资料 ${idx + 1}`, 26),
                summary: `资料状态：${doc.status === 'done' ? '已解析入库，支持原文定位' : '等待解析'}`,
                sourceDocId: doc.id || '',
            })),
        });
    }

    // 2. Studio Notes branch (if topic has saved notes)
    const notes = Array.isArray(topicNotes) ? topicNotes.filter(Boolean) : [];
    if (!hasGenerated && notes.length > 0) {
        branches.push({
            id: 'br-notes',
            label: `学习台沉淀产物 (${notes.length})`,
            summary: '本话题下已保存的导学笔记、测验与闪卡资产。',
            tone: 'emerald',
            children: notes.slice(0, 5).map((note, idx) => ({
                id: `lf-note-${idx}`,
                label: cleanLabel(note.title || `笔记 ${idx + 1}`, 26),
                summary: cleanLabel(note.content || '点击可让 Unico 基于此笔记展开深挖或出题。', 84),
            })),
        });
    }

    // 3. Extract live headings from recent assistant messages
    const assistantMessages = (Array.isArray(chatHistory) ? chatHistory : [])
        .filter((m) => m && m.role === 'assistant' && !m.isThinking && String(m.content || '').trim().length > 40);
    const extractedConcepts = [];
    for (let i = assistantMessages.length - 1; i >= 0 && extractedConcepts.length < 4; i -= 1) {
        const heads = extractHeadingsAndBullets(assistantMessages[i].content, 4);
        heads.forEach((h) => {
            if (!extractedConcepts.includes(h) && extractedConcepts.length < 4) {
                extractedConcepts.push(h);
            }
        });
    }
    if (!hasGenerated && extractedConcepts.length >= 2) {
        branches.push({
            id: 'br-chat-core',
            label: '对话核心脉络',
            summary: '从你与 Unico 的近期对话中自动提炼的关键概念与推导步骤。',
            tone: 'indigo',
            children: extractedConcepts.map((concept, idx) => ({
                id: `lf-chat-${idx}`,
                label: concept,
                summary: `点击下方「让 Unico 深入讲解」或「出题巩固」，围绕「${concept}」继续精进。`,
            })),
        });
    }

    // 4. Generic structure, labelled 「示例」, when nothing was generated
    let curated = [];
    if (!hasGenerated && branches.length < 3) {
        curated = [
            {
                id: 'br-gen-concept',
                label: '核心概念与定义',
                summary: `梳理 ${safeSubject} 本章最底层的术语、公理与直观物理/现实意义。`,
                tone: 'indigo',
                children: [
                    { id: 'lf-gen-c1', label: '基本定义与适用边界', summary: '明确概念成立的前提条件与反例边界。' },
                    { id: 'lf-gen-c2', label: '核心模型 / 公式骨架', summary: '把零散结论压缩为可推导的主干结构。' },
                ],
            },
            {
                id: 'br-gen-method',
                label: '典型题型与解法套路',
                summary: '总结常见设问方式、条件翻译与分步拆解路径。',
                tone: 'amber',
                children: [
                    { id: 'lf-gen-m1', label: '条件识别与切入点', summary: '审题时优先圈出的关键词与隐含约束。' },
                    { id: 'lf-gen-m2', label: '多步推理校验清单', summary: '每步变形与结论合理性的快速验算方法。' },
                ],
            },
            {
                id: 'br-gen-trap',
                label: '易错点巩固',
                summary: '将容易混淆的概念沉淀为闪卡与高频变式题。',
                tone: 'rose',
                children: [
                    { id: 'lf-gen-t1', label: '高频混淆概念对比', summary: '列出最容易张冠李戴的两组概念及其分界线。' },
                    { id: 'lf-gen-t2', label: '艾宾浩斯遗忘复测', summary: '把错题自动加入复习计划，考前零遗漏。' },
                ],
            },
        ];
    }

    // Merge curated branches up to 5 total branches without duplicating labels
    const existingLabels = new Set(branches.map((b) => b.label.toLowerCase()));
    for (const cBranch of curated) {
        if (branches.length >= 5) break;
        if (!existingLabels.has(cBranch.label.toLowerCase())) {
            branches.push(cBranch);
            existingLabels.add(cBranch.label.toLowerCase());
        }
    }

    // Assign clean tones if any missing
    branches.forEach((b, idx) => {
        if (!b.tone) {
            b.tone = MINDMAP_BRANCH_TONES[idx % MINDMAP_BRANCH_TONES.length];
        }
    });

    const generatedTitle = hasGenerated ? cleanLabel(generated.title, 26) : '';
    const rootTitle = generatedTitle
        || (safeTopic && safeTopic !== '默认话题' ? safeTopic : `${safeSubject} · 知识图谱`);

    return {
        id: 'mm-root',
        label: cleanLabel(rootTitle, 26),
        summary: `当前主题「${rootTitle}」的结构化概念导图，包含 ${branches.length} 个主分支；点击任意节点即可定向追问 Unico 或生成考题。`,
        tone: 'root',
        children: branches,
        isExample: curated.length > 0,
    };
}

function countDescendants(node) {
    if (!node || !Array.isArray(node.children) || node.children.length === 0) {
        return 0;
    }
    return node.children.reduce((acc, child) => acc + 1 + countDescendants(child), 0);
}

function estimateNodeWidth(label = '', depth = 0) {
    const str = String(label || '');
    let units = 0;
    for (const ch of str) {
        units += ch.charCodeAt(0) > 127 ? 1.9 : 1.08;
    }
    const basePad = depth === 0 ? 44 : (depth === 1 ? 56 : 38);
    const charPx = depth === 0 ? 7.9 : 7.3;
    const minW = depth === 0 ? 148 : (depth === 1 ? 132 : 126);
    const maxW = depth === 0 ? 228 : (depth === 1 ? 224 : 254);
    return Math.round(Math.max(minW, Math.min(maxW, basePad + units * charPx)));
}

/**
 * Deterministic tidy horizontal left-to-right tree layout.
 */
export function computeMindMapLayout(rootNode, collapsedIds = new Set()) {
    const collapsed = collapsedIds instanceof Set ? collapsedIds : new Set(Array.isArray(collapsedIds) ? collapsedIds : []);
    const nodeHeightByDepth = [44, 36, 33];
    const colGap = 38;
    const rowGap = 12;
    const branchGap = 20;
    const padX = 18;
    const padY = 20;

    const nodes = [];
    const edges = [];

    // First compute visible subtree heights bottom-up
    function measure(node, depth, branchTone) {
        const tone = depth === 0 ? 'root' : (node.tone || branchTone || 'indigo');
        const totalChildren = Array.isArray(node.children) ? node.children.length : 0;
        const isCollapsed = collapsed.has(node.id) && totalChildren > 0;
        const visibleChildren = isCollapsed ? [] : (node.children || []);
        const width = estimateNodeWidth(node.label, depth);
        const height = nodeHeightByDepth[Math.min(depth, 2)];

        const measuredChildren = visibleChildren.map((child) => measure(child, depth + 1, tone));
        let subtreeHeight = height;
        if (measuredChildren.length > 0) {
            const gap = depth === 0 ? branchGap : rowGap;
            const childrenSum = measuredChildren.reduce((sum, item) => sum + item.subtreeHeight, 0)
                + gap * (measuredChildren.length - 1);
            subtreeHeight = Math.max(height, childrenSum);
        }

        return {
            node,
            depth,
            tone,
            width,
            height,
            isCollapsed,
            hasChildren: totalChildren > 0,
            hiddenCount: isCollapsed ? countDescendants(node) : 0,
            subtreeHeight,
            children: measuredChildren,
        };
    }

    const measuredRoot = measure(rootNode, 0, 'root');

    function place(m, x, topY, pathLabels = []) {
        const centerY = topY + m.subtreeHeight / 2;
        const y = Math.round(centerY - m.height / 2);
        const nextPath = [...pathLabels, m.node.label];
        const placed = {
            id: m.node.id,
            label: m.node.label,
            summary: m.node.summary || '',
            sourceDocId: m.node.sourceDocId || '',
            depth: m.depth,
            tone: m.tone,
            x: Math.round(x),
            y,
            width: m.width,
            height: m.height,
            centerY: Math.round(centerY),
            hasChildren: m.hasChildren,
            isCollapsed: m.isCollapsed,
            hiddenCount: m.hiddenCount,
            path: nextPath,
        };
        nodes.push(placed);

        if (m.children.length > 0) {
            const gap = m.depth === 0 ? branchGap : rowGap;
            const totalChildSpan = m.children.reduce((sum, item) => sum + item.subtreeHeight, 0)
                + gap * (m.children.length - 1);
            let cursorY = centerY - totalChildSpan / 2;
            const childX = x + m.width + colGap;

            m.children.forEach((childM) => {
                const childPlaced = place(childM, childX, cursorY, nextPath);
                edges.push({
                    id: `${placed.id}__${childPlaced.id}`,
                    fromId: placed.id,
                    toId: childPlaced.id,
                    x1: placed.x + placed.width,
                    y1: placed.centerY,
                    x2: childPlaced.x,
                    y2: childPlaced.centerY,
                    tone: childPlaced.tone,
                });
                cursorY += childM.subtreeHeight + gap;
            });
        }
        return placed;
    }

    place(measuredRoot, padX, padY, []);

    const maxX = nodes.reduce((acc, n) => Math.max(acc, n.x + n.width), 320);
    const maxY = nodes.reduce((acc, n) => Math.max(acc, n.y + n.height), 240);

    return {
        width: maxX + padX + 24,
        height: maxY + padY,
        nodes,
        edges,
        totalNodeCount: 1 + countDescendants(rootNode),
        visibleNodeCount: nodes.length,
    };
}

export function mindMapTreeToMarkdown(rootNode) {
    if (!rootNode) return '';
    const lines = [`# ${rootNode.label}（思维导图）`];
    if (rootNode.summary) {
        lines.push('', `> ${rootNode.summary}`);
    }
    (rootNode.children || []).forEach((branch) => {
        lines.push('', `## ${branch.label}`);
        if (branch.summary) {
            lines.push(branch.summary);
        }
        (branch.children || []).forEach((leaf) => {
            lines.push(`- **${leaf.label}**：${leaf.summary || ''}`.replace(/：$/, ''));
        });
    });
    return lines.join('\n');
}

/**
 * Validate, clamp, sort, and merge overlapping half-open [start, end) blank ranges.
 * Inspired by DeepStudent's `blankRanges.ts` invariant model.
 */
export function mergeBlankRanges(ranges = [], textLen = Infinity) {
    const maxLen = Number.isFinite(textLen) ? Math.max(0, Math.floor(textLen)) : Infinity;
    const valid = (Array.isArray(ranges) ? ranges : [])
        .map((r) => ({
            start: Math.max(0, Math.min(maxLen, Math.floor(Number(r?.start ?? 0)))),
            end: Math.max(0, Math.min(maxLen, Math.floor(Number(r?.end ?? 0)))),
        }))
        .filter((r) => Number.isFinite(r.start) && Number.isFinite(r.end) && r.end > r.start)
        .sort((a, b) => (a.start - b.start) || (a.end - b.end));

    const merged = [];
    for (const item of valid) {
        const prev = merged[merged.length - 1];
        if (prev && item.start <= prev.end) {
            prev.end = Math.max(prev.end, item.end);
        } else {
            merged.push({ ...item });
        }
    }
    return merged;
}

/**
 * Split text into contiguous plain and blanked segments for zero-reflow rendering.
 */
export function splitTextByBlankRanges(text = '', ranges = []) {
    const str = String(text || '');
    const merged = mergeBlankRanges(ranges, str.length);
    if (merged.length === 0) {
        return str ? [{ text: str, blanked: false, rangeIndex: -1 }] : [];
    }
    const parts = [];
    let cursor = 0;
    merged.forEach((range, idx) => {
        if (range.start > cursor) {
            parts.push({ text: str.slice(cursor, range.start), blanked: false, rangeIndex: -1 });
        }
        parts.push({ text: str.slice(range.start, range.end), blanked: true, rangeIndex: idx });
        cursor = range.end;
    });
    if (cursor < str.length) {
        parts.push({ text: str.slice(cursor), blanked: false, rangeIndex: -1 });
    }
    return parts;
}

/**
 * Pick smart default recitation cloze range(s) for a concept node label.
 * Preserves structural cue words (e.g., "定律"/"原理"/"规则" suffix or "：" prefix)
 * when present so active recall feels like real exam cloze flashcards.
 */
export function computeDefaultBlankRanges(label = '', depth = 0, nodeId = '') {
    const str = String(label || '').trim();
    if (!str || str.length < 2 || depth < 2 || String(nodeId).startsWith('lf-src-')) {
        return [];
    }
    const sepIdx = str.search(/[：:·—\-]/);
    if (sepIdx >= 2 && sepIdx < str.length - 2) {
        return [{ start: sepIdx + 1, end: str.length }];
    }
    const suffixMatch = str.match(/(定律|原理|公式|规则|方法|模型|结构|条件|规律|特点|作用)$/);
    if (suffixMatch && str.length - suffixMatch[1].length >= 2) {
        return [{ start: 0, end: str.length - suffixMatch[1].length }];
    }
    if (str.length >= 6) {
        const keepTail = Math.min(2, Math.floor(str.length / 4));
        return [{ start: 0, end: str.length - keepTail }];
    }
    return [{ start: 0, end: str.length }];
}

/**
 * Generate initial recitation blank map `{ [nodeId]: BlankRange[] }` across the tree.
 */
export function buildAutoReciteBlankMap(rootNode) {
    const map = {};
    function walk(node, depth) {
        if (!node) return;
        const ranges = computeDefaultBlankRanges(node.label, depth, node.id);
        if (ranges.length > 0) {
            map[node.id] = ranges;
        }
        (node.children || []).forEach((child) => walk(child, depth + 1));
    }
    walk(rootNode, 0);
    return map;
}

/**
 * Count total & revealed blanks for the ReciteStatusBar progress indicator.
 */
export function countReciteProgress(blankMap = {}, revealedMap = {}) {
    let total = 0;
    let revealed = 0;
    for (const [nodeId, ranges] of Object.entries(blankMap || {})) {
        if (!Array.isArray(ranges) || ranges.length === 0) continue;
        const nodeRev = revealedMap?.[nodeId] || {};
        ranges.forEach((_r, idx) => {
            total += 1;
            if (nodeRev[idx]) revealed += 1;
        });
    }
    const percent = total > 0 ? Math.round((revealed / total) * 100) : 100;
    return { total, revealed, percent };
}

/**
 * Flatten mind map tree into single-source interactive Outline rows,
 * with optional Zoom-In subtree focus and breadcrumb trail.
 */
export function flattenMindMapOutline(rootNode, collapsedIds = new Set(), focusedNodeId = '') {
    const collapsed = collapsedIds instanceof Set ? collapsedIds : new Set(Array.isArray(collapsedIds) ? collapsedIds : []);
    let focusRoot = rootNode;
    let breadcrumb = rootNode ? [{ id: rootNode.id, label: rootNode.label }] : [];

    if (rootNode && focusedNodeId && focusedNodeId !== rootNode.id) {
        const stack = [];
        function findTarget(node) {
            stack.push({ id: node.id, label: node.label });
            if (node.id === focusedNodeId) {
                focusRoot = node;
                breadcrumb = [...stack];
                return true;
            }
            for (const child of (node.children || [])) {
                if (findTarget(child)) return true;
            }
            stack.pop();
            return false;
        }
        findTarget(rootNode);
    }

    const rows = [];
    function visit(node, depth, branchTone, pathLabels) {
        if (!node) return;
        const tone = depth === 0 && node.id === rootNode?.id ? 'root' : (node.tone || branchTone || 'indigo');
        const children = Array.isArray(node.children) ? node.children : [];
        const hasChildren = children.length > 0;
        const isCollapsed = hasChildren && collapsed.has(node.id) && node.id !== focusRoot?.id;
        const nextPath = [...pathLabels, node.label];
        rows.push({
            id: node.id,
            label: node.label,
            summary: node.summary || '',
            sourceDocId: node.sourceDocId || '',
            depth,
            tone,
            hasChildren,
            isCollapsed,
            hiddenCount: isCollapsed ? countDescendants(node) : 0,
            path: nextPath,
        });
        if (!isCollapsed) {
            children.forEach((child) => visit(child, depth + 1, tone, nextPath));
        }
    }

    if (focusRoot) {
        visit(focusRoot, 0, focusRoot.tone || 'root', []);
    }

    return { focusRoot, breadcrumb, rows };
}

/**
 * Compute the set of node IDs belonging to the spotlight lineage of `targetId`
 * (all ancestors up to root + targetId itself + all descendants).
 * Powers DeepStudent v0.20.23's Shift+F Spotlight Focus mode.
 */
export function computeSpotlightLineageIds(rootNode, targetId = '') {
    const ids = new Set();
    if (!rootNode || !targetId) return ids;

    function collectDescendants(node) {
        if (!node) return;
        ids.add(node.id);
        for (const child of (node.children || [])) {
            collectDescendants(child);
        }
    }

    function findPath(node) {
        if (!node) return false;
        if (node.id === targetId) {
            collectDescendants(node);
            return true;
        }
        for (const child of (node.children || [])) {
            if (findPath(child)) {
                ids.add(node.id);
                return true;
            }
        }
        return false;
    }

    findPath(rootNode);
    return ids;
}

/**
 * Map learner concept mastery scores onto mind map nodes for the Mastery Heat Overlay.
 * Matches concept labels against node labels/summaries; falls back gracefully for unmatched nodes.
 */
export function computeMindMapMasteryHeat(rootNode, concepts = []) {
    const heat = {};
    if (!rootNode) return heat;
    const conceptList = (Array.isArray(concepts) ? concepts : [])
        .filter((c) => c && (c.label || c.id))
        .map((c) => ({
            label: String(c.label || c.id || '').trim().toLowerCase(),
            mastery: Math.max(0, Math.min(1, Number(c.mastery ?? 0.5))),
            rawLabel: String(c.label || c.id || '').trim(),
        }))
        .filter((c) => c.label.length >= 2);

    const toTier = (m) => (m < 0.5 ? 'weak' : (m < 0.75 ? 'growing' : 'mastered'));

    function visit(node, depth) {
        if (!node) return;
        if (depth > 0) {
            const hay = `${node.label || ''} ${node.summary || ''}`.toLowerCase();
            let best = null;
            for (const c of conceptList) {
                if (hay.includes(c.label) || c.label.includes(String(node.label || '').toLowerCase())) {
                    if (!best || c.mastery < best.mastery) best = c;
                }
            }
            if (best) {
                heat[node.id] = {
                    mastery: best.mastery,
                    percent: Math.round(best.mastery * 100),
                    tier: toTier(best.mastery),
                    conceptLabel: best.rawLabel,
                };
            } else if (/易错|混淆|误区|陷阱|遗忘/.test(node.label || '')) {
                heat[node.id] = { mastery: 0.42, percent: 42, tier: 'weak', conceptLabel: node.label };
            } else if (/核心|定理|公式|定义|原理|规律/.test(node.label || '')) {
                heat[node.id] = { mastery: 0.64, percent: 64, tier: 'growing', conceptLabel: node.label };
            } else if (depth >= 2) {
                heat[node.id] = { mastery: 0.82, percent: 82, tier: 'mastered', conceptLabel: node.label };
            }
        }
        for (const child of (node.children || [])) {
            visit(child, depth + 1);
        }
    }

    visit(rootNode, 0);
    return heat;
}

/**
 * Project mind map nodes (prioritizing recited/blanked nodes, or selected subtree)
 * into structured spaced-repetition flashcard payloads for 1-click deck projection.
 */
export function buildMindMapFlashcardPayloads(rootNode, {
    blankMap = {},
    selectedId = '',
    subjectName = '综合',
    maxCards = 6,
} = {}) {
    if (!rootNode) return [];
    const allNodes = [];
    function flatten(node, depth, parentLabel) {
        if (!node) return;
        allNodes.push({ node, depth, parentLabel });
        for (const child of (node.children || [])) {
            flatten(child, depth + 1, node.label);
        }
    }
    flatten(rootNode, 0, '');

    const blankIds = Object.keys(blankMap || {}).filter((id) => Array.isArray(blankMap[id]) && blankMap[id].length > 0);
    let chosen = [];
    if (blankIds.length > 0) {
        const blankSet = new Set(blankIds);
        chosen = allNodes.filter((entry) => entry.depth > 0 && blankSet.has(entry.node.id));
    } else if (selectedId && selectedId !== rootNode.id) {
        const lineage = computeSpotlightLineageIds(rootNode, selectedId);
        chosen = allNodes.filter((entry) => entry.depth > 0 && lineage.has(entry.node.id) && (entry.node.id === selectedId || entry.depth >= 2));
    }
    if (chosen.length === 0) {
        chosen = allNodes.filter((entry) => entry.depth >= 2);
    }
    if (chosen.length === 0) {
        chosen = allNodes.filter((entry) => entry.depth === 1);
    }

    return chosen.slice(0, maxCards).map(({ node, parentLabel }) => {
        const childHints = (node.children || []).map((c) => c.label).filter(Boolean);
        const front = parentLabel
            ? `【${rootNode.label} · ${parentLabel}】请复述并解释关键概念：「${node.label}」`
            : `【${rootNode.label}】请复述并解释核心概念：「${node.label}」`;
        const backParts = [];
        if (node.summary) backParts.push(node.summary);
        if (childHints.length > 0) backParts.push(`下属要点：${childHints.join('、')}`);
        const back = backParts.join('\n') || `${node.label}（来自思维导图「${rootNode.label}」）`;
        return {
            title: node.label,
            conceptLabel: node.label,
            subject: subjectName || '综合',
            front,
            back,
            rating: 2,
        };
    });
}
