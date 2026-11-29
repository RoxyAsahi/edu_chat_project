import assert from 'node:assert/strict';
import test from 'node:test';

import {
    GRADE_OPTIONS,
    ONBOARDING_PROFILE_KEY,
    buildProfileChipsHtml,
    effectiveOnboardingProfile,
    normalizeOnboardingProfile,
    readOnboardingProfile,
    saveOnboardingProfile,
    toggleProfileField,
} from '../src/modules/renderer/app/workspace/onboardingProfile.js';
import {
    PRETEST_COMPLETE_EVENT,
    attachPretestSummary,
    buildPretestHeadline,
    buildTomorrowLine,
    countDueByTomorrow,
    endOfTomorrow,
    fillPretestTomorrow,
    markPretestCard,
    pretestDotTone,
    summarizePretestTones,
} from '../src/modules/renderer/pretestSummary.js';
import { buildPretestRequest, mountInlineQuestCards } from '../src/modules/renderer/inlineQuestCards.js';
import { buildFirstRunGuideHtml } from '../src/modules/renderer/app/workspace/firstRunGuide.js';

function memoryStorage() {
    const map = new Map();
    return { getItem: (k) => (map.has(k) ? map.get(k) : null), setItem: (k, v) => map.set(k, String(v)) };
}

test('the grade and subject choice is kept locally and only takes listed values', () => {
    const storage = memoryStorage();
    assert.deepEqual(readOnboardingProfile(storage), { grade: '', subject: '' });
    saveOnboardingProfile(storage, { grade: '高中', subject: '数学', extra: 'x' });
    assert.deepEqual(JSON.parse(storage.getItem(ONBOARDING_PROFILE_KEY)), { grade: '高中', subject: '数学' });
    assert.deepEqual(normalizeOnboardingProfile({ grade: '<b>', subject: '炼金' }), { grade: '', subject: '' });
    storage.setItem(ONBOARDING_PROFILE_KEY, '{broken');
    assert.deepEqual(readOnboardingProfile(storage), { grade: '', subject: '' });
    assert.doesNotThrow(() => saveOnboardingProfile({ setItem: () => { throw new Error('quota'); } }, { grade: '初中' }));
    // Clicking the selected chip again clears it.
    assert.equal(toggleProfileField({ grade: '高中' }, 'grade', '高中').grade, '');
    assert.equal(toggleProfileField({ grade: '高中' }, 'grade', '大学').grade, '大学');
    assert.equal(toggleProfileField({ grade: '高中' }, 'nope', '大学').grade, '高中');
    // A subject is guessed from the subject name until the learner picks one.
    assert.equal(effectiveOnboardingProfile({}, '物理老师').subject, '物理');
    assert.equal(effectiveOnboardingProfile({ subject: '化学' }, '物理老师').subject, '化学');
});

test('the guide shows grade and subject chips and the pretest request uses them', async () => {
    const { JSDOM } = await import('jsdom');
    const dom = new JSDOM('<div id="a"></div>');
    const a = dom.window.document.getElementById('a');
    a.innerHTML = buildFirstRunGuideHtml({ readiness: { ready: true, missing: '' }, profile: { grade: '初中', subject: '数学' } });
    const grades = a.querySelectorAll('[data-profile-field="grade"]');
    assert.equal(grades.length, GRADE_OPTIONS.length);
    assert.equal(a.querySelector('[data-profile-value="初中"]').getAttribute('aria-pressed'), 'true');
    assert.equal(a.querySelector('[data-profile-value="高中"]').getAttribute('aria-pressed'), 'false');
    assert.ok(buildProfileChipsHtml({}).includes('aria-pressed="false"'));

    assert.equal(buildPretestRequest(), buildPretestRequest({}));
    assert.doesNotMatch(buildPretestRequest(), /学段/);
    const req = buildPretestRequest({ grade: '初中', subject: '数学' });
    assert.match(req, /我是初中学生，科目是数学/);
    assert.match(req, /难度按我的学段来/);
    assert.match(buildPretestRequest({ grade: '大学' }), /我是大学生/);
    assert.match(req, /我想学的是：$/);
});

test('dot colors follow the answer and the confidence given before it', () => {
    assert.equal(pretestDotTone({ type: 'choice_scaffold', isCorrect: true, confidence: 'high' }), 'solid');
    assert.equal(pretestDotTone({ type: 'choice_scaffold', isCorrect: true, confidence: 'low' }), 'shaky');
    assert.equal(pretestDotTone({ type: 'choice_scaffold', isCorrect: false, confidence: 'low' }), 'gap');
    assert.equal(pretestDotTone({ type: 'choice_scaffold', isCorrect: false, confidence: 'high' }), 'blind');
    assert.equal(pretestDotTone({ type: 'active_recall', rating: 3 }), 'solid');
    assert.equal(pretestDotTone({ type: 'active_recall', rating: 2 }), 'shaky');
    assert.equal(pretestDotTone({ type: 'active_recall', rating: 1, confidence: 'high' }), 'blind');
    const summary = summarizePretestTones(['solid', 'gap', 'pending']);
    assert.equal(summary.complete, false);
    assert.equal(buildPretestHeadline(summary), '前测进度 2/3');
    assert.equal(buildPretestHeadline(summarizePretestTones(['solid', 'gap', 'gap'])), '前测完成：1 题已掌握，2 题要学');
});

test('"明天复习 N 题" counts cards due by the end of tomorrow, not example cards', () => {
    const now = new Date(2026, 10, 29, 21, 0).getTime();
    const end = endOfTomorrow(now);
    assert.equal(new Date(end).getDate(), 1);
    assert.equal(new Date(end).getHours(), 0);
    const cards = [
        { dueAt: now - 1000 },
        { dueAt: now + 10 * 60 * 1000 },
        { dueAt: end - 1 },
        { dueAt: end + 1 },
        { dueAt: now, demo: true },
    ];
    assert.equal(countDueByTomorrow(cards, now), 3);
    assert.match(buildTomorrowLine(3), /^明天复习 3 题/);
    assert.match(buildTomorrowLine(0), /明天没有要复习的题/);
});

test('the tomorrow line says how many of the due cards came from this pretest', async () => {
    const { countPretestDueByTomorrow } = await import('../src/modules/renderer/pretestSummary.js');
    const now = new Date(2026, 10, 29, 10).getTime();
    const soon = now + 3600000;
    const cards = [{ id: 'p1', dueAt: soon }, { id: 'p2', dueAt: now + 30 * 86400000 }, { id: 'old', dueAt: soon }, { id: 'old2', dueAt: soon }];
    assert.equal(countPretestDueByTomorrow(cards, new Set(['p1', 'p2']), now), 1);
    assert.equal(countPretestDueByTomorrow(cards, [], now), 0);
    assert.equal(buildTomorrowLine(3, 1), '明天复习 3 题（其中前测 1 题）。没把握的题已排进复习，明天打开「复习」就能做。');
    // All of them from the pretest, or the count unknown: no extra note.
    assert.doesNotMatch(buildTomorrowLine(2, 2), /其中/);
    assert.doesNotMatch(buildTomorrowLine(2), /其中/);
    assert.match(buildTomorrowLine(2, 0), /其中前测 0 题/);
});

const pretestCard = (title, extra = {}) => encodeURIComponent(JSON.stringify({
    type: 'choice_scaffold',
    title,
    pretest: true,
    prompt: `${title}？`,
    options: [{ id: 'a', text: '甲' }, { id: 'b', text: '乙' }],
    correctOptionId: 'a',
    ...extra,
}));

test('pretest cards in one message share a dot summary that fills in as they are answered', async () => {
    const { JSDOM } = await import('jsdom');
    const dom = new JSDOM(`<div id="m">
<div class="unistudy-quest-card-placeholder" data-quest-card="${pretestCard('题一')}"></div>
<div class="unistudy-quest-card-placeholder" data-quest-card="${pretestCard('题二')}"></div>
</div>`);
    const doc = dom.window.document;
    const msg = doc.getElementById('m');
    assert.equal(mountInlineQuestCards(msg), 2);
    const summary = msg.querySelector('.unistudy-pretest-summary');
    assert.ok(summary, 'a summary is added');
    assert.equal(summary.previousElementSibling, msg.querySelectorAll('.unistudy-quest-card')[1]);
    assert.equal(summary.querySelectorAll('.unistudy-pretest-summary__dots .unistudy-pretest-summary__dot.is-pending').length, 2);

    const completed = new Promise((resolve) => doc.addEventListener(PRETEST_COMPLETE_EVENT, (e) => resolve(e.detail)));
    const [one, two] = msg.querySelectorAll('.unistudy-quest-card');
    markPretestCard(one, 'solid');
    assert.match(summary.textContent, /前测进度 1\/2/);
    markPretestCard(two, 'blind');
    const detail = await completed;
    assert.equal(detail.summaryEl, summary);
    assert.match(summary.textContent, /1 题已掌握，1 题以为会了/);
    fillPretestTomorrow(summary, buildTomorrowLine(2));
    assert.match(summary.querySelector('[data-pretest-tomorrow]').textContent, /明天复习 2 题/);
    // Re-rendering (e.g. one more card streamed in) keeps the filled line.
    attachPretestSummary(msg, [one]);
    assert.match(summary.querySelector('[data-pretest-tomorrow]').textContent, /明天复习 2 题/);
});

test('a message without pretest cards gets no summary', async () => {
    const { JSDOM } = await import('jsdom');
    const dom = new JSDOM(`<div id="m"><div class="unistudy-quest-card-placeholder" data-quest-card="${pretestCard('题', { pretest: false })}"></div></div>`);
    const msg = dom.window.document.getElementById('m');
    mountInlineQuestCards(msg);
    assert.equal(msg.querySelector('.unistudy-pretest-summary'), null);
});
