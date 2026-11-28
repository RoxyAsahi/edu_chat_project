/**
 * Study artifacts generated from the student's own records.
 *
 * Pure helpers (no DOM, no IPC): collect learner signals from the FSRS
 * dashboard (missed cards, weak memory, weak concepts, confident-but-wrong
 * answers), build the one-shot prompt, and parse/validate the model's JSON.
 * A parse that fails returns null so the caller shows its labelled example
 * template instead of anything half-made.
 */

export const STUDY_ARTIFACT_KIND = Object.freeze({
    EXAM_BRIEFING: 'examBriefing',
    MIND_MAP: 'mindMap',
    AUDIO_OVERVIEW: 'audioOverview',
    FEYNMAN: 'feynman',
});

const MIND_MAP_TONES = ['indigo', 'emerald', 'amber', 'rose', 'sky'];

function clean(value, maxLen = 200) {
    const text = String(value ?? '')
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    if (!text) return '';
    return text.length > maxLen ? `${text.slice(0, Math.max(4, maxLen - 1)).trim()}…` : text;
}

function stripChatNoise(content = '') {
    return String(content || '')
        .replace(/```[\s\S]*?```/g, ' ')
        .replace(/<(style|script|svg|canvas|iframe)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ');
}

/**
 * @param {object} dashboard getFsrsDashboard() result (already filtered by subject)
 */
export function collectLearnerSignals(dashboard = {}, { limit = 6 } = {}) {
    const cards = (Array.isArray(dashboard?.allCards) ? dashboard.allCards : [])
        .filter((card) => card && !card.demo && clean(card.front));
    const reviewed = cards.filter((card) => Number(card.reps || 0) > 0);

    const toCard = (card) => ({
        front: clean(card.front, 120),
        back: clean(card.back, 160),
        conceptLabel: clean(card.conceptLabel, 40),
    });

    const missed = reviewed
        .filter((card) => Number(card.lapses || 0) > 0)
        .sort((a, b) => Number(b.lapses || 0) - Number(a.lapses || 0))
        .slice(0, limit)
        .map((card) => ({ ...toCard(card), lapses: Number(card.lapses || 0) }));
    const missedFronts = new Set(missed.map((card) => card.front));

    const fragile = reviewed
        .filter((card) => !missedFronts.has(clean(card.front, 120)))
        .filter((card) => Number(card.retrievability ?? 1) < 0.8 || Number(card.stability || 0) < 3)
        .sort((a, b) => Number(a.stability || 0) - Number(b.stability || 0))
        .slice(0, limit)
        .map(toCard);

    const overconfident = reviewed
        .filter((card) => Array.isArray(card.confidenceLog)
            && card.confidenceLog.some((entry) => entry?.confidence === 'high' && Number(entry?.rating) <= 2))
        .slice(0, limit)
        .map(toCard);

    const weakConcepts = (Array.isArray(dashboard?.concepts) ? dashboard.concepts : [])
        .filter((concept) => clean(concept?.label) && concept.status !== 'new' && Number(concept.mastery ?? 1) < 0.6)
        .sort((a, b) => Number(a.mastery ?? 0) - Number(b.mastery ?? 0))
        .slice(0, limit)
        .map((concept) => ({ label: clean(concept.label, 40), mastery: Math.round(Number(concept.mastery || 0) * 100) }));

    return {
        missed,
        fragile,
        overconfident,
        weakConcepts,
        isEmpty: missed.length + fragile.length + overconfident.length + weakConcepts.length === 0,
    };
}

function formatContext({ subjectName, topicTitle, chatHistory, topicNotes, sourceDocs, signals }) {
    const lines = [`科目：${clean(subjectName, 30) || '当前学科'}`];
    const topic = clean(topicTitle, 40);
    if (topic && topic !== '默认话题') lines.push(`话题：${topic}`);

    const docs = (Array.isArray(sourceDocs) ? sourceDocs : []).map((d) => clean(d?.name, 60)).filter(Boolean).slice(0, 6);
    if (docs.length) lines.push(`学习资料：${docs.join('；')}`);

    const notes = (Array.isArray(topicNotes) ? topicNotes : []).filter(Boolean).slice(0, 4);
    if (notes.length) {
        lines.push('学生的笔记：');
        notes.forEach((n) => lines.push(`- ${clean(n.title, 40) || '笔记'}：${clean(n.content, 240)}`));
    }

    const s = signals || {};
    if (s.missed?.length) {
        lines.push('答错过的题（次数越多越要讲清）：');
        s.missed.forEach((c) => lines.push(`- ${c.front}（错 ${c.lapses} 次）${c.back ? ` 正确答案：${c.back}` : ''}`));
    }
    if (s.overconfident?.length) {
        lines.push('很有把握却答错的题（多半是误解）：');
        s.overconfident.forEach((c) => lines.push(`- ${c.front}${c.back ? ` 正确答案：${c.back}` : ''}`));
    }
    if (s.fragile?.length) {
        lines.push('记得不牢、快忘了的题：');
        s.fragile.forEach((c) => lines.push(`- ${c.front}`));
    }
    if (s.weakConcepts?.length) {
        lines.push(`掌握度偏低的知识点：${s.weakConcepts.map((c) => `${c.label}（${c.mastery}%）`).join('、')}`);
    }

    const chat = (Array.isArray(chatHistory) ? chatHistory : [])
        .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && !m.isThinking)
        .slice(-6)
        .map((m) => `${m.role === 'user' ? '学生' : '老师'}：${clean(stripChatNoise(m.content), 500)}`)
        .filter((line) => line.length > 4);
    if (chat.length) {
        lines.push('最近的对话：');
        lines.push(...chat);
    }
    return lines.join('\n');
}

const KIND_SPECS = {
    [STUDY_ARTIFACT_KIND.EXAM_BRIEFING]: {
        task: '为这个学生写一份考前速查。',
        rules: [
            '易错点优先取自上面“答错过”和“很有把握却答错”的题，写出学生的错误想法和正确做法；没有这类记录时，写这个话题最常见的错误。',
            '简答题要考学生薄弱的地方，答案简短完整。',
            '数学公式用 $...$ 包裹。',
        ],
        shape: '{"title":"标题","takeaways":["3到5条核心要点"],"glossary":[{"term":"术语","def":"一句话解释","tag":"两到四字分类"}],"traps":[{"title":"易错点","wrong":"错误做法","right":"正确做法","why":"原因"}],"shortAnswers":[{"question":"问题","answer":"答案"}]}',
        counts: 'glossary 3 到 8 条，traps 2 到 5 条，shortAnswers 2 到 5 条',
    },
    [STUDY_ARTIFACT_KIND.MIND_MAP]: {
        task: '为这个话题画一张思维导图的结构。',
        rules: [
            '分支是这个话题本身的知识结构（概念、方法、易错点等），不是资料或笔记的清单。',
            '掌握度偏低的知识点和答错过的内容要出现在对应分支里，summary 里点明要注意什么。',
            '节点 label 不超过 16 个字。',
        ],
        shape: '{"title":"中心主题","branches":[{"label":"分支","summary":"一句话说明","children":[{"label":"子节点","summary":"一句话说明"}]}]}',
        counts: 'branches 3 到 5 个，每个 2 到 4 个 children',
    },
    [STUDY_ARTIFACT_KIND.AUDIO_OVERVIEW]: {
        task: '把这个话题写成一段两人对话的听讲稿：Unico 是老师，小研是一起学的同学。',
        rules: [
            '小研要说出学生真实的疑问或错误想法（优先用上面答错过的题），Unico 用提问和例子带他想明白，不要一口气讲完。',
            '每句话口语化，适合朗读，不超过 80 个字，不用公式符号，数字和公式用中文读法写。',
            'tag 用两到四个字概括这一句在做什么，比如“开场”“追问”“纠错”“小结”。',
        ],
        shape: '{"title":"标题","turns":[{"speaker":"Unico 或 小研","tag":"两到四字","text":"这一句"}]}',
        counts: 'turns 8 到 12 句，两人交替，Unico 开场并收尾',
    },
    [STUDY_ARTIFACT_KIND.FEYNMAN]: {
        task: '为这个话题出一道费曼自述练习：学生要用自己的话把它讲给同学听。',
        rules: [
            'pillars 是讲清这个话题必须覆盖的要点，keywords 是学生讲到这一点时很可能用到的词（中文为主，可含英文或符号），每个要点 4 到 8 个。',
            'classmateMistakes 是一位同学讲错的说法，优先取自上面答错过的题；claim 是错误说法，fix 是改正，keywords 是学生纠正时会用到的词，pillarLabel 写它对应的要点。',
            '题目 prompt 分 3 到 4 个小问，用通俗的话。',
        ],
        shape: '{"title":"标题","audience":"假装讲给谁听","prompt":"题目","pillars":[{"label":"要点","hint":"一句提示","keywords":["词"]}],"classmateMistakes":[{"pillarLabel":"对应要点","claim":"错误说法","fix":"改正","keywords":["词"]}]}',
        counts: 'pillars 3 到 5 个，classmateMistakes 1 到 3 个',
    },
};

export function buildStudyArtifactPrompt(kind, context = {}) {
    const spec = KIND_SPECS[kind];
    if (!spec) return '';
    return [
        `你是学生的学习老师。${spec.task}`,
        '',
        '下面是这个学生的真实学习记录：',
        formatContext(context),
        '',
        '要求：',
        '- 全部用中文，内容只写你有把握的，不编造资料里的页码或出处。',
        ...spec.rules.map((rule) => `- ${rule}`),
        `- 只输出一个 JSON 对象，不要任何其他文字，格式：${spec.shape}`,
        `- ${spec.counts}。`,
    ].join('\n');
}

export function extractJsonObject(raw = '') {
    const text = String(raw || '').trim();
    if (!text) return null;
    const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
    const body = fenced ? fenced[1] : text;
    const start = body.indexOf('{');
    const end = body.lastIndexOf('}');
    if (start < 0 || end <= start) return null;
    try {
        const parsed = JSON.parse(body.slice(start, end + 1));
        return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
    } catch (_err) {
        return null;
    }
}

function list(value, max) {
    return (Array.isArray(value) ? value : []).slice(0, max);
}

export function parseGeneratedExamBriefing(raw) {
    const obj = typeof raw === 'string' ? extractJsonObject(raw) : raw;
    if (!obj) return null;
    const takeaways = list(obj.takeaways, 6).map((t) => clean(t, 260)).filter(Boolean);
    const glossary = list(obj.glossary, 10)
        .map((g) => ({ term: clean(g?.term, 40), def: clean(g?.def, 220), tag: clean(g?.tag, 8) || '要点' }))
        .filter((g) => g.term && g.def);
    const traps = list(obj.traps, 6)
        .map((tr, i) => ({
            id: `trap-ai-${i + 1}`,
            title: clean(tr?.title, 60),
            wrong: clean(tr?.wrong, 200),
            right: clean(tr?.right, 200),
            why: clean(tr?.why, 200),
        }))
        .filter((tr) => tr.title && tr.wrong && tr.right);
    const shortAnswers = list(obj.shortAnswers, 6)
        .map((qa, i) => ({ id: `qa-ai-${i + 1}`, question: clean(qa?.question, 240), answer: clean(qa?.answer, 400) }))
        .filter((qa) => qa.question && qa.answer);
    if (takeaways.length === 0 || traps.length + shortAnswers.length === 0) return null;
    return { title: clean(obj.title, 40), takeaways, glossary, traps, shortAnswers };
}

export function parseGeneratedMindMap(raw) {
    const obj = typeof raw === 'string' ? extractJsonObject(raw) : raw;
    if (!obj) return null;
    const branches = list(obj.branches, 5)
        .map((b, bi) => ({
            id: `br-ai-${bi + 1}`,
            label: clean(b?.label, 24),
            summary: clean(b?.summary, 120),
            tone: MIND_MAP_TONES[bi % MIND_MAP_TONES.length],
            children: list(b?.children, 5)
                .map((c, ci) => ({ id: `lf-ai-${bi + 1}-${ci + 1}`, label: clean(c?.label, 24), summary: clean(c?.summary, 120) }))
                .filter((c) => c.label),
        }))
        .filter((b) => b.label && b.children.length > 0);
    if (branches.length < 2) return null;
    return { title: clean(obj.title, 26), branches };
}

function keywordList(value) {
    return list(value, 10)
        .map((k) => clean(k, 24).toLowerCase())
        .filter((k) => k.length > 0);
}

export function parseGeneratedAudioOverview(raw) {
    const obj = typeof raw === 'string' ? extractJsonObject(raw) : raw;
    if (!obj) return null;
    const turns = list(obj.turns, 14)
        .map((t) => {
            const speaker = /小研/.test(String(t?.speaker || '')) ? '小研' : 'Unico';
            return {
                speaker,
                role: speaker === 'Unico' ? '导师主讲' : '学习搭子',
                tag: clean(t?.tag, 8),
                text: clean(t?.text, 160),
            };
        })
        .filter((t) => t.text);
    if (turns.length < 4 || !turns.some((t) => t.speaker === '小研')) return null;
    return { title: clean(obj.title, 30), turns };
}

export function parseGeneratedFeynman(raw) {
    const obj = typeof raw === 'string' ? extractJsonObject(raw) : raw;
    if (!obj) return null;
    const pillars = list(obj.pillars, 5)
        .map((p, i) => ({
            id: `p-ai-${i + 1}`,
            label: clean(p?.label, 30),
            hint: clean(p?.hint, 80),
            keywords: keywordList(p?.keywords),
        }))
        .filter((p) => p.label && p.keywords.length >= 2);
    const prompt = clean(obj.prompt, 300);
    if (pillars.length < 3 || !prompt) return null;
    const classmateMistakes = list(obj.classmateMistakes, 3)
        .map((m, i) => {
            const label = clean(m?.pillarLabel, 30);
            const pillar = pillars.find((p) => p.label === label) || pillars[i % pillars.length];
            return {
                id: `m-ai-${i + 1}`,
                pillarId: pillar.id,
                claim: clean(m?.claim, 200),
                fix: clean(m?.fix, 200),
                keywords: keywordList(m?.keywords),
            };
        })
        .filter((m) => m.claim && m.fix && m.keywords.length >= 2);
    return {
        title: clean(obj.title, 30),
        audience: clean(obj.audience, 40),
        prompt,
        pillars,
        classmateMistakes,
    };
}

const PARSERS = {
    [STUDY_ARTIFACT_KIND.EXAM_BRIEFING]: parseGeneratedExamBriefing,
    [STUDY_ARTIFACT_KIND.MIND_MAP]: parseGeneratedMindMap,
    [STUDY_ARTIFACT_KIND.AUDIO_OVERVIEW]: parseGeneratedAudioOverview,
    [STUDY_ARTIFACT_KIND.FEYNMAN]: parseGeneratedFeynman,
};

/**
 * Runs one generation through an injected `generate(payload)` (the preload's
 * chatAPI.generateStudyArtifact). Never throws: returns { data, error }.
 */
export async function generateStudyArtifact(kind, context = {}, { generate, agentId = '', topicId = '' } = {}) {
    const parse = PARSERS[kind];
    if (!parse || typeof generate !== 'function') return { data: null, error: '生成功能不可用' };
    const prompt = buildStudyArtifactPrompt(kind, context);
    try {
        const res = await generate({ kind, prompt, agentId, topicId });
        if (!res?.success) return { data: null, error: clean(res?.error, 80) || '生成失败' };
        const data = parse(res.content);
        return data ? { data, error: '' } : { data: null, error: '模型返回的格式不对' };
    } catch (err) {
        return { data: null, error: clean(err?.message, 80) || '生成失败' };
    }
}
