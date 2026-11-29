const test = require('node:test');
const assert = require('assert/strict');
const path = require('path');
const { pathToFileURL } = require('url');

const load = (rel) => import(pathToFileURL(path.join(__dirname, '..', rel)).href);

const log = (confidence, ratings) => ratings.map((rating, i) => ({ at: i, confidence, rating }));

test('calibration stays quiet until there are enough answers', async () => {
    const { summarizeCalibration } = await load('src/modules/main/dsh/reviewInsights.mjs');
    const result = summarizeCalibration([{ confidenceLog: log('high', [1, 3]) }]);
    assert.equal(result.total, 2);
    assert.equal(result.verdict, '');
    assert.equal(result.tone, 'none');
});

test('calibration counts each confidence level and flags overconfidence', async () => {
    const { summarizeCalibration } = await load('src/modules/main/dsh/reviewInsights.mjs');
    const result = summarizeCalibration([
        { confidenceLog: log('high', [1, 1, 3, 2]) },
        { confidenceLog: [...log('low', [3]), { confidence: 'odd', rating: 3 }, { confidence: 'mid' }] },
    ]);
    assert.equal(result.total, 5);
    assert.deepEqual(result.levels.high, { count: 4, correct: 1, rate: 0.25 });
    assert.equal(result.levels.mid.count, 0);
    assert.equal(result.levels.mid.rate, null);
    assert.equal(result.tone, 'over');
});

test('calibration notices underconfidence and good calibration', async () => {
    const { summarizeCalibration } = await load('src/modules/main/dsh/reviewInsights.mjs');
    assert.equal(summarizeCalibration([{ confidenceLog: log('low', [3, 4, 3, 3, 3]) }]).tone, 'under');
    assert.equal(summarizeCalibration([{ confidenceLog: log('high', [3, 4, 3, 3, 4, 3]) }]).tone, 'good');
});

test('leech cards are forgotten at least four times, most first, demo cards left out', async () => {
    const { findLeechCards } = await load('src/modules/main/dsh/reviewInsights.mjs');
    const cards = [
        { id: 'a', lapses: 3, front: '三次' },
        { id: 'b', lapses: 4, front: '圆锥体积', conceptLabel: '圆锥体积' },
        { id: 'c', lapses: 9, front: '鸡兔同笼', demo: true },
        { id: 'd', lapses: 6, front: '凸透镜成像' },
    ];
    const leeches = findLeechCards(cards, { isDemo: (c) => c.demo === true });
    assert.deepEqual(leeches.map((c) => c.id), ['d', 'b']);
    assert.equal(leeches[1].label, '圆锥体积');
    assert.match(leeches[0].prompt, /凸透镜成像.*6 次/);
    // Two more ways out of a leech: explain it yourself, or practise variants.
    assert.match(leeches[0].feynmanPrompt, /用自己的话.*凸透镜成像/);
    assert.match(leeches[0].feynmanPrompt, /先别直接给标准答案/);
    assert.match(leeches[0].variantPrompt, /3 道变式题.*一次只出一道/);
});

test('review page shows nothing new without data, and both parts with data', async () => {
    const { buildReviewInsightsMarkup } = await load('src/modules/renderer/app/dshLearning/reviewInsightsView.js');
    assert.equal(buildReviewInsightsMarkup({}), '');
    assert.equal(buildReviewInsightsMarkup({ calibration: { verdict: '' }, leechCards: [] }), '');
    const html = buildReviewInsightsMarkup({
        leechCards: [{ id: 'd', label: '<b>凸透镜</b>', lapses: 6, prompt: 'x' }],
        calibration: { tone: 'over', verdict: '有把握的题错得偏多', levels: { high: { count: 4, rate: 0.25 }, mid: { count: 0 }, low: { count: 1, rate: 1 } } },
    });
    assert.match(html, /老是忘的卡/);
    assert.match(html, /data-fsrs-leech="0"/);
    assert.match(html, /&lt;b&gt;凸透镜/);
    assert.match(html, /答对 25%/);
    assert.doesNotMatch(html, /大概会/);
    const visibleText = html.replace(/<[^>]+>/g, '');
    assert.doesNotMatch(visibleText, /FSRS|leech|lapses/i);
});

test('a leech card offers re-explain, explain-it-yourself and variant practice', async () => {
    const { buildReviewInsightsMarkup } = await load('src/modules/renderer/app/dshLearning/reviewInsightsView.js');
    const html = buildReviewInsightsMarkup({
        leechCards: [{ id: 'd', label: '凸透镜', lapses: 6, prompt: 'x', feynmanPrompt: 'f', variantPrompt: 'v' }],
    });
    assert.match(html, /换个讲法/);
    assert.match(html, /data-fsrs-leech-mode="feynman"[\s\S]*我来讲一遍/);
    assert.match(html, /data-fsrs-leech-mode="variant"[\s\S]*做变式题/);
    // Older dashboards without the new drafts keep just the one button.
    const plain = buildReviewInsightsMarkup({ leechCards: [{ id: 'd', label: '凸透镜', lapses: 6, prompt: 'x' }] });
    assert.doesNotMatch(plain, /data-fsrs-leech-mode/);
});
