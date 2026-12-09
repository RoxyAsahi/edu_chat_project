const test = require('node:test');
const assert = require('assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');

test('eduSkills pure CRUD: 14 builtin skills, custom SKILL.md round-trip, and path-traversal guard', async () => {
    const eduSkills = await import('../src/modules/main/dsh/eduSkills.mjs');
    assert.equal(eduSkills.BUILTIN_EDU_SKILLS.length, 14);
    assert.ok(eduSkills.BUILTIN_EDU_SKILLS.some((s) => s.name === 'shanghai-en-summary'));
    assert.ok(eduSkills.BUILTIN_EDU_SKILLS.some((s) => s.name === 'math-proof-rigor'));
    assert.ok(eduSkills.BUILTIN_EDU_SKILLS.some((s) => s.name === 'insight-recall-coach'));
    for (const skill of eduSkills.BUILTIN_EDU_SKILLS) {
        assert.equal(eduSkills.validateSkillSlug(skill.name), skill.name);
        assert.ok(skill.title.length > 0);
        assert.ok(skill.subjectTag.length > 0);
        assert.ok(skill.content.trim().length > 20);
    }

    assert.equal(eduSkills.validateSkillSlug('../evil'), 'evil');
    assert.equal(eduSkills.validateSkillSlug('!!!'), '');
    assert.throws(() => eduSkills.formatSkillMarkdown({ name: '!!!', content: 'test' }), /仅支持/);
    assert.throws(() => eduSkills.formatSkillMarkdown({ name: 'valid-slug', content: '' }), /不能为空/);

    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'unistudy-skills-crud-'));
    try {
        const saved = await eduSkills.saveCustomSkillFile(tmpDir, {
            name: 'conic-section-steps',
            title: '圆锥曲线设而不求五步法',
            subjectTag: '数学',
            description: '联立方程、判别式与韦达定理拆题流程。',
            whenToUse: '遇到椭圆/双曲线直线相交大题时启用。',
            content: '# 步骤\n1. 先检验斜率是否存在。\n2. 写出联立方程与韦达定理。',
        });
        assert.equal(saved.name, 'conic-section-steps');
        assert.equal(saved.source, 'custom');
        assert.ok(saved.path.endsWith('SKILL.md'));

        const loaded = await eduSkills.loadCustomSkillFiles(tmpDir);
        assert.equal(loaded.length, 1);
        assert.equal(loaded[0].title, '圆锥曲线设而不求五步法');
        assert.equal(loaded[0].subjectTag, '数学');
        assert.match(loaded[0].content, /韦达定理/);

        const removed = await eduSkills.deleteCustomSkillFile(tmpDir, 'conic-section-steps');
        assert.equal(removed.removed, true);
        const afterDelete = await eduSkills.loadCustomSkillFiles(tmpDir);
        assert.equal(afterDelete.length, 0);
    } finally {
        await fs.rm(tmpDir, { recursive: true, force: true });
    }
});

test('DSH runtime live integration: skill tool execution, custom skill override, sessionInsights, and goal completion', async () => {
    const { createUnistudyDshRuntime } = await import('../src/modules/main/dsh/runtime.mjs');
    const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'unistudy-dsh-skills-rt-'));
    const runtime = await createUnistudyDshRuntime({
        dataRoot: tmpRoot,
        studyServices: null,
    });

    try {
        // 1. Default 8 built-in pedagogy skills mounted on ctx.skills
        const initialList = await runtime.listSkills();
        assert.ok(initialList.skills.length >= 8);
        const mathSkill = initialList.skills.find((s) => s.name === 'math-problem-diagnosis');
        assert.ok(mathSkill);
        assert.equal(mathSkill.source, 'builtin');
        assert.equal(mathSkill.editable, false);

        // 2. Save custom override with the same slug -> custom takes precedence (rank 250 < 600)
        const overrideRes = await runtime.saveCustomSkill({
            name: 'math-problem-diagnosis',
            title: '班主任定制版数学拆题法',
            subjectTag: '数学',
            description: '先画草图标已知条件，再列主方程。',
            whenToUse: '高二数学作业',
            content: '# 班主任定制规范\n1. 先画图。\n2. 再验算。',
        });
        assert.equal(overrideRes.skill.name, 'math-problem-diagnosis');
        const customDetail = await runtime.getSkill('math-problem-diagnosis');
        assert.equal(customDetail.skill.source, 'custom');
        assert.equal(customDetail.skill.editable, true);
        assert.match(customDetail.skill.content, /班主任定制规范/);

        // 3. Delete custom override -> builtin seamlessly restored
        await runtime.deleteCustomSkill('math-problem-diagnosis');
        const restoredDetail = await runtime.getSkill('math-problem-diagnosis');
        assert.equal(restoredDetail.skill.source, 'builtin');
        assert.equal(restoredDetail.skill.editable, false);

        // 4. Create goal & mark complete cleanly
        const createdGoal = await runtime.setGoal({
            agentId: 'math_agent',
            topicId: 'skill_topic_1',
            objective: '掌握电磁感应双杆模型',
        });
        assert.equal(createdGoal.goal.objective, '掌握电磁感应双杆模型');
        const completedGoal = await runtime.completeGoal({
            agentId: 'math_agent',
            topicId: 'skill_topic_1',
        });
        assert.equal(completedGoal.goal.phase, 'complete');

        // 5. Execute a real DSH agent turn calling native `skill` tool and verify `sessionInsights`
        let step = 0;
        const turnResult = await runtime.runChatTurn({
            requestId: 'req_skill_turn_1',
            messages: [
                { role: 'system', content: '你是 UniStudy 数学导师。' },
                { role: 'user', content: '请帮我用数学拆题讲法分析这道圆锥曲线题。' },
            ],
            modelConfig: { model: 'deepseek-chat', stream: true },
            context: { agentId: 'math_agent', topicId: 'skill_topic_1', executionMode: 'tool-orchestrated' },
            webContents: null,
            async *mockStreamHandler() {
                step += 1;
                if (step === 1) {
                    const args = JSON.stringify({ name: 'math-problem-diagnosis' });
                    yield { type: 'block-start', index: 0, blockType: 'tool-call' };
                    yield { type: 'tool-call-delta', index: 0, id: 'tc_skill_1', name: 'skill', argumentsDelta: args };
                    yield {
                        type: 'block-end',
                        index: 0,
                        block: { type: 'tool-call', id: 'tc_skill_1', name: 'skill', arguments: args },
                    };
                    yield { type: 'finish', reason: { kind: 'tool-calls' } };
                } else {
                    yield { type: 'block-start', index: 0, blockType: 'text' };
                    yield { type: 'text-delta', index: 0, text: '已加载数学拆题规范！我们先从识别几何条件开始，你觉得第一步该设哪个未知量？' };
                    yield {
                        type: 'block-end',
                        index: 0,
                        block: {
                            type: 'text',
                            text: '已加载数学拆题规范！我们先从识别几何条件开始，你觉得第一步该设哪个未知量？',
                        },
                    };
                    yield { type: 'finish', reason: { kind: 'stop' } };
                }
            },
        });

        assert.equal(step, 2);
        assert.ok(turnResult.dshToolEvents.some((e) => e.name === 'skill' && !e.isError));
        assert.ok(turnResult.sessionInsights);
        assert.ok(turnResult.sessionInsights.sessionStats);
        assert.ok(turnResult.sessionInsights.sessionStats.turns >= 1);
        assert.ok(turnResult.sessionInsights.sessionStats.steps >= 2);
        assert.equal(typeof turnResult.sessionInsights.sessionStats.toolMs, 'number');
        assert.ok(Array.isArray(turnResult.sessionInsights.turnOutline));
        assert.ok(turnResult.sessionInsights.turnOutline.length >= 1);

        const queriedInsights = await runtime.getSessionInsights({
            agentId: 'math_agent',
            topicId: 'skill_topic_1',
        });
        assert.ok(queriedInsights.sessionStats.turns >= 1);
        assert.ok(queriedInsights.turnOutline.length >= 1);

        // 6. Canonical DSH MessageFeedback put -> list -> trajectory enrichment -> delete
        const putPos = await runtime.putMessageFeedback({
            agentId: 'math_agent',
            topicId: 'skill_topic_1',
            messageId: 'req_skill_turn_1',
            rating: 'positive',
            category: 'task-result',
            note: '步骤很清晰',
        });
        assert.equal(putPos.canonicalWritten, true);
        assert.equal(putPos.item.rating, 'positive');
        assert.equal(putPos.summary.satisfactionRate, 100);

        const traj = await runtime.getSessionTrajectory({
            agentId: 'math_agent',
            topicId: 'skill_topic_1',
        });
        assert.ok(traj.sessionStats && traj.sessionStats.turns >= 1);
        assert.equal(traj.feedbackSummary.positive, 1);
        assert.ok(traj.events.some((e) => e.type === 'feedback/message-put'));
        assert.ok(traj.events.some((e) => e.type === 'tool/call' && e.toolName === 'skill'));

        const delRes = await runtime.deleteMessageFeedback({
            agentId: 'math_agent',
            topicId: 'skill_topic_1',
            messageId: 'req_skill_turn_1',
        });
        assert.equal(delRes.deleted, true);
        const afterDelList = await runtime.listMessageFeedback({
            agentId: 'math_agent',
            topicId: 'skill_topic_1',
        });
        assert.equal(afterDelList.items.length, 0);
    } finally {
        await runtime.dispose();
        await fs.rm(tmpRoot, { recursive: true, force: true });
    }
});
