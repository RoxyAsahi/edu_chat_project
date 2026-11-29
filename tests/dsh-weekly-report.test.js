const test = require('node:test');
const assert = require('assert/strict');
const path = require('path');
const { pathToFileURL } = require('url');

const load = (rel) => import(pathToFileURL(path.join(__dirname, '..', rel)).href);

const DAY = 24 * 60 * 60 * 1000;
const NOW = new Date(2026, 10, 29, 15, 0, 0).getTime(); // a Sunday afternoon, local time
const entry = (cardId, daysAgo, rating, source = 'review') => ({ cardId, at: NOW - daysAgo * DAY, rating, source });
const cards = [
    { id: 'a', conceptLabel: '导数定义' },
    { id: 'b', conceptLabel: '链式法则' },
    { id: 'c', front: '极限的夹逼准则是什么' },
];

test('an empty week gives an empty report and no draft', async () => {
    const { buildWeeklyReport } = await load('src/modules/main/dsh/weeklyReport.mjs');
    const report = buildWeeklyReport({ reviewLog: [entry('a', 9, 3)], cards, now: NOW });
    assert.equal(report.empty, true);
    assert.equal(report.prompt, '');
    assert.equal(report.days.length, 7);
    assert.equal(report.days[6].label, '今天');
});

test('the week counts practice by day, compares with last week and finds weak spots', async () => {
    const { buildWeeklyReport } = await load('src/modules/main/dsh/weeklyReport.mjs');
    const reviewLog = [
        entry('a', 0, 1), entry('a', 0, 3), entry('b', 2, 1), entry('b', 2, 2), entry('c', 3, 4), entry('c', 5, 3),
        entry('c', 6, 1, 'capture'), // a capture is not practice but marks a new card
        entry('b', 10, 3), // last week
        entry('a', 20, 3, 'capture'), // a and b are older cards
        entry('b', 20, 3, 'capture'),
        entry('a', 0, 4, 'model'), // the tutor's own rating is not practice
    ];
    const report = buildWeeklyReport({ reviewLog, cards, now: NOW });
    assert.equal(report.empty, false);
    assert.equal(report.week.reviews, 6);
    assert.equal(report.week.correct, 3);
    assert.equal(report.previous.reviews, 1);
    assert.equal(report.activeDays, 4);
    assert.equal(report.newCards, 1);
    assert.equal(report.days[6].reviews, 2);
    assert.equal(report.days[4].reviews, 2);
    assert.deepEqual(report.weakSpots.map((c) => c.label), ['链式法则', '导数定义']);
    assert.deepEqual(report.strongest.map((c) => c.label), ['极限的夹逼准则是什么']);
    assert.match(report.headline, /4 天在练，做了 6 题，答对 50%，比上周多 5 题/);
    assert.match(report.prompt, /「链式法则」/);
    assert.match(report.prompt, /下周/);
});

test('keepEntry leaves out entries the caller does not want', async () => {
    const { buildWeeklyReport } = await load('src/modules/main/dsh/weeklyReport.mjs');
    const report = buildWeeklyReport({
        reviewLog: [entry('a', 1, 3), entry('seed_fsrs_x', 1, 3)],
        cards,
        keepEntry: (e) => !e.cardId.startsWith('seed_fsrs_'),
        now: NOW,
    });
    assert.equal(report.week.reviews, 1);
});

test('the review page draws the week and hides it when empty', async () => {
    const { buildWeeklyReportMarkup } = await load('src/modules/renderer/app/dshLearning/weeklyReportView.js');
    const { buildWeeklyReport } = await load('src/modules/main/dsh/weeklyReport.mjs');
    assert.equal(buildWeeklyReportMarkup({}), '');
    assert.equal(buildWeeklyReportMarkup({ weeklyReport: { empty: true } }), '');
    const weeklyReport = buildWeeklyReport({ reviewLog: [entry('a', 0, 1), entry('b', 1, 3)], cards, now: NOW });
    const html = buildWeeklyReportMarkup({ weeklyReport });
    assert.match(html, /这周学得怎么样/);
    assert.match(html, /data-fsrs-weekly-plan/);
    assert.equal((html.match(/fsrs-weekly__day"/g) || []).length, 7);
    const text = html.replace(/<[^>]+>/g, ' ');
    assert.doesNotMatch(text, /FSRS|review|lapses/i);
});

test('focus rounds this week add their minutes and notes to the report and the plan draft', async () => {
    const { buildWeeklyReport } = await load('src/modules/main/dsh/weeklyReport.mjs');
    const { buildWeeklyReportMarkup } = await load('src/modules/renderer/app/dshLearning/weeklyReportView.js');
    const round = (daysAgo, minutes, note, extra = {}) => ({
        status: 'finished', goal: '导数', endedAt: NOW - daysAgo * DAY, result: { minutes, note }, ...extra,
    });
    const focusSessions = [
        round(0, 25, '链式法则还是会漏'),
        round(2, 30, ''),
        round(9, 40, '上周的'),
        round(1, 20, '没结束', { status: 'running' }),
    ];
    const onlyFocus = buildWeeklyReport({ focusSessions, now: NOW });
    assert.equal(onlyFocus.empty, false);
    assert.deepEqual({ rounds: onlyFocus.focus.rounds, minutes: onlyFocus.focus.minutes }, { rounds: 2, minutes: 55 });
    assert.deepEqual(onlyFocus.focus.notes, [{ day: '今天', goal: '导数', note: '链式法则还是会漏' }]);
    assert.equal(onlyFocus.headline, '这周专注了 2 轮、共 55 分钟，还没开始复习。');
    assert.match(onlyFocus.prompt, /每轮结束时我记下的：「链式法则还是会漏」/);

    const withReviews = buildWeeklyReport({ reviewLog: [entry('a', 0, 3)], cards, focusSessions, now: NOW });
    assert.match(withReviews.headline, /专注了 2 轮、共 55 分钟。$/);
    const html = buildWeeklyReportMarkup({ weeklyReport: withReviews });
    assert.match(html, /专注 2 轮 · 55 分钟/);
    assert.match(html, /链式法则还是会漏/);

    assert.equal(buildWeeklyReport({ focusSessions: [], now: NOW }).empty, true);
    assert.equal(buildWeeklyReport({ reviewLog: [entry('a', 0, 3)], cards, now: NOW }).focus.rounds, 0);
});
