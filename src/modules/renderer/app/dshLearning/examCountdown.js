/**
 * Exam dates and the countdown sprint.
 *
 * The student sets an exam (name, date, which subject or all subjects). The
 * nearest upcoming one decides how "今天" is mixed:
 *   - more than 14 days left: the usual plan;
 *   - 8 to 14 days: more review, still a little new content;
 *   - 4 to 7 days: review and weak spots only, no new content;
 *   - 3 days or fewer: sprint, a closed-book self-test first, then weak spots.
 *
 * Pure helpers only (no DOM, no IPC). Plans are saved in settings as
 * `examPlans: [{ id, title, subject, date: 'YYYY-MM-DD' }]`.
 */

export const MAX_EXAM_PLANS = 12;
export const EXAM_STAGE = Object.freeze({
    NORMAL: 'normal',
    RAMP: 'ramp',
    FINAL_WEEK: 'final-week',
    SPRINT: 'sprint',
});

const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const DAY_MS = 24 * 60 * 60 * 1000;

function clean(value, max = 40) {
    return String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
}

function parseDate(text) {
    const match = DATE_PATTERN.exec(String(text || '').trim());
    if (!match) return null;
    const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
    const date = new Date(year, month - 1, day);
    if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return null;
    return date;
}

function startOfDay(value) {
    const date = value instanceof Date ? new Date(value.getTime()) : new Date(value);
    date.setHours(0, 0, 0, 0);
    return date;
}

/** Local calendar date as YYYY-MM-DD. */
export function toDateKey(value = new Date()) {
    const date = value instanceof Date ? value : new Date(value);
    const pad = (n) => String(n).padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** Keeps well-formed plans only, newest list order kept, at most MAX_EXAM_PLANS. */
export function normalizeExamPlans(list) {
    if (!Array.isArray(list)) return [];
    const out = [];
    const seen = new Set();
    for (const raw of list) {
        if (!raw || typeof raw !== 'object') continue;
        const date = clean(raw.date, 10);
        if (!parseDate(date)) continue;
        let id = clean(raw.id, 40) || `exam_${date}_${out.length}`;
        while (seen.has(id)) id = `${id}_`;
        seen.add(id);
        out.push({
            id,
            title: clean(raw.title, 20) || '考试',
            subject: clean(raw.subject, 40),
            date,
        });
        if (out.length >= MAX_EXAM_PLANS) break;
    }
    return out;
}

/** Whole calendar days from today to the exam; 0 on the day, negative once past. */
export function daysUntilExam(date, now = new Date()) {
    const target = parseDate(date);
    if (!target) return null;
    return Math.round((startOfDay(target).getTime() - startOfDay(now).getTime()) / DAY_MS);
}

/**
 * The nearest exam that is today or later and applies to this subject (an
 * exam with no subject applies to every subject).
 */
export function upcomingExam(plans, { subject = '', now = new Date() } = {}) {
    const wanted = clean(subject, 40);
    let best = null;
    for (const plan of normalizeExamPlans(plans)) {
        if (plan.subject && wanted && plan.subject !== wanted) continue;
        if (plan.subject && !wanted) continue;
        const days = daysUntilExam(plan.date, now);
        if (days === null || days < 0) continue;
        if (!best || days < best.days || (days === best.days && plan.subject && !best.subject)) {
            best = { ...plan, days };
        }
    }
    return best;
}

export function examStage(days) {
    if (!Number.isFinite(days) || days < 0) return EXAM_STAGE.NORMAL;
    if (days <= 3) return EXAM_STAGE.SPRINT;
    if (days <= 7) return EXAM_STAGE.FINAL_WEEK;
    if (days <= 14) return EXAM_STAGE.RAMP;
    return EXAM_STAGE.NORMAL;
}

/** Options for buildDailySessionPlan: how much review and whether new content goes in. */
export function dailyOptionsForExam(exam) {
    const stage = examStage(exam?.days);
    if (stage === EXAM_STAGE.SPRINT) return { maxReviews: 10, maxFocus: 3, allowNew: false };
    if (stage === EXAM_STAGE.FINAL_WEEK) return { maxReviews: 10, maxFocus: 3, allowNew: false };
    if (stage === EXAM_STAGE.RAMP) return { maxReviews: 8, maxFocus: 2, allowNew: true };
    return {};
}

/** "距期中 12 天" / "明天考期中" / "今天考期中". */
export function formatExamCountdown(exam) {
    if (!exam || !Number.isFinite(exam.days) || exam.days < 0) return '';
    const title = exam.title || '考试';
    if (exam.days === 0) return `今天考${title}`;
    if (exam.days === 1) return `明天考${title}`;
    return `距${title} ${exam.days} 天`;
}

/** One line for the day's request, so the tutor knows why the mix changed. */
export function examPlanLine(exam) {
    if (!exam) return '';
    const stage = examStage(exam.days);
    const when = exam.days === 0 ? '今天就考' : `还有 ${exam.days} 天`;
    const name = `${exam.subject ? `${exam.subject}` : ''}${exam.title || '考试'}`;
    if (stage === EXAM_STAGE.SPRINT) {
        return `离${name}${when}，进入考前冲刺：今天不学新内容，我先做一套闭卷自测，然后只补薄弱点，讲解要短、多出题。`;
    }
    if (stage === EXAM_STAGE.FINAL_WEEK) {
        return `离${name}${when}：今天以复习和补薄弱点为主，不学新内容。`;
    }
    if (stage === EXAM_STAGE.RAMP) {
        return `离${name}${when}：复习多一些，新内容只学一点。`;
    }
    return `离${name}${when}。`;
}

/** Adds a plan, or replaces the one with the same id. */
export function upsertExamPlan(plans, plan) {
    const list = normalizeExamPlans(plans);
    const [next] = normalizeExamPlans([plan]);
    if (!next) return list;
    const index = list.findIndex((item) => item.id === next.id);
    if (index >= 0) list[index] = next;
    else list.unshift(next);
    return normalizeExamPlans(list);
}

export function removeExamPlan(plans, id) {
    return normalizeExamPlans(plans).filter((plan) => plan.id !== id);
}

/** Exams already past are dropped when the student next edits the list. */
export function dropPastExams(plans, now = new Date()) {
    return normalizeExamPlans(plans).filter((plan) => (daysUntilExam(plan.date, now) ?? -1) >= 0);
}

function escapeText(value) {
    return String(value ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}

/**
 * The "考试安排" block at the top of the review page: the countdown, each
 * exam with a remove button, and a small form to add one.
 */
export function buildExamPlannerMarkup(plans, { subject = '', now = new Date() } = {}) {
    const list = normalizeExamPlans(plans)
        .map((plan) => ({ ...plan, days: daysUntilExam(plan.date, now) }))
        .filter((plan) => plan.days >= 0)
        .sort((a, b) => a.days - b.days);
    const next = upcomingExam(plans, { subject, now });
    const summaryPill = next
        ? `<strong class="exam-planner__countdown">${escapeText(formatExamCountdown(next))}</strong><span class="exam-planner__stage">${escapeText(examPlanLine(next))}</span>`
        : '<strong class="exam-planner__title-inline">考试安排</strong><span class="exam-planner__stage">设个考试日期，“开始今日学习”会按剩下的天数调整复习和新内容。</span>';
    const rows = list.map((plan) => `
        <li class="exam-planner__item">
            <span>${escapeText(plan.subject || '全部学科')} · ${escapeText(plan.title)} · ${escapeText(plan.date)}（${plan.days === 0 ? '今天' : `${plan.days} 天后`}）</span>
            <button type="button" class="ghost-button exam-planner__remove" data-exam-remove="${escapeText(plan.id)}" aria-label="删除这场考试">删除</button>
        </li>`).join('');
    return `
        <details class="exam-planner" aria-labelledby="examPlannerTitle">
            <summary class="exam-planner__summary">
                <span id="examPlannerTitle" class="exam-planner__headline">${summaryPill}</span>
                <span class="exam-planner__toggle-hint">${list.length > 0 ? `管理 (${list.length})` : '添加日期'}</span>
            </summary>
            <div class="exam-planner__body">
                ${rows ? `<ul class="exam-planner__list">${rows}</ul>` : ''}
                <form class="exam-planner__form" data-exam-form>
                    <input type="text" name="title" maxlength="20" placeholder="考试名，如 期中" aria-label="考试名" value="期中">
                    <input type="date" name="date" required aria-label="考试日期" min="${toDateKey(now)}">
                    <label class="exam-planner__scope"><input type="checkbox" name="thisSubject" ${subject ? 'checked' : 'disabled'}><span>只算${escapeText(subject || '当前学科')}</span></label>
                    <button type="submit" class="accent-button">添加</button>
                </form>
            </div>
        </details>`;
}
