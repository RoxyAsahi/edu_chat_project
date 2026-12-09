/**
 * "开始今日学习": turns the FSRS dashboard into one short, interleaved session.
 * With an exam coming up, the caller passes the exam and its options so the
 * mix leans toward review (see examCountdown.js).
 *
 * Pure helpers only (no DOM, no IPC) so the plan can be tested in Node. The
 * plan comes from scheduling data the main process computed (due cards,
 * concept mastery, next steps); the model only runs the session it is given.
 */

import { examPlanLine, examStage, EXAM_STAGE } from './examCountdown.js';

export const DAILY_SESSION_HEADER = '【今日学习】';
export const DAILY_SESSION_DEFAULTS = Object.freeze({
    maxReviews: 6,
    maxFocus: 2,
    minutesPerReview: 1.5,
    minutesPerFocus: 5,
    minutesForNew: 8,
    allowNew: true,
});

function clean(value) {
    return String(value ?? '').replace(/\s+/g, ' ').trim();
}

function conceptKey(card) {
    return clean(card?.conceptId) || clean(card?.conceptLabel) || clean(card?.front);
}

/**
 * Round-robin across concepts so two cards on the same concept never sit next
 * to each other while another concept still has cards waiting (interleaving).
 * Within a concept the order given (most overdue first) is kept.
 */
export function interleaveByConcept(cards = []) {
    const groups = new Map();
    for (const card of cards) {
        const key = conceptKey(card);
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(card);
    }
    const queues = [...groups.values()];
    const out = [];
    let last = '';
    while (out.length < cards.length) {
        let pick = queues.findIndex((q) => q.length > 0 && conceptKey(q[0]) !== last);
        if (pick < 0) pick = queues.findIndex((q) => q.length > 0);
        const card = queues[pick].shift();
        last = conceptKey(card);
        out.push(card);
        // Rotate the used queue to the back so other concepts go first next time.
        queues.push(queues.splice(pick, 1)[0]);
    }
    return out;
}

/**
 * @param {object} dashboard getFsrsDashboard() result
 * @param {object} options DAILY_SESSION_DEFAULTS overrides; `exam` is the
 *   upcoming exam from examCountdown.upcomingExam (its options come from
 *   dailyOptionsForExam and are passed in by the caller)
 * @returns {{ reviews: object[], focus: object[], advance: object|null, minutes: number, isEmpty: boolean }}
 */
export function buildDailySessionPlan(dashboard = {}, options = {}) {
    const cfg = { ...DAILY_SESSION_DEFAULTS, ...options };
    const due = (Array.isArray(dashboard?.dueCards) ? dashboard.dueCards : [])
        .filter((card) => clean(card?.front) && card?.demo !== true)
        .sort((a, b) => Number(a.dueAt || 0) - Number(b.dueAt || 0)
            || Number(a.retrievability ?? 1) - Number(b.retrievability ?? 1));
    const reviews = interleaveByConcept(due.slice(0, cfg.maxReviews)).map((card) => ({
        cardId: card.id || '',
        front: clean(card.front).slice(0, 120),
        conceptLabel: clean(card.conceptLabel),
        lapses: Number(card.lapses || 0),
    }));

    const steps = Array.isArray(dashboard?.nextSteps) ? dashboard.nextSteps : [];
    const reviewConcepts = new Set(reviews.map((r) => r.conceptLabel).filter(Boolean));
    const focus = steps
        .filter((s) => (s?.kind === 'repair' || s?.kind === 'strengthen') && clean(s.label))
        .filter((s) => !reviewConcepts.has(clean(s.label)))
        .slice(0, cfg.maxFocus)
        .map((s) => ({ label: clean(s.label), kind: s.kind, reason: clean(s.reason) }));
    const advanceStep = cfg.allowNew === false ? null : steps.find((s) => s?.kind === 'advance' && clean(s.label));
    const advance = advanceStep ? { label: clean(advanceStep.label), reason: clean(advanceStep.reason) } : null;

    const minutes = Math.round(reviews.length * cfg.minutesPerReview
        + focus.length * cfg.minutesPerFocus
        + (advance ? cfg.minutesForNew : 0));
    const exam = cfg.exam && Number.isFinite(cfg.exam.days) && cfg.exam.days >= 0
        ? { title: clean(cfg.exam.title) || '考试', subject: clean(cfg.exam.subject), days: cfg.exam.days, date: clean(cfg.exam.date) }
        : null;
    return {
        reviews,
        focus,
        advance,
        minutes,
        exam,
        isEmpty: reviews.length === 0 && focus.length === 0 && !advance,
    };
}

/** Composer text for the session; the learner reviews it and decides to send. */
export function buildDailySessionRequest(plan) {
    const examLine = plan?.exam ? examPlanLine(plan.exam) : '';
    if (plan && plan.isEmpty && examLine) {
        return `${DAILY_SESSION_HEADER}${examLine}今天没有到期的复习，也还没有记录到薄弱知识点。请先出几道考试常见题摸一下我的水平，再按我错的地方讲。`;
    }
    if (!plan || plan.isEmpty) {
        return `${DAILY_SESSION_HEADER}今天没有到期的复习，也还没有记录到薄弱知识点。请先问我想学什么，再用一两道小题摸一下我的起点。`;
    }
    const lines = [`${DAILY_SESSION_HEADER}按下面的顺序带我学，大约 ${plan.minutes} 分钟：`];
    if (examLine) lines.splice(1, 0, examLine);
    let n = 1;
    if (plan.exam && examStage(plan.exam.days) === EXAM_STAGE.SPRINT) {
        lines.push(`${n}. 我先做完闭卷自测，交卷后把错题和没把握的题告诉你，你从最薄弱的讲起。`);
        n += 1;
    }
    if (plan.reviews.length) {
        lines.push(`${n}. 复习 ${plan.reviews.length} 道（已按知识点交错排好，按这个顺序来）：`);
        plan.reviews.forEach((r, i) => {
            const variantHint = Number(r.lapses || 0) >= 2 ? '〔反复易错·请改数字出同构变式〕' : '';
            lines.push(`   ${i + 1}) ${r.front}${r.conceptLabel ? `［${r.conceptLabel}］` : ''}${r.cardId ? `（卡号 ${r.cardId}）` : ''}${variantHint}`);
        });
        n += 1;
    }
    if (plan.focus.length) {
        lines.push(`${n}. 补薄弱点：${plan.focus.map((f) => `「${f.label}」`).join('、')}，先让我自己讲一遍，再针对漏洞讲解。`);
        n += 1;
    }
    if (plan.advance) {
        lines.push(`${n}. 学一点新的：「${plan.advance.label}」，先出一道题让我试试，再讲。`);
    }
    lines.push('规则：先用 todo_write 把这几步列成今天的清单；复习题每次只出一张 quest-card，等我作答后再出下一张，不要一次全给；复习题的 quest-card 里加 "reviewCardId":"卡号"（照抄上面的卡号，问法可以改写）；最后用两三句话总结今天哪里进步了、哪里还要再练。');
    return lines.join('\n');
}
