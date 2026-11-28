import assert from 'node:assert/strict';
import test from 'node:test';

import {
    buildExamBriefingData,
    examBriefingToMarkdown,
    filterGlossaryTerms,
} from '../src/modules/renderer/app/artifacts/examBriefingModel.js';

const GENERATED = {
    title: '一般过去时',
    takeaways: ['did 后面用动词原形'],
    glossary: [
        { term: '不规则动词', def: 'go 的过去式是 went', tag: '必背' },
        { term: '时间标志词', def: 'yesterday、last week', tag: '信号词' },
    ],
    traps: [{ id: 'trap-ai-1', title: 'did 后用过去式', wrong: "didn't went", right: "didn't go", why: 'did 已表示过去' }],
    shortAnswers: [{ id: 'qa-ai-1', question: '改成疑问句', answer: 'Did she go?' }],
};

test('buildExamBriefingData uses generated content and is not an example', () => {
    const data = buildExamBriefingData({ subjectName: '英语', topicTitle: 'Past Simple', generated: GENERATED });
    assert.equal(data.isExample, false);
    assert.match(data.title, /^一般过去时 · 考前速查/);
    assert.deepEqual(data.traps, GENERATED.traps);
    assert.match(data.subtitle, /错题/);
});

test('buildExamBriefingData falls back to a labelled generic example, with no subject-specific templates', () => {
    for (const topicTitle of ['Past Simple 一般过去时', 'Poisson 分布', '牛顿运动定律']) {
        const data = buildExamBriefingData({ subjectName: '学科', topicTitle });
        assert.equal(data.isExample, true);
        assert.ok(data.takeaways.length >= 3);
        assert.ok(data.traps.length >= 2);
        assert.ok(data.shortAnswers.length >= 2);
        assert.ok(data.shortAnswers.some((qa) => qa.question.includes(topicTitle)));
        assert.doesNotMatch(JSON.stringify(data), /e\^\{-\\mu\}|didn't went/);
    }
});

test('filterGlossaryTerms filters case-insensitively across term, def, and tag', () => {
    const data = buildExamBriefingData({ generated: GENERATED });
    const filtered = filterGlossaryTerms(data.glossary, 'WENT');
    assert.equal(filtered.length, 1);
    assert.equal(filtered[0].term, '不规则动词');
    assert.equal(filterGlossaryTerms(data.glossary, '').length, data.glossary.length);
});

test('examBriefingToMarkdown exports clean structured Markdown', () => {
    const data = buildExamBriefingData({ subjectName: '物理', topicTitle: '牛顿运动定律' });
    const md = examBriefingToMarkdown(data);
    assert.match(md, /^# 牛顿运动定律/);
    assert.match(md, /## 核心速记/);
    assert.match(md, /## 高频易错避坑/);
    assert.match(md, /## 主动回忆简答题/);
});
