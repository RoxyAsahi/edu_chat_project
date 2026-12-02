const test = require('node:test');
const assert = require('assert/strict');

test('studyBriefExport generates privacy-preserving parent & teacher brief without raw chat logs', async () => {
    const {
        buildStudyBriefData,
        buildStudyBriefMarkdown,
        buildStudyBriefHtml,
        studyBriefFileName,
    } = await import('../src/modules/main/dsh/studyBriefExport.mjs');

    const now = Date.UTC(2026, 11, 2, 12, 0, 0);
    const brief = buildStudyBriefData({
        studentName: '小宇',
        subject: '数学',
        now,
        dashboard: {
            streakDays: 6,
            summary: { total: 24, dueCount: 5, masteredCount: 12 },
            concepts: [
                { id: 'c1', label: '圆锥直径转半径', subject: '数学', mastery: 0.35, dueCount: 2 },
                { id: 'c2', label: '圆柱侧面积', subject: '数学', mastery: 0.88, dueCount: 0 },
                { id: 'c3', label: '比例尺换算', subject: '数学', mastery: 0.65, dueCount: 1 },
            ],
            calibration: {
                buckets: { sure: { total: 8, correct: 5, wrong: 3 } },
                overconfidentWrong: 3,
            },
            leechCards: [{ id: 'card_1', conceptLabel: '圆锥直径转半径' }],
            weeklyReport: {
                activeDays: 5,
                week: { reviews: 20, correct: 16, rate: 0.8 },
                previous: { reviews: 15, correct: 10, rate: 0.6667 },
                focus: { rounds: 4, minutes: 100, notes: [{ day: '今天', goal: '圆锥专题', note: '先圈直径' }] },
                strongest: [{ label: '圆柱侧面积', reviews: 4, missed: 0 }],
            },
        },
        telemetryLog: [
            { ts: now - 10 * 60000, type: 'lab.telemetry', payload: { cardId: 'lab_1', labState: { labKind: 'cone_3d' } } },
            { ts: now - 5 * 60000, type: 'fsrs.review', payload: { rating: 4 } },
        ],
    });

    assert.equal(brief.metrics.focusMinutes, 100);
    assert.equal(brief.metrics.overconfidentWrong, 3);
    assert.equal(brief.metrics.rateDelta, 13);
    assert.equal(brief.weakConcepts[0].label, '圆锥直径转半径');
    assert.equal(brief.labs.length, 1);

    const md = buildStudyBriefMarkdown(brief);
    assert.match(md, /隐私保护说明.*不含任何学生原始聊天对话内容/);
    assert.match(md, /100 分钟/);
    assert.match(md, /圆锥直径转半径/);
    assert.match(md, /给家长的伴学建议/);
    assert.match(md, /给教师的精准讲评建议/);

    const html = buildStudyBriefHtml(brief);
    assert.match(html, /<!doctype html>/i);
    assert.match(html, /UniStudy 家校学情简报/);
    assert.match(html, /3D 圆锥体积/);
    assert.equal(studyBriefFileName(new Date(now), 'pdf'), 'UniStudy-家校学情简报-20261202.pdf');
    assert.equal(studyBriefFileName(new Date(now), 'md'), 'UniStudy-家校学情简报-20261202.md');
});

test('studyBriefExport reads real summarizeCalibration() levels.high schema and supports demo preview badge', async () => {
    const { summarizeCalibration } = await import('../src/modules/main/dsh/reviewInsights.mjs');
    const {
        buildStudyBriefData,
        buildStudyBriefMarkdown,
        buildStudyBriefHtml,
    } = await import('../src/modules/main/dsh/studyBriefExport.mjs');

    const realCalibration = summarizeCalibration([
        {
            id: 'c1',
            confidenceLog: [
                { confidence: 'high', rating: 1 },
                { confidence: 'high', rating: 2 },
                { confidence: 'high', rating: 3 },
                { confidence: 'high', rating: 4 },
                { confidence: 'low', rating: 3 },
            ],
        },
    ]);

    const brief = buildStudyBriefData({
        isDemoPreview: true,
        dashboard: {
            calibration: realCalibration,
            concepts: [{ id: 'c1', label: '虚实像分界', subject: '物理', mastery: 0.4, dueCount: 1 }],
        },
    });
    assert.equal(brief.metrics.sureTotal, 4);
    assert.equal(brief.metrics.overconfidentWrong, 2);
    assert.equal(brief.isDemoPreview, true);
    assert.match(buildStudyBriefMarkdown(brief), /内置演示预览/);
    assert.match(buildStudyBriefHtml(brief), /内置演示预览/);
});
