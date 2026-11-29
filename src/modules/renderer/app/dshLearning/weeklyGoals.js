/**
 * 7 天目标：学生给自己定“几天在练、做多少题、专注多少分钟”，复习页的
 * “这周学得怎么样”里显示完成度；排下周计划时把目标一起交给老师。
 *
 * 目标存设置 `weeklyGoals: { days, reviews, focusMinutes }`，0 表示没定这一项。
 * 完成度用 weeklyReport（dsh/weeklyReport.mjs）里最近 7 天的数字。
 * 纯逻辑 + HTML 字符串构建，不读写 document/window。
 */
import { unicoArtHtml } from '../dom/unicoArt.js';

export const WEEKLY_GOAL_FIELDS = Object.freeze([
    { key: 'days', label: '天在练', unit: '天', max: 7 },
    { key: 'reviews', label: '题', unit: '题', max: 999 },
    { key: 'focusMinutes', label: '分钟专注', unit: '分钟', max: 3000 },
]);

function clampInt(value, max) {
    const n = Math.floor(Number(value));
    if (!Number.isFinite(n) || n <= 0) return 0;
    return Math.min(max, n);
}

export function normalizeWeeklyGoals(raw = {}) {
    const r = raw && typeof raw === 'object' ? raw : {};
    const out = {};
    for (const field of WEEKLY_GOAL_FIELDS) out[field.key] = clampInt(r[field.key], field.max);
    return out;
}

export function hasWeeklyGoals(goals) {
    const g = normalizeWeeklyGoals(goals);
    return WEEKLY_GOAL_FIELDS.some((field) => g[field.key] > 0);
}

function roundUp(value, step) {
    return Math.ceil(value / step) * step;
}

/** 没定过目标时的建议：比这周再多一点，起点不低于一个能做到的量。 */
export function suggestWeeklyGoals(report = {}) {
    const days = Number(report?.activeDays) || 0;
    const reviews = Number(report?.week?.reviews) || 0;
    const minutes = Number(report?.focus?.minutes) || 0;
    return normalizeWeeklyGoals({
        days: Math.min(7, Math.max(3, days + 1)),
        reviews: Math.max(20, roundUp(reviews * 1.1, 5)),
        focusMinutes: Math.max(60, roundUp(minutes * 1.1, 10)),
    });
}

function actual(key, report = {}) {
    if (key === 'days') return Number(report?.activeDays) || 0;
    if (key === 'reviews') return Number(report?.week?.reviews) || 0;
    return Number(report?.focus?.minutes) || 0;
}

/** 每个定了的目标：做到多少、目标多少、百分比（最多 100）、是否达成。 */
export function weeklyGoalProgress(goals = {}, report = {}) {
    const g = normalizeWeeklyGoals(goals);
    return WEEKLY_GOAL_FIELDS
        .filter((field) => g[field.key] > 0)
        .map((field) => {
            const done = actual(field.key, report);
            const target = g[field.key];
            return {
                key: field.key,
                label: field.label,
                unit: field.unit,
                done,
                target,
                pct: Math.min(100, Math.round((done / target) * 100)),
                met: done >= target,
            };
        });
}

/** 排计划草稿里加的一句；没定目标时为空。 */
export function weeklyGoalsPromptLine(goals = {}) {
    const g = normalizeWeeklyGoals(goals);
    const parts = WEEKLY_GOAL_FIELDS.filter((f) => g[f.key] > 0).map((f) => `${g[f.key]} ${f.label}`);
    return parts.length ? `我给自己定的 7 天目标是：${parts.join('、')}，请按这个量来排，每天写清楚要完成多少。` : '';
}

function escapeHtml(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function buildForm(values) {
    const inputs = WEEKLY_GOAL_FIELDS.map((field) => `
                <label class="weekly-goals__field">
                    <input type="number" name="${field.key}" min="0" max="${field.max}" step="1" value="${values[field.key] || ''}" inputmode="numeric" />
                    <span>${escapeHtml(field.label)}</span>
                </label>`).join('');
    return `
            <form class="weekly-goals__form" data-weekly-goals-form>
                ${inputs}
                <button type="submit" class="selftest-btn selftest-btn--primary">保存目标</button>
                <button type="button" class="selftest-btn" data-weekly-goals-cancel>取消</button>
            </form>
            <p class="weekly-goals__hint">空着或填 0 就是这一项不定。按最近 7 天算，每天自动往前滚。</p>`;
}

/**
 * editing 时显示表单（已有目标就带上，没有就用建议值）；
 * 没定目标、也不在编辑时只放一颗“定个 7 天目标”。
 */
export function buildWeeklyGoalsMarkup({ goals = {}, report = {}, editing = false } = {}) {
    const g = normalizeWeeklyGoals(goals);
    const set = hasWeeklyGoals(g);
    if (editing) {
        return `
        <div class="weekly-goals is-editing" data-weekly-goals>
            <h4>7 天目标</h4>
            ${buildForm(set ? g : suggestWeeklyGoals(report))}
        </div>`;
    }
    if (!set) {
        return `
        <div class="weekly-goals" data-weekly-goals>
            <button type="button" class="ghost-button fsrs-next-step__btn" data-weekly-goals-edit>
                <span>定个 7 天目标</span>
            </button>
        </div>`;
    }
    const rows = weeklyGoalProgress(g, report);
    const metCount = rows.filter((r) => r.met).length;
    const allMet = rows.length > 0 && metCount === rows.length;
    const cheer = allMet
        ? `<div class="weekly-goals__cheer">${unicoArtHtml('trophy', 'xs')}<span>这 7 天的目标全部达成，太棒了！</span></div>`
        : '';
    return `
        <div class="weekly-goals" data-weekly-goals>
            <div class="weekly-goals__head">
                <h4>7 天目标 · 完成 ${metCount}/${rows.length}</h4>
                <button type="button" class="weekly-goals__link" data-weekly-goals-edit>改目标</button>
                <button type="button" class="weekly-goals__link" data-weekly-goals-clear>不定了</button>
            </div>
            <ul class="weekly-goals__list">${rows.map((row) => `
                <li class="weekly-goals__item${row.met ? ' is-met' : ''}">
                    <span class="weekly-goals__label">${escapeHtml(row.label)}</span>
                    <span class="weekly-goals__bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${row.pct}" aria-label="${escapeHtml(row.label)}"><i style="width:${row.pct}%"></i></span>
                    <span class="weekly-goals__count">${row.done}/${row.target}${row.met ? ' ✓' : ''}</span>
                </li>`).join('')}
            </ul>
            ${cheer}
        </div>`;
}

/** 从表单读出目标（form.elements 或普通对象都行）。 */
export function readWeeklyGoalsForm(elements = {}) {
    const raw = {};
    for (const field of WEEKLY_GOAL_FIELDS) raw[field.key] = elements?.[field.key]?.value ?? elements?.[field.key];
    return normalizeWeeklyGoals(raw);
}
