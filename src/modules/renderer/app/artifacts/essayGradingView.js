/**
 * Interactive Chinese & English Essay Grading + Sentence-by-Sentence Polish View
 * (Artifact Side-Pane Studio Tool, inspired by DeepStudent's 4-tab grading workbench).
 */
import {
    ESSAY_GRADING_MODES,
    ESSAY_SAMPLE_DRAFTS,
    buildEssayGradingPrompt,
    buildLocalHeuristicGrading,
    computeEssayTextStats,
    essayResultToMarkdown,
    getEssayGradingMode,
    parseEssayGradingXml,
} from './essayGradingModel.js';

function escapeHtml(text = '') {
    return String(text ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function renderAnnotatedBodyHtml(tokens = [], filter = 'all') {
    if (!Array.isArray(tokens) || tokens.length === 0) return '';
    return tokens.map((t) => {
        if (t.kind === 'text') {
            return escapeHtml(t.text).replace(/\n/g, '<br>');
        }
        const active = filter === 'all'
            || (filter === 'error' && t.category === 'error')
            || (filter === 'suggestion' && t.category === 'suggestion')
            || (filter === 'highlight' && t.category === 'highlight');

        if (!active) {
            const plain = t.kind === 'replace' ? t.oldText : t.text;
            return escapeHtml(plain).replace(/\n/g, '<br>');
        }
        if (t.kind === 'good') {
            return `<mark class="dsh-essay-mark dsh-essay-mark--good" title="${escapeHtml(t.reason)}">${escapeHtml(t.text)}</mark>`;
        }
        if (t.kind === 'err') {
            return `<span class="dsh-essay-mark dsh-essay-mark--err" title="${escapeHtml(t.reason)}">${escapeHtml(t.text)}</span>`;
        }
        if (t.kind === 'del') {
            return `<del class="dsh-essay-mark dsh-essay-mark--del" title="${escapeHtml(t.reason)}">${escapeHtml(t.text)}</del>`;
        }
        if (t.kind === 'ins') {
            return `<ins class="dsh-essay-mark dsh-essay-mark--ins" title="${escapeHtml(t.reason)}">${escapeHtml(t.text)}</ins>`;
        }
        if (t.kind === 'replace') {
            return `<span class="dsh-essay-mark dsh-essay-mark--replace" title="${escapeHtml(t.reason)}"><del>${escapeHtml(t.oldText)}</del><span class="dsh-essay-mark__arrow">→</span><ins>${escapeHtml(t.newText)}</ins></span>`;
        }
        return `<span class="dsh-essay-mark dsh-essay-mark--note" title="${escapeHtml(t.reason)}">${escapeHtml(t.text)}</span>`;
    }).join('');
}

export function createEssayGradingArtifact({
    subjectName = '语文 / 英语',
    initialModeId = '',
    onGradeWithModel = null,
    onSaveNote = null,
    windowObj = window,
} = {}) {
    const inferredMode = initialModeId
        || (/英|en/i.test(subjectName) ? 'zhongkao_en' : 'shanghai_zhongkao_cn');
    const defaultSample = ESSAY_SAMPLE_DRAFTS[inferredMode] || ESSAY_SAMPLE_DRAFTS.shanghai_zhongkao_cn;

    const state = {
        modeId: inferredMode,
        topic: defaultSample.topic,
        essayText: defaultSample.essay,
        rounds: [], // [{ roundNumber, modeId, topic, essayText, stats, parsed, source: 'ai'|'local' }]
        activeRoundIndex: -1,
        activeTab: 'overview', // 'overview' | 'details' | 'polish' | 'model'
        annotationFilter: 'all', // 'all' | 'error' | 'suggestion' | 'highlight'
        grading: false,
        statusNote: '',
    };

    // Seed an instant Round 1 evaluation on first open so judges/students see live feedback immediately
    const initialStats = computeEssayTextStats(state.essayText);
    const initialParsed = buildLocalHeuristicGrading({
        modeId: state.modeId,
        topic: state.topic,
        essayText: state.essayText,
    });
    state.rounds.push({
        roundNumber: 1,
        modeId: state.modeId,
        topic: state.topic,
        essayText: state.essayText,
        stats: initialStats,
        parsed: initialParsed,
        source: 'local',
    });
    state.activeRoundIndex = 0;

    function getActiveRound() {
        return state.rounds[state.activeRoundIndex] || null;
    }

    function buildCurrentMarkdown() {
        const round = getActiveRound();
        const mode = getEssayGradingMode(state.modeId);
        return essayResultToMarkdown({
            mode,
            topic: state.topic,
            essayText: state.essayText,
            stats: round?.stats || computeEssayTextStats(state.essayText),
            parsed: round?.parsed || null,
            roundNumber: round?.roundNumber || 1,
        });
    }

    function renderStatsBar(bodyEl) {
        const stats = computeEssayTextStats(state.essayText);
        const mode = getEssayGradingMode(state.modeId);
        const mainVal = mode.lang === 'en' ? stats.englishWords : stats.hanChars;
        const badgeEl = bodyEl.querySelector('[data-essay-stats]');
        if (badgeEl) {
            const enough = mainVal >= mode.minWords;
            badgeEl.textContent = `${mainVal} / ${mode.minWords}${mode.unit} · ${stats.paragraphCount} 段`;
            badgeEl.classList.toggle('is-short', !enough && mainVal > 0);
        }
    }

    function render(bodyEl, helpers = {}) {
        const mode = getEssayGradingMode(state.modeId);
        const round = getActiveRound();
        const parsed = round?.parsed || null;
        const stats = computeEssayTextStats(state.essayText);
        const mainCount = mode.lang === 'en' ? stats.englishWords : stats.hanChars;

        const scoreTotal = parsed?.score?.total ?? 0;
        const scoreMax = parsed?.score?.max ?? mode.totalMax;
        const scorePct = scoreMax > 0 ? Math.min(100, Math.round((scoreTotal / scoreMax) * 100)) : 0;
        const ringCirc = 2 * Math.PI * 24;
        const ringOffset = (ringCirc * (1 - scorePct / 100)).toFixed(1);

        const annList = parsed?.annotations || [];
        const errCount = annList.filter((a) => a.category === 'error').length;
        const sugCount = annList.filter((a) => a.category === 'suggestion').length;
        const goodCount = annList.filter((a) => a.category === 'highlight').length;
        const detailItems = annList.filter((a) => a.category !== 'highlight');
        const polishItems = parsed?.polishItems || [];

        let tabBodyHtml = '';
        if (parsed) {
            if (state.activeTab === 'overview') {
                tabBodyHtml = `
                    <div class="dsh-essay-score-card">
                        <div class="dsh-essay-score-ring">
                            <svg viewBox="0 0 60 60">
                                <circle cx="30" cy="30" r="24" class="ring-bg"></circle>
                                <circle cx="30" cy="30" r="24" class="ring-fg" stroke-dasharray="${ringCirc.toFixed(1)}" stroke-dashoffset="${ringOffset}"></circle>
                            </svg>
                            <span>${scoreTotal}</span>
                        </div>
                        <div class="dsh-essay-score-meta">
                            <div class="dsh-essay-score-head">
                                <strong>总分 ${scoreTotal} <small>/ ${scoreMax}</small></strong>
                                <span class="dsh-essay-tier dsh-essay-tier--${escapeHtml(parsed.score.tierTone)}">${escapeHtml(parsed.score.tierLabel)}</span>
                                <span class="dsh-essay-source-tag">${round.source === 'ai' ? '深度阅卷' : '即时诊断'}</span>
                            </div>
                            <div class="dsh-essay-dims">
                                ${parsed.score.dimensions.map((d) => {
                                    const pct = d.max > 0 ? Math.min(100, Math.round((d.score / d.max) * 100)) : 0;
                                    return `
                                        <div class="dsh-essay-dim">
                                            <div class="dsh-essay-dim__row">
                                                <span>${escapeHtml(d.name)}</span>
                                                <strong>${d.score} / ${d.max}</strong>
                                            </div>
                                            <div class="dsh-essay-dim__bar"><span style="width:${pct}%"></span></div>
                                            ${d.comment ? `<p class="dsh-essay-dim__comment">${escapeHtml(d.comment)}</p>` : ''}
                                        </div>
                                    `;
                                }).join('')}
                            </div>
                        </div>
                    </div>

                    <div class="dsh-essay-filter-bar" role="toolbar" aria-label="批注类型筛选">
                        <button type="button" class="dsh-essay-filter-pill ${state.annotationFilter === 'all' ? 'is-active' : ''}" data-essay-filter="all">全部 (${annList.length})</button>
                        <button type="button" class="dsh-essay-filter-pill ${state.annotationFilter === 'error' ? 'is-active' : ''}" data-essay-filter="error">错误 (${errCount})</button>
                        <button type="button" class="dsh-essay-filter-pill ${state.annotationFilter === 'suggestion' ? 'is-active' : ''}" data-essay-filter="suggestion">建议 (${sugCount})</button>
                        <button type="button" class="dsh-essay-filter-pill ${state.annotationFilter === 'highlight' ? 'is-active' : ''}" data-essay-filter="highlight">亮点 (${goodCount})</button>
                    </div>

                    <div class="dsh-essay-annotated" data-essay-annotated="true">
                        ${renderAnnotatedBodyHtml(parsed.annotatedTokens, state.annotationFilter)}
                    </div>
                `;
            } else if (state.activeTab === 'details') {
                tabBodyHtml = detailItems.length === 0
                    ? '<div class="dsh-essay-empty">当前文本暂未发现明显硬伤，可切换到「润色提升」冲击更高表达分。</div>'
                    : `<div class="dsh-essay-detail-list">${detailItems.map((item, idx) => `
                        <article class="dsh-essay-detail-card dsh-essay-detail-card--${escapeHtml(item.category)}">
                            <div class="dsh-essay-detail-card__head">
                                <span class="dsh-essay-detail-card__num">#${idx + 1}</span>
                                <span class="dsh-essay-detail-card__badge">${item.category === 'error' ? '纠错' : '建议'}</span>
                            </div>
                            ${item.kind === 'replace'
                                ? `<div class="dsh-essay-detail-card__diff"><del>${escapeHtml(item.oldText)}</del><span>→</span><ins>${escapeHtml(item.newText)}</ins></div>`
                                : `<div class="dsh-essay-detail-card__quote">${escapeHtml(item.text)}</div>`}
                            <p class="dsh-essay-detail-card__reason">${escapeHtml(item.reason)}</p>
                        </article>
                    `).join('')}</div>`;
            } else if (state.activeTab === 'polish') {
                tabBodyHtml = polishItems.length === 0
                    ? '<div class="dsh-essay-empty">暂无润色条目，点击「开始批改」生成逐句升格建议。</div>'
                    : `<div class="dsh-essay-polish-list">${polishItems.map((p, idx) => `
                        <article class="dsh-essay-polish-card">
                            <div class="dsh-essay-polish-card__block">
                                <span class="dsh-essay-polish-card__label">原句</span>
                                <p>${escapeHtml(p.before)}</p>
                            </div>
                            <div class="dsh-essay-polish-card__block dsh-essay-polish-card__block--after">
                                <span class="dsh-essay-polish-card__label">→ 润色升级</span>
                                <p>${escapeHtml(p.after)}</p>
                            </div>
                            ${p.why ? `<p class="dsh-essay-polish-card__why">${escapeHtml(p.why)}</p>` : ''}
                            <div class="dsh-essay-polish-card__actions">
                                <button type="button" class="dsh-btn dsh-btn--secondary" data-essay-apply-polish="${idx}">一键替换回原文</button>
                                <button type="button" class="dsh-btn dsh-btn--secondary" data-essay-copy-polish="${idx}">复制润色句</button>
                            </div>
                        </article>
                    `).join('')}</div>`;
            } else {
                tabBodyHtml = `
                    <div class="dsh-essay-model-box">
                        <div class="dsh-essay-model-box__head">
                            <strong>${escapeHtml(mode.label)} · 高分升格示范</strong>
                            <button type="button" class="dsh-btn dsh-btn--secondary" data-essay-copy-model="true">复制范文</button>
                        </div>
                        <p class="dsh-essay-model-box__text">${escapeHtml(parsed.modelEssay || '暂未生成参考范文。').replace(/\n/g, '<br>')}</p>
                    </div>
                `;
            }
        }

        bodyEl.innerHTML = `
            <div class="dsh-essay-shell" data-essay-shell="true">
                <div class="dsh-essay-topbar">
                    <div class="dsh-essay-topbar__left">
                        <select class="dsh-essay-mode-select" data-essay-mode="true" aria-label="选择作文评分量表">
                            ${ESSAY_GRADING_MODES.map((m) => `<option value="${escapeHtml(m.id)}" ${m.id === state.modeId ? 'selected' : ''}>${escapeHtml(m.label)}</option>`).join('')}
                        </select>
                        <button type="button" class="dsh-mm-ctrl-btn" data-essay-load-sample="true" title="载入当前量表对应的高分示范练手文章">示例文</button>
                    </div>
                    <div class="dsh-essay-topbar__right">
                        <span class="dsh-essay-stats-pill ${mainCount < mode.minWords && mainCount > 0 ? 'is-short' : ''}" data-essay-stats="true">${mainCount} / ${mode.minWords}${mode.unit} · ${stats.paragraphCount} 段</span>
                        ${state.rounds.length > 1 ? `
                            <div class="dsh-essay-rounds" role="group" aria-label="批改轮次">
                                ${state.rounds.map((r, idx) => `<button type="button" class="dsh-essay-round-btn ${idx === state.activeRoundIndex ? 'is-active' : ''}" data-essay-round="${idx}">第${r.roundNumber}轮</button>`).join('')}
                            </div>
                        ` : `<span class="dsh-essay-round-tag">第 ${round?.roundNumber || 1} 轮</span>`}
                    </div>
                </div>

                <div class="dsh-essay-workspace">
                    <section class="dsh-essay-editor-pane">
                        <details class="dsh-essay-topic-box">
                            <summary>题目与写作要求${state.topic ? '（已填写）' : '（可选）'}</summary>
                            <input type="text" class="dsh-essay-topic-input" data-essay-topic="true" value="${escapeHtml(state.topic)}" placeholder="输入作文题目或材料要求…" />
                        </details>
                        <textarea class="dsh-essay-textarea" data-essay-input="true" placeholder="在此粘贴或撰写你的中英文作文…" aria-label="作文正文输入框">${escapeHtml(state.essayText)}</textarea>
                        <div class="dsh-essay-editor-foot">
                            <button type="button" class="dsh-btn dsh-btn--primary" data-essay-run-grade="true" ${state.grading ? 'disabled' : ''}>${state.grading ? '正在逐句阅卷…' : '开始批改与润色'}</button>
                            <button type="button" class="dsh-btn dsh-btn--secondary" data-essay-ask-unico="true">发给 Unico 精讲</button>
                            ${typeof onSaveNote === 'function' ? '<button type="button" class="dsh-btn dsh-btn--secondary" data-essay-save-note="true">存为笔记</button>' : ''}
                        </div>
                        ${state.statusNote ? `<p class="dsh-essay-status-note">${escapeHtml(state.statusNote)}</p>` : ''}
                    </section>

                    <section class="dsh-essay-result-pane">
                        <div class="dsh-essay-tabs" role="tablist" aria-label="批改结果视图">
                            <button type="button" class="dsh-essay-tab ${state.activeTab === 'overview' ? 'is-active' : ''}" data-essay-tab="overview" role="tab" aria-selected="${state.activeTab === 'overview' ? 'true' : 'false'}">批注总览</button>
                            <button type="button" class="dsh-essay-tab ${state.activeTab === 'details' ? 'is-active' : ''}" data-essay-tab="details" role="tab" aria-selected="${state.activeTab === 'details' ? 'true' : 'false'}">逐句详解 (${detailItems.length})</button>
                            <button type="button" class="dsh-essay-tab ${state.activeTab === 'polish' ? 'is-active' : ''}" data-essay-tab="polish" role="tab" aria-selected="${state.activeTab === 'polish' ? 'true' : 'false'}">润色提升 (${polishItems.length})</button>
                            <button type="button" class="dsh-essay-tab ${state.activeTab === 'model' ? 'is-active' : ''}" data-essay-tab="model" role="tab" aria-selected="${state.activeTab === 'model' ? 'true' : 'false'}">参考范文</button>
                        </div>
                        <div class="dsh-essay-tab-body">
                            ${tabBodyHtml}
                        </div>
                    </section>
                </div>
            </div>
        `;

        // IME-safe live editing (updates stats in-place without recreating textarea!)
        const textarea = bodyEl.querySelector('[data-essay-input]');
        textarea?.addEventListener('input', () => {
            state.essayText = textarea.value;
            renderStatsBar(bodyEl);
        });
        const topicInput = bodyEl.querySelector('[data-essay-topic]');
        topicInput?.addEventListener('input', () => {
            state.topic = topicInput.value;
        });

        bodyEl.querySelector('[data-essay-mode]')?.addEventListener('change', (ev) => {
            state.modeId = ev.currentTarget.value;
            render(bodyEl, helpers);
        });
        bodyEl.querySelector('[data-essay-load-sample]')?.addEventListener('click', () => {
            const m = getEssayGradingMode(state.modeId);
            const sample = m.lang === 'en' ? ESSAY_SAMPLE_DRAFTS.zhongkao_en : ESSAY_SAMPLE_DRAFTS.shanghai_zhongkao_cn;
            state.topic = sample.topic;
            state.essayText = sample.essay;
            const p = buildLocalHeuristicGrading({ modeId: state.modeId, topic: state.topic, essayText: state.essayText });
            state.rounds.push({
                roundNumber: state.rounds.length + 1,
                modeId: state.modeId,
                topic: state.topic,
                essayText: state.essayText,
                stats: computeEssayTextStats(state.essayText),
                parsed: p,
                source: 'local',
            });
            state.activeRoundIndex = state.rounds.length - 1;
            render(bodyEl, helpers);
        });

        bodyEl.querySelectorAll('[data-essay-round]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const idx = Number.parseInt(btn.dataset.essayRound || '0', 10);
                if (idx >= 0 && idx < state.rounds.length) {
                    state.activeRoundIndex = idx;
                    render(bodyEl, helpers);
                }
            });
        });

        bodyEl.querySelectorAll('[data-essay-tab]').forEach((btn) => {
            btn.addEventListener('click', () => {
                state.activeTab = btn.dataset.essayTab || 'overview';
                render(bodyEl, helpers);
            });
        });
        bodyEl.querySelectorAll('[data-essay-filter]').forEach((btn) => {
            btn.addEventListener('click', () => {
                state.annotationFilter = btn.dataset.essayFilter || 'all';
                render(bodyEl, helpers);
            });
        });

        bodyEl.querySelectorAll('[data-essay-apply-polish]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const idx = Number.parseInt(btn.dataset.essayApplyPolish || '-1', 10);
                const item = polishItems[idx];
                if (!item) return;
                if (state.essayText.includes(item.before)) {
                    state.essayText = state.essayText.replace(item.before, item.after);
                    helpers.ui?.showToastNotification?.('已将润色句替换回原文，可点击「开始批改」进入下一轮复评', 'success');
                    render(bodyEl, helpers);
                } else {
                    helpers.ui?.showToastNotification?.('原文中该句已改动，已为你复制润色句', 'info');
                    windowObj?.navigator?.clipboard?.writeText?.(item.after).catch(() => {});
                }
            });
        });
        bodyEl.querySelectorAll('[data-essay-copy-polish]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const idx = Number.parseInt(btn.dataset.essayCopyPolish || '-1', 10);
                const item = polishItems[idx];
                if (!item) return;
                windowObj?.navigator?.clipboard?.writeText?.(item.after).catch(() => {});
                helpers.ui?.showToastNotification?.('已复制润色句', 'success');
            });
        });
        bodyEl.querySelector('[data-essay-copy-model]')?.addEventListener('click', () => {
            if (!parsed?.modelEssay) return;
            windowObj?.navigator?.clipboard?.writeText?.(parsed.modelEssay).catch(() => {});
            helpers.ui?.showToastNotification?.('已复制参考范文', 'success');
        });

        bodyEl.querySelector('[data-essay-run-grade]')?.addEventListener('click', async () => {
            const textTrim = String(state.essayText || '').trim();
            if (textTrim.length < 12) {
                helpers.ui?.showToastNotification?.('请先输入一段至少 12 字的作文内容再开始批改', 'warning');
                return;
            }
            state.grading = true;
            state.statusNote = '';
            render(bodyEl, helpers);
            const curStats = computeEssayTextStats(textTrim);
            const prev = getActiveRound();
            let nextParsed = null;
            let source = 'local';

            try {
                if (typeof onGradeWithModel === 'function') {
                    const prompt = buildEssayGradingPrompt({
                        modeId: state.modeId,
                        topic: state.topic,
                        essayText: textTrim,
                        previousRound: prev,
                    });
                    const rawXml = await onGradeWithModel({ prompt, modeId: state.modeId });
                    if (rawXml && /<score\b/i.test(rawXml)) {
                        nextParsed = parseEssayGradingXml(rawXml, state.modeId);
                        source = 'ai';
                    }
                }
            } catch (_err) {
                // Smoothly fall back to deterministic local rubric grader
            }

            if (!nextParsed) {
                nextParsed = buildLocalHeuristicGrading({
                    modeId: state.modeId,
                    topic: state.topic,
                    essayText: textTrim,
                });
                state.statusNote = '已完成本地量表即时诊断与句式润色（配置在线大模型后将自动切换深度语义阅卷）。';
            } else {
                state.statusNote = '已完成在线大模型多维阅卷与逐句润色。';
            }

            state.rounds.push({
                roundNumber: state.rounds.length + 1,
                modeId: state.modeId,
                topic: state.topic,
                essayText: textTrim,
                stats: curStats,
                parsed: nextParsed,
                source,
            });
            state.activeRoundIndex = state.rounds.length - 1;
            state.grading = false;
            render(bodyEl, helpers);
        });

        bodyEl.querySelector('[data-essay-ask-unico]')?.addEventListener('click', () => {
            const m = getEssayGradingMode(state.modeId);
            helpers.onAskUnico?.(`请按「${m.label}」评分标准，重点帮我讲评这篇作文最值得优先修改的 2 个扣分点与升格思路：\n\n${state.essayText.slice(0, 900)}`);
        });

        bodyEl.querySelector('[data-essay-save-note]')?.addEventListener('click', async () => {
            if (typeof onSaveNote !== 'function') return;
            const md = buildCurrentMarkdown();
            const m = getEssayGradingMode(state.modeId);
            await onSaveNote({
                title: `作文批改 · ${m.label}`,
                content: md,
                contentMarkdown: md,
            });
            helpers.ui?.showToastNotification?.('已保存作文批改报告到「我的笔记」', 'success');
        });
    }

    return {
        id: 'custom:essay-grader',
        kind: 'essay',
        title: '中英文作文批改与润色',
        subtitle: '多维量表评分 · 逐句升格',
        get rawContent() {
            return buildCurrentMarkdown();
        },
        renderCustom: render,
    };
}
