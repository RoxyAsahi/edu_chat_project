/**
 * Structured K-12 Study Note Templates & Inline Note Refinement Model (Zero DOM).
 *
 * Inspired by DeepStudent's Note Templates (Cornell / Mistake / Exam / Reading)
 * and Inline Note Copilot Bar, tailored for UniStudy's Markdown editor and
 * paired natively with `Ctrl+Shift+M` Active Recall Masking (`**bold**` key terms).
 */

export const NOTE_TEMPLATES = Object.freeze([
    {
        id: 'cornell',
        label: '康奈尔听课',
        badge: '课堂精记',
        summary: '线索自测问题 + 详记核心结论（自动加粗支持背诵遮罩）+ 一句话总结',
        defaultTitle: '康奈尔听课笔记 · {{title}}',
        body: [
            '# {{title}}（康奈尔听课笔记）',
            '',
            '> 日期：{{date}} ｜ 状态：学习中 ｜ 提示：下方 **加粗结论** 可在预览页点「背诵遮罩」直接自测',
            '',
            '## 左侧线索（课后遮住正文，只看问题自测）',
            '- [ ] 本节课最核心的 **定义 / 定理** 是什么？适用前提有哪些？',
            '- [ ] 老师反复强调的 **易错临界点** 怎么避坑？',
            '- [ ] 这节知识与之前学过的哪块内容直接相连？',
            '',
            '## 课堂详记（关键结论用 **加粗** 标记）',
            '1. **核心概念 / 公式**：`在此填入核心表达式或定义`',
            '2. **适用条件与边界**：必须同时满足 **前提条件一** 与 **前提条件二**',
            '3. **典型例题思路**：审题抓关键词 → 第一步转化 → 验算收尾',
            '',
            '## 一句话总结（用自己的话收束全课）',
            '> 本节课一句话规律：**……**',
        ].join('\n'),
    },
    {
        id: 'mistake',
        label: '错题四维复盘',
        badge: '考后提分',
        summary: '原题 + 错解 + 四维错因勾选（概念/思路/计算/粗心）+ ≤3步正解 + 母题规律',
        defaultTitle: '错题复盘 · {{title}}',
        body: [
            '# 错题四维复盘 · {{title}}',
            '',
            '> 日期：{{date}} ｜ 复盘目标：彻底告别同类失分',
            '',
            '## 1. 原题与我的解法',
            '- **原题摘录**：',
            '- **我当时的做法**：',
            '',
            '## 2. 四维错因诊断（勾选首要原因）',
            '- [ ] **A 类 · 概念不清**：定义、定理前提或公式记混',
            '- [ ] **B 类 · 思路不清**：缺少关键转化/辅助线切入点',
            '- [ ] **C 类 · 计算失误**：移项符号、约分或单位换算出错',
            '- [ ] **D 类 · 粗心漏条件**：看漏限定词或边界等号',
            '',
            '## 3. ≤3 步规范思路',
            '1. **审题翻译**：',
            '2. **关键突破**：',
            '3. **检验收尾**：',
            '',
            '## 4. 同构母题规律（下次看到什么信号就触发？）',
            '- 题眼信号：**看到……条件，优先联想到……方法**',
            '- 防坑红线：**绝不再漏检……边界条件**',
        ].join('\n'),
    },
    {
        id: 'exam',
        label: '应试考点速记',
        badge: '考前冲刺',
        summary: '高频定理 + 必避陷阱清单 + 考场时间红线，切换预览一键遮罩背诵',
        defaultTitle: '考点速记 · {{title}}',
        body: [
            '# 考前考点速记 · {{title}}',
            '',
            '> 日期：{{date}} ｜ 适用：单元测 / 期中期末 / 中高考冲刺',
            '',
            '## 高频必背定理与公式',
            '- 核心一：**定理名称** → `公式或核心结论`（前提：**适用条件**）',
            '- 核心二：**定理名称** → `公式或核心结论`（前提：**适用条件**）',
            '',
            '## 高频丢分陷阱清单',
            '| 易错点 | 常见错法 | 正确规范 |',
            '| --- | --- | --- |',
            '| 边界/单位 | 忽略定义域或单位未换算 | **先标定义域与国际单位** |',
            '| 审题陷阱 | 看漏「不正确/至少」 | **圈出限定词再动笔** |',
            '',
            '## 考场时间分配提醒',
            '- 基础题稳拿分，单题卡壳超 **3 分钟** 先标记跳过，全部做完再回头攻坚。',
        ].join('\n'),
    },
    {
        id: 'compare',
        label: '易混概念对比',
        badge: '辨析防混',
        summary: '4 列 Markdown 结构化对比表，一眼看清易混概念的边界与反例',
        defaultTitle: '概念对比 · {{title}}',
        body: [
            '# 易混概念对比表 · {{title}}',
            '',
            '> 日期：{{date}} ｜ 用对比消除“好像差不多”的模糊区',
            '',
            '| 比较维度 | 概念 A | 概念 B |',
            '| --- | --- | --- |',
            '| **核心定义** | **填入概念 A 定义** | **填入概念 B 定义** |',
            '| **适用前提** | 条件 A | 条件 B |',
            '| **典型反例** | 何时不能用 A | 何时不能用 B |',
            '| **速记口诀** | 一句话区分 A | 一句话区分 B |',
            '',
            '## 综合判别例题',
            '- 判断题眼：当题目出现 **关键信号** 时，应选概念 A 而非概念 B。',
        ].join('\n'),
    },
    {
        id: 'reading',
        label: '课文材料精读',
        badge: '语英史政',
        summary: '主旨脉络 + 重点词句/意象赏析 + 考题采分点关联，适合中英文阅读与文言文',
        defaultTitle: '精读笔记 · {{title}}',
        body: [
            '# 课文与材料精读 · {{title}}',
            '',
            '> 日期：{{date}} ｜ 文本细读 → 手法提炼 → 考题迁移',
            '',
            '## 一、背景与核心主旨',
            '- **作者 / 出处**：',
            '- **中心主旨**：用一句话概括本文表达了 **什么观点或情感**',
            '',
            '## 二、结构层次拆解',
            '1. **起（引入/铺垫）**：',
            '2. **承转（推进/转折）**：',
            '3. **合（升华/收束）**：',
            '',
            '## 三、重点词句、意象与手法赏析',
            '- 关键词句：`摘录原句` → 运用了 **修辞 / 表现手法**，写出了……，表达了……',
            '- 文言实词 / 英文地道搭配：**词条** ＝ 语境义与迁移用法',
            '',
            '## 四、可能考法与我的思考',
            '- [ ] 如果考作用题或赏析题，我的 **3 个采分点** 分别是……',
        ].join('\n'),
    },
    {
        id: 'feynman',
        label: '费曼输出卡',
        badge: '以教促学',
        summary: '逼自己用大白话讲清楚，把卡壳处精准标出并补齐完整逻辑链',
        defaultTitle: '费曼输出 · {{title}}',
        body: [
            '# 费曼输出卡 · {{title}}',
            '',
            '> 日期：{{date}} ｜ 检验标准：能不能让低一年级的同学一次听懂？',
            '',
            '## 1. 用大白话讲一遍（不照抄课本定义）',
            '如果要向同学解释这个概念，我会这样打比方：**……**',
            '',
            '## 2. 刚才讲到哪里卡壳了？',
            '- 卡点 1：**为什么……这一步一定成立？**',
            '- 卡点 2：**如果把条件改成……结论还会成立吗？**',
            '',
            '## 3. 查漏补缺后的完整逻辑链',
            '- 起点条件 → **中间桥梁** → 最终结论',
        ].join('\n'),
    },
]);

export const NOTE_COPILOT_ACTIONS = Object.freeze([
    {
        id: 'highlight_recall',
        label: '一键标重点',
        hint: '自动为冒号/箭头后的核心结论加上 **加粗**，切到预览即可用「背诵遮罩」自测',
        localOnly: true,
    },
    {
        id: 'derive',
        label: '推导补全',
        hint: '请 Unico 检查笔记中跳过的推导步骤与隐含前提条件',
        localOnly: false,
    },
    {
        id: 'table',
        label: '提炼对比表',
        hint: '请 Unico 把笔记要点整理为易混概念 Markdown 对比表格',
        localOnly: false,
    },
    {
        id: 'boundary_check',
        label: '边界查漏追问',
        hint: '不改动原文，生成 3 个针对边界条件与反例的自测追问',
        localOnly: false,
    },
]);

export function formatLocalDateKey(now = new Date()) {
    const d = now instanceof Date ? now : new Date(now);
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function getNoteTemplate(templateId = '') {
    return NOTE_TEMPLATES.find((t) => t.id === templateId) || NOTE_TEMPLATES[0];
}

export function renderNoteTemplate(templateId = 'cornell', { title = '', now = new Date() } = {}) {
    const tpl = getNoteTemplate(templateId);
    const cleanTitle = String(title || '').trim() || '本节专题';
    const dateKey = formatLocalDateKey(now);
    return {
        id: tpl.id,
        label: tpl.label,
        title: tpl.defaultTitle.replace(/\{\{title\}\}/g, cleanTitle).replace(/\{\{date\}\}/g, dateKey),
        content: tpl.body.replace(/\{\{title\}\}/g, cleanTitle).replace(/\{\{date\}\}/g, dateKey),
    };
}

/**
 * Apply a structured template into the editor draft without silently destroying existing writing.
 * - If current body is empty, fills title (if blank/default) and replaces body cleanly.
 * - If current body has content, appends below a horizontal rule unless `forceReplace: true`.
 */
export function applyNoteTemplateToDraft({
    currentTitle = '',
    currentContent = '',
    templateId = 'cornell',
    forceReplace = false,
    now = new Date(),
} = {}) {
    const trimmedTitle = String(currentTitle || '').trim();
    const isDefaultTitle = !trimmedTitle || /^未命名笔记|^新建笔记|^笔记\s*\d*/.test(trimmedTitle);
    const rendered = renderNoteTemplate(templateId, {
        title: isDefaultTitle ? '' : trimmedTitle,
        now,
    });
    const trimmedBody = String(currentContent || '').trim();
    const nextTitle = isDefaultTitle ? rendered.title : trimmedTitle;

    if (!trimmedBody || forceReplace) {
        return {
            title: nextTitle,
            content: rendered.content,
            mode: 'filled',
            templateLabel: rendered.label,
        };
    }

    return {
        title: nextTitle,
        content: `${trimmedBody}\n\n---\n\n${rendered.content}`,
        mode: 'appended',
        templateLabel: rendered.label,
    };
}

/**
 * Deterministic offline emphasis enhancer: wraps key phrases after `：` / `:` / `→` / `=`
 * inside list items into `**...**` when not already emphasized, immediately unlocking
 * Preview mode's `背诵遮罩` (`Ctrl+Shift+M`).
 */
export function autoHighlightRecallTerms(markdown = '') {
    const text = String(markdown || '');
    if (!text.trim()) {
        return { content: text, highlightedCount: 0 };
    }
    let count = 0;
    const lines = text.split('\n');
    let inFence = false;
    const nextLines = lines.map((line) => {
        if (/^\s*```/.test(line)) {
            inFence = !inFence;
            return line;
        }
        if (inFence || /^\s*#{1,6}\s/.test(line) || /^\s*\|/.test(line)) {
            return line;
        }
        // Skip lines that already have bold or inline code emphasis
        if (/\*\*[^*]{2,}\*\*|`[^`]{2,}`/.test(line)) {
            return line;
        }
        // Highlight definition/conclusion tails in bullet or numbered lines (`- 概念：结论`)
        const m = line.match(/^(\s*(?:[-*+]|\d+\.)\s+[^：:→]{1,20}[：:→]\s*)([^\n]{2,64})$/);
        if (m) {
            const tail = m[2].trim();
            if (tail.length >= 2 && !tail.startsWith('[') && !tail.startsWith('http')) {
                count += 1;
                return `${m[1]}**${tail}**`;
            }
        }
        return line;
    });
    return {
        content: nextLines.join('\n'),
        highlightedCount: count,
    };
}

/**
 * Build a focused, non-destructive Unico prompt for the 3 AI-backed note refinement actions.
 */
export function buildNoteCopilotPrompt(actionId = 'derive', { title = '', content = '' } = {}) {
    const cleanTitle = String(title || '').trim() || '当前学习笔记';
    const cleanBody = String(content || '').trim().slice(0, 2600);
    if (!cleanBody) return '';

    if (actionId === 'table') {
        return `请把下面这份「${cleanTitle}」笔记里的核心概念与易混点，提炼为一张清晰的 Markdown 对比表格（包含维度、适用条件、典型反例），并将最关键的结论用 **加粗** 标出方便我开启背诵遮罩：\n\n${cleanBody}`;
    }
    if (actionId === 'boundary_check') {
        return `请仔细阅读下面这份「${cleanTitle}」笔记，**不要改写我的原文**，而是针对其中最容易被忽视的前提条件、边界反例或逻辑漏洞，提出 3 个直击要害的自测追问（每题附简短查漏提示）：\n\n${cleanBody}`;
    }
    return `请检查下面这份「${cleanTitle}」笔记中的推导与论述，帮我补全跳过的中间步骤、隐含定义域/适用条件以及 1 个最容易丢分的细节（重点用 **加粗** 标出）：\n\n${cleanBody}`;
}
