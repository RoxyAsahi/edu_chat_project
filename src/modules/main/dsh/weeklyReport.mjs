/**
 * "这周学得怎么样": a summary of the last 7 days (today included) from the
 * review log, compared with the 7 days before. Shown on the review page and
 * turned into a draft asking the tutor to plan next week.
 *
 * Pure function: no I/O, nothing is changed. A rating of 记得 (3) or better
 * counts as correct, the same rule as reviewInsights.mjs.
 *
 * Focus rounds (/focus) that ended this week add their minutes and the
 * one-line notes the student wrote at the end of each round.
 */

const MS_PER_DAY = 24 * 60 * 60 * 1000;
// Real recall attempts; captures, pre-tests and model ratings are not practice.
const PRACTICE_SOURCES = new Set(['review', 'selftest', 'quest']);
const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

function startOfLocalDay(ts) {
    const d = new Date(ts);
    d.setHours(0, 0, 0, 0);
    return d.getTime();
}

function dayKey(ts) {
    const d = new Date(ts);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function rate(correct, total) {
    return total ? correct / total : null;
}

const MAX_FOCUS_NOTES = 4;

/** 这周结束的专注：轮数、分钟数和最近几句小结（新的在前）。 */
export function summarizeFocusWeek(focusSessions = [], { weekStart, now }) {
    const rounds = (Array.isArray(focusSessions) ? focusSessions : []).filter((f) => {
        const endedAt = Number(f?.endedAt) || 0;
        return f?.status === 'finished' && endedAt >= weekStart && endedAt <= now && Number(f?.result?.minutes) > 0;
    });
    const minutes = rounds.reduce((sum, f) => sum + Math.round(Number(f.result.minutes) || 0), 0);
    const notes = rounds
        .filter((f) => String(f.result?.note || '').trim())
        .sort((a, b) => Number(b.endedAt) - Number(a.endedAt))
        .slice(0, MAX_FOCUS_NOTES)
        .map((f) => {
            const d = new Date(Number(f.endedAt));
            return {
                day: startOfLocalDay(now) === startOfLocalDay(d.getTime()) ? '今天' : WEEKDAYS[d.getDay()],
                goal: String(f.goal || '').trim().slice(0, 60),
                note: String(f.result.note).trim().slice(0, 80),
            };
        });
    return { rounds: rounds.length, minutes, notes };
}

/**
 * @param {{ reviewLog?: object[], cards?: object[], keepEntry?: (entry: object) => boolean, now?: number }} input
 * keepEntry decides which log entries belong (subject filter, no example cards).
 */
export function buildWeeklyReport({ reviewLog = [], cards = [], keepEntry = () => true, focusSessions = [], now = Date.now() } = {}) {
    const weekStart = startOfLocalDay(now) - 6 * MS_PER_DAY;
    const prevStart = weekStart - 7 * MS_PER_DAY;
    const cardById = new Map((Array.isArray(cards) ? cards : []).map((card) => [card?.id, card]));

    const days = [];
    for (let i = 0; i < 7; i += 1) {
        const ts = weekStart + i * MS_PER_DAY + MS_PER_DAY / 2; // midday avoids DST edges
        days.push({ key: dayKey(ts), label: i === 6 ? '今天' : WEEKDAYS[new Date(ts).getDay()], reviews: 0, correct: 0 });
    }
    const dayIndex = new Map(days.map((day, i) => [day.key, i]));

    const firstSeen = new Map();
    const perConcept = new Map();
    let week = { reviews: 0, correct: 0 };
    const prev = { reviews: 0, correct: 0 };

    for (const entry of Array.isArray(reviewLog) ? reviewLog : []) {
        if (!entry || !keepEntry(entry)) continue;
        const at = Number(entry.at) || 0;
        if (entry.cardId && (!firstSeen.has(entry.cardId) || at < firstSeen.get(entry.cardId))) {
            firstSeen.set(entry.cardId, at);
        }
        if (!PRACTICE_SOURCES.has(entry.source) || at < prevStart || at > now) continue;
        const correct = Number(entry.rating) >= 3;
        if (at < weekStart) {
            prev.reviews += 1;
            if (correct) prev.correct += 1;
            continue;
        }
        week.reviews += 1;
        if (correct) week.correct += 1;
        const day = days[dayIndex.get(dayKey(at))];
        if (day) {
            day.reviews += 1;
            if (correct) day.correct += 1;
        }
        const card = cardById.get(entry.cardId);
        const label = String(card?.conceptLabel || card?.front || '').trim().slice(0, 24);
        if (!label) continue;
        const bucket = perConcept.get(label) || { label, reviews: 0, missed: 0 };
        bucket.reviews += 1;
        if (!correct) bucket.missed += 1;
        perConcept.set(label, bucket);
    }

    let newCards = 0;
    for (const at of firstSeen.values()) if (at >= weekStart && at <= now) newCards += 1;
    const activeDays = days.filter((day) => day.reviews > 0).length;
    const weakSpots = [...perConcept.values()]
        .filter((c) => c.missed > 0)
        .sort((a, b) => b.missed - a.missed || b.reviews - a.reviews)
        .slice(0, 3);
    const strongest = [...perConcept.values()]
        .filter((c) => c.missed === 0 && c.reviews >= 2)
        .sort((a, b) => b.reviews - a.reviews)
        .slice(0, 3);

    week = { ...week, rate: rate(week.correct, week.reviews) };
    const previous = { ...prev, rate: rate(prev.correct, prev.reviews) };
    const focus = summarizeFocusWeek(focusSessions, { weekStart, now });
    const empty = week.reviews === 0 && newCards === 0 && focus.rounds === 0;

    return {
        empty,
        days,
        week,
        previous,
        activeDays,
        newCards,
        weakSpots,
        strongest,
        focus,
        headline: empty ? '' : describeWeek(week, previous, activeDays, focus, newCards),
        prompt: empty ? '' : buildPlanPrompt(week, activeDays, newCards, weakSpots, focus),
    };
}

function pct(value) {
    return `${Math.round(Number(value || 0) * 100)}%`;
}

function focusPhrase(focus) {
    return focus?.rounds ? `专注了 ${focus.rounds} 轮、共 ${focus.minutes} 分钟` : '';
}

function describeWeek(week, previous, activeDays, focus = null, newCards = 0) {
    if (week.reviews === 0) {
        if (newCards === 0 && focus?.rounds) return `这周${focusPhrase(focus)}，还没开始复习。`;
        return '这周存了新卡，但还没开始复习。';
    }
    const parts = [`这周有 ${activeDays} 天在练，做了 ${week.reviews} 题，答对 ${pct(week.rate)}`];
    if (previous.reviews > 0) {
        const diff = week.reviews - previous.reviews;
        if (diff > 0) parts.push(`比上周多 ${diff} 题`);
        else if (diff < 0) parts.push(`比上周少 ${-diff} 题`);
        else parts.push('和上周一样多');
    }
    if (focus?.rounds) parts.push(focusPhrase(focus));
    return `${parts.join('，')}。`;
}

function buildPlanPrompt(week, activeDays, newCards, weakSpots, focus = null) {
    const facts = [`这周我有 ${activeDays} 天在复习，一共做了 ${week.reviews} 题`];
    if (week.reviews > 0) facts.push(`答对 ${pct(week.rate)}`);
    if (newCards > 0) facts.push(`新存了 ${newCards} 张卡`);
    const weak = weakSpots.length ? `，错得最多的是${weakSpots.map((c) => `「${c.label}」`).join('、')}` : '';
    let notes = '';
    if (focus?.rounds) {
        notes = `这周${focusPhrase(focus)}`;
        if (focus.notes?.length) notes += `，每轮结束时我记下的：${focus.notes.map((n) => `「${n.note}」`).join('')}`;
        notes += '。';
    }
    return `${facts.join('，')}${weak}。${notes}请根据这些帮我排一个下周每天 20 分钟左右的计划：先补最薄弱的地方，再安排新内容，每天写清楚做什么。`;
}
