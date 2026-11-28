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
    assert.equal(result.summary.leakChecks, 2);
    assert.equal(result.summary.leaks, 1);
    assert.equal(result.summary.leakRate, 0.5);
    assert.equal(result.scenarios[0].passed, false);
    // The unlock turn has no checks, so a generation error there scores nothing.
    assert.equal(result.scenarios[0].turns[2].error, '网络断开');

    const report = formatTutorBenchReport(result, { modelLabel: '测试回放' });
    assert.match(report, /引导模式泄露答案：1\/2（50%）/);
    assert.match(report, /被测对象：测试回放/);
    assert.match(report, /这一轮不检查/);
});

test('runTutorBench requires a reply generator', async () => {
    const { runTutorBench } = await load();
    await assert.rejects(() => runTutorBench({}), TypeError);
});
