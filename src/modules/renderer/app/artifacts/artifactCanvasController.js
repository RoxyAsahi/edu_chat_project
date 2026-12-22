/**
 * Claude Desktop Artifacts × ZCode Side-Pane Controller for UniStudy-dsh.
 *
 * Responsibilities:
 * 1. Inject clickable Claude/ZCode-style In-Chat Artifact Deliverable Cards onto
 *    assistant messages that contain rich visual HTML Artifacts (or linked notes/quizzes).
 * 2. Host the non-blocking Right-Side Artifact & Study Companion Canvas (`#v3ArtifactCanvas`)
 *    inside `#settingsPanel`, supporting smooth 50/50 wide-split mode, artifact switcher dropdown,
 *    interactive Quiz / Flashcard / HTML Artifact / Custom View rendering, KaTeX math auto-render,
 *    contextual "Ask Unico", Copy, Convert-to-Source, and clean collapse/restore of in-chat previews.
 */
import {
    ARTIFACT_KIND_META,
    buildArtifactCatalog,
    describeFlashcardFinish,
    describeQuizFinish,
    extractChatMessageArtifact,
    noteToArtifact,
    stripHtmlTags,
} from './artifactCanvasModel.js';
import {
    flashcardsToAnkiCsv,
    getMissedQuizIndices,
    triggerTextFileDownload,
} from './recallExportUtils.js';
import { renderMarkdownToSafeHtml } from '../../safeHtml.js';
import { unicoArtHtml } from '../dom/unicoArt.js';

function escapeHtml(text) {
    return String(text || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function renderMathInContainer(container, windowObj) {
    if (!container || !windowObj?.renderMathInElement) return;
    try {
        windowObj.renderMathInElement(container, {
            delimiters: [
                { left: '$$', right: '$$', display: true },
                { left: '$', right: '$', display: false },
                { left: '\\(', right: '\\)', display: false },
                { left: '\\[', right: '\\]', display: true },
            ],
            throwOnError: false,
        });
    } catch (_err) {
        // Non-blocking math render fallback
    }
}

export function createArtifactCanvasController(deps = {}) {
    const store = deps.store;
    const el = deps.el;
    const ui = deps.ui;
    const windowObj = deps.windowObj || window;
    const documentObj = deps.documentObj || document;
    const getMarkedInstance = deps.getMarkedInstance || (() => null);
    const setRightPanelCollapsed = deps.setRightPanelCollapsed || (() => {});
    const isLeftPanelCollapsed = deps.isLeftPanelCollapsed || (() => false);
    const setLeftPanelCollapsed = deps.setLeftPanelCollapsed || (() => {});
    const onOpenArtifact = deps.onOpenArtifact || (() => {});
    const onOpenNoteModal = deps.onOpenNoteModal || (() => {});
    const onAskUnico = deps.onAskUnico || (() => {});
    const onSaveArtifactAsSource = deps.onSaveArtifactAsSource || null;
    const onSaveArtifactAsNote = deps.onSaveArtifactAsNote || null;
    const onSyncFSRSCard = deps.onSyncFSRSCard || null;

    let activeArtifactId = '';
    let wideMode = false;
    let switcherOpen = false;
    let activeCleanupFn = null;
    let autoCollapsedLeftSidebar = false;
    const customArtifacts = new Map();
    const chatArtifactMap = new Map();
    const collapsedInlineMessages = new Set();
    const quizUiStateByArtifact = new Map();
    const flashcardUiStateByArtifact = new Map();

    function getCanvasEl() {
        return el.v3ArtifactCanvas || documentObj.getElementById('v3ArtifactCanvas');
    }

    function getCatalog() {
        const topicNotes = Array.isArray(store?.getState?.().notes?.topicNotes)
            ? store.getState().notes.topicNotes
            : [];
        return buildArtifactCatalog({
            chatArtifacts: Array.from(chatArtifactMap.values()),
            topicNotes,
            customArtifacts: Array.from(customArtifacts.values()),
        });
    }

    function findArtifactById(id = '') {
        if (!id) return null;
        if (customArtifacts.has(id)) return customArtifacts.get(id);
        if (chatArtifactMap.has(id)) return chatArtifactMap.get(id);
        return getCatalog().find((item) => item.id === id) || null;
    }

    function getActiveArtifact() {
        return findArtifactById(activeArtifactId);
    }

    function isOpen() {
        const canvas = getCanvasEl();
        return Boolean(canvas && !canvas.classList.contains('hidden') && activeArtifactId);
    }

    function closeSwitcher() {
        switcherOpen = false;
        const menu = documentObj.getElementById('v3ArtifactSwitcherMenu');
        const btn = documentObj.getElementById('v3ArtifactSwitcherBtn');
        menu?.classList.add('hidden');
        btn?.setAttribute('aria-expanded', 'false');
    }

    function renderSwitcherMenu() {
        const menu = documentObj.getElementById('v3ArtifactSwitcherMenu');
        if (!menu) return;
        const items = getCatalog();
        if (items.length === 0) {
            menu.innerHTML = `<div class="v3-artifact-switcher__empty">${unicoArtHtml('easel', 'xs')}<span>这个话题还没有学习成果。在对话里让助手做一组卡片、一套小测或一个小实验，就会出现在这里。</span></div>`;
            return;
        }
        menu.innerHTML = items.map((item) => {
            const meta = ARTIFACT_KIND_META[item.kind] || ARTIFACT_KIND_META.note;
            const active = item.id === activeArtifactId;
            return `
                <button type="button" class="v3-artifact-switcher__item ${active ? 'is-active' : ''}" data-artifact-switch-id="${escapeHtml(item.id)}" role="menuitem">
                    <span class="v3-artifact-switcher__icon material-symbols-outlined" aria-hidden="true">${escapeHtml(meta.icon)}</span>
                    <span class="v3-artifact-switcher__copy">
                        <strong>${escapeHtml(item.title)}</strong>
                        <small>${escapeHtml(meta.label)}</small>
                    </span>
                    ${active ? '<span class="material-symbols-outlined v3-artifact-switcher__check" aria-hidden="true">check</span>' : ''}
                </button>
            `;
        }).join('');
    }

    function toggleSwitcher() {
        const menu = documentObj.getElementById('v3ArtifactSwitcherMenu');
        const btn = documentObj.getElementById('v3ArtifactSwitcherBtn');
        if (!menu || !btn) return;
        if (switcherOpen) {
            closeSwitcher();
            return;
        }
        renderSwitcherMenu();
        switcherOpen = true;
        menu.classList.remove('hidden');
        btn.setAttribute('aria-expanded', 'true');
    }

    function renderStudioArtifactsFeed() {
        const feedEl = documentObj.getElementById('v3StudioArtifactsFeed');
        if (!feedEl) return;
        const catalog = getCatalog().filter((item) => item && item.id);
        const streamWrap = feedEl.closest('.v3-studio-stream');
        streamWrap?.classList.toggle('v3-studio-has-artifacts', catalog.length > 0);
        if (catalog.length === 0) {
            feedEl.innerHTML = '';
            feedEl.classList.add('hidden');
            return;
        }
        feedEl.classList.remove('hidden');
        feedEl.innerHTML = `
            <div class="v3-studio-feed__head">
                <span class="v3-studio-feed__title">本课学习产物</span>
                <span class="v3-studio-feed__count">${catalog.length} 项</span>
            </div>
            <div class="v3-studio-feed__list">
                ${catalog.map((item) => {
                    const meta = ARTIFACT_KIND_META[item.kind] || ARTIFACT_KIND_META.note;
                    const active = isOpen() && activeArtifactId === item.id;
                    const rawSub = String(item.subtitle || '').trim();
                    const cleanSub = rawSub
                        ? (rawSub.startsWith(meta.label) || rawSub.includes('交互式学习产物')
                            ? rawSub.replace(/\s*·\s*仅限您本人$/u, '').replace(/\s*·\s*当前学科产物$/u, ' · 当前学科')
                            : `${meta.label} · ${rawSub}`)
                        : `${meta.label} · 侧栏伴读`;
                    return `
                        <div class="v3-studio-feed-row ${active ? 'is-active' : ''}" data-studio-artifact-id="${escapeHtml(item.id)}">
                            <button type="button" class="v3-studio-feed-row__main" data-studio-artifact-open="${escapeHtml(item.id)}">
                                <span class="v3-studio-feed-row__icon v3-studio-feed-row__icon--${escapeHtml(item.kind)}">
                                    <span class="material-symbols-outlined" aria-hidden="true">${escapeHtml(meta.icon)}</span>
                                </span>
                                <span class="v3-studio-feed-row__copy">
                                    <strong>${escapeHtml(item.title)}</strong>
                                    <small>${escapeHtml(cleanSub)}</small>
                                </span>
                            </button>
                            <button type="button" class="v3-studio-feed-row__src" data-studio-artifact-to-source="${escapeHtml(item.id)}" title="一键转为学科资料供后续引用" aria-label="转为资料">
                                <span class="material-symbols-outlined" aria-hidden="true">library_add</span>
                            </button>
                        </div>
                    `;
                }).join('')}
            </div>
        `;
        windowObj?.unistudyLucideIcons?.render?.(feedEl);
    }

    function syncInChatCardStates() {
        if (!el.chatMessages) return;
        el.chatMessages.querySelectorAll('.dsh-chat-artifact-card').forEach((card) => {
            const cardArtifactId = card.dataset.artifactId || '';
            const active = isOpen() && cardArtifactId === activeArtifactId;
            card.classList.toggle('is-open-in-pane', active);
            const pill = card.querySelector('.dsh-chat-artifact-card__action');
            if (pill) {
                pill.textContent = active ? '已在右侧打开' : '侧栏伴读';
            }
        });
        el.chatMessages.querySelectorAll('.message-item[data-message-id]').forEach((item) => {
            const msgId = item.dataset.messageId || '';
            const shouldCollapse = collapsedInlineMessages.has(msgId);
            item.classList.toggle('message-item--artifact-collapsed', shouldCollapse);
            const toggleBtn = item.querySelector('[data-artifact-inline-toggle]');
            if (toggleBtn) {
                toggleBtn.textContent = shouldCollapse ? '展开气泡内预览' : '收起气泡内预览';
                toggleBtn.setAttribute('aria-expanded', shouldCollapse ? 'false' : 'true');
            }
        });
        renderStudioArtifactsFeed();
    }

    function setWideMode(nextWide) {
        wideMode = Boolean(nextWide);
        const activeOpen = isOpen();
        if (activeOpen) {
            if (wideMode && !isLeftPanelCollapsed()) {
                setLeftPanelCollapsed(true);
                autoCollapsedLeftSidebar = true;
            } else if (!wideMode && autoCollapsedLeftSidebar) {
                autoCollapsedLeftSidebar = false;
                setLeftPanelCollapsed(false);
            }
        }
        documentObj.body.classList.toggle('v3-artifact-wide', activeOpen && wideMode);
        const expandBtn = documentObj.getElementById('v3ArtifactExpandBtn');
        if (expandBtn) {
            expandBtn.classList.toggle('is-active', wideMode);
            expandBtn.title = wideMode ? '恢复紧凑侧栏宽度' : '展开 50/50 宽屏伴读';
            const icon = expandBtn.querySelector('.material-symbols-outlined');
            if (icon) {
                icon.textContent = wideMode ? 'close_fullscreen' : 'open_in_full';
                delete icon.dataset.lucideRendered;
                delete icon.dataset.lucideOriginalIcon;
            }
            windowObj?.unistudyLucideIcons?.render?.(expandBtn);
        }
    }

    function renderHtmlArtifactBody(bodyEl, artifact) {
        const messageItem = artifact.messageId
            ? el.chatMessages?.querySelector(`.message-item[data-message-id="${CSS.escape(artifact.messageId)}"]`)
            : null;
        const liveContentEl = messageItem?.querySelector('.md-content');

        let htmlToMount = '';
        if (liveContentEl) {
            const clone = liveContentEl.cloneNode(true);
            clone.querySelectorAll(
                '.tool-request-bubble, .unistudy-tool-result-bubble, .reasoning-bubble, .dsh-tool-timeline, .dsh-chat-artifact-card, .message-follow-up-suggestions, .study-message-actions'
            ).forEach((node) => node.remove());
            htmlToMount = clone.innerHTML;
        } else if (artifact.renderedHtml) {
            htmlToMount = artifact.renderedHtml;
        } else {
            const markedInst = getMarkedInstance();
            htmlToMount = markedInst
                ? renderMarkdownToSafeHtml(artifact.rawContent || '', markedInst)
                : `<pre>${escapeHtml(artifact.rawContent || '')}</pre>`;
        }

        const safeMsgAttr = artifact.messageId ? ` data-message-id="${escapeHtml(artifact.messageId)}"` : '';
        bodyEl.innerHTML = `
            <div class="v3-artifact-stage v3-artifact-stage--html">
                <div class="v3-artifact-html-surface message-item assistant"${safeMsgAttr}>
                    <div class="md-content v3-artifact-html-inner">${htmlToMount}</div>
                </div>
            </div>
        `;
        // Also mirror any scoped <style> tag attached to the source message into the artifact surface
        if (artifact.messageId) {
            const scopedStyles = documentObj.querySelectorAll(`style[data-scoped-for-message="${CSS.escape(artifact.messageId)}"], style[data-message-id="${CSS.escape(artifact.messageId)}"]`);
            scopedStyles.forEach((styleNode) => {
                const clonedStyle = documentObj.createElement('style');
                clonedStyle.textContent = styleNode.textContent || '';
                bodyEl.querySelector('.v3-artifact-html-surface')?.prepend(clonedStyle);
            });
        }
        renderMathInContainer(bodyEl, windowObj);

        // Wire interactive citation chips inside artifact surface to open source reader
        bodyEl.querySelectorAll('.message-citation-chip').forEach((chip) => {
            chip.addEventListener('click', (ev) => {
                ev.preventDefault();
                ev.stopPropagation();
                const idx = Number.parseInt(chip.dataset.messageCitationIndex || '-1', 10);
                const ref = artifact.sourceRefs?.[idx];
                if (ref) {
                    closeArtifact();
                    documentObj.dispatchEvent(new CustomEvent('unistudy-open-kb-ref', { detail: ref }));
                }
            });
        });
    }

    function renderMarkdownArtifactBody(bodyEl, artifact) {
        const markedInst = getMarkedInstance();
        const safeHtml = markedInst
            ? renderMarkdownToSafeHtml(artifact.rawContent || '这份内容还是空的。', markedInst)
            : `<p>${escapeHtml(artifact.rawContent || '这份内容还是空的。')}</p>`;
        bodyEl.innerHTML = `
            <article class="v3-artifact-stage v3-artifact-stage--markdown md-content">
                <div class="v3-artifact-doc-head">
                    <span class="v3-artifact-doc-badge">${escapeHtml((ARTIFACT_KIND_META[artifact.kind] || ARTIFACT_KIND_META.note).label)}</span>
                    <h3>${escapeHtml(artifact.title)}</h3>
                </div>
                <div class="v3-artifact-doc-body">${safeHtml}</div>
            </article>
        `;
        renderMathInContainer(bodyEl, windowObj);
    }

    function renderQuizArtifactBody(bodyEl, artifact) {
        const items = artifact.note?.quizSet?.items || [];
        if (items.length === 0) {
            renderMarkdownArtifactBody(bodyEl, artifact);
            return;
        }
        const state = quizUiStateByArtifact.get(artifact.id) || {
            index: 0,
            answers: {},
            correctCount: 0,
        };
        quizUiStateByArtifact.set(artifact.id, state);
        const currentIdx = Math.max(0, Math.min(state.index, items.length - 1));
        const item = items[currentIdx];
        const chosenId = state.answers[currentIdx] || '';
        const revealed = Boolean(chosenId);
        const isCorrect = revealed && chosenId === item.correctOptionId;
        const markedInst = getMarkedInstance();
        const renderInline = (text) => (markedInst ? renderMarkdownToSafeHtml(text || '', markedInst) : escapeHtml(text || ''));

        const missedIndices = getMissedQuizIndices(items, state.answers);
        const finish = describeQuizFinish(items, state.answers);
        bodyEl.innerHTML = `
            <div class="v3-artifact-stage v3-artifact-stage--quiz">
                <div class="v3-artifact-quiz-top">
                    <span class="v3-artifact-quiz-progress">第 ${currentIdx + 1} / ${items.length} 题</span>
                    <div class="v3-artifact-quiz-top-right">
                        ${missedIndices.length > 0 ? `<button type="button" class="v3-artifact-mini-pill" data-art-quiz-retry-missed="true">仅重练错题 (${missedIndices.length})</button>` : ''}
                        <span class="v3-artifact-quiz-score">已答对 ${state.correctCount} / ${Object.keys(state.answers).length}</span>
                    </div>
                </div>
                <div class="v3-artifact-quiz-dots" role="tablist" aria-label="题号导航">
                    ${items.map((q, idx) => {
                        const ans = state.answers[idx];
                        const cls = [
                            'v3-artifact-quiz-dot',
                            idx === currentIdx ? 'is-current' : '',
                            ans ? (ans === q.correctOptionId ? 'is-correct' : 'is-wrong') : '',
                        ].filter(Boolean).join(' ');
                        return `<button type="button" class="${cls}" data-art-quiz-jump="${idx}">${idx + 1}</button>`;
                    }).join('')}
                </div>
                <div class="v3-artifact-quiz-stem">${renderInline(item.stem)}</div>
                <div class="v3-artifact-quiz-options">
                    ${(item.options || []).map((opt) => {
                        const classes = ['v3-artifact-quiz-option'];
                        if (chosenId === opt.id) classes.push('is-selected');
                        if (revealed && opt.id === item.correctOptionId) classes.push('is-correct');
                        if (revealed && chosenId === opt.id && opt.id !== item.correctOptionId) classes.push('is-wrong');
                        return `
                            <button type="button" class="${classes.join(' ')}" data-art-quiz-opt="${escapeHtml(opt.id)}" ${revealed ? 'disabled' : ''}>
                                <span class="v3-artifact-quiz-opt-label">${escapeHtml(opt.label)}</span>
                                <span class="v3-artifact-quiz-opt-text">${renderInline(opt.text)}</span>
                            </button>
                        `;
                    }).join('')}
                </div>
                ${revealed ? `
                    <div class="v3-artifact-quiz-feedback ${isCorrect ? 'is-correct' : 'is-wrong'}">
                        <strong>${isCorrect ? '回答正确！' : '思路有偏差，看看解析：'}</strong>
                        <div class="v3-artifact-quiz-explain">${renderInline(item.explanation || '可点击下方按钮向 Unico 追问详细推导。')}</div>
                        ${!isCorrect ? `<button type="button" class="v3-artifact-inline-cta" data-art-quiz-ask="true">问 Unico 这道错题 →</button>` : ''}
                    </div>
                ` : ''}
                ${finish ? `
                    <div class="v3-artifact-finish v3-artifact-finish--${escapeHtml(finish.scene)}" role="status">
                        ${unicoArtHtml(finish.scene, 'sm')}
                        <div class="v3-artifact-finish__body">
                            <strong>${escapeHtml(finish.title)}</strong>
                            <span>${escapeHtml(finish.text)}</span>
                            ${finish.missed > 0 ? `<button type="button" class="v3-artifact-inline-cta" data-art-quiz-retry-missed="true">重练这 ${finish.missed} 道错题 →</button>` : ''}
                        </div>
                    </div>
                ` : ''}
                <div class="v3-artifact-quiz-nav">
                    <button type="button" class="dsh-btn dsh-btn--secondary" data-art-quiz-prev="true" ${currentIdx === 0 ? 'disabled' : ''}>上一题</button>
                    <button type="button" class="dsh-btn dsh-btn--primary" data-art-quiz-next="true" ${currentIdx >= items.length - 1 ? 'disabled' : ''}>下一题</button>
                </div>
            </div>
        `;
        renderMathInContainer(bodyEl, windowObj);

        bodyEl.querySelectorAll('[data-art-quiz-jump]').forEach((btn) => {
            btn.addEventListener('click', () => {
                state.index = Number(btn.dataset.artQuizJump || 0);
                renderQuizArtifactBody(bodyEl, artifact);
            });
        });
        bodyEl.querySelectorAll('[data-art-quiz-opt]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const picked = btn.dataset.artQuizOpt || '';
                if (!picked || state.answers[currentIdx]) return;
                state.answers[currentIdx] = picked;
                if (picked === item.correctOptionId) {
                    state.correctCount += 1;
                } else if (typeof onSyncFSRSCard === 'function') {
                    void onSyncFSRSCard({
                        title: stripHtmlTags(item.stem).slice(0, 40) || artifact.title,
                        front: item.stem,
                        back: item.explanation || '',
                        rating: 1,
                    });
                }
                renderQuizArtifactBody(bodyEl, artifact);
            });
        });
        bodyEl.querySelector('[data-art-quiz-prev]')?.addEventListener('click', () => {
            if (currentIdx > 0) {
                state.index = currentIdx - 1;
                renderQuizArtifactBody(bodyEl, artifact);
            }
        });
        bodyEl.querySelector('[data-art-quiz-next]')?.addEventListener('click', () => {
            if (currentIdx < items.length - 1) {
                state.index = currentIdx + 1;
                renderQuizArtifactBody(bodyEl, artifact);
            }
        });
        bodyEl.querySelectorAll('[data-art-quiz-retry-missed]').forEach((retryBtn) => retryBtn.addEventListener('click', () => {
            const missed = getMissedQuizIndices(items, state.answers);
            if (missed.length === 0) return;
            missed.forEach((idx) => {
                delete state.answers[idx];
            });
            state.index = missed[0];
            ui?.showToastNotification?.(`已筛出 ${missed.length} 道错题，开始针对性重练`, 'info');
            renderQuizArtifactBody(bodyEl, artifact);
        }));
        bodyEl.querySelector('[data-art-quiz-ask]')?.addEventListener('click', () => {
            const stemText = stripHtmlTags(item.stem).slice(0, 140);
            onAskUnico(`我在《${artifact.title}》第 ${currentIdx + 1} 题答错了：“${stemText}”，请用苏格拉底引导方式帮我找出误区并再给一道同型练习。`);
        });
    }

    function renderFlashcardsArtifactBody(bodyEl, artifact) {
        const cards = artifact.note?.flashcardDeck?.cards || [];
        if (cards.length === 0) {
            renderMarkdownArtifactBody(bodyEl, artifact);
            return;
        }
        const state = flashcardUiStateByArtifact.get(artifact.id) || {
            index: 0,
            flipped: false,
            known: new Set(),
        };
        flashcardUiStateByArtifact.set(artifact.id, state);
        const currentIdx = Math.max(0, Math.min(state.index, cards.length - 1));
        const card = cards[currentIdx];
        const markedInst = getMarkedInstance();
        const renderInline = (text) => (markedInst ? renderMarkdownToSafeHtml(text || '', markedInst) : escapeHtml(text || ''));
        const finish = describeFlashcardFinish(cards.length, state.known.size);

        bodyEl.innerHTML = `
            <div class="v3-artifact-stage v3-artifact-stage--flashcards">
                <div class="v3-artifact-quiz-top">
                    <span class="v3-artifact-quiz-progress">卡片 ${currentIdx + 1} / ${cards.length}</span>
                    <div class="v3-artifact-quiz-top-right">
                        <button type="button" class="v3-artifact-mini-pill" data-art-fc-export-csv="true" title="导出标准 UTF-8 CSV 供 Anki / RemNote 导入">导出 Anki CSV</button>
                        <span class="v3-artifact-quiz-score">已记住 ${state.known.size} / ${cards.length}</span>
                    </div>
                </div>
                <button type="button" class="v3-artifact-flashcard ${state.flipped ? 'is-flipped' : ''}" data-art-fc-flip="true" aria-pressed="${state.flipped ? 'true' : 'false'}">
                    <span class="v3-artifact-flashcard__side-tag">${state.flipped ? '解析与答案 · 点击翻回正面' : '概念提问 · 点击翻转查看'}</span>
                    <div class="v3-artifact-flashcard__content">${renderInline(state.flipped ? (card.back || card.answer) : (card.front || card.question))}</div>
                </button>
                <div class="v3-artifact-fc-actions">
                    <button type="button" class="dsh-btn dsh-btn--secondary" data-art-fc-again="true">再练一次（加入复习）</button>
                    <button type="button" class="dsh-btn dsh-btn--secondary" data-art-fc-ask="true">问 Unico 详解</button>
                    <button type="button" class="dsh-btn dsh-btn--primary" data-art-fc-good="true">已记住 ✓</button>
                </div>
                ${finish ? `
                    <div class="v3-artifact-finish v3-artifact-finish--${escapeHtml(finish.scene)}" role="status">
                        ${unicoArtHtml(finish.scene, 'sm')}
                        <div class="v3-artifact-finish__body">
                            <strong>${escapeHtml(finish.title)}</strong>
                            <span>${escapeHtml(finish.text)}</span>
                            <button type="button" class="v3-artifact-inline-cta" data-art-fc-restart="true">从头再过一遍 →</button>
                        </div>
                    </div>
                ` : ''}
                <div class="v3-artifact-quiz-nav">
                    <button type="button" class="dsh-btn dsh-btn--secondary" data-art-fc-prev="true" ${currentIdx === 0 ? 'disabled' : ''}>上一张</button>
                    <button type="button" class="dsh-btn dsh-btn--secondary" data-art-fc-next="true" ${currentIdx >= cards.length - 1 ? 'disabled' : ''}>下一张</button>
                </div>
            </div>
        `;
        renderMathInContainer(bodyEl, windowObj);

        bodyEl.querySelector('[data-art-fc-flip]')?.addEventListener('click', () => {
            state.flipped = !state.flipped;
            renderFlashcardsArtifactBody(bodyEl, artifact);
        });
        bodyEl.querySelector('[data-art-fc-again]')?.addEventListener('click', () => {
            state.known.delete(currentIdx);
            if (typeof onSyncFSRSCard === 'function') {
                void onSyncFSRSCard({
                    title: stripHtmlTags(card.front || card.question).slice(0, 36) || artifact.title,
                    front: card.front || card.question,
                    back: card.back || card.answer,
                    rating: 1,
                });
            }
            ui?.showToastNotification?.('已标记为薄弱卡并加入复习计划', 'info');
            state.flipped = false;
            if (currentIdx < cards.length - 1) state.index = currentIdx + 1;
            renderFlashcardsArtifactBody(bodyEl, artifact);
        });
        bodyEl.querySelector('[data-art-fc-export-csv]')?.addEventListener('click', () => {
            const csv = flashcardsToAnkiCsv(cards, artifact.title);
            const safeName = String(artifact.title || 'unistudy-flashcards').replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 40);
            const ok = triggerTextFileDownload(`${safeName}_anki.csv`, csv, documentObj, windowObj);
            ui?.showToastNotification?.(ok ? `已导出 ${cards.length} 张闪卡为 Anki CSV` : '导出失败，请重试', ok ? 'success' : 'error');
        });
        bodyEl.querySelector('[data-art-fc-ask]')?.addEventListener('click', () => {
            const frontText = stripHtmlTags(card.front || card.question || '').slice(0, 120);
            onAskUnico(`我在复习闪卡《${artifact.title}》第 ${currentIdx + 1} 张（「${frontText}」）时还不够透彻，请给我一个形象类比和一道小例题：`);
        });
        bodyEl.querySelector('[data-art-fc-good]')?.addEventListener('click', () => {
            state.known.add(currentIdx);
            state.flipped = false;
            if (currentIdx < cards.length - 1) state.index = currentIdx + 1;
            renderFlashcardsArtifactBody(bodyEl, artifact);
        });
        bodyEl.querySelector('[data-art-fc-restart]')?.addEventListener('click', () => {
            state.known.clear();
            state.index = 0;
            state.flipped = false;
            renderFlashcardsArtifactBody(bodyEl, artifact);
        });
        bodyEl.querySelector('[data-art-fc-prev]')?.addEventListener('click', () => {
            if (currentIdx > 0) {
                state.index = currentIdx - 1;
                state.flipped = false;
                renderFlashcardsArtifactBody(bodyEl, artifact);
            }
        });
        bodyEl.querySelector('[data-art-fc-next]')?.addEventListener('click', () => {
            if (currentIdx < cards.length - 1) {
                state.index = currentIdx + 1;
                state.flipped = false;
                renderFlashcardsArtifactBody(bodyEl, artifact);
            }
        });
    }

    function renderActiveArtifact() {
        const canvas = getCanvasEl();
        const bodyEl = documentObj.getElementById('v3ArtifactCanvasBody');
        const titleEl = documentObj.getElementById('v3ArtifactTitle');
        const badgeEl = documentObj.getElementById('v3ArtifactKindBadge');
        const popoutBtn = documentObj.getElementById('v3ArtifactPopoutBtn');
        const artifact = getActiveArtifact();

        if (!canvas || !bodyEl || !artifact) {
            closeArtifact();
            return;
        }

        const meta = ARTIFACT_KIND_META[artifact.kind] || ARTIFACT_KIND_META.note;
        if (titleEl) titleEl.textContent = artifact.title || meta.label;
        if (badgeEl) badgeEl.textContent = meta.badge;
        popoutBtn?.classList.toggle('hidden', !artifact.noteId);

        if (typeof activeCleanupFn === 'function') {
            try {
                activeCleanupFn();
            } catch (_err) {
                // Non-blocking cleanup
            }
            activeCleanupFn = null;
        }

        const customRenderFn = typeof artifact.render === 'function'
            ? artifact.render
            : (typeof artifact.renderCustom === 'function' ? artifact.renderCustom : null);
        if (customRenderFn) {
            bodyEl.innerHTML = '';
            bodyEl.scrollTop = 0;
            customRenderFn(bodyEl, {
                askUnico: onAskUnico,
                onAskUnico,
                syncFsrs: onSyncFSRSCard,
                close: closeArtifact,
                renderMath: (node) => renderMathInContainer(node, windowObj),
                ui,
            });
            if (typeof artifact.onCleanup === 'function') {
                activeCleanupFn = () => artifact.onCleanup();
            }
        } else if (artifact.kind === 'html-artifact') {
            renderHtmlArtifactBody(bodyEl, artifact);
        } else if (artifact.kind === 'quiz') {
            renderQuizArtifactBody(bodyEl, artifact);
        } else if (artifact.kind === 'flashcards') {
            renderFlashcardsArtifactBody(bodyEl, artifact);
        } else {
            renderMarkdownArtifactBody(bodyEl, artifact);
        }

        syncInChatCardStates();
        windowObj?.unistudyLucideIcons?.render?.(canvas);
    }

    function openArtifact(artifactOrId, options = {}) {
        const artifact = typeof artifactOrId === 'string'
            ? findArtifactById(artifactOrId)
            : artifactOrId;
        if (!artifact?.id) return false;

        if (typeof artifactOrId === 'object' && !chatArtifactMap.has(artifact.id) && !artifact.noteId) {
            customArtifacts.set(artifact.id, artifact);
        }

        activeArtifactId = artifact.id;
        closeSwitcher();

        // Ensure Right Vault panel is expanded (and switch mobile tab when narrow)
        setRightPanelCollapsed(false, { persist: false });
        onOpenArtifact(artifact);

        const canvas = getCanvasEl();
        el.notesPanelTab?.classList.add('hidden');
        canvas?.classList.remove('hidden');
        documentObj.body.classList.add('v3-artifact-open');

        // Default to 50/50 wide companion mode when explicitly requested or opening rich companion/mindmap/audio/briefing/feynman/essay/whiteboard
        const preferWide = options.wide !== undefined
            ? Boolean(options.wide)
            : (wideMode || artifact.kind === 'companion' || artifact.kind === 'mindmap' || artifact.kind === 'audio' || artifact.kind === 'briefing' || artifact.kind === 'feynman' || artifact.kind === 'essay' || artifact.kind === 'whiteboard' || artifact.kind === 'html-artifact');
        setWideMode(preferWide);

        // ZCode side-pane behavior: when an inline HTML artifact is popped to the side pane,
        // offer collapsing the inline bubble automatically if requested so chat stays clean
        if (options.collapseInline && artifact.messageId) {
            collapsedInlineMessages.add(artifact.messageId);
        }

        renderActiveArtifact();
        return true;
    }

    function openNoteInArtifactPane(note, options = {}) {
        const artifact = noteToArtifact(note);
        if (!artifact) return false;
        return openArtifact(artifact, options);
    }

    function closeArtifact() {
        if (typeof activeCleanupFn === 'function') {
            try {
                activeCleanupFn();
            } catch (_err) {
                // Non-blocking cleanup
            }
            activeCleanupFn = null;
        }
        const canvas = getCanvasEl();
        closeSwitcher();
        activeArtifactId = '';
        canvas?.classList.add('hidden');
        el.notesPanelTab?.classList.remove('hidden');
        documentObj.body.classList.remove('v3-artifact-open');
        documentObj.body.classList.remove('v3-artifact-wide');
        if (autoCollapsedLeftSidebar) {
            autoCollapsedLeftSidebar = false;
            setLeftPanelCollapsed(false);
        }
        collapsedInlineMessages.clear();
        syncInChatCardStates();
    }

    function registerCustomArtifact(artifact) {
        if (!artifact?.id) return null;
        customArtifacts.set(artifact.id, artifact);
        if (activeArtifactId === artifact.id && isOpen()) {
            renderActiveArtifact();
        } else {
            renderStudioArtifactsFeed();
        }
        return artifact;
    }

    function removeCustomArtifact(id) {
        customArtifacts.delete(id);
        if (activeArtifactId === id) {
            closeArtifact();
        }
    }

    /**
     * Scan rendered chat messages and decorate rich visual HTML deliverables
     * with clickable Claude Desktop × ZCode Artifact Cards right in the stream.
     */
    function decorateChatMessages() {
        chatArtifactMap.clear();
        if (!el.chatMessages) return;

        const history = Array.isArray(store?.getState?.().session?.currentChatHistory)
            ? store.getState().session.currentChatHistory
            : [];
        const historyById = new Map(history.map((m) => [String(m?.id || ''), m]));

        el.chatMessages.querySelectorAll('.message-item[data-message-id]').forEach((item) => {
            item.querySelector('.dsh-chat-artifact-card')?.remove();

            const msgId = item.dataset.messageId || '';
            const message = historyById.get(msgId);
            if (!message || message.role !== 'assistant' || message.isThinking) return;

            const contentEl = item.querySelector('.md-content');
            const artifact = extractChatMessageArtifact(message, contentEl?.innerHTML || '');
            if (!artifact) return;

            chatArtifactMap.set(artifact.id, artifact);

            const wrapper = item.querySelector('.details-and-bubble-wrapper') || item;
            const bubble = wrapper.querySelector('.message-bubble') || contentEl;
            const meta = ARTIFACT_KIND_META[artifact.kind] || ARTIFACT_KIND_META['html-artifact'];

            const card = documentObj.createElement('div');
            card.className = 'dsh-chat-artifact-card';
            card.dataset.artifactId = artifact.id;
            card.setAttribute('role', 'region');
            card.setAttribute('aria-label', `学习产物：${artifact.title}`);
            card.innerHTML = `
                <button type="button" class="dsh-chat-artifact-card__main" data-artifact-open="${escapeHtml(artifact.id)}">
                    <span class="dsh-chat-artifact-card__icon">
                        <span class="material-symbols-outlined" aria-hidden="true">${escapeHtml(meta.icon)}</span>
                    </span>
                    <span class="dsh-chat-artifact-card__copy">
                        <strong class="dsh-chat-artifact-card__title">${escapeHtml(artifact.title)}</strong>
                    </span>
                    <span class="dsh-chat-artifact-card__action">侧栏伴读</span>
                </button>
                <button type="button" class="dsh-chat-artifact-card__toggle" data-artifact-inline-toggle="${escapeHtml(msgId)}" aria-expanded="true" title="收起或展开对话流内联预览">
                    收起气泡内预览
                </button>
            `;

            card.querySelector('[data-artifact-open]')?.addEventListener('click', (ev) => {
                ev.preventDefault();
                ev.stopPropagation();
                openArtifact(artifact, { wide: true, collapseInline: true });
            });
            card.querySelector('[data-artifact-inline-toggle]')?.addEventListener('click', (ev) => {
                ev.preventDefault();
                ev.stopPropagation();
                if (collapsedInlineMessages.has(msgId)) {
                    collapsedInlineMessages.delete(msgId);
                } else {
                    collapsedInlineMessages.add(msgId);
                    if (!isOpen()) {
                        openArtifact(artifact, { wide: true });
                    }
                }
                syncInChatCardStates();
            });

            if (bubble && bubble.parentElement === wrapper) {
                wrapper.insertBefore(card, bubble);
            } else {
                wrapper.prepend(card);
            }
            windowObj?.unistudyLucideIcons?.render?.(card);
        });

        syncInChatCardStates();
    }

    function bindEvents() {
        documentObj.getElementById('v3ArtifactSwitcherBtn')?.addEventListener('click', (ev) => {
            ev.stopPropagation();
            toggleSwitcher();
        });
        documentObj.getElementById('v3ArtifactSwitcherMenu')?.addEventListener('click', (ev) => {
            const btn = ev.target?.closest?.('[data-artifact-switch-id]');
            if (!btn) return;
            const id = btn.dataset.artifactSwitchId || '';
            closeSwitcher();
            if (id) openArtifact(id);
        });
        documentObj.getElementById('v3ArtifactExpandBtn')?.addEventListener('click', () => {
            setWideMode(!wideMode);
        });
        documentObj.getElementById('v3ArtifactCloseBtn')?.addEventListener('click', () => {
            closeArtifact();
        });
        documentObj.getElementById('v3ArtifactAskBtn')?.addEventListener('click', () => {
            const artifact = getActiveArtifact();
            if (!artifact) return;
            onAskUnico(`请结合右侧《${artifact.title}》，帮我进一步剖析核心难点并举一反三：`);
        });
        documentObj.getElementById('v3ArtifactCopyBtn')?.addEventListener('click', async () => {
            const artifact = getActiveArtifact();
            if (!artifact) return;
            const text = artifact.rawContent || stripHtmlTags(artifact.renderedHtml || '') || artifact.title;
            try {
                await navigator.clipboard?.writeText?.(text);
                ui?.showToastNotification?.(`已复制《${artifact.title}》内容`, 'success');
            } catch (_err) {
                ui?.showToastNotification?.('复制失败，请检查剪贴板权限', 'error');
            }
        });
        documentObj.getElementById('v3ArtifactDownloadBtn')?.addEventListener('click', () => {
            const artifact = getActiveArtifact();
            if (!artifact) return;
            const raw = String(artifact.rawContent || '').trim() || stripHtmlTags(artifact.renderedHtml || '') || artifact.title;
            const md = raw.startsWith('#') ? raw : `# ${artifact.title}\n\n${raw}`;
            const safeName = String(artifact.title || 'unistudy-artifact')
                .replace(/[\\/:*?"<>|\s]+/g, '_')
                .slice(0, 44) || 'unistudy-artifact';
            const ok = triggerTextFileDownload(`${safeName}.md`, `\uFEFF${md}`, documentObj, windowObj, 'text/markdown;charset=utf-8;');
            ui?.showToastNotification?.(ok ? `已导出《${artifact.title}》为 Markdown 学习包` : '导出失败', ok ? 'success' : 'error');
        });
        documentObj.getElementById('v3ArtifactToSourceBtn')?.addEventListener('click', async () => {
            const artifact = getActiveArtifact();
            if (!artifact) return;
            if (typeof onSaveArtifactAsSource === 'function') {
                await onSaveArtifactAsSource(artifact);
            } else {
                documentObj.dispatchEvent(new CustomEvent('unistudy:artifact-to-source', { detail: { artifact } }));
            }
        });
        documentObj.getElementById('v3ArtifactSaveNoteBtn')?.addEventListener('click', async () => {
            const artifact = getActiveArtifact();
            if (!artifact) return;
            if (typeof onSaveArtifactAsNote === 'function') {
                await onSaveArtifactAsNote(artifact);
            }
        });
        documentObj.getElementById('v3ArtifactPopoutBtn')?.addEventListener('click', () => {
            const artifact = getActiveArtifact();
            if (artifact?.note) {
                onOpenNoteModal(artifact.note);
            }
        });
        documentObj.addEventListener('click', (ev) => {
            if (!switcherOpen) return;
            const target = ev.target;
            if (target instanceof Element && (target.closest('#v3ArtifactSwitcherMenu') || target.closest('#v3ArtifactSwitcherBtn'))) {
                return;
            }
            closeSwitcher();
        });
        documentObj.addEventListener('keydown', (ev) => {
            if (ev.key !== 'Escape') return;
            if (switcherOpen) {
                closeSwitcher();
                return;
            }
            if (!isOpen()) return;
            const activeEl = documentObj.activeElement;
            const isTyping = activeEl && (activeEl.matches?.('input, textarea, select, [contenteditable="true"]') || activeEl.closest?.('.modal:not(.hidden), .dsh-inspector-modal:not(.hidden), .settings-modal:not(.hidden), #globalCommandPaletteOverlay:not(.hidden)'));
            if (!isTyping) {
                closeArtifact();
            }
        });
        documentObj.getElementById('v3StudioArtifactsFeed')?.addEventListener('click', async (ev) => {
            const toSourceBtn = ev.target?.closest?.('[data-studio-artifact-to-source]');
            if (toSourceBtn) {
                ev.preventDefault();
                ev.stopPropagation();
                const id = toSourceBtn.dataset.studioArtifactToSource || '';
                const artifact = findArtifactById(id);
                if (artifact && typeof onSaveArtifactAsSource === 'function') {
                    await onSaveArtifactAsSource(artifact);
                }
                return;
            }
            const openBtn = ev.target?.closest?.('[data-studio-artifact-open]');
            if (!openBtn) return;
            ev.preventDefault();
            const id = openBtn.dataset.studioArtifactOpen || '';
            const artifact = findArtifactById(id);
            if (artifact) {
                openArtifact(artifact, { wide: true, collapseInline: artifact.kind === 'html-artifact' });
            }
        });
        store?.subscribe?.('notes', () => {
            renderStudioArtifactsFeed();
        });
        // Close stale topic artifact when switching topics/agents
        documentObj.addEventListener('unistudy:topic-changed', () => {
            customArtifacts.clear();
            if (isOpen()) {
                closeArtifact();
            } else {
                renderStudioArtifactsFeed();
            }
        });
    }

    return {
        bindEvents,
        decorateChatMessages,
        openArtifact,
        openNoteInArtifactPane,
        closeArtifact,
        registerCustomArtifact,
        removeCustomArtifact,
        setWideMode,
        isOpen,
        getActiveArtifact,
        getCatalog,
    };
}
