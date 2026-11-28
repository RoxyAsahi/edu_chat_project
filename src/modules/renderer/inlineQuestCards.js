/**
 * Inline Quest cards inside chat messages.
 *
 * The tutor can embed one DSH Quest micro-card in a reply with a fenced block:
 *
 *   ```quest-card
 *   { "type": "choice_scaffold", "prompt": "...", "options": [...], "correctOptionId": "b" }
 *   ```
 *
 * Only the two chat-friendly Quest types are supported (`choice_scaffold`,
 * `active_recall`). Field names follow `src/modules/main/dsh/questSchema.mjs`
 * (the renderer cannot import main-process modules, so the subset is mirrored
 * here and kept in sync by `tests/renderer-inline-quest-cards.test.js`).
 *
 * Answering never auto-sends: choices only fill the composer draft, and recall
 * ratings go to the existing DSH FSRS queue. Both are emitted as DOM events
 * (`unistudy:inline-quest-draft`, `unistudy:inline-quest-fsrs`) that the shell
 * wires to the composer and `chatAPI.dshFsrsRecordCard`.
 */

export const INLINE_QUEST_FENCE_REGEX = /```quest-card[^\S\n]*\n([\s\S]*?)```/g;
export const INLINE_QUEST_DRAFT_EVENT = 'unistudy:inline-quest-draft';
export const INLINE_QUEST_FSRS_EVENT = 'unistudy:inline-quest-fsrs';
export const INLINE_QUEST_TYPES = Object.freeze(['choice_scaffold', 'active_recall']);

const RECALL_RATINGS = Object.freeze([
    { rating: 1, label: '忘了' },
    { rating: 2, label: '模糊' },
    { rating: 3, label: '记得' },
    { rating: 4, label: '秒杀' },
]);

function cleanText(value, fallback = '') {
    const s = typeof value === 'string' ? value.trim() : '';
    return s || fallback;
}

function escapeHtml(value = '') {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function unwrapCards(parsed) {
    if (parsed && Array.isArray(parsed.cards)) return parsed.cards[0] || null;
    return parsed;
}

function parseCardJson(raw) {
    if (raw && typeof raw === 'object') return unwrapCards(raw);
    const text = String(raw || '').trim();
    if (!text) return null;
    try {
        return unwrapCards(JSON.parse(text));
    } catch {
        return null;
    }
}

/**
 * Mirrors questSchema.validateAndNormalizeCard for the two inline types.
 * @returns {{ valid: boolean, errors: string[], card: object|null }}
 */
export function normalizeInlineQuestCard(rawInput) {
    const raw = parseCardJson(rawInput);
    if (!raw || typeof raw !== 'object') {
        return { valid: false, errors: ['quest-card is not valid JSON.'], card: null };
    }
    const type = cleanText(raw.type);
    if (!INLINE_QUEST_TYPES.includes(type)) {
        return { valid: false, errors: [`Unsupported inline card type "${type}".`], card: null };
    }

    const errors = [];
    const hints = Array.isArray(raw.socraticHints)
        ? raw.socraticHints.map((h) => cleanText(h)).filter(Boolean).slice(0, 3)
        : [];
    const base = {
        id: cleanText(raw.id, 'inline_card'),
        type,
        title: cleanText(raw.title, type === 'active_recall' ? '主动回忆' : '随堂小题'),
        prompt: cleanText(raw.prompt),
        conceptLabel: cleanText(raw.conceptLabel, cleanText(raw.title, '核心概念')),
        socraticHints: hints,
        explanation: cleanText(raw.explanation),
    };

    if (type === 'choice_scaffold') {
        const options = Array.isArray(raw.options)
            ? raw.options.map((o, i) => ({
                id: cleanText(o?.id, `opt_${i + 1}`),
                label: cleanText(o?.label, String.fromCharCode(65 + i)),
                text: cleanText(o?.text),
                misconceptionTag: cleanText(o?.misconceptionTag),
                feedback: cleanText(o?.feedback),
            })).filter((o) => o.text)
            : [];
        const correctOptionId = cleanText(raw.correctOptionId);
        if (!base.prompt) errors.push('choice_scaffold requires prompt.');
        if (options.length < 2 || !correctOptionId) {
            errors.push('choice_scaffold requires options & correctOptionId.');
        } else if (!options.some((o) => o.id === correctOptionId)) {
            errors.push('choice_scaffold correctOptionId must match an option id.');
        }
        return {
            valid: errors.length === 0,
            errors,
            card: errors.length === 0 ? {
                ...base,
                contextExcerpt: cleanText(raw.contextExcerpt),
                options,
                correctOptionId,
            } : null,
        };
    }

    const front = cleanText(raw.front, base.prompt);
    const back = cleanText(raw.back);
    if (!front || !back) errors.push('active_recall requires front & back.');
    return {
        valid: errors.length === 0,
        errors,
        card: errors.length === 0 ? { ...base, prompt: base.prompt || front, front, back } : null,
    };
}

/**
 * Replaces complete ```quest-card fences with mount placeholders. Invalid
 * payloads are left untouched so they still render as a visible code block.
 */
export function transformInlineQuestFences(text) {
    if (typeof text !== 'string' || !text.includes('```quest-card')) return text;
    return text.replace(INLINE_QUEST_FENCE_REGEX, (match, body) => {
        const { valid, card } = normalizeInlineQuestCard(body);
        if (!valid) return match;
        const encoded = encodeURIComponent(JSON.stringify(card));
        return `\n<div class="unistudy-quest-card-placeholder" data-quest-card="${encoded}"></div>\n`;
    });
}

export function buildInlineQuestCardHtml(card) {
    const head = `
        <div class="unistudy-quest-card__head">
            <span class="unistudy-quest-card__badge">${card.type === 'active_recall' ? '主动回忆' : '随堂小题'}</span>
            <span class="unistudy-quest-card__title">${escapeHtml(card.title)}</span>
        </div>
        <div class="unistudy-quest-card__prompt">${escapeHtml(card.type === 'active_recall' ? card.front : card.prompt)}</div>`;

    const hints = card.socraticHints.length
        ? `<button type="button" class="unistudy-quest-card__btn unistudy-quest-card__hint-btn" data-unistudy-ui-button="true" data-quest-action="hint">看提示</button>
           <ol class="unistudy-quest-card__hints" hidden></ol>`
        : '';

    if (card.type === 'choice_scaffold') {
        const excerpt = card.contextExcerpt
            ? `<blockquote class="unistudy-quest-card__excerpt">${escapeHtml(card.contextExcerpt)}</blockquote>`
            : '';
        const options = card.options.map((o) => `
            <button type="button" class="unistudy-quest-card__option" data-unistudy-ui-button="true"
                data-quest-action="choose" data-option-id="${escapeHtml(o.id)}">
                <span class="unistudy-quest-card__option-label">${escapeHtml(o.label)}</span>
                <span class="unistudy-quest-card__option-text">${escapeHtml(o.text)}</span>
            </button>`).join('');
        return `${head}${excerpt}
            <div class="unistudy-quest-card__options">${options}</div>
            <div class="unistudy-quest-card__feedback" hidden></div>
            <div class="unistudy-quest-card__actions">${hints}</div>`;
    }

    const ratings = RECALL_RATINGS.map((r) => `
        <button type="button" class="unistudy-quest-card__btn" data-unistudy-ui-button="true"
            data-quest-action="rate" data-rating="${r.rating}">${r.label}</button>`).join('');
    return `${head}
        <div class="unistudy-quest-card__answer" hidden>${escapeHtml(card.back)}</div>
        <div class="unistudy-quest-card__actions">
            <button type="button" class="unistudy-quest-card__btn" data-unistudy-ui-button="true" data-quest-action="reveal">显示答案</button>
            ${hints}
        </div>
        <div class="unistudy-quest-card__ratings" hidden>${ratings}</div>
        <div class="unistudy-quest-card__feedback" hidden></div>`;
}

/** Draft text the learner can edit before sending. Pure for testing. */
export function buildChoiceDraftText(card, optionId) {
    const option = card.options.find((o) => o.id === optionId);
    if (!option) return '';
    const isCorrect = optionId === card.correctOptionId;
    const lines = [`【随堂小题】${card.title}`, `我选了 ${option.label}：${option.text}`];
    lines.push(isCorrect
        ? '我答对了，想确认一下我的思路是否完整。'
        : '我答错了，请用苏格拉底方式帮我找出误区，先别直接告诉我答案。');
    return lines.join('\n');
}

export function buildRecallDraftText(card, rating) {
    if (Number(rating) > 2) return '';
    return `【主动回忆】${card.title}\n「${card.front}」这题我${Number(rating) === 1 ? '没想起来' : '记得有点模糊'}，请换个角度帮我讲清楚，再给一道同类小练习。`;
}

function emit(documentObj, name, detail) {
    const win = documentObj?.defaultView;
    const EventCtor = win?.CustomEvent || (typeof CustomEvent !== 'undefined' ? CustomEvent : null);
    if (!EventCtor) return;
    documentObj.dispatchEvent(new EventCtor(name, { detail }));
}

function setFeedback(root, html, tone) {
    const fb = root.querySelector('.unistudy-quest-card__feedback');
    if (!fb) return;
    fb.innerHTML = html;
    fb.hidden = false;
    fb.dataset.tone = tone;
}

function bindCard(root, card) {
    const documentObj = root.ownerDocument;
    let hintIndex = 0;
    root.addEventListener('click', (event) => {
        const btn = event.target?.closest?.('[data-quest-action]');
        if (!btn || !root.contains(btn)) return;
        event.preventDefault();
        event.stopPropagation();
        const action = btn.dataset.questAction;

        if (action === 'hint') {
            const list = root.querySelector('.unistudy-quest-card__hints');
            if (!list || hintIndex >= card.socraticHints.length) return;
            const li = documentObj.createElement('li');
            li.textContent = card.socraticHints[hintIndex];
            list.appendChild(li);
            list.hidden = false;
            hintIndex += 1;
            if (hintIndex >= card.socraticHints.length) btn.disabled = true;
            return;
        }

        if (action === 'choose') {
            if (root.dataset.answered === 'true') return;
            root.dataset.answered = 'true';
            const optionId = btn.dataset.optionId;
            const option = card.options.find((o) => o.id === optionId);
            const isCorrect = optionId === card.correctOptionId;
            root.querySelectorAll('.unistudy-quest-card__option').forEach((el) => {
                el.disabled = true;
                if (el.dataset.optionId === card.correctOptionId) el.classList.add('is-correct');
            });
            btn.classList.add(isCorrect ? 'is-correct' : 'is-wrong', 'is-chosen');
            const detail = isCorrect ? (card.explanation || option?.feedback) : option?.feedback;
            setFeedback(
                root,
                `<strong>${isCorrect ? '答对了' : '再想想'}</strong>${detail ? `：${escapeHtml(detail)}` : ''}<div class="unistudy-quest-card__note">已把你的作答填进输入框，可修改后再发送。</div>`,
                isCorrect ? 'success' : 'warning',
            );
            emit(documentObj, INLINE_QUEST_DRAFT_EVENT, { text: buildChoiceDraftText(card, optionId), card, isCorrect });
            return;
        }

        if (action === 'reveal') {
            const answer = root.querySelector('.unistudy-quest-card__answer');
            const ratings = root.querySelector('.unistudy-quest-card__ratings');
            if (answer) answer.hidden = false;
            if (ratings) ratings.hidden = false;
            btn.hidden = true;
            return;
        }

        if (action === 'rate') {
            if (root.dataset.answered === 'true') return;
            root.dataset.answered = 'true';
            const rating = Number(btn.dataset.rating) || 1;
            root.querySelectorAll('[data-quest-action="rate"]').forEach((el) => { el.disabled = true; });
            btn.classList.add('is-chosen');
            emit(documentObj, INLINE_QUEST_FSRS_EVENT, {
                card: { title: card.title, front: card.front, back: card.back, rating },
            });
            const draft = buildRecallDraftText(card, rating);
            if (draft) emit(documentObj, INLINE_QUEST_DRAFT_EVENT, { text: draft, card });
            setFeedback(
                root,
                `已加入 FSRS 复习队列。${draft ? '<div class="unistudy-quest-card__note">已把追问填进输入框，可修改后再发送。</div>' : ''}`,
                'success',
            );
        }
    });
}

/** Mounts every pending placeholder inside a rendered message. Idempotent. */
export function mountInlineQuestCards(container) {
    if (!container?.querySelectorAll) return 0;
    let mounted = 0;
    container.querySelectorAll('.unistudy-quest-card-placeholder[data-quest-card]').forEach((el) => {
        let card = null;
        try {
            card = normalizeInlineQuestCard(JSON.parse(decodeURIComponent(el.dataset.questCard))).card;
        } catch {
            card = null;
        }
        if (!card) {
            el.remove();
            return;
        }
        el.className = 'unistudy-quest-card';
        el.dataset.questType = card.type;
        el.removeAttribute('data-quest-card');
        el.innerHTML = buildInlineQuestCardHtml(card);
        bindCard(el, card);
        mounted += 1;
    });
    return mounted;
}
