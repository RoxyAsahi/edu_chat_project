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

test('studyWhiteboardModel: 6 STEM tools, 3 backgrounds, undo/redo/clear, persistence & Canvas2D render', async () => {
    const mod = await importRendererModule('src/modules/renderer/app/artifacts/studyWhiteboardModel.js');

    assert.equal(mod.WHITEBOARD_TOOLS.length, 6);
    assert.equal(mod.WHITEBOARD_BACKGROUNDS.length, 3);

    let board = mod.createWhiteboardState({ name: '物理受力草图', background: 'axes' });
    const s1 = mod.createWhiteboardStroke({ tool: 'arrow', color: '#dc2626', width: 4, points: [{ x: 100, y: 100 }, { x: 240, y: 180 }] });
    const s2 = mod.createWhiteboardStroke({ tool: 'rect', color: '#2563eb', width: 4, points: [{ x: 50, y: 50 }, { x: 150, y: 120 }] });
    board = mod.pushWhiteboardStroke(board, s1);
    board = mod.pushWhiteboardStroke(board, s2);
    assert.equal(board.strokes.length, 2);

    board = mod.undoWhiteboardStroke(board);
    assert.equal(board.strokes.length, 1);
    assert.equal(board.undoneStrokes.length, 1);

    board = mod.redoWhiteboardStroke(board);
    assert.equal(board.strokes.length, 2);

    const raw = mod.serializeWhiteboardState(board);
    const restored = mod.deserializeWhiteboardState(raw);
    assert.equal(restored.background, 'axes');
    assert.equal(restored.strokes.length, 2);
    assert.equal(restored.strokes[0].tool, 'arrow');

    const prompt = mod.buildWhiteboardAskPrompt({ subjectName: '物理', topicTitle: '斜面滑块', background: 'axes' });
    assert.match(prompt, /坐标系草图/);
    assert.match(prompt, /不要直接写出全部最终答案/);

    // Verify drawStudyWhiteboard executes cleanly against a minimal Canvas2D stub
    let strokeCalls = 0;
    const fakeCtx = {
        save() {}, restore() {}, setTransform() {}, clearRect() {}, fillRect() {},
        beginPath() {}, moveTo() {}, lineTo() {}, closePath() {}, arc() {}, ellipse() {},
        stroke() { strokeCalls += 1; }, fill() {}, strokeRect() { strokeCalls += 1; }, fillText() {},
    };
    mod.drawStudyWhiteboard(fakeCtx, restored, { scale: 2 });
    assert.ok(strokeCalls >= 4);

    board = mod.clearWhiteboardStrokes(board);
    assert.equal(board.strokes.length, 0);
});

test('messageFeedbackModel: pedagogical presets, DSH payload mapping & satisfaction summary', async () => {
    const mod = await importRendererModule('src/modules/renderer/app/dshLearning/messageFeedbackModel.js');

    assert.equal(mod.PEDAGOGICAL_FEEDBACK_PRESETS.length, 4);
    const negPayload = mod.buildFeedbackPayload({
        agentId: 'math',
        topicId: 't1',
        messageId: 'm1',
        rating: 'negative',
        presetId: 'too-fast',
    });
    assert.equal(negPayload.rating, 'negative');
    assert.equal(negPayload.category, 'instruction-following');
    assert.match(negPayload.note, /步骤跳太快/);

    const repair = mod.buildFeedbackRepairPrompt('math-check');
    assert.match(repair, /数理验算工具/);

    const badge = mod.formatFeedbackSummaryBadge({ total: 5, positive: 4, negative: 1, satisfactionRate: 80 });
    assert.equal(badge, '讲解认可 80%（4/5）');
});

test('trajectoryWaterfallModel: 3-lane projection in sequence & duration modes plus live search', async () => {
    const mod = await importRendererModule('src/modules/renderer/app/dshLearning/trajectoryWaterfallModel.js');

    const sampleEvents = [
        { seq: 1, type: 'turn/start', turn: 1, detail: 'start' },
        { seq: 2, type: 'user/message', turn: 1, detail: '圆锥体积公式怎么推' },
        { seq: 3, type: 'tool/call', turn: 1, toolName: 'unistudy_math_verify', detail: 'unistudy_math_verify' },
        { seq: 4, type: 'tool/result', turn: 1, toolName: 'unistudy_math_verify', durationMs: 320, detail: '12π' },
        { seq: 5, type: 'assistant/message', turn: 1, durationMs: 1400, detail: '半径 r=3，体积为 12π' },
    ];

    const seqModel = mod.deriveTrajectoryWaterfall(sampleEvents, { mode: 'sequence' });
    assert.equal(seqModel.spans.length, 5);
    assert.equal(seqModel.turnBoundaries.length, 1);
    assert.equal(seqModel.summary.toolEvents, 2);
    assert.equal(seqModel.spans[2].lane, 2);
    assert.equal(seqModel.spans[4].lane, 1);

    const durModel = mod.deriveTrajectoryWaterfall(sampleEvents, { mode: 'duration' });
    assert.ok(durModel.spans[4].widthPct > durModel.spans[0].widthPct);

    const filtered = mod.filterTrajectoryEvents(sampleEvents, 'math_verify');
    assert.equal(filtered.length, 2);

    const markup = mod.buildTrajectoryWaterfallMarkup({
        events: sampleEvents,
        sessionStats: { turns: 1, steps: 2, ttftMs: 420, ttftSteps: 1, toolMs: 320 },
        feedbackSummary: { total: 2, positive: 2, satisfactionRate: 100 },
        mode: 'duration',
    });
    assert.match(markup, /目标与控制/);
    assert.match(markup, /对话与推理/);
    assert.match(markup, /工具与协作/);
    assert.match(markup, /420ms/);
    assert.match(markup, /100%/);
});

test('sessionReferenceModel: filters eligible past topics and builds bounded cross-session excerpt', async () => {
    const mod = await importRendererModule('src/modules/renderer/app/composer/sessionReferenceModel.js');

    const topics = [
        { id: 't_now', name: '当前话题', updatedAt: 300 },
        { id: 't_old_1', name: '期中电磁感应错题', updatedAt: 200 },
        { id: 't_old_2', name: '力学受力分析', updatedAt: 100 },
    ];
    const picked = mod.filterReferenceTopics(topics, 't_now', '电磁');
    assert.equal(picked.length, 1);
    assert.equal(picked[0].id, 't_old_1');

    const excerpt = mod.buildCrossSessionExcerpt('期中电磁感应错题', [
        { role: 'user', content: '双杆问题何时动量守恒？' },
        { role: 'assistant', content: '当两杆安培力等大反向且合外力为零时守恒。<<<[TOOL_REQUEST]>>>noise<<<[END_TOOL_REQUEST]>>>' },
    ]);
    assert.match(excerpt, /跨话题只读引用/);
    assert.match(excerpt, /双杆问题何时动量守恒/);
    assert.doesNotMatch(excerpt, /TOOL_REQUEST/);
});
