/**
 * Interactive Feynman Teach-Back Coach View ("费曼自述检验").
 * Mounts inside `#v3ArtifactCanvas` with:
 * - Zero-jank in-place concept pillar coverage meter (preserves Chinese Pinyin IME composition!)
 * - Automatic per-session `localStorage` draft persistence
 * - Toggleable hint pills + click-to-scaffold uncovered pillars
 * - `Ctrl+Enter` fast submit to Unico + 1-click weak-pillar FSRS card creation
 */
import {
    buildClassmateCritiquePrompt,
    buildClassmateRequest,
    buildFeynmanCritiquePrompt,
    buildFeynmanSession,
    feynmanSessionToMarkdown,
    getClassmateMistakes,
    scoreClassmateCorrection,
    scoreFeynmanExplanation,
} from './feynmanCoachModel.js';
import { unicoArtHtml } from '../dom/unicoArt.js';
import { appendDictatedText, createVoiceDictation, isDictationSupported } from './voiceDictation.js';

function escapeHtml(text) {
    return String(text || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function readDraft(storageKey, storage) {
    try {
        return String(storage?.getItem?.(storageKey) || '');
    } catch (_err) {
        return '';
    }
}

function writeDraft(storageKey, value, storage) {
    try {
        if (!value) {
            storage?.removeItem?.(storageKey);
        } else {
            storage?.setItem?.(storageKey, value);
        }
    } catch (_err) {
        // Non-blocking persistence
    }
}

export function createFeynmanCoachArtifact({
    subjectName = '当前学科',
    topicTitle = '',
    chatHistory = [],
    topicNotes = [],
    generated = null,
    exampleReason = '',
    windowObj = window,
} = {}) {
    const session = buildFeynmanSession({
        subjectName,
        topicTitle,
        chatHistory,
        topicNotes,
        generated,
    });

    const storageKey = `unistudy.feynman.draft.${session.id}`;
    const classmateKey = `unistudy.feynman.classmate.${session.id}`;
    const storage = windowObj?.localStorage;
    const classmateMistakes = getClassmateMistakes(session);
    const state = {
        draft: readDraft(storageKey, storage),
        classmateDraft: readDraft(classmateKey, storage),
        showHints: true,
    };

    let dictation = null;

    const artifact = {
        id: `custom:feynman:${session.id}`,
        kind: 'feynman',
        title: session.title,
        subtitle: `费曼学习法 · ${session.pillars.length} 项核心概念覆盖检验`,
        get rawContent() {
            return feynmanSessionToMarkdown(session, state.draft);
        },
        render(bodyEl, helpers = {}) {
            dictation?.dispose();
            dictation = null;
            const dictationSupported = isDictationSupported(windowObj);
            bodyEl.innerHTML = `
                <div class="dsh-feynman-shell">
                    <header class="dsh-feynman-hero">
                        <div class="dsh-feynman-hero__top">
                            <span class="dsh-feynman-badge">费曼自述检验</span>${session.isExample ? `<span class="dsh-artifact-example-badge" data-artifact-example="true" title="${escapeHtml(exampleReason || '这些要点是通用示例，不是根据你的记录生成的')}">示例</span>` : ''}
                            <span class="dsh-feynman-audience">${escapeHtml(session.audience)}</span>
                        </div>
                        <h3 class="dsh-feynman-hero__title">${escapeHtml(session.title)}</h3>
                        <p class="dsh-feynman-hero__prompt">${escapeHtml(session.prompt)}</p>
                    </header>

                    <section class="dsh-feynman-meter">
                        <div class="dsh-feynman-meter__head">
                            <strong>实时概念覆盖度</strong>
                            <div class="dsh-feynman-meter__head-right">
                                <button type="button" class="v3-artifact-mini-pill" data-feynman-toggle-hints="true" aria-pressed="${state.showHints ? 'true' : 'false'}">${state.showHints ? '隐藏要点提示' : '显示要点提示'}</button>
                                <span class="dsh-feynman-meter__pct" data-feynman-pct="true"></span>
                            </div>
                        </div>
                        <div class="dsh-feynman-meter__track">
                            <div class="dsh-feynman-meter__fill" data-feynman-fill="true" style="width:0%"></div>
                        </div>
                        <p class="dsh-feynman-meter__summary" data-feynman-summary="true"></p>
                        <div class="dsh-feynman-pillars" data-feynman-pillars="true"></div>
                    </section>

                    <section class="dsh-feynman-editor-card">
                        <div class="dsh-feynman-editor__head">
                            <label for="dshFeynmanDraftInput">用你自己的话讲一遍</label>
                            <span class="dsh-feynman-charcount" data-feynman-charcount="true">0 字</span>
                        </div>
                        <textarea
                            id="dshFeynmanDraftInput"
                            class="dsh-feynman-textarea"
                            rows="6"
                            placeholder="试着不看资料，像给同桌讲题一样写下你的解释与例子…（按 Ctrl+Enter 可直接提交给 Unico 点评）"
                        >${escapeHtml(state.draft)}</textarea>
                        <div class="dsh-feynman-actions">
                            <button type="button" class="dsh-btn dsh-btn--primary" data-feynman-submit="true" disabled>提交让 Unico 深度点评 →</button>
                            <button type="button" class="dsh-btn dsh-btn--secondary" data-feynman-fsrs="true" disabled>薄弱点存为复习卡 (0)</button>
                            <button type="button" class="dsh-btn dsh-btn--secondary" data-feynman-clear="true" disabled>清空重写</button>
                            ${dictationSupported ? '<button type="button" class="dsh-btn dsh-btn--secondary dsh-feynman-dictate" data-feynman-dictate="true" aria-pressed="false">语音口述</button>' : ''}
                        </div>
                        ${dictationSupported ? '<p class="dsh-feynman-dictate__status" data-feynman-dictate-status="true" aria-live="polite" hidden></p>' : ''}
                    </section>

                    <section class="dsh-feynman-classmate" data-feynman-classmate="true">
                        <div class="dsh-feynman-editor__head">
                            <strong>AI 同学来讲一遍（里面有错）</strong>
                            ${classmateMistakes.length ? '<span class="dsh-feynman-charcount" data-feynman-classmate-count="true"></span>' : ''}
                        </div>
                        ${classmateMistakes.length ? `
                            <ol class="dsh-feynman-classmate__claims">
                                ${classmateMistakes.map((item) => `<li data-feynman-mistake-id="${escapeHtml(item.id)}"><p>${escapeHtml(item.claim)}</p><small class="dsh-feynman-classmate__fix" hidden>${escapeHtml(item.fix)}</small></li>`).join('')}
                            </ol>
                            <p class="dsh-feynman-meter__summary" data-feynman-classmate-summary="true"></p>
                            <textarea
                                id="dshFeynmanClassmateInput"
                                class="dsh-feynman-textarea dsh-feynman-textarea--short"
                                rows="3"
                                placeholder="指出同学哪句讲错了，并说清楚正确的应该是什么…"
                            >${escapeHtml(state.classmateDraft)}</textarea>
                        ` : `<div class="dsh-feynman-classmate__intro">${unicoArtHtml('classmate', 'sm')}<p class="dsh-feynman-meter__summary">让 Unico 扮演同学讲一遍这个知识点，她会故意混进几个常见错误，你来把它们找出来、讲清楚。</p></div>`}
                        <div class="dsh-feynman-actions">
                            ${classmateMistakes.length ? '<button type="button" class="dsh-btn dsh-btn--primary" data-feynman-classmate-submit="true" disabled>交给 Unico 核对 →</button>' : ''}
                            <button type="button" class="dsh-btn dsh-btn--secondary" data-feynman-classmate-ask="true">${classmateMistakes.length ? '让 Unico 换一种错法' : '请 AI 同学讲一遍 →'}</button>
                        </div>
                    </section>
                </div>
            `;

            const textarea = bodyEl.querySelector('#dshFeynmanDraftInput');
            const pctEl = bodyEl.querySelector('[data-feynman-pct]');
            const fillEl = bodyEl.querySelector('[data-feynman-fill]');
            const summaryEl = bodyEl.querySelector('[data-feynman-summary]');
            const pillarsEl = bodyEl.querySelector('[data-feynman-pillars]');
            const charCountEl = bodyEl.querySelector('[data-feynman-charcount]');
            const submitBtn = bodyEl.querySelector('[data-feynman-submit]');
            const fsrsBtn = bodyEl.querySelector('[data-feynman-fsrs]');
            const clearBtn = bodyEl.querySelector('[data-feynman-clear]');
            const hintsBtn = bodyEl.querySelector('[data-feynman-toggle-hints]');

            function updateMeterDom() {
                const evaluation = scoreFeynmanExplanation(state.draft, session.pillars);
                if (pctEl) {
                    pctEl.className = `dsh-feynman-meter__pct is-${evaluation.level}`;
                    pctEl.textContent = `${evaluation.coveragePct}%（${evaluation.coveredCount}/${evaluation.totalCount} 要点）`;
                }
                if (fillEl) {
                    fillEl.className = `dsh-feynman-meter__fill is-${evaluation.level}`;
                    fillEl.style.width = `${evaluation.coveragePct}%`;
                }
                if (summaryEl) {
                    summaryEl.textContent = evaluation.summary;
                }
                if (charCountEl) {
                    charCountEl.textContent = `${evaluation.charCount} 字`;
                }
                if (submitBtn) {
                    submitBtn.disabled = evaluation.charCount < 8;
                }
                if (fsrsBtn) {
                    fsrsBtn.disabled = evaluation.missingPillars.length === 0;
                    fsrsBtn.textContent = `薄弱点存为复习卡 (${evaluation.missingPillars.length})`;
                }
                if (clearBtn) {
                    clearBtn.disabled = !state.draft;
                }
                if (hintsBtn) {
                    hintsBtn.textContent = state.showHints ? '隐藏要点提示' : '显示要点提示';
                    hintsBtn.setAttribute('aria-pressed', state.showHints ? 'true' : 'false');
                }
                if (pillarsEl) {
                    pillarsEl.innerHTML = evaluation.pillars.map((p) => `
                        <button
                            type="button"
                            class="dsh-feynman-pillar ${p.covered ? 'is-covered' : ''}"
                            data-feynman-pillar-id="${escapeHtml(p.id)}"
                            title="${p.covered ? '已覆盖该要点' : '点击在草稿中插入该要点的引导开头'}"
                        >
                            <span class="dsh-feynman-pillar__dot" aria-hidden="true">${p.covered ? '✓' : '○'}</span>
                            <div class="dsh-feynman-pillar__copy">
                                <strong>${escapeHtml(p.label)}</strong>
                                ${state.showHints ? `<small>${escapeHtml(p.hint)}</small>` : ''}
                            </div>
                        </button>
                    `).join('');
                }
            }

            function submitCritique() {
                const latestEval = scoreFeynmanExplanation(state.draft, session.pillars);
                if (latestEval.charCount < 8) return;
                const prompt = buildFeynmanCritiquePrompt(session, state.draft, latestEval);
                helpers.askUnico?.(prompt);
                helpers.ui?.showToastNotification?.('已将你的费曼自述填入对话框，按 Enter 即可获取 Unico 深度点评', 'success');
            }

            // In-place update on input preserves 100% native Chinese Pinyin IME composition!
            textarea?.addEventListener('input', () => {
                state.draft = textarea.value;
                writeDraft(storageKey, state.draft, storage);
                updateMeterDom();
            });
            textarea?.addEventListener('keydown', (ev) => {
                if ((ev.ctrlKey || ev.metaKey) && ev.key === 'Enter') {
                    ev.preventDefault();
                    submitCritique();
                }
            });

            const dictateBtn = bodyEl.querySelector('[data-feynman-dictate]');
            const dictateStatusEl = bodyEl.querySelector('[data-feynman-dictate-status]');
            function showDictateStatus(message, tone = '') {
                if (!dictateStatusEl) return;
                dictateStatusEl.textContent = message || '';
                dictateStatusEl.hidden = !message;
                dictateStatusEl.className = `dsh-feynman-dictate__status${tone ? ` is-${tone}` : ''}`;
            }
            if (dictateBtn) {
                dictation = createVoiceDictation({
                    windowObj,
                    language: 'zh',
                    getPromptHint: () => session.pillars.map((p) => p.label).join('、'),
                    onText: (spoken) => {
                        state.draft = appendDictatedText(state.draft, spoken);
                        if (textarea) {
                            textarea.value = state.draft;
                        }
                        writeDraft(storageKey, state.draft, storage);
                        updateMeterDom();
                        showDictateStatus('已把口述内容追加到草稿，可以再改一改。', 'success');
                    },
                    onError: (message) => showDictateStatus(message, 'danger'),
                    onState: (next) => {
                        dictateBtn.classList.toggle('is-recording', next === 'recording');
                        dictateBtn.setAttribute('aria-pressed', next === 'recording' ? 'true' : 'false');
                        dictateBtn.disabled = next === 'transcribing';
                        dictateBtn.textContent = next === 'recording' ? '停止并转写' : next === 'transcribing' ? '正在转写…' : '语音口述';
                        if (next === 'recording') showDictateStatus('正在录音，讲完点「停止并转写」（最长 2 分钟）。');
                        if (next === 'transcribing') showDictateStatus('正在把语音转成文字…');
                    },
                });
                dictateBtn.addEventListener('click', () => {
                    dictation?.toggle();
                });
            }

            hintsBtn?.addEventListener('click', () => {
                state.showHints = !state.showHints;
                updateMeterDom();
            });

            pillarsEl?.addEventListener('click', (ev) => {
                const btn = ev.target?.closest?.('[data-feynman-pillar-id]');
                if (!btn || !textarea) return;
                const pillarId = btn.dataset.feynmanPillarId;
                const pillar = session.pillars.find((p) => p.id === pillarId);
                if (!pillar) return;
                const sep = state.draft && !/\n$/.test(state.draft) ? '\n' : '';
                const starter = `关于「${pillar.label}」：`;
                if (!state.draft.includes(starter)) {
                    state.draft = `${state.draft}${sep}${starter}`;
                    textarea.value = state.draft;
                    writeDraft(storageKey, state.draft, storage);
                    updateMeterDom();
                }
                textarea.focus();
                const end = textarea.value.length;
                textarea.setSelectionRange?.(end, end);
            });

            submitBtn?.addEventListener('click', submitCritique);
            fsrsBtn?.addEventListener('click', async () => {
                const latestEval = scoreFeynmanExplanation(state.draft, session.pillars);
                for (const gap of latestEval.missingPillars) {
                    await helpers.syncFsrs?.({
                        id: `feynman-gap:${session.id}:${gap.id}`,
                        title: gap.label,
                        front: `费曼检验薄弱点：请用自己的话解释「${gap.label}」`,
                        back: gap.hint,
                        rating: 1,
                    });
                }
                helpers.ui?.showToastNotification?.(`已将 ${latestEval.missingPillars.length} 个未覆盖要点加入复习计划`, 'success');
            });
            clearBtn?.addEventListener('click', () => {
                state.draft = '';
                writeDraft(storageKey, '', storage);
                if (textarea) {
                    textarea.value = '';
                    textarea.focus();
                }
                updateMeterDom();
            });

            const classmateInput = bodyEl.querySelector('#dshFeynmanClassmateInput');
            const classmateSummaryEl = bodyEl.querySelector('[data-feynman-classmate-summary]');
            const classmateCountEl = bodyEl.querySelector('[data-feynman-classmate-count]');
            const classmateSubmitBtn = bodyEl.querySelector('[data-feynman-classmate-submit]');
            const classmateAskBtn = bodyEl.querySelector('[data-feynman-classmate-ask]');

            function updateClassmateDom() {
                if (!classmateMistakes.length) return;
                const evaluation = scoreClassmateCorrection(state.classmateDraft, classmateMistakes);
                if (classmateSummaryEl) classmateSummaryEl.textContent = evaluation.summary;
                if (classmateCountEl) classmateCountEl.textContent = `已纠正 ${evaluation.foundCount}/${evaluation.totalCount}`;
                if (classmateSubmitBtn) classmateSubmitBtn.disabled = evaluation.charCount < 8;
                for (const item of evaluation.mistakes) {
                    const li = bodyEl.querySelector(`[data-feynman-mistake-id="${item.id}"]`);
                    if (!li) continue;
                    li.classList.toggle('is-found', item.found);
                    const fixEl = li.querySelector('.dsh-feynman-classmate__fix');
                    if (fixEl) fixEl.hidden = !item.found;
                }
            }

            // Same in-place update as the main draft, so Chinese IME composition survives.
            classmateInput?.addEventListener('input', () => {
                state.classmateDraft = classmateInput.value;
                writeDraft(classmateKey, state.classmateDraft, storage);
                updateClassmateDom();
            });
            classmateSubmitBtn?.addEventListener('click', () => {
                const evaluation = scoreClassmateCorrection(state.classmateDraft, classmateMistakes);
                if (evaluation.charCount < 8) return;
                helpers.askUnico?.(buildClassmateCritiquePrompt(session, state.classmateDraft, evaluation));
                // Keep a record of the result; the renderer forwards it to main.
                bodyEl.ownerDocument?.dispatchEvent?.(new CustomEvent('unistudy:learning-event', {
                    detail: {
                        type: 'classmate.reviewed',
                        conceptLabel: String(session.title || '').replace(/\s*·\s*费曼自述检验$/, ''),
                        foundCount: evaluation.foundCount,
                        totalCount: evaluation.totalCount,
                    },
                }));
                helpers.ui?.showToastNotification?.('已把你的纠错填入对话框，确认后发送给 Unico 核对', 'success');
            });
            classmateAskBtn?.addEventListener('click', () => {
                helpers.askUnico?.(buildClassmateRequest(session));
                helpers.ui?.showToastNotification?.('已填入对话框，发送后 Unico 会扮演同学讲一遍', 'success');
            });

            updateMeterDom();
            updateClassmateDom();
        },
    };

    return artifact;
}
