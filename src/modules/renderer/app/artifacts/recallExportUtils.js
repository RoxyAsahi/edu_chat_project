/**
 * Active Recall Mastery Utilities (NotebookLM 2026 Parity).
 * - Missed-Only Retest queue helpers for Quizzes & Flashcards
 * - RFC-4180 UTF-8 BOM Anki / RemNote CSV flashcard exporter
 */

export function escapeCsvCell(value = '') {
    const clean = String(value ?? '')
        .replace(/\r?\n/g, ' ')
        .trim();
    if (/[",]/.test(clean)) {
        return `"${clean.replace(/"/g, '""')}"`;
    }
    return clean;
}

export function flashcardsToAnkiCsv(cards = [], deckTitle = 'UniStudy') {
    const tag = String(deckTitle || 'UniStudy')
        .replace(/[^\w\u4e00-\u9fa5-]+/g, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, 32) || 'UniStudy';
    const header = 'Front,Back,Tags';
    const rows = (Array.isArray(cards) ? cards : [])
        .filter((c) => c && (c.front || c.question))
        .map((c) => [
            escapeCsvCell(c.front || c.question || ''),
            escapeCsvCell(c.back || c.answer || ''),
            escapeCsvCell(tag),
        ].join(','));
    return `\uFEFF${[header, ...rows].join('\r\n')}`;
}

export function getMissedQuizIndices(quizItems = [], answersMap = {}) {
    const items = Array.isArray(quizItems) ? quizItems : [];
    const missed = [];
    items.forEach((item, idx) => {
        const picked = answersMap?.[idx];
        if (picked && picked !== item?.correctOptionId) {
            missed.push(idx);
        }
    });
    return missed;
}

export function getMissedFlashcardIndices(cards = [], knownSet = new Set(), missedSet = new Set()) {
    const list = Array.isArray(cards) ? cards : [];
    const missed = [];
    list.forEach((_card, idx) => {
        if (missedSet?.has?.(idx) && !knownSet?.has?.(idx)) {
            missed.push(idx);
        }
    });
    return missed;
}

export function getMasteryTier(mastery = 0) {
    const value = Number(mastery);
    if (!Number.isFinite(value) || value < 0.5) return 'weak';
    if (value < 0.75) return 'growing';
    return 'mastered';
}

export function countFsrsMasteryTiers(concepts = []) {
    const list = Array.isArray(concepts) ? concepts.filter(Boolean) : [];
    const counts = {
        all: list.length,
        weak: 0,
        growing: 0,
        mastered: 0,
    };
    list.forEach((node) => {
        counts[getMasteryTier(node.mastery)] += 1;
    });
    return counts;
}

export function filterFsrsMasteryNodes(concepts = [], { tier = 'all', query = '' } = {}) {
    const list = Array.isArray(concepts) ? concepts.filter(Boolean) : [];
    const normalizedTier = String(tier || 'all').trim().toLowerCase();
    const tokens = String(query || '')
        .trim()
        .toLowerCase()
        .split(/\s+/)
        .filter(Boolean);

    return list.filter((node) => {
        if (normalizedTier !== 'all' && getMasteryTier(node.mastery) !== normalizedTier) {
            return false;
        }
        if (tokens.length === 0) return true;
        const haystack = [node.label || '', node.subject || '', node.id || ''].join(' ').toLowerCase();
        return tokens.every((token) => haystack.includes(token));
    });
}

export const NEXT_STEP_KIND_LABELS = Object.freeze({
    review: '到期复习',
    repair: '先补基础',
    advance: '可以往前学',
    strengthen: '再练一次',
});

function escapeNextStepHtml(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

/**
 * "下一步学什么" list for the FSRS panel. Steps come from the main-process
 * conceptMastery recommender; each button only fills the chat draft.
 */
export function buildFsrsNextStepsMarkup(steps = []) {
    const list = Array.isArray(steps) ? steps.filter((step) => step && step.label) : [];
    if (list.length === 0) {
        return '<p class="fsrs-next-steps__empty">现在没有需要优先处理的知识点。做几道题或复习几张卡后，这里会给出建议。</p>';
    }
    const items = list.map((step, idx) => {
        const kind = NEXT_STEP_KIND_LABELS[step.kind] ? step.kind : 'strengthen';
        const forLine = step.forLabel ? `<small class="fsrs-next-step__for">为了学好「${escapeNextStepHtml(step.forLabel)}」</small>` : '';
        return `
            <li class="fsrs-next-step fsrs-next-step--${kind}">
                <div class="fsrs-next-step__body">
                    <span class="fsrs-next-step__kind">${NEXT_STEP_KIND_LABELS[kind]}</span>
                    <strong>${escapeNextStepHtml(step.label)}</strong>
                    ${forLine}
                    <p>${escapeNextStepHtml(step.reason || '')}</p>
                </div>
                <button type="button" class="ghost-button fsrs-next-step__btn" data-fsrs-next-step="${idx}" title="把这句话填进输入框，确认后再发送">
                    <span>填进输入框</span>
                </button>
            </li>`;
    }).join('');
    return `<ol class="fsrs-next-steps__list">${items}</ol>`;
}

export function buildFsrsMasteryReportMarkdown(dashboard = {}, { exportedAt = Date.now() } = {}) {
    const summary = dashboard?.summary || {};
    const concepts = Array.isArray(dashboard?.concepts) ? dashboard.concepts : [];
    const dueCards = Array.isArray(dashboard?.dueCards) ? dashboard.dueCards : [];
    const allCards = Array.isArray(dashboard?.allCards) && dashboard.allCards.length > 0
        ? dashboard.allCards
        : dueCards;
    const stamp = new Date(exportedAt).toISOString().slice(0, 16).replace('T', ' ');
    const avgPct = Math.round((Number(summary.avgRetrievability || 0)) * 100);
    const counts = countFsrsMasteryTiers(concepts);

    const lines = [
        '# UniStudy 知识点掌握度报告',
        `> 导出时间：${stamp} · 连续打卡 ${Number(dashboard?.streakDays) || 0} 天 · ${dashboard?.xp || 0} XP`,
        '',
        '## 核心学习指标',
        '',
        '| 指标 | 当前数值 |',
        '| --- | --- |',
        `| 待复习卡片 | ${summary.dueCount ?? dueCards.length} 张 |`,
        `| 平均记住率 | ${avgPct}% |`,
        `| 平均记忆稳定度 | ${summary.avgStability ?? 0} 天 |`,
        `| 知识点分布 | 共 ${counts.all} 项（已稳固 ${counts.mastered} · 巩固中 ${counts.growing} · 薄弱预警 ${counts.weak}） |`,
        '',
    ];

    const nextSteps = Array.isArray(dashboard?.nextSteps) ? dashboard.nextSteps.filter((step) => step && step.label) : [];
    if (nextSteps.length > 0) {
        lines.push('## 建议下一步', '');
        nextSteps.forEach((step, idx) => {
            const kind = NEXT_STEP_KIND_LABELS[step.kind] || '练习';
            lines.push(`${idx + 1}. **${kind}：${step.label}**。${step.reason || ''}`);
        });
        lines.push('');
    }

    const weakNodes = filterFsrsMasteryNodes(concepts, { tier: 'weak' })
        .sort((a, b) => Number(a.mastery || 0) - Number(b.mastery || 0));
    if (weakNodes.length > 0) {
        lines.push('## 薄弱考点预警（掌握度 < 50%）', '');
        weakNodes.forEach((node) => {
            lines.push(`- **${node.label || node.id}**（${node.subject || '综合'}）：当前掌握度 **${Math.round(Number(node.mastery || 0) * 100)}%**`);
        });
        lines.push('');
    }

    if (concepts.length > 0) {
        lines.push('## 知识点掌握明细', '', '| 知识点 | 学科 | 掌握度 | 状态 |', '| --- | --- | --- | --- |');
        const tierLabel = { weak: '薄弱预警', growing: '巩固中', mastered: '已稳固' };
        [...concepts]
            .sort((a, b) => Number(a.mastery || 0) - Number(b.mastery || 0))
            .forEach((node) => {
                const pct = Math.round(Number(node.mastery || 0) * 100);
                const tier = tierLabel[getMasteryTier(node.mastery)];
                lines.push(`| ${String(node.label || node.id || '').replace(/\|/g, '\\|')} | ${String(node.subject || '综合').replace(/\|/g, '\\|')} | ${pct}% | ${tier} |`);
            });
        lines.push('');
    }

    if (allCards.length > 0) {
        lines.push(`## 复习卡片清单（共 ${allCards.length} 张）`, '');
        allCards.forEach((card, idx) => {
            const pct = Math.round(Number(card.retrievability || 0) * 100);
            lines.push(`### ${idx + 1}. [${card.subject || '综合'}] ${String(card.front || '').replace(/\r?\n/g, ' ')}`);
            lines.push(`- **当前记住率**：${pct}% · 来源：${card.sourceCitation || '学习资料'}`);
            if (card.back) {
                lines.push(`- **解析**：${String(card.back).replace(/\r?\n/g, ' ')}`);
            }
            lines.push('');
        });
    }

    return lines.join('\n').trimEnd() + '\n';
}

export function triggerTextFileDownload(filename, content, documentObj = document, windowObj = window, mimeType = 'text/csv;charset=utf-8;') {
    try {
        const blob = new Blob([content], { type: mimeType });
        const url = windowObj?.URL?.createObjectURL?.(blob);
        if (!url || !documentObj?.body) return false;
        const link = documentObj.createElement('a');
        link.href = url;
        link.download = filename;
        link.style.display = 'none';
        documentObj.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(() => windowObj?.URL?.revokeObjectURL?.(url), 1500);
        return true;
    } catch (_err) {
        return false;
    }
}

const MS_PER_DAY_FORECAST = 24 * 60 * 60 * 1000;
const WEEKDAY_ZH = Object.freeze(['周日', '周一', '周二', '周三', '周四', '周五', '周六']);

/**
 * Compute the 7-day upcoming review workload distribution (today + next 6 days).
 * Overdue cards are folded into day 0 ("今天") so students see today's real load.
 */
export function buildSevenDayForecast(allCards = [], nowMs = Date.now()) {
    const now = Number(nowMs) || Date.now();
    const startOfToday = new Date(now);
    startOfToday.setHours(0, 0, 0, 0);
    const day0Ms = startOfToday.getTime();

    const buckets = Array.from({ length: 7 }, (_, offset) => {
        const d = new Date(day0Ms + offset * MS_PER_DAY_FORECAST);
        return {
            offset,
            label: offset === 0 ? '今天' : (offset === 1 ? '明天' : WEEKDAY_ZH[d.getDay()]),
            dateKey: `${d.getMonth() + 1}/${d.getDate()}`,
            count: 0,
        };
    });

    const list = Array.isArray(allCards) ? allCards : [];
    for (const card of list) {
        if (!card) continue;
        const dueAt = Number(card.dueAt || 0);
        if (!dueAt || dueAt <= day0Ms + MS_PER_DAY_FORECAST - 1) {
            buckets[0].count += 1;
            continue;
        }
        const dayIndex = Math.floor((dueAt - day0Ms) / MS_PER_DAY_FORECAST);
        if (dayIndex >= 0 && dayIndex < 7) {
            buckets[dayIndex].count += 1;
        }
    }

    const total = buckets.reduce((sum, b) => sum + b.count, 0);
    const maxCount = Math.max(1, ...buckets.map((b) => b.count));
    const peakBucket = buckets.reduce((best, b) => (b.count > best.count ? b : best), buckets[0]);
    return {
        buckets,
        total,
        maxCount,
        peakLabel: peakBucket.count > 0 ? `${peakBucket.label}（${peakBucket.count} 张）` : '暂无峰值',
    };
}

export function buildSevenDayForecastMarkup(allCards = [], nowMs = Date.now()) {
    const forecast = buildSevenDayForecast(allCards, nowMs);
    const barsHtml = forecast.buckets.map((b) => {
        const heightPct = b.count > 0 ? Math.max(16, Math.round((b.count / forecast.maxCount) * 100)) : 6;
        const isToday = b.offset === 0;
        return `
            <div class="remnote-forecast-col ${isToday ? 'is-today' : ''} ${b.count === 0 ? 'is-zero' : ''}" title="${escapeNextStepHtml(`${b.label} (${b.dateKey})：预计复习 ${b.count} 张`)}">
                <span class="remnote-forecast-col__num">${b.count}</span>
                <div class="remnote-forecast-col__track" aria-hidden="true">
                    <span class="remnote-forecast-col__bar" style="height:${heightPct}%"></span>
                </div>
                <span class="remnote-forecast-col__label">${escapeNextStepHtml(b.label)}</span>
            </div>
        `;
    }).join('');

    return `
        <section class="remnote-forecast-card" aria-label="未来 7 天复习量预报">
            <div class="fsrs-section-header">
                <h3>未来 7 天复习量</h3>
                <small class="remnote-forecast-card__meta">共 ${forecast.total} 张 · 峰值 ${escapeNextStepHtml(forecast.peakLabel)}</small>
            </div>
            <div class="remnote-forecast-bars" role="img" aria-label="未来 7 天每日预计待复习卡片柱状图">
                ${barsHtml}
            </div>
        </section>
    `;
}

export function buildSelfTestHistoryMarkup(items = []) {
    const list = Array.isArray(items) ? items.filter(Boolean).slice(0, 5) : [];
    const statusLabelMap = {
        submitted: '已完成',
        graded: '已完成',
        active: '进行中',
        abandoned: '已中止',
    };

    const rowsHtml = list.length === 0
        ? '<p class="remnote-selftest-empty">还没有闭卷自测记录。考前抽 5–10 分钟做一份限时小卷，错题会自动排进复习计划。</p>'
        : `<ul class="remnote-selftest-list">
            ${list.map((item) => {
                const total = Math.max(0, Number(item.total) || 0);
                const hasScore = item.correct !== null && item.correct !== undefined && total > 0;
                const pct = hasScore ? Math.round((Number(item.correct) / total) * 100) : null;
                const tone = pct === null ? 'neutral' : (pct >= 80 ? 'mastered' : (pct >= 60 ? 'growing' : 'weak'));
                const d = item.createdAt ? new Date(Number(item.createdAt)) : null;
                const dateStr = d && !Number.isNaN(d.getTime()) ? `${d.getMonth() + 1}/${d.getDate()}` : '近期';
                const title = [item.subject || '综合', item.scope || '限时自测'].filter(Boolean).join(' · ');
                const scoreText = hasScore
                    ? `${item.correct}/${total} (${pct}%)`
                    : (statusLabelMap[item.status] || '待交卷');
                return `
                    <li class="remnote-selftest-row">
                        <div class="remnote-selftest-row__main">
                            <strong>${escapeNextStepHtml(title)}</strong>
                            <small>${escapeNextStepHtml(dateStr)} · ${total} 题</small>
                        </div>
                        <span class="remnote-selftest-row__score remnote-selftest-row__score--${tone}">${escapeNextStepHtml(scoreText)}</span>
                    </li>
                `;
            }).join('')}
        </ul>`;

    return `
        <section class="remnote-selftest-card" aria-label="闭卷自测与历史成绩">
            <div class="fsrs-section-header">
                <h3>闭卷自测与记录</h3>
                <button type="button" class="ghost-button remnote-selftest-card__cta" data-fsrs-open-selftest="true" title="基于你的复习卡抽一份限时小卷 (/exam)">
                    <span>新建自测</span>
                </button>
            </div>
            ${rowsHtml}
        </section>
    `;
}
