/**
 * "错题本": every question the student got wrong, grouped by subject and
 * knowledge point, with the question, what the student answered and the right
 * way to think about it. Shown on the review page and exported as a PDF.
 *
 * Sources:
 *   - review-log entries rated 1 or 2 from real practice (review, self-test, quest);
 *   - a card's `lastWrongAnswer`, written when a self-test or quest answer is
 *     wrong (quest choice cards have no log entry, so this is their only trace).
 *
 * Pure functions: no I/O, nothing is changed.
 */

const PRACTICE_SOURCES = new Set(['review', 'selftest', 'quest']);
export const MISTAKE_ANSWER_MAX = 300;
const DEFAULT_LIMIT = 80;

function clip(value, max = MISTAKE_ANSWER_MAX) {
    const text = String(value ?? '').replace(/\s+/g, ' ').trim();
    return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

/**
 * The card's new `lastWrongAnswer` after one more wrong answer.
 * { text, source, at, count, tag? }
 */
export function noteWrongAnswer(card = {}, { text = '', source = '', at = Date.now(), tag = '' } = {}) {
    const previous = card?.lastWrongAnswer && typeof card.lastWrongAnswer === 'object' ? card.lastWrongAnswer : null;
    const note = {
        text: clip(text),
        source: clip(source, 20),
        at: Number(at) || Date.now(),
        count: (Number(previous?.count) || 0) + 1,
    };
    const cleanTag = clip(tag, 60);
    if (cleanTag) note.tag = cleanTag;
    return note;
}

/** What the student picked on a quest card, in words. */
export function describeQuestAnswer(card = {}, answer = {}) {
    const a = answer && typeof answer === 'object' ? answer : {};
    const optionText = (options, id) => {
        const opt = (Array.isArray(options) ? options : []).find((o) => String(o?.id) === String(id));
        if (!opt) return '';
        return [opt.label, opt.text].filter(Boolean).join('. ');
    };
    switch (card?.type) {
        case 'choice_scaffold':
            return clip(optionText(card.options, a.optionId || a.value));
        case 'interactive_lab':
            return clip(optionText(card.checkQuestion?.options, a.optionId));
        case 'spot_bug': {
            const step = (card.steps || []).find((s) => String(s?.id) === String(a.stepId));
            const fix = (card.fixOptions || []).find((f) => String(f?.id) === String(a.fixId));
            const parts = [];
            if (step) parts.push(`认为错在${step.label || ''}：${step.content || ''}`);
            if (fix) parts.push(`改成：${fix.text || ''}`);
            return clip(parts.join('；'));
        }
        case 'assemble': {
            const byId = new Map((card.tokens || []).map((t) => [String(t?.id), t?.text]));
            const order = Array.isArray(a.order) ? a.order.map((id) => byId.get(String(id))).filter(Boolean) : [];
            return clip(order.join(' '));
        }
        case 'active_recall':
            return Number(a.rating) === 1 ? '没想起来' : '想得有点模糊';
        default:
            return clip(a.text || '');
    }
}

/** What the student wrote or picked on a self-test question. */
export function describeSelfTestAnswer(row = {}) {
    const response = row?.response || {};
    if (row?.type === 'choice' && Number.isInteger(response.selectedIndex)) {
        return clip((row.options || [])[response.selectedIndex] || '');
    }
    return clip(response.text || '');
}

function fallbackAnswer(source, rating) {
    if (source === 'review') return Number(rating) === 1 ? '复习时没想起来' : '复习时记得有点模糊';
    if (source === 'selftest') return '自测时答错';
    return '做题时答错';
}

/**
 * @param {{ reviewLog?: object[], cards?: object[], keepEntry?: (entry: object) => boolean, now?: number, limit?: number }} input
 * keepEntry decides which cards belong (subject filter, no example cards); it
 * is called with log entries and with { cardId } for cards.
 * Returns { empty, total, fixedCount, subjects: [{ subject, count, concepts: [{ label, items }] }] }.
 */
export function buildMistakeBook({ reviewLog = [], cards = [], keepEntry = () => true, now = Date.now(), limit = DEFAULT_LIMIT } = {}) {
    const cardById = new Map((Array.isArray(cards) ? cards : []).filter((c) => c?.id).map((card) => [card.id, card]));
    const perCard = new Map();
    const touch = (cardId) => {
        let row = perCard.get(cardId);
        if (!row) {
            row = { misses: 0, lastMissAt: 0, lastMissSource: '', lastMissRating: 0, lastPracticeAt: 0, lastPracticeOk: false };
            perCard.set(cardId, row);
        }
        return row;
    };

    for (const entry of Array.isArray(reviewLog) ? reviewLog : []) {
        if (!entry || entry.deleted || entry.demo || !cardById.has(entry.cardId)) continue;
        if (!PRACTICE_SOURCES.has(entry.source) || !keepEntry(entry)) continue;
        const at = Number(entry.at) || 0;
        if (at > now) continue;
        const rating = Number(entry.rating);
        const row = touch(entry.cardId);
        if (at >= row.lastPracticeAt) {
            row.lastPracticeAt = at;
            row.lastPracticeOk = rating >= 3;
        }
        if (rating <= 2) {
            row.misses += 1;
            if (at >= row.lastMissAt) {
                row.lastMissAt = at;
                row.lastMissSource = entry.source;
                row.lastMissRating = rating;
            }
        }
    }

    for (const card of cardById.values()) {
        const wrong = card.lastWrongAnswer;
        if (!wrong || !keepEntry({ cardId: card.id })) continue;
        const row = touch(card.id);
        row.misses = Math.max(row.misses, Number(wrong.count) || 1);
        const at = Number(wrong.at) || 0;
        if (at > row.lastMissAt) {
            row.lastMissAt = at;
            row.lastMissSource = wrong.source || row.lastMissSource;
        }
    }

    const items = [];
    for (const [cardId, row] of perCard) {
        if (row.misses === 0) continue;
        const card = cardById.get(cardId);
        const question = clip(card.front, 400);
        if (!question) continue;
        const wrong = card.lastWrongAnswer;
        const myAnswer = wrong?.text && Number(wrong.at) >= row.lastMissAt - 60_000
            ? wrong.text
            : fallbackAnswer(row.lastMissSource, row.lastMissRating);
        const tags = [...new Set([...(card.misconceptionTags || []), wrong?.tag].filter(Boolean).map((t) => clip(t, 60)))];
        items.push({
            cardId,
            subject: clip(card.subject, 20) || '综合',
            concept: clip(card.conceptLabel, 40) || '其他',
            question,
            myAnswer,
            correct: clip(card.back || card.explanation, 600),
            tags,
            misses: row.misses,
            lastAt: row.lastMissAt,
            // Answered right after the last miss: kept, but marked as fixed.
            fixed: row.lastPracticeOk && row.lastPracticeAt > row.lastMissAt,
        });
    }

    items.sort((a, b) => (Number(a.fixed) - Number(b.fixed)) || (b.lastAt - a.lastAt));
    const kept = items.slice(0, Math.max(1, Number(limit) || DEFAULT_LIMIT));

    const subjects = new Map();
    for (const item of kept) {
        const subject = subjects.get(item.subject) || { subject: item.subject, count: 0, concepts: new Map() };
        subject.count += 1;
        const concept = subject.concepts.get(item.concept) || { label: item.concept, items: [] };
        concept.items.push(item);
        subject.concepts.set(item.concept, concept);
        subjects.set(item.subject, subject);
    }

    return {
        empty: kept.length === 0,
        total: items.length,
        shown: kept.length,
        fixedCount: items.filter((item) => item.fixed).length,
        subjects: [...subjects.values()]
            .sort((a, b) => b.count - a.count)
            .map((s) => ({ subject: s.subject, count: s.count, concepts: [...s.concepts.values()] })),
    };
}

function escapeHtml(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function formatDate(ts) {
    if (!ts) return '';
    const d = new Date(ts);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/**
 * A printable page for the PDF export. No scripts, no outside resources.
 * richText ({ render, css }, from main/utils/printRichText.js) renders the
 * Markdown/LaTeX in questions and answers; without it the text is printed as is.
 */
export function buildMistakeBookHtml(book = {}, { generatedAt = Date.now(), richText = null } = {}) {
    const subjects = Array.isArray(book?.subjects) ? book.subjects : [];
    const rich = typeof richText?.render === 'function' ? richText.render : escapeHtml;
    const richCss = typeof richText?.css === 'string' ? richText.css.replace(/<\/style/gi, '') : '';
    const body = subjects.map((subject) => `
        <h2>${escapeHtml(subject.subject)} <small>${Number(subject.count) || 0} 题</small></h2>
        ${(subject.concepts || []).map((concept) => `
        <h3>${escapeHtml(concept.label)}</h3>
        ${(concept.items || []).map((item, index) => `
        <section class="item">
            <p class="q"><b>${index + 1}.</b> ${rich(item.question)}</p>
            <p><span class="k">我的答案</span>${rich(item.myAnswer)}</p>
            <p><span class="k">正确思路</span>${item.correct ? rich(item.correct) : '（还没有记下，可以问问老师）'}</p>
            ${item.tags?.length ? `<p><span class="k">容易错在</span>${item.tags.map(escapeHtml).join('、')}</p>` : ''}
            <p class="meta">错过 ${Number(item.misses) || 1} 次 · 最近 ${formatDate(item.lastAt)}${item.fixed ? ' · 后来答对了' : ''}</p>
        </section>`).join('')}`).join('')}`).join('');
    return `<!DOCTYPE html>
<html lang="zh-CN"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'${richCss ? '; font-src file:' : ''}">
<title>错题本</title>
<style>
  body { font-family: "Microsoft YaHei", "PingFang SC", "Noto Sans CJK SC", sans-serif; color: #222; margin: 0; font-size: 12px; line-height: 1.6; }
  h1 { font-size: 20px; margin: 0 0 4px; }
  h2 { font-size: 16px; margin: 18px 0 6px; padding-bottom: 4px; border-bottom: 1px solid #999; }
  h2 small { font-size: 11px; color: #666; font-weight: normal; }
  h3 { font-size: 13px; margin: 12px 0 4px; color: #444; }
  .item { border: 1px solid #ddd; border-radius: 6px; padding: 8px 10px; margin: 0 0 8px; break-inside: avoid; }
  .item p { margin: 2px 0; }
  .q { font-weight: 600; }
  .k { display: inline-block; min-width: 4.5em; color: #666; margin-right: 6px; }
  .meta { color: #888; font-size: 10px; }
  .lead { color: #666; margin: 0 0 8px; }
  .item code { font-family: Consolas, "Courier New", monospace; background: #f3f3f3; padding: 0 3px; border-radius: 3px; }
  .item .katex-display { margin: 4px 0; }
</style>${richCss ? `
<style>${richCss}</style>` : ''}</head>
<body>
<h1>错题本</h1>
<p class="lead">导出于 ${formatDate(generatedAt)} · 共 ${Number(book?.shown) || 0} 题${Number(book?.total) > Number(book?.shown) ? `（最近的 ${Number(book.shown)} 题，共 ${Number(book.total)} 题）` : ''}</p>
${body || '<p>还没有错题。</p>'}
</body></html>`;
}

export function mistakeBookFileName(date = new Date()) {
    const pad = (n) => String(n).padStart(2, '0');
    return `UniStudy-错题本-${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}.pdf`;
}
