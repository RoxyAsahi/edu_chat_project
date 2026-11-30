/**
 * "这周学得怎么样" on the review page. The numbers come from the main-process
 * dashboard (dsh/weeklyReport.mjs); this file only draws them. The button fills
 * the chat draft with a request for next week's plan; it never sends.
 * Returns '' when the week has no activity, so new students see no change.
 * With 7-day goals set (weeklyGoals.js) their progress shows here too.
 */

import { buildWeeklyGoalsMarkup, hasWeeklyGoals } from './weeklyGoals.js';
import { unicoArtHtml } from '../dom/unicoArt.js';

function escapeWeeklyHtml(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function buildDayBars(days) {
    const list = Array.isArray(days) ? days : [];
    const max = Math.max(1, ...list.map((day) => Number(day?.reviews) || 0));
    return list.map((day) => {
        const reviews = Number(day?.reviews) || 0;
        const height = reviews ? Math.max(8, Math.round((reviews / max) * 100)) : 0;
        return `
            <li class="fsrs-weekly__day" title="${escapeWeeklyHtml(day?.label)}：${reviews} 题">
                <span class="fsrs-weekly__bar" aria-hidden="true"><i style="height:${height}%"></i></span>
                <span class="fsrs-weekly__count">${reviews || ''}</span>
                <span class="fsrs-weekly__label">${escapeWeeklyHtml(day?.label)}</span>
            </li>`;
    }).join('');
}

function buildConceptList(title, items) {
    const list = Array.isArray(items) ? items.filter((item) => item?.label) : [];
    if (list.length === 0) return '';
    return `
        <div class="fsrs-weekly__concepts">
            <h4>${title}</h4>
            <p>${list.map((item) => `「${escapeWeeklyHtml(item.label)}」`).join('、')}</p>
        </div>`;
}

function buildFocusBlock(focus) {
    if (!focus?.rounds) return '';
    const notes = Array.isArray(focus.notes) ? focus.notes.filter((n) => n?.note) : [];
    return `
        <div class="fsrs-weekly__concepts fsrs-weekly__focus">
            <h4>专注 ${Number(focus.rounds) || 0} 轮 · ${Number(focus.minutes) || 0} 分钟</h4>
            ${notes.length ? `<ul>${notes.map((n) => `
                <li><small>${escapeWeeklyHtml(n.day)}${n.goal ? ` · ${escapeWeeklyHtml(n.goal)}` : ''}</small>${escapeWeeklyHtml(n.note)}</li>`).join('')}
            </ul>` : '<p>每轮结束时写一句小结，会出现在这里。</p>'}
        </div>`;
}

export function buildWeeklyReportMarkup(dashboard = {}, { goals = null, editingGoals = false } = {}) {
    const report = dashboard?.weeklyReport;
    const goalsBlock = goals !== null || editingGoals
        ? buildWeeklyGoalsMarkup({ goals: goals || {}, report: report || {}, editing: editingGoals })
        : '';
    if (!report || report.empty) {
        // An empty week still shows goals the student already set.
        if (!report || !(editingGoals || hasWeeklyGoals(goals))) return '';
        return `
        <section class="fsrs-next-steps fsrs-weekly" aria-labelledby="fsrsWeeklyTitle">
            <div class="fsrs-section-header">
                <h3 id="fsrsWeeklyTitle">这周学得怎么样</h3>
                <small class="fsrs-next-steps__hint">最近 7 天</small>
            </div>
            <div class="fsrs-weekly__empty">${unicoArtHtml('week', 'xs')}<p class="fsrs-weekly__headline">这周还没有练习记录，今天做几道题就能点亮第一天。</p></div>
            ${goalsBlock}
        </section>`;
    }
    const rate = report.week?.rate;
    const stats = [
        `<li><strong>${Number(report.activeDays) || 0}</strong><small>天在练</small></li>`,
        `<li><strong>${Number(report.week?.reviews) || 0}</strong><small>题</small></li>`,
        `<li><strong>${rate == null ? '—' : `${Math.round(rate * 100)}%`}</strong><small>答对</small></li>`,
        `<li><strong>${Number(report.newCards) || 0}</strong><small>张新卡</small></li>`,
    ].join('');
    return `
        <section class="fsrs-next-steps fsrs-weekly" aria-labelledby="fsrsWeeklyTitle">
            <div class="fsrs-section-header">
                <h3 id="fsrsWeeklyTitle">这周学得怎么样</h3>
                <small class="fsrs-next-steps__hint">最近 7 天</small>
            </div>
            <p class="fsrs-weekly__headline">${escapeWeeklyHtml(report.headline)}</p>
            <ul class="fsrs-weekly__stats">${stats}</ul>
            <ol class="fsrs-weekly__days" aria-label="每天做题数">${buildDayBars(report.days)}</ol>
            ${buildConceptList('错得最多', report.weakSpots)}
            ${buildConceptList('练得最稳', report.strongest)}
            ${buildFocusBlock(report.focus)}
            ${goalsBlock}
            ${report.prompt ? `
            <button type="button" class="ghost-button fsrs-next-step__btn" data-fsrs-weekly-plan title="把这句话填进输入框，确认后再发送">
                <span>让老师排下周计划</span>
            </button>` : ''}
        </section>`;
}
