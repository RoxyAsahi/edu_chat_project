// Focus round (/focus): starts the island timer with a saved record, keeps
// pause and resume in step with the record, and shows a summary card when the
// round ends (or once, after a round that ended while the app was closed).

import { escapeHtml } from './dshLearningConstants.js';
import { unicoArtHtml } from '../dom/unicoArt.js';
import { FOCUS_SELF_RATINGS, buildFocusSummary, parseFocusArgs } from './selfTestModel.js';

export function createFocusController(deps = {}) {
    const {
        chatAPI,
        store,
        ui,
        island,
        documentObj = document,
        windowObj = window,
    } = deps;

    let card = null;
    let lastStatus = '';
    let lastRound = { minutes: undefined, goal: '' };

    function toast(message, type = 'info') {
        ui?.showToastNotification?.(message, type);
    }

    async function call(method, params) {
        const fn = chatAPI?.[method];
        if (typeof fn !== 'function') throw new Error('这个功能暂时用不了。');
        const res = await fn(params);
        if (!res || res.success === false) throw new Error(res?.error || '操作没有完成，请稍后再试。');
        return res;
    }

    function layout() {
        return store?.getState?.()?.layout || {};
    }

    function setFocusActive(active) {
        store?.patchState?.('composer', { focusActive: active === true });
    }

    function runRound(session) {
        lastRound = { minutes: session.plannedMinutes, goal: session.goal || '' };
        island?.startFocusRound?.({
            focusSessionId: session.id,
            goal: session.goal || '',
            minutes: session.plannedMinutes,
            endsAt: session.endsAt,
            status: session.status,
            remainingMs: session.remainingMs,
        });
        lastStatus = session.status === 'paused' ? 'paused' : 'running';
        setFocusActive(true);
    }

    async function start({ minutes, goal = '', restart = false } = {}) {
        let res;
        try {
            res = await call('dshStartFocus', { minutes, goal, restart });
        } catch (error) {
            toast(error.message || '没能开始专注，请稍后再试。', 'error');
            return;
        }
        if (res.conflict) {
            const current = res.session || {};
            const leftMs = current.status === 'paused'
                ? Number(current.remainingMs || 0)
                : Math.max(0, Number(current.endsAt || 0) - Date.now());
            const left = Math.max(1, Math.ceil(leftMs / 60000));
            const ok = windowObj.confirm?.(`这一轮专注还剩 ${left} 分钟，要重新开始吗？`);
            if (ok) await start({ minutes, goal, restart: true });
            return;
        }
        closeCard();
        runRound(res.session);
        toast(`开始专注 ${res.session.plannedMinutes} 分钟${res.session.goal ? `：${res.session.goal}` : ''}`, 'success');
    }

    async function handleCommand(args = '') {
        const parsed = parseFocusArgs(args);
        const active = Boolean(layout().focusSessionId);
        if (parsed.action === 'stop') {
            if (active) island?.resetPomodoro?.();
            else toast('现在没有在专注。', 'info');
            return;
        }
        if (parsed.action === 'pause') {
            if (active && layout().pomodoroStatus === 'running') island?.pausePomodoro?.();
            else toast('现在没有正在进行的专注。', 'info');
            return;
        }
        if (parsed.action === 'resume') {
            if (active && layout().pomodoroStatus === 'paused') island?.resumePomodoro?.();
            else toast('现在没有暂停的专注。', 'info');
            return;
        }
        await start({ minutes: parsed.minutes, goal: parsed.goal });
    }

    // Pause and resume on the island are written to the record.
    function onLayoutChange(next = layout()) {
        const id = String(next.focusSessionId || '');
        const status = next.pomodoroStatus;
        if (!id) {
            lastStatus = '';
            return;
        }
        if ((status === 'paused' || status === 'running') && status !== lastStatus) {
            const previous = lastStatus;
            lastStatus = status;
            if (previous) {
                void call('dshUpdateFocus', { focusId: id, status }).catch(() => {});
            }
        }
    }

    async function onFinished(detail = {}) {
        const focusId = String(detail.focusSessionId || '');
        setFocusActive(false);
        lastStatus = '';
        if (!focusId) return;
        try {
            const res = await call('dshEndFocus', { focusId, reason: detail.reason === 'reset' ? 'reset' : 'timeout' });
            if (res.session) showSummary(res.session);
        } catch (error) {
            toast(error.message || '这一轮的记录没有保存成功。', 'error');
        }
    }

    // ---- summary card ----------------------------------------------------------

    function closeCard() {
        card?.remove?.();
        card = null;
    }

    function noteInput() {
        return card?.querySelector?.('[data-focus-note]') || null;
    }

    // The one-line note goes into the weekly report; saving twice is harmless.
    async function saveNote(session, { quiet = false } = {}) {
        const input = noteInput();
        if (!input) return session;
        const note = String(input.value || '').trim();
        if (note === String(session.result?.note || '')) return session;
        try {
            const res = await call('dshEndFocus', { focusId: session.id, note });
            if (!quiet) toast(note ? '记下了，周报里能看到。' : '这一轮的小结已清空。', 'success');
            return res.session || session;
        } catch (_error) {
            toast('这句小结没有保存成功。', 'error');
            return session;
        }
    }

    function showSummary(session, { draftNote } = {}) {
        closeCard();
        const summary = buildFocusSummary(session);
        const noteValue = draftNote ?? summary.note;
        card = documentObj.createElement('section');
        card.className = 'focus-summary';
        card.setAttribute('role', 'dialog');
        card.setAttribute('aria-labelledby', 'focusSummaryTitle');
        const ratings = FOCUS_SELF_RATINGS.map((r) => `
            <button type="button" class="selftest-chip${summary.selfRating === r.id ? ' is-active' : ''}" data-focus-rating="${r.id}"
                aria-pressed="${summary.selfRating === r.id ? 'true' : 'false'}">${escapeHtml(r.label)}</button>`).join('');
        card.innerHTML = `
            <div class="focus-summary__head">
                ${unicoArtHtml('focus', 'xs')}
                <h3 id="focusSummaryTitle" class="focus-summary__title">${escapeHtml(summary.headline)}</h3>
            </div>
            ${summary.detail ? `<p class="focus-summary__detail">${escapeHtml(summary.detail)}</p>` : ''}
            <div class="focus-summary__rating">
                <span>${session.goal ? '这一轮的目标' : '这一轮'}完成得怎么样？</span>
                <div class="selftest-chips" role="group" aria-label="自评">${ratings}</div>
            </div>
            <div class="focus-summary__note">
                <label for="focusSummaryNote">一句话记下这一轮（会出现在周报里）</label>
                <div class="focus-summary__note-row">
                    <input id="focusSummaryNote" type="text" maxlength="80" data-focus-note
                        placeholder="比如：导数题还是会漏乘内层" value="${escapeHtml(noteValue)}" />
                    <button type="button" class="selftest-btn" data-focus-action="note">记下</button>
                </div>
            </div>
            <div class="focus-summary__actions">
                <button type="button" class="selftest-btn" data-focus-action="again">再来一轮</button>
                <button type="button" class="selftest-btn selftest-btn--primary" data-focus-action="close">好的</button>
            </div>`;
        card.addEventListener('click', (event) => {
            const button = event.target?.closest?.('button');
            if (!button) return;
            const rating = button.getAttribute('data-focus-rating');
            if (rating) {
                const draft = noteInput()?.value;
                void call('dshEndFocus', { focusId: session.id, selfRating: rating })
                    .then((res) => showSummary(res.session || session, { draftNote: draft }))
                    .catch(() => toast('自评没有保存成功。', 'error'));
                return;
            }
            const action = button.getAttribute('data-focus-action');
            if (action === 'note') {
                void saveNote(session).then((next) => { session = next; });
                return;
            }
            if (action === 'again') {
                void saveNote(session, { quiet: true });
                closeCard();
                void start({ minutes: session.plannedMinutes || lastRound.minutes, goal: session.goal || lastRound.goal });
            } else if (action === 'close') {
                void saveNote(session, { quiet: true });
                closeCard();
            }
        });
        card.addEventListener('keydown', (event) => {
            if (event.key !== 'Enter' || !event.target?.matches?.('[data-focus-note]')) return;
            event.preventDefault();
            card.querySelector('[data-focus-action="note"]')?.click();
        });
        documentObj.body.appendChild(card);
        card.querySelector('[data-focus-action="close"]')?.focus?.();
    }

    // ---- startup -----------------------------------------------------------------

    async function restore() {
        let res;
        try {
            res = await call('dshGetActiveFocus', {});
        } catch (_error) {
            return;
        }
        const session = res.session;
        if (session && (session.status === 'running' || session.status === 'paused')) {
            runRound(session);
        } else if (layout().focusSessionId) {
            // The saved round is gone: drop the stale id without a summary.
            store?.patchState?.('layout', { focusSessionId: '', focusGoal: '' });
        }
        if (res.pendingSummary) showSummary(res.pendingSummary);
    }

    function bind() {
        documentObj.addEventListener('unistudy:start-focus', (event) => {
            void handleCommand(event.detail?.args || '');
        });
        documentObj.addEventListener('unistudy:focus-finished', (event) => {
            void onFinished(event.detail || {});
        });
        store?.subscribe?.('layout', (next) => onLayoutChange(next));
        void restore();
    }

    return { bind, handleCommand, start, showSummary, restore, onLayoutChange };
}
