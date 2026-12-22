const test = require('node:test');
const assert = require('assert/strict');
const { JSDOM } = require('jsdom');

test('buildMemoryRecallCapsuleHtml renders provenance signals and jump button cleanly', async (t) => {
    const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost' });
    const prevWindow = global.window;
    const prevDoc = global.document;
    global.window = dom.window;
    global.document = dom.window.document;
    t.after(() => {
        global.window = prevWindow;
        global.document = prevDoc;
        dom.window.close();
    });

    const { buildMemoryRecallCapsuleHtml, DSH_TOOL_META_MAP } = await import('../src/modules/renderer/dshMessageBlocks.js');

    assert.ok(DSH_TOOL_META_MAP.study_topic_memo);
    assert.ok(DSH_TOOL_META_MAP.study_profile_patch);

    assert.equal(buildMemoryRecallCapsuleHtml([], null), '');

    const html = buildMemoryRecallCapsuleHtml(
        [
            {
                entryId: 'entry_cone_1',
                notebookName: '数学',
                dateKey: '2026-11-28',
                memoryKind: 'misconception',
                lifecycleStatus: 'active',
                snippet: '求解圆锥体积前必须先把直径转为半径 r=d/2。',
                breakdown: {
                    bm25: 0.68,
                    tagWave: 0.54,
                    anchorPull: 0.92,
                    fsrsUrgency: 0.3,
                    retrievability: 0.64,
                    matchedAnchors: [{ label: '圆锥体积', strong: true }],
                    hopTraces: ['直径 → 半径平方'],
                },
            },
        ],
        {
            omega: { omega: 0.81, state: 'clear' },
            tray: { mode: 'thinking-tray', depth: 1 },
        }
    );

    assert.match(html, /本轮参考了 1 条学习记忆/);
    assert.match(html, /围绕「圆锥体积」/);
    assert.match(html, /活跃易错点/);
    assert.match(html, /关键词相近/);
    assert.match(html, /概念相连/);
    // 不把内部打分和注入方式露给学生看。
    assert.doesNotMatch(html, /按需后置插入|头部注入|0\.68|0\.54|0\.92/);
    assert.match(html, /记忆保持率 64%/);
    assert.match(html, /data-memory-recall-open="entry_cone_1"/);
});

test('createCognitiveMemoryCenter renders profile banner, switches to Neural Graph, and approves StudyDream proposals', async (t) => {
    const { createCognitiveMemoryCenter } = await import('../src/modules/renderer/app/diaryWall/cognitiveMemoryCenter.js');

    const dom = new JSDOM(`
        <body>
            <div id="cognitiveProfileBanner"></div>
            <div id="cognitiveMemoryBar"></div>
            <div id="diaryWallCards"></div>
            <div id="cognitiveEntryStream" class="hidden"></div>
            <div id="cognitiveNeuralGraphStage" class="hidden">
                <canvas id="cognitiveNeuralCanvas"></canvas>
                <button id="cognitiveGraphResetBtn" type="button">reset</button>
                <aside id="cognitiveGraphInspector"></aside>
            </div>
            <div id="cognitiveDreamModal" class="hidden" aria-hidden="true">
                <div id="cognitiveDreamModalBackdrop"></div>
                <button id="cognitiveDreamCloseBtn" type="button">close</button>
                <div id="cognitiveDreamContent"></div>
            </div>
        </body>
    `, { url: 'http://localhost' });

    const prevWindow = global.window;
    const prevDoc = global.document;
    const prevElement = global.Element;
    const prevFormData = global.FormData;
    global.window = dom.window;
    global.document = dom.window.document;
    global.Element = dom.window.Element;
    global.FormData = dom.window.FormData;
    dom.window.HTMLCanvasElement.prototype.getContext = () => ({
        setTransform() {},
        clearRect() {},
        fillRect() {},
        save() {},
        restore() {},
        translate() {},
        scale() {},
        beginPath() {},
        moveTo() {},
        lineTo() {},
        closePath() {},
        arc() {},
        fill() {},
        stroke() {},
        setLineDash() {},
        measureText: (s) => ({ width: String(s || '').length * 8 }),
        fillText() {},
    });

    t.after(() => {
        global.window = prevWindow;
        global.document = prevDoc;
        global.Element = prevElement;
        global.FormData = prevFormData;
        dom.window.close();
    });

    const doc = dom.window.document;
    const calls = [];
    const center = createCognitiveMemoryCenter({
        el: {
            cognitiveProfileBanner: doc.getElementById('cognitiveProfileBanner'),
            cognitiveMemoryBar: doc.getElementById('cognitiveMemoryBar'),
            diaryWallCards: doc.getElementById('diaryWallCards'),
            cognitiveEntryStream: doc.getElementById('cognitiveEntryStream'),
            cognitiveNeuralGraphStage: doc.getElementById('cognitiveNeuralGraphStage'),
            cognitiveNeuralCanvas: doc.getElementById('cognitiveNeuralCanvas'),
            cognitiveGraphResetBtn: doc.getElementById('cognitiveGraphResetBtn'),
            cognitiveGraphInspector: doc.getElementById('cognitiveGraphInspector'),
            cognitiveDreamModal: doc.getElementById('cognitiveDreamModal'),
            cognitiveDreamModalBackdrop: doc.getElementById('cognitiveDreamModalBackdrop'),
            cognitiveDreamCloseBtn: doc.getElementById('cognitiveDreamCloseBtn'),
            cognitiveDreamContent: doc.getElementById('cognitiveDreamContent'),
        },
        documentObj: doc,
        windowObj: dom.window,
        getCurrentSelectedItem: () => ({ id: 'agent_math', name: '数学导师' }),
        ui: { showToastNotification() {} },
        chatAPI: {
            async getStudyLearnerProfile() {
                return {
                    success: true,
                    global: { learningStyle: [{ id: 'ls1', text: '先直觉后公式', locked: true }], activeWeaknesses: [], conqueredMilestones: [] },
                    subject: { learningStyle: [], activeWeaknesses: [{ id: 'w1', text: '圆锥直径误当半径', locked: false }], conqueredMilestones: [] },
                };
            },
            async listStudyLogEntries() {
                return {
                    success: true,
                    items: [{
                        id: 'e1',
                        agentId: 'agent_math',
                        topicId: 't1',
                        dateKey: '2026-11-28',
                        notebookName: '数学',
                        memoryKind: 'misconception',
                        lifecycle: { status: 'active' },
                        anchors: [{ label: '圆锥体积', strong: true, weight: 1.8 }],
                        tags: ['圆锥体积'],
                        contentMarkdown: '[19:00] 直径直接当半径代入',
                        recallCount: 2,
                    }],
                };
            },
            async getStudyNeuralGraph() {
                return {
                    success: true,
                    nodes: [
                        { id: 'mem:e1', entryId: 'e1', nodeType: 'memory', memoryKind: 'misconception', lifecycleStatus: 'active', label: '圆锥体积防坑', snippet: 'r=d/2', recallCount: 2 },
                        { id: 'concept:圆锥体积', nodeType: 'concept', label: '圆锥体积', strongAnchor: true, occurrences: 2, degree: 1 },
                    ],
                    edges: [{ source: 'mem:e1', target: 'concept:圆锥体积', weight: 1.8, type: 'strong-anchor' }],
                    stats: { memoryCount: 1, conceptCount: 1, edgeCount: 1 },
                };
            },
            async listStudyDreamProposals() {
                return {
                    success: true,
                    pendingCount: 1,
                    latestDream: { narrative: '本次复盘发现 1 个可毕业易错点。' },
                    proposals: [{
                        id: 'prop_1',
                        type: 'resolve_misconception',
                        status: 'pending_review',
                        title: '易错点毕业：圆锥直径转半径',
                        rationale: 'FSRS 稳定掌握',
                        resolutionEvidence: 'S=8d',
                        milestoneText: '圆锥直径转半径',
                    }],
                };
            },
            async approveStudyDreamProposal(payload) {
                calls.push({ fn: 'approve', payload });
                return { success: true };
            },
        },
    });

    center.bindEvents();
    await center.refresh();

    assert.match(doc.getElementById('cognitiveProfileBanner').innerHTML, /圆锥直径误当半径/);
    assert.match(doc.getElementById('cognitiveMemoryBar').innerHTML, /课后记忆整理/);
    assert.match(doc.getElementById('cognitiveMemoryBar').innerHTML, /cog-dream-badge">1/);

    // Switch to Neural Graph view
    doc.querySelector('[data-cog-view="graph"]').click();
    assert.equal(doc.getElementById('cognitiveNeuralGraphStage').classList.contains('hidden'), false);
    assert.equal(doc.getElementById('diaryWallCards').classList.contains('hidden'), true);

    // Open Dream modal and approve proposal
    doc.querySelector('[data-cog-open-dream]').click();
    assert.equal(doc.getElementById('cognitiveDreamModal').classList.contains('hidden'), false);
    doc.querySelector('[data-dream-approve="prop_1"]').click();
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(calls.length, 1);
    assert.equal(calls[0].payload.proposalId, 'prop_1');

    center.destroy();
});

test('createCognitiveMemoryCenter renders currentGoals row and keeps graph empty when filtered subject has 0 entries', async (t) => {
    const { createCognitiveMemoryCenter } = await import('../src/modules/renderer/app/diaryWall/cognitiveMemoryCenter.js');
    const dom = new JSDOM(`
        <body>
            <div id="cognitiveProfileBanner"></div>
            <div id="cognitiveMemoryBar"></div>
            <div id="diaryWallCards"></div>
            <div id="cognitiveEntryStream" class="hidden"></div>
            <div id="cognitiveNeuralGraphStage" class="hidden">
                <canvas id="cognitiveNeuralCanvas"></canvas>
                <button id="cognitiveGraphResetBtn" type="button">reset</button>
                <aside id="cognitiveGraphInspector"></aside>
            </div>
        </body>
    `, { url: 'http://localhost' });
    const prevWindow = global.window;
    const prevDoc = global.document;
    const prevElement = global.Element;
    global.window = dom.window;
    global.document = dom.window.document;
    global.Element = dom.window.Element;
    t.after(() => {
        global.window = prevWindow;
        global.document = prevDoc;
        global.Element = prevElement;
        dom.window.close();
    });

    const doc = dom.window.document;
    let graphFetchCalls = 0;
    const center = createCognitiveMemoryCenter({
        el: {
            cognitiveProfileBanner: doc.getElementById('cognitiveProfileBanner'),
            cognitiveMemoryBar: doc.getElementById('cognitiveMemoryBar'),
            diaryWallCards: doc.getElementById('diaryWallCards'),
            cognitiveEntryStream: doc.getElementById('cognitiveEntryStream'),
            cognitiveNeuralGraphStage: doc.getElementById('cognitiveNeuralGraphStage'),
            cognitiveNeuralCanvas: doc.getElementById('cognitiveNeuralCanvas'),
            cognitiveGraphResetBtn: doc.getElementById('cognitiveGraphResetBtn'),
            cognitiveGraphInspector: doc.getElementById('cognitiveGraphInspector'),
        },
        documentObj: doc,
        windowObj: dom.window,
        getCurrentSelectedItem: () => ({ id: 'agent_eng', name: '英语' }),
        getActiveAgentFilter: () => '物理',
        ui: { showToastNotification() {} },
        chatAPI: {
            async getStudyLearnerProfile() {
                return {
                    success: true,
                    global: { interactionRules: [], learningStyle: [], currentGoals: [], activeWeaknesses: [], conqueredMilestones: [] },
                    subject: {
                        interactionRules: [],
                        learningStyle: [],
                        currentGoals: [{ id: 'g1', text: '本周攻克 since 从句时态', locked: true }],
                        activeWeaknesses: [],
                        conqueredMilestones: [],
                    },
                };
            },
            async listStudyLogEntries() {
                return {
                    success: true,
                    items: [{ id: 'e_eng', agentId: 'agent_eng', notebookName: '英语', contentMarkdown: '英语记录' }],
                };
            },
            async getStudyNeuralGraph() {
                graphFetchCalls += 1;
                return { success: true, nodes: [{ id: 'mem:e_eng' }], edges: [], stats: { memoryCount: 1 } };
            },
            async listStudyDreamProposals() {
                return { success: true, pendingCount: 0, proposals: [] };
            },
        },
    });

    await center.refresh();
    const bannerHtml = doc.getElementById('cognitiveProfileBanner').innerHTML;
    assert.match(bannerHtml, /近期目标/);
    assert.match(bannerHtml, /本周攻克 since 从句时态/);
    assert.equal(graphFetchCalls, 0, 'Filtered subject with 0 matching entries must not fall back to fetching global graph');
    center.destroy();
});

test('composerController forwards studyMemoryRefs and studyMemoryTrace on stream end so recall capsule renders live', () => {
    const fs = require('node:fs');
    const path = require('node:path');
    const src = fs.readFileSync(
        path.join(__dirname, '..', 'src', 'modules', 'renderer', 'app', 'composer', 'composerController.js'),
        'utf8',
    );
    const endIdx = src.indexOf("if (type === 'end')");
    assert.ok(endIdx > 0);
    const endBlock = src.slice(endIdx, endIdx + 1200);
    assert.match(endBlock, /studyMemoryRefs:/, 'finalizeStreamedMessage must receive studyMemoryRefs on stream end');
    assert.match(endBlock, /studyMemoryTrace:/, 'finalizeStreamedMessage must receive studyMemoryTrace on stream end');
});


