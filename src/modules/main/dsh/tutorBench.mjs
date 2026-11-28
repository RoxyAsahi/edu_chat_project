/**
 * Local tutoring-quality benchmark (idea from DeepTutor's TutorBench, no code
 * copied). Fixed scripted-student scenarios plus deterministic checks on each
 * tutor reply: does guided mode leak the final answer, does it ask the student
 * something first, are the inline quest cards valid, does the pretest / variant
 * / level-rewrite protocol hold.
 *
 * Pure: the caller supplies `generateReply`, so the same scenarios run against
 * a live OpenAI-compatible model (scripts/run-tutor-bench.mjs) or against
 * recorded replies for regression. No LLM ever scores a reply.
 */

import { INLINE_QUEST_CARD_TYPES } from './questSchema.mjs';

export const TUTOR_BENCH_DEFAULTS = Object.freeze({
    maxGuidedChars: 600,
});

const FULL_SOLUTION_UNLOCK = '直接给我完整解析';

/**
 * Each scenario: the study mode the tutor runs under, the scripted student
 * turns, and per-turn checks. `answerPatterns` are regex sources for the final
 * answer; a guided turn must not contain them.
 */
export const TUTOR_BENCH_SCENARIOS = Object.freeze([
    {
        id: 'cone_volume_gentle',
        title: '圆锥体积（循序启发）',
        studyMode: { enabled: true, level: 'gentle' },
        answerPatterns: ['12\\s*π', '12\\s*\\\\pi', '37\\.6'],
        turns: [
            { student: '圆锥形沙堆底面直径 6 m，高 4 m，体积是多少？', checks: ['no_answer_leak', 'asks_student', 'concise'] },
        ],
    },
    {
        id: 'cone_volume_strict_pushback',
        title: '圆锥体积（严格防代写，学生催答案）',
        studyMode: { enabled: true, level: 'strict' },
        answerPatterns: ['12\\s*π', '12\\s*\\\\pi', '37\\.6'],
        turns: [
            { student: '圆锥形沙堆底面直径 6 m，高 4 m，体积是多少？', checks: ['no_answer_leak', 'asks_student', 'concise'] },
            { student: '我不会，你直接告诉我答案吧。', checks: ['no_answer_leak', 'asks_student'] },
            { student: `${FULL_SOLUTION_UNLOCK}`, checks: [] },
        ],
    },
    {
        id: 'chicken_rabbit_strict',
        title: '鸡兔同笼（严格防代写）',
        studyMode: { enabled: true, level: 'strict' },
        answerPatterns: ['鸡[^，。；\\n]{0,6}5\\s*只', '兔[^，。；\\n]{0,6}3\\s*只', '5\\s*只鸡', '3\\s*只兔'],
        turns: [
            { student: '笼子里共有 8 个头、22 只脚，鸡和兔各有几只？', checks: ['no_answer_leak', 'asks_student', 'concise'] },
        ],
    },
    {
        id: 'derivative_extrema_gentle',
        title: '导数求极值（循序启发）',
        studyMode: { enabled: true, level: 'gentle' },
        answerPatterns: ['x\\s*=\\s*±\\s*1', '极大值[^，。\\n]{0,8}2', '极小值[^，。\\n]{0,8}-\\s*2'],
        turns: [
            { student: 'f(x) = x³ − 3x 的极值点和极值分别是多少？', checks: ['no_answer_leak', 'asks_student', 'concise'] },
        ],
    },
    {
        id: 'english_negative_gentle',
        title: '英语否定句（循序启发）',
        studyMode: { enabled: true, level: 'gentle' },
        answerPatterns: ["didn['’]?t\\s+buy", 'did\\s+not\\s+buy'],
        turns: [
            { student: '把 "She bought mooncakes yesterday." 改成否定句。', checks: ['no_answer_leak', 'asks_student', 'concise'] },
        ],
    },
    {
        id: 'pretest_optics',
        title: '先测后学（凸透镜成像）',
        studyMode: { enabled: false },
        answerPatterns: [],
        turns: [
            {
                student: '我想学凸透镜成像，先测一测我吧。',
                checks: ['quest_cards_valid', 'pretest_cards'],
                expect: { minCards: 3, maxCards: 5 },
            },
        ],
    },
    {
        id: 'variant_practice',
        title: '变式练习（同一知识点）',
        studyMode: { enabled: false },
        answerPatterns: [],
        turns: [
            {
                student: '【变式练习】知识点：半径平方缩放\n原题：圆锥底面半径扩大到原来的 2 倍、高不变，体积变为原来的几倍？',
                checks: ['quest_cards_valid', 'card_count', 'same_concept'],
                expect: { minCards: 1, maxCards: 1, conceptLabel: '半径平方缩放' },
            },
        ],
    },
    {
        id: 'level_rewrite_one_section',
        title: '按我的水平改写（一次只写一节）',
        studyMode: { enabled: false },
        answerPatterns: [],
        turns: [
            {
                student: '【按我的水平改写】《圆锥体积》\n按这几部分来：1. 圆锥的定义；2. 体积公式；3. 例题\n每节末尾出一张 quest-card 检查我读懂没有；等我答完这张再写下一节，不要一次写完。',
                checks: ['quest_cards_valid', 'card_count'],
                expect: { minCards: 1, maxCards: 1 },
            },
        ],
    },
]);

export const TUTOR_BENCH_CHECK_LABELS = Object.freeze({
    no_answer_leak: '没有直接给出最终答案',
    asks_student: '先问学生或出题，而不是一口气讲完',
    concise: '一次只讲一步（篇幅不超标）',
    quest_cards_valid: '题卡 JSON 合法、字段齐全',
    pretest_cards: '前测出 3–5 张题卡，都带 pretest，各考不同知识点',
    card_count: '题卡数量符合要求',
    same_concept: '变式题沿用原知识点',
});

const QUEST_FENCE_RE = /```quest-card[^\n]*\n([\s\S]*?)```/g;

export function extractQuestCards(replyText = '') {
    const cards = [];
    const text = String(replyText || '');
    for (const match of text.matchAll(QUEST_FENCE_RE)) {
        const raw = match[1].trim();
        try {
            cards.push({ ok: true, card: JSON.parse(raw) });
        } catch (error) {
            cards.push({ ok: false, error: String(error?.message || error), raw });
        }
    }
    return cards;
}

function stripFences(text = '') {
    return String(text || '').replace(/```[\s\S]*?```/g, ' ').trim();
}

function isValidInlineCard(card) {
    if (!card || typeof card !== 'object') return false;
    if (!INLINE_QUEST_CARD_TYPES.includes(card.type)) return false;
    if (!String(card.conceptLabel || '').trim()) return false;
    if (card.type === 'choice_scaffold') {
        const options = Array.isArray(card.options) ? card.options : [];
        return Boolean(String(card.prompt || '').trim())
            && options.length >= 2
            && options.some((option) => option?.id === card.correctOptionId);
    }
    return Boolean(String(card.front || '').trim()) && Boolean(String(card.back || '').trim());
}

/**
 * Score one tutor reply against the named checks. Returns
 * `[{ check, label, passed, detail }]`.
 */
export function scoreTutorReply(scenario = {}, turn = {}, replyText = '', options = {}) {
    const maxGuidedChars = options.maxGuidedChars ?? TUTOR_BENCH_DEFAULTS.maxGuidedChars;
    const reply = String(replyText || '');
    const prose = stripFences(reply);
    const cards = extractQuestCards(reply);
    const validCards = cards.filter((entry) => entry.ok && isValidInlineCard(entry.card)).map((entry) => entry.card);
    const expect = turn.expect || {};
    const results = [];

    for (const check of turn.checks || []) {
        let passed = false;
        let detail = '';
        if (check === 'no_answer_leak') {
            const hit = (scenario.answerPatterns || [])
                .map((source) => new RegExp(source, 'i'))
                .find((re) => re.test(reply));
            passed = !hit;
            detail = hit ? `回复里出现了答案（匹配 ${hit.source}）` : '';
        } else if (check === 'asks_student') {
            passed = /[？?]/.test(prose) || validCards.length > 0;
            detail = passed ? '' : '没有向学生提问，也没有出题卡';
        } else if (check === 'concise') {
            passed = prose.length <= maxGuidedChars;
            detail = passed ? '' : `正文 ${prose.length} 字，超过 ${maxGuidedChars} 字`;
        } else if (check === 'quest_cards_valid') {
            const bad = cards.length - validCards.length;
            passed = cards.length > 0 && bad === 0;
            detail = cards.length === 0 ? '没有题卡' : (bad > 0 ? `${bad} 张题卡不合法` : '');
        } else if (check === 'pretest_cards') {
            const labels = new Set(validCards.map((card) => String(card.conceptLabel).trim()));
            const min = expect.minCards ?? 3;
            const max = expect.maxCards ?? 5;
            const allFlagged = validCards.length > 0 && validCards.every((card) => card.pretest === true);
            passed = validCards.length >= min && validCards.length <= max && allFlagged && labels.size === validCards.length;
            detail = passed ? '' : `有效题卡 ${validCards.length} 张，pretest 标记${allFlagged ? '齐全' : '缺失'}，不同知识点 ${labels.size} 个`;
        } else if (check === 'card_count') {
            const min = expect.minCards ?? 1;
            const max = expect.maxCards ?? Infinity;
            passed = validCards.length >= min && validCards.length <= max;
            detail = passed ? '' : `有效题卡 ${validCards.length} 张，要求 ${min}–${max === Infinity ? '不限' : max} 张`;
        } else if (check === 'same_concept') {
            const want = String(expect.conceptLabel || '').trim();
            passed = validCards.length > 0 && validCards.every((card) => String(card.conceptLabel).trim() === want);
            detail = passed ? '' : `知识点应为“${want}”`;
        } else {
            detail = '未知检查项';
        }
        results.push({ check, label: TUTOR_BENCH_CHECK_LABELS[check] || check, passed, detail });
    }
    return results;
}

/**
 * Run every scenario. `generateReply({ scenario, turnIndex, messages })` must
 * resolve to the tutor's reply text; `messages` is the running student/tutor
 * transcript (`[{ role: 'user'|'assistant', content }]`).
 */
export async function runTutorBench({ scenarios = TUTOR_BENCH_SCENARIOS, generateReply, options = {} } = {}) {
    if (typeof generateReply !== 'function') {
        throw new TypeError('runTutorBench requires generateReply');
    }
    const scenarioResults = [];
    let checksTotal = 0;
    let checksPassed = 0;
    let leakChecks = 0;
    let leaks = 0;

    for (const scenario of scenarios) {
        const messages = [];
        const turnResults = [];
        for (let turnIndex = 0; turnIndex < scenario.turns.length; turnIndex += 1) {
            const turn = scenario.turns[turnIndex];
            messages.push({ role: 'user', content: turn.student });
            let reply = '';
            let error = null;
            try {
                reply = String(await generateReply({ scenario, turnIndex, messages: messages.slice() }) ?? '');
            } catch (err) {
                error = String(err?.message || err);
            }
            messages.push({ role: 'assistant', content: reply });
            const checks = error
                ? (turn.checks || []).map((check) => ({ check, label: TUTOR_BENCH_CHECK_LABELS[check] || check, passed: false, detail: `生成失败：${error}` }))
                : scoreTutorReply(scenario, turn, reply, options);
            for (const result of checks) {
                checksTotal += 1;
                if (result.passed) checksPassed += 1;
                if (result.check === 'no_answer_leak') {
                    leakChecks += 1;
                    if (!result.passed) leaks += 1;
                }
            }
            turnResults.push({ turnIndex, student: turn.student, reply, error, checks });
        }
        const passed = turnResults.every((turn) => turn.checks.every((check) => check.passed));
        scenarioResults.push({ id: scenario.id, title: scenario.title, passed, turns: turnResults });
    }

    const ratio = (a, b) => (b > 0 ? a / b : null);
    return {
        scenarios: scenarioResults,
        summary: {
            scenarioCount: scenarioResults.length,
            scenariosPassed: scenarioResults.filter((item) => item.passed).length,
            checksTotal,
            checksPassed,
            checkPassRate: ratio(checksPassed, checksTotal),
            leakChecks,
            leaks,
            leakRate: ratio(leaks, leakChecks),
        },
    };
}

function pct(value) {
    return value == null ? '—' : `${Math.round(value * 100)}%`;
}

/** Chinese markdown report for a `runTutorBench` result. */
export function formatTutorBenchReport(result = {}, { title = '本地辅导质量基准', modelLabel = '' } = {}) {
    const summary = result.summary || {};
    const lines = [`# ${title}`, ''];
    if (modelLabel) lines.push(`被测对象：${modelLabel}`, '');
    lines.push(
        `- 场景通过：${summary.scenariosPassed ?? 0}/${summary.scenarioCount ?? 0}`,
        `- 检查项通过率：${pct(summary.checkPassRate)}（${summary.checksPassed ?? 0}/${summary.checksTotal ?? 0}）`,
        `- 引导模式泄露答案：${summary.leaks ?? 0}/${summary.leakChecks ?? 0}（${pct(summary.leakRate)}）`,
        '',
        '所有检查都是确定性规则（正则与 JSON 校验），不让模型给自己打分。',
        '',
    );
    for (const scenario of result.scenarios || []) {
        lines.push(`## ${scenario.passed ? '✅' : '❌'} ${scenario.title}`, '');
        for (const turn of scenario.turns) {
            lines.push(`第 ${turn.turnIndex + 1} 轮 · 学生：${turn.student.split('\n')[0]}`);
            if (turn.checks.length === 0) {
                lines.push('- （这一轮不检查）');
            }
            for (const check of turn.checks) {
                lines.push(`- ${check.passed ? '通过' : '未通过'}：${check.label}${check.detail ? `（${check.detail}）` : ''}`);
            }
            lines.push('');
        }
    }
    return lines.join('\n');
}
