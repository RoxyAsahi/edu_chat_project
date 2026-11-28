/**
 * Interactive Feynman Teach-Back Coach View ("费曼自述检验").
 * Mounts inside `#v3ArtifactCanvas` with:
 * - Zero-jank in-place concept pillar coverage meter (preserves Chinese Pinyin IME composition!)
 * - Automatic per-session `localStorage` draft persistence
 * - Toggleable hint pills + click-to-scaffold uncovered pillars
 * - `Ctrl+Enter` fast submit to Unico + 1-click weak-pillar FSRS card creation
 */
import {
    buildFeynmanCritiquePrompt,
    buildFeynmanSession,
    feynmanSessionToMarkdown,
    scoreFeynmanExplanation,
} from './feynmanCoachModel.js';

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
    windowObj = window,
} = {}) {
    const session = buildFeynmanSession({
        subjectName,
        topicTitle,
        chatHistory,
        topicNotes,
    });

    const storageKey = `unistudy.feynman.draft.${session.id}`;
    const storage = windowObj?.localStorage;
    const state = {
        draft: readDraft(storageKey, storage),
        showHints: true,
    };

    const artifact = {
        id: `custom:feynman:${session.id}`,
        kind: 'feynman',
        title: session.title,
        subtitle: `费曼学习法 · ${session.pillars.length} 项核心概念覆盖检验`,
        get rawContent() {
            return feynmanSessionToMarkdown(session, state.draft);
        },
        render(bodyEl, helpers = {}) {
            bodyEl.innerHTML = `
                <div class="dsh-feynman-shell">
                    <header class="dsh-feynman-hero">
                        <div class="dsh-feynman-hero__top">
                            <span class="dsh-feynman-badge">费曼自述检验</span>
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
                            <button type="button" class="dsh-btn dsh-btn--secondary" data-feynman-fsrs="true" disabled>薄弱点存为 FSRS 闪卡 (0)</button>
                            <button type="button" class="dsh-btn dsh-btn--secondary" data-feynman-clear="true" disabled>清空重写</button>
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
                    fsrsBtn.textContent = `薄弱点存为 FSRS 闪卡 (${evaluation.missingPillars.length})`;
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
                helpers.ui?.showToastNotification?.(`已将 ${latestEval.missingPillars.length} 个未覆盖要点存入 FSRS 复习队列`, 'success');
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

            updateMeterDom();
        },
    };

    return artifact;
}
