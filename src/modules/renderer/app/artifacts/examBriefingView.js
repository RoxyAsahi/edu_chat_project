/**
 * NotebookLM 2026 "Exam Study Guide & Cheat Sheet" ("考前速查") Interactive View.
 *
 * Upgraded with:
 * - Zero-jank IME-safe live glossary search (updates glossary list in-place without recreating input!)
 * - Persistent `localStorage` trap checklist & Q&A progress
 * - Live exam-readiness progress bar, 1-click "未掌握易错点入 FSRS", and Expand/Collapse All Q&A
 */
import { renderMarkdownToSafeHtml } from '../../safeHtml.js';
import { unicoArtHtml } from '../dom/unicoArt.js';
import {
    buildExamBriefingData,
    examBriefingToMarkdown,
    filterGlossaryTerms,
} from './examBriefingModel.js';

function escapeHtml(text) {
    return String(text || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function renderRich(markdown, getMarkedInstance) {
    const raw = String(markdown || '');
    const mathTokens = [];
    const protectedMd = raw.replace(/\$\$[\s\S]+?\$\$|\$[^$\n]+?\$/g, (match) => {
        const idx = mathTokens.length;
        mathTokens.push(match);
        return `@@UNISTUDY_BRIEF_MATH_${idx}@@`;
    });
    const markedInst = typeof getMarkedInstance === 'function' ? getMarkedInstance() : null;
    const html = markedInst ? renderMarkdownToSafeHtml(protectedMd, markedInst) : `<p>${escapeHtml(protectedMd)}</p>`;
    return html.replace(/@@UNISTUDY_BRIEF_MATH_(\d+)@@/g, (_m, idx) => mathTokens[Number(idx)] || '');
}

function loadBriefingState(key, storage) {
    try {
        const raw = storage?.getItem?.(key);
        if (!raw) return { checkedTraps: [], revealedQa: [] };
        const parsed = JSON.parse(raw);
        return {
            checkedTraps: Array.isArray(parsed?.checkedTraps) ? parsed.checkedTraps : [],
            revealedQa: Array.isArray(parsed?.revealedQa) ? parsed.revealedQa : [],
        };
    } catch (_err) {
        return { checkedTraps: [], revealedQa: [] };
    }
}

function saveBriefingState(key, uiState, storage) {
    try {
        storage?.setItem?.(key, JSON.stringify({
            checkedTraps: Array.from(uiState.checkedTraps),
            revealedQa: Array.from(uiState.revealedQa),
        }));
    } catch (_err) {
        // Non-blocking persistence
    }
}

export function createExamBriefingArtifact({
    subjectName = '当前学科',
    topicTitle = '',
    chatHistory = [],
    topicNotes = [],
    sourceDocs = [],
    generated = null,
    exampleReason = '',
    getMarkedInstance = () => null,
    windowObj = window,
} = {}) {
    const data = buildExamBriefingData({
        subjectName,
        topicTitle,
        chatHistory,
        topicNotes,
        sourceDocs,
        generated,
    });
    const markdownExport = examBriefingToMarkdown(data);
    const storageKey = `unistudy.briefing.state.${data.title}`;
    const storage = windowObj?.localStorage;
    const saved = loadBriefingState(storageKey, storage);

    const uiState = {
        query: '',
        checkedTraps: new Set(saved.checkedTraps),
        revealedQa: new Set(saved.revealedQa),
    };

    function persist() {
        saveBriefingState(storageKey, uiState, storage);
    }

    function renderGlossaryMarkup(filtered) {
        if (filtered.length === 0) {
            return `<div class="dsh-brief-empty dsh-brief-empty--art">${unicoArtHtml('search', 'xs')}<span>没找到相关的术语，清空搜索词或换个词试试。</span></div>`;
        }
        return filtered.map((g) => `
            <article class="dsh-brief-term">
                <div class="dsh-brief-term__head">
                    <strong>${escapeHtml(g.term)}</strong>
                    ${g.tag ? `<span class="dsh-brief-term__tag">${escapeHtml(g.tag)}</span>` : ''}
                </div>
                <div class="dsh-brief-term__def">${renderRich(g.def, getMarkedInstance)}</div>
            </article>
        `).join('');
    }

    function renderBriefing(bodyEl, helpers = {}) {
        const allGlossary = data.glossary || [];
        const allTraps = data.traps || [];
        const allQas = data.shortAnswers || [];
        const filteredGlossary = filterGlossaryTerms(allGlossary, uiState.query);
        const totalTraps = allTraps.length;
        const checkedCount = allTraps.filter((t) => uiState.checkedTraps.has(t.id)).length;
        const remainingTraps = Math.max(0, totalTraps - checkedCount);
        const allQaOpen = allQas.length > 0 && allQas.every((qa) => uiState.revealedQa.has(qa.id));
        const masteryPct = totalTraps > 0 ? Math.round((checkedCount / totalTraps) * 100) : 100;

        bodyEl.innerHTML = `
            <div class="dsh-brief-shell">
                <header class="dsh-brief-hero">
                    <div class="dsh-brief-hero__top">
                        <span class="dsh-brief-badge">考前速查报告</span>${data.isExample ? `<span class="dsh-artifact-example-badge" data-artifact-example="true" title="${escapeHtml(exampleReason || '这是通用示例，不是根据你的记录生成的')}">示例</span>` : ''}
                        <span class="dsh-brief-progress" data-brief-progress="true">避坑掌握 ${checkedCount}/${totalTraps} · 简答自测 ${uiState.revealedQa.size}/${allQas.length}</span>
                    </div>
                    <h3 class="dsh-brief-hero__title">${escapeHtml(data.title)}</h3>
                    <p class="dsh-brief-hero__sub">${escapeHtml(data.subtitle)}</p>
                    ${data.isExample ? `<p class="dsh-artifact-example-hint">${escapeHtml(exampleReason || '这是通用示例。多做几道题、复习几张卡后再打开，内容会按你的错题来写。')}</p>` : ''}
                    <div class="dsh-brief-meter" aria-label="避坑清单掌握进度 ${masteryPct}%">
                        <div class="dsh-brief-meter__fill" data-brief-meter-fill="true" style="width:${masteryPct}%"></div>
                    </div>
                </header>

                <section class="dsh-brief-card">
                    <div class="dsh-brief-section-head">
                        <strong>核心速记要点</strong>
                        <span>考前 60 秒扫盲</span>
                    </div>
                    <ul class="dsh-brief-takeaways">
                        ${(data.takeaways || []).map((item) => `<li>${renderRich(item, getMarkedInstance)}</li>`).join('')}
                    </ul>
                </section>

                <section class="dsh-brief-card">
                    <div class="dsh-brief-section-head">
                        <strong>术语与公式速查 (<span data-brief-glossary-count="true">${filteredGlossary.length}/${allGlossary.length}</span>)</strong>
                        <input type="search" class="dsh-brief-search" data-brief-search="true" value="${escapeHtml(uiState.query)}" placeholder="筛选术语、公式或关键词…" aria-label="筛选术语表" />
                    </div>
                    <div class="dsh-brief-glossary" data-brief-glossary-list="true">
                        ${renderGlossaryMarkup(filteredGlossary)}
                    </div>
                </section>

                <section class="dsh-brief-card">
                    <div class="dsh-brief-section-head">
                        <strong>高频易错避坑清单</strong>
                        <div class="dsh-brief-section-actions">
                            ${remainingTraps > 0 ? `<button type="button" class="v3-artifact-mini-pill" data-brief-traps-fsrs="true" title="把尚未勾选的易错坑一起加入复习计划">未掌握的加入复习 (${remainingTraps})</button>` : '<span class="dsh-brief-all-done">✓ 已全部排雷</span>'}
                        </div>
                    </div>
                    <div class="dsh-brief-traps">
                        ${allTraps.map((trap) => {
                            const done = uiState.checkedTraps.has(trap.id);
                            return `
                                <article class="dsh-brief-trap ${done ? 'is-checked' : ''}">
                                    <label class="dsh-brief-trap__head">
                                        <input type="checkbox" data-brief-trap-id="${escapeHtml(trap.id)}" ${done ? 'checked' : ''} />
                                        <strong>${escapeHtml(trap.title)}</strong>
                                    </label>
                                    <div class="dsh-brief-trap__diff">
                                        <div class="dsh-brief-trap__row is-wrong"><span>易错</span><div>${renderRich(trap.wrong, getMarkedInstance)}</div></div>
                                        <div class="dsh-brief-trap__row is-right"><span>正解</span><div>${renderRich(trap.right, getMarkedInstance)}</div></div>
                                    </div>
                                    <p class="dsh-brief-trap__why">${renderRich(trap.why, getMarkedInstance)}</p>
                                </article>
                            `;
                        }).join('')}
                    </div>
                </section>

                <section class="dsh-brief-card">
                    <div class="dsh-brief-section-head">
                        <strong>主动回忆简答自测</strong>
                        <button type="button" class="v3-artifact-mini-pill" data-brief-qa-toggle-all="true">${allQaOpen ? '全部收起' : '展开全部参考答案'}</button>
                    </div>
                    <div class="dsh-brief-qas">
                        ${allQas.map((qa, idx) => {
                            const open = uiState.revealedQa.has(qa.id);
                            return `
                                <article class="dsh-brief-qa ${open ? 'is-open' : ''}">
                                    <div class="dsh-brief-qa__q">
                                        <span class="dsh-brief-qa__num">Q${idx + 1}</span>
                                        <div class="dsh-brief-qa__qtext">${renderRich(qa.question, getMarkedInstance)}</div>
                                    </div>
                                    <div class="dsh-brief-qa__bar">
                                        <button type="button" class="dsh-btn dsh-btn--secondary" data-brief-qa-toggle="${escapeHtml(qa.id)}">${open ? '收起参考答案' : '展开参考答案'}</button>
                                        <button type="button" class="dsh-brief-qa__ask" data-brief-qa-ask="${idx}">让 Unico 点评我的回答 →</button>
                                    </div>
                                    ${open ? `<div class="dsh-brief-qa__answer">${renderRich(qa.answer, getMarkedInstance)}</div>` : ''}
                                </article>
                            `;
                        }).join('')}
                    </div>
                </section>
            </div>
        `;

        helpers.renderMath?.(bodyEl);

        // IME-safe live search: patches only glossary list + counter, never destroys search input!
        const searchInput = bodyEl.querySelector('[data-brief-search]');
        const glossaryListEl = bodyEl.querySelector('[data-brief-glossary-list]');
        const glossaryCountEl = bodyEl.querySelector('[data-brief-glossary-count]');
        searchInput?.addEventListener('input', () => {
            uiState.query = searchInput.value;
            const nextFiltered = filterGlossaryTerms(allGlossary, uiState.query);
            if (glossaryCountEl) {
                glossaryCountEl.textContent = `${nextFiltered.length}/${allGlossary.length}`;
            }
            if (glossaryListEl) {
                glossaryListEl.innerHTML = renderGlossaryMarkup(nextFiltered);
                helpers.renderMath?.(glossaryListEl);
            }
        });

        bodyEl.querySelector('[data-brief-traps-fsrs]')?.addEventListener('click', async () => {
            const unmastered = allTraps.filter((t) => !uiState.checkedTraps.has(t.id));
            if (unmastered.length === 0) return;
            for (const trap of unmastered) {
                await helpers.syncFsrs?.({
                    id: `brief-trap:${trap.id}`,
                    title: trap.title,
                    front: `易错避坑：为什么「${trap.wrong}」是错的？正确写法是什么？`,
                    back: `正解：${trap.right}\n解析：${trap.why}`,
                    rating: 1,
                });
            }
            helpers.ui?.showToastNotification?.(`已将 ${unmastered.length} 个未掌握易错点加入复习计划`, 'success');
        });

        bodyEl.querySelectorAll('[data-brief-trap-id]').forEach((cb) => {
            cb.addEventListener('change', () => {
                const id = cb.dataset.briefTrapId || '';
                if (!id) return;
                if (cb.checked) uiState.checkedTraps.add(id);
                else uiState.checkedTraps.delete(id);
                persist();
                renderBriefing(bodyEl, helpers);
            });
        });

        bodyEl.querySelector('[data-brief-qa-toggle-all]')?.addEventListener('click', () => {
            if (allQaOpen) {
                uiState.revealedQa.clear();
            } else {
                allQas.forEach((qa) => uiState.revealedQa.add(qa.id));
            }
            persist();
            renderBriefing(bodyEl, helpers);
        });

        bodyEl.querySelectorAll('[data-brief-qa-toggle]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const id = btn.dataset.briefQaToggle || '';
                if (!id) return;
                if (uiState.revealedQa.has(id)) uiState.revealedQa.delete(id);
                else uiState.revealedQa.add(id);
                persist();
                renderBriefing(bodyEl, helpers);
            });
        });

        bodyEl.querySelectorAll('[data-brief-qa-ask]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const idx = Number(btn.dataset.briefQaAsk || 0);
                const qa = data.shortAnswers?.[idx];
                if (!qa) return;
                helpers.askUnico?.(`我正在做《${data.title}》简答自测 Q${idx + 1}：「${qa.question}」。请你听我复述一遍并指出遗漏点：`);
            });
        });
    }

    return {
        id: `custom:briefing:${data.title}`,
        kind: 'briefing',
        title: data.title,
        subtitle: `考前速查 · ${(data.glossary || []).length} 术语 · ${(data.traps || []).length} 避坑`,
        rawContent: markdownExport,
        render: renderBriefing,
    };
}
