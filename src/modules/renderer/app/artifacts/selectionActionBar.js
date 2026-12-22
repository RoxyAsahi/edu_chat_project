/**
 * Floating Active-Learning Selection Action Bar (Readwise × NotebookLM × Claude UX).
 *
 * Appears cleanly above highlighted text inside `#chatMessages` or `#v3ArtifactCanvasBody`
 * so learners can Ask Unico, create an FSRS Flashcard, or copy an excerpt with 1 click.
 */

export function normalizeHighlightedExcerpt(raw = '') {
    return String(raw || '')
        .replace(/\s+/g, ' ')
        .trim();
}

export function isEligibleSelectionText(text = '') {
    const clean = normalizeHighlightedExcerpt(text);
    return clean.length >= 4 && clean.length <= 600;
}

export function buildSelectionLensPrompt(lens = 'ask', rawExcerpt = '') {
    const excerpt = normalizeHighlightedExcerpt(rawExcerpt);
    const clipped = excerpt.length > 180 ? `${excerpt.slice(0, 179)}…` : excerpt;
    if (!clipped) return '';
    switch (lens) {
        case 'intuition':
            return `请用大白话和生活化类比解释这段内容背后的直觉，不要堆砌术语：「${clipped}」`;
        case 'steps':
            return `请逐步拆解这段内容的推理/公式步骤，并明确每一步的适用前提与边界条件：「${clipped}」`;
        case 'pitfalls':
            return `针对这段内容，请指出考场里最容易失分的 2 个常见误区或反例，并帮我总结避坑检查点：「${clipped}」`;
        default:
            return `请用清晰直观的方式解释这段内容，并结合实例帮我加深理解：「${clipped}」`;
    }
}

export function createSelectionActionBarController({
    windowObj = window,
    documentObj = document,
    ui = null,
    onAskUnico = () => {},
    onCreateFsrsCard = null,
} = {}) {
    let barEl = null;
    let currentText = '';

    function ensureBarEl() {
        if (barEl && documentObj.body?.contains(barEl)) {
            return barEl;
        }
        barEl = documentObj.createElement('div');
        barEl.id = 'v3SelectionActionBar';
        barEl.className = 'v3-selection-action-bar hidden';
        barEl.setAttribute('role', 'toolbar');
        barEl.setAttribute('aria-label', '划词学习快捷工具');
        barEl.innerHTML = `
            <button type="button" class="v3-sel-bar__btn v3-sel-bar__btn--primary" data-sel-action="ask" title="带着选中片段向 Unico 追问">
                <span class="material-symbols-outlined" aria-hidden="true">auto_awesome</span>
                <span>问 Unico</span>
            </button>
            <button type="button" class="v3-sel-bar__btn" data-sel-action="intuition" title="用生活化类比和大白话建立直觉">
                <span>直觉</span>
            </button>
            <button type="button" class="v3-sel-bar__btn" data-sel-action="steps" title="拆解每一步推理与适用前提">
                <span>拆步骤</span>
            </button>
            <button type="button" class="v3-sel-bar__btn" data-sel-action="pitfalls" title="排查高频考场陷阱与反例">
                <span>查易错</span>
            </button>
            <button type="button" class="v3-sel-bar__btn" data-sel-action="fsrs" title="一键做成复习卡，快忘时提醒你">
                <span class="material-symbols-outlined" aria-hidden="true">style</span>
                <span>存闪卡</span>
            </button>
            <button type="button" class="v3-sel-bar__btn" data-sel-action="copy" title="复制高亮片段">
                <span class="material-symbols-outlined" aria-hidden="true">content_copy</span>
                <span>复制</span>
            </button>
        `;
        barEl.addEventListener('mousedown', (ev) => {
            // Preserve highlight while clicking toolbar buttons
            ev.preventDefault();
        });
        barEl.addEventListener('click', async (ev) => {
            const btn = ev.target?.closest?.('[data-sel-action]');
            if (!btn || !currentText) return;
            const action = btn.dataset.selAction;
            const excerpt = currentText;
            hide();
            windowObj.getSelection?.()?.removeAllRanges?.();

            if (action === 'ask' || action === 'intuition' || action === 'steps' || action === 'pitfalls') {
                onAskUnico(buildSelectionLensPrompt(action, excerpt));
            } else if (action === 'fsrs') {
                if (typeof onCreateFsrsCard === 'function') {
                    await onCreateFsrsCard({
                        title: excerpt.slice(0, 36),
                        front: `请复述并解释关键概念：「${excerpt.slice(0, 140)}」`,
                        back: excerpt,
                        rating: 1,
                    });
                    ui?.showToastNotification?.('已将选中的内容加入复习计划', 'success');
                }
            } else if (action === 'copy') {
                try {
                    await navigator.clipboard?.writeText?.(excerpt);
                    ui?.showToastNotification?.('已复制选中摘录', 'success');
                } catch (_err) {
                    ui?.showToastNotification?.('复制失败，请检查剪贴板权限', 'error');
                }
            }
        });
        documentObj.body?.appendChild(barEl);
        windowObj?.unistudyLucideIcons?.render?.(barEl);
        return barEl;
    }

    function hide() {
        currentText = '';
        if (barEl) {
            barEl.classList.add('hidden');
        }
    }

    function isNodeInsideAllowedScope(node) {
        const el = node?.nodeType === 3 ? node.parentElement : node;
        if (!el || typeof el.closest !== 'function') return false;
        if (el.closest('input, textarea, button, select, [contenteditable="true"], #v3SelectionActionBar')) {
            return false;
        }
        return Boolean(el.closest('#chatMessages, #v3ArtifactCanvasBody'));
    }

    function syncFromSelection() {
        const sel = windowObj.getSelection?.();
        if (!sel || sel.isCollapsed || sel.rangeCount === 0) {
            hide();
            return;
        }
        const text = normalizeHighlightedExcerpt(sel.toString());
        if (!isEligibleSelectionText(text)) {
            hide();
            return;
        }
        const range = sel.getRangeAt(0);
        if (!isNodeInsideAllowedScope(range.commonAncestorContainer)) {
            hide();
            return;
        }
        const openModal = Array.from(
            documentObj.querySelectorAll('.selftest-overlay, [role="dialog"][aria-modal="true"]'),
        ).find((el) => !el.closest('.hidden, [aria-hidden="true"]') && el.getClientRects().length > 0);
        if (openModal && !openModal.contains(range.commonAncestorContainer)) {
            hide();
            return;
        }
        const rect = range.getBoundingClientRect();
        if (!rect || (rect.width === 0 && rect.height === 0)) {
            hide();
            return;
        }

        const bar = ensureBarEl();
        currentText = text;
        bar.classList.remove('hidden');
        const barW = bar.offsetWidth || 230;
        const barH = bar.offsetHeight || 36;
        const vw = windowObj.innerWidth || 1280;
        const vh = windowObj.innerHeight || 800;
        const left = Math.max(12, Math.min(vw - barW - 12, Math.round(rect.left + rect.width / 2 - barW / 2)));
        const rawTop = rect.top > barH + 18 ? Math.round(rect.top - barH - 8) : Math.round(rect.bottom + 8);
        const top = Math.max(12, Math.min(Math.max(12, vh - barH - 12), rawTop));
        bar.style.left = `${left}px`;
        bar.style.top = `${top}px`;
    }

    function bindEvents() {
        documentObj.addEventListener('mouseup', () => {
            setTimeout(syncFromSelection, 20);
        });
        documentObj.addEventListener('keyup', (ev) => {
            if (ev.key === 'Escape') {
                hide();
                return;
            }
            if (ev.shiftKey) {
                setTimeout(syncFromSelection, 20);
            }
        });
        documentObj.addEventListener('mousedown', (ev) => {
            if (barEl && !barEl.contains(ev.target)) {
                hide();
            }
        });
        windowObj.addEventListener('scroll', hide, true);
        windowObj.addEventListener('resize', hide);
    }

    return {
        bindEvents,
        syncFromSelection,
        hide,
    };
}
