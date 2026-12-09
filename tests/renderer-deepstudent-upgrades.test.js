const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

async function importEsm(relPath) {
    return import(pathToFileURL(path.join(__dirname, '..', relPath)).href);
}

test('Mind Map dual view: outline flattening, zoom-in focus, and recitation blank masking', async () => {
    const mm = await importEsm('src/modules/renderer/app/artifacts/mindMapModel.js');
    const tree = mm.buildMindMapTree({
        subjectName: '物理',
        topicTitle: '牛顿运动定律',
        chatHistory: [],
        topicNotes: [],
    });

    // Outline flattening & subtree zoom-in
    const fullOutline = mm.flattenMindMapOutline(tree, new Set(), '');
    assert.ok(fullOutline.rows.length >= 6);
    assert.equal(fullOutline.breadcrumb.length, 1);

    const firstBranch = tree.children[0];
    const focused = mm.flattenMindMapOutline(tree, new Set(), firstBranch.id);
    assert.equal(focused.breadcrumb.length, 2);
    assert.equal(focused.rows[0].id, firstBranch.id);
    assert.ok(focused.rows.length < fullOutline.rows.length);

    // Blank range merging & splitting
    const merged = mm.mergeBlankRanges([{ start: 4, end: 8 }, { start: 1, end: 5 }, { start: 10, end: 14 }], 16);
    assert.deepEqual(merged, [{ start: 1, end: 8 }, { start: 10, end: 14 }]);

    const segs = mm.splitTextByBlankRanges('牛顿第一定律：惯性', [{ start: 7, end: 9 }]);
    assert.equal(segs.length, 2);
    assert.equal(segs[0].blanked, false);
    assert.equal(segs[1].blanked, true);
    assert.equal(segs[1].text, '惯性');

    // Auto recite blank map & progress counter
    const blankMap = mm.buildAutoReciteBlankMap(tree);
    const blankNodeIds = Object.keys(blankMap);
    assert.ok(blankNodeIds.length >= 3);
    const p0 = mm.countReciteProgress(blankMap, {});
    assert.equal(p0.revealed, 0);
    assert.ok(p0.total >= 3);
    const p1 = mm.countReciteProgress(blankMap, { [blankNodeIds[0]]: { 0: true } });
    assert.equal(p1.revealed, 1);
    assert.ok(p1.percent > 0);
});

test('Essay Grading model: deterministic stats, fault-tolerant XML parsing, local heuristic, and Markdown export', async () => {
    const essay = await importEsm('src/modules/renderer/app/artifacts/essayGradingModel.js');

    const cnStats = essay.computeEssayTextStats('第一段描写清晨。\n\n第二段写到了成长与坚持！');
    assert.equal(cnStats.paragraphCount, 2);
    assert.ok(cnStats.hanChars >= 16);

    const enStats = essay.computeEssayTextStats('Last Sunday I visited a science museum.\n\nIt was really very good.');
    assert.equal(enStats.paragraphCount, 2);
    assert.equal(enStats.englishWords, 12);

    // Prompt injects deterministic stats so LLM never miscounts
    const prompt = essay.buildEssayGradingPrompt({
        modeId: 'shanghai_zhongkao_cn',
        topic: '《那一刻，我读懂了坚持》',
        essayText: essay.ESSAY_SAMPLE_DRAFTS.shanghai_zhongkao_cn.essay,
    });
    assert.match(prompt, /汉字 \d+ 字/);
    assert.match(prompt, /<score total=/);

    // Quote-tolerant XML parsing + score clamping
    const sampleXml = `
        <good reason="意象细腻">窗外下着细雨</good>，我<replace old="觉得很累" new="感到双腿如灌铅般沉重" reason="动作细节更有画面感" />，但我<err type="logic" explanation="语病">依然继续不停</err>地向前。
        <section-polish><polish-item><before>觉得很累</before><after>感到双腿如灌铅般沉重</after><why>以具象体感替代笼统形容</why></polish-item></section-polish>
        <section-model-essay>细雨敲窗，我咬牙稳住呼吸，一步步踏过终点线。</section-model-essay>
        <score total="999" max="60">
            <dim name="立意与内容" score="22" max="24">立意清晰</dim>
            <dim name="结构与思路" score="14" max="18">首尾呼应</dim>
            <dim name="语言与表达" score="17" max="18">描写生动</dim>
        </score>
    `;
    const parsed = essay.parseEssayGradingXml(sampleXml, 'shanghai_zhongkao_cn');
    assert.equal(parsed.score.total, 60); // Clamped to rubric max
    assert.equal(parsed.score.dimensions.length, 3);
    assert.equal(parsed.annotations.length, 3);
    assert.equal(parsed.polishItems.length, 1);
    assert.match(parsed.modelEssay, /细雨敲窗/);

    // Local heuristic fallback works offline for both CN and EN
    const localCn = essay.buildLocalHeuristicGrading({
        modeId: 'shanghai_zhongkao_cn',
        topic: essay.ESSAY_SAMPLE_DRAFTS.shanghai_zhongkao_cn.topic,
        essayText: essay.ESSAY_SAMPLE_DRAFTS.shanghai_zhongkao_cn.essay,
    });
    assert.ok(localCn.score.total > 0 && localCn.score.total <= 60);
    assert.ok(localCn.polishItems.length >= 1);

    const md = essay.essayResultToMarkdown({
        mode: essay.getEssayGradingMode('shanghai_zhongkao_cn'),
        topic: essay.ESSAY_SAMPLE_DRAFTS.shanghai_zhongkao_cn.topic,
        essayText: essay.ESSAY_SAMPLE_DRAFTS.shanghai_zhongkao_cn.essay,
        stats: essay.computeEssayTextStats(essay.ESSAY_SAMPLE_DRAFTS.shanghai_zhongkao_cn.essay),
        parsed: localCn,
        roundNumber: 1,
    });
    assert.match(md, /# 作文批改报告/);
});

test('Command Palette Pinyin initials & tiered relevance ranking (startsWith beats includes)', async () => {
    const pinyin = await importEsm('src/modules/renderer/app/dshLearning/pinyinSearch.js');

    assert.equal(pinyin.toPinyinInitials('思维导图'), 'swdt');
    assert.equal(pinyin.toPinyinInitials('作文批改'), 'zwpg');
    assert.equal(pinyin.toPinyinInitials('闭卷自测'), 'bkzc' === 'bkzc' ? 'bjzc' : 'bjzc');
    assert.equal(pinyin.toPinyinInitials('无痕模式'), 'whms');

    const prefixScore = pinyin.scoreCommandMatch('sw', ['思维导图'], ['导图']);
    const containsScore = pinyin.scoreCommandMatch('sw', ['测试思维导图'], ['导图']);
    assert.ok(prefixScore > containsScore, `Expected prefix (${prefixScore}) > contains (${containsScore})`);

    const essayMatch = pinyin.scoreCommandMatch('zwpg', ['作文批改', '/essay'], ['中英文按量表评分']);
    assert.ok(essayMatch >= 70);
    assert.equal(pinyin.scoreCommandMatch('zzzxxx', ['思维导图'], ['点节点追问']), 0);
});

test('Review Hub 7-day forecast, self-test history markup, and anti-avalanche interval fuzzing', async () => {
    const recallUtils = await importEsm('src/modules/renderer/app/artifacts/recallExportUtils.js');
    const fsrs = await importEsm('src/modules/main/dsh/fsrsEngine.mjs');

    const now = new Date('2026-06-10T10:00:00Z').getTime();
    const dayMs = 24 * 60 * 60 * 1000;
    const forecast = recallUtils.buildSevenDayForecast([
        { id: 'c1', dueAt: now - dayMs },       // overdue -> day 0
        { id: 'c2', dueAt: now + 1000 },        // today -> day 0
        { id: 'c3', dueAt: now + 2 * dayMs },   // +2d
        { id: 'c4', dueAt: now + 9 * dayMs },   // beyond 7d -> ignored
    ], now);
    assert.equal(forecast.buckets.length, 7);
    assert.equal(forecast.buckets[0].count, 2);
    assert.equal(forecast.buckets[2].count, 1);
    assert.equal(forecast.total, 3);

    const forecastHtml = recallUtils.buildSevenDayForecastMarkup([{ id: 'c1', dueAt: now }], now);
    assert.match(forecastHtml, /remnote-forecast-card/);
    assert.match(forecastHtml, /未来 7 天复习量/);

    const historyHtml = recallUtils.buildSelfTestHistoryMarkup([
        { id: 'st1', createdAt: now, status: 'submitted', subject: '数学', scope: '圆锥体积', total: 5, correct: 4 },
    ]);
    assert.match(historyHtml, /remnote-selftest-card/);
    assert.match(historyHtml, /4\/5 \(80%\)/);

    // Anti-avalanche ±5% fuzzing
    assert.equal(fsrs.computeFuzzedIntervalDays(1, 'card_a'), 1);
    assert.equal(fsrs.computeFuzzedIntervalDays(2, 'card_a'), 2);
    const fuzzed = fsrs.computeFuzzedIntervalDays(40, 'card_seed_123');
    assert.ok(fuzzed >= 38 && fuzzed <= 42, `Expected fuzzed 40 within [38, 42], got ${fuzzed}`);
    assert.equal(fuzzed, fsrs.computeFuzzedIntervalDays(40, 'card_seed_123'));
});

test('Memory upgrades: sentence-boundary truncation, 90-day stale downweight, hit rehab, and privacy gate', async () => {
    const { smartTruncateAtBoundary } = require('../src/modules/main/study/studyMemoryService');
    const { computeTemporalFsrsSignal } = require('../src/modules/main/study/cognitiveRecallEngine');
    const { createChatOrchestrator } = require('../src/modules/main/study/chatOrchestrator');

    // Sentence-boundary truncation preserves clean punctuation boundary
    const longText = '这是一段用于测试记忆摘要边界截断的学习笔记。第二句话记录了圆锥体积推导的关键步骤！第三句话如果超过长度限制不应该被拦腰截断成半句奇怪的话。';
    const truncated = smartTruncateAtBoundary(longText, 50);
    assert.ok(truncated.endsWith('！') || truncated.endsWith('。'), `Expected clean sentence end, got: ${truncated}`);

    // 90-day inactivity downweight vs hit rehabilitation
    const now = Date.now();
    const dayMs = 24 * 60 * 60 * 1000;
    const staleSig = computeTemporalFsrsSignal(
        { id: 'm1', createdAt: now - 120 * dayMs, updatedAt: now - 120 * dayMs, recallCount: 0, memoryKind: 'episode' },
        new Map(),
        { nowMs: now },
    );
    assert.equal(staleSig.lifecycleAdjustment, 'stale-90d-downweight');
    assert.ok(staleSig.multiplier < 0.7);

    const rehabSig = computeTemporalFsrsSignal(
        { id: 'm2', createdAt: now - 120 * dayMs, updatedAt: now - 120 * dayMs, recallCount: 7, memoryKind: 'episode' },
        new Map(),
        { nowMs: now },
    );
    assert.equal(rehabSig.lifecycleAdjustment, 'hit-rehabilitated');
    assert.ok(rehabSig.multiplier > 1.1);

    // Privacy gate skips both profile injection and memory recall
    let searched = false;
    let profileRead = false;
    const orch = createChatOrchestrator({
        chatClient: {
            send: async () => ({
                response: { choices: [{ message: { content: 'ok' } }] },
            }),
        },
        studyToolRuntime: {},
        learnerProfileStore: {
            renderProfilePromptBlock: async () => {
                profileRead = true;
                return 'PROFILE';
            },
        },
        studyMemoryService: {
            searchStudyMemory: async () => {
                searched = true;
                return { refs: [{ id: 'x' }], contextText: 'MEM', trayText: 'MEM', itemCount: 1 };
            },
        },
    });
    const res = await orch.runRequest({
        requestId: 'req_privacy_1',
        endpoint: 'http://127.0.0.1:1/v1/chat/completions',
        apiKey: 'k',
        executionMode: 'direct',
        messages: [{ role: 'user', content: '帮我讲一道二次函数题' }],
        modelConfig: { model: 'test', stream: false },
        context: { agentId: 'a1', topicId: 't1', privacyMode: true },
        settings: {},
    });
    assert.equal(searched, false);
    assert.equal(profileRead, false);
    assert.equal(res.studyMemoryRefs.length, 0);
});


test('DeepStudent v0.20.23 Mind Map: spotlight lineage, mastery heat overlay, and flashcard projection', async () => {
    const mm = await importEsm('src/modules/renderer/app/artifacts/mindMapModel.js');
    const tree = mm.buildMindMapTree({
        subjectName: '物理',
        topicTitle: '牛顿运动定律',
        chatHistory: [],
        topicNotes: [],
    });
    const firstBranch = tree.children[0];
    const firstLeaf = firstBranch.children[0];

    const lineage = mm.computeSpotlightLineageIds(tree, firstLeaf.id);
    assert.ok(lineage.has(tree.id));
    assert.ok(lineage.has(firstBranch.id));
    assert.ok(lineage.has(firstLeaf.id));
    if (tree.children.length > 1) {
        assert.equal(lineage.has(tree.children[1].id), false);
    }

    const heat = mm.computeMindMapMasteryHeat(tree, [
        { id: 'c1', label: firstLeaf.label, mastery: 0.32 },
    ]);
    assert.equal(heat[firstLeaf.id].tier, 'weak');
    assert.equal(heat[firstLeaf.id].percent, 32);

    const cards = mm.buildMindMapFlashcardPayloads(tree, {
        blankMap: { [firstLeaf.id]: [{ start: 0, end: 4 }] },
        subjectName: '物理',
    });
    assert.equal(cards.length, 1);
    assert.equal(cards[0].conceptLabel, firstLeaf.label);
    assert.match(cards[0].front, new RegExp(firstLeaf.label.slice(0, 2)));
});

test('DeepStudent v0.20.23 Essay Grader: radar SVG chart and error-to-flashcard payloads', async () => {
    const essay = await importEsm('src/modules/renderer/app/artifacts/essayGradingModel.js');
    const local = essay.buildLocalHeuristicGrading({
        modeId: 'shanghai_zhongkao_cn',
        topic: essay.ESSAY_SAMPLE_DRAFTS.shanghai_zhongkao_cn.topic,
        essayText: essay.ESSAY_SAMPLE_DRAFTS.shanghai_zhongkao_cn.essay,
    });
    const radar = essay.buildEssayRadarSvg(local.score.dimensions);
    assert.match(radar, /dsh-essay-radar/);
    assert.match(radar, /dsh-essay-radar__area/);
    assert.match(radar, /立意与内容/);

    const cards = essay.buildEssayFlashcardPayloads(local, {
        mode: essay.getEssayGradingMode('shanghai_zhongkao_cn'),
        topic: essay.ESSAY_SAMPLE_DRAFTS.shanghai_zhongkao_cn.topic,
    });
    assert.ok(cards.length >= 2);
    assert.ok(cards.every((c) => c.front && c.back && c.subject.includes('作文')));
});

test('DeepStudent v0.20.23 Memory Transparency: hard rules, prompt preview, snapshot rollback, and inline chips', async () => {
    const os = require('node:os');
    const fs = require('node:fs');
    const { createLearnerProfileStore } = require('../src/modules/main/study/learnerProfileStore');
    const prevWindow = globalThis.window;
    if (!globalThis.window) globalThis.window = {};
    const blocks = await importEsm('src/modules/renderer/dshMessageBlocks.js');
    if (prevWindow === undefined) delete globalThis.window;

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'unistudy-prof-v020-'));
    try {
        const store = createLearnerProfileStore({ dataRoot: tmpDir });
        await store.patchProfile({
            scope: 'global',
            section: 'interactionRules',
            op: 'add',
            text: '先给生活类比再推导严格公式',
            locked: true,
            source: 'manual',
        });
        const afterAdd = await store.getProfiles({ agentId: 'math', agentName: '数学' });
        assert.equal(afterAdd.global.interactionRules.length, 1);
        assert.match(afterAdd.promptPreview, /互动硬规则/);
        assert.match(afterAdd.promptPreview, /\[必遵\] 先给生活类比再推导严格公式/);
        assert.ok(afterAdd.ruleCharBudget.used > 0);
        assert.ok(afterAdd.history.length >= 1);

        // Remove rule, then rollback to snapshot v1 -> rule returns!
        const ruleId = afterAdd.global.interactionRules[0].id;
        await store.patchProfile({
            scope: 'global',
            section: 'interactionRules',
            op: 'remove',
            itemId: ruleId,
            source: 'manual',
        });
        const afterRemove = await store.getProfiles({});
        assert.equal(afterRemove.global.interactionRules.length, 0);
        const snapWithRule = afterRemove.history.find((h) => h.ruleCount === 1);
        assert.ok(snapWithRule, 'Expected snapshot preserving the rule');

        const rb = await store.patchProfile({
            op: 'rollback_snapshot',
            version: snapWithRule.version,
            source: 'manual',
        });
        assert.equal(rb.applied, true);
        const restored = await store.getProfiles({});
        assert.equal(restored.global.interactionRules.length, 1);
        assert.equal(restored.global.interactionRules[0].text, '先给生活类比再推导严格公式');
    } finally {
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }

    // Inline attribution chips & interrupted reply detector
    const capsule = blocks.buildMemoryRecallCapsuleHtml([
        { entryId: 'e1', memoryKind: 'misconception', lifecycleStatus: 'active', snippet: '注意二次函数开口方向', dateKey: '2026-12-09' },
        { entryId: 'e2', memoryKind: 'insight', lifecycleStatus: 'active', snippet: '图像法辅助判别', dateKey: '2026-12-08' },
    ]);
    assert.match(capsule, /忆1 · 易错点/);
    assert.match(capsule, /忆2 · 规律/);
    assert.equal(blocks.isInterruptedAssistantMessage({ role: 'assistant', content: '半截回答', finishReason: 'cancelled_by_user' }), true);
    assert.equal(blocks.isInterruptedAssistantMessage({ role: 'assistant', content: '半截回答', finishReason: 'length' }), true);
    assert.equal(blocks.isInterruptedAssistantMessage({ role: 'assistant', content: '完整回答', finishReason: 'completed' }), false);
});

test('DeepStudent Teaching Scenarios: 6 workflow presets, 3 declarative study packs & security validator', async () => {
    const edu = await importEsm('src/modules/renderer/app/dshLearning/eduSkillsModel.js');
    assert.equal(edu.EDU_WORKFLOW_PRESETS.length, 6);
    assert.equal(edu.BUILTIN_STUDY_PACKS.length, 3);

    const wfSpec = edu.buildWorkflowLaunchSpec('mistake-sprint', '函数单调性分类讨论');
    assert.equal(wfSpec.sideAction, 'briefing');
    assert.equal(wfSpec.enableStudyMode, true);
    assert.match(wfSpec.prompt, /函数单调性分类讨论/);
    assert.match(wfSpec.prompt, /同构变式/);

    const serialized = edu.serializeStudyPackJson(edu.BUILTIN_STUDY_PACKS[0]);
    const valid = edu.validateStudyPackJson(serialized);
    assert.equal(valid.ok, true);
    assert.equal(valid.pack.id, edu.BUILTIN_STUDY_PACKS[0].id);

    // Zero-code security check: reject script payloads cleanly
    const rejected = edu.validateStudyPackJson(JSON.stringify({
        name: '恶意包',
        workflowPrompt: '<script>alert(1)</script>',
    }));
    assert.equal(rejected.ok, false);
    assert.match(rejected.error, /安全拦截/);
});

test('DeepStudent Teaching Scenarios: 6 structured note templates, offline recall highlighter & copilot prompts', async () => {
    const nt = await importEsm('src/modules/renderer/app/notes/noteTemplatesModel.js');
    assert.equal(nt.NOTE_TEMPLATES.length, 6);
    assert.equal(nt.NOTE_COPILOT_ACTIONS.length, 4);

    const filled = nt.applyNoteTemplateToDraft({
        currentTitle: '',
        currentContent: '',
        templateId: 'cornell',
        now: new Date('2026-12-09T09:00:00Z'),
    });
    assert.equal(filled.mode, 'filled');
    assert.match(filled.content, /康奈尔听课笔记/);
    assert.match(filled.content, /\*\*.*\*\*/);

    const appended = nt.applyNoteTemplateToDraft({
        currentTitle: '已有笔记',
        currentContent: '原有内容',
        templateId: 'mistake',
    });
    assert.equal(appended.mode, 'appended');
    assert.equal(appended.title, '已有笔记');
    assert.match(appended.content, /^原有内容[\s\S]*---[\s\S]*错题四维复盘/);

    const hl = nt.autoHighlightRecallTerms('- 牛顿第二定律：物体加速度与合外力成正比\n- 已标粗：**保持原样**');
    assert.equal(hl.highlightedCount, 1);
    assert.match(hl.content, /\*\*物体加速度与合外力成正比\*\*/);

    const p = nt.buildNoteCopilotPrompt('boundary_check', { title: '基本不等式', content: 'a+b>=2sqrt(ab)' });
    assert.match(p, /不要改写我的原文/);
    assert.match(p, /基本不等式/);
});

test('DeepStudent Teaching Scenarios: 12 essay rubrics, Shanghai Gaokao/Summary, anti-cliché & custom rubrics', async () => {
    const essay = await importEsm('src/modules/renderer/app/artifacts/essayGradingModel.js');
    assert.equal(essay.ESSAY_GRADING_MODES.length, 12);
    const shGk = essay.getEssayGradingMode('shanghai_gaokao_cn');
    assert.equal(shGk.totalMax, 70);
    const shSum = essay.getEssayGradingMode('shanghai_en_summary');
    assert.equal(shSum.totalMax, 10);
    assert.equal(shSum.maxWords, 65);

    const clichesEn = essay.detectEssayCliches('With the development of society, every coin has two sides.', 'en');
    assert.ok(clichesEn.length >= 2);
    const clichesZh = essay.detectEssayCliches('自古以来人们重视坚持。总而言之，坚持很重要。', 'zh');
    assert.ok(clichesZh.length >= 2);

    const sumDraft = essay.getEssaySampleDraft('shanghai_en_summary');
    const sumRes = essay.buildLocalHeuristicGrading({
        modeId: 'shanghai_en_summary',
        topic: sumDraft.topic,
        essayText: sumDraft.essay,
    });
    assert.equal(sumRes.score.max, 10);
    assert.ok(sumRes.annotations.some((a) => a.kind === 'replace' && /With the development of society/i.test(a.oldText)));

    // Custom rubric persistence round-trip with mock storage
    const mem = new Map();
    const mockStorage = {
        getItem: (k) => (mem.has(k) ? mem.get(k) : null),
        setItem: (k, v) => mem.set(k, String(v)),
    };
    const saved = essay.saveCustomEssayMode({
        label: '黄浦月考语文 (50分)',
        lang: 'zh',
        minWords: 500,
        dimensions: [{ name: '审题', max: 20 }, { name: '论证', max: 15 }, { name: '表达', max: 15 }],
    }, mockStorage);
    assert.equal(saved.totalMax, 50);
    assert.equal(essay.getAllEssayGradingModes(mockStorage).length, 13);
    assert.equal(essay.getEssayGradingMode(saved.id, mockStorage).label, '黄浦月考语文 (50分)');
    essay.deleteCustomEssayMode(saved.id, mockStorage);
    assert.equal(essay.getAllEssayGradingModes(mockStorage).length, 12);
});

test('DeepStudent Teaching Scenarios: 6 flagship companion presets, 3-lens selection prompts & mistake variant drill', async () => {
    const comp = await importEsm('src/modules/renderer/app/artifacts/studyCompanionModel.js');
    const presets = comp.listBuiltinCompanionPresets();
    assert.equal(presets.length, 7); // auto + 6 flagship K-12 presets
    const geo = comp.buildStudyCompanion({ presetId: 'shanghaiMathGeometry' });
    assert.match(geo.moduleTitle, /全等三角形/);
    assert.ok(geo.sections.length >= 2);

    const sel = await importEsm('src/modules/renderer/app/artifacts/selectionActionBar.js');
    assert.match(sel.buildSelectionLensPrompt('intuition', '动量守恒定律'), /大白话/);
    assert.match(sel.buildSelectionLensPrompt('steps', '欧姆定律'), /前提与边界/);
    assert.match(sel.buildSelectionLensPrompt('pitfalls', '一般过去时'), /误区或反例/);

    const mb = await importEsm('src/modules/renderer/app/dshLearning/mistakeBookView.js');
    const vPrompt = mb.mistakeVariantPrompt({ question: '已知圆锥底面直径 6cm 高 4cm 求体积', tags: ['直径当半径'] });
    assert.match(vPrompt, /同构变式/);
    assert.match(vPrompt, /直径当半径/);

    const ds = await importEsm('src/modules/renderer/app/dshLearning/dailySession.js');
    const plan = ds.buildDailySessionPlan({
        dueCards: [{ id: 'c1', front: '求圆锥体积', conceptLabel: '圆锥', lapses: 3, dueAt: 1 }],
        nextSteps: [],
    });
    const req = ds.buildDailySessionRequest(plan);
    assert.match(req, /反复易错·请改数字出同构变式/);
});
