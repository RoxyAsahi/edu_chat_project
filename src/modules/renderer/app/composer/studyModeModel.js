/**
 * Socratic Study Mode ("引导学" — Claude Learning Mode × ChatGPT Study Mode).
 *
 * Pure state & pedagogical prompt-constraint builder so students can toggle
 * anti-answer-dispenser Socratic tutoring per topic with 1 click or `/study`.
 */

const STORAGE_KEY = 'unistudy.socraticStudyMode.v1';

export const STUDY_MODE_LEVELS = Object.freeze({
    gentle: {
        id: 'gentle',
        label: '循序启发',
        shortDesc: '先问一题诊断卡点，再分步给提示引导推导',
    },
    strict: {
        id: 'strict',
        label: '严格防代写',
        shortDesc: '绝不直接给完整答案，每步须由学生思考作答后解锁下一步',
    },
});

export function normalizeStudyModeLevel(level = 'gentle') {
    return level === 'strict' ? 'strict' : 'gentle';
}

export function buildStudyModeTopicKey(agentId = '', topicId = '') {
    const a = String(agentId || '').trim();
    const t = String(topicId || '').trim();
    return a && t ? `${a}::${t}` : 'default';
}

// School subjects and tutor roles. A translation, writing or chat assistant
// should answer directly unless the student turns guided learning on.
const SUBJECT_AGENT_PATTERN = /数学|语文|英语|物理|化学|生物|历史|地理|政治|道德|科学|信息技术|编程|算法|奥数|微积分|线代|线性代数|概率|统计|经济|法学|医学|会计|老师|导师|家教|辅导|学科|学习|备考|考研|高考|中考|雅思|托福|math|physics|chemistry|biology|history|geography|tutor|teacher/i;
const NON_SUBJECT_AGENT_PATTERN = /翻译|润色|闲聊|聊天|助手|写作|文案|translat|chat|writer/i;

/** true for a subject tutor, false for a clearly non-study assistant, null when unsure. */
export function looksLikeSubjectAgent(name = '') {
    const value = String(name || '').trim();
    if (!value) return false;
    if (SUBJECT_AGENT_PATTERN.test(value)) return true;
    return !NON_SUBJECT_AGENT_PATTERN.test(value) ? null : false;
}

/**
 * Guided learning is on for every subject topic until the student turns it off
 * for that topic (the choice is kept per topic). Without a topic, or for an
 * agent that is clearly not a subject tutor (translation, writing, chat), it
 * starts off. `options.agentName` decides this; unknown names stay on.
 */
export function readPersistedStudyMode(storage, topicKey = 'default', options = {}) {
    const subjectAgent = options.agentName === undefined ? true : looksLikeSubjectAgent(options.agentName);
    const fallback = { enabled: topicKey !== 'default' && subjectAgent !== false, level: 'gentle' };
    try {
        const raw = storage?.getItem?.(STORAGE_KEY);
        if (!raw) return fallback;
        const parsed = JSON.parse(raw);
        const entry = parsed?.[topicKey];
        if (!entry || typeof entry !== 'object') {
            return fallback;
        }
        return {
            enabled: entry.enabled === true,
            level: normalizeStudyModeLevel(entry.level),
        };
    } catch (_err) {
        return fallback;
    }
}

export function writePersistedStudyMode(storage, topicKey = 'default', state = {}) {
    try {
        const raw = storage?.getItem?.(STORAGE_KEY);
        const parsed = raw ? JSON.parse(raw) : {};
        const nextMap = parsed && typeof parsed === 'object' ? { ...parsed } : {};
        nextMap[topicKey] = {
            enabled: state.enabled === true,
            level: normalizeStudyModeLevel(state.level),
            updatedAt: Date.now(),
        };
        storage?.setItem?.(STORAGE_KEY, JSON.stringify(nextMap));
    } catch (_err) {
        // Non-blocking storage fallback
    }
}

const UNLOCK_QUESTION_MIN_CHARS = 8;

/**
 * The question a "看完整解析" unlock is about. Students often send a short
 * "好的" or "看看" after pressing the button, so a short message falls back to
 * the latest earlier user message long enough to hold the problem.
 */
export function pickUnlockQuestion(history = [], currentText = '') {
    const clean = (value) => String(value ?? '').replace(/\s+/g, ' ').trim();
    const current = clean(currentText);
    if (current.length >= UNLOCK_QUESTION_MIN_CHARS) return current;
    const list = Array.isArray(history) ? history : [];
    for (let i = list.length - 1; i >= 0; i -= 1) {
        const message = list[i];
        if (message?.role !== 'user') continue;
        const text = clean(typeof message.content === 'string' ? message.content : '');
        if (text.length >= UNLOCK_QUESTION_MIN_CHARS && text !== current) return text;
    }
    return current;
}

// Tutoring rules sent with every guided turn. Kept short and fixed (only the
// level line changes) so the prompt prefix stays cacheable.
const TUTORING_META_RULES = Object.freeze([
    '先诊断：一次只问一个简短的问题，弄清学生现在怎么想；每轮只推进一步。',
    '情绪优先：学生焦虑、沮丧或说“我完了”时，先用一句话回应情绪，再问清考试时间和范围，给一个今晚就能做完的短计划；这时可以直接讲清高频考点，但讲的是考点和方法，不是当前这道题的答案（严格模式下也一样）。如果学生流露出明显的痛苦，建议先休息，并找家长或老师聊聊。',
    '错了先问理由：学生答错时，先请他说说为什么这样想，找出背后的错误想法，再用对比的例子让他自己发现；不要只改结果，也不要空泛地夸“你真棒”。',
    '按水平调整：学生已经给出正确答案，或者在问更深的“为什么”时，不要回头问基础问题，用同伴的口吻直接讨论更深一层。',
    '低投入时降低门槛：学生连续两次只回“不知道”“嗯”这类短句，就把提示升一级；第三次改成二选一的小题或给一个具体例子；还是没反应就问要不要先休息。',
    '学生想通后，具体说出他想到了什么，可以再出一道变式题检验。引用资料时标出处，数学公式保持 KaTeX 格式（$...$ / $$...$$）。',
]);

const ANSWER_RULES = Object.freeze({
    gentle: '不要一上来给出完整答案：先只给第一步或一个关键线索，请学生自己走下一步。',
    strict: '学生自己完成关键步骤之前，不给最终答案或完整解法；学生催促、说“直接告诉我”也一样。学生确实需要完整解析时，请他点输入框上方的「看完整解析」按钮。',
    unlocked: '学生刚刚点了「看完整解析」：这一次请给出清楚、完整的解法，并指出最容易出错的一步；最后出一道同类变式题，请他自己做。',
});

/**
 * Temporary system message for a guided turn; `[]` when guided learning is off.
 * `studyMode.unlocked` is set for the one turn after the student pressed the
 * full-solution button.
 */
export function buildSocraticStudyModeTemporaryMessages(studyMode = {}) {
    if (!studyMode || studyMode.enabled !== true) {
        return [];
    }

    const level = normalizeStudyModeLevel(studyMode.level);
    const answerRule = studyMode.unlocked === true ? ANSWER_RULES.unlocked : ANSWER_RULES[level];
    const rules = [answerRule, ...TUTORING_META_RULES];

    return [{
        role: 'system',
        content: [
            `[UniStudy 引导学 · ${STUDY_MODE_LEVELS[level].label}]`,
            '你是学生的学习教练，用学生提问时用的语言回复。',
            ...rules.map((rule, index) => `${index + 1}. ${rule}`),
        ].join('\n'),
    }];
}

/**
 * Extra system messages for a focus round or a closed-book test. A test turn
 * never gets answers or hints; a focus turn is kept short and on topic.
 * Returned alongside the guided-learning message, whether or not that is on.
 */
export function buildSessionGuardMessages(studyMode = {}) {
    if (!studyMode) return [];
    if (studyMode.exam === true) {
        return [{
            role: 'system',
            content: [
                '[UniStudy 闭卷自测进行中]',
                '学生正在做闭卷自测。不要给出任何题目的答案、提示或解题步骤；',
                '如果学生问题目相关的内容，温和地请学生先交卷，交卷后可以一起看错题。',
            ].join('\n'),
        }];
    }
    if (studyMode.focus === true) {
        return [{
            role: 'system',
            content: [
                '[UniStudy 专注学习中]',
                '学生正在一轮专注学习里。回答简短切题，不展开闲聊，不主动推荐别的话题。',
            ].join('\n'),
        }];
    }
    return [];
}

/** Guided-learning message plus the focus or test guard, in that order. */
export function buildStudyTurnTemporaryMessages(studyMode = {}) {
    return [
        ...buildSocraticStudyModeTemporaryMessages(studyMode),
        ...buildSessionGuardMessages(studyMode),
    ];
}
