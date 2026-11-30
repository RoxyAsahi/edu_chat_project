import assert from 'node:assert/strict';
import test from 'node:test';

import {
    buildFeynmanCritiquePrompt,
    buildFeynmanSession,
    feynmanSessionToMarkdown,
    scoreFeynmanExplanation,
} from '../src/modules/renderer/app/artifacts/feynmanCoachModel.js';
import { parseGeneratedFeynman } from '../src/modules/renderer/app/artifacts/artifactGeneration.js';

// What the model would generate for an English past-simple topic.
const ENGLISH_GENERATED = {
    id: 'feynman-english-past',
    title: 'Past Simple 一般过去时',
    audience: '假装给刚学英语的初一同学讲',
    prompt: '不用背语法术语，请用你自己的话讲清楚：① 什么时候必须用一般过去时？② 为什么 “I didn\'t went” 是错的？③ 什么时候该用 was/were 而不是 did？并举 1 个自己的例句。',
    pillars: [
        {
            id: 'p-time',
            label: '明确过去时间锚点',
            hint: '提到过去发生/已结束的时间标志（如 yesterday / last / ago）',
            keywords: ['过去', '昨天', 'yesterday', 'last', 'ago', '已经结束', '曾经', '时间'],
        },
        {
            id: 'p-did-base',
            label: 'did 承担过去式 + 动词原形',
            hint: '解释 did / didn\'t 已表达过去，后面的实义动词必须还原原形',
            keywords: ['原形', '还原', 'did', "didn't", '助动词', '车票', 'go'],
        },
        {
            id: 'p-be-vs-did',
            label: 'Be 动词 (was/were) 与实义动词分工',
            hint: '区分状态/形容词用 was/were，动作才请 did 帮忙',
            keywords: ['was', 'were', 'be动词', 'be 动词', '状态', '形容词', '实义动词', '动作'],
        },
        {
            id: 'p-example',
            label: '给出原创正反例句',
            hint: '用英文写出 1 句正确的过去时句子（如 didn\'t go / played / was）',
            keywords: ['i ', 'she ', 'he ', 'they ', 'we ', 'played', 'went', 'ate', 'watched', 'visited', 'celebrated'],
        },
    ],
    classmateMistakes: [
        {
            id: 'm-did-went',
            pillarId: 'p-did-base',
            claim: `“I didn't went to school yesterday.” 这句是对的，因为说的是过去的事，动词当然要用过去式 went。`,
            fix: `did / didn't 已经表示过去，后面的动词要用原形：I didn't go。`,
            keywords: ['原形', "didn't go", 'didn’t go', 'did not go', '助动词', '已经表示过去', '已经是过去'],
        },
        {
            id: 'm-didnt-happy',
            pillarId: 'p-be-vs-did',
            claim: `否定句一律在前面加 didn't 就行，比如 “I didn't happy yesterday.”`,
            fix: `happy 是形容词，表示状态要用 be 动词：I wasn't happy yesterday。`,
            keywords: ["wasn't", 'wasn’t', 'was not', 'be 动词', 'be动词', '形容词', '状态'],
        },
    ],
};

test('buildFeynmanSession uses generated pillars and labels the generic fallback as an example', () => {
    const eng = buildFeynmanSession({ subjectName: '英语', topicTitle: '一般过去时详解', generated: ENGLISH_GENERATED });
    assert.match(eng.title, /Past Simple/);
    assert.equal(eng.pillars.length, 4);
    assert.equal(eng.isExample, false);

    // No built-in topic is matched by keywords any more.
    const noGen = buildFeynmanSession({ subjectName: '英语', topicTitle: '一般过去时 Past Simple' });
    assert.equal(noGen.isExample, true);
    assert.doesNotMatch(noGen.title, /Past Simple 一般过去时 ·/);

    const gen = buildFeynmanSession({ subjectName: '物理', topicTitle: '牛顿第二定律' });
    assert.match(gen.title, /牛顿第二定律/);
    assert.equal(gen.pillars.length, 4);
    assert.equal(gen.isExample, true);
});

test('parseGeneratedFeynman accepts model JSON and rejects thin output', () => {
    const raw = `好的：\n\`\`\`json\n${JSON.stringify({
        title: '牛顿第二定律',
        prompt: '① F 和 a 什么关系？② 质量起什么作用？③ 举个例子。',
        pillars: [
            { label: '合力决定加速度', hint: '说出 F=ma', keywords: ['合力', '加速度', 'F=ma'] },
            { label: '质量是惯性大小', hint: '同样的力，质量大加速度小', keywords: ['质量', '惯性'] },
            { label: '方向一致', hint: '加速度方向和合力相同', keywords: ['方向', '相同'] },
        ],
        classmateMistakes: [
            { pillarLabel: '方向一致', claim: '加速度方向总是和速度方向一样。', fix: '加速度方向和合力方向一样，和速度方向可以不同。', keywords: ['合力方向', '不一定'] },
            { pillarLabel: '不存在的要点', claim: '质量越大加速度越大。', fix: '质量越大加速度越小。', keywords: ['越小', '反比'] },
        ],
    })}\n\`\`\``;
    const parsed = parseGeneratedFeynman(raw);
    assert.equal(parsed.pillars.length, 3);
    assert.deepEqual(parsed.pillars.map((p) => p.id), ['p-ai-1', 'p-ai-2', 'p-ai-3']);
    assert.equal(parsed.pillars[0].keywords[2], 'f=ma');
    assert.equal(parsed.classmateMistakes[0].pillarId, 'p-ai-3');
    assert.equal(parsed.classmateMistakes[1].pillarId, 'p-ai-2');

    const session = buildFeynmanSession({ subjectName: '物理', generated: parsed });
    assert.equal(session.isExample, false);
    assert.equal(scoreFeynmanExplanation('合力越大加速度越大，F=ma', session.pillars).coveredCount, 1);

    assert.equal(parseGeneratedFeynman({ prompt: '讲讲', pillars: [{ label: 'a', keywords: ['x', 'y'] }] }), null);
    assert.equal(parseGeneratedFeynman('不是 JSON'), null);
});

test('scoreFeynmanExplanation evaluates real-time concept pillar coverage accurately', () => {
    const eng = buildFeynmanSession({ subjectName: '英语', topicTitle: '一般过去时', generated: ENGLISH_GENERATED });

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
    const eng = buildFeynmanSession({ subjectName: '英语', topicTitle: 'Past Simple', generated: ENGLISH_GENERATED });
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

test('AI 同学: generated topics ship classmate mistakes scored by correction keywords', async () => {
    const { getClassmateMistakes, scoreClassmateCorrection, buildClassmateCritiquePrompt } = await import('../src/modules/renderer/app/artifacts/feynmanCoachModel.js');
    const eng = buildFeynmanSession({ subjectName: '英语', topicTitle: '一般过去时', generated: ENGLISH_GENERATED });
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
    createFeynmanCoachArtifact({ subjectName: '英语', topicTitle: '一般过去时', generated: ENGLISH_GENERATED, windowObj })
        .render(body, { askUnico: (text) => asked.push(text) });

    const input = body.querySelector('#dshFeynmanClassmateInput');
    const submit = body.querySelector('[data-feynman-classmate-submit]');
    assert.ok(input && submit);
    assert.equal(body.querySelector('[data-artifact-example]'), null);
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
    assert.match(genBody.querySelector('.dsh-feynman-classmate__intro img.unico-art')?.getAttribute('src') || '', /classmate\.webp$/);
    assert.equal(body.querySelector('.dsh-feynman-classmate__intro'), null);
    assert.ok(genBody.querySelector('[data-artifact-example]'));
    genBody.querySelector('[data-feynman-classmate-ask]').click();
    assert.match(asked[2], /^【AI 同学】《牛顿第二定律》/);
});
