const test = require('node:test');
const assert = require('assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');

test('real DeepSeek Harness (dsh) Cordis runtime boots, executes native tools, folds SessionProjection, persists JSONL, forks, and runs Quest/FSRS loop', async () => {
    const { createUnistudyDshRuntime } = await import('../src/modules/main/dsh/runtime.mjs');
    const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'unistudy-dsh-test-'));

    const recordedDailyNotes = [];
    const mockStudyServices = {
        studyToolRuntime: {
            async executeToolRequest(req) {
                recordedDailyNotes.push(req);
                return { success: true, entry: { id: `dn_${recordedDailyNotes.length}`, title: req?.parameters?.title || 'Note' } };
            },
        },
        knowledgeBase: {
            async retrieveContext({ query }) {
                return {
                    success: true,
                    chunks: [
                        {
                            documentId: 'kb_doc_optics_1',
                            documentName: '八年级物理-光学笔记.pdf',
                            location: 'P.18',
                            content: `针对「${query}」的教材切片：凸透镜满足薄透镜公式 1/u + 1/v = 1/f，一倍焦距分虚实。`,
                        },
                    ],
                };
            },
        },
    };

    const runtime = await createUnistudyDshRuntime({
        dataRoot: tmpRoot,
        studyServices: mockStudyServices,
    });

    try {
        // 1. Verify status & all 40 Cordis plugins + 26 native tools mounted via bundled runtime
        const initialStatus = await runtime.getRuntimeStatus();
        assert.equal(initialStatus.engine, '学习引擎 · 插件运行时');
        assert.equal(initialStatus.dshSource, 'bundled');
        assert.match(initialStatus.dshRoot, /vendor[\\/]dsh-runtime$/);
        assert.equal(initialStatus.mountedPlugins.length, 42);
        assert.equal(initialStatus.registeredTools.length, 26);
        assert.ok(initialStatus.mountedPlugins.includes('@deepseek-ai/dsh-session-checkpoint-policy'));
        assert.ok(initialStatus.mountedPlugins.includes('@deepseek-ai/dsh-message-feedback'));
        assert.ok(initialStatus.registeredTools.includes('skill'));
        assert.ok(initialStatus.registeredTools.includes('get_goal'));
        assert.ok(initialStatus.registeredTools.includes('create_goal'));
        assert.ok(initialStatus.registeredTools.includes('update_goal'));
        assert.ok(initialStatus.registeredTools.includes('spawn_teammate'));
        assert.ok(initialStatus.registeredTools.includes('team_task_create'));
        assert.ok(initialStatus.mountedPlugins.includes('@deepseek-ai/dsh-skill'));
        assert.ok(initialStatus.mountedPlugins.includes('@deepseek-ai/dsh-tool-skill'));
        assert.ok(initialStatus.mountedPlugins.includes('@deepseek-ai/dsh-session-stats'));
        assert.ok(initialStatus.mountedPlugins.includes('@deepseek-ai/dsh-session-turn-outline'));
        assert.ok(initialStatus.mountedPlugins.includes('@deepseek-ai/dsh-compaction-image-offload'));
        assert.ok(initialStatus.mountedPlugins.includes('@deepseek-ai/dsh-experimental-agent-team'));
        assert.ok(initialStatus.mountedPlugins.includes('@deepseek-ai/dsh-experimental-tool-agent-team'));
        assert.ok(initialStatus.mountedPlugins.includes('unistudy-edu-skills-plugin'));
        assert.ok(initialStatus.registeredTools.includes('unistudy_math_verify'));
        assert.ok(initialStatus.registeredTools.includes('study_topic_memo'));
        assert.ok(initialStatus.registeredTools.includes('study_profile_patch'));
        assert.ok(initialStatus.mountedPlugins.includes('@deepseek-ai/cordis'));
        assert.ok(initialStatus.mountedPlugins.includes('@deepseek-ai/dsh-llm-retry'));
        assert.ok(initialStatus.mountedPlugins.includes('@deepseek-ai/dsh-tool-call-timeout-policy'));
        assert.ok(initialStatus.mountedPlugins.includes('@deepseek-ai/dsh-repeat-tool-reminder'));
        assert.ok(initialStatus.mountedPlugins.includes('@deepseek-ai/dsh-compaction-tool-result-pruner'));
        assert.ok(initialStatus.mountedPlugins.includes('@deepseek-ai/dsh-compaction-basic'));
        assert.ok(initialStatus.mountedPlugins.includes('@deepseek-ai/dsh-plan-mode'));
        assert.ok(initialStatus.mountedPlugins.includes('@deepseek-ai/dsh-tool-todo'));
        assert.ok(initialStatus.mountedPlugins.includes('@deepseek-ai/dsh-subagent'));
        assert.ok(initialStatus.mountedPlugins.includes('@deepseek-ai/dsh-subagent-spawn-in-process'));
        assert.ok(initialStatus.mountedPlugins.includes('@deepseek-ai/dsh-tool-subagent'));
        assert.ok(initialStatus.mountedPlugins.includes('@deepseek-ai/dsh-token-meter'));
        assert.ok(initialStatus.mountedPlugins.includes('@deepseek-ai/dsh-tool-ask-user'));
        assert.ok(initialStatus.registeredTools.includes('exit_plan_mode'));
        assert.ok(initialStatus.registeredTools.includes('todo_write'));
        assert.ok(initialStatus.registeredTools.includes('study_subagent'));
        assert.ok(initialStatus.mountedPlugins.includes('@deepseek-ai/dsh-agent-loop'));
        assert.ok(initialStatus.registeredTools.includes('ask_user_question'));
        assert.ok(initialStatus.mountedPlugins.includes('unistudy-kb-grounding-plugin'));
        assert.ok(initialStatus.mountedPlugins.includes('unistudy-memory-fsrs-plugin'));
        assert.ok(initialStatus.mountedPlugins.includes('unistudy-quest-lab-plugin'));
        assert.ok(initialStatus.mountedPlugins.includes('vcp-tagmemo-wave-plugin'));
        assert.equal(initialStatus.mountedPlugins.includes('vcp-toolbox-bridge-plugin'), false);
        assert.equal(initialStatus.mountedPlugins.includes('vcp-visual-synesthesia-plugin'), false);
        assert.equal(initialStatus.registeredTools.includes('vcp_toolbox_call'), false);

        // 2. Run a real 2-step dsh-agent-loop turn calling native defineTool() tools + streaming chunks
        let stepCounter = 0;
        const emittedEvents = [];
        const fakeWebContents = {
            isDestroyed: () => false,
            send(channel, payload) {
                emittedEvents.push({ channel, payload });
            },
        };

        const turnResult = await runtime.runChatTurn({
            requestId: 'req_dsh_test_1',
            messages: [
                { role: 'system', content: '你是 UniStudy 数学导师 Unico。' },
                { role: 'user', content: '我总是把圆锥直径直接当半径代入公式，帮我记到主动记忆里！' },
            ],
            modelConfig: { model: 'deepseek-reasoner', stream: true },
            context: { agentId: 'math_agent', topicId: 'cone_topic_1', executionMode: 'tool-orchestrated' },
            webContents: fakeWebContents,
            streamChannel: 'chat-stream-event',
            async *mockStreamHandler() {
                stepCounter += 1;
                if (stepCounter === 1) {
                    const dnArgsStr = JSON.stringify({
                        operation: 'create',
                        subject: '数学',
                        title: '圆锥直径误当半径防坑',
                        content: '学生易将直径 d 直接代入 r²，需先求 r = d / 2。',
                    });
                    yield { type: 'block-start', index: 0, blockType: 'tool-call' };
                    yield {
                        type: 'tool-call-delta',
                        index: 0,
                        id: 'tc_dn_1',
                        name: 'unistudy_daily_note',
                        argumentsDelta: dnArgsStr,
                    };
                    yield {
                        type: 'block-end',
                        index: 0,
                        block: {
                            type: 'tool-call',
                            id: 'tc_dn_1',
                            name: 'unistudy_daily_note',
                            arguments: dnArgsStr,
                        },
                    };
                    const fsrsArgsStr = JSON.stringify({
                        action: 'enqueue',
                        conceptId: 'c_cone_diameter_new',
                        subject: '数学',
                        front: '已知圆锥底面直径 d=6m，代入 V=(1/3)πr²h 时 r 是多少？',
                        back: 'r = d ÷ 2 = 3m，切忌直接用 6²！',
                    });
                    yield { type: 'block-start', index: 1, blockType: 'tool-call' };
                    yield {
                        type: 'tool-call-delta',
                        index: 1,
                        id: 'tc_fsrs_1',
                        name: 'unistudy_fsrs_schedule',
                        argumentsDelta: fsrsArgsStr,
                    };
                    yield {
                        type: 'block-end',
                        index: 1,
                        block: {
                            type: 'tool-call',
                            id: 'tc_fsrs_1',
                            name: 'unistudy_fsrs_schedule',
                            arguments: fsrsArgsStr,
                        },
                    };
                    yield { type: 'finish', reason: { kind: 'tool-calls' } };
                } else {
                    yield { type: 'block-start', index: 0, blockType: 'thinking' };
                    yield { type: 'reasoning-delta', index: 0, text: '先用苏格拉底方式提醒区分直径和半径。' };
                    yield { type: 'block-end', index: 0, block: { type: 'thinking', text: '先用苏格拉底方式提醒区分直径和半径。' } };
                    yield { type: 'block-start', index: 1, blockType: 'text' };
                    yield { type: 'text-delta', index: 1, text: '已经帮你记入 AI 主动记忆并加入 FSRS 队列啦！' };
                    yield { type: 'text-delta', index: 1, text: '想想看：半径 r 翻倍时，底面积 πr² 会变成几倍？' };
                    yield {
                        type: 'block-end',
                        index: 1,
                        block: {
                            type: 'text',
                            text: '已经帮你记入 AI 主动记忆并加入 FSRS 队列啦！想想看：半径 r 翻倍时，底面积 πr² 会变成几倍？',
                        },
                    };
                    yield { type: 'finish', reason: { kind: 'stop' } };
                }
            },
        });

        assert.equal(stepCounter, 2, 'dsh-agent-loop should run tool step + final answer step');
        assert.equal(recordedDailyNotes.length, 1, 'unistudy_daily_note tool should write into studyToolRuntime');
        assert.match(turnResult.fullResponse, /底面积 πr² 会变成几倍/);
        assert.match(turnResult.reasoning_content, /苏格拉底/);
        assert.ok(emittedEvents.some((e) => e.channel === 'chat-stream-event' && e.payload.type === 'data' && e.payload.textDelta));
        assert.ok(emittedEvents.some((e) => e.channel === 'chat-stream-event' && e.payload.type === 'tool_status' && e.payload.phase === 'start' && e.payload.toolName === 'unistudy_daily_note'), 'Should emit live tool_status start event');
        assert.ok(emittedEvents.some((e) => e.channel === 'chat-stream-event' && e.payload.type === 'tool_status' && e.payload.phase === 'done' && e.payload.toolName === 'unistudy_daily_note'), 'Should emit live tool_status done event');
        assert.ok(emittedEvents.some((e) => e.channel === 'chat-stream-event' && e.payload.type === 'end'));

        // 3. Verify REAL SessionProjection folded telemetry
        const telemetry = turnResult.dshProjection?.values?.unistudyTelemetry;
        assert.ok(telemetry, 'SessionProjection unistudyTelemetry should exist');
        assert.equal(telemetry.turnCount, 1);
        assert.equal(telemetry.toolCallCount, 2);
        assert.equal(telemetry.dailyNoteWrites, 1);
        assert.equal(telemetry.fsrsToolOps, 1);

        // 4. Verify REAL JSONL session file exists on disk
        const sessionFiles = await fs.readdir(runtime.sessionsRoot, { recursive: true });
        assert.ok(sessionFiles.some((f) => String(f).endsWith('.jsonl')), 'Real dsh .jsonl session log must be persisted');

        // 5. Verify REAL ctx.sessions.fork()
        const forkRes = await runtime.forkTopicSession({
            agentId: 'math_agent',
            topicId: 'cone_topic_1',
            newTopicId: 'cone_topic_branch_a',
        });
        assert.ok(forkRes.childSessionId.includes('cone_topic_branch_a'));
        assert.ok(forkRes.seq > 0);

        // 6. Verify Quest + 3D Lab Telemetry + 3-tier Socratic Guardrail + FSRS auto-enqueue
        const questData = await runtime.quest.getTopicQuest({
            agentId: 'math_agent',
            topicId: 'cone_topic_1',
            topicName: '圆锥体积探究',
            agentName: '数学导师',
        });
        assert.equal(questData.quest.id, 'quest_math_cone');

        await runtime.quest.startQuestNode({
            agentId: 'math_agent',
            topicId: 'cone_topic_1',
            nodeId: 'node_math_1',
        });

        // Wrong answer on Spot-the-Bug -> auto FSRS enqueue + misconception tag
        const wrongRes = await runtime.quest.submitQuestAnswer({
            agentId: 'math_agent',
            topicId: 'cone_topic_1',
            nodeId: 'node_math_1',
            cardId: 'card_math_bug_2',
            answer: { stepId: 'step_1', fixId: 'fix_remove_third' },
        });
        assert.equal(wrongRes.evaluation.isCorrect, false);
        assert.ok(wrongRes.evaluation.fsrsCard, 'Wrong answer must auto-enqueue into FSRS-6');

        // Socratic hint level 1 -> anti-answer-dumping guardrail active
        const hint1 = await runtime.quest.requestSocraticHint({
            agentId: 'math_agent',
            topicId: 'cone_topic_1',
            nodeId: 'node_math_1',
            cardId: 'card_math_bug_2',
            hintLevel: 1,
        });
        assert.equal(hint1.level, 1);
        assert.equal(hint1.guardrailStatus, 'anti-answer-dumping-active');

        // Lab telemetry sync + 3D lab card evaluation
        await runtime.quest.recordLabTelemetry({
            agentId: 'math_agent',
            topicId: 'cone_topic_1',
            cardId: 'card_math_lab_1',
            state: {
                radius: 3.0,
                height: 3.0,
                showCylinder: true,
                coneVolume: 28.27,
                cylinderVolume: 84.82,
                volumeRatio: 4.0,
                goalDoubleRadius: true,
                goalCompareCylinder: true,
            },
        });
        const labPass = await runtime.quest.submitQuestAnswer({
            agentId: 'math_agent',
            topicId: 'cone_topic_1',
            nodeId: 'node_math_1',
            cardId: 'card_math_lab_1',
            answer: { optionId: 'opt_4x' },
        });
        assert.equal(labPass.evaluation.isCorrect, true);

        // 7. Verify FSRS review + Multi-factor Cognitive Recall + Experiment JSONL Export
        const fsrsBefore = await runtime.memory.getFsrsDashboard();
        assert.ok(fsrsBefore.allCards.length >= 3);
        const reviewed = await runtime.memory.reviewCard(fsrsBefore.allCards[0].id, 3, { usedVariant: true });
        assert.ok(reviewed.nextIntervalDays >= 1);

        const adhoc = await runtime.memory.recordStandaloneCard({ title: '划词卡', front: '凸透镜成实像的条件？', back: 'u > f', rating: 1 });
        assert.ok(adhoc.id && adhoc.front === '凸透镜成实像的条件？');
        const adhocAgain = await runtime.memory.recordStandaloneCard({ front: '凸透镜成实像的条件？', back: 'u > f', rating: 3 });
        assert.equal(adhocAgain.id, adhoc.id, 'same front text reuses the existing FSRS card');
        await assert.rejects(() => runtime.memory.recordStandaloneCard({ front: '  ' }));

        // conceptLabel tags group different cards into one concept; an existing node label is reused.
        const tagA = await runtime.memory.recordStandaloneCard({ conceptLabel: '焦距判据', front: 'u = 2f 时像在哪里？', back: 'v = 2f', rating: 3 });
        const tagB = await runtime.memory.recordStandaloneCard({ conceptLabel: ' 焦距判据 ', front: 'u < f 时成什么像？', back: '正立放大虚像', rating: 1 });
        assert.equal(tagA.conceptId, tagB.conceptId);
        assert.notEqual(tagA.id, tagB.id, 'different questions in one concept stay separate cards');
        const seededTag = await runtime.memory.recordStandaloneCard({ conceptLabel: '直径与半径转换防坑', front: '直径 8 cm 的圆半径是多少？', back: '4 cm', rating: 3 });
        assert.equal(seededTag.conceptId, 'c_cone_diameter_trap');
        const withSteps = await runtime.memory.getFsrsDashboard();
        const tagNode = withSteps.concepts.find((c) => c.id === tagA.conceptId);
        assert.equal(tagNode.cardCount, 2);
        assert.equal(tagNode.masterySource, 'cards');
        assert.ok(Array.isArray(withSteps.nextSteps) && withSteps.nextSteps.length > 0 && withSteps.nextSteps.length <= 3);
        assert.ok(withSteps.nextSteps.every((step) => step.reason && step.prompt));

        const ranked = await runtime.memory.rankMemories('圆锥 直径 半径', { alpha: 0.45, beta: 0.20, gamma: 0.20, delta: 0.15 });
        assert.ok(ranked.length > 0 && ranked[0].cognitiveScore > 0);
        assert.ok(ranked[0].waveEnergy > 0, 'Fused TagMemo V9.1 wave energy should boost matching FSRS card');
        assert.ok(Array.isArray(ranked[0].activatedTags) && ranked[0].activatedTags.length > 0);

        // 8. Verify Unified Local Memory Recall Plugin (filler gate, live FSRS + saved memo recall, legacy bridge retired)
        const pluginCatalog = await runtime.listPlugins();
        assert.equal(pluginCatalog.plugins.length, 1);
        assert.ok(pluginCatalog.graphStats.nodeCount > 0 && pluginCatalog.graphStats.edgeCount > 0);

        // Filler Gate MUST block oral filler noise ("好的，谢谢，继续吧")
        const noiseRecall = await runtime.waveRecall('好的，谢谢，继续吧');
        assert.equal(noiseRecall.idfGate.passed, false, 'Filler gate must reject oral filler');
        assert.equal(noiseRecall.hits.length, 0);

        // Save a new local memory diary & verify Markdown mirror on disk + real corpus recall
        const savedMemo = await runtime.vcpEcosystem.saveTagMemo({
            title: '圆锥母线与高区分要点',
            subject: '数学',
            content: '圆锥的高 h 是顶点到底面圆心的垂直距离，不要把侧面母线 l 误当成高 h。',
            tags: ['圆锥', '圆锥高与母线', '立体几何'],
        });
        assert.ok(savedMemo.id.startsWith('tm_'));
        const diaryDir = path.join(tmpRoot, 'DshLearningState', 'TagMemoDiaries');
        const diaryFiles = await fs.readdir(diaryDir);
        assert.ok(diaryFiles.some((f) => f.endsWith('.md')), 'Local memory diary markdown mirror must be written');

        // Domain query ("圆锥 直径") must match real FSRS cards & saved memos without fake tm_seed_* entries
        const coneRecall = await runtime.waveRecall('圆锥 直径');
        assert.equal(coneRecall.idfGate.passed, true, 'Filler gate must pass domain terms');
        assert.ok(coneRecall.wave.seedTags.length > 0, 'Should activate seed tag');
        assert.ok(coneRecall.hits.length > 0, 'Should return fused BM25+co-occurrence memory hits');
        assert.equal(coneRecall.hits.some((h) => String(h.id || '').startsWith('tm_seed_')), false);

        // Legacy external VCPToolBox bridge returns deprecated/offline gracefully
        const offlineProbe = await runtime.probeVcpBridge();
        assert.equal(offlineProbe.reachable, false);
        assert.equal(offlineProbe.deprecated, true);

        const exported = await runtime.exportExperimentTelemetry();
        assert.ok(exported.lineCount >= 4);
        const exportedRaw = await fs.readFile(exported.path, 'utf8');
        assert.match(exportedRaw, /"kind":"dsh_session_projection"/);

        // 9. Verify 4th STEM Quest (Physics Convex Lens Optics Lab) + Exploration Gate + KB Grounding
        const opticsBundle = await runtime.quest.compileTopicQuest({
            agentId: 'phy_agent',
            topicId: 'optics_topic_1',
            seedPresetId: 'physics_optics',
        });
        assert.equal(opticsBundle.quest.id, 'quest_physics_optics');
        assert.equal(opticsBundle.quest.nodes[0].cards[0].labKind, 'optics_lens');

        // Before exploration: blocked by exploration gate
        const opticsBlocked = await runtime.quest.submitQuestAnswer({
            agentId: 'phy_agent',
            topicId: 'optics_topic_1',
            nodeId: 'node_phy_1',
            cardId: 'card_phy_lab_1',
            answer: { optionId: 'phy_opt_real_big', labState: { labKind: 'optics_lens', goalProjector: false, goalMagnifier: false } },
        });
        assert.equal(opticsBlocked.evaluation.isCorrect, false);
        assert.match(opticsBlocked.evaluation.feedback, /先把蜡烛拖到 10~20 cm/);

        // After recording optics telemetry & completing both goals -> passes!
        await runtime.quest.recordLabTelemetry({
            agentId: 'phy_agent',
            topicId: 'optics_topic_1',
            cardId: 'card_phy_lab_1',
            state: {
                labKind: 'optics_lens',
                focalLength: 10,
                objectDist: 6.5,
                imageDist: -18.57,
                imageNature: '正立放大虚像（放大镜）',
                goalProjector: true,
                goalMagnifier: true,
            },
        });
        const opticsPass = await runtime.quest.submitQuestAnswer({
            agentId: 'phy_agent',
            topicId: 'optics_topic_1',
            nodeId: 'node_phy_1',
            cardId: 'card_phy_lab_1',
            answer: { optionId: 'phy_opt_real_big' },
        });
        assert.equal(opticsPass.evaluation.isCorrect, true);

        // AI-generated in-chat HTML lab telemetry goes through the same DSH path with a generic summary.
        const inlineLabResult = await runtime.quest.recordLabTelemetry({
            agentId: 'phy_agent',
            topicId: 'optics_topic_1',
            cardId: 'inline_lab:pendulum',
            state: { labKind: 'pendulum', length: 1.2, period: 2.2 },
        });
        assert.equal(inlineLabResult.ok, true);
        assert.equal(inlineLabResult.labState.length, 1.2);
        const { formatInlineLabTelemetry } = await import('../src/modules/main/dsh/questSchema.mjs');
        const inlineLabLines = formatInlineLabTelemetry('inline_lab:pendulum', { labKind: 'pendulum', length: 1.2 });
        assert.match(inlineLabLines.summaryLine, /pendulum/);
        assert.match(inlineLabLines.summaryLine, /length=1\.2/);
        assert.match(inlineLabLines.injectLine, /不要直接给出结论/);
        assert.equal(formatInlineLabTelemetry('card_phy_lab_1', { labKind: 'optics_lens' }), null);
        const { INLINE_LAB_TELEMETRY_PROTOCOL } = await import('../src/modules/main/dsh/questSchema.mjs');
        assert.match(INLINE_LAB_TELEMETRY_PROTOCOL, /什么时候值得做实验/);
        assert.match(INLINE_LAB_TELEMETRY_PROTOCOL, /先让学生预测/);
        const { INLINE_QUEST_CARD_PROTOCOL } = await import('../src/modules/main/dsh/questSchema.mjs');
        assert.match(INLINE_QUEST_CARD_PROTOCOL, /【按我的水平改写】/);
        assert.match(INLINE_QUEST_CARD_PROTOCOL, /【AI 同学】/);

        // Verify Physics seeds merged into FSRS dashboard (12 cross-grade concepts, >=6 seeded cards) & TagMemo wave recall
        const fsrsAll = await runtime.memory.getFsrsDashboard();
        assert.ok(fsrsAll.allCards.some((c) => c.id === 'seed_fsrs_phy_lens'), 'Physics FSRS seed card must be present');
        assert.ok(fsrsAll.allCards.some((c) => c.id === 'seed_fsrs_elem_cr'), 'Elementary Chicken-Rabbit FSRS seed card must be present');
        assert.ok(fsrsAll.allCards.some((c) => c.id === 'seed_fsrs_high_deriv'), 'High School Calculus FSRS seed card must be present');
        assert.ok(fsrsAll.concepts.length >= 12, 'Concept mastery graph should include 12 cross-grade concepts');
        const opticsWave = await runtime.waveRecall('凸透镜 虚像 光屏');
        assert.equal(opticsWave.idfGate.passed, true);
        assert.ok(opticsWave.hits.length > 0, 'Physics optics TagMemo seed should be recalled');

        // 10. Verify Elementary, High School & University Grade Quests + Interactive Lab Gates
        const elemBundle = await runtime.quest.compileTopicQuest({
            agentId: 'elem_agent',
            topicId: 'elem_cr_1',
            seedPresetId: 'elem_chicken_rabbit',
        });
        assert.equal(elemBundle.quest.id, 'quest_elem_chicken_rabbit');
        assert.equal(elemBundle.quest.nodes[0].cards[0].labKind, 'chicken_rabbit');
        const elemBlocked = await runtime.quest.submitQuestAnswer({
            agentId: 'elem_agent',
            topicId: 'elem_cr_1',
            nodeId: 'node_elem_1',
            cardId: 'card_elem_lab_1',
            answer: { optionId: 'cr_opt_diff', labState: { labKind: 'chicken_rabbit', rabbits: 0, totalLegs: 20, goalAllChicken: true, goalMatched: false } },
        });
        assert.equal(elemBlocked.evaluation.isCorrect, false);
        const elemPass = await runtime.quest.submitQuestAnswer({
            agentId: 'elem_agent',
            topicId: 'elem_cr_1',
            nodeId: 'node_elem_1',
            cardId: 'card_elem_lab_1',
            answer: { optionId: 'cr_opt_diff', labState: { labKind: 'chicken_rabbit', rabbits: 4, chickens: 6, totalLegs: 28, goalAllChicken: true, goalMatched: true } },
        });
        assert.equal(elemPass.evaluation.isCorrect, true);

        const highBundle = await runtime.quest.compileTopicQuest({
            agentId: 'high_agent',
            topicId: 'high_calc_1',
            seedPresetId: 'high_calculus',
        });
        assert.equal(highBundle.quest.id, 'quest_high_calculus');
        assert.equal(highBundle.quest.nodes[0].cards[0].labKind, 'calculus_tangent');
        const highPass = await runtime.quest.submitQuestAnswer({
            agentId: 'high_agent',
            topicId: 'high_calc_1',
            nodeId: 'node_high_1',
            cardId: 'card_high_lab_1',
            answer: { optionId: 'calc_opt_min', labState: { labKind: 'calculus_tangent', x0: 1, slope: 0, goalStationary: true, goalDecreasing: true } },
        });
        assert.equal(highPass.evaluation.isCorrect, true);

        const uniBundle = await runtime.quest.compileTopicQuest({
            agentId: 'uni_agent',
            topicId: 'uni_paper_1',
            seedPresetId: 'uni_paper_reading',
        });
        assert.equal(uniBundle.quest.id, 'quest_uni_paper_reading');
        const uniBugPass = await runtime.quest.submitQuestAnswer({
            agentId: 'uni_agent',
            topicId: 'uni_paper_1',
            nodeId: 'node_uni_1',
            cardId: 'card_uni_bug_2',
            answer: { stepId: 'us_2', fixId: 'us_fix_ok' },
        });
        assert.equal(uniBugPass.evaluation.isCorrect, true);

        // Verify real KB-grounded custom topic compile pulls chunks from knowledgeBase
        const kbCompiled = await runtime.quest.compileTopicQuest({
            agentId: 'phy_agent',
            topicId: 'optics_custom_kb_1',
            topicName: '凸透镜光路专题',
            agentName: '物理导师',
            knowledgeBaseId: 'kb_phy_1',
        });
        assert.ok(kbCompiled.quest.sources.some((s) => s.docName === '八年级物理-光学笔记.pdf'), 'Compiled quest must ground real KB chunks');

        // 11. Verify REAL @deepseek-ai/dsh-goal lifecycle (set -> edit -> pause -> resume -> clear)
        const createdGoal = await runtime.setGoal({
            agentId: 'math_agent',
            topicId: 'cone_topic_1',
            objective: '彻底掌握圆锥体积公式与直径防坑',
        });
        assert.equal(createdGoal.goal.phase, 'active');
        assert.match(createdGoal.goal.objective, /圆锥体积公式/);

        const editedGoal = await runtime.editGoal({
            agentId: 'math_agent',
            topicId: 'cone_topic_1',
            objective: '掌握圆锥体积与等底等高圆柱 1/3 关系',
        });
        assert.equal(editedGoal.goal.revision, createdGoal.goal.revision + 1);

        const pausedGoal = await runtime.pauseGoal({ agentId: 'math_agent', topicId: 'cone_topic_1' });
        assert.equal(pausedGoal.goal.phase, 'paused');

        const resumedGoal = await runtime.resumeGoal({ agentId: 'math_agent', topicId: 'cone_topic_1' });
        assert.equal(resumedGoal.goal.phase, 'active');

        const clearedGoal = await runtime.clearGoal({ agentId: 'math_agent', topicId: 'cone_topic_1' });
        assert.equal(clearedGoal.goal, null);
        assert.equal(clearedGoal.cleared, true);

        // 12. Verify REAL @deepseek-ai/dsh-token-meter context metrics
        const ctxMetrics = await runtime.getContextMetrics({
            agentId: 'math_agent',
            topicId: 'cone_topic_1',
        });
        assert.equal(ctxMetrics.source, 'dsh-token-meter');
        assert.ok(ctxMetrics.usedTokens > 0);
        assert.ok(ctxMetrics.percent >= 1 && ctxMetrics.percent <= 100);

        // 13. Verify REAL @deepseek-ai/dsh-tool-ask-user + UserQuestionService waterfall roundtrip
        let askStep = 0;
        const askEvents = [];
        const askWebContents = {
            isDestroyed: () => false,
            send(channel, payload) {
                askEvents.push({ channel, payload });
                if (payload?.type === 'user_question_request' && payload.questionId) {
                    setImmediate(() => {
                        runtime.answerUserQuestion({
                            questionId: payload.questionId,
                            answer: {
                                answers: [{ id: 'q_level', selected: ['先做直观类比 (推荐)'] }],
                            },
                        });
                    });
                }
            },
        };
        const askTurn = await runtime.runChatTurn({
            requestId: 'req_dsh_ask_1',
            messages: [
                { role: 'system', content: '你是 UniStudy 导师。' },
                { role: 'user', content: '帮我讲讲圆锥体积' },
            ],
            modelConfig: { model: 'deepseek-chat', stream: true },
            context: { agentId: 'math_agent', topicId: 'cone_ask_topic', executionMode: 'tool-orchestrated' },
            webContents: askWebContents,
            streamChannel: 'chat-stream-event',
            async *mockStreamHandler() {
                askStep += 1;
                if (askStep === 1) {
                    const askArgsStr = JSON.stringify({
                        questions: [{
                            id: 'q_level',
                            header: '节奏确认',
                            question: '你希望先看直观类比还是直接推导？',
                            options: [
                                { label: '先做直观类比 (推荐)', description: '用倒水实验建立直觉' },
                                { label: '直接推导积分', description: '走严密数学证明' },
                            ],
                        }],
                    });
                    yield { type: 'block-start', index: 0, blockType: 'tool-call' };
                    yield {
                        type: 'tool-call-delta',
                        index: 0,
                        id: 'tc_ask_1',
                        name: 'ask_user_question',
                        argumentsDelta: askArgsStr,
                    };
                    yield {
                        type: 'block-end',
                        index: 0,
                        block: { type: 'tool-call', id: 'tc_ask_1', name: 'ask_user_question', arguments: askArgsStr },
                    };
                    yield { type: 'finish', reason: { kind: 'tool-calls' } };
                } else {
                    yield { type: 'block-start', index: 0, blockType: 'text' };
                    yield { type: 'text-delta', index: 0, text: '好，那我们先用等底等高倒水实验来直观理解 1/3！' };
                    yield { type: 'block-end', index: 0, block: { type: 'text', text: '好，那我们先用等底等高倒水实验来直观理解 1/3！' } };
                    yield { type: 'finish', reason: { kind: 'stop' } };
                }
            },
        });
        assert.equal(askStep, 2, 'ask_user_question should pause turn, receive answer, and resume step 2');
        assert.ok(askEvents.some((e) => e.payload?.type === 'user_question_request'), 'Must emit user_question_request stream event');
        assert.match(askTurn.fullResponse, /倒水实验/);

        // 14. Verify REAL @deepseek-ai/dsh-plan-mode + @deepseek-ai/dsh-tool-todo + Compaction + Trajectory
        const planOn = await runtime.setPlanMode({
            agentId: 'math_agent',
            topicId: 'cone_topic_1',
            active: true,
        });
        assert.equal(planOn.active, true, 'Plan mode must commit active=true');
        const planCheck = await runtime.getPlanMode({ agentId: 'math_agent', topicId: 'cone_topic_1' });
        assert.equal(planCheck.active, true);

        let todoStep = 0;
        const todoEvents = [];
        const todoWebContents = {
            isDestroyed: () => false,
            send(channel, payload) {
                todoEvents.push({ channel, payload });
            },
        };
        const todoTurn = await runtime.runChatTurn({
            requestId: 'req_dsh_todo_1',
            messages: [
                { role: 'system', content: '你是 UniStudy 数学导师。' },
                { role: 'user', content: '给我列个圆锥学习清单' },
            ],
            modelConfig: { model: 'deepseek-chat', stream: true },
            context: { agentId: 'math_agent', topicId: 'cone_topic_1', executionMode: 'tool-orchestrated' },
            webContents: todoWebContents,
            streamChannel: 'chat-stream-event',
            async *mockStreamHandler() {
                todoStep += 1;
                if (todoStep === 1) {
                    const todoArgsStr = JSON.stringify({
                        todos: [
                            { content: '辨析半径 r 与直径 d', status: 'completed' },
                            { content: '推导圆锥体积 1/3 系数', status: 'in_progress' },
                            { content: '完成 2 道变式随堂题', status: 'pending' },
                        ],
                    });
                    yield { type: 'block-start', index: 0, blockType: 'tool-call' };
                    yield { type: 'tool-call-delta', index: 0, id: 'tc_todo_1', name: 'todo_write', argumentsDelta: todoArgsStr };
                    yield { type: 'block-end', index: 0, block: { type: 'tool-call', id: 'tc_todo_1', name: 'todo_write', arguments: todoArgsStr } };
                    yield { type: 'finish', reason: { kind: 'tool-calls' } };
                } else {
                    yield { type: 'block-start', index: 0, blockType: 'text' };
                    yield { type: 'text-delta', index: 0, text: '已生成 3 步学习计划清单，我们现在进行第 2 步！' };
                    yield { type: 'block-end', index: 0, block: { type: 'text', text: '已生成 3 步学习计划清单，我们现在进行第 2 步！' } };
                    yield { type: 'finish', reason: { kind: 'stop' } };
                }
            },
        });
        assert.equal(todoStep, 2);
        assert.match(todoTurn.fullResponse, /3 步学习计划清单/);
        assert.ok(todoEvents.some((e) => e.payload?.type === 'todo_update' && e.payload.todos?.length === 3), 'Must emit live todo_update stream event');

        const todosSnapshot = await runtime.getTodos({ agentId: 'math_agent', topicId: 'cone_topic_1' });
        assert.equal(todosSnapshot.todos.length, 3);
        assert.equal(todosSnapshot.todos[1].status, 'in_progress');

        const planOff = await runtime.setPlanMode({ agentId: 'math_agent', topicId: 'cone_topic_1', active: false });
        assert.equal(planOff.active, false);

        const compactRes = await runtime.compactSession({ agentId: 'math_agent', topicId: 'cone_topic_1' });
        assert.ok(compactRes && typeof compactRes.beforeTokens === 'number', 'compactSession should return metrics safely even without external LLM');

        const trajectory = await runtime.getSessionTrajectory({ agentId: 'math_agent', topicId: 'cone_topic_1' });
        assert.ok(trajectory.seq > 0 && trajectory.events.length > 0, 'Session trajectory must expose real DSH JSONL events');
        assert.ok(trajectory.events.some((e) => e.type === 'todo/write'), 'Trajectory must include todo/write event');
        assert.ok(trajectory.events.some((e) => e.type === 'plan/mode'), 'Trajectory must include plan/mode event');
        assert.ok(Array.isArray(trajectory.labEffectiveness?.labs), 'Trajectory must carry the lab effectiveness summary');
        assert.ok(trajectory.labEffectiveness.labs.some((l) => l.labKey === 'inline_lab:pendulum' && l.interactions >= 1), 'Inline lab use shows up in the lab effectiveness summary');

        // 15. Verify REAL @deepseek-ai/dsh-subagent + spawn-in-process + study_subagent foreground delegation
        let subagentCallStep = 0;
        const subagentTurn = await runtime.runChatTurn({
            requestId: 'req_dsh_subagent_1',
            messages: [
                { role: 'system', content: '你是 UniStudy 数学导师 Unico。' },
                { role: 'user', content: '请派教研子智能体出一道圆锥已知直径求体积的变式题' },
            ],
            modelConfig: { model: 'deepseek-chat', stream: true },
            context: { agentId: 'math_agent', topicId: 'cone_subagent_topic', executionMode: 'tool-orchestrated' },
            webContents: todoWebContents,
            streamChannel: 'chat-stream-event',
            async *mockStreamHandler() {
                subagentCallStep += 1;
                if (subagentCallStep === 1) {
                    const argsStr = JSON.stringify({
                        description: '编制圆锥直径变式题',
                        prompt: '请独立设计一道初中圆锥体积变式题，要求给出底面直径 d=8cm 与高 h=6cm，并写出防坑解析。',
                    });
                    yield { type: 'block-start', index: 0, blockType: 'tool-call' };
                    yield { type: 'tool-call-delta', index: 0, id: 'tc_sub_1', name: 'study_subagent', argumentsDelta: argsStr };
                    yield { type: 'block-end', index: 0, block: { type: 'tool-call', id: 'tc_sub_1', name: 'study_subagent', arguments: argsStr } };
                    yield { type: 'finish', reason: { kind: 'tool-calls' } };
                } else if (subagentCallStep === 2) {
                    // In-process child DSH subagent execution turn
                    yield { type: 'block-start', index: 0, blockType: 'text' };
                    yield { type: 'text-delta', index: 0, text: '【变式题】底面直径 d=8cm、高 h=6cm，先求半径 r=4cm，V=⅓π×4²×6=32π cm³。' };
                    yield { type: 'block-end', index: 0, block: { type: 'text', text: '【变式题】底面直径 d=8cm、高 h=6cm，先求半径 r=4cm，V=⅓π×4²×6=32π cm³。' } };
                    yield { type: 'finish', reason: { kind: 'stop' } };
                } else {
                    // Parent resumes with child's result
                    yield { type: 'block-start', index: 0, blockType: 'text' };
                    yield { type: 'text-delta', index: 0, text: '教研子智能体已为你命制变式题：d=8cm 时 r=4cm，体积为 32π cm³！' };
                    yield { type: 'block-end', index: 0, block: { type: 'text', text: '教研子智能体已为你命制变式题：d=8cm 时 r=4cm，体积为 32π cm³！' } };
                    yield { type: 'finish', reason: { kind: 'stop' } };
                }
            },
        });
        assert.equal(subagentCallStep, 3, 'study_subagent should run parent step 1 -> child in-process step 2 -> parent resume step 3');
        assert.match(subagentTurn.fullResponse, /32π/);
        assert.ok(subagentTurn.dshToolEvents.some((e) => e.name === 'study_subagent' && e.status === 'done' && e.summary.includes('32π')));
        const subTrajectory = await runtime.getSessionTrajectory({ agentId: 'math_agent', topicId: 'cone_subagent_topic' });
        assert.ok(subTrajectory.telemetryEvents.some((e) => e.type === 'subagent.end'), 'Subagent completion telemetry must be recorded');
    } finally {
        await runtime.dispose();
        await fs.rm(tmpRoot, { recursive: true, force: true });
    }
});

test('bundled DSH runtime is self-contained and configured for electron-builder packaging', async () => {
    const {
        resolveBundledDshRuntimePath,
        resolveDshRoot,
        loadDshPackages,
        clearDshPackageCache,
    } = await import('../src/modules/main/dsh/dshPackages.mjs');

    const prevEnv = process.env.UNISTUDY_DSH_ROOT;
    delete process.env.UNISTUDY_DSH_ROOT;
    clearDshPackageCache();

    try {
        const bundlePath = resolveBundledDshRuntimePath();
        assert.ok(bundlePath && bundlePath.endsWith(path.join('vendor', 'dsh-runtime', 'index.mjs')));
        assert.equal(resolveDshRoot(), path.dirname(bundlePath));

        const pkg = await loadDshPackages();
        assert.equal(pkg.dshSource, 'bundled');
        assert.equal(typeof pkg.Context, 'function');
        assert.equal(typeof pkg.AgentLoop, 'function');
        assert.equal(typeof pkg.JsonlSessionPersistence, 'function');
        assert.equal(typeof pkg.defineTool, 'function');
        assert.ok(pkg.dshManifest && pkg.dshManifest.entryCount >= 35);

        const appPkg = JSON.parse(await fs.readFile(path.resolve(__dirname, '../package.json'), 'utf8'));
        assert.equal(appPkg.scripts['sync:dsh'], 'node scripts/sync-dsh-runtime.js');
        assert.ok(appPkg.build.files.includes('vendor/**/*'));
        assert.ok(appPkg.build.asarUnpack.includes('vendor/dsh-runtime/**'));
    } finally {
        if (prevEnv === undefined) delete process.env.UNISTUDY_DSH_ROOT;
        else process.env.UNISTUDY_DSH_ROOT = prevEnv;
        clearDshPackageCache();
    }
});

test('studyBrief demo preview fallback and bulk deckImport unique card IDs + concept registration', async () => {
    const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'unistudy-dsh-audit-'));
    const { createUnistudyDshRuntime } = await import('../src/modules/main/dsh/runtime.mjs');
    const runtime = await createUnistudyDshRuntime({
        dataRoot: tmpRoot,
    });
    try {
        // Fresh demo workspace (0 real cards): study brief falls back to clearly badged demo preview
        const previewBrief = await runtime.memory.getStudyBrief({ studentName: '测试生' });
        assert.equal(previewBrief.isDemoPreview, true);
        assert.ok(previewBrief.brief.weakConcepts.length > 0, 'Demo preview brief should surface seeded weak concepts');
        assert.match(previewBrief.markdown, /内置演示预览/);

        // Bulk import multiple cards sharing the same concept tag in the same millisecond
        const bulkRes = await runtime.memory.importFlashcardDeck({
            fileName: 'physics.tsv',
            defaultSubject: '物理',
            rawText: [
                '#separator:tab',
                '牛顿第一定律又称什么？\t惯性定律\t力学',
                '牛顿第二定律公式？\tF = ma\t力学',
                '牛顿第三定律核心特征？\t大小相等、方向相反、作用在不同物体上\t力学',
            ].join('\n'),
        });
        assert.equal(bulkRes.imported, 3);
        const importedCards = (bulkRes.dashboard.allCards || []).filter((c) => !c.demo);
        assert.equal(importedCards.length, 3);
        const uniqueIds = new Set(importedCards.map((c) => c.id));
        assert.equal(uniqueIds.size, 3, 'Bulk imported cards in the same concept must have collision-free unique IDs');
        assert.ok(
            (bulkRes.dashboard.concepts || []).some((c) => c.label === '力学'),
            'Imported deck concepts should register onto the mastery map'
        );

        // Once real cards exist, study brief MUST strictly exclude demo data
        const realBrief = await runtime.memory.getStudyBrief({ studentName: '测试生' });
        assert.equal(realBrief.isDemoPreview, false);
        assert.equal(realBrief.brief.metrics.totalCards, 3);
        assert.doesNotMatch(realBrief.markdown, /内置演示预览/);
    } finally {
        await runtime.dispose();
        await fs.rm(tmpRoot, { recursive: true, force: true });
    }
});
