/**
 * NotebookLM 2026 "Exam Study Guide & Cheat Sheet" ("考前速查") Pure Model.
 *
 * Synthesizes an active-recall briefing document containing:
 *  - Core Takeaways (with KaTeX support)
 *  - Searchable Key Terms Glossary
 *  - High-Frequency Exam Traps (Wrong vs Right comparison)
 *  - Revealable Short-Answer Active Recall Prompts
 */

function cleanText(raw = '', maxLen = 140) {
    const cleaned = String(raw || '')
        .replace(/<[^>]+>/g, ' ')
        .replace(/[`*_>#~[\]()]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    if (!cleaned) return '';
    return cleaned.length > maxLen ? `${cleaned.slice(0, Math.max(8, maxLen - 1)).trim()}…` : cleaned;
}

function buildEnglishPastSimpleBriefing(sourceNames = []) {
    return {
        title: 'Past Simple 一般过去时 · 考前速查指南',
        subtitle: sourceNames.length > 0 ? `基于 ${sourceNames.length} 份学科资料与课堂重点生成` : '核心规则 · 不规则词表 · 避坑速查',
        takeaways: [
            '**时态定义**：描述过去某一确定时间发生的动作或状态，句中常带明确时间锚点（`yesterday` / `last week` / `… ago`）。',
            '**「一张过去车票」铁律**：助动词 `did / didn\'t` 已承担过去时态，其后的实义动词**必须恢复原形**。',
            '**Be 动词与实义动词分工**：描述状态/身份/位置用 `was / were`，描述具体动作的否定与疑问用 `did`。',
        ],
        glossary: [
            { term: 'Regular Verbs (规则动词)', def: '一般加 `-ed`；以 `e` 结尾加 `-d`；辅音 + `y` 变 `ied`；重读闭音节双写尾辅音加 `-ed`（`stop → stopped`）。', tag: '构成' },
            { term: 'Irregular Verbs (不规则动词)', def: '无固定拼写规则，须整体记忆：`go → went`、`eat → ate`、`see → saw`、`take → took`、`write → wrote`。', tag: '必背' },
            { term: 'Auxiliary "did"', def: '用于实义动词一般过去时的疑问句与否定句，不受主语人称单复数影响（`Did she go?` / `They didn\'t know`）。', tag: '句式' },
            { term: 'Time Markers (时间标志词)', def: '`yesterday`、`last night/month`、`two days ago`、`just now`、`in 2022` 等，审题第一时间圈画。', tag: '信号词' },
            { term: 'was vs. were', def: '`I / he / she / it` 与单数名词配 `was`；`you / we / they` 与复数名词配 `were`。', tag: 'Be动词' },
        ],
        traps: [
            {
                id: 'trap-eng-1',
                title: '助动词 did 后重复使用过去式',
                wrong: 'I didn\'t went to school yesterday.',
                right: 'I didn\'t go to school yesterday.',
                why: '助动词 didn\'t 已经表达了“过去”，实义动词 go 必须还原为原形。',
            },
            {
                id: 'trap-eng-2',
                title: '元音 + y 误变为 ied',
                wrong: 'He plaied basketball last Sunday.',
                right: 'He played basketball last Sunday.',
                why: '只有“辅音字母 + y”（如 study → studied）才变 y 为 i；a 是元音字母，直接加 -ed。',
            },
            {
                id: 'trap-eng-3',
                title: '形容词句误用 did 提问',
                wrong: 'Did you happy at the party?',
                right: 'Were you happy at the party?',
                why: 'happy 是形容词，句中无实义动词，须由 Be 动词 was/were 提前构成疑问句。',
            },
        ],
        shortAnswers: [
            {
                id: 'qa-eng-1',
                question: '把肯定句 “She celebrated the festival with her family last night.” 改为一般疑问句并作否定回答。',
                answer: '一般疑问句：**Did she celebrate the festival with her family last night?**\n否定回答：**No, she didn\'t.**（注意 `celebrated` 还原为 `celebrate`！）',
            },
            {
                id: 'qa-eng-2',
                question: '为什么 “study → studied” 而 “stay → stayed”？请用一句话总结判断口诀。',
                answer: '看 `y` 前面一位字母：**辅音 + y 变 i 加 ed**（`d` 是辅音）；**元音 + y 直接加 ed**（`a` 是元音）。',
            },
            {
                id: 'qa-eng-3',
                question: '如何 3 秒内判断一般过去时疑问句该用 `Did` 还是 `Was/Were`？',
                answer: '看句中有没有**实义动词**（如 eat / go / play）：有动作就请 `Did` + 动词原形；只描述状态/形容词/地点就用 `Was/Were`。',
            },
        ],
    };
}

function buildProbabilityPoissonBriefing(sourceNames = []) {
    return {
        title: 'Poisson 泊松分布 · 考前速查指南',
        subtitle: sourceNames.length > 0 ? `基于 ${sourceNames.length} 份学科资料与公式卡生成` : '核心 PMF · 近似条件 · 高频避坑',
        takeaways: [
            '**核心 PMF**：若 $X \\sim \\mathrm{Poisson}(\\mu)$，则 $P(X=k)=\\frac{e^{-\\mu}\\mu^k}{k!}\\ (k=0,1,2,\\dots)$，且 $E[X]=\\mathrm{Var}(X)=\\mu$。',
            '**缩放与可加性**：速率 $\\lambda$ 在时长 $t$ 内满足 $X_t \\sim \\mathrm{Poisson}(\\lambda t)$；独立泊松变量之和参数直接相加 $\\mu_1+\\mu_2$。',
            '**稀有事件近似与补集**：当 $n \\ge 20,\\ p \\le 0.05$ 时 $\\mathrm{Bin}(n,p) \\approx \\mathrm{Poisson}(np)$；遇到“至少”立即转补集 $1 - P(\\text{补事件})$。',
        ],
        glossary: [
            { term: 'PMF 概率质量函数', def: '$P(X=k)=\\frac{e^{-\\mu}\\mu^k}{k!}$，保证 $\\sum_{k=0}^{\\infty} P(X=k)=e^{-\\mu}e^{\\mu}=1$。', tag: '公式' },
            { term: '期望与方差相等', def: '$E[X]=\\mu$ 且 $\\mathrm{Var}(X)=\\mu$，因此 $E[X^2]=\\mathrm{Var}(X)+(E[X])^2=\\mu+\\mu^2$。', tag: '数字特征' },
            { term: '齐次时间缩放', def: '若每小时均值 $\\lambda$，则 $t$ 小时内均值 $\\mu=\\lambda t$，切忌漏乘时长或面积倍数。', tag: '缩放' },
            { term: 'Poisson 可加性', def: '$X \\sim \\mathrm{Poi}(\\mu_1)$ 与 $Y \\sim \\mathrm{Poi}(\\mu_2)$ **相互独立**时，$X+Y \\sim \\mathrm{Poi}(\\mu_1+\\mu_2)$。', tag: '性质' },
            { term: '二项泊松近似', def: '经验判据 $n \\ge 20,\\ p \\le 0.05$，令 $\\mu = np$，极大化简大组合数 $\\binom{n}{k}$ 计算。', tag: '近似' },
        ],
        traps: [
            {
                id: 'trap-poi-1',
                title: '忘记把“每分钟速率”换算到题干区间长度',
                wrong: '每分钟均值 2 次，求 5 分钟发生 3 次仍代 $\\mu = 2$',
                right: '先缩放参数 $\\mu = 2 \\times 5 = 10$，再代 $P(X=3)=\\frac{e^{-10}10^3}{3!}$',
                why: '参数 $\\mu$ 必须与目标观测区间（时间/长度/面积）严格对齐。',
            },
            {
                id: 'trap-poi-2',
                title: '“至少 2 次”补集漏减 $k=0$ 或 $k=1$',
                wrong: '$P(X \\ge 2) = 1 - P(X=1)$',
                right: '$P(X \\ge 2) = 1 - P(X=0) - P(X=1) = 1 - e^{-\\mu}(1+\\mu)$',
                why: 'Poisson 取值从 $k=0$ 开始，补集必须包含 $0$ 次事件！',
            },
            {
                id: 'trap-poi-3',
                title: '指数符号漏写负号',
                wrong: '$P(X=k)=\\frac{e^{\\mu}\\mu^k}{k!}$',
                right: '$P(X=k)=\\frac{e^{-\\mu}\\mu^k}{k!}$',
                why: '缺少负号会导致概率大于 1 且级数发散。',
            },
        ],
        shortAnswers: [
            {
                id: 'qa-poi-1',
                question: '已知 $X \\sim \\mathrm{Poisson}(\\mu)$，请推导 $E[X^2]$ 的闭式表达式。',
                answer: '由 $\\mathrm{Var}(X)=E[X^2]-(E[X])^2$ 且 $E[X]=\\mathrm{Var}(X)=\\mu$，直接得 **$E[X^2] = \\mu + \\mu^2$**。',
            },
            {
                id: 'qa-poi-2',
                question: '某网站每小时平均收到 3 次异常告警，求 20 分钟内「至少收到 1 次告警」的概率。',
                answer: '20 分钟 $= \\frac{1}{3}$ 小时，故 $\\mu = 3 \\times \\frac{1}{3} = 1$。\n$P(X \\ge 1) = 1 - P(X=0) = 1 - e^{-1} \\approx 0.6321$。',
            },
            {
                id: 'qa-poi-3',
                question: '什么时候不能直接把两个 Poisson 变量的和当成 $\\mathrm{Poisson}(\\mu_1+\\mu_2)$？',
                answer: '当 $X$ 与 $Y$ **不独立**（例如共享同一上游故障触发源）时，可加性不成立。',
            },
        ],
    };
}

function buildGenericBriefing({ subjectName, topicTitle, sourceNames, topicNotes, chatHistory }) {
    const label = topicTitle && topicTitle !== '默认话题' ? topicTitle : subjectName;
    const noteGlossary = (Array.isArray(topicNotes) ? topicNotes : []).slice(0, 4).map((n, i) => ({
        term: cleanText(n.title || `核心笔记 ${i + 1}`, 34),
        def: cleanText(n.content || '本话题下沉淀的结构化学习要点。', 110),
        tag: '笔记',
    }));
    const chatTakeaways = (Array.isArray(chatHistory) ? chatHistory : [])
        .filter((m) => m && m.role === 'assistant' && !m.isThinking && String(m.content || '').trim().length > 20)
        .slice(-3)
        .map((m) => cleanText(m.content, 110));

    return {
        title: `${label} · 考前速查指南`,
        subtitle: sourceNames.length > 0 ? `锚定 ${sourceNames.length} 份学科资料` : `${subjectName} 主动回忆与易错避坑清单`,
        takeaways: chatTakeaways.length > 0 ? chatTakeaways : [
            `先把 **${label}** 压缩成 3 条不可再简化的核心定义或公理。`,
            '用自己的话复述每条结论的成立前提与边界反例（费曼检验）。',
            '将高频混淆点与错题转入 FSRS 防遗忘复习，考前只攻克薄弱项。',
        ],
        glossary: noteGlossary.length >= 2 ? noteGlossary : [
            { term: `${label} 核心定义`, def: '概念成立的充要条件与最直观的典型例子。', tag: '定义' },
            { term: '关键推导主线', def: '从已知前提推导出核心结论的 2~3 步桥梁。', tag: '方法' },
            { term: '边界与反例', def: '条件失效时的典型反例，常用于考场辨析题。', tag: '辨析' },
        ],
        traps: [
            {
                id: 'trap-gen-1',
                title: '只记结论不核对适用前提',
                wrong: '见题直接套用模板公式，忽略题干隐含限定条件',
                right: '动笔前先列出题干给的 2 个前提条件并逐一核对适用范围',
                why: '中高频压轴题通常在前提条件或单位换算处设下陷阱。',
            },
            {
                id: 'trap-gen-2',
                title: '把“看懂解析”误当成“独立会做”',
                wrong: '只浏览一遍答案就跳过，未做遮挡复述或变式检验',
                right: '合上解析完整默写关键步骤，并让 Unico 出 1 道同型变式题',
                why: '主动提取（Active Recall）比被动重读的长期留存率高出数倍。',
            },
        ],
        shortAnswers: [
            {
                id: 'qa-gen-1',
                question: `如果只用 30 秒向零基础同学讲清「${label}」，你会先讲哪一个核心直觉？`,
                answer: '尝试先给一个生活中的具象类比，再过渡到正式术语或公式，确保听者能说出它解决了什么问题。',
            },
            {
                id: 'qa-gen-2',
                question: `在「${label}」中最容易混淆的一组概念是什么？它们最核心的分界线在哪里？`,
                answer: '写出两者的适用条件对比表，并各自配一个正例与一个反例；不确定时可直接点击下方「问 Unico 点评」。',
            },
        ],
    };
}

export function buildExamBriefingData({
    subjectName = '当前学科',
    topicTitle = '',
    chatHistory = [],
    topicNotes = [],
    sourceDocs = [],
} = {}) {
    const safeSubject = cleanText(subjectName, 24) || '当前学科';
    const safeTopic = cleanText(topicTitle, 28);
    const sourceNames = (Array.isArray(sourceDocs) ? sourceDocs : [])
        .map((d) => String(d?.name || '').trim())
        .filter(Boolean);
    const combinedSignal = `${safeSubject} ${safeTopic} ${(chatHistory || []).slice(-4).map((m) => String(m?.content || '').slice(0, 160)).join(' ')}`.toLowerCase();

    if (/past simple|一般过去时|动词过去式|irregular|英语|english/.test(combinedSignal)) {
        return buildEnglishPastSimpleBriefing(sourceNames);
    }
    if (/poisson|泊松|概率|statistics|binomial|分布/.test(combinedSignal)) {
        return buildProbabilityPoissonBriefing(sourceNames);
    }
    return buildGenericBriefing({
        subjectName: safeSubject,
        topicTitle: safeTopic,
        sourceNames,
        topicNotes,
        chatHistory,
    });
}

export function filterGlossaryTerms(glossary = [], query = '') {
    const list = Array.isArray(glossary) ? glossary : [];
    const needle = String(query || '').trim().toLowerCase();
    if (!needle) return list;
    return list.filter((item) => {
        const hay = `${item?.term || ''} ${item?.def || ''} ${item?.tag || ''}`.toLowerCase();
        return hay.includes(needle);
    });
}

export function examBriefingToMarkdown(briefing) {
    if (!briefing) return '';
    const lines = [
        `# ${briefing.title}`,
        '',
        briefing.subtitle ? `> ${briefing.subtitle}` : '',
        '',
        '## 核心速记',
        ...(briefing.takeaways || []).map((t) => `- ${t}`),
        '',
        '## 术语与公式速查',
        ...(briefing.glossary || []).map((g) => `- **${g.term}**（${g.tag || '要点'}）：${g.def}`),
        '',
        '## 高频易错避坑',
        ...(briefing.traps || []).map((tr) => `- **${tr.title}**\n  - 易错：${tr.wrong}\n  - 正解：${tr.right}\n  - 原理：${tr.why}`),
        '',
        '## 主动回忆简答题',
        ...(briefing.shortAnswers || []).map((qa, idx) => `${idx + 1}. **问**：${qa.question}\n   - **答**：${qa.answer}`),
    ];
    return lines.filter((line) => line !== undefined).join('\n');
}
