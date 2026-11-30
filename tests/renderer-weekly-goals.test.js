const test = require('node:test');
const assert = require('assert/strict');

const loadGoals = () => import('../src/modules/renderer/app/dshLearning/weeklyGoals.js');
const loadView = () => import('../src/modules/renderer/app/dshLearning/weeklyReportView.js');

const report = { empty: false, activeDays: 4, week: { reviews: 45 }, focus: { rounds: 3, minutes: 75, notes: [] } };

test('weekly goals: normalize, suggest a bit more than this week', async () => {
    const { normalizeWeeklyGoals, hasWeeklyGoals, suggestWeeklyGoals } = await loadGoals();
    assert.deepEqual(normalizeWeeklyGoals({ days: 9, reviews: '12.7', focusMinutes: 'x' }), { days: 7, reviews: 12, focusMinutes: 0 });
    assert.deepEqual(normalizeWeeklyGoals(null), { days: 0, reviews: 0, focusMinutes: 0 });
    assert.equal(hasWeeklyGoals({}), false);
    assert.equal(hasWeeklyGoals({ reviews: 10 }), true);
    assert.deepEqual(suggestWeeklyGoals(report), { days: 5, reviews: 50, focusMinutes: 90 });
    assert.deepEqual(suggestWeeklyGoals({}), { days: 3, reviews: 20, focusMinutes: 60 });
});

test('weekly goals: progress per set goal and the plan prompt line', async () => {
    const { weeklyGoalProgress, weeklyGoalsPromptLine } = await loadGoals();
    const rows = weeklyGoalProgress({ days: 5, reviews: 40 }, report);
    assert.deepEqual(rows.map((r) => [r.key, r.done, r.target, r.pct, r.met]), [
        ['days', 4, 5, 80, false],
        ['reviews', 45, 40, 100, true],
    ]);
    assert.equal(weeklyGoalsPromptLine({}), '');
    assert.match(weeklyGoalsPromptLine({ days: 5, reviews: 40 }), /5 天在练、40 题/);
});

test('weekly goals markup: button, form with suggestions, progress list', async () => {
    const { buildWeeklyGoalsMarkup, readWeeklyGoalsForm } = await loadGoals();
    assert.match(buildWeeklyGoalsMarkup({ goals: {}, report }), /data-weekly-goals-edit[\s\S]*定个 7 天目标/);
    const form = buildWeeklyGoalsMarkup({ goals: {}, report, editing: true });
    assert.match(form, /data-weekly-goals-form/);
    assert.match(form, /name="reviews"[^>]*value="50"/);
    const shown = buildWeeklyGoalsMarkup({ goals: { days: 5, reviews: 40 }, report });
    assert.match(shown, /完成 1\/2/);
    assert.match(shown, /45\/40 ✓/);
    assert.match(shown, /data-weekly-goals-clear/);
    assert.deepEqual(readWeeklyGoalsForm({ days: { value: '6' }, reviews: { value: '' }, focusMinutes: { value: '120' } }), { days: 6, reviews: 0, focusMinutes: 120 });
});

test('weekly report keeps its old output without goals and shows goals on an empty week', async () => {
    const { buildWeeklyReportMarkup } = await loadView();
    assert.equal(buildWeeklyReportMarkup({ weeklyReport: { empty: true } }), '');
    assert.equal(buildWeeklyReportMarkup({ weeklyReport: { empty: true } }, { goals: {} }), '');
    const empty = buildWeeklyReportMarkup({ weeklyReport: { empty: true } }, { goals: { reviews: 30 } });
    assert.match(empty, /这周还没有练习记录/);
    assert.match(empty, /unico\/week\.webp/);
    assert.match(empty, /0\/30/);
    assert.match(buildWeeklyReportMarkup({ weeklyReport: { empty: true } }, { goals: {}, editingGoals: true }), /data-weekly-goals-form/);
});

test('weekly goals show the Unico cheer only when every goal is met', async () => {
    const { buildWeeklyGoalsMarkup } = await loadGoals();
    const allMet = buildWeeklyGoalsMarkup({ goals: { days: 3, reviews: 0, focusMinutes: 0 }, report: { activeDays: 5 } });
    const notMet = buildWeeklyGoalsMarkup({ goals: { days: 7, reviews: 0, focusMinutes: 0 }, report: { activeDays: 2 } });
    assert.match(allMet, /weekly-goals__cheer/);
    assert.match(allMet, /illustrations\/unico\/trophy\.webp/);
    assert.doesNotMatch(notMet, /weekly-goals__cheer/);
});
