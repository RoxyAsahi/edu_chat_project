/**
 * Floating DeepSeek Harness In-Chat & Cross-Topic Search Controller (Ctrl+F).
 * Brings VCPChat SearchManager capabilities cleanly into UniStudy-dsh without visual bloat.
 */
import {
    clearHighlightsInContainer,
    highlightTextNodesInContainer,
    searchMessagesList,
} from './chatSearchUtils.js';
import { unicoArtHtml } from '../dom/unicoArt.js';

function escapeHtml(text = '') {
    return String(text ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

export function createChatSearchController(deps = {}) {
    const {
        documentObj = document,
        windowObj = window,
        chatAPI = null,
        getChatStageEl = () => documentObj.querySelector('.chat-stage'),
        getChatMessagesEl = () => documentObj.getElementById('chatMessages'),
        getCurrentAgentId = () => '',
        getCurrentTopicId = () => '',
        getTopics = () => [],
        getCurrentChatHistory = () => [],
        isSubjectWorkspaceVisible = () => !documentObj.getElementById('workspaceSubjectPage')?.classList.contains('hidden'),
        isReaderPanelVisible = () => {
            const reader = documentObj.getElementById('workspaceReaderPanel');
            return Boolean(reader && !reader.classList.contains('hidden'));
        },
        onJumpToTopicMessage = null,
    } = deps;

    let barEl = null;
    let inputEl = null;
    let countEl = null;
    let scopeBtnEl = null;
    let resultsEl = null;
    let isOpen = false;
    let scope = 'topic'; // 'topic' | 'subject'
    let query = '';
    let marks = [];
    let activeMarkIndex = -1;
    let searchSeq = 0;

    function ensureBar() {
        if (barEl && documentObj.body.contains(barEl)) {
            return barEl;
        }
        const host = getChatStageEl() || documentObj.body;
        barEl = documentObj.createElement('div');
        barEl.id = 'v3ChatSearchBar';
        barEl.className = 'dsh-search-bar hidden';
        barEl.setAttribute('role', 'search');
        barEl.setAttribute('aria-label', '对话消息全文搜索');
        barEl.innerHTML = `
            <div class="dsh-search-bar__row">
                <span class="material-symbols-outlined dsh-search-bar__icon" aria-hidden="true">search</span>
                <input id="v3ChatSearchInput" class="dsh-search-bar__input" type="search" placeholder="搜索当前对话消息… (Enter 下一个)" autocomplete="off" aria-label="搜索对话消息" />
                <span id="v3ChatSearchCount" class="dsh-search-bar__count" aria-live="polite">0/0</span>
                <div class="dsh-search-bar__nav">
                    <button id="v3ChatSearchPrevBtn" type="button" class="dsh-search-bar__btn" title="上一处匹配 (Shift+Enter)" aria-label="上一处匹配">
                        <span class="material-symbols-outlined" aria-hidden="true">keyboard_arrow_up</span>
                    </button>
                    <button id="v3ChatSearchNextBtn" type="button" class="dsh-search-bar__btn" title="下一处匹配 (Enter)" aria-label="下一处匹配">
                        <span class="material-symbols-outlined" aria-hidden="true">keyboard_arrow_down</span>
                    </button>
                </div>
                <button id="v3ChatSearchScopeBtn" type="button" class="dsh-search-bar__scope-btn" title="切换当前对话 / 本学科全部历史话题检索" aria-pressed="false">全部话题</button>
                <button id="v3ChatSearchCloseBtn" type="button" class="dsh-search-bar__btn" title="关闭搜索 (Esc)" aria-label="关闭搜索">
                    <span class="material-symbols-outlined" aria-hidden="true">close</span>
                </button>
            </div>
            <div id="v3ChatSearchResults" class="dsh-search-bar__results hidden" role="listbox" aria-label="跨话题搜索结果"></div>
        `;
        host.appendChild(barEl);

        inputEl = barEl.querySelector('#v3ChatSearchInput');
        countEl = barEl.querySelector('#v3ChatSearchCount');
        scopeBtnEl = barEl.querySelector('#v3ChatSearchScopeBtn');
        resultsEl = barEl.querySelector('#v3ChatSearchResults');

        let composing = false;
        inputEl.addEventListener('compositionstart', () => {
            composing = true;
        });
        inputEl.addEventListener('compositionend', () => {
            composing = false;
            query = inputEl.value;
            void runSearch();
        });
        inputEl.addEventListener('input', (e) => {
            if (composing || e.isComposing) return;
            query = inputEl.value;
            void runSearch();
        });
        inputEl.addEventListener('keydown', (e) => {
            if (e.isComposing) return;
            if (e.key === 'Escape') {
                e.preventDefault();
                close();
                return;
            }
            if (e.key === 'Enter') {
                e.preventDefault();
                if (scope === 'topic') {
                    stepMatch(e.shiftKey ? -1 : 1);
                } else {
                    const firstHit = resultsEl?.querySelector('[data-search-hit-topic]');
                    firstHit?.click();
                }
            }
        });

        barEl.querySelector('#v3ChatSearchPrevBtn')?.addEventListener('click', () => stepMatch(-1));
        barEl.querySelector('#v3ChatSearchNextBtn')?.addEventListener('click', () => stepMatch(1));
        barEl.querySelector('#v3ChatSearchCloseBtn')?.addEventListener('click', () => close());

        scopeBtnEl?.addEventListener('click', () => {
            scope = scope === 'topic' ? 'subject' : 'topic';
            syncScopeUi();
            void runSearch();
        });

        resultsEl?.addEventListener('click', (e) => {
            const btn = e.target.closest?.('[data-search-hit-topic]');
            if (!btn) return;
            const topicId = btn.dataset.searchHitTopic || '';
            const messageId = btn.dataset.searchHitMsg || '';
            if (typeof onJumpToTopicMessage === 'function') {
                void onJumpToTopicMessage({ topicId, messageId, query });
            } else {
                documentObj.dispatchEvent(new CustomEvent('unistudy:jump-to-message', {
                    detail: { topicId, messageId },
                }));
            }
            scope = 'topic';
            syncScopeUi();
            setTimeout(() => {
                if (isOpen && query.trim()) {
                    void runSearch();
                }
            }, 320);
        });

        windowObj?.unistudyLucideIcons?.render?.(barEl);
        return barEl;
    }

    function syncScopeUi() {
        const isSubject = scope === 'subject';
        if (scopeBtnEl) {
            scopeBtnEl.classList.toggle('is-active', isSubject);
            scopeBtnEl.setAttribute('aria-pressed', isSubject ? 'true' : 'false');
        }
        if (inputEl) {
            inputEl.placeholder = isSubject
                ? '在本学科全部历史话题中搜索…'
                : '搜索当前对话消息… (Enter 下一个)';
        }
        if (!isSubject && resultsEl) {
            resultsEl.classList.add('hidden');
            resultsEl.innerHTML = '';
        }
    }

    function updateActiveMark(nextIndex) {
        if (marks.length === 0) {
            activeMarkIndex = -1;
            if (countEl) countEl.textContent = query.trim() ? '0/0' : '';
            return;
        }
        const safeIdx = ((nextIndex % marks.length) + marks.length) % marks.length;
        if (activeMarkIndex >= 0 && marks[activeMarkIndex]) {
            marks[activeMarkIndex].classList.remove('dsh-search-mark--active');
        }
        activeMarkIndex = safeIdx;
        const active = marks[activeMarkIndex];
        active.classList.add('dsh-search-mark--active');
        if (countEl) {
            countEl.textContent = `${activeMarkIndex + 1}/${marks.length}`;
        }
        try {
            active.scrollIntoView({ behavior: 'smooth', block: 'center' });
        } catch (_err) {
            active.scrollIntoView?.();
        }
    }

    function stepMatch(delta) {
        if (scope !== 'topic' || marks.length === 0) return;
        updateActiveMark(activeMarkIndex + delta);
    }

    function clearDomHighlights() {
        const container = getChatMessagesEl();
        if (container) {
            clearHighlightsInContainer(container, 'dsh-search-mark');
        }
        marks = [];
        activeMarkIndex = -1;
    }

    async function runSubjectSearch(q, seq) {
        if (!resultsEl) return;
        const agentId = getCurrentAgentId();
        const currentTopicId = getCurrentTopicId();
        const topics = Array.isArray(getTopics()) ? getTopics() : [];
        if (!agentId || topics.length === 0) {
            resultsEl.classList.remove('hidden');
            resultsEl.innerHTML = `<div class="dsh-search-bar__empty dsh-search-bar__empty--art">${unicoArtHtml('chat', 'xs')}<span>这个学科还没有聊过的话题，聊几次之后就能在这里搜了。</span></div>`;
            if (countEl) countEl.textContent = '0 处';
            return;
        }

        const allHits = [];
        const limitedTopics = topics.slice(0, 24);
        await Promise.all(limitedTopics.map(async (topic) => {
            if (!topic?.id) return;
            let history = [];
            if (topic.id === currentTopicId) {
                history = getCurrentChatHistory() || [];
            } else if (typeof chatAPI?.getChatHistory === 'function') {
                const res = await chatAPI.getChatHistory(agentId, topic.id).catch(() => null);
                history = Array.isArray(res) ? res : (Array.isArray(res?.history) ? res.history : []);
            }
            const hits = searchMessagesList(history, q, {
                topicId: topic.id,
                topicName: topic.name || '未命名对话',
                agentId,
            });
            allHits.push(...hits);
        }));

        if (seq !== searchSeq || !isOpen || scope !== 'subject') {
            return;
        }

        allHits.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
        if (countEl) {
            countEl.textContent = `${allHits.length} 条`;
        }
        resultsEl.classList.remove('hidden');
        if (allHits.length === 0) {
            resultsEl.innerHTML = `<div class="dsh-search-bar__empty dsh-search-bar__empty--art">${unicoArtHtml('search', 'xs')}<span>在这个学科的 ${limitedTopics.length} 个话题里没找到“${escapeHtml(q)}”，换个词试试。</span></div>`;
            return;
        }

        resultsEl.innerHTML = allHits.slice(0, 30).map((hit) => `
            <button type="button" class="dsh-search-hit" data-search-hit-topic="${escapeHtml(hit.topicId)}" data-search-hit-msg="${escapeHtml(hit.messageId)}" role="option">
                <div class="dsh-search-hit__head">
                    <span class="dsh-search-hit__topic">${escapeHtml(hit.topicName)}</span>
                    <span class="dsh-search-hit__role">${hit.role === 'user' ? '提问' : 'AI 解答'} · ${hit.matchCount} 处</span>
                </div>
                <div class="dsh-search-hit__snippet">${escapeHtml(hit.snippet)}</div>
            </button>
        `).join('');
    }

    async function runSearch() {
        searchSeq += 1;
        const seq = searchSeq;
        const q = String(query || '').trim();
        clearDomHighlights();

        if (!q) {
            if (countEl) countEl.textContent = '';
            if (resultsEl) {
                resultsEl.classList.add('hidden');
                resultsEl.innerHTML = '';
            }
            return;
        }

        if (scope === 'subject') {
            await runSubjectSearch(q, seq);
            return;
        }

        const container = getChatMessagesEl();
        if (!container) return;
        marks = highlightTextNodesInContainer(container, q, {
            markClass: 'dsh-search-mark',
            documentObj,
        });
        if (marks.length > 0) {
            updateActiveMark(0);
        } else if (countEl) {
            countEl.textContent = '0/0';
        }
    }

    function open(initialOptions = {}) {
        const bar = ensureBar();
        if (initialOptions.scope === 'subject' || initialOptions.scope === 'topic') {
            scope = initialOptions.scope;
        }
        isOpen = true;
        bar.classList.remove('hidden');
        syncScopeUi();
        if (typeof initialOptions.query === 'string') {
            query = initialOptions.query;
            if (inputEl) inputEl.value = query;
        }
        inputEl?.focus();
        inputEl?.select();
        if (query.trim()) {
            void runSearch();
        }
    }

    function close() {
        if (!isOpen) return;
        isOpen = false;
        searchSeq += 1;
        clearDomHighlights();
        if (resultsEl) {
            resultsEl.classList.add('hidden');
            resultsEl.innerHTML = '';
        }
        barEl?.classList.add('hidden');
    }

    function bindGlobalShortcut() {
        documentObj.addEventListener('keydown', (event) => {
            if (event.key === 'Escape' && isOpen && !event.isComposing) {
                event.preventDefault();
                close();
                return;
            }
            if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) {
                return;
            }
            if (String(event.key || '').toLowerCase() !== 'f') {
                return;
            }
            if (!isSubjectWorkspaceVisible()) {
                return;
            }
            // Respect open settings/note modals
            const anyBlockingModal = documentObj.querySelector(
                '.settings-modal:not(.hidden), #noteDetailModal:not(.hidden), #dshInspectorModal:not(.hidden), #globalCommandPaletteOverlay:not(.hidden)'
            );
            if (anyBlockingModal) {
                return;
            }

            event.preventDefault();

            // If the user is actively focused inside the Left Reader panel, route Ctrl+F to its in-doc search input
            const activeInReader = documentObj.activeElement?.closest?.('#workspaceReaderPanel');
            if (activeInReader && isReaderPanelVisible()) {
                const readerInput = documentObj.getElementById('workspaceReaderSearchInput');
                if (readerInput) {
                    readerInput.focus();
                    readerInput.select();
                    return;
                }
            }

            open();
        });
    }

    return {
        open,
        close,
        isOpen: () => isOpen,
        clear: clearDomHighlights,
        stepMatch,
        bindGlobalShortcut,
    };
}
