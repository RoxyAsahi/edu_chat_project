/**
 * "错题本" on the review page. The list comes from the main-process dashboard
 * (dsh/mistakeBook.mjs); this file only draws it and builds the draft for
 * "问老师". The export button asks main for a PDF; nothing is sent to a tutor.
 * Returns '' when there are no wrong answers yet, so new students see no change.
 */

import { unicoArtHtml } from '../dom/unicoArt.js';

const PREVIEW_COUNT = 3;

function escapeMistakeHtml(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

/** Every item in display order, so a button index finds its item. */
export function flattenMistakeBook(book) {
    const out = [];
    for (const subject of Array.isArray(book?.subjects) ? book.subjects : []) {
        for (const concept of Array.isArray(subject?.concepts) ? subject.concepts : []) {
            for (const item of Array.isArray(concept?.items) ? concept.items : []) out.push(item);
        }
    }
    return out;
}

/** The draft for "问老师": start from the student's thinking, not the answer. */
export function mistakeAskPrompt(item = {}) {
    const question = String(item.question || '').trim();
    if (!question) return '';
    const mine = String(item.myAnswer || '').trim();
    return `这道题我之前做错了：${question}${mine ? `\n我当时的答案：${mine}` : ''}\n先别直接讲答案：先问问我现在怎么想，再帮我找到错在哪一步，最后出一道同类题让我再试一次。`;
}

/** Anti-answer-memorization isomorphic variant prompt (inspired by DeepStudent Exam Sprint `isVariant`). */
export function mistakeVariantPrompt(item = {}) {
    const question = String(item.question || '').trim();
    if (!question) return '';
    const tags = Array.isArray(item.tags) && item.tags.length ? item.tags.join('、') : '';
    return `【同构变式防背答案训练】我之前反复错过这道题：${question}${tags ? `\n易错点：${tags}` : ''}\n请不要出原题，而是保留完全相同的核心考点与解题模型，替换具体数字、情境或设问角度，出一道 1 分钟内能做的同构变式题（用 1 张 quest-card 展示），等我作答后再核对思路。`;
}

function buildItem(item, index) {
    const misses = Number(item.misses) || 1;
    const tags = Array.isArray(item.tags) && item.tags.length
        ? `<p class="fsrs-mistake__row"><span>容易错在</span>${item.tags.map(escapeMistakeHtml).join('、')}</p>`
        : '';
    return `
        <li class="fsrs-mistake__item${item.fixed ? ' fsrs-mistake__item--fixed' : ''}">
            <p class="fsrs-mistake__question">${escapeMistakeHtml(item.question)}</p>
            <p class="fsrs-mistake__row"><span>我的答案</span>${escapeMistakeHtml(item.myAnswer)}</p>
            <p class="fsrs-mistake__row"><span>正确思路</span>${escapeMistakeHtml(item.correct || '还没有记下，可以问问老师')}</p>
            ${tags}
            <div class="fsrs-mistake__foot">
                <small>错过 ${misses} 次${misses >= 2 && !item.fixed ? ' · 建议换变式重练' : ''}${item.fixed ? ' · 后来答对了' : ''}</small>
                <div class="fsrs-mistake__actions">
                    <button type="button" class="ghost-button fsrs-next-step__btn" data-fsrs-mistake-variant="${index}" title="换数字与条件出同考点变式题，防止只背答案选项">
                        <span>出变式题</span>
                    </button>
                    <button type="button" class="ghost-button fsrs-next-step__btn" data-fsrs-mistake-ask="${index}" title="把这道题填进输入框，确认后再发送">
                        <span>问老师</span>
                    </button>
                </div>
            </div>
        </li>`;
}

export function buildMistakeBookMarkup(dashboard = {}) {
    const book = dashboard?.mistakeBook;
    if (!book || book.empty) return '';
    const flat = flattenMistakeBook(book);
    const indexOf = new Map(flat.map((item, i) => [item, i]));
    const preview = flat.filter((item) => !item.fixed).slice(0, PREVIEW_COUNT);
    const open = Number(book.shown || flat.length) - Number(book.fixedCount || 0);
    const headline = open > 0
        ? `还有 ${open} 道题没改过来${book.fixedCount ? `，${book.fixedCount} 道后来答对了` : ''}。`
        : `错过的 ${flat.length} 道题后来都答对了。`;
    const groups = (book.subjects || []).map((subject) => `
        <div class="fsrs-mistake__subject">
            <h4>${escapeMistakeHtml(subject.subject)} <small>${Number(subject.count) || 0} 题</small></h4>
            ${(subject.concepts || []).map((concept) => `
            <h5>${escapeMistakeHtml(concept.label)}</h5>
            <ol class="fsrs-mistake__list">${(concept.items || []).map((item) => buildItem(item, indexOf.get(item))).join('')}</ol>`).join('')}
        </div>`).join('');
    return `
        <section class="fsrs-next-steps fsrs-mistake" aria-labelledby="fsrsMistakeTitle">
            <div class="fsrs-section-header">
                <h3 id="fsrsMistakeTitle">错题本</h3>
                <button type="button" class="ghost-button fsrs-next-step__btn" data-fsrs-mistake-export title="按学科和知识点整理成 PDF">
                    <span>导出 PDF</span>
                </button>
            </div>
            ${open > 0
                ? `<p class="fsrs-weekly__headline">${escapeMistakeHtml(headline)}</p>`
                : `<div class="fsrs-weekly__empty fsrs-mistake__cleared">${unicoArtHtml('fixed', 'xs')}<p class="fsrs-weekly__headline">${escapeMistakeHtml(headline)}</p></div>`}
            ${preview.length ? `<ol class="fsrs-mistake__list">${preview.map((item) => buildItem(item, indexOf.get(item))).join('')}</ol>` : ''}
            <details class="fsrs-mistake__all">
                <summary>按学科和知识点看全部（${flat.length} 题）</summary>
                ${groups}
            </details>
        </section>`;
}
