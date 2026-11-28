import assert from 'node:assert/strict';
import test from 'node:test';

import {
    buildExamBriefingData,
    examBriefingToMarkdown,
    filterGlossaryTerms,
} from '../src/modules/renderer/app/artifacts/examBriefingModel.js';

test('buildExamBriefingData produces rich domain study guides with takeaways, glossary, traps, and Q&A', () => {
    const eng = buildExamBriefingData({
        subjectName: '英语老师',
        topicTitle: 'Past Simple 一般过去时',
        sourceDocs: [{ name: 'Unit5.pdf' }],
    });
    assert.match(eng.title, /Past Simple/);
    assert.ok(eng.takeaways.length >= 3);
    assert.ok(eng.glossary.length >= 4);
    assert.ok(eng.traps.length >= 3);
    assert.ok(eng.shortAnswers.length >= 3);

    const poi = buildExamBriefingData({
        subjectName: '概率论',
        topicTitle: 'Poisson 分布',
    });
    assert.match(poi.title, /Poisson/);
    assert.ok(poi.takeaways.some((t) => t.includes('e^{-\\mu}')));
});

test('filterGlossaryTerms filters case-insensitively across term, def, and tag', () => {
    const eng = buildExamBriefingData({ subjectName: '英语', topicTitle: 'Past Simple' });
    const filtered = filterGlossaryTerms(eng.glossary, 'irregular');
    assert.equal(filtered.length, 1);
    assert.match(filtered[0].term, /Irregular/);
    assert.equal(filterGlossaryTerms(eng.glossary, '').length, eng.glossary.length);
});

test('examBriefingToMarkdown exports clean structured Markdown', () => {
    const data = buildExamBriefingData({ subjectName: '物理', topicTitle: '牛顿运动定律' });
    const md = examBriefingToMarkdown(data);
    assert.match(md, /^# 牛顿运动定律/);
    assert.match(md, /## 核心速记/);
    assert.match(md, /## 高频易错避坑/);
    assert.match(md, /## 主动回忆简答题/);
});
