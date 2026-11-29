// Closed-book self-test (/exam) and focus round (/focus): pure text and
// parsing helpers for the renderer. No DOM, no IPC.

const EXAM_COUNT_RE = /(\d{1,3})\s*(?:道题|道|题)/;
const EXAM_MINUTES_RE = /(\d{1,3})\s*(?:分钟|分|min|m)(?![a-z])/i;
const EXAM_UNTIMED_RE = /不计时|不限时|untimed|no\s*timer/i;
const FOCUS_STOP_WORDS = new Set(['stop', 'off', 'end', '结束', '停止', '关闭']);
const FOCUS_PAUSE_WORDS = new Set(['pause', '暂停']);
const FOCUS_RESUME_WORDS = new Set(['resume', '继续']);

/**
 * `/exam 圆锥 8题 15分钟` → `{ scope: '圆锥', count: 8, minutes: 15 }`.
 * A bare number is the question count. Limits are applied by the main process.
 * `不计时` (or 不限时) asks for a paper without a clock: `untimed: true`.
 */
export function parseExamArgs(text = '') {
    let rest = String(text ?? '').replace(/\s+/g, ' ').trim();
    const out = { scope: '', count: undefined, minutes: undefined };
    const untimed = rest.match(EXAM_UNTIMED_RE);
    if (untimed) {
        out.untimed = true;
        rest = rest.replace(untimed[0], ' ');
    }
    const count = rest.match(EXAM_COUNT_RE);
    if (count) {
        out.count = Number(count[1]);
        rest = rest.replace(count[0], ' ');
    }
    const minutes = out.untimed ? null : rest.match(EXAM_MINUTES_RE);
    if (minutes) {
        out.minutes = Number(minutes[1]);
        rest = rest.replace(minutes[0], ' ');
    }
    if (out.count === undefined) {
        const bare = rest.match(/(?:^|\s)(\d{1,3})(?=\s|$)/);
        if (bare) {
            out.count = Number(bare[1]);
            rest = rest.replace(bare[0], ' ');
        }
    }
    out.scope = rest.replace(/\s+/g, ' ').trim().slice(0, 40);
    return out;
}

/**
 * `/focus 50 背单词` → `{ action: 'start', minutes: 50, goal: '背单词' }`.
 * `/focus 结束` ends the round, `/focus 暂停` and `/focus 继续` pause and resume.
 * Text that is not a number (such as `abc`) is the goal, with the default length.
 */
export function parseFocusArgs(text = '') {
    const rest = String(text ?? '').replace(/\s+/g, ' ').trim();
    const lower = rest.toLowerCase();
    if (FOCUS_STOP_WORDS.has(lower)) return { action: 'stop' };
    if (FOCUS_PAUSE_WORDS.has(lower)) return { action: 'pause' };
    if (FOCUS_RESUME_WORDS.has(lower)) return { action: 'resume' };
    const lead = rest.match(/^(\d{1,4})\s*(?:分钟|分|min|m)?(?=\s|$)/i);
    if (lead) {
        return { action: 'start', minutes: Number(lead[1]), goal: rest.slice(lead[0].length).trim().slice(0, 60) };
    }
    return { action: 'start', minutes: undefined, goal: rest.slice(0, 60) };
}

/** `mm:ss` for a remaining time in milliseconds; never negative. */
export function formatRemaining(ms = 0) {
    const total = Math.max(0, Math.ceil(Number(ms || 0) / 1000));
    const minutes = Math.floor(total / 60);
    const seconds = total % 60;
    return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

/**
 * What a screen reader should hear as time runs down: once per whole minute,
 * plus the one-minute warning. Returns `{ text, minute }`; `text` is '' when
 * nothing new should be said since `lastMinute`.
 */
export function timerAnnouncement(remainingMs, lastMinute = null) {
    const minute = Math.max(0, Math.ceil(Number(remainingMs || 0) / 60000));
    if (minute === lastMinute) return { text: '', minute };
    if (minute === 1) return { text: '还剩 1 分钟，时间到会自动交卷。', minute };
    if (minute === 0) return { text: '', minute };
    return { text: `还剩 ${minute} 分钟。`, minute };
}

/** Labels for the confidence choice shown before each answer. */
export const CONFIDENCE_OPTIONS = Object.freeze([
    { id: 'high', label: '有把握' },
    { id: 'medium', label: '大概会' },
    { id: 'low', label: '没把握' },
]);

export function answeredCount(paper, answers = {}) {
    return (paper?.items || []).filter((item) => {
        const a = answers[item.itemId] || {};
        return item.type === 'choice' ? Number.isInteger(a.selectedIndex) : String(a.text || '').trim().length > 0;
    }).length;
}

/**
 * Headline and encouragement for a graded paper. No bare score like "0 分":
 * a low result is told as what to practise next.
 */
export function buildResultSummary(result = {}) {
    const total = Number(result.total || 0);
    const correct = Number(result.correctCount || 0);
    const unsure = Number(result.unsureCount || 0);
    const wrong = Number(result.wrongCount || 0);
    const blank = Number(result.blankCount || 0);
    if (!total) return { headline: '这次没有题目', detail: '', tone: 'neutral' };
    if (blank === total) {
        return { headline: '这次没有作答', detail: '没作答的题不会改动复习安排，有空再来试一次。', tone: 'neutral' };
    }
    const lines = [];
    if (unsure) lines.push(`还有 ${unsure} 道需要你自己对照答案确认。`);
    if (wrong) lines.push(`答错的 ${wrong} 道明天会再出现，到时再试一次就好。`);
    if (blank) lines.push(`${blank} 道没作答，不影响复习安排。`);
    if (correct === total) {
        return { headline: `全部答对：${correct} / ${total}`, detail: '这些知识点记得很牢，复习间隔会自动拉长。', tone: 'success' };
    }
    if (correct === 0) {
        return {
            headline: unsure ? `先确认 ${unsure} 道题` : '这一组还不熟，正好找到要练的地方',
            detail: lines.join(''),
            tone: 'info',
        };
    }
    return {
        headline: `答对 ${correct} / ${total}`,
        detail: lines.join('') || '继续保持。',
        tone: correct / total >= 0.6 ? 'success' : 'info',
    };
}

const STATUS_TEXT = { correct: '答对', wrong: '答错', unsure: '待确认', blank: '未作答' };

function responseText(row) {
    const r = row.response || {};
    if (row.type === 'choice') {
        return Number.isInteger(r.selectedIndex) && row.options?.[r.selectedIndex] !== undefined
            ? String(row.options[r.selectedIndex])
            : '（未作答）';
    }
    return String(r.text || '').trim() || '（未作答）';
}

/** Answered wrong after saying 有把握: the most worth looking at, so listed first. */
export function isConfidentWrong(row) {
    return row?.status === 'wrong' && row?.confidence === 'high';
}

/**
 * Result rows in display order: confident-but-wrong first, then the rest in
 * paper order. Each keeps its paper number (`number`, 1-based).
 */
export function orderResultRows(rows = []) {
    const list = (Array.isArray(rows) ? rows : []).map((row, i) => ({ row, number: i + 1 }));
    return [...list.filter((x) => isConfidentWrong(x.row)), ...list.filter((x) => !isConfidentWrong(x.row))];
}

export function rowResponseText(row) {
    return responseText(row);
}

export function rowStatusText(row) {
    return STATUS_TEXT[row?.status] || '待确认';
}

/** Markdown copy of a graded paper, for the student to keep. */
export function buildSelfTestMarkdown(paper = {}, { now = Date.now() } = {}) {
    const result = paper.result || {};
    const rows = result.items || [];
    const date = new Date(Number(paper.submittedAt || result.submittedAt || now));
    const day = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    const summary = buildResultSummary(result);
    const lines = [
        `# 闭卷自测 · ${day}`,
        '',
        `${paper.subject ? `学科：${paper.subject}　` : ''}${paper.scope ? `范围：${paper.scope}　` : ''}${paper.untimed === true || paper.minutes === null ? '不计时' : `用时上限：${paper.minutes || '-'} 分钟`}`,
        '',
        `**${summary.headline}**${summary.detail ? `　${summary.detail}` : ''}`,
        '',
    ];
    rows.forEach((row, index) => {
        lines.push(`## 第 ${index + 1} 题（${rowStatusText(row)}）`);
        if (row.conceptLabel) lines.push(`知识点：${row.conceptLabel}`);
        lines.push('', row.prompt || '', '');
        lines.push(`- 我的答案：${responseText(row)}`);
        lines.push(`- 正确答案：${row.answer || ''}`);
        lines.push('');
    });
    return lines.join('\n');
}

/** Request filled into the input box for "错题再练"; '' when nothing was wrong or left blank. */
export function buildRetryRequest(paper = {}) {
    const rows = (paper.result?.items || []).filter((row) => row.status === 'wrong' || row.status === 'blank');
    if (!rows.length) return '';
    const list = rows.map((row, i) => `${i + 1}. ${row.prompt}${row.conceptLabel ? `（${row.conceptLabel}）` : ''}`);
    return [
        '我刚做完闭卷自测，下面这几道答错了或没答上来：',
        ...list,
        '请一题一题陪我重练：先让我说说思路，再给提示，最后再对答案。',
    ].join('\n');
}

const SELF_RATING_TEXT = { done: '完成了', partial: '完成一部分', none: '没完成' };

/** Text for the summary card after a focus round. */
export function buildFocusSummary(session = {}) {
    const result = session.result || {};
    const minutes = Number(result.minutes || 0);
    const headline = session.goal ? `专注 ${minutes} 分钟 · ${session.goal}` : `专注 ${minutes} 分钟`;
    const parts = [];
    if (result.questions) {
        parts.push(`这一轮做了 ${result.questions} 道题，答对 ${result.correct} 道。`);
    }
    if (result.reason === 'reset') parts.push('提前结束了，也算数。');
    if (result.studyDay) parts.push('今天算一个学习日。');
    else if (minutes < 10) parts.push('满 10 分钟才算学习日，下一轮再多坚持一会儿。');
    return {
        headline,
        detail: parts.join(''),
        selfRating: result.selfRating || '',
        selfRatingText: SELF_RATING_TEXT[result.selfRating] || '',
        note: String(result.note || ''),
    };
}

export const FOCUS_SELF_RATINGS = Object.freeze([
    { id: 'done', label: '完成了' },
    { id: 'partial', label: '完成一部分' },
    { id: 'none', label: '没完成' },
]);
