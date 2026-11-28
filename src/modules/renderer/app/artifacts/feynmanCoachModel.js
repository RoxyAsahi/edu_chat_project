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
