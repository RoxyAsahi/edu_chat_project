const test = require('node:test');
const assert = require('assert/strict');

const load = () => import('../src/modules/renderer/app/dshLearning/examCountdown.js');
const loadDaily = () => import('../src/modules/renderer/app/dshLearning/dailySession.js');

const NOW = new Date(2026, 10, 29, 21, 30); // 29 Nov, late evening

test('days are counted by calendar date, and bad dates are dropped', async () => {
    const { daysUntilExam, normalizeExamPlans } = await load();
    assert.equal(daysUntilExam('2026-11-30', NOW), 1);
    assert.equal(daysUntilExam('2026-11-29', NOW), 0);
    assert.equal(daysUntilExam('2026-12-09', NOW), 10);
    assert.equal(daysUntilExam('2026-11-28', NOW), -1);
    assert.equal(daysUntilExam('2026-02-30', NOW), null);
    const plans = normalizeExamPlans([{ date: '2026-12-01' }, { date: 'soon' }, null, { id: 'x', title: '  期中  ', subject: '物理', date: '2026-12-09' }]);
    assert.equal(plans.length, 2);
    assert.equal(plans[0].title, '考试');
    assert.deepEqual(plans[1], { id: 'x', title: '期中', subject: '物理', date: '2026-12-09' });
});

test('the nearest exam for this subject wins; an exam for all subjects counts everywhere', async () => {
    const { upcomingExam, formatExamCountdown } = await load();
    const plans = [
        { id: 'a', title: '期末', subject: '', date: '2027-01-10' },
        { id: 'b', title: '期中', subject: '物理', date: '2026-12-09' },
        { id: 'c', title: '月考', subject: '化学', date: '2026-12-01' },
        { id: 'd', title: '旧考', subject: '物理', date: '2026-11-20' },
    ];
    assert.equal(upcomingExam(plans, { subject: '物理', now: NOW }).id, 'b');
    assert.equal(upcomingExam(plans, { subject: '数学', now: NOW }).id, 'a');
    assert.equal(upcomingExam(plans, { subject: '', now: NOW }).id, 'a');
    assert.equal(formatExamCountdown(upcomingExam(plans, { subject: '物理', now: NOW })), '距期中 10 天');
    assert.equal(formatExamCountdown({ title: '期中', days: 1 }), '明天考期中');
    assert.equal(formatExamCountdown({ title: '期中', days: 0 }), '今天考期中');
    assert.equal(formatExamCountdown(null), '');
});

test('the closer the exam, the more review and the less new content', async () => {
    const { examStage, dailyOptionsForExam, EXAM_STAGE } = await load();
    assert.equal(examStage(30), EXAM_STAGE.NORMAL);
    assert.equal(examStage(10), EXAM_STAGE.RAMP);
    assert.equal(examStage(5), EXAM_STAGE.FINAL_WEEK);
    assert.equal(examStage(3), EXAM_STAGE.SPRINT);
    assert.equal(examStage(0), EXAM_STAGE.SPRINT);
    assert.deepEqual(dailyOptionsForExam(null), {});
    assert.equal(dailyOptionsForExam({ days: 10 }).allowNew, true);
    assert.ok(dailyOptionsForExam({ days: 10 }).maxReviews > 6);
    assert.equal(dailyOptionsForExam({ days: 5 }).allowNew, false);
    assert.equal(dailyOptionsForExam({ days: 2 }).allowNew, false);
});

test('the day plan follows the exam: no new content and a self-test first in the last three days', async () => {
    const { dailyOptionsForExam } = await load();
    const { buildDailySessionPlan, buildDailySessionRequest } = await loadDaily();
    const dashboard = {
        dueCards: Array.from({ length: 12 }, (_, i) => ({ id: `c${i}`, conceptId: `k${i % 3}`, conceptLabel: `k${i % 3}`, front: `题 ${i}`, dueAt: i })),
        nextSteps: [{ kind: 'repair', label: '受力分析' }, { kind: 'advance', label: '动量守恒' }],
    };
    const normal = buildDailySessionPlan(dashboard);
    assert.equal(normal.reviews.length, 6);
    assert.ok(normal.advance);
    assert.equal(normal.exam, null);

    const sprintExam = { title: '期中', subject: '物理', days: 2, date: '2026-12-01' };
    const sprint = buildDailySessionPlan(dashboard, { ...dailyOptionsForExam(sprintExam), exam: sprintExam });
    assert.equal(sprint.reviews.length, 10);
    assert.equal(sprint.advance, null);
    const text = buildDailySessionRequest(sprint);
    assert.match(text, /还有 2 天/);
    assert.match(text, /考前冲刺/);
    assert.match(text, /闭卷自测/);
    assert.doesNotMatch(text, /学一点新的/);

    const ramp = { title: '期中', subject: '', days: 10 };
    const rampText = buildDailySessionRequest(buildDailySessionPlan(dashboard, { ...dailyOptionsForExam(ramp), exam: ramp }));
    assert.match(rampText, /复习多一些/);
    assert.match(rampText, /学一点新的/);
});

test('adding, removing and dropping past exams', async () => {
    const { upsertExamPlan, removeExamPlan, dropPastExams, MAX_EXAM_PLANS } = await load();
    let plans = upsertExamPlan([], { id: 'a', title: '期中', date: '2026-12-09' });
    plans = upsertExamPlan(plans, { id: 'a', title: '期中考', date: '2026-12-10' });
    assert.equal(plans.length, 1);
    assert.equal(plans[0].date, '2026-12-10');
    plans = upsertExamPlan(plans, { id: 'old', title: '旧', date: '2026-11-01' });
    assert.deepEqual(dropPastExams(plans, NOW).map((p) => p.id), ['a']);
    assert.deepEqual(removeExamPlan(plans, 'a').map((p) => p.id), ['old']);
    const many = Array.from({ length: 20 }, (_, i) => ({ id: `e${i}`, date: '2026-12-20' }));
    assert.equal(upsertExamPlan(many, { id: 'new', date: '2026-12-21' }).length, MAX_EXAM_PLANS);
});

test('the planner shows the countdown, past exams stay hidden, and names are escaped', async () => {
    const { buildExamPlannerMarkup } = await load();
    const empty = buildExamPlannerMarkup([], { subject: '物理', now: NOW });
    assert.match(empty, /设个考试日期/);
    assert.match(empty, /data-exam-form/);
    const html = buildExamPlannerMarkup([
        { id: 'b', title: '<期中>', subject: '物理', date: '2026-12-09' },
        { id: 'd', title: '旧考', subject: '物理', date: '2026-11-20' },
    ], { subject: '物理', now: NOW });
    assert.match(html, /&lt;期中&gt; 10 天/);
    assert.match(html, /data-exam-remove="b"/);
    assert.doesNotMatch(html, /旧考/);
    assert.match(html, /min="2026-11-29"/);
});
