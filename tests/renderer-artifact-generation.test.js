import assert from 'node:assert/strict';
import test from 'node:test';

import {
    STUDY_ARTIFACT_KIND,
    buildStudyArtifactPrompt,
    collectLearnerSignals,
    extractJsonObject,
    generateStudyArtifact,
    parseGeneratedExamBriefing,
    parseGeneratedMindMap,
} from '../src/modules/renderer/app/artifacts/artifactGeneration.js';

const DASHBOARD = {
    allCards: [
        { front: '圆锥体积公式', back: 'V=1/3Sh', reps: 3, lapses: 2, stability: 1, retrievability: 0.5 },
        { front: '圆柱侧面积', back: '2πrh', reps: 2, lapses: 0, stability: 1.5, retrievability: 0.7 },
        { front: '圆周率', back: 'π', reps: 4, lapses: 0, stability: 30, retrievability: 0.98,
            confidenceLog: [{ confidence: 'high', rating: 1 }] },
        { front: '演示卡', back: 'x', reps: 5, lapses: 4, demo: true },
        { front: '没复习过', back: 'y', reps: 0, lapses: 0 },
    ],
    concepts: [
        { label: '圆锥', mastery: 0.3, status: 'learning' },
        { label: '圆柱', mastery: 0.9, status: 'mastered' },
        { label: '新概念', mastery: 0.1, status: 'new' },
    ],
};

test('collectLearnerSignals picks missed, fragile, overconfident and weak concepts, skipping demo cards', () => {
    const s = collectLearnerSignals(DASHBOARD);
    assert.deepEqual(s.missed.map((c) => c.front), ['圆锥体积公式']);
    assert.deepEqual(s.fragile.map((c) => c.front), ['圆柱侧面积']);
    assert.deepEqual(s.overconfident.map((c) => c.front), ['圆周率']);
    assert.deepEqual(s.weakConcepts, [{ label: '圆锥', mastery: 30 }]);
    assert.equal(s.isEmpty, false);
    assert.equal(collectLearnerSignals({}).isEmpty, true);
});

test('buildStudyArtifactPrompt includes the records and asks for Chinese JSON only', () => {
    const prompt = buildStudyArtifactPrompt(STUDY_ARTIFACT_KIND.EXAM_BRIEFING, {
        subjectName: '数学',
        topicTitle: '圆锥',
        chatHistory: [{ role: 'user', content: '<b>圆锥</b>怎么算' }, { role: 'assistant', content: '```html\n<div>x</div>\n```先看底面' }],
        signals: collectLearnerSignals(DASHBOARD),
    });
    assert.match(prompt, /科目：数学/);
    assert.match(prompt, /圆锥体积公式（错 2 次）/);
    assert.match(prompt, /很有把握却答错/);
    assert.match(prompt, /圆锥（30%）/);
    assert.match(prompt, /学生：圆锥 怎么算/);
    assert.doesNotMatch(prompt, /<div>/);
    assert.match(prompt, /只输出一个 JSON 对象/);
    assert.equal(buildStudyArtifactPrompt('nope', {}), '');
});

test('extractJsonObject handles fences and surrounding text', () => {
    assert.deepEqual(extractJsonObject('好的\n```json\n{"a":1}\n```'), { a: 1 });
    assert.deepEqual(extractJsonObject('前言 {"a":{"b":2}} 后记'), { a: { b: 2 } });
    assert.equal(extractJsonObject('not json'), null);
    assert.equal(extractJsonObject('{broken'), null);
});

test('parseGeneratedExamBriefing validates, assigns ids and rejects thin output', () => {
    const data = parseGeneratedExamBriefing(JSON.stringify({
        title: '圆锥',
        takeaways: ['体积是圆柱的三分之一', ''],
        glossary: [{ term: '母线', def: '顶点到底面圆周的线段' }, { term: '空' }],
        traps: [{ title: '漏乘 1/3', wrong: 'V=Sh', right: 'V=1/3Sh', why: '等底等高' }, { title: '缺字段' }],
        shortAnswers: [{ question: '体积公式？', answer: 'V=1/3Sh' }],
    }));
    assert.deepEqual(data.takeaways, ['体积是圆柱的三分之一']);
    assert.equal(data.glossary.length, 1);
    assert.equal(data.glossary[0].tag, '要点');
    assert.equal(data.traps.length, 1);
    assert.equal(data.traps[0].id, 'trap-ai-1');
    assert.equal(data.shortAnswers[0].id, 'qa-ai-1');
    assert.equal(parseGeneratedExamBriefing('{"takeaways":["a"]}'), null);
    assert.equal(parseGeneratedExamBriefing('garbage'), null);
});

test('parseGeneratedMindMap keeps branches with children and needs at least two', () => {
    const data = parseGeneratedMindMap({
        title: '圆锥',
        branches: [
            { label: '公式', children: [{ label: 'V=1/3Sh', summary: '底面积乘高' }] },
            { label: '空分支', children: [] },
            { label: '易错', summary: '注意', children: [{ label: '漏乘' }, { label: '' }] },
        ],
    });
    assert.deepEqual(data.branches.map((b) => b.id), ['br-ai-1', 'br-ai-3']);
    assert.equal(data.branches[1].children.length, 1);
    assert.ok(data.branches.every((b) => b.tone));
    assert.equal(parseGeneratedMindMap({ branches: [{ label: 'a', children: [{ label: 'b' }] }] }), null);
});

test('generateStudyArtifact never throws and reports errors', async () => {
    const ok = await generateStudyArtifact(STUDY_ARTIFACT_KIND.MIND_MAP, {}, {
        generate: async (payload) => {
            assert.equal(payload.kind, 'mindMap');
            assert.ok(payload.prompt.length > 20);
            return { success: true, content: '{"branches":[{"label":"a","children":[{"label":"b"}]},{"label":"c","children":[{"label":"d"}]}]}' };
        },
    });
    assert.equal(ok.data.branches.length, 2);
    const failed = await generateStudyArtifact(STUDY_ARTIFACT_KIND.MIND_MAP, {}, { generate: async () => ({ success: false, error: '模型服务配置不完整。' }) });
    assert.deepEqual(failed, { data: null, error: '模型服务配置不完整。' });
    const thrown = await generateStudyArtifact(STUDY_ARTIFACT_KIND.EXAM_BRIEFING, {}, { generate: async () => { throw new Error('网络断了'); } });
    assert.equal(thrown.error, '网络断了');
    const bad = await generateStudyArtifact(STUDY_ARTIFACT_KIND.EXAM_BRIEFING, {}, { generate: async () => ({ success: true, content: 'hi' }) });
    assert.equal(bad.error, '模型返回的格式不对');
    assert.equal((await generateStudyArtifact('x', {}, {})).data, null);
});
