const test = require('node:test');
const assert = require('assert/strict');

test('curriculumPacks resolves Shanghai 5-4 & national badges and prioritizes matching starter packs', async () => {
    const {
        CURRICULUM_COURSE_PACKS,
        resolveCurriculumBadge,
        selectRecommendedCoursePacks,
    } = await import('../src/modules/renderer/app/workspace/curriculumPacks.js');

    assert.equal(CURRICULUM_COURSE_PACKS.length, 6);

    const shBadge = resolveCurriculumBadge({ city: '上海黄浦', grade: '六年级', textbookEdition: 'auto' });
    assert.match(shBadge.pillLabel, /上海五四制/);
    assert.match(shBadge.pillLabel, /六年级/);
    assert.equal(shBadge.configured, true);

    const recs = selectRecommendedCoursePacks({ city: '上海', grade: '六年级', textbookEdition: 'shanghai-54' }, ['沪教版数学'], 4);
    assert.equal(recs.length, 4);
    // Already-added course should sort behind unadded matching Shanghai courses
    assert.equal(recs[0].edition, 'shanghai-54');
    assert.equal(recs[0].alreadyAdded, false);
});

test('extractPdfRegionText maps PDF.js text items through shared viewport transform and extracts cropped box text', async () => {
    const { extractPdfRegionText } = await import('../src/modules/renderer/app/reader/officeVisualViewer.js');
    // Identity-like CSS viewport: y = 800 - pdfY (standard PDF bottom-left -> CSS top-left flip)
    const cssViewport = {
        scale: 1,
        transform: [1, 0, 0, -1, 0, 800],
    };
    const items = [
        { str: '题1：', transform: [12, 0, 0, 12, 60, 700], width: 32 },     // css (60, 90) -> inside crop
        { str: '已知圆锥底面直径', transform: [12, 0, 0, 12, 96, 700], width: 100 }, // css (96, 90) -> inside crop
        { str: 'd = 6cm', transform: [12, 0, 0, 12, 200, 700], width: 48 },   // css (200, 90) -> inside crop
        { str: '页脚版权信息', transform: [10, 0, 0, 10, 60, 40], width: 90 }, // css (60, 751) -> outside crop
    ];

    const extracted = extractPdfRegionText(items, cssViewport, { x: 50, y: 70, w: 220, h: 60 });
    assert.equal(extracted, '题1： 已知圆锥底面直径 d = 6cm');
    assert.equal(extracted.includes('页脚'), false);
});
