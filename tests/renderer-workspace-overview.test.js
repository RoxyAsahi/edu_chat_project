const test = require('node:test');
const assert = require('assert/strict');
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');

async function loadOverviewModule() {
    const modulePath = path.resolve(__dirname, '..', 'src/modules/renderer/app/workspace/workspaceOverview.js');
    return import(`${pathToFileURL(modulePath).href}?test=${Date.now()}${Math.random()}`);
}

async function loadSubjectEmojiModule() {
    const modulePath = path.resolve(__dirname, '..', 'src/modules/renderer/app/workspace/subjectEmoji.js');
    return import(`${pathToFileURL(modulePath).href}?test=${Date.now()}${Math.random()}`);
}

test('resolveSubjectCardEmoji uses configured values before keyword and index fallbacks', async () => {
    const { resolveSubjectCardEmoji } = await loadSubjectEmojiModule();

    assert.equal(resolveSubjectCardEmoji({ agent: { name: '语文教师', cardEmoji: '📝' }, index: 0 }), '📝');
    assert.equal(resolveSubjectCardEmoji({ agent: { name: '语文教师', config: { cardEmoji: '😀' } }, index: 0 }), '😀');
    assert.equal(resolveSubjectCardEmoji({ agent: { name: '语文教师', cardEmoji: '', config: { cardEmoji: '😀' } }, index: 0 }), '✒️');
    assert.equal(resolveSubjectCardEmoji({ agent: { name: '语文教师', cardEmoji: '' }, index: 0 }), '✒️');
    assert.equal(resolveSubjectCardEmoji({ agent: { name: '无关键词' }, index: 2 }), '🧠');
});

test('buildSubjectOverviewMarkup renders the learning home flow, status, and subject wall for populated overview', async () => {
    const { buildSubjectOverviewMarkup } = await loadOverviewModule();

    const result = buildSubjectOverviewMarkup({
        agents: [
            { id: 'math', name: '数学', cardEmoji: '📐' },
            { id: 'english', name: '英语' },
        ],
        statsByAgent: {
            math: { topicCount: 3, unreadCount: 1, lastTopicName: '函数复习' },
            english: { topicCount: 0, unreadCount: 0, lastTopicName: '' },
        },
        selectedAgentId: 'math',
        learningMetrics: {
            streakDays: 2,
            activeDaysLast7: 3,
            totalLearningDays: 9,
            trendDays: [
                { dateKey: '2026-04-21', label: '4/21', value: 0, active: false },
                { dateKey: '2026-04-22', label: '4/22', value: 2, active: true },
                { dateKey: '2026-04-23', label: '4/23', value: 0, active: false },
                { dateKey: '2026-04-24', label: '4/24', value: 1, active: true },
                { dateKey: '2026-04-25', label: '4/25', value: 0, active: false },
                { dateKey: '2026-04-26', label: '4/26', value: 3, active: true },
                { dateKey: '2026-04-27', label: '4/27', value: 0, active: false },
            ],
        },
        overviewStats: {
            subjectCount: 2,
            topicCount: 3,
            pendingCount: 1,
        },
    });

    assert.equal(result.headline, '学习工作台');
    assert.equal(result.highlightsMarkup, '');
    assert.match(result.gridMarkup, /app-home--learning/);
    assert.match(result.gridMarkup, /home-grid home-grid--bento/);
    assert.match(result.gridMarkup, /class="home-left"/);
    assert.match(result.gridMarkup, /class="home-side home-right"/);
    assert.match(result.gridMarkup, /class="home-hero"/);
    assert.match(result.gridMarkup, /home-hero__wordmark/);
    assert.match(result.gridMarkup, /data-home-action="screenshot-ask"/);
    assert.doesNotMatch(result.gridMarkup, /class="home-subjects__intro"/);
    assert.match(result.gridMarkup, /home-curriculum-drawer/);
    assert.doesNotMatch(result.gridMarkup, /app-home--notion/);
    assert.doesNotMatch(result.gridMarkup, /home-flow--collapsible/);
    assert.match(result.gridMarkup, /快捷入口/);
    assert.match(result.gridMarkup, /home-flow-card--compact/);
    assert.match(result.gridMarkup, /资料/);
    assert.match(result.gridMarkup, /对话/);
    assert.match(result.gridMarkup, /笔记/);
    assert.match(result.gridMarkup, /记忆/);
    assert.match(result.gridMarkup, /学习状态/);
    assert.match(result.gridMarkup, /最近学习/);
    assert.match(result.gridMarkup, /进入/);
    assert.match(result.gridMarkup, /home-recent-learning__subject/);
    assert.match(result.gridMarkup, /<span class="home-recent-learning__subject">数学<\/span>/);
    assert.doesNotMatch(result.gridMarkup, /home-recent-learning__copy[\s\S]*?<small>/);
    assert.match(result.gridMarkup, /我的学科/);
    assert.doesNotMatch(result.gridMarkup, /把每个学科当作一个长期学习空间/);
    assert.match(result.gridMarkup, /home-subjects/);
    assert.match(result.gridMarkup, /subject-overview-card--current/);
    assert.match(result.gridMarkup, /subject-overview-card__emoji/);
    assert.match(result.gridMarkup, /📐/);
    assert.match(result.gridMarkup, /3 条对话/);
    assert.match(result.gridMarkup, /0 条对话/);
    assert.match(result.gridMarkup, /函数复习/);
    assert.doesNotMatch(result.gridMarkup, /subject-overview-card__badge/);
    assert.doesNotMatch(result.gridMarkup, /subject-overview-card__body/);
    assert.doesNotMatch(result.gridMarkup, /subject-overview-card__meta/);
    assert.equal((result.gridMarkup.match(/\bdata-subject-card\b/g) || []).length, 2);
    assert.match(result.gridMarkup, /data-agent-id="math"/);
    assert.match(result.gridMarkup, /data-agent-id="english"/);
    assert.match(result.gridMarkup, /subjectOverviewCreateCard/);
    assert.match(result.gridMarkup, /最近记忆/);
    assert.match(result.gridMarkup, /home-diary/);
    assert.match(result.gridMarkup, /home-status-trend/);
    assert.match(result.gridMarkup, /home-status-trend__chart/);
    assert.match(result.gridMarkup, /活跃度 3/);
    assert.doesNotMatch(result.gridMarkup, /近 7 天活跃 3 天，总学习 9 天/);
    assert.doesNotMatch(result.gridMarkup, /home-status__score/);
    assert.doesNotMatch(result.gridMarkup, /学习力/);
});

test('buildSubjectOverviewMarkup keeps the current subject visible when it is the only subject card', async () => {
    const { buildSubjectOverviewMarkup } = await loadOverviewModule();

    const result = buildSubjectOverviewMarkup({
        agents: [
            { id: 'solo', name: '单学科' },
        ],
        statsByAgent: {
            solo: { topicCount: 2, unreadCount: 0, lastTopicName: '复习提纲' },
        },
        selectedAgentId: 'solo',
        overviewStats: {
            subjectCount: 1,
            topicCount: 2,
            pendingCount: 0,
        },
    });

    assert.equal(result.headline, '学习工作台');
    assert.match(result.gridMarkup, /app-home--learning/);
    assert.match(result.gridMarkup, /subject-overview-card--current/);
    assert.match(result.gridMarkup, /subject-overview-card__emoji/);
    assert.match(result.gridMarkup, /单学科/);
    assert.match(result.gridMarkup, /2 条对话/);
    assert.match(result.gridMarkup, /data-agent-id="solo"/);
    assert.equal((result.gridMarkup.match(/\bdata-subject-card\b/g) || []).length, 1);
    assert.doesNotMatch(result.gridMarkup, /subject-overview-browser-empty/);
    assert.match(result.gridMarkup, /subjectOverviewCreateCard/);
});

test('buildSubjectOverviewMarkup renders the onboarding empty state when there are no agents', async () => {
    const { buildSubjectOverviewMarkup } = await loadOverviewModule();

    const result = buildSubjectOverviewMarkup({
        agents: [],
        statsByAgent: {},
        selectedAgentId: null,
    });

    assert.equal(result.headline, '学习工作台');
    assert.match(result.gridMarkup, /app-home--learning/);
    assert.match(result.gridMarkup, /UniStudy/);
    assert.match(result.gridMarkup, /data-home-action="create-subject"/);
    assert.match(result.gridMarkup, /新建学科/);
    assert.match(result.gridMarkup, /创建第一个学科工作台/);
    assert.match(result.gridMarkup, /例如：数学、英语、论文阅读、考研复习/);
    assert.match(result.gridMarkup, /subjectOverviewCreateCard/);
});

test('buildSubjectOverviewMarkup shows cumulative learning days when streak is 0 but historical study logs exist', async () => {
    const { buildSubjectOverviewMarkup } = await loadOverviewModule();

    const result = buildSubjectOverviewMarkup({
        agents: [{ id: 'math', name: '数学' }],
        statsByAgent: { math: { topicCount: 2, unreadCount: 0, lastTopicName: '圆锥体积' } },
        selectedAgentId: 'math',
        learningMetrics: {
            streakDays: 0,
            activeDaysLast7: 0,
            totalLearningDays: 5,
            trendDays: [
                { dateKey: '2026-05-04', label: '5/4', value: 0, active: false },
                { dateKey: '2026-05-05', label: '5/5', value: 2, active: true },
                { dateKey: '2026-05-06', label: '5/6', value: 0, active: false },
                { dateKey: '2026-05-07', label: '5/7', value: 1, active: true },
                { dateKey: '2026-05-08', label: '5/8', value: 0, active: false },
                { dateKey: '2026-05-09', label: '5/9', value: 0, active: false },
                { dateKey: '2026-05-10', label: '5/10', value: 4, active: true },
            ],
        },
    });

    assert.match(result.gridMarkup, /<span>累计<\/span><strong>5<small>天<\/small><\/strong>/);
    assert.match(result.gridMarkup, /活跃度 4/);
});

test('streak milestones pick the highest step reached and the home status shows it', async () => {
    const artPath = path.resolve(__dirname, '..', 'src/modules/renderer/app/dom/unicoArt.js');
    const { pickStreakMilestone } = await import(pathToFileURL(artPath).href);
    assert.equal(pickStreakMilestone(0), 0);
    assert.equal(pickStreakMilestone(2), 0);
    assert.equal(pickStreakMilestone(3), 3);
    assert.equal(pickStreakMilestone(9), 7);
    assert.equal(pickStreakMilestone(400), 365);
    const { buildSubjectOverviewMarkup } = await loadOverviewModule();
    const markup = (days) => JSON.stringify(buildSubjectOverviewMarkup({
        agents: [{ id: 'math', name: '数学' }],
        statsByAgent: { math: { topicCount: 1, unreadCount: 0 } },
        selectedAgentId: 'math',
        learningMetrics: { streakDays: days },
    }));
    assert.match(markup(7), /今天<strong>连续学习满 7 天/);
    assert.match(markup(8), /连续学习满 7 天/);
    assert.doesNotMatch(markup(9), /home-milestone/);
    assert.doesNotMatch(markup(1), /home-milestone/);
    assert.match(markup(7), /unico\/streak\.webp/);
    assert.doesNotMatch(markup(7), /home-milestone--big/);
    assert.match(markup(30), /home-milestone home-milestone--big/);
    assert.match(markup(30), /unico\/celebrate\.webp/);
    assert.match(markup(30), /连续学习满 30 天<\/strong>，一个月没断过，了不起！/);
    assert.match(markup(100), /一路坚持下来，了不起！/);
    assert.match(markup(365), /整整一年，了不起！/);
    assert.ok(fs.existsSync(path.resolve(__dirname, '..', 'src/assets/illustrations/unico/celebrate.webp')));
});

test('home hero greets by time of day with a waving Unico and plays the entrance only once', async () => {
    const { buildSubjectOverviewMarkup, pickHomeGreeting } = await loadOverviewModule();
    const at = (h) => new Date(2026, 10, 30, h, 0, 0);
    assert.match(pickHomeGreeting(at(8)), /^早上好！我是 Unico/);
    assert.match(pickHomeGreeting(at(12)), /^中午好！/);
    assert.match(pickHomeGreeting(at(15)), /^下午好！/);
    assert.match(pickHomeGreeting(at(20)), /^晚上好！/);
    assert.match(pickHomeGreeting(at(2)), /^夜深了/);
    const build = () => buildSubjectOverviewMarkup({
        agents: [{ id: 'math', name: '数学' }],
        statsByAgent: { math: { topicCount: 1, unreadCount: 0 } },
        selectedAgentId: 'math',
        now: at(15),
    }).gridMarkup;
    const first = build();
    assert.match(first, /app-home app-home--learning app-home--enter/);
    assert.match(first, /home-hero__greeting"><img class="unico-art unico-art--xs" src="[^"]*unico\/hello\.webp"[^>]*\/><span>下午好！我是 Unico/);
    assert.match(first, /class="home-hero__avatar"/);
    assert.doesNotMatch(build(), /app-home--enter/);
    assert.ok(fs.existsSync(path.resolve(__dirname, '..', 'src/assets/illustrations/unico/hello.webp')));
    const css = fs.readFileSync(path.resolve(__dirname, '..', 'src/renderer/styles/shell.css'), 'utf8');
    assert.match(css, /prefers-reduced-motion: reduce\) \{\s*\.home-hero__greeting \.unico-art,\s*\.home-hero__visual \.home-hero__avatar,\s*\.app-home--enter/);
});
