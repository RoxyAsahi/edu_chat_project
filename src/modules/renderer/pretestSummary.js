/**
 * 前测结果小结：一条消息里的几张前测题卡下面放一排色点，做一道亮一个；
 * 全部做完后显示「明天复习 N 题」（由 renderer 查复习队列后填入）。
 * 纯逻辑 + 少量 DOM 更新，不引入 Node / Electron。
 */

export const PRETEST_COMPLETE_EVENT = 'unistudy:pretest-complete';

export const PRETEST_TONES = Object.freeze({
    solid: '已掌握',
    shaky: '还不稳',
    gap: '要学',
    blind: '以为会了',
    pending: '未作答',
});

const TONE_ORDER = ['solid', 'shaky', 'gap', 'blind'];

/**
 * 一道前测题的颜色：选择题看对错，回忆题看自评（1 忘了 / 2 模糊 / 3-4 记得）；
 * 作答前「有把握」却答错的单独标出来，这类最容易一直错下去。
 */
export function pretestDotTone({ type = '', isCorrect, rating, confidence = '' } = {}) {
    const recall = type === 'active_recall' || (typeof isCorrect !== 'boolean' && Number(rating) >= 1);
    const value = Number(rating) || 0;
    const wrong = recall ? value <= 1 : isCorrect !== true;
    if (wrong) return confidence === 'high' ? 'blind' : 'gap';
    const shaky = recall ? value === 2 || confidence === 'low' : confidence === 'low';
    return shaky ? 'shaky' : 'solid';
}

export function summarizePretestTones(tones = []) {
    const list = Array.isArray(tones) ? tones : [];
    const counts = { solid: 0, shaky: 0, gap: 0, blind: 0 };
    let done = 0;
    for (const tone of list) {
        if (Object.prototype.hasOwnProperty.call(counts, tone)) {
            counts[tone] += 1;
            done += 1;
        }
    }
    return { total: list.length, done, complete: list.length > 0 && done === list.length, counts };
}

export function buildPretestHeadline(summary) {
    if (!summary?.complete) return `前测进度 ${summary?.done || 0}/${summary?.total || 0}`;
    const parts = TONE_ORDER
        .filter((tone) => summary.counts[tone] > 0)
        .map((tone) => `${summary.counts[tone]} 题${PRETEST_TONES[tone]}`);
    return `前测完成：${parts.join('，')}`;
}

function escapeHtml(value = '') {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

export function buildPretestSummaryHtml(tones = [], { titles = [] } = {}) {
    const summary = summarizePretestTones(tones);
    const dots = tones.map((tone, index) => {
        const key = PRETEST_TONES[tone] ? tone : 'pending';
        const title = titles[index] ? `${titles[index]}：` : `第 ${index + 1} 题：`;
        return `<span class="unistudy-pretest-summary__dot is-${key}" role="img" aria-label="${escapeHtml(title + PRETEST_TONES[key])}" title="${escapeHtml(title + PRETEST_TONES[key])}"></span>`;
    }).join('');
    const legend = TONE_ORDER
        .map((tone) => `<span class="unistudy-pretest-summary__key"><span class="unistudy-pretest-summary__dot is-${tone}" aria-hidden="true"></span>${PRETEST_TONES[tone]}</span>`)
        .join('');
    const next = summary.complete ? '正在排复习…' : '全部做完再发送，就能看到明天要复习几题。';
    return `<div class="unistudy-pretest-summary__row"><strong class="unistudy-pretest-summary__title" aria-live="polite">${escapeHtml(buildPretestHeadline(summary))}</strong><span class="unistudy-pretest-summary__dots">${dots}</span></div>
<div class="unistudy-pretest-summary__legend">${legend}</div>
<p class="unistudy-pretest-summary__next" data-pretest-tomorrow aria-live="polite">${next}</p>`;
}

/** 明天结束（本地时间，第三天 0 点）的时间戳。 */
export function endOfTomorrow(now = Date.now()) {
    const d = new Date(now);
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() + 2);
    return d.getTime();
}

/** 到明天结束为止要复习的卡数（含今天已到期的），示例卡不算。 */
export function countDueByTomorrow(cards = [], now = Date.now()) {
    return dueByTomorrow(cards, now).length;
}

function dueByTomorrow(cards, now) {
    const end = endOfTomorrow(now);
    return (Array.isArray(cards) ? cards : [])
        .filter((card) => card && !card.demo && Number(card.dueAt || 0) < end);
}

/** 明天要复习的卡里，有多少张来自这次前测。 */
export function countPretestDueByTomorrow(cards = [], pretestCardIds = [], now = Date.now()) {
    const ids = new Set(Array.from(pretestCardIds || [], String));
    if (ids.size === 0) return 0;
    return dueByTomorrow(cards, now).filter((card) => ids.has(String(card.id))).length;
}

export function buildTomorrowLine(count, pretestCount = null) {
    const n = Math.max(0, Math.floor(Number(count) || 0));
    if (n === 0) return '明天没有要复习的题，想巩固可以随时输入 /exam 自测。';
    const k = Math.min(n, Math.max(0, Math.floor(Number(pretestCount) || 0)));
    // 明天到期的卡里也有以前存的，只说总数会让人以为都是这次前测排进去的。
    const part = pretestCount === null || k === n ? '' : `（其中前测 ${k} 题）`;
    return `明天复习 ${n} 题${part}。没把握的题已排进复习，明天打开「复习」就能做。`;
}

// ---- DOM：挂在一条消息里的前测题卡下面 ----

const summaryByCard = new WeakMap();

function renderSummary(summaryEl) {
    const roots = (summaryEl.__pretestRoots || []).filter((root) => root.isConnected !== false);
    summaryEl.__pretestRoots = roots;
    const tones = roots.map((root) => root.dataset.pretestTone || 'pending');
    const titles = roots.map((root) => root.dataset.pretestTitle || '');
    const keepTomorrow = summaryEl.querySelector('[data-pretest-tomorrow]')?.dataset.filled === 'true'
        ? summaryEl.querySelector('[data-pretest-tomorrow]').textContent
        : '';
    summaryEl.innerHTML = buildPretestSummaryHtml(tones, { titles });
    if (keepTomorrow) {
        const line = summaryEl.querySelector('[data-pretest-tomorrow]');
        line.textContent = keepTomorrow;
        line.dataset.filled = 'true';
    }
    return summarizePretestTones(tones);
}

/** 把新挂好的前测题卡登记到所在消息的小结里（没有就建一个）。可重复调用。 */
export function attachPretestSummary(container, roots = []) {
    const list = roots.filter(Boolean);
    if (!container?.querySelector || list.length === 0) return null;
    const doc = container.ownerDocument;
    let summaryEl = container.querySelector('.unistudy-pretest-summary');
    if (!summaryEl) {
        summaryEl = doc.createElement('div');
        summaryEl.className = 'unistudy-pretest-summary';
        summaryEl.setAttribute('role', 'status');
        summaryEl.__pretestRoots = [];
    }
    const known = summaryEl.__pretestRoots || [];
    for (const root of list) {
        if (!known.includes(root)) known.push(root);
        summaryByCard.set(root, summaryEl);
    }
    summaryEl.__pretestRoots = known;
    const last = known[known.length - 1];
    last.insertAdjacentElement('afterend', summaryEl);
    renderSummary(summaryEl);
    return summaryEl;
}

/** 一道前测题做完：点亮色点；全部做完时派发 PRETEST_COMPLETE_EVENT。 */
export function markPretestCard(root, tone) {
    if (!root?.dataset) return;
    root.dataset.pretestTone = PRETEST_TONES[tone] ? tone : 'pending';
    const summaryEl = summaryByCard.get(root);
    if (!summaryEl) return;
    const summary = renderSummary(summaryEl);
    if (!summary.complete || summaryEl.dataset.completed === 'true') return;
    summaryEl.dataset.completed = 'true';
    const doc = root.ownerDocument;
    const win = doc?.defaultView;
    const EventCtor = win?.CustomEvent || (typeof CustomEvent !== 'undefined' ? CustomEvent : null);
    if (!EventCtor) return;
    // 等本次作答的复习卡记录先发出去，再让 renderer 去数明天的题。
    const fire = () => doc.dispatchEvent(new EventCtor(PRETEST_COMPLETE_EVENT, { detail: { summaryEl, summary } }));
    (win?.setTimeout || setTimeout)(fire, 0);
}

/** renderer 查到复习数后写入小结。 */
export function fillPretestTomorrow(summaryEl, text) {
    const line = summaryEl?.querySelector?.('[data-pretest-tomorrow]');
    if (!line) return;
    line.textContent = text;
    line.dataset.filled = 'true';
}
