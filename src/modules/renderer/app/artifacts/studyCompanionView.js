/**
 * Interactive "一节一节学" Study Companion Renderer inside #v3ArtifactCanvas.
 * Modeled on Claude Desktop's interactive study companion UX, upgraded with:
 * - 100% real KaTeX formula rendering (display $$...$$ & inline $...$),
 * - Section-by-section pacing bar + "显示整讲" toggle + Resume banner,
 * - Inline "先试一题" segmented Quiz / Flashcard recall widget with live score,
 * - Automatic wrong-answer & weak-card sync into UniStudy's FSRS-6 review queue,
 * - Direct "问 Unico" Socratic follow-up bridge into the left chat composer.
 */
import {
    buildStudyCompanion,
    listBuiltinCompanionPresets,
    loadCompanionProgress,
    saveCompanionProgress,
} from './studyCompanionModel.js';
import { renderMarkdownToSafeHtml } from '../../safeHtml.js';
import { unicoArtHtml } from '../dom/unicoArt.js';
import { stripHtmlTags } from './artifactCanvasModel.js';
import {
    flashcardsToAnkiCsv,
    triggerTextFileDownload,
} from './recallExportUtils.js';

function escapeHtml(text) {
    return String(text || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function renderRichMarkdown(text, getMarkedInstance) {
    const markedInst = typeof getMarkedInstance === 'function' ? getMarkedInstance() : null;
    if (!markedInst) return `<p>${escapeHtml(text)}</p>`;
    // Protect LaTeX blocks before marked so underscores/backslashes inside $...$ stay intact for KaTeX!
    const mathTokens = [];
    const protectedText = String(text || '')
        .replace(/\$\$([\s\S]*?)\$\$/g, (m) => {
            const key = `%%COMP_MATH_${mathTokens.length}%%`;
            mathTokens.push([key, m]);
            return key;
        })
        .replace(/(?<!\\)\$([^\$\n]+?)(?<!\\)\$/g, (m) => {
            const key = `%%COMP_MATH_${mathTokens.length}%%`;
            mathTokens.push([key, m]);
            return key;
        });
    let html = renderMarkdownToSafeHtml(protectedText, markedInst);
    for (const [key, rawMath] of mathTokens) {
        html = html.split(key).join(rawMath);
    }
    return html;
}

export function createStudyCompanionArtifact({
    subjectName = '当前学科',
    topicTitle = '专题伴读',
    chatHistory = [],
    topicNotes = [],
    sourceDocs = [],
    presetId = '',
    getMarkedInstance = () => null,
    windowObj = window,
    onSwitchPreset = null,
} = {}) {
    const companion = buildStudyCompanion({
        subjectName,
        topicTitle,
        chatHistory,
        topicNotes,
        sourceDocs,
        presetId,
    });
    const progress = loadCompanionProgress(companion.id, windowObj?.localStorage);
    const localState = {
        ...progress,
        currentIndex: Math.min(progress.currentIndex, Math.max(0, companion.sections.length - 1)),
        practiceTabBySection: {},
        quizIndexBySection: {},
        fcIndexBySection: {},
        fcFlippedBySection: {},
        selectedPreset: presetId || 'auto',
    };

    const presets = listBuiltinCompanionPresets();

    function persist() {
        saveCompanionProgress(companion.id, localState, windowObj?.localStorage);
    }

    function renderPracticeWidget(section) {
        const quizList = Array.isArray(section.quiz) ? section.quiz : [];
        const fcList = Array.isArray(section.flashcards) ? section.flashcards : [];
        const activeTab = localState.practiceTabBySection[section.id] || 'quiz';
        const quizIdx = Math.max(0, Math.min(localState.quizIndexBySection[section.id] || 0, Math.max(0, quizList.length - 1)));
        const fcIdx = Math.max(0, Math.min(localState.fcIndexBySection[section.id] || 0, Math.max(0, fcList.length - 1)));
        const fcFlipped = Boolean(localState.fcFlippedBySection[section.id]);

        const correctCount = quizList.filter((q) => localState.quizAnswers[q.id] === q.correctId).length;
        const missedQuizItems = quizList.filter((q) => localState.quizAnswers[q.id] && localState.quizAnswers[q.id] !== q.correctId);
        const knownCount = fcList.filter((c) => localState.knownFlashcardIds.includes(c.id)).length;

        let innerBody = '';
        if (activeTab === 'quiz' && quizList.length > 0) {
            const q = quizList[quizIdx];
            const picked = localState.quizAnswers[q.id] || '';
            const revealed = Boolean(picked);
            const isCorrect = revealed && picked === q.correctId;
            innerBody = `
                <div class="dsh-comp-practice__subrow">
                    <span>第 ${quizIdx + 1} / ${quizList.length} 题</span>
                    <div class="dsh-comp-subrow-right">
                        ${missedQuizItems.length > 0 ? `<button type="button" class="v3-artifact-mini-pill v3-artifact-mini-pill--warn" data-comp-retry-missed="${escapeHtml(section.id)}">仅重练错题 (${missedQuizItems.length})</button>` : ''}
                        <span>本节答对 ${correctCount}</span>
                    </div>
                </div>
                <div class="dsh-comp-quiz-stem">${renderRichMarkdown(q.stem, getMarkedInstance)}</div>
                <div class="dsh-comp-quiz-opts">
                    ${(q.options || []).map((opt) => {
                        const cls = ['dsh-comp-quiz-opt'];
                        if (picked === opt.id) cls.push('is-picked');
                        if (revealed && opt.id === q.correctId) cls.push('is-correct');
                        if (revealed && picked === opt.id && opt.id !== q.correctId) cls.push('is-wrong');
                        return `
                            <button type="button" class="${cls.join(' ')}" data-comp-sec="${escapeHtml(section.id)}" data-comp-q="${escapeHtml(q.id)}" data-comp-opt="${escapeHtml(opt.id)}" ${revealed ? 'disabled' : ''}>
                                <span class="dsh-comp-quiz-opt__tag">${escapeHtml(opt.label)}</span>
                                <span class="dsh-comp-quiz-opt__text">${renderRichMarkdown(opt.text, getMarkedInstance)}</span>
                            </button>
                        `;
                    }).join('')}
                </div>
                ${revealed ? `
                    <div class="dsh-comp-feedback ${isCorrect ? 'is-correct' : 'is-wrong'}">
                        <strong>${isCorrect ? '✓ 回答正确' : '✕ 思路提示（已自动加入复习计划）'}</strong>
                        <div>${renderRichMarkdown(q.explanation || '', getMarkedInstance)}</div>
                        <div class="dsh-comp-feedback__actions">
                            <button type="button" class="v3-artifact-inline-cta" data-comp-ask-q="${escapeHtml(q.id)}" data-comp-sec="${escapeHtml(section.id)}">问 Unico 详细推导 →</button>
                            <div class="dsh-comp-feedback__nav">
                                ${quizIdx > 0 ? `<button type="button" class="dsh-btn dsh-btn--secondary" data-comp-prev-q="${escapeHtml(section.id)}">上一题</button>` : ''}
                                ${quizIdx < quizList.length - 1 ? `<button type="button" class="dsh-btn dsh-btn--secondary" data-comp-next-q="${escapeHtml(section.id)}">下一题</button>` : ''}
                            </div>
                        </div>
                    </div>
                ` : (quizList.length > 1 ? `
                    <div class="dsh-comp-quiz-mini-nav">
                        <button type="button" class="v3-artifact-mini-pill" data-comp-prev-q="${escapeHtml(section.id)}" ${quizIdx === 0 ? 'disabled' : ''}>← 上一题</button>
                        <button type="button" class="v3-artifact-mini-pill" data-comp-next-q="${escapeHtml(section.id)}" ${quizIdx >= quizList.length - 1 ? 'disabled' : ''}>下一题 →</button>
                    </div>
                ` : '')}
            `;
        } else if (fcList.length > 0) {
            const card = fcList[fcIdx];
            const isKnown = localState.knownFlashcardIds.includes(card.id);
            innerBody = `
                <div class="dsh-comp-practice__subrow">
                    <span>卡片 ${fcIdx + 1} / ${fcList.length} · ${isKnown ? '✓ 已掌握' : '点击或按空格翻转'}</span>
                    <div class="dsh-comp-subrow-right">
                        <button type="button" class="v3-artifact-mini-pill" data-comp-fc-prev="${escapeHtml(section.id)}" ${fcIdx === 0 ? 'disabled' : ''} title="上一张 (←)">←</button>
                        <button type="button" class="v3-artifact-mini-pill" data-comp-fc-next="${escapeHtml(section.id)}" ${fcIdx >= fcList.length - 1 ? 'disabled' : ''} title="下一张 (→)">→</button>
                        <button type="button" class="v3-artifact-mini-pill" data-comp-fc-export="${escapeHtml(section.id)}" title="导出本节闪卡为 Anki CSV">导出 Anki CSV</button>
                    </div>
                </div>
                <button type="button" class="dsh-comp-flashcard ${fcFlipped ? 'is-flipped' : ''}" data-comp-flip="${escapeHtml(section.id)}">
                    <span class="dsh-comp-flashcard__tag">${fcFlipped ? '背面解析' : '正面记忆提示'}</span>
                    <div class="dsh-comp-flashcard__text">${renderRichMarkdown(fcFlipped ? card.back : card.front, getMarkedInstance)}</div>
                </button>
                <div class="dsh-comp-fc-row">
                    <button type="button" class="dsh-btn dsh-btn--secondary" data-comp-fc-again="${escapeHtml(card.id)}" data-comp-sec="${escapeHtml(section.id)}">还需巩固（加入复习）</button>
                    <button type="button" class="dsh-btn dsh-btn--secondary" data-comp-fc-ask="${escapeHtml(card.id)}" data-comp-sec="${escapeHtml(section.id)}">问 Unico</button>
                    <button type="button" class="dsh-btn dsh-btn--primary" data-comp-fc-know="${escapeHtml(card.id)}" data-comp-sec="${escapeHtml(section.id)}">已记住 ✓</button>
                </div>
            `;
        }

        return `
            <section class="dsh-comp-practice" aria-label="先试一题">
                <div class="dsh-comp-practice__head">
                    <strong class="dsh-comp-practice__title">✎ 先试一题 · ${escapeHtml(section.code)}</strong>
                    <span class="dsh-comp-practice__score">测验答对 ${correctCount}/${quizList.length} · 闪卡记住 ${knownCount}/${fcList.length}</span>
                </div>
                <div class="dsh-comp-practice__tabs" role="tablist">
                    <button type="button" class="dsh-comp-practice__tab ${activeTab === 'quiz' ? 'is-active' : ''}" data-comp-tab="quiz" data-comp-sec="${escapeHtml(section.id)}">测验 ${quizList.length} 题</button>
                    <button type="button" class="dsh-comp-practice__tab ${activeTab === 'flashcards' ? 'is-active' : ''}" data-comp-tab="flashcards" data-comp-sec="${escapeHtml(section.id)}">闪卡 ${fcList.length} 张</button>
                </div>
                <div class="dsh-comp-practice__body">${innerBody}</div>
            </section>
        `;
    }

    function renderSectionCard(section, index, total) {
        const isDone = localState.completedIds.includes(section.id);
        return `
            <article class="dsh-comp-section" data-comp-section-id="${escapeHtml(section.id)}">
                <header class="dsh-comp-section__head">
                    <span class="dsh-comp-section__code">${escapeHtml(section.code)}</span>
                    <h3 class="dsh-comp-section__title">${escapeHtml(section.title)}</h3>
                </header>
                <div class="dsh-comp-objective">
                    <span class="dsh-comp-objective__label">这一节学完你会</span>
                    <div class="dsh-comp-objective__body">${renderRichMarkdown(section.objective, getMarkedInstance)}</div>
                </div>
                <div class="dsh-comp-body md-content">${renderRichMarkdown(section.bodyMarkdown, getMarkedInstance)}</div>
                ${renderPracticeWidget(section)}
                <footer class="dsh-comp-section__foot">
                    <button type="button" class="dsh-btn ${isDone ? 'dsh-btn--secondary' : 'dsh-btn--primary'}" data-comp-toggle-done="${escapeHtml(section.id)}">
                        ${isDone ? '✓ 已学完本节（点击取消）' : '标记本节已学完 ✓'}
                    </button>
                    <div class="dsh-comp-section__foot-right">
                        <button type="button" class="dsh-btn dsh-btn--secondary" data-comp-open-feynman="true" title="合上讲义用自己的话复述，实时检验概念覆盖度">费曼自述检验</button>
                        ${!localState.showAll && index < total - 1 ? `
                            <button type="button" class="dsh-btn dsh-btn--secondary" data-comp-goto="${index + 1}">下一节 →</button>
                        ` : ''}
                    </div>
                </footer>
            </article>
        `;
    }

    function renderInto(container, hooks = {}) {
        const sections = companion.sections;
        const current = sections[localState.currentIndex] || sections[0];
        const doneCount = localState.completedIds.filter((id) => sections.some((s) => s.id === id)).length;
        const showResume = !localState.resumeDismissed && (localState.currentIndex > 0 || doneCount > 0);
        const allDone = sections.length > 0 && doneCount === sections.length;

        const sectionsToRender = localState.showAll
            ? sections.map((sec, idx) => renderSectionCard(sec, idx, sections.length)).join('')
            : renderSectionCard(current, localState.currentIndex, sections.length);

        container.innerHTML = `
            <div class="dsh-companion-shell">
                <div class="dsh-comp-module-bar">
                    <span class="dsh-comp-module-bar__subject">${escapeHtml(companion.subjectName)} 伴读${companion.isExample ? `<span class="dsh-artifact-example-badge" data-artifact-example="true" title="${escapeHtml(companion.exampleReason || '这是内置示例，不是根据你的记录生成的')}">示例</span>` : ''}</span>
                    <select class="dsh-comp-module-select" data-comp-preset-select="true" aria-label="切换伴读专题">
                        ${presets.map((p) => `<option value="${escapeHtml(p.id)}" ${localState.selectedPreset === p.id ? 'selected' : ''}>${escapeHtml(p.label)}</option>`).join('')}
                    </select>
                </div>

                <section class="dsh-comp-pacing-card">
                    <div class="dsh-comp-pacing__top">
                        <div class="dsh-comp-pacing__meta">
                            <span class="dsh-comp-pacing__badge">一节一节学</span>
                            <strong>第 ${localState.currentIndex + 1} / ${sections.length} 节</strong>
                            <span>这一节约 ${current.estimatedMinutes} 分钟 · 已学完 ${doneCount} / ${sections.length} 节</span>
                        </div>
                        <label class="dsh-comp-showall">
                            <input type="checkbox" data-comp-show-all="true" ${localState.showAll ? 'checked' : ''} />
                            <span>显示整讲</span>
                        </label>
                    </div>
                    <div class="dsh-comp-stepper" role="tablist" aria-label="伴读章节进度">
                        ${sections.map((sec, idx) => {
                            const done = localState.completedIds.includes(sec.id);
                            const active = !localState.showAll && idx === localState.currentIndex;
                            const cls = ['dsh-comp-step', done ? 'is-done' : '', active ? 'is-active' : ''].filter(Boolean).join(' ');
                            return `<button type="button" class="${cls}" data-comp-goto="${idx}" title="${escapeHtml(sec.title)}">${done ? '✓' : idx + 1}</button>`;
                        }).join('')}
                    </div>
                    ${allDone ? `
                        <div class="dsh-comp-finish" data-comp-finish="true">
                            ${unicoArtHtml('trophy', 'xs')}
                            <span>这一讲的 ${sections.length} 节都学完了！合上讲义做一次费曼自述，看看自己能不能讲清楚。</span>
                        </div>
                    ` : ''}
                    ${!allDone && showResume ? `
                        <div class="dsh-comp-resume">
                            <span>上次学到 <strong>${escapeHtml(current.code)}</strong> ${escapeHtml(current.title)}，接着来。</span>
                            <button type="button" class="dsh-comp-resume__link" data-comp-restart="true">从第 1 节开始</button>
                            <button type="button" class="dsh-comp-resume__dismiss" data-comp-dismiss-resume="true" aria-label="关闭提示">×</button>
                        </div>
                    ` : ''}
                </section>

                <div class="dsh-comp-sections-stack">${sectionsToRender}</div>
            </div>
        `;

        hooks.renderMath?.(container);

        // Bind interactions
        container.querySelector('[data-comp-preset-select]')?.addEventListener('change', (ev) => {
            const nextPreset = ev.target.value || 'auto';
            if (typeof onSwitchPreset === 'function') {
                onSwitchPreset(nextPreset === 'auto' ? '' : nextPreset);
            }
        });
        container.querySelector('[data-comp-show-all]')?.addEventListener('change', (ev) => {
            localState.showAll = Boolean(ev.target.checked);
            persist();
            renderInto(container, hooks);
        });
        container.querySelectorAll('[data-comp-open-feynman]').forEach((btn) => {
            btn.addEventListener('click', () => {
                container.ownerDocument?.dispatchEvent?.(new CustomEvent('unistudy:open-feynman'));
            });
        });
        container.querySelectorAll('[data-comp-goto]').forEach((btn) => {
            btn.addEventListener('click', () => {
                localState.currentIndex = Math.max(0, Math.min(Number(btn.dataset.compGoto || 0), sections.length - 1));
                localState.showAll = false;
                persist();
                renderInto(container, hooks);
                container.scrollTo?.({ top: 0, behavior: 'smooth' });
            });
        });
        container.querySelector('[data-comp-restart]')?.addEventListener('click', () => {
            localState.currentIndex = 0;
            localState.resumeDismissed = true;
            persist();
            renderInto(container, hooks);
            container.scrollTo?.({ top: 0, behavior: 'smooth' });
        });
        container.querySelector('[data-comp-dismiss-resume]')?.addEventListener('click', () => {
            localState.resumeDismissed = true;
            renderInto(container, hooks);
        });
        container.querySelectorAll('[data-comp-toggle-done]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const secId = btn.dataset.compToggleDone || '';
                if (!secId) return;
                if (localState.completedIds.includes(secId)) {
                    localState.completedIds = localState.completedIds.filter((id) => id !== secId);
                } else {
                    localState.completedIds = [...localState.completedIds, secId];
                    if (localState.currentIndex < sections.length - 1 && !localState.showAll) {
                        localState.currentIndex += 1;
                    }
                    hooks.ui?.showToastNotification?.('已记录本节掌握进度！', 'success');
                }
                persist();
                renderInto(container, hooks);
            });
        });
        container.querySelectorAll('[data-comp-tab]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const secId = btn.dataset.compSec || '';
                localState.practiceTabBySection[secId] = btn.dataset.compTab || 'quiz';
                renderInto(container, hooks);
            });
        });
        container.querySelectorAll('[data-comp-opt]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const secId = btn.dataset.compSec || '';
                const qId = btn.dataset.compQ || '';
                const optId = btn.dataset.compOpt || '';
                if (!qId || !optId || localState.quizAnswers[qId]) return;
                localState.quizAnswers[qId] = optId;
                const sec = sections.find((s) => s.id === secId);
                const q = sec?.quiz?.find((item) => item.id === qId);
                if (q && optId !== q.correctId) {
                    void hooks.syncFsrs?.({
                        id: `comp-q:${q.id}`,
                        title: stripHtmlTags(q.stem).slice(0, 36) || companion.moduleTitle,
                        front: q.stem,
                        back: q.explanation || '',
                        rating: 1,
                    });
                }
                persist();
                renderInto(container, hooks);
            });
        });
        container.querySelectorAll('[data-comp-retry-missed]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const secId = btn.dataset.compRetryMissed || '';
                const sec = sections.find((s) => s.id === secId);
                if (!sec?.quiz?.length) return;
                let firstMissedIdx = -1;
                sec.quiz.forEach((q, idx) => {
                    if (localState.quizAnswers[q.id] && localState.quizAnswers[q.id] !== q.correctId) {
                        delete localState.quizAnswers[q.id];
                        if (firstMissedIdx < 0) firstMissedIdx = idx;
                    }
                });
                if (firstMissedIdx >= 0) {
                    localState.quizIndexBySection[secId] = firstMissedIdx;
                    hooks.ui?.showToastNotification?.('已筛出本节错题，开始针对性重练', 'info');
                }
                persist();
                renderInto(container, hooks);
            });
        });
        container.querySelectorAll('[data-comp-fc-export]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const secId = btn.dataset.compFcExport || '';
                const sec = sections.find((s) => s.id === secId);
                const cards = sec?.flashcards || [];
                if (cards.length === 0) return;
                const csv = flashcardsToAnkiCsv(cards, `${companion.moduleTitle}_${sec.code}`);
                const safeName = `${companion.moduleTitle}_${sec.code}`.replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 42);
                const ok = triggerTextFileDownload(`${safeName}_anki.csv`, csv, container.ownerDocument, windowObj);
                hooks.ui?.showToastNotification?.(ok ? `已导出 ${cards.length} 张闪卡为 Anki CSV` : '导出失败', ok ? 'success' : 'error');
            });
        });
        container.querySelectorAll('[data-comp-fc-ask]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const secId = btn.dataset.compSec || '';
                const cardId = btn.dataset.compFcAsk || '';
                const sec = sections.find((s) => s.id === secId);
                const card = sec?.flashcards?.find((c) => c.id === cardId);
                if (card) {
                    hooks.askUnico?.(`我在伴读《${companion.moduleTitle}》的闪卡「${stripHtmlTags(card.front)}」处还想加深理解，请结合生活场景再举一个对比例子。`);
                }
            });
        });
        container.querySelectorAll('[data-comp-prev-q]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const secId = btn.dataset.compPrevQ || '';
                const cur = localState.quizIndexBySection[secId] || 0;
                if (cur > 0) {
                    localState.quizIndexBySection[secId] = cur - 1;
                    renderInto(container, hooks);
                }
            });
        });
        container.querySelectorAll('[data-comp-next-q]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const secId = btn.dataset.compNextQ || '';
                const sec = sections.find((s) => s.id === secId);
                const cur = localState.quizIndexBySection[secId] || 0;
                if (sec && cur < (sec.quiz?.length || 1) - 1) {
                    localState.quizIndexBySection[secId] = cur + 1;
                    renderInto(container, hooks);
                }
            });
        });
        container.querySelectorAll('[data-comp-fc-prev]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const secId = btn.dataset.compFcPrev || '';
                const cur = localState.fcIndexBySection[secId] || 0;
                if (cur > 0) {
                    localState.fcIndexBySection[secId] = cur - 1;
                    localState.fcFlippedBySection[secId] = false;
                    renderInto(container, hooks);
                }
            });
        });
        container.querySelectorAll('[data-comp-fc-next]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const secId = btn.dataset.compFcNext || '';
                const sec = sections.find((s) => s.id === secId);
                const cur = localState.fcIndexBySection[secId] || 0;
                if (sec && cur < (sec.flashcards?.length || 1) - 1) {
                    localState.fcIndexBySection[secId] = cur + 1;
                    localState.fcFlippedBySection[secId] = false;
                    renderInto(container, hooks);
                }
            });
        });
        container.querySelectorAll('[data-comp-ask-q]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const secId = btn.dataset.compSec || '';
                const qId = btn.dataset.compAskQ || '';
                const sec = sections.find((s) => s.id === secId);
                const q = sec?.quiz?.find((item) => item.id === qId);
                if (q) {
                    hooks.askUnico?.(`我在伴读《${companion.moduleTitle}》的 ${sec.code} 遇到这道题不太明白：“${stripHtmlTags(q.stem)}”，请一步步引导我理解公式与推导思路。`);
                }
            });
        });
        container.querySelectorAll('[data-comp-flip]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const secId = btn.dataset.compFlip || '';
                localState.fcFlippedBySection[secId] = !localState.fcFlippedBySection[secId];
                renderInto(container, hooks);
            });
        });
        container.querySelectorAll('[data-comp-fc-know]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const cardId = btn.dataset.compFcKnow || '';
                const secId = btn.dataset.compSec || '';
                if (cardId && !localState.knownFlashcardIds.includes(cardId)) {
                    localState.knownFlashcardIds = [...localState.knownFlashcardIds, cardId];
                }
                const sec = sections.find((s) => s.id === secId);
                const cur = localState.fcIndexBySection[secId] || 0;
                if (sec && cur < (sec.flashcards?.length || 1) - 1) {
                    localState.fcIndexBySection[secId] = cur + 1;
                }
                localState.fcFlippedBySection[secId] = false;
                persist();
                renderInto(container, hooks);
            });
        });
        container.querySelectorAll('[data-comp-fc-again]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const cardId = btn.dataset.compFcAgain || '';
                const secId = btn.dataset.compSec || '';
                localState.knownFlashcardIds = localState.knownFlashcardIds.filter((id) => id !== cardId);
                const sec = sections.find((s) => s.id === secId);
                const card = sec?.flashcards?.find((c) => c.id === cardId);
                if (card) {
                    void hooks.syncFsrs?.({
                        id: `comp-fc:${card.id}`,
                        title: stripHtmlTags(card.front).slice(0, 36) || companion.moduleTitle,
                        front: card.front,
                        back: card.back,
                        rating: 1,
                    });
                    hooks.ui?.showToastNotification?.('已加入复习计划', 'info');
                }
                localState.fcFlippedBySection[secId] = false;
                persist();
                renderInto(container, hooks);
            });
        });
    }

    const rawMarkdownExport = companion.sections
        .map((s) => `## ${s.code} ${s.title}\n\n> ${s.objective}\n\n${s.bodyMarkdown}`)
        .join('\n\n---\n\n');

    let mountedContainer = null;
    let mountedHooks = {};
    let keydownHandler = null;

    function handleCompanionKeydown(ev) {
        if (!mountedContainer || !mountedContainer.ownerDocument?.body?.contains(mountedContainer)) return;
        const activeEl = mountedContainer.ownerDocument.activeElement;
        if (activeEl && activeEl.matches?.('input, textarea, select, [contenteditable="true"]')) return;
        const sec = companion.sections[localState.currentIndex];
        if (!sec) return;
        const tab = localState.practiceTabBySection[sec.id] || 'quiz';

        if (tab === 'flashcards') {
            const fcList = sec.flashcards || [];
            if (fcList.length === 0) return;
            const cur = localState.fcIndexBySection[sec.id] || 0;
            if (ev.key === ' ' && !activeEl?.matches?.('button')) {
                ev.preventDefault();
                localState.fcFlippedBySection[sec.id] = !localState.fcFlippedBySection[sec.id];
                renderInto(mountedContainer, mountedHooks);
            } else if (ev.key === 'ArrowLeft' && cur > 0) {
                ev.preventDefault();
                localState.fcIndexBySection[sec.id] = cur - 1;
                localState.fcFlippedBySection[sec.id] = false;
                renderInto(mountedContainer, mountedHooks);
            } else if (ev.key === 'ArrowRight' && cur < fcList.length - 1) {
                ev.preventDefault();
                localState.fcIndexBySection[sec.id] = cur + 1;
                localState.fcFlippedBySection[sec.id] = false;
                renderInto(mountedContainer, mountedHooks);
            }
        } else {
            const quizList = sec.quiz || [];
            if (quizList.length === 0) return;
            const cur = localState.quizIndexBySection[sec.id] || 0;
            if (ev.key === 'ArrowLeft' && cur > 0) {
                ev.preventDefault();
                localState.quizIndexBySection[sec.id] = cur - 1;
                renderInto(mountedContainer, mountedHooks);
            } else if (ev.key === 'ArrowRight' && cur < quizList.length - 1) {
                ev.preventDefault();
                localState.quizIndexBySection[sec.id] = cur + 1;
                renderInto(mountedContainer, mountedHooks);
            } else if (/^[1-4]$/.test(ev.key)) {
                const q = quizList[cur];
                const opt = q?.options?.[Number(ev.key) - 1];
                if (q && opt && !localState.quizAnswers[q.id]) {
                    ev.preventDefault();
                    mountedContainer.querySelector(`[data-comp-q="${q.id}"][data-comp-opt="${opt.id}"]`)?.click();
                }
            }
        }
    }

    return {
        id: companion.id,
        kind: 'companion',
        title: companion.moduleTitle,
        subtitle: companion.subtitle,
        rawContent: rawMarkdownExport,
        render(container, hooks = {}) {
            mountedContainer = container;
            mountedHooks = hooks;
            renderInto(container, hooks);
            const doc = container?.ownerDocument;
            if (doc && !keydownHandler) {
                keydownHandler = handleCompanionKeydown;
                doc.addEventListener('keydown', keydownHandler);
            }
        },
        onCleanup() {
            const doc = mountedContainer?.ownerDocument;
            if (doc && keydownHandler) {
                doc.removeEventListener('keydown', keydownHandler);
                keydownHandler = null;
            }
            mountedContainer = null;
        },
    };
}
