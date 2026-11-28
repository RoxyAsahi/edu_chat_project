/**
 * Pure Mind Map Model & Tidy Horizontal Tree Layout Engine (NotebookLM Parity).
 *
 * Extracts a structured 3-level concept tree from the active topic's sources,
 * studio notes, and conversation stream — enriching cleanly with curated
 * curriculum graphs when the current topic is a built-in demo or lightly populated.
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

function buildCuratedEnglishPastSimpleBranches() {
    return [
        {
            id: 'br-rules',
            label: '核心构成规则',
            summary: '动词过去式用于描述过去某一确定时间发生的动作或存在的状态。',
            tone: 'indigo',
            children: [
                { id: 'lf-rules-1', label: '规则变化 +ed / +d', summary: 'walk → walked，live → lived，直接加 -ed 或以 e 结尾加 -d。' },
                { id: 'lf-rules-2', label: '辅音+y 变 ied', summary: 'study → studied，carry → carried；元音+y 直接加 -ed（play → played）。' },
                { id: 'lf-rules-3', label: '重读闭音节双写', summary: 'stop → stopped，plan → planned，末尾辅音双写后再加 -ed。' },
            ],
        },
        {
            id: 'br-irregular',
            label: '高频不规则动词',
            summary: '必须整体记忆原形与过去式，否定与疑问句中需还原为动词原形。',
            tone: 'emerald',
            children: [
                { id: 'lf-irr-1', label: 'go → went / come → came', summary: '高频位移类动词不规则变化，注意发音与拼写。' },
                { id: 'lf-irr-2', label: 'eat → ate / see → saw', summary: '日常动作类高频动词，常与 yesterday、last week 连用。' },
                { id: 'lf-irr-3', label: 'take → took / write → wrote', summary: '课本阅读高频词，搭配 did 构成疑问句时恢复原形。' },
            ],
        },
        {
            id: 'br-markers',
            label: '时间标志词信号',
            summary: '读题先圈出时间状语，是快速判断是否使用一般过去时的关键线索。',
            tone: 'amber',
            children: [
                { id: 'lf-mk-1', label: 'yesterday / last night', summary: '明确的昨日与昨晚时间锚点，动词必用过去式。' },
                { id: 'lf-mk-2', label: '… ago / in 2022', summary: '一段时间 + ago 或具体过去年份，均锁定一般过去时。' },
                { id: 'lf-mk-3', label: 'just now / this morning', summary: '刚刚发生或今早已结束的动作，注意语境是否已完结。' },
            ],
        },
        {
            id: 'br-traps',
            label: '高频易错与句式转换',
            summary: '90% 的丢分集中在助动词 did 后的动词未还原，以及 be 动词与实义动词混用。',
            tone: 'rose',
            children: [
                { id: 'lf-tr-1', label: "didn't + 动词原形", summary: "正确：didn't go；错误：didn't went（助动词已承担过去时态）。" },
                { id: 'lf-tr-2', label: 'Was / Were 与 Did 分工', summary: '句中有实义动词用 did 提问；无实义动词（形容词/地点）用 was/were。' },
                { id: 'lf-tr-3', label: 'did 疑问句语序', summary: 'Did + 主语 + 动词原形 + 其它？注意主语人称不再影响 did 形式。' },
            ],
        },
    ];
}

function buildCuratedProbabilityBranches() {
    return [
        {
            id: 'br-pmf',
            label: 'Poisson 核心公式',
            summary: '刻画单位时间或空间内稀有事件发生次数的离散分布 X ~ Poi(μ)。',
            tone: 'indigo',
            children: [
                { id: 'lf-pmf-1', label: 'P(X=k) = e⁻ᵘ μᵏ / k!', summary: '对任意非负整数 k = 0, 1, 2, …，满足概率总和 ∑P(X=k) = 1。' },
                { id: 'lf-pmf-2', label: 'E[X] = Var(X) = μ', summary: '期望与方差数值完全相等，是识别泊松分布的重要指纹特征。' },
            ],
        },
        {
            id: 'br-scale',
            label: '尺度缩放与可加性',
            summary: '齐次泊松过程在不同区间长度与多路独立来源合并时保持封闭性。',
            tone: 'emerald',
            children: [
                { id: 'lf-sc-1', label: '参数 μ 与时长 t 成正比', summary: '速率为 λ 时，长度为 t 的区间参数 μ = λt。' },
                { id: 'lf-sc-2', label: '独立相加仍为 Poisson', summary: 'X ~ Poi(μ₁) 与 Y ~ Poi(μ₂) 独立，则 X + Y ~ Poi(μ₁ + μ₂)。' },
            ],
        },
        {
            id: 'br-approx',
            label: '二项分布泊松近似',
            summary: '当试验次数极大、单次成功概率极小时，用 Poi(np) 替代 Bin(n, p)。',
            tone: 'amber',
            children: [
                { id: 'lf-ap-1', label: '经验条件 n ≥ 20 且 p ≤ 0.05', summary: '经典稀有事件近似法则，令 μ = n·p 极大简化阶乘运算。' },
                { id: 'lf-ap-2', label: '误差界与极限定理', summary: 'n→∞, p→0 且 np→μ 时，二项分布逐点收敛到泊松分布。' },
            ],
        },
        {
            id: 'br-tricks',
            label: '解题避坑与补集技巧',
            summary: '处理“至少 / 至多”不等式概率时，善用补集能把无穷求和降维为有限项。',
            tone: 'rose',
            children: [
                { id: 'lf-tk-1', label: '“至少 1 次”取补集 1 - P(X=0)', summary: 'P(X ≥ 1) = 1 - e⁻ᵘ，直接跳过无穷级数求和。' },
                { id: 'lf-tk-2', label: '先检查事件独立与无记忆', summary: '非独立或成团到达事件不能直接套用齐次 Poisson 模型。' },
            ],
        },
    ];
}

export function buildMindMapTree({
    subjectName = '当前学科',
    topicTitle = '',
    chatHistory = [],
    topicNotes = [],
    sourceDocs = [],
} = {}) {
    const safeSubject = cleanLabel(subjectName, 22) || '当前学科';
    const safeTopic = cleanLabel(topicTitle, 26);
    const combinedSignal = `${safeSubject} ${safeTopic} ${(chatHistory || []).slice(-6).map((m) => String(m?.content || '').slice(0, 200)).join(' ')}`.toLowerCase();

    const branches = [];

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
    if (notes.length > 0) {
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
    if (extractedConcepts.length >= 2) {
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

    // 4. Domain-aware curriculum enrichment so every topic gets a rich 4-branch map
    const isEnglishPast = /past simple|一般过去时|动词过去式|irregular|英语|english/.test(combinedSignal);
    const isProbability = /poisson|泊松|概率|statistics|binomial|分布|数学/.test(combinedSignal);

    let curated = [];
    if (isEnglishPast) {
        curated = buildCuratedEnglishPastSimpleBranches();
    } else if (isProbability) {
        curated = buildCuratedProbabilityBranches();
    } else if (branches.length < 3) {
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
                label: '易错点与 FSRS 巩固',
                summary: '将容易混淆的概念沉淀为闪卡与高频变式题。',
                tone: 'rose',
                children: [
                    { id: 'lf-gen-t1', label: '高频混淆概念对比', summary: '列出最容易张冠李戴的两组概念及其分界线。' },
                    { id: 'lf-gen-t2', label: '艾宾浩斯遗忘复测', summary: '把错题自动推入 FSRS 间隔复习队列，考前零遗漏。' },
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

    const rootTitle = isEnglishPast && !safeTopic
        ? 'Past Simple · 一般过去时'
        : (safeTopic && safeTopic !== '默认话题' ? safeTopic : `${safeSubject} · 知识图谱`);

    return {
        id: 'mm-root',
        label: cleanLabel(rootTitle, 26),
        summary: `当前主题「${rootTitle}」的结构化概念导图，包含 ${branches.length} 个主分支；点击任意节点即可定向追问 Unico 或生成考题。`,
        tone: 'root',
        children: branches,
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
