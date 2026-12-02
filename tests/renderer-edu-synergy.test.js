const test = require('node:test');
const assert = require('assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

function importRendererModule(relPath) {
    return import(pathToFileURL(path.join(__dirname, '..', relPath)).href);
}

test('eduSkillsModel: presets, subject filtering, activation prompts, telemetry summary & team projection', async () => {
    const mod = await importRendererModule('src/modules/renderer/app/dshLearning/eduSkillsModel.js');

    assert.equal(mod.EDU_TEAM_PRESETS.length, 3);
    const sampleSkills = [
        { name: 'math-problem-diagnosis', title: '数学拆题法', subjectTag: '数学', description: '先验算后拆解', whenToUse: '大题' },
        { name: 'physics-model-builder', title: '物理建模法', subjectTag: '物理', description: '受力分析', whenToUse: '力学' },
        { name: 'custom-poetry', title: '诗歌意象', subjectTag: '语文', description: '意象拆解', whenToUse: '赏析' },
    ];

    assert.deepEqual(mod.collectSkillSubjectTags(sampleSkills), ['全部', '数学', '物理', '语文']);
    assert.equal(mod.filterEduSkills(sampleSkills, { subjectTag: '物理' }).length, 1);
    assert.equal(mod.filterEduSkills(sampleSkills, { query: '验算' })[0].name, 'math-problem-diagnosis');

    const skillPrompt = mod.buildSkillActivationPrompt(sampleSkills[0], '求椭圆离心率');
    assert.match(skillPrompt, /math-problem-diagnosis/);
    assert.match(skillPrompt, /求椭圆离心率/);

    const teamPrompt = mod.buildEduTeamPrompt('problem-clinic', '电磁感应双杆切割');
    assert.match(teamPrompt, /难题三师会诊/);
    assert.match(teamPrompt, /电磁感应双杆切割/);
    assert.match(teamPrompt, /错因诊断师/);
    assert.match(teamPrompt, /推导与验算师/);
    assert.match(teamPrompt, /变式命题师/);

    assert.equal(mod.formatSessionDurationMs(0), '0s');
    assert.equal(mod.formatSessionDurationMs(12500), '12.5s');
    assert.equal(mod.formatSessionDurationMs(125000), '2m5s');

    const telemetry = mod.formatSessionTelemetrySummary({
        turns: 4,
        steps: 6,
        llmMs: 12000,
        toolMs: 1800,
        ttftMs: 2400,
        ttftSteps: 4,
    });
    assert.equal(telemetry.turns, 4);
    assert.equal(telemetry.steps, 6);
    assert.match(telemetry.text, /4 轮/);
    assert.match(telemetry.text, /6 步/);
    assert.match(telemetry.text, /首字 600ms/);
    assert.match(telemetry.text, /推理 12\.0s/);
    assert.match(telemetry.text, /工具 1\.8s/);

    assert.equal(mod.summarizeAgentTeamProjection(null), null);
    const teamSummary = mod.summarizeAgentTeamProjection({
        members: [
            { name: '审题师', role: '拆解', status: 'running' },
            { name: '验算师', role: '核对', status: 'completed' },
        ],
        tasks: [
            { subject: '列出守恒式', status: 'completed', ownerName: '验算师' },
            { subject: '编写变式题', status: 'in_progress', ownerName: '审题师' },
        ],
    });
    assert.equal(teamSummary.memberCount, 2);
    assert.equal(teamSummary.runningMembers, 1);
    assert.equal(teamSummary.completedTasks, 1);
    assert.equal(teamSummary.totalTasks, 2);
});

test('turnNavigatorModel: merges local history with DSH turnOutline, badges, and live keyword filter', async () => {
    const mod = await importRendererModule('src/modules/renderer/app/chat/turnNavigatorModel.js');

    const history = [
        { id: 'u1', role: 'user', content: '圆锥底面直径 6m 高 4m，求体积' },
        {
            id: 'a1',
            role: 'assistant',
            content: '先算半径 r=3m，再算体积。\n```quest-card\n{"type":"mcq","prompt":"半径是多少"}\n```',
            dshToolEvents: [{ name: 'unistudy_math_verify' }, { name: 'skill' }],
            knowledgeBaseRefs: [{ documentName: '几何讲义.pdf' }],
        },
        { id: 'u2', role: 'user', content: '那如果把高也翻倍呢？' },
        { id: 'a2', role: 'assistant', content: '高翻倍则体积也翻倍，因为 V 与 h 成正比。' },
    ];
    const outline = [
        { turn: 1, prompt: '圆锥底面直径 6m 高 4m，求体积', response: '后端精炼回复：体积为 12π m³' },
    ];

    const items = mod.buildTurnOutlineItems(history, outline);
    assert.equal(items.length, 2);
    assert.equal(items[0].messageId, 'u1');
    assert.equal(items[0].toolCount, 2);
    assert.equal(items[0].hasQuestCard, true);
    assert.equal(items[0].hasCitation, true);
    assert.match(items[0].response, /后端精炼回复/);
    assert.equal(items[1].messageId, 'u2');
    assert.match(items[1].response, /成正比/);

    const filtered = mod.filterTurnOutlineItems(items, '翻倍');
    assert.equal(filtered.length, 1);
    assert.equal(filtered[0].turn, 2);
});

test('sessionHandoutModel: generates structured Markdown and zero-script CSP A4 HTML', async () => {
    const mod = await importRendererModule('src/modules/renderer/app/artifacts/sessionHandoutModel.js');

    const handout = mod.buildSessionHandout({
        agentName: '高中物理',
        topicTitle: '电磁感应双杆专题',
        goal: { objective: '掌握动量守恒与能量守恒联立', phase: 'active' },
        messages: [
            { role: 'user', content: '双杆问题什么时候动量守恒？<script>alert(1)</script>' },
            {
                role: 'assistant',
                content: '当两杆所受安培力等大反向且合外力为零时守恒。\n```quest-card\n{"prompt":"判断下列哪种情况合外力为零"}\n```',
                knowledgeBaseRefs: [{ documentName: '选修二电磁感应.pptx' }],
                dshToolEvents: [
                    { name: 'unistudy_math_verify', summary: 'v_final = 2.5 m/s' },
                    { name: 'skill', argsSummary: 'physics-model-builder' },
                ],
            },
        ],
        now: new Date(2026, 4, 1),
    });

    assert.equal(handout.turnCount, 1);
    assert.equal(handout.citationCount, 1);
    assert.equal(handout.verifiedCount, 1);
    assert.match(handout.markdown, /# 电磁感应双杆专题/);
    assert.match(handout.markdown, /选修二电磁感应\.pptx/);
    assert.match(handout.markdown, /随堂练习题/);
    assert.match(handout.html, /Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline';?"/);
    assert.doesNotMatch(handout.html, /<script>alert\(1\)<\/script>/);
    assert.match(handout.html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
});

test('dshMessageBlocks: new DSH 0.2.0-rc.2 tool labels & ZCode smart tool grouping', async () => {
    const hadWindow = Object.prototype.hasOwnProperty.call(globalThis, 'window');
    const prevWindow = globalThis.window;
    if (!hadWindow) {
        globalThis.window = {
            addEventListener() {},
            removeEventListener() {},
        };
    }
    try {
        const mod = await importRendererModule('src/modules/renderer/dshMessageBlocks.js');

        assert.ok(mod.DSH_TOOL_META_MAP.skill);
        assert.ok(mod.DSH_TOOL_META_MAP.spawn_teammate);
        assert.ok(mod.DSH_TOOL_META_MAP.create_goal);

        // 1. Two events -> flat timeline (not grouped)
        const twoHtml = mod.buildDshToolTimelineHtml([
            { name: 'skill', status: 'done', durationMs: 30, summary: 'loaded math' },
            { name: 'unistudy_math_verify', status: 'done', durationMs: 12, summary: '12π' },
        ]);
        assert.doesNotMatch(twoHtml, /dsh-tool-group/);
        assert.match(twoHtml, /加载学科讲法/);

        // 2. Three completed non-error events -> grouped into collapsible <details class="dsh-tool-group">
        const threeHtml = mod.buildDshToolTimelineHtml([
            { name: 'skill', status: 'done', durationMs: 30, summary: 'loaded math' },
            { name: 'unistudy_math_verify', status: 'done', durationMs: 12, summary: '12π' },
            { name: 'unistudy_kb_search', status: 'done', durationMs: 45, summary: '3 hits' },
        ]);
        assert.match(threeHtml, /<details class="dsh-tool-group">/);
        assert.match(threeHtml, /已完成 3 步教研协作/);
        assert.match(threeHtml, /加载学科讲法/);
        assert.match(threeHtml, /数理确定性验算/);

        // 3. Three events with one error -> never collapsed so errors stay immediately visible
        const errHtml = mod.buildDshToolTimelineHtml([
            { name: 'skill', status: 'done', durationMs: 30 },
            { name: 'unistudy_math_verify', status: 'error', isError: true, durationMs: 12 },
            { name: 'unistudy_kb_search', status: 'done', durationMs: 45 },
        ]);
        assert.doesNotMatch(errHtml, /<details class="dsh-tool-group">/);
    } finally {
        if (!hadWindow) {
            delete globalThis.window;
        } else {
            globalThis.window = prevWindow;
        }
    }
});
