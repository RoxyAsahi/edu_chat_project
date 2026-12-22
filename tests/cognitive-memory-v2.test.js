const test = require('node:test');
const assert = require('assert/strict');
const fs = require('fs-extra');
const os = require('os');
const path = require('path');

const { parseAnchorsFromContent, inferMemoryKind } = require('../src/modules/main/study/memoryAnchorParser');
const {
    runCognitiveRecall,
    buildNeuralGraphSnapshot,
    computeTopologyV3Score,
    buildExposureIndex3,
    computeUniqueExposureBits,
    applyStar3BlindSpotPromotion,
    attachMisconceptionEvolutionChains,
    ENGINE_DEFAULTS,
} = require('../src/modules/main/study/cognitiveRecallEngine');
const { injectMemoryThinkingTray, buildMemoryTrayContent, MEMORY_TRAY_MARKER } = require('../src/modules/main/study/memoryThinkingTray');
const { createStudyServices } = require('../src/modules/main/study');

test('memoryAnchorParser extracts strong [@!concept] and normal [@concept] anchors while ignoring code fences', () => {
    const md = [
        '[19:30] 复盘 [@!圆锥体积公式] 时发现容易把 [@直径] 直接当半径代入。',
        '```js',
        '// [@不应该解析代码里的锚点]',
        '```',
        '另外强化了 [@圆锥体积公式] 的 1/3 推导。',
    ].join('\n');

    const anchors = parseAnchorsFromContent(md);
    assert.equal(anchors.length, 2);
    const strong = anchors.find((a) => a.label === '圆锥体积公式');
    const normal = anchors.find((a) => a.label === '直径');
    assert.ok(strong && strong.strong === true && strong.weight === 1.8);
    assert.ok(normal && normal.strong === false && normal.weight === 1.0);
    assert.equal(inferMemoryKind({ contentMarkdown: '直径误当半径陷阱，总错' }), 'misconception');
    assert.equal(inferMemoryKind({ contentMarkdown: '跨话题洞察：边界条件漏圈画通病' }), 'insight');
});

test('cognitiveRecallEngine runs zero-embedding recall with IDF gate, TagWave multi-hop, anchor pull, and bi-temporal resolved damping', async () => {
    const now = Date.now();
    const records = [
        {
            id: 'm1',
            scope: 'topic',
            dateKey: '2026-11-20',
            notebookName: '数学',
            contentMarkdown: '[19:00] 求解 [@!圆锥体积] 时忘记先做 [@直径转半径]，把 d=6 直接算成 6²。',
            tags: ['圆锥体积', '直径转半径', '半径平方'],
            memoryKind: 'misconception',
            lifecycle: { status: 'active', validFrom: now - 3 * 86400000 },
            links: { fsrsCardIds: ['card_cone'] },
            createdAt: now - 3 * 86400000,
        },
        {
            id: 'm2',
            scope: 'agent',
            dateKey: '2026-10-15',
            notebookName: '数学',
            contentMarkdown: '[18:00] 以前计算圆锥体积总忘乘 1/3，现已彻底攻克。',
            tags: ['圆锥体积', '三分之一系数'],
            memoryKind: 'misconception',
            lifecycle: { status: 'resolved', validFrom: now - 30 * 86400000, resolvedAt: now - 10 * 86400000 },
            createdAt: now - 30 * 86400000,
        },
        {
            id: 'm3',
            scope: 'agent',
            dateKey: '2026-11-22',
            notebookName: '数学',
            contentMarkdown: '[20:00] 半径平方缩放规律：半径翻倍时底面积变为 4 倍，可迁移到圆柱和圆锥。',
            tags: ['半径平方', '底面积缩放', '圆柱'],
            memoryKind: 'concept',
            lifecycle: { status: 'active', validFrom: now - 2 * 86400000 },
            createdAt: now - 2 * 86400000,
        },
        {
            id: 'm4',
            scope: 'agent',
            dateKey: '2026-11-01',
            notebookName: '英语',
            contentMarkdown: '[17:00] did 后面必须跟动词原形，不能再用 went。',
            tags: ['一般过去时', 'did照妖镜', '动词原形'],
            memoryKind: 'misconception',
            lifecycle: { status: 'active', validFrom: now - 5 * 86400000 },
            createdAt: now - 5 * 86400000,
        },
        {
            id: 'm5',
            scope: 'agent',
            dateKey: '2026-11-05',
            notebookName: '物理',
            contentMarkdown: '[16:00] 凸透镜一倍焦距分虚实，二倍焦距分大小。',
            tags: ['凸透镜', '焦距分界', '实像虚像'],
            memoryKind: 'concept',
            lifecycle: { status: 'active', validFrom: now - 4 * 86400000 },
            createdAt: now - 4 * 86400000,
        },
        {
            id: 'm6',
            scope: 'agent',
            dateKey: '2026-11-08',
            notebookName: '语文',
            contentMarkdown: '[15:00] 《秋思》中落字化虚为实，表达思乡情怀。',
            tags: ['古诗鉴赏', '炼字', '化虚为实'],
            memoryKind: 'concept',
            lifecycle: { status: 'active', validFrom: now - 6 * 86400000 },
            createdAt: now - 6 * 86400000,
        },
    ];

    const fsrsCards = [
        { id: 'card_cone', stability: 1.5, lastReviewAt: now - 4 * 86400000, dueAt: now - 1000 },
    ];

    // 1. Conversational filler must be blocked by IDF gate
    const fillerResult = await runCognitiveRecall({ query: '好的谢谢，继续吧', records, fsrsCards });
    assert.equal(fillerResult.injected, false);
    assert.equal(fillerResult.idfGate.passed, false);

    // 2. Domain query recalls active misconception ahead of resolved one, with FSRS urgency & anchor pull
    const recallResult = await runCognitiveRecall({
        query: '这道圆锥体积题给了底面直径，怎么算？',
        records,
        fsrsCards,
        topK: 4,
    });
    assert.equal(recallResult.injected, true);
    assert.equal(recallResult.hits[0].id, 'm1');
    assert.ok(recallResult.hits[0].breakdown.anchorPull > 0);
    assert.ok(recallResult.hits[0].breakdown.fsrsUrgency > 0);
    const m2Hit = recallResult.hits.find((h) => h.id === 'm2');
    if (m2Hit) {
        assert.ok(recallResult.hits[0].score > m2Hit.score * 2, 'Active misconception must decisively outrank resolved old mistake');
    }

    // 3. Growth intent brings resolved mistake back with high temporal score
    const growthResult = await runCognitiveRecall({
        query: '回顾我以前在圆锥体积上克服了哪些错误',
        records,
        fsrsCards,
        topK: 4,
    });
    const m2Growth = growthResult.hits.find((h) => h.id === 'm2');
    assert.ok(m2Growth, 'Resolved memory should appear when user asks about past progress');
    assert.equal(m2Growth.breakdown.lifecycleReason, 'growth-history-recalled');

    // 4. Neural graph snapshot builds nodes & edges cleanly
    const graph = buildNeuralGraphSnapshot(records, { fsrsCards });
    assert.ok(graph.nodes.some((n) => n.nodeType === 'memory' && n.entryId === 'm1'));
    assert.ok(graph.nodes.some((n) => n.nodeType === 'concept' && n.label === '圆锥体积' && n.strongAnchor === true));
    assert.ok(graph.edges.length > 0);
    assert.equal(graph.stats.activeMisconceptions, 2);
    assert.equal(graph.stats.resolvedMisconceptions, 1);
});

test('MemoryThinkingTray anchors into latest user message preserving KV-Cache, strict role alternation, and multi-round tool-loop safety', () => {
    const baseMessages = [
        { role: 'system', content: 'Fixed System Prompt' },
        { role: 'user', content: '第一轮提问' },
        {
            role: 'assistant',
            content: null,
            tool_calls: [{ id: 'tc1', type: 'function', function: { name: 'kb_search', arguments: '{}' } }],
        },
        { role: 'tool', tool_call_id: 'tc1', content: '教材结果' },
        { role: 'assistant', content: '第一轮回答' },
        { role: 'user', content: '第二轮关于圆锥体积的提问' },
    ];

    const trayText = buildMemoryTrayContent({
        refs: [{
            dateKey: '2026-11-20',
            memoryKind: 'misconception',
            lifecycleStatus: 'active',
            scope: 'topic',
            notebookName: '数学',
            snippet: '注意直径转半径 r=d/2',
            breakdown: { bm25: 0.7, matchedAnchors: [{ label: '圆锥体积', strong: true }] },
        }],
    });

    const res = injectMemoryThinkingTray(baseMessages, trayText, {
        depth: 1,
        enableCacheBreakpoint: true,
    });

    assert.equal(res.injected, true);
    assert.equal(res.messages.length, baseMessages.length, 'Must NOT inject consecutive user messages (strict role alternation)');
    assert.deepEqual(
        res.messages.map((m) => m.role),
        ['system', 'user', 'assistant', 'tool', 'assistant', 'user']
    );
    assert.equal(res.messages[0].content, 'Fixed System Prompt', 'System prompt must stay byte-identical for KV-Cache');
    assert.equal(res.insertIndex, 5, 'Should anchor into the latest real user message');
    assert.match(res.messages[5].content, new RegExp(MEMORY_TRAY_MARKER));
    assert.match(res.messages[5].content, /第二轮关于圆锥体积的提问$/);
    assert.equal(res.cacheIndex, 4, 'Cache breakpoint should attach to preceding assistant message');
    assert.equal(res.messages[4].content[0].cache_control.type, 'ephemeral');

    // Multi-round tool-loop safety & idempotency: when trailing messages are assistant(tool_calls) + tool(result)
    const midToolMessages = [
        { role: 'system', content: 'Sys' },
        { role: 'user', content: 'Q1' },
        { role: 'assistant', content: null, tool_calls: [{ id: 'tc2', type: 'function', function: { name: 't', arguments: '{}' } }] },
        { role: 'tool', tool_call_id: 'tc2', content: 'Res' },
    ];
    const safeRes = injectMemoryThinkingTray(midToolMessages, trayText, { depth: 1 });
    assert.equal(safeRes.insertIndex, 1, 'Must anchor into the active user turn BEFORE tool_calls/tool sequence');
    assert.deepEqual(safeRes.messages.map((m) => m.role), ['system', 'user', 'assistant', 'tool']);
    assert.match(safeRes.messages[1].content, /Q1$/);

    // Idempotent re-application must not duplicate tray markers
    const twice = injectMemoryThinkingTray(safeRes.messages, trayText, { depth: 1 });
    const markerMatches = twice.messages[1].content.match(new RegExp(MEMORY_TRAY_MARKER, 'g')) || [];
    assert.equal(markerMatches.length, 1);
});

test('LearnerProfileStore enforces lock protection, TopicMemoReader reads 4 stages, and StudyDreamConsolidator enforces pending_review firewall', async (t) => {
    const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'unistudy-cog-v2-'));
    // Windows can briefly hold files open after the last async write; retry instead of failing the test.
    t.after(() => require('fs').promises.rm(tempRoot, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }));

    // Seed topic history for TopicMemoReader
    const topicHistDir = path.join(tempRoot, 'UserData', 'agent_math', 'topics', 'topic_cone');
    await fs.ensureDir(topicHistDir);
    await fs.writeJson(path.join(topicHistDir, 'history.json'), [
        { id: 'u1', role: 'user', timestamp: 1000, content: '老师，圆锥体积公式为什么有 1/3？' },
        { id: 'a1', role: 'assistant', timestamp: 2000, content: '因为等底等高的圆锥体积正好是圆柱的 1/3，我们可以用倒沙实验直观验证。' },
        { id: 'u2', role: 'user', timestamp: 3000, content: '那如果题目给的是直径 d=6cm 呢？' },
        { id: 'a2', role: 'assistant', timestamp: 4000, content: '先除以 2 得到半径 r=3cm，再代入 V = (1/3)πr²h。' },
    ]);
    await fs.ensureDir(path.join(tempRoot, 'Agents', 'agent_math'));
    await fs.writeJson(path.join(tempRoot, 'Agents', 'agent_math', 'config.json'), {
        name: '数学导师',
        topics: [{ id: 'topic_cone', name: '圆锥体积探究', updatedAt: 4000 }],
    });

    const now = Date.now();
    const services = createStudyServices({
        dataRoot: tempRoot,
        agentsDir: path.join(tempRoot, 'Agents'),
        userDataDir: path.join(tempRoot, 'UserData'),
        getFsrsCards: async () => [
            {
                id: 'card_cone_1',
                conceptLabel: '圆锥直径转半径',
                front: '圆锥底面直径 d=6m 怎么算半径',
                back: 'r = d / 2 = 3m',
                stability: 8.5,
                reps: 4,
                lapses: 0,
                lastReviewAt: now - 3600000,
                dueAt: now + 7 * 86400000,
            },
        ],
    });

    // 1. CoreLearnerProfile lock protection
    await services.learnerProfileStore.patchProfile({
        scope: 'global',
        section: 'learningStyle',
        op: 'add',
        text: '先给直觉例子，再推导公式',
        locked: true,
        source: 'manual',
    });
    const blocked = await services.learnerProfileStore.patchProfile({
        scope: 'global',
        section: 'learningStyle',
        op: 'remove',
        text: '先给直觉例子，再推导公式',
        source: 'ai',
    });
    assert.equal(blocked.applied, false);
    assert.equal(blocked.blockedByLock, true);

    const promptBlock = await services.learnerProfileStore.renderProfilePromptBlock({ agentId: 'agent_math', agentName: '数学导师' });
    assert.match(promptBlock, /先给直觉例子，再推导公式/);

    // 2. TopicMemoReader 4 progressive stages
    const listed = await services.topicMemoReader.listTopics({ agentId: 'agent_math' });
    assert.equal(listed.topics.length, 1);
    assert.equal(listed.topics[0].messageCount, 4);

    const outline = await services.topicMemoReader.outlineTopic({ agentId: 'agent_math', topicId: 'topic_cone' });
    assert.equal(outline.totalFloors, 4);
    assert.equal(outline.outline[0].seq, 1);

    const searched = await services.topicMemoReader.searchTopic({ agentId: 'agent_math', topicId: 'topic_cone', query: '直径' });
    assert.equal(searched.matches.length, 1);
    assert.equal(searched.matches[0].seq, 3);

    const slice = await services.topicMemoReader.getTopicSlice({ agentId: 'agent_math', topicId: 'topic_cone', startSeq: 3, endSeq: 4 });
    assert.equal(slice.messages.length, 2);
    assert.match(slice.messages[1].content, /r=3cm/);

    // 3. StudyDreamConsolidator L1 deterministic proposals + pending_review firewall
    const e1 = await services.studyLogStore.writeEntry({
        agentId: 'agent_math',
        topicId: 'topic_cone',
        dateKey: '2026-11-27',
        notebookName: '数学',
        contentMarkdown: '[19:00] 计算 [@!圆锥直径转半径] 错题陷阱：把直径 d=6m 直接代入公式漏除以 2。',
        tags: ['圆锥体积', '直径转半径'],
        memoryKind: 'misconception',
        links: { fsrsCardIds: ['card_cone_1'] },
        createdAt: now - 3600000,
    });
    const e2 = await services.studyLogStore.writeEntry({
        agentId: 'agent_math',
        topicId: 'topic_cone',
        dateKey: '2026-11-27',
        notebookName: '数学',
        contentMarkdown: '[19:20] 再次复盘 [@!圆锥直径转半径] 错题陷阱：把直径 d=6m 直接代入公式漏除以 2，需先求半径。',
        tags: ['圆锥体积', '直径转半径'],
        memoryKind: 'misconception',
        createdAt: now - 1800000,
    });
    await services.diaryProjector.projectEntry(e1);
    await services.diaryProjector.projectEntry(e2);

    const dreamRun = await services.studyDreamConsolidator.runConsolidation({ agentId: 'agent_math' });
    assert.ok(dreamRun.createdProposals.length >= 2, 'Should produce merge + resolve_misconception/profile proposals');
    const resolveProp = dreamRun.createdProposals.find((p) => p.type === 'resolve_misconception');
    const mergeProp = dreamRun.createdProposals.find((p) => p.type === 'merge');
    assert.ok(resolveProp, 'Graduated FSRS card should propose resolving misconception');
    assert.ok(mergeProp, 'Near-duplicate entries should propose merge');

    // Firewall check: before approval, e1 must STILL be active!
    const e1Before = await services.studyLogStore.getEntry({ agentId: 'agent_math', topicId: 'topic_cone', entryId: e1.id });
    assert.equal(e1Before.lifecycle.status, 'active');

    // Approve resolve proposal -> e1 transitions to resolved & promotes milestone!
    const approveRes = await services.studyDreamConsolidator.approveProposal(resolveProp.id);
    assert.equal(approveRes.success, true);
    const e1After = await services.studyLogStore.getEntry({ agentId: 'agent_math', topicId: 'topic_cone', entryId: e1.id });
    assert.equal(e1After.lifecycle.status, 'resolved');

    const profilesAfter = await services.learnerProfileStore.getProfiles({ agentId: 'agent_math' });
    assert.ok(profilesAfter.subject.conqueredMilestones.length >= 1, 'Approving resolve should promote conquered milestone');

    // Reject merge proposal -> source entries untouched
    const rejectRes = await services.studyDreamConsolidator.rejectProposal(mergeProp.id, '保留原记录');
    assert.equal(rejectRes.success, true);
    const e2AfterReject = await services.studyLogStore.getEntry({ agentId: 'agent_math', topicId: 'topic_cone', entryId: e2.id });
    assert.equal(e2AfterReject.lifecycle.status, 'active');

    // Legacy untagged entry auto-extracts fallback domain concepts (zero orphan nodes)
    const legacyUntagged = await services.studyLogStore.writeEntry({
        agentId: 'agent_en',
        topicId: 'topic_past',
        dateKey: '2026-11-28',
        notebookName: '英语',
        contentMarkdown: '[18:00] 梳理一般过去时 Past Simple，强调 didn\'t 后必须还原动词原形。',
        tags: [],
    });
    assert.ok(legacyUntagged.tags.includes('一般过去时'), 'Legacy untagged entry must auto-extract fallback concept tags');

    // Real idle-auto consolidation scheduler fires when dreamConsolidationMode === 'idle-auto'
    services.studyDreamConsolidator.scheduleIdleConsolidation({
        agentId: 'agent_en',
        delayMs: 60,
        cooldownMs: 0,
        settings: { studyLogPolicy: { enabled: true, dreamConsolidationMode: 'idle-auto' } },
    });
    await new Promise((r) => setTimeout(r, 140));
    const afterIdle = await services.studyDreamConsolidator.listProposals({ agentId: 'agent_en' });
    assert.ok(afterIdle.lastRunAt > 0, 'Idle-auto scheduler must actually execute consolidation');
});

test('cognitiveRecallEngine prioritizes calibration blindspots and weak concept mastery via implicit concept linkage', async () => {
    const now = Date.now();
    const records = [
        {
            id: 'mem_ordinary',
            scope: 'agent',
            dateKey: '2026-11-26',
            notebookName: '数学',
            contentMarkdown: '[19:00] 复习函数单调性定义与常见题型总结。',
            tags: ['函数单调性', '导数应用'],
            memoryKind: 'concept',
            lifecycle: { status: 'active', validFrom: now - 2 * 86400000 },
            createdAt: now - 2 * 86400000,
        },
        {
            id: 'mem_blindspot',
            scope: 'agent',
            dateKey: '2026-11-26',
            notebookName: '数学',
            contentMarkdown: '[19:00] 复习极值判定与驻点变号检验步骤总结。',
            tags: ['极值判定', '导数应用'],
            memoryKind: 'concept',
            lifecycle: { status: 'active', validFrom: now - 2 * 86400000 },
            createdAt: now - 2 * 86400000,
        },
    ];
    const fsrsCards = [
        {
            id: 'card_extremum',
            conceptLabel: '极值判定',
            stability: 2,
            lapses: 2,
            dueAt: now - 3600 * 1000,
            confidenceLog: [{ rating: 2, confidence: 'high', at: now - 86400000 }],
        },
    ];
    const concepts = [
        { label: '极值判定', mastery: 0.25 },
        { label: '函数单调性', mastery: 0.9 },
    ];

    const recall = await runCognitiveRecall({
        query: '导数应用 复习总结',
        records,
        fsrsCards,
        concepts,
        topK: 4,
        nowMs: now,
    });

    assert.equal(recall.injected, true);
    assert.equal(recall.hits[0].id, 'mem_blindspot');
    assert.equal(recall.hits[0].breakdown.calibrationBlindspot, true);
    assert.equal(recall.hits[0].breakdown.lifecycleReason, 'calibration-blindspot');
    assert.ok(recall.hits[0].breakdown.masteryGapBoost > 0);
    assert.ok(recall.hits[0].score > recall.hits[1].score);

    // Verify tagMemoWave ESM facade points directly to cognitiveRecallEngine SSOT
    const waveFacade = await import('../src/modules/main/dsh/tagMemoWave.mjs');
    const cjsEngine = require('../src/modules/main/study/cognitiveRecallEngine');
    assert.strictEqual(waveFacade.buildBm25Index, cjsEngine.buildBm25Index);
    assert.strictEqual(waveFacade.propagateTagMemoWave, cjsEngine.propagateTagMemoWave);
});

test('RiverMemo Topology V3 enforces bounded complementary budget (P+G<=C_T), idempotency, and candidate-addition invariance', () => {
    const cap = ENGINE_DEFAULTS.topologyBudgetCap;
    assert.equal(cap, 0.08);

    // Extreme graph/path saturation must NEVER exceed budgetCap
    const saturated = computeTopologyV3Score({
        baseScore: 0.55,
        pathEnergy: 99,
        graphEnergy: 99,
        hop1Proxy: 1.0,
        omega: 1.0,
        budgetCap: cap,
    });
    assert.ok(saturated.topologyTotal <= cap + 1e-6, `P+G (${saturated.topologyTotal}) must be <= C_T (${cap})`);
    assert.ok(saturated.finalScore <= 0.55 + cap + 1e-6);

    // Partial path + complementary graph budget
    const partial = computeTopologyV3Score({
        baseScore: 0.4,
        pathEnergy: 0.5,
        graphEnergy: 0.8,
        hop1Proxy: 0.5,
        omega: 0.9,
        budgetCap: cap,
    });
    assert.ok(partial.pathBonus > 0 && partial.graphBonus >= 0);
    assert.ok(partial.pathBonus + partial.graphBonus <= cap + 1e-6);

    // Idempotency: identical inputs always produce byte-identical outputs
    const repeat = computeTopologyV3Score({
        baseScore: 0.4,
        pathEnergy: 0.5,
        graphEnergy: 0.8,
        hop1Proxy: 0.5,
        omega: 0.9,
        budgetCap: cap,
    });
    assert.deepEqual(partial, repeat);

    // Candidate-addition invariance: score of item A does not depend on unrelated candidates B, C
    const scoreA1 = computeTopologyV3Score({ baseScore: 0.62, pathEnergy: 0.25, graphEnergy: 0.35, hop1Proxy: 0.4, omega: 0.8 });
    const scoreA2 = computeTopologyV3Score({ baseScore: 0.62, pathEnergy: 0.25, graphEnergy: 0.35, hop1Proxy: 0.4, omega: 0.8 });
    assert.equal(scoreA1.finalScore, scoreA2.finalScore);

    // Zero budget cap collapses topology reward cleanly to 0
    const zeroCap = computeTopologyV3Score({ baseScore: 0.5, pathEnergy: 1, graphEnergy: 1, hop1Proxy: 1, omega: 1, budgetCap: 0 });
    assert.equal(zeroCap.topologyTotal, 0);
    assert.equal(zeroCap.finalScore, 0.5);
});

test('MetaThinking V3 Star-3 blind-spot capture promotes uncovered dimension without inflating phatic filler, and attaches chronological evolution chains', () => {
    // 1. Direct 3-bit quantile exposure index check
    const mat = new Float32Array([
        1.0, 0.0, 0.0, // s1 covers dim 0
        0.9, 0.0, 0.0, // s2 duplicates dim 0
        0.8, 0.0, 0.0, // redundant dim 0
        0.0, 0.0, 1.0, // blind-spot candidate covering dim 2!
    ]);
    const idx3 = buildExposureIndex3(mat, 4, 3);
    assert.ok(idx3);
    const redundantBits = computeUniqueExposureBits(idx3, 2, [0, 1]);
    const blindSpotBits = computeUniqueExposureBits(idx3, 3, [0, 1]);
    assert.ok(blindSpotBits > redundantBits, `Blind-spot unique bits (${blindSpotBits}) must exceed redundant (${redundantBits})`);

    // 2. Star-3 blind-spot promotion selects uncovered concept dimension into slot 3
    const candidates = [
        { id: 'c1', score: 0.88, tags: ['圆锥体积', '直径转半径'], anchors: [{ label: '圆锥体积', strong: true }], breakdown: {} },
        { id: 'c2', score: 0.84, tags: ['圆锥体积', '直径转半径'], anchors: [{ label: '圆锥体积', strong: false }], breakdown: {} },
        { id: 'c3', score: 0.80, tags: ['圆锥体积', '直径转半径'], anchors: [{ label: '圆锥体积', strong: false }], breakdown: {} },
        { id: 'c4', score: 0.68, tags: ['圆锥体积', '单位换算'], anchors: [{ label: '单位换算', strong: true }], breakdown: {} },
    ];
    const promoted = applyStar3BlindSpotPromotion(candidates, 3);
    assert.equal(promoted[0].id, 'c1');
    assert.equal(promoted[1].id, 'c2');
    assert.equal(promoted[2].id, 'c4', 'Candidate covering unique dimension (单位换算) should be promoted into slot 3');
    assert.equal(promoted[2].breakdown.blindSpotCapture, true);
    assert.ok(promoted[2].breakdown.uniqueExposureBits > 0);

    // 3. Misconception chronological evolution chain + memoryThinkingTray rendering
    const allRecords = [
        {
            id: 'evo_1',
            dateKey: '2026-10-12',
            createdAt: 1000,
            memoryKind: 'misconception',
            lifecycle: { status: 'resolved' },
            tags: ['圆锥体积', '直径转半径'],
            anchors: [{ label: '圆锥体积', strong: true }],
            contentMarkdown: '第一次算圆锥体积把直径当半径直接平方',
        },
        {
            id: 'evo_2',
            dateKey: '2026-11-18',
            createdAt: 2000,
            memoryKind: 'misconception',
            lifecycle: { status: 'active' },
            tags: ['圆锥体积', '直径转半径'],
            anchors: [{ label: '圆锥体积', strong: true }],
            contentMarkdown: '变式题里又漏了直径除以二',
        },
    ];
    const withChains = attachMisconceptionEvolutionChains([allRecords[1]], allRecords);
    assert.ok(Array.isArray(withChains[0].evolutionChain));
    assert.equal(withChains[0].evolutionChain.length, 2);
    assert.equal(withChains[0].evolutionChain[0].dateKey, '2026-10-12');
    assert.equal(withChains[0].evolutionChain[1].dateKey, '2026-11-18');

    const tray = buildMemoryTrayContent({
        refs: [{
            dateKey: '2026-11-18',
            memoryKind: 'misconception',
            lifecycleStatus: 'active',
            scope: 'topic',
            notebookName: '数学',
            snippet: '变式题里又漏了直径除以二',
            breakdown: { blindSpotCapture: true, matchedAnchors: [{ label: '圆锥体积', strong: true }] },
            evolutionChain: withChains[0].evolutionChain,
        }],
    });
    assert.match(tray, /盲区补充维度/);
    assert.match(tray, /认知演化轨迹：2026-10-12/);
});

test('AI Memory Audit Fixes: locked profile patch preserves history/version, rebuildDiaryDay cleans empty superseded days, and StudyDream mode is accurate', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'unistudy-mem-audit-'));
    try {
        const services = createStudyServices({
            dataRoot: tmpDir,
            invokeDreamLlm: async () => null,
        });

        // 1. Locked profile item must NOT push a phantom history snapshot or bump version when AI patch is blocked
        await services.learnerProfileStore.patchProfile({
            scope: 'global',
            section: 'interactionRules',
            op: 'add',
            text: '每次回答先给生活类比',
            locked: true,
            source: 'manual',
        });
        const beforeBlocked = await services.learnerProfileStore.getProfiles({});
        const blocked = await services.learnerProfileStore.patchProfile({
            scope: 'global',
            section: 'interactionRules',
            op: 'add',
            text: '每次回答先给生活类比',
            source: 'ai',
        });
        const afterBlocked = await services.learnerProfileStore.getProfiles({});
        assert.equal(blocked.applied, false);
        assert.equal(blocked.blockedByLock, true);
        assert.equal(afterBlocked.version, beforeBlocked.version, 'Blocked AI patch must not bump version');
        assert.equal(afterBlocked.history.length, beforeBlocked.history.length, 'Blocked AI patch must not push snapshot');

        // 2. promote_milestone and set_notes DO record rollback-able history snapshots
        await services.learnerProfileStore.patchProfile({
            scope: 'global',
            op: 'set_notes',
            text: '喜欢图解',
            source: 'manual',
        });
        await services.learnerProfileStore.patchProfile({
            scope: 'global',
            op: 'promote_milestone',
            text: 'since 一般过去时',
            evidence: '已连续答对 3 次',
            source: 'manual',
        });
        const afterMut = await services.learnerProfileStore.getProfiles({});
        assert.equal(afterMut.history.length, beforeBlocked.history.length + 2);
        assert.equal(afterMut.global.conqueredMilestones.length, 1);

        // 3. rebuildDiaryDay removes diary JSON instead of writing literal null when all entries are archived/superseded
        const entry = await services.studyLogStore.writeEntry({
            agentId: 'agent_eng',
            topicId: 'topic_1',
            dateKey: '2026-12-22',
            notebookName: '英语',
            contentMarkdown: '[10:00] 易错点：since 从句用一般过去时\nTag: since, 时态',
            tags: ['since', '时态'],
        });
        await services.diaryProjector.projectEntry(entry);
        const diaryFile = path.join(tmpDir, 'StudyDiary', entry.notebookId, '2026-12-22.json');
        assert.equal(await fs.pathExists(diaryFile), true);

        await services.studyLogStore.setEntryLifecycle({
            agentId: entry.agentId,
            topicId: entry.topicId,
            entryId: entry.id,
            status: 'superseded',
        });
        const rebuilt = await services.diaryProjector.rebuildDiaryDay({
            notebookId: entry.notebookId,
            notebookName: entry.notebookName,
            dateKey: '2026-12-22',
        });
        assert.equal(rebuilt, null);
        assert.equal(await fs.pathExists(diaryFile), false, 'Superseded-only diary day file must be removed, not written as null');

        // 4. StudyDream reports local-l1 accurately when L2 LLM provider returns null
        await services.studyLogStore.writeEntry({
            agentId: 'agent_eng',
            topicId: 'topic_2',
            dateKey: '2026-12-22',
            notebookName: '英语',
            contentMarkdown: '[10:05] 易错点：didn\'t 后面用动词原形\nTag: 一般过去时',
            tags: ['一般过去时'],
            memoryKind: 'misconception',
        });
        await services.studyLogStore.writeEntry({
            agentId: 'agent_eng',
            topicId: 'topic_2',
            dateKey: '2026-12-22',
            notebookName: '英语',
            contentMarkdown: '[10:10] 易错点：since 从句动词用一般过去时\nTag: since',
            tags: ['since'],
            memoryKind: 'misconception',
        });
        const dreamRes = await services.studyDreamConsolidator.runConsolidation({ enableLlmDream: true });
        assert.equal(dreamRes.dream.mode, 'local-l1');
    } finally {
        await fs.remove(tmpDir);
    }
});

