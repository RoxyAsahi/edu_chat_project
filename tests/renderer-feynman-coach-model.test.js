import assert from 'node:assert/strict';
import test from 'node:test';

import {
    buildFeynmanCritiquePrompt,
    buildFeynmanSession,
    feynmanSessionToMarkdown,
    scoreFeynmanExplanation,
} from '../src/modules/renderer/app/artifacts/feynmanCoachModel.js';

test('buildFeynmanSession adapts to domain subjects and generic topics', () => {
    const eng = buildFeynmanSession({ subjectName: '英语 - 演示案例', topicTitle: '一般过去时详解' });
    assert.match(eng.title, /Past Simple/);
    assert.equal(eng.pillars.length, 4);

    const poi = buildFeynmanSession({ subjectName: '概率论', topicTitle: 'Poisson 分布' });
    assert.match(poi.title, /Poisson/);
    assert.equal(poi.pillars.length, 4);

    const gen = buildFeynmanSession({ subjectName: '物理', topicTitle: '牛顿第二定律' });
    assert.match(gen.title, /牛顿第二定律/);
    assert.equal(gen.pillars.length, 4);
});

test('scoreFeynmanExplanation evaluates real-time concept pillar coverage accurately', () => {
    const eng = buildFeynmanSession({ subjectName: '英语', topicTitle: '一般过去时' });

    const empty = scoreFeynmanExplanation('', eng.pillars);
    assert.equal(empty.coveragePct, 0);
    assert.equal(empty.missingPillars.length, 4);

    const partial = scoreFeynmanExplanation('昨天发生的事情要用过去式，助动词 did 后面动词要还原原形。', eng.pillars);
    assert.equal(partial.coveredCount, 2);
    assert.equal(partial.coveragePct, 50);
    assert.equal(partial.level, 'progress');

    const full = scoreFeynmanExplanation(
        '昨天 yesterday 发生的事情用一般过去时。助动词 did 已经表达过去，所以实义动词必须还原原形，比如 I didn\'t go；如果只有形容词状态就用 be 动词 was/were。',
        eng.pillars,
    );
    assert.equal(full.coveredCount, 4);
    assert.equal(full.coveragePct, 100);
    assert.equal(full.level, 'mastered');
    assert.equal(full.missingPillars.length, 0);
});

test('buildFeynmanCritiquePrompt and feynmanSessionToMarkdown produce clean structured output', () => {
    const eng = buildFeynmanSession({ subjectName: '英语', topicTitle: 'Past Simple' });
    const draft = '过去发生的事用一般过去时，did 后面恢复动词原形。';
    const evalRes = scoreFeynmanExplanation(draft, eng.pillars);
    const prompt = buildFeynmanCritiquePrompt(eng, draft, evalRes);
    assert.match(prompt, /费曼自述/);
    assert.match(prompt, /50%/);

    const md = feynmanSessionToMarkdown(eng, draft, evalRes);
    assert.match(md, /^# Past Simple/);
    assert.match(md, /- \[x\]/);
    assert.match(md, /- \[ \]/);
});
