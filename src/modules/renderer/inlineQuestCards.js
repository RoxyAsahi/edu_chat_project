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
 * ratings go to the existing DSH FSRS queue.
 *
 * Learning guardrails (additive, card JSON unchanged):
 *  - the learner first estimates their confidence; options / "显示答案" unlock
 *    only after that, and feedback compares the estimate with the result;
 *  - on choice cards hints unlock only after a first attempt, and a first wrong
 *    pick (3+ options) gets one retry before the correct option is revealed;
 *  - choice results are scheduled in FSRS too, and any retry or hint caps the
 *    rating at "模糊" so a crutch never counts as a clean recall. Both are emitted as DOM events
 * (`unistudy:inline-quest-draft`, `unistudy:inline-quest-fsrs`) that the shell
 * wires to the composer and `chatAPI.dshFsrsRecordCard`.
 */

import { attachPretestSummary, markPretestCard, pretestDotTone } from './pretestSummary.js';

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

export const CONFIDENCE_LEVELS = Object.freeze([
    { id: 'low', label: '没把握' },
    { id: 'mid', label: '有点把握' },
    { id: 'high', label: '很有把握' },
]);

export function confidenceLabel(id) {
    return CONFIDENCE_LEVELS.find((level) => level.id === id)?.label || '';
}

/**
 * Compares the learner's up-front estimate with what happened.
 * @param {'low'|'mid'|'high'} confidence
 * @param {boolean} success correct on the first try / recalled clearly
 * @returns {{ tone: string, text: string } | null}
 */
export function describeCalibration(confidence, success) {
    if (confidence === 'high' && !success) {
        return { tone: 'warning', text: '你很有把握却没答好，这种“以为会了”的地方最值得补，已经排进复习。' };
    }
    if (confidence === 'low' && success) {
        return { tone: 'success', text: '比你以为的掌握得好，下次可以多相信自己一点。' };
    }
    if (confidence === 'high' && success) {
        return { tone: 'success', text: '判断很准，把握和结果一致。' };
    }
    if (confidence === 'low' && !success) {
        return { tone: 'neutral', text: '你也觉得没把握，判断是准的，先把这个点弄懂。' };
    }
    return null;
}

/** A first wrong pick gets a retry only when a retry is still a real choice. */
export function allowsChoiceRetry(card) {
    // Pretest cards diagnose the starting point, so the first pick counts.
    if (card?.pretest) return false;
    return Array.isArray(card?.options) && card.options.length >= 3;
}

// Pretest ("先测一测"): several cards in one reply; each result is appended
// as one numbered line under a shared header so the learner sends once.
export const PRETEST_DRAFT_HEADER = '【前测结果】请根据下面的结果判断我的起点，再安排讲解顺序（全部做完再发送）';

const PRETEST_GRADES = ['小学', '初中', '高中', '大学', '自学'];

/** profile = { grade, subject } from the onboarding chips; both optional. */
export function buildPretestRequest(profile = {}) {
    const grade = PRETEST_GRADES.includes(profile?.grade) ? profile.grade : '';
    const subject = typeof profile?.subject === 'string' ? profile.subject.trim().slice(0, 12) : '';
    const about = [
        grade ? (grade === '自学' ? '我是自学' : `我是${grade}${grade === '大学' ? '生' : '学生'}`) : '',
        subject ? `科目是${subject}` : '',
    ].filter(Boolean).join('，');
    const level = grade ? '，难度按我的学段来' : '';
    return `我刚开始学一个新话题${about ? `（${about}）` : ''}，请先给我做个前测：出 3–5 道从易到难的小题，覆盖不同知识点${level}，先别讲解。我猜错也没关系，做完会把结果发给你。我想学的是：`;
}

/** One result line for a finished pretest card. Pure for testing. */
export function buildPretestLine(card, { isCorrect = false, confidence = '', rating = 0 } = {}) {
    const concept = card.conceptTag ? `（${card.conceptTag}）` : '';
    const level = confidenceLabel(confidence);
    let result;
    if (card.type === 'choice_scaffold') {
        result = isCorrect ? '答对' : '答错';
    } else {
        result = RECALL_RATINGS.find((r) => r.rating === Number(rating))?.label || '忘了';
    }
    return `${card.title}${concept}：${result}${level ? `，作答前把握：${level}` : ''}`;
}

/**
 * Variant practice: after a miss, ask for a new card on the same concept with
 * different surface features, so the learner practises the idea rather than
 * memorising this one answer. Pure for testing.
 */
export function buildVariantRequest(card, { wrongOptionText = '' } = {}) {
    const concept = card.conceptTag || card.title;
    const question = card.type === 'active_recall' ? card.front : card.prompt;
    const lines = [`【变式练习】${concept}`];
    lines.push(`刚才这题我没做好：「${question}」${wrongOptionText ? `（我选了：${wrongOptionText}）` : ''}`);
    lines.push('请出一道变式题：考同一个知识点，但换数字、换情境或换问法，先别讲解，用题卡给我。');
    return lines.join('\n');
}

export function variantButtonHtml() {
    return '<button type="button" class="unistudy-quest-card__btn" data-unistudy-ui-button="true" data-quest-action="variant" hidden>来道变式题</button>';
}

/** Appends a pretest line to the composer text, starting the list if needed. */
export function mergePretestDraft(current, line) {
    const text = String(current || '').trim();
    if (!line) return text;
    if (!text.startsWith(PRETEST_DRAFT_HEADER)) return `${PRETEST_DRAFT_HEADER}\n1. ${line}`;
    const count = text.split('\n').filter((l) => /^\d+\. /.test(l)).length;
    return `${text}\n${count + 1}. ${line}`;
}

/** FSRS rating (1-4) for a finished choice card. Pure for testing. */
export function choiceFsrsRating({ isCorrect, attempts = 1, confidence = '', hintsUsed = 0 } = {}) {
    if (!isCorrect) return 1;
    if (attempts > 1 || hintsUsed > 0 || confidence === 'low') return 2;
    return 3;
}

/** Recall self-rating, capped at "模糊" when hints were used. */
export function recallFsrsRating(rating, hintsUsed = 0) {
    const value = Math.min(4, Math.max(1, Number(rating) || 1));
    return hintsUsed > 0 ? Math.min(value, 2) : value;
}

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
        // Only an explicit tag from the model groups cards into one concept.
        // Re-normalizing an already-normalized card keeps its tag (or lack of one).
        conceptTag: cleanText(typeof raw.conceptTag === 'string' ? raw.conceptTag : raw.conceptLabel).slice(0, 40),
        socraticHints: hints,
        explanation: cleanText(raw.explanation),
        pretest: raw.pretest === true,
        // Set when the card re-asks an existing FSRS card (e.g. a /today review),
        // so the rating goes back to that card even if the question was reworded.
        reviewCardId: cleanText(raw.reviewCardId).slice(0, 120),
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
            <span class="unistudy-quest-card__badge">${card.pretest ? '前测' : (card.type === 'active_recall' ? '主动回忆' : '随堂小题')}</span>
            <span class="unistudy-quest-card__title">${escapeHtml(card.title)}</span>
        </div>
        <div class="unistudy-quest-card__prompt">${escapeHtml(card.type === 'active_recall' ? card.front : card.prompt)}</div>`;

    const isChoice = card.type === 'choice_scaffold';
    const hints = card.socraticHints.length
        ? `<button type="button" class="unistudy-quest-card__btn unistudy-quest-card__hint-btn" data-unistudy-ui-button="true" data-quest-action="hint" disabled>${isChoice ? '答一次后可看提示' : '看提示'}</button>
           <ol class="unistudy-quest-card__hints" tabindex="-1" hidden></ol>`
        : '';
    const confidence = `
        <div class="unistudy-quest-card__confidence" role="group" aria-label="作答把握">
            <span class="unistudy-quest-card__confidence-label">${isChoice ? '作答前，先估一下把握：' : '翻答案前，先估一下把握：'}</span>
            ${CONFIDENCE_LEVELS.map((level) => `<button type="button" class="unistudy-quest-card__btn" data-unistudy-ui-button="true"
                data-quest-action="confidence" data-confidence="${level.id}">${level.label}</button>`).join('')}
        </div>`;

    if (card.type === 'choice_scaffold') {
        const excerpt = card.contextExcerpt
            ? `<blockquote class="unistudy-quest-card__excerpt">${escapeHtml(card.contextExcerpt)}</blockquote>`
            : '';
        const options = card.options.map((o) => `
            <button type="button" class="unistudy-quest-card__option" data-unistudy-ui-button="true"
                data-quest-action="choose" data-option-id="${escapeHtml(o.id)}" disabled>
                <span class="unistudy-quest-card__option-label">${escapeHtml(o.label)}</span>
                <span class="unistudy-quest-card__option-text">${escapeHtml(o.text)}</span>
            </button>`).join('');
        return `${head}${excerpt}${confidence}
            <div class="unistudy-quest-card__options">${options}</div>
            <div class="unistudy-quest-card__feedback" aria-live="polite" tabindex="-1" hidden></div>
            <div class="unistudy-quest-card__actions">${hints}${variantButtonHtml()}</div>`;
    }

    const ratings = RECALL_RATINGS.map((r) => `
        <button type="button" class="unistudy-quest-card__btn" data-unistudy-ui-button="true"
            data-quest-action="rate" data-rating="${r.rating}">${r.label}</button>`).join('');
    return `${head}${confidence}
        <div class="unistudy-quest-card__answer" hidden>${escapeHtml(card.back)}</div>
        <div class="unistudy-quest-card__actions">
            <button type="button" class="unistudy-quest-card__btn" data-unistudy-ui-button="true" data-quest-action="reveal" disabled>显示答案</button>
            ${hints}
            ${variantButtonHtml()}
        </div>
        <div class="unistudy-quest-card__ratings" hidden>${ratings}</div>
        <div class="unistudy-quest-card__feedback" aria-live="polite" tabindex="-1" hidden></div>`;
}

/** Draft text the learner can edit before sending. Pure for testing. */
export function buildChoiceDraftText(card, optionId, { confidence = '', attempts = 1, firstWrongOptionId = '' } = {}) {
    const option = card.options.find((o) => o.id === optionId);
    if (!option) return '';
    const isCorrect = optionId === card.correctOptionId;
    const lines = [`【随堂小题】${card.title}`];
    const firstWrong = attempts > 1 ? card.options.find((o) => o.id === firstWrongOptionId) : null;
    if (firstWrong) lines.push(`我第一次选了 ${firstWrong.label}：${firstWrong.text}`);
    lines.push(`我${firstWrong ? '第二次' : ''}选了 ${option.label}：${option.text}`);
    const level = confidenceLabel(confidence);
    if (level) lines.push(`作答前我的把握：${level}`);
    if (isCorrect && attempts > 1) {
        lines.push('第二次才答对，想弄清楚我第一次错在哪里。');
    } else if (isCorrect) {
        lines.push('我答对了，想确认一下我的思路是否完整。');
    } else if (confidence === 'high') {
        lines.push('我答错了，而且原本很有把握。请用苏格拉底方式帮我找出是哪一步想错了，先别直接告诉我答案。');
    } else {
        lines.push('我答错了，请用苏格拉底方式帮我找出误区，先别直接告诉我答案。');
    }
    return lines.join('\n');
}

export function buildRecallDraftText(card, rating, { confidence = '' } = {}) {
    if (Number(rating) > 2) return '';
    const surprised = confidence === 'high' ? '我原本以为自己记得，' : '';
    return `【主动回忆】${card.title}\n「${card.front}」这题${surprised}我${Number(rating) === 1 ? '没想起来' : '记得有点模糊'}，请换个角度帮我讲清楚，再给一道同类小练习。`;
}

function calibrationHtml(confidence, success) {
    const result = describeCalibration(confidence, success);
    return result
        ? `<div class="unistudy-quest-card__calibration" data-tone="${result.tone}">${escapeHtml(result.text)}</div>`
        : '';
}

function buildChoiceReviewBack(card) {
    const correct = card.options.find((o) => o.id === card.correctOptionId);
    const answer = correct ? `${correct.label}. ${correct.text}` : '';
    return [answer, card.explanation].filter(Boolean).join('\n');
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

function unlockHints(root) {
    const btn = root.querySelector('[data-quest-action="hint"]');
    if (!btn || btn.dataset.exhausted === 'true') return;
    btn.disabled = false;
    btn.textContent = '看提示';
}

function showVariantButton(root) {
    const btn = root.querySelector('[data-quest-action="variant"]');
    if (btn) btn.hidden = false;
}

/**
 * 被点的按钮马上会变成禁用或隐藏，焦点会掉回页面顶部；键盘用户得从头再按 Tab。
 * 只在焦点原本就在这张卡里时才挪，避免抢走输入框等别处的焦点。
 */
function keepFocusInCard(root, target) {
    const doc = root.ownerDocument;
    const active = doc?.activeElement;
    if (active && active !== doc.body && !root.contains(active)) return;
    const el = typeof target === 'string' ? root.querySelector(target) : target;
    if (!el || el.hidden || el.disabled) return;
    el.focus?.({ preventScroll: true });
}

function focusFeedbackOrVariant(root) {
    const variant = root.querySelector('[data-quest-action="variant"]');
    if (variant && !variant.hidden && !variant.disabled) {
        keepFocusInCard(root, variant);
        return;
    }
    keepFocusInCard(root, '.unistudy-quest-card__feedback');
}

function bindCard(root, card) {
    let missedOptionText = '';
    const documentObj = root.ownerDocument;
    let hintIndex = 0;
    let confidence = '';
    let attempts = 0;
    let firstWrongOptionId = '';
    root.addEventListener('click', (event) => {
        const btn = event.target?.closest?.('[data-quest-action]');
        if (!btn || !root.contains(btn)) return;
        event.preventDefault();
        event.stopPropagation();
        if (btn.disabled) return;
        const action = btn.dataset.questAction;

        if (action === 'confidence') {
            if (confidence) return;
            confidence = btn.dataset.confidence || 'mid';
            root.dataset.confidence = confidence;
            root.querySelectorAll('[data-quest-action="confidence"]').forEach((el) => { el.disabled = true; });
            btn.classList.add('is-chosen');
            if (card.type === 'choice_scaffold') {
                root.querySelectorAll('.unistudy-quest-card__option').forEach((el) => { el.disabled = false; });
                keepFocusInCard(root, '.unistudy-quest-card__option');
            } else {
                const reveal = root.querySelector('[data-quest-action="reveal"]');
                if (reveal) reveal.disabled = false;
                unlockHints(root);
                keepFocusInCard(root, reveal);
            }
            return;
        }

        if (action === 'variant') {
            emit(documentObj, INLINE_QUEST_DRAFT_EVENT, {
                text: buildVariantRequest(card, { wrongOptionText: missedOptionText }),
                card,
                variant: true,
            });
            btn.disabled = true;
            btn.textContent = '已填进输入框';
            keepFocusInCard(root, '.unistudy-quest-card__feedback');
            return;
        }

        if (action === 'hint') {
            const list = root.querySelector('.unistudy-quest-card__hints');
            if (!list || hintIndex >= card.socraticHints.length) return;
            const li = documentObj.createElement('li');
            li.textContent = card.socraticHints[hintIndex];
            list.appendChild(li);
            list.hidden = false;
            hintIndex += 1;
            if (hintIndex >= card.socraticHints.length) {
                btn.disabled = true;
                btn.dataset.exhausted = 'true';
                keepFocusInCard(root, list);
            }
            return;
        }

        if (action === 'choose') {
            if (!confidence || root.dataset.answered === 'true') return;
            attempts += 1;
            const optionId = btn.dataset.optionId;
            const option = card.options.find((o) => o.id === optionId);
            const isCorrect = optionId === card.correctOptionId;

            if (!isCorrect && attempts === 1 && allowsChoiceRetry(card)) {
                firstWrongOptionId = optionId;
                btn.disabled = true;
                btn.classList.add('is-wrong', 'is-chosen');
                unlockHints(root);
                setFeedback(
                    root,
                    `<strong>再想想</strong>${option?.feedback ? `：${escapeHtml(option.feedback)}` : ''}<div class="unistudy-quest-card__note">还有一次机会${card.socraticHints.length ? '，可以先看提示' : ''}，再选一次。</div>`,
                    'warning',
                );
                keepFocusInCard(root, '.unistudy-quest-card__option:not(:disabled)');
                return;
            }

            root.dataset.answered = 'true';
            root.querySelectorAll('.unistudy-quest-card__option').forEach((el) => {
                el.disabled = true;
                if (el.dataset.optionId === card.correctOptionId) el.classList.add('is-correct');
            });
            btn.classList.add(isCorrect ? 'is-correct' : 'is-wrong', 'is-chosen');
            unlockHints(root);
            const detail = isCorrect ? (card.explanation || option?.feedback) : option?.feedback;
            const firstTry = isCorrect && attempts === 1;
            if (!isCorrect && !card.pretest) {
                missedOptionText = option?.text || '';
                showVariantButton(root);
            }
            const note = card.pretest
                ? '已记进前测结果，全部做完再发送。猜错也有用，带着问题听讲记得更牢。'
                : '已排进复习；你的作答已填进输入框，可修改后再发送。';
            setFeedback(
                root,
                `<strong>${isCorrect ? (firstTry ? '答对了' : '这次对了') : (attempts > 1 ? '两次都没选对' : '再想想')}</strong>${detail ? `：${escapeHtml(detail)}` : ''}${calibrationHtml(confidence, firstTry)}<div class="unistudy-quest-card__note">${note}</div>`,
                isCorrect ? 'success' : 'warning',
            );
            focusFeedbackOrVariant(root);
            if (card.pretest) {
                const line = buildPretestLine(card, { isCorrect, confidence });
                emit(documentObj, INLINE_QUEST_DRAFT_EVENT, { text: line, pretestLine: line, card, isCorrect, confidence });
                markPretestCard(root, pretestDotTone({ type: card.type, isCorrect, confidence }));
            } else {
                emit(documentObj, INLINE_QUEST_DRAFT_EVENT, {
                    text: buildChoiceDraftText(card, optionId, { confidence, attempts, firstWrongOptionId }),
                    card,
                    isCorrect,
                });
            }
            // The wrong option the learner picked (finally, or on the first try) names the error cause.
            const wrongOption = !isCorrect
                ? option
                : (attempts > 1 ? card.options.find((o) => o.id === firstWrongOptionId) : null);
            emit(documentObj, INLINE_QUEST_FSRS_EVENT, {
                card: {
                    title: card.title,
                    conceptLabel: card.conceptTag,
                    reviewCardId: card.reviewCardId,
                    front: card.prompt,
                    back: buildChoiceReviewBack(card),
                    rating: choiceFsrsRating({ isCorrect, attempts, confidence, hintsUsed: hintIndex }),
                    confidence,
                    misconceptionTag: wrongOption?.misconceptionTag || '',
                    source: card.pretest ? 'pretest' : 'review',
                },
            });
            return;
        }

        if (action === 'reveal') {
            if (!confidence) return;
            const answer = root.querySelector('.unistudy-quest-card__answer');
            const ratings = root.querySelector('.unistudy-quest-card__ratings');
            if (answer) answer.hidden = false;
            if (ratings) ratings.hidden = false;
            btn.hidden = true;
            keepFocusInCard(root, '[data-quest-action="rate"]');
            return;
        }

        if (action === 'rate') {
            if (root.dataset.answered === 'true') return;
            root.dataset.answered = 'true';
            const selfRating = Number(btn.dataset.rating) || 1;
            const rating = recallFsrsRating(selfRating, hintIndex);
            root.querySelectorAll('[data-quest-action="rate"]').forEach((el) => { el.disabled = true; });
            btn.classList.add('is-chosen');
            emit(documentObj, INLINE_QUEST_FSRS_EVENT, {
                card: { title: card.title, conceptLabel: card.conceptTag, reviewCardId: card.reviewCardId, front: card.front, back: card.back, rating, confidence, source: card.pretest ? 'pretest' : 'review' },
            });
            const cappedNote = rating < selfRating ? '看过提示，这次按“模糊”排期。' : '';
            if (rating <= 2 && !card.pretest) showVariantButton(root);
            if (card.pretest) {
                const line = buildPretestLine(card, { confidence, rating });
                emit(documentObj, INLINE_QUEST_DRAFT_EVENT, { text: line, pretestLine: line, card, rating, confidence });
                markPretestCard(root, pretestDotTone({ type: card.type, rating, confidence }));
                setFeedback(
                    root,
                    `已加入复习，到时间会提醒你。${cappedNote}${calibrationHtml(confidence, rating >= 3)}<div class="unistudy-quest-card__note">已记进前测结果，全部做完再发送。</div>`,
                    'success',
                );
                focusFeedbackOrVariant(root);
                return;
            }
            const draft = buildRecallDraftText(card, rating, { confidence });
            if (draft) emit(documentObj, INLINE_QUEST_DRAFT_EVENT, { text: draft, card });
            setFeedback(
                root,
                `已加入复习，到时间会提醒你。${cappedNote}${calibrationHtml(confidence, rating >= 3)}${draft ? '<div class="unistudy-quest-card__note">已把追问填进输入框，可修改后再发送。</div>' : ''}`,
                'success',
            );
            focusFeedbackOrVariant(root);
        }
    });
}

/** Mounts every pending placeholder inside a rendered message. Idempotent. */
export function mountInlineQuestCards(container) {
    if (!container?.querySelectorAll) return 0;
    let mounted = 0;
    const pretestRoots = [];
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
        if (card.pretest) {
            el.dataset.pretestTitle = card.title || '';
            pretestRoots.push(el);
        }
        mounted += 1;
    });
    if (pretestRoots.length) attachPretestSummary(container, pretestRoots);
    return mounted;
}
