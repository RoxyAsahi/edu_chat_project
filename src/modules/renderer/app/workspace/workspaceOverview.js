import { resolveSubjectCardEmoji } from './subjectEmoji.js';
import { pickStreakMilestone, unicoArtHtml, unicoArtSrc } from '../dom/unicoArt.js';
import { resolveCurriculumBadge, selectRecommendedCoursePacks } from './curriculumPacks.js';

function escapeHtml(text) {
    return String(text || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function stripMarkdownForPreview(value, maxChars = 120) {
    let source = String(value || '')
        // 移除 DailyNote 特殊标记和工具块
        .replace(/<<<DailyNoteStart>>>/g, '')
        .replace(/<<<DailyNoteEnd>>>/g, '')
        .replace(/<<<\[TOOL_REQUEST\]>>>[\s\S]*?<<<\[END_TOOL_REQUEST\]>>>/g, '')
        // 移除主标题和引用行
        .replace(/^#\s*DailyNote\s+\d{4}-\d{2}-\d{2}\s*$/gim, '')
        .replace(/^>\s*日记本：\s*\[?[^\]]*\]?\s*$/gim, '')
        // 移除子标题行（时间 · 署名）
        .replace(/^#{1,6}\s*\d{2}:\d{2}(:\d{2})?\s*[·•]\s*.+$/gim, '')
        // 移除话题二级标题
        .replace(/^#{2}\s+.+$/gim, '')
        // 移除 Subject / Tags 行
        .replace(/^Subject:\s*.+$/gim, '')
        .replace(/^Tags:\s*(#[^\s]+\s*)*$/gim, '')
        // 移除普通 Markdown
        .replace(/```[\s\S]*?```/g, ' ')
        .replace(/`([^`]+)`/g, '$1')
        .replace(/!\[[^\]]*]\([^)]*\)/g, ' ')
        .replace(/\[([^\]]+)]\([^)]*\)/g, '$1')
        .replace(/^#{1,6}\s+/gm, '')
        .replace(/^[>\-*+]\s+/gm, '')
        .replace(/\*\*([^*]+)\*\*/g, '$1')
        .replace(/__([^_]+)__/g, '$1')
        .replace(/[*_~]/g, '')
        // 移除独立的时间戳 [HH:MM] 或 [HH:MM:SS]
        .replace(/\[\d{2}:\d{2}(:\d{2})?\]/g, '')
        .replace(/\s+/g, ' ')
        .trim();

    if (!source) {
        return '';
    }

    return source.length > maxChars ? `${source.slice(0, maxChars).trim()}…` : source;
}

// 首页问候按时段变化，演示时第一眼更有“活人感”。
function pickHomeGreeting(date = new Date()) {
    const hour = date instanceof Date && !Number.isNaN(date.getTime()) ? date.getHours() : 12;
    if (hour >= 5 && hour < 11) return '早上好！我是 Unico，你的个人 AI 学习助手';
    if (hour >= 11 && hour < 13) return '中午好！我是 Unico，你的个人 AI 学习助手';
    if (hour >= 13 && hour < 18) return '下午好！我是 Unico，你的个人 AI 学习助手';
    if (hour >= 18 && hour < 23) return '晚上好！我是 Unico，你的个人 AI 学习助手';
    return '夜深了，我是 Unico，学一会儿记得早点休息';
}

// 首页各块的依次淡入只在打开应用后的第一次渲染播放，之后刷新数据不再重复。
let homeEntrancePlayed = false;

function buildStreakMilestoneMarkup(streakDays) {
    const milestone = pickStreakMilestone(streakDays);
    if (!milestone) return '';
    // 只在刚达成的当天和第二天庆祝，之后不再常驻。
    const days = Math.floor(Number(streakDays) || 0);
    if (days - milestone > 1) return '';
    const lead = days === milestone ? '今天' : '';
    // 满 30 天起是大里程碑：换成撒彩带的 Unico，横幅也更醒目。
    const big = milestone >= 30;
    const cheer = milestone >= 365
        ? '整整一年，了不起！'
        : milestone >= 30 && milestone < 60
            ? '一个月没断过，了不起！'
            : big ? '一路坚持下来，了不起！' : '保持住！';
    return `
            <div class="home-milestone${big ? ' home-milestone--big' : ''}">
                ${big ? unicoArtHtml('celebrate', 'sm') : unicoArtHtml('streak', 'xs')}
                <span>${lead}<strong>连续学习满 ${milestone} 天</strong>，${cheer}</span>
            </div>`;
}

function buildDiaryCardsMarkup({ diaryCards = [] } = {}) {
    const cards = Array.isArray(diaryCards) ? diaryCards : [];

    if (cards.length === 0) {
        return `
            <div class="home-diary__empty">
                ${unicoArtHtml('diary')}
                <strong>还没有学习日记</strong>
                <p>和 AI 助手对话学习时，系统会主动把关键收获整理成记忆日记。开始一段对话，这里就会展示你的学习足迹。</p>
            </div>
        `;
    }

    return cards.slice(0, 4).map((card) => {
        const preview = stripMarkdownForPreview(card.previewMarkdown || card.contentMarkdown || '', 140);
        const agentNames = Array.isArray(card.agentNames) && card.agentNames.length > 0
            ? card.agentNames
            : (Array.isArray(card.subjectSignatures) && card.subjectSignatures.length > 0 ? card.subjectSignatures : []);
        const agentLabel = agentNames[0] || 'AI 助手';
        const topicNames = Object.values(card.topics || {})
            .map((t) => String(t?.topicName || '').trim())
            .filter(Boolean);
        const topicLabel = topicNames[0] || '';

        return `
            <article class="home-diary-card" data-home-action="open-diary">
                <span class="home-diary-card__quill material-symbols-outlined" aria-hidden="true">feather</span>
                <strong class="home-diary-card__title">${escapeHtml(topicLabel || agentLabel || '学习日记')}</strong>
                <p class="home-diary-card__preview">${escapeHtml(preview || '这张日记还没有摘要内容。')}</p>
            </article>
        `;
    }).join('');
}

function buildRecentLearningItems({ agents = [], statsByAgent = {}, selectedAgentId = null } = {}) {
    const tones = [
        { tone: 'blue', icon: 'auto_stories' },
        { tone: 'orange', icon: 'article' },
        { tone: 'green', icon: 'local_library' },
    ];

    const rankedAgents = agents
        .map((agent, index) => {
            const stats = statsByAgent[agent.id] || {};
            const topicCount = Math.max(0, Number(stats.topicCount || 0));
            const timestamp = Number(stats.lastTopicCreatedAt || 0);
            const isCurrent = agent.id === selectedAgentId;
            const subjectName = agent.name || agent.id || '未命名学科';
            const title = stats.lastTopicName || `${agent.name || agent.id || '学科'} 新对话`;

            return {
                agentId: agent.id,
                title,
                subjectName,
                rank: (isCurrent ? 2_000_000_000 : 0) + (timestamp || (topicCount * 1000)) - index,
            };
        })
        .sort((left, right) => right.rank - left.rank)
        .slice(0, 3);

    if (rankedAgents.length === 0) {
        return [
            {
                title: '创建第一个学科',
                subjectName: '',
                action: 'create-subject',
            },
        ];
    }

    return rankedAgents.map((item, index) => ({
        ...item,
        action: item.agentId ? 'open-agent' : 'create-subject',
        tone: tones[index % tones.length].tone,
        icon: tones[index % tones.length].icon,
    }));
}

function buildFallbackTrendDays() {
    const oneDay = 24 * 60 * 60 * 1000;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const start = today.getTime() - (6 * oneDay);

    return Array.from({ length: 7 }, (_item, index) => {
        const date = new Date(start + (index * oneDay));
        return {
            dateKey: `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`,
            label: `${date.getMonth() + 1}/${date.getDate()}`,
            value: 0,
            active: false,
        };
    });
}

function normalizeTrendDays(trendDays = []) {
    const source = Array.isArray(trendDays) && trendDays.length > 0
        ? trendDays
        : buildFallbackTrendDays();

    return source.slice(-7).map((day) => {
        const value = Math.max(0, Number(day?.value || 0));
        return {
            dateKey: String(day?.dateKey || ''),
            label: String(day?.label || ''),
            value,
            active: Boolean(day?.active) || value > 0,
        };
    });
}

function buildSmoothTrendPath(points = []) {
    if (!Array.isArray(points) || points.length === 0) {
        return '';
    }
    if (points.length === 1) {
        return `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
    }

    const commands = [`M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`];
    for (let index = 0; index < points.length - 1; index += 1) {
        const current = points[index];
        const next = points[index + 1];
        const previous = points[index - 1] || current;
        const afterNext = points[index + 2] || next;
        const tension = 0.18;
        const cp1x = current.x + ((next.x - previous.x) * tension);
        const cp1y = current.y + ((next.y - previous.y) * tension);
        const cp2x = next.x - ((afterNext.x - current.x) * tension);
        const cp2y = next.y - ((afterNext.y - current.y) * tension);

        commands.push(`C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${next.x.toFixed(1)} ${next.y.toFixed(1)}`);
    }

    return commands.join(' ');
}

function buildStudyTrendMarkup({ trendDays = [] } = {}) {
    const days = normalizeTrendDays(trendDays);
    const width = 320;
    const height = 132;
    const chartLeft = 34;
    const chartRight = 16;
    const chartTop = 20;
    const chartBottom = 30;
    const chartWidth = width - chartLeft - chartRight;
    const chartHeight = height - chartTop - chartBottom;
    const maxValue = Math.max(1, ...days.map((day) => day.value));
    const topTick = Math.max(4, Math.ceil(maxValue / 2) * 2);
    const ticks = [topTick, Math.round(topTick / 2), 0];

    const points = days.map((day, index) => {
        const x = chartLeft + ((chartWidth / Math.max(1, days.length - 1)) * index);
        const y = chartTop + chartHeight - ((day.value / topTick) * chartHeight);
        return { ...day, x, y };
    });

    const linePath = buildSmoothTrendPath(points);
    const areaPath = `${linePath} L ${points[points.length - 1].x.toFixed(1)} ${chartTop + chartHeight} L ${points[0].x.toFixed(1)} ${chartTop + chartHeight} Z`;
    const highlightedPoint = [...points].reverse().find((point) => point.active) || points[points.length - 1];
    const bubbleWidth = 64;
    const bubbleX = Math.min(width - bubbleWidth - 4, Math.max(4, highlightedPoint.x - (bubbleWidth / 2)));
    const bubbleY = Math.max(2, highlightedPoint.y - 30);
    const bubbleText = highlightedPoint.value > 0 ? `活跃度 ${highlightedPoint.value}` : '暂无活跃';

    const tickMarkup = ticks.map((tick) => {
        const y = chartTop + chartHeight - ((tick / topTick) * chartHeight);
        return `
            <g class="home-status-trend__tick">
                <text x="4" y="${(y + 4).toFixed(1)}">${escapeHtml(String(tick))}</text>
                <line x1="${chartLeft}" y1="${y.toFixed(1)}" x2="${width - chartRight}" y2="${y.toFixed(1)}"></line>
            </g>
        `;
    }).join('');

    const pointMarkup = points.map((point) => `
        <circle
            class="home-status-trend__point${point === highlightedPoint ? ' home-status-trend__point--active' : ''}"
            cx="${point.x.toFixed(1)}"
            cy="${point.y.toFixed(1)}"
            r="${point === highlightedPoint ? 3.6 : 2.4}"
        ></circle>
    `).join('');

    const labelMarkup = points.map((point) => `
        <text class="home-status-trend__label" x="${point.x.toFixed(1)}" y="${height - 8}">${escapeHtml(point.label)}</text>
    `).join('');

    return `
        <div class="home-status-trend" aria-label="近 7 天学习活跃度趋势">
            <svg class="home-status-trend__chart" viewBox="0 0 ${width} ${height}" role="img" aria-label="近 7 天学习活跃度折线图">
                ${tickMarkup}
                <path class="home-status-trend__area" d="${areaPath}"></path>
                <path class="home-status-trend__line" d="${linePath}"></path>
                ${pointMarkup}
                <g class="home-status-trend__bubble">
                    <rect x="${bubbleX.toFixed(1)}" y="${bubbleY.toFixed(1)}" width="${bubbleWidth}" height="22" rx="7"></rect>
                    <text x="${(bubbleX + bubbleWidth / 2).toFixed(1)}" y="${(bubbleY + 14.5).toFixed(1)}">${escapeHtml(bubbleText)}</text>
                </g>
                ${labelMarkup}
            </svg>
        </div>
    `;
}

function buildSubjectWallCard({ agent, stats = {}, isCurrent = false, tone = 'violet', index = 0 } = {}) {
    const agentId = agent?.id || '';
    const agentName = agent?.name || agentId || '未命名学科';
    const topicCount = Math.max(0, Number(stats?.topicCount || 0));
    const lastTopicName = String(stats?.lastTopicName || '').trim();
    const subjectEmoji = resolveSubjectCardEmoji({ agent, index });

    return `
        <button
            type="button"
            class="subject-overview-card subject-overview-card--${escapeHtml(tone)}${isCurrent ? ' subject-overview-card--current' : ''}"
            data-subject-card
            data-agent-id="${escapeHtml(agentId)}"
        >
            <span class="subject-overview-card__emoji" aria-hidden="true">${escapeHtml(subjectEmoji)}</span>
            <span class="subject-overview-card__content">
                <strong class="subject-overview-card__title">${escapeHtml(agentName)}</strong>
                <span class="subject-overview-card__count">${escapeHtml(`${topicCount} 个话题`)}</span>
                ${lastTopicName ? `<span class="subject-overview-card__topic">${escapeHtml(lastTopicName)}</span>` : ''}
            </span>
            <span class="subject-overview-card__chev material-symbols-outlined" aria-hidden="true">chevron_right</span>
        </button>
    `;
}

function buildSubjectCreateCard() {
    return `
        <button
            type="button"
            class="subject-overview-card subject-overview-card--create"
            data-create-subject-card
        >
            <span class="subject-overview-card__create-body">
                <span class="subject-overview-card__create-icon" aria-hidden="true">
                    <span class="material-symbols-outlined">add</span>
                </span>
                <span class="subject-overview-card__content">
                    <strong class="subject-overview-card__title">新建学科</strong>
                    <span class="subject-overview-card__count">创建学习空间</span>
                </span>
            </span>
        </button>
    `;
}

function buildSubjectCollectionMarkup({
    agents = [],
    statsByAgent = {},
    selectedAgentId = null,
} = {}) {
    const subjectTones = ['violet', 'green', 'warm', 'rose', 'slate'];
    const subjectItemsMarkup = agents.map((agent, index) => {
        const payload = {
            agent,
            stats: statsByAgent[agent.id] || {},
            isCurrent: agent.id === selectedAgentId,
            tone: subjectTones[index % subjectTones.length],
            index,
        };
        return buildSubjectWallCard(payload);
    }).join('');
    const itemsMarkup = `${buildSubjectCreateCard()}${subjectItemsMarkup}`;

    return `<div class="overview-subject-wall" data-subject-collection data-view-mode="grid">${itemsMarkup}</div>`;
}



function buildStatsMarkup({
    weekHours = 0,
    weekChange = 0,
    streakDays = 0,
    noteCount = 0,
    chatCount = 0,
    aiAskCount = 0,
} = {}) {
    const bars = [0.4, 0.6, 0.3, 0.8, 0.5, 0.9, 0.7];
    const maxBar = Math.max(...bars);
    const barHtml = bars.map((h) => {
        const pct = maxBar > 0 ? Math.round((h / maxBar) * 100) : 0;
        return `<span class="bento-stats__bar" style="height:${pct}%"></span>`;
    }).join('');

    const changeSign = weekChange > 0 ? '+' : '';
    const changeColor = weekChange >= 0 ? 'bento-stats__change--up' : 'bento-stats__change--down';

    return `
        <div class="bento-stats">
            <div class="bento-stats__header">
                <strong>学习统计</strong>
            </div>
            <div class="bento-stats__top">
                <div class="bento-stats__main">
                    <span class="bento-stats__label">本周学习时长</span>
                    <div class="bento-stats__value">
                        <strong>${escapeHtml(String(weekHours))}</strong>
                        <span>小时</span>
                    </div>
                    <span class="bento-stats__change ${changeColor}">
                        <span class="material-symbols-outlined" aria-hidden="true">trending_up</span>
                        较上周 ${changeSign}${weekChange}%
                    </span>
                </div>
                <div class="bento-stats__chart" aria-hidden="true">
                    ${barHtml}
                </div>
            </div>
            <div class="bento-stats__grid">
                <div class="bento-stats__item">
                    <span class="bento-stats__item-label">连续学习</span>
                    <strong>${escapeHtml(String(streakDays))}<small>天</small></strong>
                </div>
                <div class="bento-stats__item">
                    <span class="bento-stats__item-label">笔记数量</span>
                    <strong>${escapeHtml(String(noteCount))}<small>条</small></strong>
                </div>
                <div class="bento-stats__item">
                    <span class="bento-stats__item-label">对话数量</span>
                    <strong>${escapeHtml(String(chatCount))}<small>次</small></strong>
                </div>
                <div class="bento-stats__item">
                    <span class="bento-stats__item-label">AI 提问</span>
                    <strong>${escapeHtml(String(aiAskCount))}<small>次</small></strong>
                </div>
            </div>
        </div>
    `;
}

function buildCurriculumPacksMarkup({ studyProfile = {}, agents = [] } = {}) {
    const existingNames = agents.map((a) => a?.name || '');
    const packs = selectRecommendedCoursePacks(studyProfile, existingNames, 4);
    const badge = resolveCurriculumBadge(studyProfile);

    const cardsHtml = packs.map((pack) => `
        <article class="home-curriculum-card${pack.alreadyAdded ? ' is-added' : ''}">
            <div class="home-curriculum-card__top">
                <span class="home-curriculum-card__emoji" aria-hidden="true">${escapeHtml(pack.emoji)}</span>
                <div class="home-curriculum-card__head">
                    <strong class="home-curriculum-card__name">${escapeHtml(pack.name)}</strong>
                    <span class="home-curriculum-card__edition">${escapeHtml(pack.editionBadge)}</span>
                </div>
            </div>
            <p class="home-curriculum-card__desc">${escapeHtml(pack.subtitle)}</p>
            <div class="home-curriculum-card__foot">
                <span class="home-curriculum-card__stage">${escapeHtml(pack.stageBadge)}</span>
                <button
                    type="button"
                    class="home-curriculum-card__cta"
                    data-home-action="launch-curriculum-pack"
                    data-pack-id="${escapeHtml(pack.id)}"
                >
                    <span>${pack.alreadyAdded ? '进入学习' : '一键开课'}</span>
                    <span class="material-symbols-outlined" aria-hidden="true">chevron_right</span>
                </button>
            </div>
        </article>
    `).join('');

    return `
        <section class="home-curriculum" aria-label="上海与全国同步教材快捷开课">
            <div class="home-section-header">
                <div class="home-curriculum__head">
                    <h3>同步教材 · 快捷开课</h3>
                    <p class="home-subjects__sub">按上海五四制与全国新课标预置讲解规范与防超纲范围，点击即可开课。</p>
                </div>
                <button type="button" class="home-curriculum__edition-btn" data-home-action="open-curriculum-settings" title="切换所在地区、年级与教材版本">
                    <span class="material-symbols-outlined" aria-hidden="true">graduation_cap</span>
                    <span>${escapeHtml(badge.pillLabel)}</span>
                </button>
            </div>
            <div class="home-curriculum__grid">${cardsHtml}</div>
        </section>
    `;
}

function buildSubjectOverviewMarkup({
    agents = [],
    statsByAgent = {},
    selectedAgentId = null,
    selectedAgentName = '',
    currentTopicName = '',
    learningMetrics = {},
    diaryCards = [],
    studyProfile = {},
    now = new Date(),
} = {}) {
    const hasAgents = agents.length > 0;
    const playEntrance = !homeEntrancePlayed;
    homeEntrancePlayed = true;
    const totalTopics = agents.reduce((sum, agent) => sum + Number(statsByAgent[agent.id]?.topicCount || 0), 0);
    const totalUnread = agents.reduce((sum, agent) => sum + Number(statsByAgent[agent.id]?.unreadCount || 0), 0);
    const currentAgentLabel = selectedAgentName || '';
    const currentTopicLabel = currentTopicName || '';
    const recentLearningItems = buildRecentLearningItems({ agents, statsByAgent, selectedAgentId });
    const streakDays = Math.max(0, Number(learningMetrics?.streakDays || 0));
    const totalLearningDays = Math.max(0, Number(learningMetrics?.totalLearningDays || 0));
    const trendMarkup = buildStudyTrendMarkup({
        trendDays: learningMetrics?.trendDays,
    });
    const curriculumBadge = resolveCurriculumBadge(studyProfile);

    const primaryAction = hasAgents ? 'continue-learning' : 'create-subject';
    const resumeHint = currentTopicLabel
        ? `继续：${currentTopicLabel.slice(0, 14)}${currentTopicLabel.length > 14 ? '…' : ''}`
        : (currentAgentLabel ? `继续学 ${currentAgentLabel}` : '继续学习');
    const primaryActionText = hasAgents ? resumeHint : '新建学科';

    const workflowCards = [
        { title: '放入资料', desc: '将课本、讲义和知识清单放入我的资料。', icon: 'upload_file', action: 'open-source-shelf', step: '01' },
        { title: '提问理解', desc: '围绕资料追问概念、推导、例题和作业思路。', icon: 'forum', action: 'open-subject', step: '02' },
        { title: '整理笔记', desc: '把关键结论、错因和可复用模板沉淀下来。', icon: 'edit_note', action: 'open-notes', step: '03' },
        { title: '复盘巩固', desc: '用学习日志和闪卡检查今天真正掌握了什么。', icon: 'task_alt', action: 'open-diary', step: '04' },
    ].map((item) => `
        <button type="button" class="home-flow-card" data-home-action="${item.action}">
            <span class="home-flow-card__step">${item.step}</span>
            <span class="home-flow-card__icon material-symbols-outlined" aria-hidden="true">${item.icon}</span>
            <strong>${item.title}</strong>
            <span>${item.desc}</span>
        </button>
    `).join('');

    const recentLearningRows = recentLearningItems.map((item) => `
        <button
            type="button"
            class="home-recent-learning__item home-recent-learning__item--${escapeHtml(item.tone || 'blue')}"
            data-home-action="${escapeHtml(item.action || 'open-agent')}"
            ${item.agentId ? `data-agent-id="${escapeHtml(item.agentId)}"` : ''}
        >
            <span class="home-recent-learning__icon material-symbols-outlined" aria-hidden="true">${escapeHtml(item.icon || 'auto_stories')}</span>
            <span class="home-recent-learning__copy">
                <strong>${escapeHtml(item.title)}</strong>
            </span>
            ${item.subjectName ? `<span class="home-recent-learning__subject">${escapeHtml(item.subjectName)}</span>` : ''}
        </button>
    `).join('');

    const workflowSection = `
        <details class="home-flow home-flow--collapsible">
            <summary class="home-flow__summary">
                <span class="home-flow__summary-title">功能怎么用 · 四步学习法</span>
                <span class="home-flow__summary-hint">展开指南</span>
            </summary>
            <div class="home-flow__grid">${workflowCards}</div>
        </details>
    `;
    const statusSection = `
        <section class="home-status">
            <div class="home-section-header">
                <h3>学习状态</h3>
            </div>
            <div class="home-status__grid">
                <div><span>学科</span><strong>${agents.length}</strong></div>
                <div><span>话题</span><strong>${totalTopics}</strong></div>
                <div><span>待整理</span><strong>${totalUnread}</strong></div>
                <div><span>${streakDays > 0 ? '连续' : (totalLearningDays > 0 ? '累计' : '连续')}</span><strong>${streakDays > 0 ? streakDays : totalLearningDays}<small>天</small></strong></div>
            </div>
            ${buildStreakMilestoneMarkup(streakDays)}
            ${trendMarkup}
        </section>
    `;
    const recentLearningSection = `
        <section class="home-recent-learning">
            <div class="home-section-header">
                <h3>最近学习</h3>
                <button type="button" class="ghost-button" data-home-action="continue-learning">
                    查看更多
                    <span class="material-symbols-outlined" aria-hidden="true">chevron_right</span>
                </button>
            </div>
            <div class="home-recent-learning__list">${recentLearningRows}</div>
        </section>
    `;

    const diarySection = `
        <section class="home-diary home-diary--compact">
            <div class="home-section-header">
                <h3>AI 主动记忆</h3>
                <button type="button" class="ghost-button" data-home-action="open-diary">
                    查看全部
                    <span class="material-symbols-outlined" aria-hidden="true">arrow_forward</span>
                </button>
            </div>
            <div class="home-diary__list">${buildDiaryCardsMarkup({ diaryCards: diaryCards.slice(0, 1) })}</div>
        </section>
    `;

    const subjectSection = hasAgents
        ? `
        <section class="home-subjects home-subjects--compact">
            <div class="home-section-header">
                <div class="home-subjects__head-main">
                    <div class="home-subjects__intro-visual home-subjects__intro-visual--mini" aria-hidden="true">
                        <img class="home-subjects__intro-unico" src="${unicoArtSrc('spaces')}" alt="" draggable="false" />
                    </div>
                    <div>
                        <h3>学习空间</h3>
                        <p class="home-subjects__sub">把每个学科当作一个长期学习空间，点击卡片直接继续。</p>
                    </div>
                </div>
                <div class="home-subjects__actions">
                    <button type="button" class="overview-subject-browser__create" id="subjectOverviewCreateCard">
                        <span class="material-symbols-outlined" aria-hidden="true">add</span>
                        <span>新建</span>
                    </button>
                </div>
            </div>
            <div class="home-subjects__scroll bento-subjects__scroll" id="subjectOverviewCollectionHost">
                ${buildSubjectCollectionMarkup({
                    agents,
                    statsByAgent,
                    selectedAgentId,
                })}
            </div>
        </section>
        `
        : `
        <section class="home-subjects home-subjects--empty">
            <button id="subjectOverviewCreateCard" type="button" class="home-empty-subject">
                ${unicoArtHtml('subject', 'lg')}
                <strong>创建第一个学科工作台</strong>
                <p>例如：数学、英语、论文阅读、考研复习。每个学科下面可以继续拆话题、放资料、做笔记。</p>
            </button>
        </section>
        `;

    const curriculumSection = buildCurriculumPacksMarkup({ studyProfile, agents });

    return {
        headline: '学习工作台',
        summary: '',
        highlightsMarkup: '',
        heroMarkup: '',
        gridMarkup: `
            <div class="app-home app-home--learning${playEntrance ? ' app-home--enter' : ''} app-home--notion">
                <section class="home-desk-hero home-desk-hero--notion">
                    <div class="home-desk-hero__main">
                        <div class="home-desk-hero__eyebrow-row">
                            <span class="home-desk-hero__brand">UniStudy</span>
                            <div class="home-hero__visual home-desk-hero__art" aria-hidden="true">
                                <img class="home-hero__avatar" src="${unicoArtSrc('today')}" alt="" draggable="false" />
                            </div>
                            <p class="home-hero__greeting">${unicoArtHtml('hello', 'xs')}<span>${pickHomeGreeting(now)}</span></p>
                        </div>
                        <div class="home-hero__actions">
                            <button type="button" class="home-primary-action" data-home-action="${primaryAction}">
                                <span class="material-symbols-outlined" aria-hidden="true">play_arrow</span>
                                <span>${escapeHtml(primaryActionText)}</span>
                            </button>
                            <button type="button" class="home-secondary-action" data-home-action="screenshot-ask">
                                <span class="material-symbols-outlined" aria-hidden="true">center_focus_strong</span>
                                <span>拍题提问</span>
                            </button>
                            <button type="button" class="home-secondary-action" data-home-action="open-source-shelf">
                                <span class="material-symbols-outlined" aria-hidden="true">shelves</span>
                                <span>资料书架</span>
                            </button>
                            <button type="button" class="home-secondary-action" data-home-action="open-notes">
                                <span class="material-symbols-outlined" aria-hidden="true">article</span>
                                <span>我的笔记</span>
                            </button>
                            <button type="button" class="home-desk-hero__curriculum-pill" data-home-action="open-curriculum-settings" title="点击配置所在地区、年级与教材版本">
                                <span class="material-symbols-outlined" aria-hidden="true">graduation_cap</span>
                                <span>${escapeHtml(curriculumBadge.pillLabel)}</span>
                                <span class="material-symbols-outlined home-desk-hero__pill-chev" aria-hidden="true">chevron_right</span>
                            </button>
                        </div>
                    </div>
                </section>

                <div class="home-notebooklm-stage">
                    ${subjectSection}
                    ${curriculumSection}
                    <div class="home-notion-bottom">
                        <div class="home-notion-bottom__right">
                            ${statusSection}
                            ${workflowSection}
                        </div>
                        <div class="home-notion-bottom__left">
                            ${recentLearningSection}
                            ${diarySection}
                        </div>
                    </div>
                </div>
            </div>
        `,
    };
}

export { buildSubjectCollectionMarkup, buildSubjectOverviewMarkup, pickHomeGreeting };
