/**
 * Pure model for UniStudy's "一节一节学" Interactive Study Companion.
 * Transforms any subject's active conversation, notes, or uploaded sources into a
 * structured section-by-section companion with learning objectives, KaTeX-ready math,
 * embedded active-recall quizzes & flashcards, and persistent progress tracking.
 */
import { stripHtmlTags } from './artifactCanvasModel.js';

const STORAGE_PREFIX = 'unistudy.companion.progress.v1:';

const BUILTIN_FLAGSHIP_COMPANIONS = Object.freeze({
    englishPastSimple: {
        id: 'companion:english-past-simple',
        moduleTitle: '一般过去时（Past Simple）核心专题',
        subtitle: '课本对话拆解 · 动词规则与不规则变形 · 考场易错陷阱',
        sections: [
            {
                id: 'en-s1',
                code: 'S1',
                title: '先看这里：一般过去时的核心时间轴与用法',
                estimatedMinutes: 4,
                objective: '学完这一节你会：准确区分「过去发生且已结束的动作」与「现在仍持续的状态」，一眼识别 yesterday / last night / in 2020 等时间信号词。',
                bodyMarkdown: [
                    '### 1. 什么时候必须用一般过去时？',
                    '- **过去某个确定时间发生的动作**：`How did you celebrate? → We celebrated at home.`',
                    '- **过去存在、现在已改变的状态**：`I didn\'t like them before, but I like them now.`',
                    '- **高频时间标志词**：`yesterday`、`last week/night`、`... ago`、`in 2023`、`just now`。',
                    '',
                    '### 2. 句型结构速记（含助动词 `did` 铁律）',
                    '- 肯定句：`主语 + 动词过去式 (V-ed / 不规则)`',
                    '- 否定句：`主语 + didn\'t + 动词原形`（**注意：`did` 出现后，实义动词立刻打回原形！**）',
                    '- 疑问句：`Did + 主语 + 动词原形 ...?`',
                ].join('\n'),
                quiz: [
                    {
                        id: 'en-q1',
                        stem: '选出完全符合一般过去时语法规则的一句：',
                        options: [
                            { id: 'A', label: 'A', text: 'Where did you ate zongzi last night?' },
                            { id: 'B', label: 'B', text: 'Where did you eat zongzi last night?' },
                            { id: 'C', label: 'C', text: 'Where do you ate zongzi last night?' },
                            { id: 'D', label: 'D', text: 'Where were you eat zongzi last night?' },
                        ],
                        correctId: 'B',
                        explanation: '疑问句中助动词 `did` 已经承担了“过去时”标记，后面的实义动词必须恢复原形 `eat`，不能再用 `ate`。',
                    },
                    {
                        id: 'en-q2',
                        stem: '对比语境：`I ___ like sweet zongzi two years ago, but now I love them.` 空白处应填：',
                        options: [
                            { id: 'A', label: 'A', text: "don't" },
                            { id: 'B', label: 'B', text: "wasn't" },
                            { id: 'C', label: 'C', text: "didn't" },
                            { id: 'D', label: 'D', text: "hadn't" },
                        ],
                        correctId: 'C',
                        explanation: '`two years ago` 明确指向过去时间，实义动词 `like` 的过去否定必须借用助动词 `didn\'t`。',
                    },
                ],
                flashcards: [
                    { id: 'en-f1', front: '助动词 `did / didn\'t` 出现后，后面的实义动词用什么形式？', back: '必须恢复**动词原形**！口诀：**“did 是照妖镜，后面动词现原形”**。' },
                    { id: 'en-f2', front: '不规则动词三连：`eat / go / buy` 的过去式分别是？', back: '`eat → ate`、`go → went`、`buy → bought`' },
                    { id: 'en-f3', front: '`be` 动词在一般过去时中的两种形态及主语搭配？', back: '`was`（用于 `I / he / she / it / 单数`），`were`（用于 `you / we / they / 复数`）。' },
                ],
            },
            {
                id: 'en-s2',
                code: 'S2',
                title: '动词过去式 4 大规则变化 + 高频不规则表',
                estimatedMinutes: 5,
                objective: '学完这一节你会：掌握直加 `-ed`、去 `e` 加 `-d`、变 `y` 为 `i` 加 `-ed`、双写尾字母加 `-ed` 四条规则，并避开 `plan → planned` 与 `study → studied` 的拼写扣分点。',
                bodyMarkdown: [
                    '### 规则动词 4 条铁律',
                    '1. **一般情况直接加 `-ed`**：`watch → watched`、`play → played`',
                    '2. **以不发音 `e` 结尾只加 `-d`**：`celebrate → celebrated`、`like → liked`',
                    '3. **辅音字母 + `y` 结尾，改 `y` 为 `i` 加 `-ed`**：`study → studied`、`carry → carried`（注意：`play` 是元音+y，直接加 `-ed`）',
                    '4. **重读闭音节（辅-元-辅）双写尾字母加 `-ed`**：`stop → stopped`、`plan → planned`',
                ].join('\n'),
                quiz: [
                    {
                        id: 'en-q3',
                        stem: '下列哪组动词的过去式拼写**全部正确**？',
                        options: [
                            { id: 'A', label: 'A', text: 'studyed / stoped / played' },
                            { id: 'B', label: 'B', text: 'studied / stopped / played' },
                            { id: 'C', label: 'C', text: 'studied / stoped / plaid' },
                            { id: 'D', label: 'D', text: 'studyed / stopped / played' },
                        ],
                        correctId: 'B',
                        explanation: '`study` 是辅音+y → `studied`；`stop` 是重读闭音节 → 双写 p 得 `stopped`；`play` 是元音+y → 直接加 `-ed` 得 `played`。',
                    },
                ],
                flashcards: [
                    { id: 'en-f4', front: '为什么 `play` 变成 `played` 而 `study` 变成 `studied`？', back: '`play` 中 `y` 前是元音字母 `a`，直接加 `-ed`；`study` 中 `y` 前是辅音字母 `d`，必须改 `y` 为 `i` 再加 `-ed`。' },
                    { id: 'en-f5', front: '`stop`、`plan`、`drop` 的过去式怎么拼写？', back: '`stopped`、`planned`、`dropped`（均为重读闭音节，双写末尾辅音字母）。' },
                ],
            },
            {
                id: 'en-s3',
                code: 'S3',
                title: '考场高频易错点与综合实战',
                estimatedMinutes: 4,
                objective: '学完这一节你会：彻底区分 `be` 动词过去式与实义动词 `did` 句型，做到完形填空与句型转换零丢分。',
                bodyMarkdown: [
                    '### 考场 Top 2 失分重灾区',
                    '- **雷区 1：把 `was/were` 和实义动词原形硬拼在一起**（❌ `I was go` → ✅ `I went`）',
                    '- **雷区 2：时间状语隐蔽在上下文里**——前一句用了 `yesterday` 或过去式动词，后一句即使没写时间词，也常常必须保持**过去时态一致**！',
                ].join('\n'),
                quiz: [
                    {
                        id: 'en-q4',
                        stem: '将肯定句 `She visited her grandparents yesterday.` 改为一般疑问句，正确的一项是：',
                        options: [
                            { id: 'A', label: 'A', text: 'Was she visited her grandparents yesterday?' },
                            { id: 'B', label: 'B', text: 'Did she visited her grandparents yesterday?' },
                            { id: 'C', label: 'C', text: 'Did she visit her grandparents yesterday?' },
                            { id: 'D', label: 'D', text: 'Does she visit her grandparents yesterday?' },
                        ],
                        correctId: 'C',
                        explanation: '实义动词 `visited` 变一般疑问句用 `Did` 提前，动词恢复原形 `visit`。',
                    },
                ],
                flashcards: [
                    { id: 'en-f6', front: '看到 `Was he play football?` 错在哪里？', back: '`play` 是实义动词，不能和 `was` 直接搭配表一般过去时，应改为 `Did he play football?`（或过去进行时 `Was he playing`）。' },
                ],
            },
        ],
    },
    probabilityPoisson: {
        id: 'companion:probability-poisson',
        moduleTitle: '概率论与统计 · Poisson 分布五件套',
        subtitle: '完整 KaTeX 公式排版 · 泊松逼近 · 考题模型识别',
        sections: [
            {
                id: 'prob-s1',
                code: 'T8.0',
                title: '先看这里：Poisson 的五件工具与考题速判',
                estimatedMinutes: 6,
                objective: '学完这一节你会：背出 Poisson 的五件工具（公式 $P(X=k)=\\frac{e^{-\\mu}\\mu^k}{k!}$；期望 = 方差 = $\\mu$；$\\mu$ 和时间成正比；独立 Poisson 相加仍是 Poisson；$n \\ge 20,\\; p \\le 0.05$ 时近似二项），并把「至多」写成 $e^{-\\mu}(\\dots)$、把「至少」写成补集。',
                bodyMarkdown: [
                    '### Poisson 分布的五件核心工具',
                    '若随机变量 $X \\sim \\text{Poisson}(\\mu)$（参数 $\\mu > 0$），则概率质量函数（PMF）为：',
                    '$$P(X = k) = \\frac{e^{-\\mu} \\mu^k}{k!}, \\quad k = 0, 1, 2, \\dots$$',
                    '1. **数字特征**：期望与方差完全相等，即 $E[X] = \\mu,\\; \\text{Var}(X) = \\mu$。',
                    '2. **时间缩放性**：若单位时间平均发生率为 $\\lambda$，则在长度为 $t$ 的区间内计数满足 $X_t \\sim \\text{Poisson}(\\lambda t)$。',
                    '3. **可加性**：若 $X \\sim \\text{Poisson}(\\mu_1)$ 与 $Y \\sim \\text{Poisson}(\\mu_2)$ 相互独立，则 $X + Y \\sim \\text{Poisson}(\\mu_1 + \\mu_2)$。',
                    '4. **二项逼近**：当 $n$ 很大、$p$ 很小（经验法则 $n \\ge 20,\\; p \\le 0.05$）时，$\\text{Binomial}(n, p) \\approx \\text{Poisson}(\\mu = np)$。',
                ].join('\n'),
                quiz: [
                    {
                        id: 'prob-q1',
                        stem: '已知 $X \\sim \\text{Poisson}(\\mu)$，则 $P(X = k)$ 的精确表达式为：',
                        options: [
                            { id: 'A', label: 'A', text: '$\\dfrac{e^{-\\mu}\\mu^k}{k!}$' },
                            { id: 'B', label: 'B', text: '$\\dfrac{e^{\\mu}\\mu^k}{k!}$' },
                            { id: 'C', label: 'C', text: '$\\binom{n}{k} p^k (1-p)^{n-k}$' },
                            { id: 'D', label: 'D', text: '$\\mu e^{-\\mu k}$' },
                        ],
                        correctId: 'A',
                        explanation: '指数项必须是负号 $e^{-\\mu}$ 以保证 $\\sum_{k=0}^{\\infty} \\frac{e^{-\\mu}\\mu^k}{k!} = e^{-\\mu}\\cdot e^{\\mu} = 1$ 归一。',
                    },
                    {
                        id: 'prob-q2',
                        stem: '某客服热线每小时平均接入 $\\lambda = 3$ 个电话，那么在连续 2 小时内「至少接到 1 个电话」的概率是：',
                        options: [
                            { id: 'A', label: 'A', text: '$e^{-6}$' },
                            { id: 'B', label: 'B', text: '$1 - e^{-6}$' },
                            { id: 'C', label: 'C', text: '$1 - e^{-3}$' },
                            { id: 'D', label: 'D', text: '$6 e^{-6}$' },
                        ],
                        correctId: 'B',
                        explanation: '2 小时的均值参数按比例缩放为 $\\mu = \\lambda t = 3 \\times 2 = 6$。用补集思想：$P(X \\ge 1) = 1 - P(X = 0) = 1 - e^{-6}$。',
                    },
                ],
                flashcards: [
                    { id: 'prob-f1', front: '$X \\sim \\text{Poisson}(\\mu)$ 的期望 $E[X]$ 和方差 $\\text{Var}(X)$ 分别是多少？', back: '两者相等：$E[X] = \\mu$，$\\text{Var}(X) = \\mu$，因此标准差为 $\\sqrt{\\mu}$。' },
                    { id: 'prob-f2', front: '独立泊松变量 $X \\sim \\text{Poi}(\\mu_1),\\; Y \\sim \\text{Poi}(\\mu_2)$ 之和服从什么分布？', back: '$X + Y \\sim \\text{Poisson}(\\mu_1 + \\mu_2)$（直接把均值相加！）。' },
                    { id: 'prob-f3', front: '看到题目问「至少 1 次 $P(X \\ge 1)$」时最快的计算技巧？', back: '立刻转成**补集**：$P(X \\ge 1) = 1 - P(X = 0) = 1 - e^{-\\mu}$。' },
                ],
            },
            {
                id: 'prob-s2',
                code: 'T8.1',
                title: '何时用 Poisson 近似二项分布？',
                estimatedMinutes: 5,
                objective: '学完这一节你会：在稀有事件抽样题中快速算出 $\\mu = np$，并准确判断近似误差边界。',
                bodyMarkdown: [
                    '### 从二项到泊松的极限桥梁',
                    '在 $n$ 次独立伯努利试验中，若单次成功概率 $p$ 极小而 $n$ 极大，令 $\\mu = np$ 保持常数，则：',
                    '$$\\lim_{n \\to \\infty} \\binom{n}{k} p^k (1-p)^{n-k} = \\frac{e^{-\\mu}\\mu^k}{k!}$$',
                    '- **适用口诀**：**大 $n$ 小 $p$**（通常 $n \\ge 20,\\; p \\le 0.05$）。',
                    '- **典型场景**：1000 个芯片中的次品数、500 页书中的印刷错字数。',
                ].join('\n'),
                quiz: [
                    {
                        id: 'prob-q3',
                        stem: '一批零件共 $n = 200$ 件，次品率 $p = 0.01$，用 Poisson 近似求恰好出现 2 件次品的概率约为：',
                        options: [
                            { id: 'A', label: 'A', text: '$2 e^{-2}$' },
                            { id: 'B', label: 'B', text: '$e^{-2}$' },
                            { id: 'C', label: 'C', text: '$4 e^{-2}$' },
                            { id: 'D', label: 'D', text: '$0.5 e^{-2}$' },
                        ],
                        correctId: 'A',
                        explanation: '$\\mu = np = 200 \\times 0.01 = 2$，代入 $P(X=2) = \\frac{e^{-2} \\cdot 2^2}{2!} = \\frac{4 e^{-2}}{2} = 2e^{-2}$。',
                    },
                ],
                flashcards: [
                    { id: 'prob-f4', front: '用 Poisson 近似 $\\text{Binomial}(n, p)$ 时参数 $\\mu$ 怎么取？', back: '$\\mu = n \\cdot p$（保持期望一致）。' },
                ],
            },
        ],
    },
});

function normalizeStudyMarkdownSource(rawText = '') {
    const text = String(rawText || '').trim();
    if (!text) return '';
    // Convert rich HTML teaching cards into readable Markdown headings/paragraphs instead of leaking raw HTML tags.
    const looksLikeHtmlCard = /<(?:!DOCTYPE|html|head|body|header|section|article|div|style|h[1-6]|p|ul|ol|li|table)\b/i.test(text)
        || /<!--[\s\S]*?-->/.test(text);
    if (!looksLikeHtmlCard) return text;
    return text
        .replace(/<!--[\s\S]*?-->/g, '')
        .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '')
        .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
        .replace(/<img\b[^>]*>/gi, '')
        .replace(/<h[1-3][^>]*>([\s\S]*?)<\/h[1-3]>/gi, (_, inner) => `\n\n## ${stripHtmlTags(inner)}\n\n`)
        .replace(/<h[4-6][^>]*>([\s\S]*?)<\/h[4-6]>/gi, (_, inner) => `\n\n### ${stripHtmlTags(inner)}\n\n`)
        .replace(/<li[^>]*>([\s\S]*?)<\/li>/gi, (_, inner) => `\n- ${stripHtmlTags(inner)}`)
        .replace(/<(?:strong|b)\b[^>]*>([\s\S]*?)<\/(?:strong|b)>/gi, (_, inner) => `**${stripHtmlTags(inner)}**`)
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<\/(?:p|div|header|section|article|blockquote|tr|footer)>/gi, '\n\n')
        .replace(/<[^>]+>/g, ' ')
        .replace(/&nbsp;/gi, ' ')
        .replace(/&lt;/gi, '<')
        .replace(/&gt;/gi, '>')
        .replace(/&amp;/gi, '&')
        .replace(/&quot;/gi, '"')
        .replace(/&#39;/gi, "'")
        .replace(/[ \t]+\n/g, '\n')
        .replace(/\n{3,}/g, '\n\n')
        .replace(/[ \t]{2,}/g, ' ')
        .trim();
}

function splitMarkdownIntoSections(markdown = '', fallbackTitle = '核心知识点') {
    const raw = normalizeStudyMarkdownSource(markdown);
    if (!raw) return [];
    const lines = raw.split(/\r?\n/);
    const chunks = [];
    let current = null;

    for (const line of lines) {
        const headingMatch = line.match(/^#{1,3}\s+(.+)$/);
        if (headingMatch) {
            if (current && (current.lines.join('\n').trim() || current.title)) {
                chunks.push(current);
            }
            current = {
                title: headingMatch[1].replace(/\*\*|`/g, '').trim(),
                lines: [],
            };
        } else {
            if (!current) {
                current = { title: fallbackTitle, lines: [] };
            }
            current.lines.push(line);
        }
    }
    if (current && (current.lines.join('\n').trim() || current.title)) {
        chunks.push(current);
    }

    return chunks
        .filter((c) => c.title && c.lines.join('\n').trim().length >= 24)
        .slice(0, 6);
}

/**
 * Build a ready-to-study Companion specification from the current subject/topic context.
 */
export function buildStudyCompanion({
    subjectName = '当前学科',
    topicTitle = '专题伴读',
    chatHistory = [],
    topicNotes = [],
    sourceDocs = [],
    presetId = '',
} = {}) {
    if (presetId === 'probabilityPoisson') {
        return {
            ...BUILTIN_FLAGSHIP_COMPANIONS.probabilityPoisson,
            subjectName: '概率论与统计 1',
            isBuiltin: true,
            isExample: true,
        };
    }
    if (presetId === 'englishPastSimple') {
        return {
            ...BUILTIN_FLAGSHIP_COMPANIONS.englishPastSimple,
            subjectName: '英语',
            isBuiltin: true,
            isExample: true,
        };
    }

    // Dynamic synthesis from real topic notes + assistant explanations + source guides!
    const sections = [];
    const savedQuizItems = [];
    const savedFlashcards = [];

    (Array.isArray(topicNotes) ? topicNotes : []).forEach((note) => {
        if (note?.quizSet?.items?.length) {
            note.quizSet.items.forEach((q, idx) => {
                savedQuizItems.push({
                    id: q.id || `note-q-${idx}`,
                    stem: q.stem || '',
                    options: Array.isArray(q.options) ? q.options : [],
                    correctId: q.correctOptionId || q.options?.[0]?.id || 'A',
                    explanation: q.explanation || '',
                });
            });
        }
        if (note?.flashcardDeck?.cards?.length) {
            note.flashcardDeck.cards.forEach((c, idx) => {
                savedFlashcards.push({
                    id: c.id || `note-f-${idx}`,
                    front: c.front || c.question || '',
                    back: c.back || c.answer || '',
                });
            });
        }
        if (note?.contentMarkdown && note.kind !== 'quiz' && note.kind !== 'flashcards') {
            const parsed = splitMarkdownIntoSections(note.contentMarkdown, note.title || '核心笔记');
            parsed.forEach((chunk) => {
                sections.push({
                    title: chunk.title,
                    bodyMarkdown: chunk.lines.join('\n').trim(),
                });
            });
        }
    });

    if (sections.length < 2) {
        const assistantMsgs = (Array.isArray(chatHistory) ? chatHistory : [])
            .filter((m) => m?.role === 'assistant' && typeof m.content === 'string' && m.content.trim().length > 60);
        assistantMsgs.slice(-3).forEach((msg, idx) => {
            const plain = stripHtmlTags(msg.content);
            const parsed = splitMarkdownIntoSections(msg.content, `${topicTitle || subjectName} · 要点 ${idx + 1}`);
            if (parsed.length > 0) {
                parsed.forEach((chunk) => sections.push({ title: chunk.title, bodyMarkdown: chunk.lines.join('\n').trim() }));
            } else if (plain.length > 40) {
                sections.push({
                    title: `${topicTitle || subjectName} · 核心精讲 ${idx + 1}`,
                    bodyMarkdown: plain.slice(0, 720),
                });
            }
        });
    }

    if (sections.length === 0 && Array.isArray(sourceDocs) && sourceDocs.length > 0) {
        sourceDocs.slice(0, 4).forEach((doc, idx) => {
            sections.push({
                title: doc.name || `学习资料 ${idx + 1}`,
                bodyMarkdown: doc.guideMarkdown || `围绕资料 **${doc.name || '已上传文档'}** 提炼的核心概念与框架，可随时点击顶部「追问」让 Unico 展开举例。`,
            });
        });
    }

    if (sections.length === 0) {
        // No notes, chat or sources yet: show the labelled example instead.
        return {
            ...BUILTIN_FLAGSHIP_COMPANIONS.probabilityPoisson,
            subjectName: '概率论与统计 1',
            isBuiltin: true,
            isExample: true,
            exampleReason: `「${subjectName}」还没有笔记、对话或资料，先看一个示例。`,
        };
    }

    const normalizedSections = sections.slice(0, 6).map((sec, idx) => {
        const plainBody = stripHtmlTags(sec.bodyMarkdown);
        const firstSentence = plainBody.split(/[。！？!?\n]/).find((s) => s.trim().length >= 8) || sec.title;
        const sectionQuiz = savedQuizItems.length > 0
            ? savedQuizItems.slice(idx * 2, idx * 2 + 2)
            : [
                {
                    id: `dyn-q-${idx}`,
                    stem: `关于「${sec.title}」，以下哪种学习检查方式最能验证你真正掌握了本节内容？`,
                    options: [
                        { id: 'A', label: 'A', text: '不看原文，用自己的话复述核心结论并举出一个新例子' },
                        { id: 'B', label: 'B', text: '把原文逐字高亮三遍但合上书不回想' },
                        { id: 'C', label: 'C', text: '直接跳过练习去看下一章' },
                    ],
                    correctId: 'A',
                    explanation: '主动回忆（Active Recall）与费曼复述能暴露理解盲区，点击右侧「追问」即可让 Unico 为本节出 3 道针对性考题！',
                },
            ];
        const sectionCards = savedFlashcards.length > 0
            ? savedFlashcards.slice(idx * 2, idx * 2 + 2)
            : [
                {
                    id: `dyn-f-${idx}`,
                    front: `核心速记：用一句话概括「${sec.title}」的关键要点？`,
                    back: firstSentence.slice(0, 140),
                },
            ];

        return {
            id: `sec-${idx + 1}`,
            code: `S${idx + 1}`,
            title: sec.title,
            estimatedMinutes: Math.max(3, Math.min(10, Math.round(plainBody.length / 120) + 2)),
            objective: `学完这一节你会：理解并复述「${sec.title}」的核心脉络（${firstSentence.slice(0, 56)}${firstSentence.length > 56 ? '…' : ''}）。`,
            bodyMarkdown: sec.bodyMarkdown,
            quiz: sectionQuiz,
            flashcards: sectionCards,
        };
    });

    return {
        id: `companion:dynamic:${subjectName}:${topicTitle}`,
        subjectName,
        moduleTitle: topicTitle || `${subjectName} 专题伴读`,
        subtitle: `基于当前学科 ${sourceDocs.length} 份资料与对话自动构建 · 支持分节自测`,
        sections: normalizedSections,
        isBuiltin: false,
        isExample: false,
    };
}

export function loadCompanionProgress(companionId, storage = globalThis.localStorage) {
    const fallback = {
        currentIndex: 0,
        completedIds: [],
        quizAnswers: {},
        knownFlashcardIds: [],
        showAll: false,
        resumeDismissed: false,
    };
    if (!companionId || !storage?.getItem) return fallback;
    try {
        const raw = storage.getItem(`${STORAGE_PREFIX}${companionId}`);
        if (!raw) return fallback;
        const parsed = JSON.parse(raw);
        return {
            currentIndex: Math.max(0, Number(parsed?.currentIndex || 0)),
            completedIds: Array.isArray(parsed?.completedIds) ? parsed.completedIds : [],
            quizAnswers: parsed?.quizAnswers && typeof parsed.quizAnswers === 'object' ? parsed.quizAnswers : {},
            knownFlashcardIds: Array.isArray(parsed?.knownFlashcardIds) ? parsed.knownFlashcardIds : [],
            showAll: parsed?.showAll === true,
            resumeDismissed: false,
        };
    } catch (_err) {
        return fallback;
    }
}

export function saveCompanionProgress(companionId, progress, storage = globalThis.localStorage) {
    if (!companionId || !storage?.setItem) return;
    try {
        storage.setItem(`${STORAGE_PREFIX}${companionId}`, JSON.stringify({
            currentIndex: Number(progress?.currentIndex || 0),
            completedIds: Array.isArray(progress?.completedIds) ? progress.completedIds : [],
            quizAnswers: progress?.quizAnswers || {},
            knownFlashcardIds: Array.isArray(progress?.knownFlashcardIds) ? progress.knownFlashcardIds : [],
            showAll: Boolean(progress?.showAll),
            updatedAt: Date.now(),
        }));
    } catch (_err) {
        // Non-blocking storage persistence
    }
}

export function listBuiltinCompanionPresets() {
    return [
        { id: 'auto', label: '按当前话题的笔记和对话' },
        { id: 'probabilityPoisson', label: '示例：概率论 · 泊松分布' },
        { id: 'englishPastSimple', label: '示例：英语 · 一般过去时' },
    ];
}
