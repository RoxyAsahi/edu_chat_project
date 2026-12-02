const test = require('node:test');
const assert = require('assert/strict');

const {
    DEFAULT_DIV_RENDER_INSTRUCTION,
    resolvePromptVariables,
    resolvePromptMessageSet,
} = require('../src/modules/main/utils/promptVariableResolver');
const {
    DEFAULT_AGENT_BUBBLE_THEME_PROMPT,
} = require('../src/modules/main/utils/settingsSchema');

test('resolvePromptVariables resolves builtin and derived agent alias tokens', () => {
    const result = resolvePromptVariables('我是{{Nova}}。{{UserName}} 在 {{TopicName}}。', {
        settings: { userName: 'SmokeUser' },
        agentConfig: { name: 'Lite Real Test Nova' },
        context: { topicName: '真实压力测试' },
    });

    assert.equal(result.resolvedPrompt, '我是Nova。SmokeUser 在 真实压力测试。');
    assert.deepEqual(result.unresolvedTokens, []);
    assert.equal(result.substitutions.Nova, 'Nova');
    assert.equal(result.substitutions.UserName, 'SmokeUser');
});

test('resolvePromptVariables keeps unresolved tokens visible and reports them', () => {
    const result = resolvePromptVariables('Hello {{MissingAlias}}', {
        agentConfig: { name: 'Lite Real Test Nova' },
    });

    assert.equal(result.resolvedPrompt, 'Hello {{MissingAlias}}');
    assert.deepEqual(result.unresolvedTokens, ['MissingAlias']);
});

test('resolvePromptVariables resolves RenderingGuide locally', () => {
    const result = resolvePromptVariables('Output formatting requirement: {{RenderingGuide}}');

    assert.equal(
        result.resolvedPrompt,
        `Output formatting requirement: ${DEFAULT_DIV_RENDER_INSTRUCTION}`
    );
    assert.deepEqual(result.unresolvedTokens, []);
});

test('resolvePromptVariables resolves only the date, at the end, in the default bubble theme prompt', () => {
    const result = resolvePromptVariables(DEFAULT_AGENT_BUBBLE_THEME_PROMPT);

    assert.match(result.resolvedPrompt, /今天是 \d{4}-\d{2}-\d{2}。$/);
    assert.doesNotMatch(result.resolvedPrompt, /\d{2}:\d{2}:\d{2}/);
    assert.equal(result.resolvedPrompt.includes('{{CurrentDate}}'), false);
    assert.deepEqual(result.unresolvedTokens, []);
});

test('resolvePromptVariables resolves study profile variables and DailyNoteGuide locally', () => {
    const result = resolvePromptVariables('{{StudentName}} / {{Grade}} @ {{StudyWorkspace}} / {{WorkEnvironment}}\n{{DailyNoteGuide}}', {
        settings: {
            userName: 'FallbackUser',
            studyProfile: {
                studentName: 'Alice',
                grade: '高二',
                studyWorkspace: 'Dorm A-301',
                workEnvironment: 'Laptop + Pen Tablet',
            },
        },
        agentConfig: {
            name: 'Hornet_验收',
        },
    });

    assert.match(result.resolvedPrompt, /Alice \/ 高二 @ Dorm A-301 \/ Laptop \+ Pen Tablet/);
    assert.match(result.resolvedPrompt, /unistudy_daily_note/);
    assert.doesNotMatch(result.resolvedPrompt, /<<<\[TOOL_REQUEST\]>>>|「始」/);
    assert.match(result.resolvedPrompt, /默认归档到当前学科 \/ Agent：Hornet_验收/);
    assert.doesNotMatch(result.resolvedPrompt, /\[Hornet_验收\]Hornet_验收/);
    assert.deepEqual(result.unresolvedTokens, []);
});

test('resolvePromptVariables suppresses DailyNoteGuide when study log loop is disabled', () => {
    const result = resolvePromptVariables('协议：{{DailyNoteGuide}}', {
        settings: {
            studyLogPolicy: {
                enabled: false,
                enableDailyNotePromptVariables: true,
            },
        },
    });

    assert.equal(result.resolvedPrompt, '协议：');
    assert.deepEqual(result.unresolvedTokens, []);
});

test('resolvePromptVariables resolves bundled emoticon variables and aliases', () => {
    const result = resolvePromptVariables('{{EmoticonGuide}}\n{{EmoticonGuide}}\n{{GeneralEmoticonPath}}', {
        settings: {
            enableEmoticonPrompt: true,
        },
        context: {
            emoticonPromptData: {
                resolvedPrompt: 'Use <img src="/表情包/阿巴阿巴.jpg" width="120">.',
                variables: {
                    GeneralEmoticonPath: '/表情包',
                    GeneralEmoticonList: '阿巴阿巴.jpg|啊？.jpg',
                    EmoticonPackSummary: '表情包 (/表情包): 阿巴阿巴.jpg|啊？.jpg',
                },
            },
        },
    });

    assert.match(result.resolvedPrompt, /Use <img src="\/表情包\/阿巴阿巴.jpg" width="120">/);
    assert.match(result.resolvedPrompt, /\/表情包/);
    assert.deepEqual(result.unresolvedTokens, []);
});

test('resolvePromptMessageSet resolves text content inside message arrays', () => {
    const result = resolvePromptMessageSet([{
        role: 'system',
        content: [
            { type: 'text', text: '你好，{{AgentName}}。' },
            { type: 'image_url', image_url: 'https://example.com/demo.png' },
        ],
    }], {
        context: { agentName: 'Nova' },
    });

    assert.equal(result.messages[0].content[0].text, '你好，Nova。');
    assert.equal(result.messages[0].content[1].image_url, 'https://example.com/demo.png');
});

test('stabilizeBubbleThemePromptTime moves a saved per-second time line to a date line at the end', () => {
    const { stabilizeBubbleThemePromptTime } = require('../src/modules/main/utils/settingsSchema');
    const legacy = '当前真实时间：{{CurrentDateTime}}。\r\n\r\nOutput formatting requirement: {{RenderingGuide}}';
    const stable = stabilizeBubbleThemePromptTime(legacy);
    assert.equal(stable, 'Output formatting requirement: {{RenderingGuide}}\n\n今天是 {{CurrentDate}}。');
    assert.equal(stabilizeBubbleThemePromptTime('现在 {{CurrentDateTime}}'), '现在 {{CurrentDate}}');
    assert.equal(stabilizeBubbleThemePromptTime('no time here'), 'no time here');
    assert.equal(stabilizeBubbleThemePromptTime(null), null);
});
