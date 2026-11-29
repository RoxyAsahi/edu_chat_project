/**
 * "老是忘的卡" and "把握感准不准" on the review page. The numbers come from the
 * main-process dashboard (dsh/reviewInsights.mjs); this file only draws them.
 * Each leech card's button fills the chat draft, like "下一步学什么".
 * Returns '' when there is nothing to show, so new students see no change.
 */

const LEVEL_LABELS = Object.freeze({ high: '有把握', mid: '大概会', low: '没把握' });

function escapeInsightHtml(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function buildCalibrationMarkup(calibration) {
    if (!calibration?.verdict) return '';
    const rows = Object.entries(LEVEL_LABELS).map(([level, label]) => {
        const bucket = calibration.levels?.[level];
        if (!bucket?.count) return '';
        const pct = Math.round(Number(bucket.rate || 0) * 100);
        return `
            <li class="fsrs-calibration__row">
                <span class="fsrs-calibration__label">选了“${label}”</span>
                <span class="fsrs-calibration__bar" aria-hidden="true"><i style="width:${pct}%"></i></span>
                <span class="fsrs-calibration__value">答对 ${pct}%<small>（${bucket.count} 次）</small></span>
            </li>`;
    }).join('');
    return `
        <div class="fsrs-calibration" data-tone="${escapeInsightHtml(calibration.tone)}">
            <h4>把握感准不准</h4>
            <ul class="fsrs-calibration__list">${rows}</ul>
            <p class="fsrs-calibration__verdict">${escapeInsightHtml(calibration.verdict)}</p>
        </div>`;
}

function buildLeechMarkup(leechCards) {
    const list = Array.isArray(leechCards) ? leechCards.filter((card) => card && card.prompt) : [];
    if (list.length === 0) return '';
    const items = list.map((card, idx) => `
        <li class="fsrs-next-step fsrs-next-step--review">
            <div class="fsrs-next-step__body">
                <span class="fsrs-next-step__kind">忘了 ${Number(card.lapses) || 0} 次</span>
                <strong>${escapeInsightHtml(card.label)}</strong>
                <p>照原样再背效果不大：换个讲法、自己讲一遍，或做几道变式题。</p>
            </div>
            <div class="fsrs-leech-actions">
                <button type="button" class="ghost-button fsrs-next-step__btn" data-fsrs-leech="${idx}" title="把这句话填进输入框，确认后再发送">
                    <span>换个讲法</span>
                </button>
                ${card.feynmanPrompt ? `<button type="button" class="ghost-button fsrs-next-step__btn" data-fsrs-leech="${idx}" data-fsrs-leech-mode="feynman" title="填进输入框：你来讲，Unico 找漏洞">
                    <span>我来讲一遍</span>
                </button>` : ''}
                ${card.variantPrompt ? `<button type="button" class="ghost-button fsrs-next-step__btn" data-fsrs-leech="${idx}" data-fsrs-leech-mode="variant" title="填进输入框：同一知识点换个题型再练">
                    <span>做变式题</span>
                </button>` : ''}
            </div>
        </li>`).join('');
    return `
        <div class="fsrs-leeches">
            <h4>老是忘的卡</h4>
            <ol class="fsrs-next-steps__list">${items}</ol>
        </div>`;
}

export function buildReviewInsightsMarkup(dashboard = {}) {
    const leeches = buildLeechMarkup(dashboard?.leechCards);
    const calibration = buildCalibrationMarkup(dashboard?.calibration);
    if (!leeches && !calibration) return '';
    return `
        <section class="fsrs-next-steps fsrs-insights" aria-labelledby="fsrsInsightsTitle">
            <div class="fsrs-section-header">
                <h3 id="fsrsInsightsTitle">复习小结</h3>
                <small class="fsrs-next-steps__hint">按你的答题记录统计</small>
            </div>
            ${leeches}
            ${calibration}
        </section>`;
}
