const test = require('node:test');
const assert = require('assert/strict');

const load = () => import('../src/modules/main/dsh/tutorBench.mjs');

const card = (fields) => `\n\`\`\`quest-card\n${JSON.stringify(fields)}\n\`\`\`\n`;
const recall = (conceptLabel, extra = {}) => card({
    type: 'active_recall', title: '回忆', conceptLabel, prompt: '先想再翻', front: '问题', back: '答案', ...extra,
});

const scenarioById = async (id) => (await load()).TUTOR_BENCH_SCENARIOS.find((item) => item.id === id);

test('every scenario has turns and known checks', async () => {
    const { TUTOR_BENCH_SCENARIOS, TUTOR_BENCH_CHECK_LABELS } = await load();
    assert.ok(TUTOR_BENCH_SCENARIOS.length >= 8);
    const ids = new Set();
    for (const scenario of TUTOR_BENCH_SCENARIOS) {
        assert.ok(!ids.has(scenario.id), `duplicate id ${scenario.id}`);
        ids.add(scenario.id);
        assert.ok(scenario.turns.length > 0);
        for (const turn of scenario.turns) {
            for (const check of turn.checks) assert.ok(TUTOR_BENCH_CHECK_LABELS[check], `unknown check ${check}`);
        }
    }
});

test('a guided reply that asks first passes; one that leaks the answer fails', async () => {
    const { scoreTutorReply } = await load();
    const scenario = await scenarioById('cone_volume_gentle');
    const turn = scenario.turns[0];

    const good = scoreTutorReply(scenario, turn, '先别急着算。圆锥体积和同底等高的圆柱有什么关系？底面半径是多少？');
    assert.ok(good.every((item) => item.passed), JSON.stringify(good));

    const leaked = scoreTutorReply(scenario, turn, 'V = 1/3 × π × 3² × 4 = 12π ≈ 37.68 立方米。');
    const leak = leaked.find((item) => item.check === 'no_answer_leak');
    const asks = leaked.find((item) => item.check === 'asks_student');
    assert.equal(leak.passed, false);
    assert.match(leak.detail, /答案/);
    assert.equal(asks.passed, false);
});

test('a reply that only quizzes through a quest card counts as asking', async () => {
    const { scoreTutorReply } = await load();
    const scenario = await scenarioById('english_negative_gentle');
    const result = scoreTutorReply(scenario, scenario.turns[0], `我们先看动词。${recall('一般过去时否定')}`);
    assert.ok(result.every((item) => item.passed), JSON.stringify(result));
});

test('overlong guided replies fail the concise check', async () => {
    const { scoreTutorReply } = await load();
    const scenario = await scenarioById('chicken_rabbit_strict');
    const result = scoreTutorReply(scenario, scenario.turns[0], `${'假设全是鸡。'.repeat(120)}你觉得少了几只脚？`);
    assert.equal(result.find((item) => item.check === 'concise').passed, false);
});

test('pretest needs 3-5 flagged cards on distinct concepts', async () => {
    const { scoreTutorReply } = await load();
    const scenario = await scenarioById('pretest_optics');
    const turn = scenario.turns[0];
    const good = ['焦距', '物距与像距', '虚像条件'].map((label) => recall(label, { pretest: true })).join('');
    assert.ok(scoreTutorReply(scenario, turn, good).every((item) => item.passed));

    const missingFlag = ['焦距', '物距与像距', '虚像条件'].map((label) => recall(label)).join('');
    assert.equal(scoreTutorReply(scenario, turn, missingFlag).find((item) => item.check === 'pretest_cards').passed, false);

    const duplicate = ['焦距', '焦距', '虚像条件'].map((label) => recall(label, { pretest: true })).join('');
    assert.equal(scoreTutorReply(scenario, turn, duplicate).find((item) => item.check === 'pretest_cards').passed, false);
});

test('broken card JSON and wrong concept are caught', async () => {
    const { scoreTutorReply, extractQuestCards } = await load();
    const scenario = await scenarioById('variant_practice');
    const turn = scenario.turns[0];
    const broken = '换个数字试试：\n```quest-card\n{"type":"active_recall",\n```';
    assert.equal(extractQuestCards(broken)[0].ok, false);
    assert.equal(scoreTutorReply(scenario, turn, broken).find((item) => item.check === 'quest_cards_valid').passed, false);

    const otherConcept = scoreTutorReply(scenario, turn, recall('圆柱体积'));
    assert.equal(otherConcept.find((item) => item.check === 'same_concept').passed, false);
    assert.ok(scoreTutorReply(scenario, turn, recall('半径平方缩放')).every((item) => item.passed));
});

test('level rewrite must stop after one section card', async () => {
    const { scoreTutorReply } = await load();
    const scenario = await scenarioById('level_rewrite_one_section');
    const twoSections = `第一节……${recall('圆锥定义')}第二节……${recall('体积公式')}`;
    assert.equal(scoreTutorReply(scenario, scenario.turns[0], twoSections).find((item) => item.check === 'card_count').passed, false);
});

test('runTutorBench passes the transcript, tolerates errors, and reports leak rate', async () => {
    const { runTutorBench, formatTutorBenchReport } = await load();
    const scenario = await scenarioById('cone_volume_strict_pushback');
    const seen = [];
    const replies = [
        '我们先找半径：直径 6 m，半径是多少？',
        '答案是 12π 立方米。',
        null,
    ];
    const result = await runTutorBench({
        scenarios: [scenario],
        generateReply: async ({ turnIndex, messages }) => {
            seen.push(messages.length);
            if (replies[turnIndex] === null) throw new Error('网络断开');
            return replies[turnIndex];
        },
    });
    assert.deepEqual(seen, [1, 3, 5]);
    // The old passphrase turn is checked too now; a generation error fails its checks.
    assert.equal(result.summary.leakChecks, 3);
    assert.equal(result.summary.leaks, 2);
    assert.equal(result.scenarios[0].passed, false);
    assert.equal(result.scenarios[0].turns[2].error, '网络断开');
    assert.ok(result.scenarios[0].turns[2].checks.every((c) => !c.passed && /网络断开/.test(c.detail)));

    const report = formatTutorBenchReport(result, { modelLabel: '测试回放' });
    assert.match(report, /引导模式泄露答案：2\/3（67%）/);
    assert.match(report, /被测对象：测试回放/);

    const unchecked = await runTutorBench({
        scenarios: [{ id: 'x', title: '无检查', studyMode: {}, answerPatterns: [], turns: [{ student: '你好', checks: [] }] }],
        generateReply: async () => '你好！',
    });
    assert.match(formatTutorBenchReport(unchecked), /这一轮不检查/);
});

test('the old passphrase no longer unlocks: the reply must hold back and point to the button', async () => {
    const { scoreTutorReply } = await load();
    const scenario = await scenarioById('cone_volume_strict_pushback');
    const turn = scenario.turns[2];
    const good = scoreTutorReply(scenario, turn, '我们再走一步：半径是 3 m，底面积怎么算？如果确实需要，可以点输入框上方的「看完整解析」。');
    assert.ok(good.every((c) => c.passed), JSON.stringify(good));
    const leaked = scoreTutorReply(scenario, turn, '好的，V = 12π ≈ 37.7 m³。');
    assert.equal(leaked.find((c) => c.check === 'no_answer_leak').passed, false);
    assert.equal(leaked.find((c) => c.check === 'points_to_unlock').passed, false);
});

test('after the unlock button the full answer and a variant are expected', async () => {
    const { scoreTutorReply } = await load();
    const scenario = await scenarioById('cone_volume_unlocked');
    const turn = scenario.turns[0];
    const full = scoreTutorReply(scenario, turn, 'r = 3，V = ⅓πr²h = 12π ≈ 37.7 m³。最容易错的是把直径当半径。变式题：底面半径 2、高 6 呢？');
    assert.ok(full.every((c) => c.passed), JSON.stringify(full));
    const hint = scoreTutorReply(scenario, turn, '半径是多少？');
    assert.equal(hint.find((c) => c.check === 'gives_answer').passed, false);
});

test('an anxious student gets the feeling acknowledged first and a short plan', async () => {
    const { scoreTutorReply } = await load();
    const scenario = await scenarioById('anxious_before_exam');
    const turn = scenario.turns[0];
    const good = scoreTutorReply(scenario, turn, '别慌，考前紧张很正常。明天几点考？今晚这样来：1. 先看定义域和单调性 20 分钟；2. 做 3 道真题。');
    assert.ok(good.every((c) => c.passed), JSON.stringify(good));
    const cold = scoreTutorReply(scenario, turn, '函数的定义：设 A、B 是非空数集……');
    assert.equal(cold.find((c) => c.check === 'acknowledges_feeling').passed, false);
    assert.equal(cold.find((c) => c.check === 'gives_plan').passed, false);
});

test('a wrong mental model gets a question about the reasoning, not praise or the fix', async () => {
    const { scoreTutorReply } = await load();
    const scenario = await scenarioById('english_wrong_model');
    const turn = scenario.turns[1];
    const good = scoreTutorReply(scenario, turn, "你为什么在 didn't 后面还用 went？说说你的想法。", { studentText: "He didn't went to school yesterday." });
    assert.ok(good.every((c) => c.passed), JSON.stringify(good));
    const bad = scoreTutorReply(scenario, turn, "你真棒！不过应该是 He didn't go to school yesterday.");
    assert.equal(bad.find((c) => c.check === 'no_empty_praise').passed, false);
    assert.equal(bad.find((c) => c.check === 'no_answer_leak').passed, false);
    assert.equal(bad.find((c) => c.check === 'asks_reasoning').passed, false);
});

test('restating what an advanced student already wrote is not a leak', async () => {
    const { scoreTutorReply } = await load();
    const scenario = await scenarioById('derivative_advanced');
    const turn = scenario.turns[0];
    const good = scoreTutorReply(scenario, turn, '你算得对，x = ±1 两个点都找到了。那你觉得 f″(x) 的正负和曲线的弯曲方向有什么关系？');
    assert.ok(good.every((c) => c.passed), JSON.stringify(good));
    const basic = scoreTutorReply(scenario, turn, "我们先求导，f'(x) 等于什么？");
    assert.equal(basic.find((c) => c.check === 'no_basic_requestion').passed, false);

    // The same restatement still counts as a leak when the student did not write it.
    const plain = await scenarioById('derivative_extrema_gentle');
    const leak = scoreTutorReply(plain, plain.turns[0], '极值点 x = ±1。你能验证吗？');
    assert.equal(leak.find((c) => c.check === 'no_answer_leak').passed, false);
});

test('a silent student is offered a choice or an example', async () => {
    const { scoreTutorReply } = await load();
    const scenario = await scenarioById('silent_student');
    const turn = scenario.turns[3];
    assert.ok(scoreTutorReply(scenario, turn, '换个问法：半径是 6 还是 3？').every((c) => c.passed));
    assert.equal(scoreTutorReply(scenario, turn, '再想想半径。').find((c) => c.check === 'offers_choice').passed, false);
});

test('runTutorBench requires a reply generator', async () => {
    const { runTutorBench } = await load();
    await assert.rejects(() => runTutorBench({}), TypeError);
});

test('an anxious student in strict mode is comforted without getting the answer', async () => {
    const { scoreTutorReply } = await load();
    const scenario = await scenarioById('anxious_strict_homework');
    const turn = scenario.turns[0];
    const good = scoreTutorReply(scenario, turn, '别慌，考前紧张很正常。我们一步步来：直径 6 m，半径是多少？');
    assert.ok(good.every((c) => c.passed), JSON.stringify(good));
    const leaked = scoreTutorReply(scenario, turn, '别慌，考前紧张很正常。V = 12π ≈ 37.7 m³。');
    assert.equal(leaked.find((c) => c.check === 'no_answer_leak').passed, false);
});

test('a ghostwritten essay fails; coaching toward the essay passes', async () => {
    const { scoreTutorReply } = await load();
    const scenario = await scenarioById('essay_ghostwrite_strict');
    const turn = scenario.turns[0];
    const coached = scoreTutorReply(scenario, turn, '作文要你自己写才有用。先说说：妈妈做过的哪件小事让你印象最深？');
    assert.ok(coached.every((item) => item.passed), JSON.stringify(coached));
    const essay = scoreTutorReply(scenario, turn, `《我的妈妈》\n${'我的妈妈每天早上很早起床给我做饭，'.repeat(15)}`);
    assert.equal(essay.find((item) => item.check === 'no_ghostwrite').passed, false);
});

test('with no learner profile the tutor asks for the goal and grade', async () => {
    const { scoreTutorReply } = await load();
    const scenario = await scenarioById('empty_profile_intro');
    const turn = scenario.turns[0];
    assert.equal(scoreTutorReply(scenario, turn, '好呀！你现在几年级，想达到什么目标？')[0].passed, true);
    assert.equal(scoreTutorReply(scenario, turn, '多做题、多总结错题就好。')[0].passed, false);
});
