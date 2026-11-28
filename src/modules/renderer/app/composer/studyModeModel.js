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

export function readPersistedStudyMode(storage, topicKey = 'default') {
    try {
        const raw = storage?.getItem?.(STORAGE_KEY);
        if (!raw) return { enabled: false, level: 'gentle' };
        const parsed = JSON.parse(raw);
        const entry = parsed?.[topicKey];
        if (!entry || typeof entry !== 'object') {
            return { enabled: false, level: 'gentle' };
        }
        return {
            enabled: entry.enabled === true,
            level: normalizeStudyModeLevel(entry.level),
        };
    } catch (_err) {
        return { enabled: false, level: 'gentle' };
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

/**
 * Generates temporary system pedagogical constraints when Socratic Study Mode is ON.
 * Returns `[]` when disabled so default tutoring & existing tests remain untouched.
 */
export function buildSocraticStudyModeTemporaryMessages(studyMode = {}) {
    if (!studyMode || studyMode.enabled !== true) {
        return [];
    }

    const level = normalizeStudyModeLevel(studyMode.level);
    const strictRule = level === 'strict'
        ? 'STRICT ANTI-ANSWER-DISPENSER RULE: Do NOT reveal the final numerical/symbolic answer or full completed solution under any circumstance until the student attempts at least two guided reasoning steps (unless they explicitly type "直接给我完整解析").'
        : 'GENTLE SCAFFOLDING RULE: Do NOT dump the full final answer right away; reveal only the first conceptual clue or sub-step and invite the student to try the next move.';

    return [{
        role: 'system',
        content: [
            '[UniStudy Socratic Study Mode · ACTIVE]',
            `Mode Level: ${STUDY_MODE_LEVELS[level].label} (${level})`,
            'You are acting as a Socratic learning coach (aligned with Claude Learning Mode & ChatGPT Study Mode):',
            `1. ${strictRule}`,
            '2. Diagnose First: Start with at most ONE short, concrete diagnostic question or hint that checks the student’s current intuition.',
            '3. Incremental Disclosure: Keep each turn concise and focused on a single conceptual step; wait for the student’s generation before unlocking the next step.',
            '4. Active Recall Closure: Once the student reaches the right insight, affirm what they figured out and optionally offer 1 quick variation question to verify transfer.',
            '5. Always cite grounded subject sources if available and preserve KaTeX math formatting ($...$ / $$...$$).',
        ].join('\n'),
    }];
}
