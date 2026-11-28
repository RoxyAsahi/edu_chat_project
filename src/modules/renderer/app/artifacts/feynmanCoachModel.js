/**
 * Pure Model for the Interactive Feynman Teach-Back Coach ("费曼自述检验").
 *
 * Grounded in cognitive science (active retrieval + teaching-expectancy effect):
 * Prompts the learner to explain a core topic in their own words, evaluates
 * real-time conceptual pillar coverage locally (zero latency, works offline),
 * highlights missing points, and prepares a tailored Socratic critique prompt
 * or FSRS flashcard payload for uncovered gaps.
 */

function cleanText(raw = '', maxLen = 100) {
    const cleaned = String(raw || '')
        .replace(/<[^>]+>/g, ' ')
        .replace(/[`*_>#~[\]()]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    if (!cleaned) return '';
    return cleaned.length > maxLen ? `${cleaned.slice(0, Math.max(8, maxLen - 1)).trim()}…` : cleaned;
}

const BUILTIN_PROMPTS = Object.freeze({
    englishPastSimple: {
        id: 'feynman-english-past',
        title: 'Past Simple 一般过去时 · 费曼自述检验',
        audience: '假装给刚学英语的初一同学讲',
        prompt: '不用背语法术语，请用你自己的话讲清楚：① 什么时候必须用一般过去时？② 为什么 “I didn\'t went” 是错的？③ 什么时候该用 was/were 而不是 did？并举 1 个自己的例句。',
        pillars: [
            {
                id: 'p-time',
                label: '明确过去时间锚点',
                hint: '提到过去发生/已结束的时间标志（如 yesterday / last / ago）',
                keywords: ['过去', '昨天', 'yesterday', 'last', 'ago', '已经结束', '曾经', '时间'],
            },
            {
                id: 'p-did-base',
                label: 'did 承担过去式 + 动词原形',
                hint: '解释 did / didn\'t 已表达过去，后面的实义动词必须还原原形',
                keywords: ['原形', '还原', 'did', "didn't", '助动词', '车票', 'go'],
            },
            {
                id: 'p-be-vs-did',
                label: 'Be 动词 (was/were) 与实义动词分工',
                hint: '区分状态/形容词用 was/were，动作才请 did 帮忙',
                keywords: ['was', 'were', 'be动词', 'be 动词', '状态', '形容词', '实义动词', '动作'],
            },
            {
                id: 'p-example',
                label: '给出原创正反例句',
                hint: '用英文写出 1 句正确的过去时句子（如 didn\'t go / played / was）',
                keywords: ['i ', 'she ', 'he ', 'they ', 'we ', 'played', 'went', 'ate', 'watched', 'visited', 'celebrated'],
            },
        ],
        classmateMistakes: [
            {
                id: 'm-did-went',
                pillarId: 'p-did-base',
                claim: `“I didn't went to school yesterday.” 这句是对的，因为说的是过去的事，动词当然要用过去式 went。`,
                fix: `did / didn't 已经表示过去，后面的动词要用原形：I didn't go。`,
                keywords: ['原形', "didn't go", 'didn’t go', 'did not go', '助动词', '已经表示过去', '已经是过去'],
            },
            {
                id: 'm-didnt-happy',
                pillarId: 'p-be-vs-did',
                claim: `否定句一律在前面加 didn't 就行，比如 “I didn't happy yesterday.”`,
                fix: `happy 是形容词，表示状态要用 be 动词：I wasn't happy yesterday。`,
                keywords: ["wasn't", 'wasn’t', 'was not', 'be 动词', 'be动词', '形容词', '状态'],
            },
        ],
    },
    probabilityPoisson: {
        id: 'feynman-poisson',
        title: 'Poisson 泊松分布 · 费曼自述检验',
        audience: '假装给没学过概率论的同学讲',
        prompt: '请尽量少堆公式，用直觉讲清楚：① 泊松分布描述什么现实场景？② 期望与方差以及时间区间缩放有什么规律？③ 什么条件下能用泊松分布近似二项分布？遇到“至少一次”怎么算最快？',
        pillars: [
            {
                id: 'p-scene',
                label: '单位时间/空间内的稀有事件计数',
                hint: '解释独立随机到达、单位区间平均发生次数 μ（如电话数、告警数）',
                keywords: ['单位', '次数', '稀有', '随机', '平均', '每小时', '到达', '计数', '事件'],
            },
            {
                id: 'p-mean-var',
                label: '期望 = 方差 = μ 且与时长成正比',
                hint: '说明 E[X]=Var(X)=μ 以及时间翻倍参数 μ=λt 同步缩放',
                keywords: ['期望', '方差', '相等', '成正比', '缩放', 'λt', '加倍', 'μ', 'mu'],
            },
            {
                id: 'p-approx',
                label: '二项分布泊松近似条件',
                hint: '指出 n 很大、p 很小（经验 n≥20, p≤0.05）时令 μ=np',
                keywords: ['二项', '近似', 'np', '20', '0.05', '很大', '很小', 'binomial'],
            },
            {
                id: 'p-complement',
                label: '“至少”问题使用补集 1 - P(X=0)',
                hint: '解释用补集避开无穷级数求和（如 1 - e^-μ）',
                keywords: ['补集', '至少', '1-', '1 -', 'k=0', 'x=0', '反面', '无穷'],
            },
        ],
        classmateMistakes: [
            {
                id: 'm-var-square',
                pillarId: 'p-mean-var',
                claim: `泊松分布的期望是 μ，方差是 μ²；而且时间拉长一倍，μ 也不用变。`,
                fix: `期望和方差都等于 μ；时间翻倍时 μ = λt 也跟着翻倍。`,
                keywords: ['方差也是', '方差等于', '方差也等于', '都等于', '相等', '方差是 μ', '方差是μ', '翻倍', '加倍', '成正比', 'λt'],
            },
            {
                id: 'm-at-least-one',
                pillarId: 'p-complement',
                claim: `“至少发生一次”的概率就是 P(X = 1)，直接代公式算一项就行。`,
                fix: `至少一次 = 1 − P(X = 0) = 1 − e^(−μ)，要用补集。`,
                keywords: ['补集', '1-', '1 -', '1−', 'x=0', 'x = 0', '反面', '一次都不', '不止'],
            },
        ],
    },
});

export function buildFeynmanSession({
    subjectName = '当前学科',
    topicTitle = '',
    chatHistory = [],
    topicNotes = [],
} = {}) {
    const safeSubject = cleanText(subjectName, 24) || '当前学科';
    const safeTopic = cleanText(topicTitle, 28);
    const signal = `${safeSubject} ${safeTopic} ${(chatHistory || []).slice(-4).map((m) => String(m?.content || '').slice(0, 140)).join(' ')}`.toLowerCase();

    if (/past simple|一般过去时|动词过去式|irregular|英语|english/.test(signal)) {
        return { ...BUILTIN_PROMPTS.englishPastSimple, subjectName: safeSubject };
    }
    if (/poisson|泊松|概率|statistics|binomial|分布/.test(signal)) {
        return { ...BUILTIN_PROMPTS.probabilityPoisson, subjectName: safeSubject };
    }

    const label = safeTopic && safeTopic !== '默认话题' ? safeTopic : safeSubject;
    const noteHint = Array.isArray(topicNotes) && topicNotes[0]?.title
        ? cleanText(topicNotes[0].title, 24)
        : '';

    return {
        id: `feynman-generic:${label}`,
        subjectName: safeSubject,
        title: `${label} · 费曼自述检验`,
        audience: '假装给完全零基础的同桌讲',
        prompt: `合上笔记，用 3~5 句通俗的话讲清楚「${label}」：① 它核心解决什么问题？② 最关键的原理/规则是什么？③ 举一个生活类比或正反例；④ 提醒同桌最容易踩的 1 个坑。`,
        pillars: [
            {
                id: 'p-def',
                label: '核心定义与解决的问题',
                hint: '用大白话说清概念本质及它为什么存在',
                keywords: ['本质', '定义', '意思', '用来', '解决', '描述', '表示', '核心', label.toLowerCase()],
            },
            {
                id: 'p-rule',
                label: '关键规律或推导步骤',
                hint: '说明核心关系、条件或步骤（如“因为…所以…”“先…再…”）',
                keywords: ['因为', '所以', '步骤', '条件', '规律', '公式', '规则', '首先', '然后'],
            },
            {
                id: 'p-analogy',
                label: '生活类比或具体例子',
                hint: '举出一个具体实例、比喻或数字验证',
                keywords: ['比如', '例如', '好比', '就像', '例子', '举例', '比喻', '假设'],
            },
            {
                id: 'p-trap',
                label: '常见易错点提醒',
                hint: noteHint ? `结合《${noteHint}》提醒一个易错反例` : '指出最容易混淆或丢分的细节',
                keywords: ['注意', '易错', '坑', '不要', '避免', '混淆', '错误', '反例', '区别'],
            },
        ],
    };
}

export function scoreFeynmanExplanation(text = '', pillars = []) {
    const raw = String(text || '').trim();
    const normalized = raw.toLowerCase();
    const charCount = raw.replace(/\s+/g, '').length;
    const list = Array.isArray(pillars) ? pillars : [];

    const results = list.map((pillar) => {
        const keywords = Array.isArray(pillar.keywords) ? pillar.keywords : [];
        const matched = keywords.some((kw) => kw && normalized.includes(String(kw).toLowerCase()));
        return {
            ...pillar,
            covered: matched,
        };
    });

    const coveredCount = results.filter((r) => r.covered).length;
    const totalCount = results.length;
    const coveragePct = totalCount > 0 ? Math.round((coveredCount / totalCount) * 100) : 0;

    let level = 'empty';
    let summary = '开始用自己的话口述或打字解释，系统会实时追踪你的核心概念覆盖度。';
    if (charCount > 0 && charCount < 18) {
        level = 'warming';
        summary = '刚刚起步，试着再展开讲清背后的“为什么”并配一个小例子。';
    } else if (coveragePct >= 100) {
        level = 'mastered';
        summary = '太棒了！全部核心要点均已覆盖，可以提交让 Unico 做深度苏格拉底追问检验迁移能力。';
    } else if (coveragePct >= 50) {
        level = 'progress';
        summary = `已覆盖 ${coveredCount}/${totalCount} 个核心要点，补全下方未点亮的要点就能彻底讲透！`;
    } else if (charCount >= 18) {
        level = 'gaps';
        summary = `已写 ${charCount} 字，但核心骨架还缺少关键要点，可参考下方提示补充。`;
    }

    return {
        charCount,
        coveredCount,
        totalCount,
        coveragePct,
        level,
        summary,
        pillars: results,
        missingPillars: results.filter((r) => !r.covered),
    };
}

export function buildFeynmanCritiquePrompt(session, explanationText, evaluation) {
    const missing = (evaluation?.missingPillars || []).map((p) => p.label);
    const covered = (evaluation?.pillars || []).filter((p) => p.covered).map((p) => p.label);
    return [
        `我刚完成了《${session?.title || '费曼自述检验'}》的费曼自述练习，请你扮演好奇的学生兼苏格拉底导师点评我的讲解：`,
        '',
        `> ${String(explanationText || '').trim()}`,
        '',
        `（自检覆盖度 ${evaluation?.coveragePct ?? 0}%：已覆盖【${covered.join('、') || '暂无'}】；待补充【${missing.join('、') || '全部已覆盖'}】）`,
        '请先肯定我讲得清晰的地方，再针对最薄弱或遗漏的一点提 1 个追问，帮我把理解打磨到 100% 透彻！',
    ].join('\n');
}

export function feynmanSessionToMarkdown(session, explanationText = '', evaluation = null) {
    const evalData = evaluation || scoreFeynmanExplanation(explanationText, session?.pillars || []);
    const lines = [
        `# ${session?.title || '费曼自述检验'}`,
        '',
        `> 讲解对象：${session?.audience || '零基础同学'} · 概念覆盖度：${evalData.coveragePct}%`,
        '',
        '## 检验题目',
        session?.prompt || '',
        '',
        '## 我的费曼自述',
        String(explanationText || '').trim() || '（尚未填写）',
        '',
        '## 核心概念要点核对',
        ...evalData.pillars.map((p) => `- [${p.covered ? 'x' : ' '}] **${p.label}**：${p.hint}`),
    ];
    return lines.join('\n');
}

export const CLASSMATE_REQUEST_HEADER = '【AI 同学】';

/**
 * "AI 同学" mode: a classmate explains the topic with typical mistakes baked in
 * and the learner finds and fixes them (teaching by correcting). Built-in
 * topics ship fixed mistakes so it works offline; any topic can also ask Unico
 * to play the classmate via `buildClassmateRequest`.
 */
export function getClassmateMistakes(session) {
    return Array.isArray(session?.classmateMistakes) ? session.classmateMistakes : [];
}

export function scoreClassmateCorrection(text = '', mistakes = []) {
    const normalized = String(text || '').toLowerCase();
    const charCount = String(text || '').replace(/\s+/g, '').length;
    const results = (Array.isArray(mistakes) ? mistakes : []).map((mistake) => ({
        ...mistake,
        found: (mistake.keywords || []).some((kw) => kw && normalized.includes(String(kw).toLowerCase())),
    }));
    const foundCount = results.filter((item) => item.found).length;
    const totalCount = results.length;
    let summary = '读一读同学的讲法，把你认为讲错的地方指出来，并说清楚正确的应该是什么。';
    if (totalCount > 0 && foundCount === totalCount) {
        summary = `${totalCount} 处错误都被你纠正了，可以交给 Unico 核对你的解释是否到位。`;
    } else if (foundCount > 0) {
        summary = `已纠正 ${foundCount}/${totalCount} 处，同学的讲法里还藏着错误。`;
    } else if (charCount >= 12) {
        summary = '还没有说到同学错在哪。试着逐句对照：哪一句和你学到的规则不一样？';
    }
    return {
        charCount,
        foundCount,
        totalCount,
        summary,
        mistakes: results,
        missedMistakes: results.filter((item) => !item.found),
    };
}

export function buildClassmateRequest(session) {
    const pillars = (session?.pillars || []).map((pillar) => pillar.label).filter(Boolean);
    return [
        `${CLASSMATE_REQUEST_HEADER}《${String(session?.title || '').replace(/\s*·\s*费曼自述检验$/, '') || '当前知识点'}》`,
        '请你扮演一位一起学习的同学，用 3–5 句口语讲一遍这个知识点，中间自然地混进 1–2 个这个阶段学生最常犯的错误。',
        pillars.length ? `可以围绕这些要点出错：${pillars.join('、')}。` : '',
        '不要标出哪里错了，讲完问我“我讲得对吗？”。等我指出并改正后，再告诉我找全了没有。',
    ].filter(Boolean).join('\n');
}

export function buildClassmateCritiquePrompt(session, correctionText, evaluation) {
    const mistakes = evaluation?.mistakes || [];
    return [
        `我在《${session?.title || '费曼自述检验'}》里给“AI 同学”纠错，同学的讲法是：`,
        '',
        ...mistakes.map((item, index) => `${index + 1}. ${item.claim}`),
        '',
        '我的纠正：',
        `> ${String(correctionText || '').trim()}`,
        '',
        `（自检：找到 ${evaluation?.foundCount ?? 0}/${evaluation?.totalCount ?? mistakes.length} 处）`,
        '请核对我的纠正是否准确、理由是否讲清楚；如果有漏掉的错误，先提示我在哪一句，不要直接说出答案。',
    ].join('\n');
}
