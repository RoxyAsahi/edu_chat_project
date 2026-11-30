// Closed-book self-test (/exam) overlay: confidence first, then the answer,
// a countdown that hands the paper in when time is up, and a results page.
// Talks to the main process only through chatAPI.dsh*SelfTest.

import { escapeHtml } from './dshLearningConstants.js';
import { unicoArtHtml } from '../dom/unicoArt.js';
import {
    CONFIDENCE_OPTIONS,
    answeredCount,
    buildResultSummary,
    buildRetryRequest,
    buildSelfTestMarkdown,
    formatRemaining,
    isConfidentWrong,
    orderResultRows,
    parseExamArgs,
    rowResponseText,
    rowStatusText,
    timerAnnouncement,
} from './selfTestModel.js';

const AUTOSAVE_DELAY_MS = 800;
const OPTION_KEYS = ['1', '2', '3', '4'];

function isTypingTarget(target) {
    const tag = String(target?.tagName || '').toLowerCase();
    return tag === 'textarea' || (tag === 'input' && target.type !== 'button') || target?.isContentEditable === true;
}

export function createSelfTestController(deps = {}) {
    const {
        chatAPI,
        store,
        ui,
        documentObj = document,
        windowObj = window,
        fillComposer = () => {},
        downloadText = () => false,
    } = deps;

    let overlay = null;
    let paper = null;
    let answers = {};
    let index = 0;
    let mode = 'closed'; // closed | test | result | notice
    let timerId = null;
    let lastMinute = null;
    let saveTimer = null;
    let submitting = false;
    let confirmSubmit = false;
    let confirmLeave = false;
    let saveDeferred = false;
    let lastFocus = null;

    function setExamActive(active) {
        store?.patchState?.('composer', { examActive: active === true });
    }

    async function call(method, params) {
        const fn = chatAPI?.[method];
        if (typeof fn !== 'function') throw new Error('这个功能暂时用不了。');
        const res = await fn(params);
        if (!res || res.success === false) throw new Error(res?.error || '操作没有完成，请稍后再试。');
        return res;
    }

    function toast(message, type = 'info') {
        ui?.showToastNotification?.(message, type);
    }

    // ---- overlay shell ---------------------------------------------------------

    function ensureOverlay() {
        if (overlay) return overlay;
        lastFocus = documentObj.activeElement;
        overlay = documentObj.createElement('div');
        overlay.className = 'selftest-overlay';
        overlay.setAttribute('role', 'dialog');
        overlay.setAttribute('aria-modal', 'true');
        overlay.setAttribute('aria-labelledby', 'selftestTitle');
        overlay.addEventListener('click', onClick);
        overlay.addEventListener('input', onInput);
        documentObj.addEventListener('keydown', onKeydown, true);
        documentObj.body.appendChild(overlay);
        return overlay;
    }

    function close() {
        stopTimer();
        flushSave();
        if (overlay) {
            overlay.removeEventListener('click', onClick);
            overlay.removeEventListener('input', onInput);
            overlay.remove();
        }
        documentObj.removeEventListener('keydown', onKeydown, true);
        overlay = null;
        mode = 'closed';
        paper = null;
        answers = {};
        setExamActive(false);
        lastFocus?.focus?.();
    }

    function focusFirst(selector) {
        const node = overlay?.querySelector(selector);
        node?.focus?.();
    }

    // ---- autosave and timer ------------------------------------------------------

    function scheduleSave() {
        if (!paper || mode !== 'test') return;
        windowObj.clearTimeout(saveTimer);
        saveTimer = windowObj.setTimeout(() => { void saveNow(); }, AUTOSAVE_DELAY_MS);
    }

    function flushSave() {
        if (saveTimer) {
            windowObj.clearTimeout(saveTimer);
            saveTimer = null;
            if (paper && mode === 'test') void saveNow();
        }
    }

    async function saveNow() {
        saveTimer = null;
        if (!paper || mode !== 'test') return;
        try {
            const res = await call('dshSaveSelfTest', { examId: paper.id, answers });
            // Past the deadline the paper was handed in with what was saved before it.
            if (res?.paper?.status === 'submitted' && mode === 'test') showResult(res.paper, res.saveDeferred);
        } catch (_error) {
            // The next save or the hand-in carries the answers again.
        }
    }

    function isUntimed() {
        return Boolean(paper) && (paper.untimed === true || paper.endsAt === null || paper.endsAt === undefined);
    }

    function remainingMs() {
        if (isUntimed()) return Infinity;
        return Math.max(0, Number(paper?.endsAt || 0) - Date.now());
    }

    function startTimer() {
        stopTimer();
        if (isUntimed()) return;
        lastMinute = null;
        tick();
        timerId = windowObj.setInterval(tick, 1000);
    }

    function stopTimer() {
        if (timerId) windowObj.clearInterval(timerId);
        timerId = null;
    }

    function tick() {
        if (!paper || mode !== 'test') return;
        const left = remainingMs();
        const clock = overlay?.querySelector('[data-selftest-clock]');
        if (clock) {
            clock.textContent = formatRemaining(left);
            clock.classList.toggle('is-warning', left <= 60000);
        }
        const said = timerAnnouncement(left, lastMinute);
        lastMinute = said.minute;
        if (said.text) {
            const live = overlay?.querySelector('[data-selftest-live]');
            if (live) live.textContent = said.text;
        }
        if (left <= 0) void submit('timeout');
    }

    // ---- rendering ---------------------------------------------------------------

    function renderTest() {
        const items = paper.items || [];
        const item = items[index];
        const answer = answers[item.itemId] || {};
        const hasConfidence = Boolean(answer.confidence);
        const done = answeredCount(paper, answers);
        const left = items.length - done;
        const notices = (paper.notices || []).map((n) => `<p class="selftest-notice">${escapeHtml(n)}</p>`).join('');
        const confidence = CONFIDENCE_OPTIONS.map((opt) => `
            <button type="button" class="selftest-chip${answer.confidence === opt.id ? ' is-active' : ''}"
                data-selftest-confidence="${opt.id}" aria-pressed="${answer.confidence === opt.id ? 'true' : 'false'}">${escapeHtml(opt.label)}</button>`).join('');
        let answerArea;
        if (item.type === 'choice') {
            answerArea = `<div class="selftest-options" role="radiogroup" aria-label="选项">${(item.options || []).map((opt, i) => `
                <button type="button" class="selftest-option${answer.selectedIndex === i ? ' is-active' : ''}" role="radio"
                    aria-checked="${answer.selectedIndex === i ? 'true' : 'false'}" data-selftest-option="${i}" ${hasConfidence ? '' : 'disabled'}>
                    <span class="selftest-option__key">${i + 1}</span><span>${escapeHtml(opt)}</span>
                </button>`).join('')}</div>`;
        } else {
            answerArea = `<textarea class="selftest-recall" data-selftest-recall rows="4" placeholder="${hasConfidence ? '凭记忆写下答案' : '先选一下有没有把握'}"
                aria-label="你的答案" ${hasConfidence ? '' : 'disabled'}>${escapeHtml(answer.text || '')}</textarea>`;
        }
        const isLast = index === items.length - 1;
        const submitLabel = confirmSubmit
            ? (left > 0 ? `还有 ${left} 道没答，确定交卷` : '确定交卷')
            : '交卷';
        ensureOverlay().innerHTML = `
            <div class="selftest-panel">
                <header class="selftest-head">
                    <div>
                        <h2 id="selftestTitle" class="selftest-title">闭卷自测${paper.scope ? ` · ${escapeHtml(paper.scope)}` : ''}</h2>
                        <p class="selftest-sub">第 ${index + 1} / ${items.length} 题 · 已答 ${done} 道</p>
                    </div>
                    ${isUntimed()
                        ? '<div class="selftest-clock selftest-clock--off" aria-label="这次不计时">不计时</div>'
                        : `<div class="selftest-clock" role="timer" aria-label="剩余时间" data-selftest-clock>${formatRemaining(remainingMs())}</div>`}
                </header>
                <div class="selftest-sr" aria-live="polite" data-selftest-live></div>
                ${notices}
                <section class="selftest-question">
                    ${item.conceptLabel ? `<p class="selftest-concept">${escapeHtml(item.conceptLabel)}</p>` : ''}
                    <p class="selftest-prompt">${escapeHtml(item.prompt)}</p>
                    <div class="selftest-step">
                        <span class="selftest-step__label">先说说把握</span>
                        <div class="selftest-chips" role="group" aria-label="把握程度">${confidence}</div>
                    </div>
                    <div class="selftest-step">
                        <span class="selftest-step__label">再作答</span>
                        ${answerArea}
                    </div>
                </section>
                <footer class="selftest-foot">
                    <button type="button" class="selftest-btn selftest-btn--ghost" data-selftest-action="leave">${confirmLeave ? '确定退出（不计分）' : '退出'}</button>
                    <span class="selftest-foot__spacer"></span>
                    <button type="button" class="selftest-btn" data-selftest-action="prev" ${index === 0 ? 'disabled' : ''}>上一题</button>
                    ${isLast ? '' : '<button type="button" class="selftest-btn" data-selftest-action="next">下一题</button>'}
                    <button type="button" class="selftest-btn selftest-btn--primary" data-selftest-action="submit" ${submitting ? 'disabled' : ''}>${submitLabel}</button>
                </footer>
                <p class="selftest-hint">快捷键：数字 1-4 选选项，← → 换题。${isUntimed() ? '这次不计时，' : '时间到会自动交卷，'}答案会随时保存。</p>
            </div>`;
        tick();
    }

    function renderResult() {
        const result = paper.result || {};
        const summary = buildResultSummary(result);
        const rows = orderResultRows(result.items || []).map(({ row, number }) => {
            const unsure = row.status === 'unsure';
            const blind = isConfidentWrong(row);
            return `
            <li class="selftest-row selftest-row--${escapeHtml(row.status || 'unsure')}${blind ? ' selftest-row--blind' : ''}">
                <div class="selftest-row__head">
                    <span class="selftest-row__index">第 ${number} 题</span>
                    <span class="selftest-row__status">${escapeHtml(rowStatusText(row))}</span>
                    ${blind ? '<span class="selftest-row__flag">有把握但答错</span>' : ''}
                    ${row.conceptLabel ? `<span class="selftest-row__concept">${escapeHtml(row.conceptLabel)}</span>` : ''}
                </div>
                <p class="selftest-row__prompt">${escapeHtml(row.prompt || '')}</p>
                <p class="selftest-row__line"><span>我的答案</span>${escapeHtml(rowResponseText(row))}</p>
                <p class="selftest-row__line"><span>正确答案</span>${escapeHtml(row.answer || '')}</p>
                ${unsure ? `<div class="selftest-row__check">
                    <span>对照一下，你答对了吗？</span>
                    <button type="button" class="selftest-btn" data-selftest-override="${escapeHtml(row.itemId)}" data-correct="true">我答对了</button>
                    <button type="button" class="selftest-btn" data-selftest-override="${escapeHtml(row.itemId)}" data-correct="false">我答错了</button>
                </div>` : ''}
            </li>`;
        }).join('');
        const hasWrong = (result.items || []).some((row) => row.status === 'wrong' || row.status === 'blank');
        ensureOverlay().innerHTML = `
            <div class="selftest-panel">
                <header class="selftest-head selftest-head--art">
                    ${unicoArtHtml(hasWrong ? 'exam' : 'trophy', 'xs')}
                    <div class="selftest-head__text">
                        <h2 id="selftestTitle" class="selftest-title">${escapeHtml(summary.headline)}</h2>
                        ${summary.detail ? `<p class="selftest-sub">${escapeHtml(summary.detail)}</p>` : ''}
                    </div>
                </header>
                ${saveDeferred ? '<p class="selftest-notice">成绩已经记下，学习记录暂时写不进去，稍后会自动保存。</p>' : ''}
                <ol class="selftest-rows">${rows}</ol>
                <footer class="selftest-foot">
                    <button type="button" class="selftest-btn selftest-btn--ghost" data-selftest-action="export">导出这份卷子</button>
                    <span class="selftest-foot__spacer"></span>
                    ${hasWrong ? '<button type="button" class="selftest-btn" data-selftest-action="retry">错题再练</button>' : ''}
                    <button type="button" class="selftest-btn selftest-btn--primary" data-selftest-action="close">完成</button>
                </footer>
            </div>`;
    }

    function renderNotice({ title, detail, actions = [], art = '' }) {
        mode = 'notice';
        ensureOverlay().innerHTML = `
            <div class="selftest-panel selftest-panel--small">
                ${art ? `<div class="selftest-notice-art">${unicoArtHtml(art, 'sm')}</div>` : ''}
                <header class="selftest-head"><div>
                    <h2 id="selftestTitle" class="selftest-title">${escapeHtml(title)}</h2>
                    ${detail ? `<p class="selftest-sub">${escapeHtml(detail)}</p>` : ''}
                </div></header>
                <footer class="selftest-foot">
                    <span class="selftest-foot__spacer"></span>
                    ${actions.map((a) => `<button type="button" class="selftest-btn${a.primary ? ' selftest-btn--primary' : ''}" data-selftest-action="${a.id}">${escapeHtml(a.label)}</button>`).join('')}
                    <button type="button" class="selftest-btn" data-selftest-action="close">关闭</button>
                </footer>
            </div>`;
        focusFirst('[data-selftest-action]');
    }

    function showPaper(nextPaper) {
        paper = nextPaper;
        answers = { ...(nextPaper.answers || {}) };
        const firstOpen = (paper.items || []).findIndex((item) => !answers[item.itemId]?.confidence);
        index = firstOpen >= 0 ? firstOpen : 0;
        mode = 'test';
        confirmSubmit = false;
        confirmLeave = false;
        submitting = false;
        setExamActive(true);
        renderTest();
        startTimer();
        focusFirst('[data-selftest-confidence]');
    }

    function showResult(gradedPaper, deferred = false) {
        stopTimer();
        paper = gradedPaper;
        mode = 'result';
        saveDeferred = deferred === true;
        setExamActive(false);
        renderResult();
        focusFirst('[data-selftest-action="close"]');
    }

    // ---- actions -----------------------------------------------------------------

    let pendingRequest = null;

    async function open({ subject = '', args = '', allSubjects = false } = {}) {
        if (mode === 'test' && paper) {
            ensureOverlay();
            return;
        }
        const parsed = parseExamArgs(args);
        pendingRequest = { subject, args, parsed };
        let res;
        try {
            res = await call('dshCreateSelfTest', {
                subject,
                scope: parsed.scope,
                count: parsed.count,
                minutes: parsed.minutes,
                ...(parsed.untimed ? { untimed: true } : {}),
                allSubjects,
            });
        } catch (error) {
            toast(error.message || '这次没能出卷，请稍后再试。', 'error');
            return;
        }
        if (res.expired?.paper) {
            toast('上次的自测时间到了，已经按保存的答案交卷。', 'info');
        }
        if (res.isEmpty) {
            if (res.reason === 'scope-miss' && !allSubjects) {
                renderNotice({
                    title: `没有找到和「${res.scope || parsed.scope}」有关的复习卡`,
                    detail: '可以换个说法，或者在所有学科的卡里找。',
                    actions: [{ id: 'all-subjects', label: '在所有学科里找', primary: true }],
                    art: 'search',
                });
                return;
            }
            renderNotice({
                title: res.reason === 'scope-miss' ? '所有学科里也没有找到' : '还没有可以考的复习卡',
                detail: res.reason === 'scope-miss'
                    ? '去掉范围再试一次，或者先在对话里学一学这一块。'
                    : '先做一次前测，或者在对话里把学到的东西记成复习卡，再来闭卷自测。',
                art: res.reason === 'scope-miss' ? 'search' : 'exam',
            });
            return;
        }
        if (res.resumed) toast('接着做上次没交的卷子。', 'info');
        showPaper(res.paper);
    }

    async function submit(reason = 'submit') {
        if (!paper || mode !== 'test' || submitting) return;
        submitting = true;
        stopTimer();
        windowObj.clearTimeout(saveTimer);
        saveTimer = null;
        try {
            const res = await call('dshSubmitSelfTest', { examId: paper.id, answers, reason });
            if (res.abandoned) {
                toast('这份卷子已经退出，不能再交了。', 'info');
                close();
                return;
            }
            if (reason === 'timeout') toast('时间到，已经自动交卷。', 'info');
            showResult(res.paper, res.saveDeferred);
        } catch (error) {
            submitting = false;
            toast(error.message || '交卷没有成功，请再点一次。', 'error');
            if (mode === 'test') {
                renderTest();
                if (remainingMs() > 0) startTimer();
            }
        }
    }

    async function leave() {
        if (!paper) return close();
        try {
            await call('dshAbandonSelfTest', { examId: paper.id });
        } catch (_error) {
            // Leaving still closes the overlay.
        }
        toast('已退出这次自测，不计分。', 'info');
        close();
    }

    async function override(itemId, correct) {
        try {
            const res = await call('dshOverrideSelfTest', { examId: paper.id, itemId, correct });
            showResult(res.paper, saveDeferred || res.saveDeferred);
        } catch (error) {
            toast(error.message || '没有改成功，请再试一次。', 'error');
        }
    }

    function setAnswer(patch) {
        const item = paper.items[index];
        answers = { ...answers, [item.itemId]: { ...(answers[item.itemId] || {}), ...patch } };
        confirmSubmit = false;
        scheduleSave();
    }

    function go(step) {
        const next = index + step;
        if (next < 0 || next >= paper.items.length) return;
        index = next;
        confirmSubmit = false;
        confirmLeave = false;
        renderTest();
        focusFirst('[data-selftest-confidence]');
    }

    function onInput(event) {
        if (mode !== 'test' || !event.target?.matches?.('[data-selftest-recall]')) return;
        const item = paper.items[index];
        answers = { ...answers, [item.itemId]: { ...(answers[item.itemId] || {}), text: event.target.value } };
        scheduleSave();
        const sub = overlay?.querySelector('.selftest-sub');
        if (sub) sub.textContent = `第 ${index + 1} / ${paper.items.length} 题 · 已答 ${answeredCount(paper, answers)} 道`;
    }

    function onClick(event) {
        const target = event.target?.closest?.('button');
        if (!target || target.disabled) return;
        const confidence = target.getAttribute('data-selftest-confidence');
        if (confidence && mode === 'test') {
            setAnswer({ confidence });
            renderTest();
            focusFirst(paper.items[index].type === 'choice' ? '[data-selftest-option]' : '[data-selftest-recall]');
            return;
        }
        const option = target.getAttribute('data-selftest-option');
        if (option !== null && mode === 'test') {
            setAnswer({ selectedIndex: Number(option) });
            renderTest();
            focusFirst(`[data-selftest-option="${option}"]`);
            return;
        }
        const overrideId = target.getAttribute('data-selftest-override');
        if (overrideId) {
            void override(overrideId, target.getAttribute('data-correct') === 'true');
            return;
        }
        switch (target.getAttribute('data-selftest-action')) {
            case 'prev': go(-1); break;
            case 'next': go(1); break;
            case 'submit':
                if (!confirmSubmit) {
                    confirmSubmit = true;
                    renderTest();
                    focusFirst('[data-selftest-action="submit"]');
                } else {
                    void submit('submit');
                }
                break;
            case 'leave':
                if (!confirmLeave) {
                    confirmLeave = true;
                    renderTest();
                    focusFirst('[data-selftest-action="leave"]');
                } else {
                    void leave();
                }
                break;
            case 'export': {
                const day = new Date().toISOString().slice(0, 10);
                const saved = downloadText(`闭卷自测-${day}.md`, buildSelfTestMarkdown(paper));
                toast(saved ? '已导出这份卷子。' : '导出没有成功。', saved ? 'success' : 'error');
                break;
            }
            case 'retry': {
                const text = buildRetryRequest(paper);
                close();
                if (text) {
                    fillComposer(text);
                    toast('错题已填进对话框，按 Enter 开始重练。', 'info');
                }
                break;
            }
            case 'all-subjects':
                void open({ ...(pendingRequest || {}), allSubjects: true });
                break;
            case 'close':
                close();
                break;
            default:
                break;
        }
    }

    function onKeydown(event) {
        if (!overlay) return;
        if (event.key === 'Escape') {
            event.preventDefault();
            if (mode === 'test') {
                confirmLeave = true;
                renderTest();
                focusFirst('[data-selftest-action="leave"]');
            } else {
                close();
            }
            return;
        }
        if (mode !== 'test' || isTypingTarget(event.target) || event.ctrlKey || event.metaKey || event.altKey) return;
        const item = paper.items[index];
        if (event.key === 'ArrowLeft') { event.preventDefault(); go(-1); return; }
        if (event.key === 'ArrowRight') { event.preventDefault(); go(1); return; }
        const optionIndex = OPTION_KEYS.indexOf(event.key);
        if (optionIndex >= 0 && item.type === 'choice' && optionIndex < (item.options || []).length) {
            event.preventDefault();
            if (!answers[item.itemId]?.confidence) {
                toast('先选一下有没有把握，再作答。', 'info');
                return;
            }
            setAnswer({ selectedIndex: optionIndex });
            renderTest();
            focusFirst(`[data-selftest-option="${optionIndex}"]`);
        }
    }

    function bind() {
        documentObj.addEventListener('unistudy:open-selftest', (event) => {
            void open(event.detail || {});
        });
    }

    return {
        bind,
        open,
        close,
        submit,
        isOpen: () => mode !== 'closed',
    };
}
