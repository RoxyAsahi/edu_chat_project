const test = require('node:test');
const assert = require('assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');

const loadPersona = () => import('../src/modules/main/dsh/tutorPersona.mjs');

test('the tutor persona is constant text with the rule order spelled out', async () => {
    const { UNISTUDY_TUTOR_PERSONA, LEARNER_PROFILE_HEADING, hasLearnerProfileBlock } = await loadPersona();
    assert.match(UNISTUDY_TUTOR_PERSONA, /Unico/);
    // Nothing that changes between turns: no dates, clock times or template slots.
    assert.doesNotMatch(UNISTUDY_TUTOR_PERSONA, /\d{4}[-/年]\d{1,2}|\d{1,2}:\d{2}|\$\{|\{\{/);
    // Guided learning outranks the topic prompt; tests and focus rounds outrank both.
    const order = ['闭卷自测', '苏格拉底引导学', '话题设定', '默认风格'].map((word) => UNISTUDY_TUTOR_PERSONA.indexOf(word, UNISTUDY_TUTOR_PERSONA.indexOf('规则冲突')));
    assert.ok(order.every((index) => index > 0), JSON.stringify(order));
    assert.deepEqual([...order].sort((a, b) => a - b), order);
    // Ask for the goal and grade when there is no learner profile yet.
    assert.match(UNISTUDY_TUTOR_PERSONA, /学习目标和年级/);
    assert.ok(UNISTUDY_TUTOR_PERSONA.includes(LEARNER_PROFILE_HEADING));
    assert.equal(hasLearnerProfileBlock(`【${LEARNER_PROFILE_HEADING}】\n- 当前学习目标：中考`), true);
    assert.equal(hasLearnerProfileBlock(`【${LEARNER_PROFILE_HEADING} (数学)】\n- 当前学习目标：中考`), true);
    assert.equal(hasLearnerProfileBlock('你是 数学。'), false);
});

test('the learner profile heading matches what the profile store writes', async () => {
    const { LEARNER_PROFILE_HEADING, hasLearnerProfileBlock } = await loadPersona();
    const { createLearnerProfileStore } = require('../src/modules/main/study/learnerProfileStore');
    const source = await fs.readFile(path.join(__dirname, '../src/modules/main/study/learnerProfileStore.js'), 'utf8');
    assert.equal(typeof createLearnerProfileStore, 'function');
    assert.ok(source.includes(`【${LEARNER_PROFILE_HEADING}`));

    const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'unistudy-profile-heading-test-'));
    try {
        const store = createLearnerProfileStore({ dataRoot: tmpRoot });
        await store.patchProfile({
            scope: 'global',
            section: 'currentGoals',
            text: '初三中考数学冲刺',
        });
        const rendered = await store.renderProfilePromptBlock({ agentId: 'math', agentName: '数学' });
        assert.ok(rendered.includes(`【${LEARNER_PROFILE_HEADING} (数学)】`), rendered);
        assert.equal(hasLearnerProfileBlock(rendered), true);
    } finally {
        await fs.rm(tmpRoot, { recursive: true, force: true });
    }
});

function textReply(text) {
    return async function* mockStreamHandler() {
        yield { type: 'block-start', index: 0, blockType: 'text' };
        yield { type: 'text-delta', index: 0, text };
        yield { type: 'block-end', index: 0, block: { type: 'text', text } };
        yield { type: 'finish', reason: { kind: 'stop' } };
    };
}

test('the system prompt is byte-identical across turns with different questions and recalled memory', async () => {
    const { createUnistudyDshRuntime } = await import('../src/modules/main/dsh/runtime.mjs');
    const { UNISTUDY_TUTOR_PERSONA } = await loadPersona();
    const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'unistudy-persona-test-'));
    let recallCount = 0;
    const runtime = await createUnistudyDshRuntime({
        dataRoot: tmpRoot,
        studyServices: {
            learnerProfileStore: {
                async renderProfilePromptBlock() {
                    return '【学习者常驻核心画像 (数学)】\n- 当前学习目标：初三中考数学';
                },
            },
            studyMemoryService: {
                async searchStudyMemory({ query }) {
                    recallCount += 1;
                    const text = `第 ${recallCount} 次回忆：和「${query}」有关的旧笔记 ${Date.now()}`;
                    return { refs: [], trayText: text, contextText: text, trace: null };
                },
            },
        },
    });

    const seen = [];
    const capture = (reply) => async function* mockStreamHandler(options) {
        seen.push(options);
        yield* textReply(reply)();
    };
    const guided = '[UniStudy 引导学 · 循序启发]\n你是学生的学习教练，用学生提问时用的语言回复。';
    const turn = (question, reply) => runtime.runChatTurn({
        requestId: `req_${seen.length}`,
        messages: [
            { role: 'system', content: `你是 数学。\n\n${guided}` },
            { role: 'user', content: question },
        ],
        modelConfig: { model: 'deepseek-chat', stream: true },
        context: { agentId: 'math', topicId: 'persona_topic', executionMode: 'tool-orchestrated' },
        webContents: { isDestroyed: () => false, send() {} },
        streamChannel: 'chat-stream-event',
        mockStreamHandler: capture(reply),
    });

    try {
        await turn('圆锥体积怎么算？', '先说说圆锥和圆柱的关系？');
        await turn('那半径扩大两倍呢？换个完全不同的问题。', '体积会怎样变化，你猜猜？');
        assert.equal(seen.length, 2);
        assert.equal(recallCount, 2, 'memory recall ran on both turns with different results');
        const extractSystemText = (options) => {
            if (typeof options?.system === 'string' && options.system.length > 0) {
                return options.system;
            }
            const sysMsgs = (options?.messages || []).filter((m) => m?.role === 'system');
            return sysMsgs
                .map((m) => (Array.isArray(m.content)
                    ? m.content.filter((b) => b?.type === 'text').map((b) => b.text).join('\n')
                    : String(m.content || '')))
                .join('\n');
        };
        const [first, second] = seen.map(extractSystemText);
        assert.ok(first.length > 0);
        assert.equal(second, first, 'system prompt changed between turns; the prompt cache would miss');

        // The persona leads; the topic prompt, guided rules and profile follow it.
        assert.ok(first.startsWith(UNISTUDY_TUTOR_PERSONA), first.slice(0, 200));
        const at = (needle) => first.indexOf(needle);
        assert.ok(at('你是 数学。') > at('[UniStudy 导师 · Unico]'));
        assert.ok(at('[UniStudy 引导学') > at('你是 数学。'));
        assert.ok(at('【学习者常驻核心画像') > at('你是 数学。'));
        // Recalled memory stays out of the system prompt.
        assert.doesNotMatch(first, /次回忆/);
    } finally {
        await runtime.dispose();
        await fs.rm(tmpRoot, { recursive: true, force: true });
    }
});

test('only subject tutors ask for the grade and for a recap; the goal goes into the profile', async () => {
    const { tutorPersonaFor, UNISTUDY_TUTOR_PERSONA, UNISTUDY_GENERAL_PERSONA } = await loadPersona();
    assert.match(UNISTUDY_TUTOR_PERSONA, /study_profile_patch（section=currentGoals）/);
    assert.match(UNISTUDY_TUTOR_PERSONA, /复述/);
    assert.doesNotMatch(UNISTUDY_GENERAL_PERSONA, /学习目标和年级|复述|study_profile_patch/);
    assert.match(UNISTUDY_GENERAL_PERSONA, /数值先核算/);
    assert.match(UNISTUDY_GENERAL_PERSONA, /规则冲突/);
    assert.equal(tutorPersonaFor('初三数学'), UNISTUDY_TUTOR_PERSONA);
    assert.equal(tutorPersonaFor('英文翻译助手'), UNISTUDY_GENERAL_PERSONA);
    assert.equal(tutorPersonaFor('写作润色'), UNISTUDY_GENERAL_PERSONA);
    // Unknown or missing names keep the tutor version.
    assert.equal(tutorPersonaFor('小明'), UNISTUDY_TUTOR_PERSONA);
    assert.equal(tutorPersonaFor(''), UNISTUDY_TUTOR_PERSONA);
});

test('main and renderer agree on which agents are subject tutors', async () => {
    const main = await loadPersona();
    const renderer = await import('../src/modules/renderer/app/composer/studyModeModel.js');
    for (const name of ['初三数学', '高考物理导师', 'English tutor', '英文翻译助手', '闲聊', '小明', '', '写作', '数学写作助手']) {
        assert.equal(main.looksLikeSubjectAgent(name), renderer.looksLikeSubjectAgent(name), name);
    }
});
