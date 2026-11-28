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

test('AI 同学: built-in topics ship classmate mistakes scored by correction keywords', async () => {
    const { getClassmateMistakes, scoreClassmateCorrection, buildClassmateCritiquePrompt } = await import('../src/modules/renderer/app/artifacts/feynmanCoachModel.js');
    const eng = buildFeynmanSession({ subjectName: '英语', topicTitle: '一般过去时' });
    const mistakes = getClassmateMistakes(eng);
    assert.equal(mistakes.length, 2);
    for (const item of mistakes) {
        assert.ok(eng.pillars.some((pillar) => pillar.id === item.pillarId), item.id);
        assert.ok(item.claim && item.fix && item.keywords.length);
    }

    const empty = scoreClassmateCorrection('', mistakes);
    assert.equal(empty.foundCount, 0);
    assert.match(empty.summary, /指出来/);

    const half = scoreClassmateCorrection("第一句不对，didn't 后面要用动词原形 go。", mistakes);
    assert.equal(half.foundCount, 1);
    assert.deepEqual(half.missedMistakes.map((item) => item.id), ['m-didnt-happy']);
    assert.match(half.summary, /1\/2/);

    const full = scoreClassmateCorrection("didn't 后面用原形；happy 是形容词，要说 I wasn't happy。", mistakes);
    assert.equal(full.foundCount, 2);
    assert.match(full.summary, /都被你纠正/);

    const prompt = buildClassmateCritiquePrompt(eng, '第一句错了', half);
    assert.match(prompt, /AI 同学/);
    assert.match(prompt, /找到 1\/2 处/);
    assert.match(prompt, /不要直接说出答案/);

    const poi = buildFeynmanSession({ subjectName: '概率论', topicTitle: 'Poisson 分布' });
    assert.equal(scoreClassmateCorrection('至少一次要用补集 1 - P(X=0)，方差也等于 μ', getClassmateMistakes(poi)).foundCount, 2);
});

test('AI 同学: generic topics ask Unico to play the classmate', async () => {
    const { getClassmateMistakes, buildClassmateRequest, CLASSMATE_REQUEST_HEADER } = await import('../src/modules/renderer/app/artifacts/feynmanCoachModel.js');
    const gen = buildFeynmanSession({ subjectName: '物理', topicTitle: '牛顿第二定律' });
    assert.equal(getClassmateMistakes(gen).length, 0);
    const request = buildClassmateRequest(gen);
    assert.ok(request.startsWith(`${CLASSMATE_REQUEST_HEADER}《牛顿第二定律》`), request);
    assert.match(request, /1–2 个/);
    assert.match(request, /我讲得对吗/);
});

test('AI 同学 panel updates in place and hands corrections to Unico', async () => {
    const { JSDOM } = await import('jsdom');
    const { createFeynmanCoachArtifact } = await import('../src/modules/renderer/app/artifacts/feynmanCoachView.js');
    const dom = new JSDOM('<div id="body"></div>');
    const store = new Map();
    const windowObj = { localStorage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) } };
    const asked = [];
    const body = dom.window.document.getElementById('body');
    createFeynmanCoachArtifact({ subjectName: '英语', topicTitle: '一般过去时', windowObj })
        .render(body, { askUnico: (text) => asked.push(text) });

    const input = body.querySelector('#dshFeynmanClassmateInput');
    const submit = body.querySelector('[data-feynman-classmate-submit]');
    assert.ok(input && submit);
    assert.equal(submit.disabled, true);
    assert.equal(body.querySelectorAll('.dsh-feynman-classmate__fix:not([hidden])').length, 0);

    input.value = "第一句错了，didn't 后面要用原形 go。";
    input.dispatchEvent(new dom.window.Event('input'));
    assert.equal(body.querySelector('#dshFeynmanClassmateInput'), input);
    assert.equal(body.querySelector('[data-feynman-classmate-count]').textContent, '已纠正 1/2');
    assert.ok(body.querySelector('[data-feynman-mistake-id="m-did-went"]').classList.contains('is-found'));
    assert.equal(body.querySelectorAll('.dsh-feynman-classmate__fix:not([hidden])').length, 1);
    assert.equal(submit.disabled, false);
    assert.ok([...store.values()].includes(input.value));

    submit.click();
    assert.match(asked[0], /^我在《Past Simple/);
    body.querySelector('[data-feynman-classmate-ask]').click();
    assert.match(asked[1], /^【AI 同学】/);

    const genBody = dom.window.document.createElement('div');
    createFeynmanCoachArtifact({ subjectName: '物理', topicTitle: '牛顿第二定律', windowObj })
        .render(genBody, { askUnico: (text) => asked.push(text) });
    assert.equal(genBody.querySelector('#dshFeynmanClassmateInput'), null);
    genBody.querySelector('[data-feynman-classmate-ask]').click();
    assert.match(asked[2], /^【AI 同学】《牛顿第二定律》/);
});
