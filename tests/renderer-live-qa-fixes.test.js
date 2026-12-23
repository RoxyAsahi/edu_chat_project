const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const REPO_ROOT = path.resolve(__dirname, '..');

async function importRendererModule(relPath) {
    return import(pathToFileURL(path.join(REPO_ROOT, relPath)).href);
}

test('Exam Briefing and Feynman Coach deduplicate repeated title suffixes', async () => {
    const { buildExamBriefingData } = await importRendererModule('src/modules/renderer/app/artifacts/examBriefingModel.js');
    const { buildFeynmanSession } = await importRendererModule('src/modules/renderer/app/artifacts/feynmanCoachModel.js');

    const briefing = buildExamBriefingData({
        subjectName: '英语',
        topicTitle: 'did 后面用什么',
        generated: {
            title: '考前速查：did 后面用什么',
            takeaways: ['助动词 did 后接动词原形'],
            glossary: [],
            traps: [],
            shortAnswers: [],
        },
    });
    assert.equal(briefing.title, '考前速查：did 后面用什么');
    assert.equal((briefing.title.match(/考前速查/g) || []).length, 1);

    const feynman = buildFeynmanSession({
        subjectName: '英语',
        topicTitle: 'did 后面用什么',
        generated: {
            title: 'did 后面用什么 · 费曼自述练习',
            prompt: '讲给同桌听',
            pillars: [
                { id: 'p1', label: '要点1', keywords: ['did'] },
                { id: 'p2', label: '要点2', keywords: ['原形'] },
                { id: 'p3', label: '要点3', keywords: ['过去式'] },
            ],
        },
    });
    assert.equal(feynman.title, 'did 后面用什么 · 费曼自述练习');
    assert.equal((feynman.title.match(/费曼/g) || []).length, 1);
});

test('Mind Map recite cloze avoids leaving 1-character trailing stubs on 6-7 char labels', async () => {
    const { computeDefaultBlankRanges } = await importRendererModule('src/modules/renderer/app/artifacts/mindMapModel.js');

    const sixChar = computeDefaultBlankRanges('动词恢复原形', 2, 'node-1');
    assert.deepEqual(sixChar, [{ start: 0, end: 6 }]);

    const eightChar = computeDefaultBlankRanges('一般过去时的否定', 2, 'node-2');
    assert.deepEqual(eightChar, [{ start: 0, end: 6 }]);
});

test('Study Companion strips raw markdown quote prefixes from section objectives and anchors quiz text', async () => {
    const { buildStudyCompanion } = await importRendererModule('src/modules/renderer/app/artifacts/studyCompanionModel.js');

    const companion = buildStudyCompanion({
        subjectName: '英语',
        topicTitle: 'did 后面用什么',
        chatHistory: [
            { role: 'user', content: 'did 后面用什么' },
            { role: 'assistant', content: '> 既然 **did** 已经表示过去，后面的实义动词必须恢复原形。\n\n例如：I didn\'t go to school yesterday。' },
        ],
    });
    assert.ok(companion.sections.length >= 1);
    const first = companion.sections[0];
    assert.equal(first.objective.includes('> '), false);
    assert.equal(first.quiz[0].options[0].text.includes('did'), true);
});

test('Regression guards: non-stream studyTool bypasses DSH streaming, idle team dock stays hidden, and narrow home keeps subjects visible', () => {
    const chatHandlersSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/modules/main/ipc/chatHandlers.js'), 'utf8');
    assert.match(chatHandlersSrc, /isNonStreamOrStudyTool/);
    assert.match(chatHandlersSrc, /finalModelConfig\?\.purpose === 'studyTool'/);

    const eduSkillsSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/modules/renderer/app/dshLearning/eduSkillsView.js'), 'utf8');
    assert.match(eduSkillsSrc, /hasActiveTeamCollaboration/);
    assert.match(eduSkillsSrc, /event\.key === 'Escape'/);

    const workspaceCss = fs.readFileSync(path.join(REPO_ROOT, 'src/renderer/styles/workspace.css'), 'utf8');
    assert.match(workspaceCss, /@media \(max-width: 1179px\)[\s\S]*\.home-subjects\s*\{[\s\S]*overflow:\s*visible;/);

    const chatCss = fs.readFileSync(path.join(REPO_ROOT, 'src/renderer/styles/chat.css'), 'utf8');
    assert.match(chatCss, /button\[data-unistudy-prompt\]/);
});

test('parseEssayGradingXml strips structural <annotation>, <paragraph>, and Chinese <批改>/<原文逐段批注> wrapper tags', async () => {
    const { parseEssayGradingXml } = await importRendererModule('src/modules/renderer/app/artifacts/essayGradingModel.js');
    const parsed = parseEssayGradingXml('<批改><原文逐段批注><annotation><paragraph>Last weekend I <err type="grammar" reason="past tense">go</err> home.</paragraph></annotation></原文逐段批注></批改>', 'zhongkao_en');
    const plain = parsed.annotatedTokens.map((t) => t.text || '').join('');
    assert.equal(plain.includes('<annotation>'), false);
    assert.equal(plain.includes('<paragraph>'), false);
    assert.equal(plain.includes('<批改>'), false);
    assert.equal(plain.includes('<原文逐段批注>'), false);
    assert.equal(parsed.annotations.length, 1);
});

test('Adversarial fixes: inline KaTeX numeric tuples, DSH local interrupt, QueueDock pause on abort, and Focus pill without legacy island', () => {
    const contentProcessorSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/modules/renderer/contentProcessor.js'), 'utf8');
    assert.match(contentProcessorSrc, /isSimpleNumericTuple/);

    const chatHandlersSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/modules/main/ipc/chatHandlers.js'), 'utf8');
    assert.match(chatHandlersSrc, /if \(dshInterrupted\) \{[\s\S]*remoteAttempted:\s*false/);

    const dshComposerSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/modules/renderer/app/composer/dshComposerController.js'), 'utf8');
    assert.match(dshComposerSrc, /wasInterruptedOrFailed/);

    const islandSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/modules/renderer/app/dynamicIsland/dynamicIslandController.js'), 'utf8');
    assert.match(islandSrc, /ensureFloatingFocusPill/);
    assert.match(islandSrc, /v3FocusFloatingPill/);

    const selBarSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/modules/renderer/app/artifacts/selectionActionBar.js'), 'utf8');
    assert.match(selBarSrc, /aria-modal="true"/);
});

test('IA consolidation & Grok minimalism: orthogonal rail/tabs, slimmed Right Vault, 4+6 zero-overlap Studio, inline unlock chip, and Developer Lab gate', async () => {
    const html = fs.readFileSync(path.join(REPO_ROOT, 'src/renderer/index.html'), 'utf8');
    // 1. Memory (#openDiaryWallBtn) is promoted into primary nav rail and decoupled from Review segmented bar
    const primaryNav = html.slice(html.indexOf('v3-nav-rail__primary'), html.indexOf('v3-nav-rail__divider'));
    assert.match(primaryNav, /id="openDiaryWallBtn"/);
    assert.doesNotMatch(primaryNav, /id="openDiaryWallBtn"[^>]*\bhidden\b/);
    assert.match(html, /id="manualNotesLibraryDiaryTabBtn"[^>]*\bhidden\b/);

    // 2. Right Vault hides redundant 140px Hero, avoids close-× collision, and trims Studio to 4 core + 6 extended tools
    assert.match(html, /id="v3VaultHero"[^>]*\bhidden\b/);
    assert.match(html, /id="v3VaultCollapseBtn"[\s\S]{0,300}dock_to_left/);
    assert.match(html, /class="v3-studio-group__label">精讲与整理/);
    assert.match(html, /class="v3-studio-group__label">自测与批改/);
    assert.match(html, /class="v3-studio-more-toggle__count">6</);
    assert.match(html, /id="openFeynmanStudioBtn"/);
    assert.match(html, /id="openEssayGraderStudioBtn"/);

    // 3. Composer has inline contextual 直接看解析 chip, 1-click Incognito Privacy toggle & Flashcards Sync All
    assert.match(html, /id="dshStudyUnlockChipBtn"/);
    assert.match(html, /id="composerPrivacyToggleBtn"/);
    assert.match(html, /id="flashcardsSyncAllFsrsBtn"/);

    // 4. Geek diagnostic tools are gated behind Developer Lab toggle (#developerModeInput)
    assert.match(html, /id="developerModeInput"/);
    assert.match(html, /id="settingsDeveloperLabBody"[^>]*\bhidden\b/);

    // 5. Slash menu filters developer-only commands when developerMode is off
    const dshComposerSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/modules/renderer/app/composer/dshComposerController.js'), 'utf8');
    assert.match(dshComposerSrc, /DEV_ONLY_SLASH_COMMANDS/);

    // 6. Tool call collapsed headers strip raw JSON braces/keys into clean human summaries
    const hadWindow = 'window' in globalThis;
    if (!hadWindow) globalThis.window = {};
    try {
        const { humanizeDshToolSummary, buildDshToolTimelineHtml } = await importRendererModule('src/modules/renderer/dshMessageBlocks.js');
        assert.equal(humanizeDshToolSummary('{"expression":"3^2 + 4^2 = 5^2"}'), '3^2 + 4^2 = 5^2');
        assert.equal(humanizeDshToolSummary('{"name":"stem-interactive"}'), 'stem-interactive');
        assert.equal(humanizeDshToolSummary('{"content":"[@泊松分布] 记住 np=λ"}'), '泊松分布 记住 np=λ');
        // Truncated 120-char JSON strings and array-valued arguments must also strip raw braces/keys
        assert.equal(humanizeDshToolSummary('{"content":"[@链式法则] 求导时最容易漏掉内层函数导数'), '链式法则 求导时最容易漏掉内层函数导数');
        assert.equal(humanizeDshToolSummary('{"rule":["先讲生活直觉再写公式"]}'), '先讲生活直觉再写公式');
        const timelineHtml = buildDshToolTimelineHtml([
            { name: 'unistudy_math_verify', argsSummary: '{"expression":"3^2 + 4^2 = 5^2"}', durationMs: 12 },
        ]);
        assert.doesNotMatch(timelineHtml, /\{"expression"/);
        assert.match(timelineHtml, /3\^2 \+ 4\^2 = 5\^2/);
    } finally {
        if (!hadWindow) delete globalThis.window;
    }

    // 7. Live streaming tool timeline & 1-click EduSkills GUI entries are wired
    const streamMgrSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/modules/renderer/streamManager.js'), 'utf8');
    assert.match(streamMgrSrc, /humanizeDshToolSummary\(evt\.argsSummary/);
    assert.match(html, /data-capsule-action="edu-skills"/);
    assert.match(html, /id="subjectSettingsEduSkillsBtn"/);
});

test('Offline THREE.OrbitControls polyfill supports drag rotation, wheel zoom, external camera sync, reset, and dispose', async () => {
    const { installOfflineOrbitControls } = await importRendererModule('src/modules/renderer/contentProcessor.js');

    const winHandlers = new Map();
    const domHandlers = new Map();
    const mockWin = {
        THREE: {},
        addEventListener: (type, fn) => winHandlers.set(type, fn),
        removeEventListener: (type, fn) => {
            if (winHandlers.get(type) === fn) winHandlers.delete(type);
        },
        requestAnimationFrame: (cb) => cb(),
    };
    installOfflineOrbitControls(mockWin);
    assert.equal(typeof mockWin.THREE.OrbitControls, 'function');
    assert.equal(mockWin.OrbitControls, mockWin.THREE.OrbitControls);

    let lookAtCalls = 0;
    const camera = {
        position: {
            x: 0,
            y: 0,
            z: 5,
            set(x, y, z) {
                this.x = x;
                this.y = y;
                this.z = z;
            },
        },
        lookAt() {
            lookAtCalls += 1;
        },
    };
    const domEl = {
        clientWidth: 600,
        clientHeight: 400,
        style: {},
        addEventListener: (type, fn) => domHandlers.set(type, fn),
        removeEventListener: (type, fn) => {
            if (domHandlers.get(type) === fn) domHandlers.delete(type);
        },
    };

    const controls = new mockWin.THREE.OrbitControls(camera, domEl);
    // Simulate LLM setting camera.position AFTER new OrbitControls(camera, domEl)
    camera.position.set(0, 3, 4);
    controls.saveState();

    // Drag horizontally to rotate azimuth
    domHandlers.get('mousedown')({ button: 0, shiftKey: false, clientX: 100, clientY: 100 });
    winHandlers.get('mousemove')({ clientX: 220, clientY: 130 });
    winHandlers.get('mouseup')({});
    assert.notEqual(Math.round(camera.position.x * 100), 0);
    assert.ok(lookAtCalls >= 2);

    // Wheel zoom in
    const distBefore = Math.hypot(camera.position.x, camera.position.y, camera.position.z);
    domHandlers.get('wheel')({ deltaY: -120, preventDefault() {} });
    const distAfter = Math.hypot(camera.position.x, camera.position.y, camera.position.z);
    assert.ok(distAfter < distBefore);

    // Reset restores saved state
    controls.reset();
    assert.ok(Math.abs(camera.position.x - 0) < 1e-4);
    assert.ok(Math.abs(camera.position.y - 3) < 1e-4);
    assert.ok(Math.abs(camera.position.z - 4) < 1e-4);

    controls.dispose();
    assert.equal(domHandlers.size, 0);
});

test('normalizeThreeJsCodeImports and normalizeThreeJsHtmlImports strip CDN/importmap and rewrite ESM Three.js + OrbitControls imports', async () => {
    const {
        normalizeThreeJsCodeImports,
        normalizeThreeJsHtmlImports,
    } = await importRendererModule('src/modules/renderer/contentProcessor.js');

    const moduleCode = [
        "import * as THREE from 'three';",
        "import { OrbitControls } from 'three/addons/controls/OrbitControls.js';",
        'const scene = new THREE.Scene();',
        'const controls = new OrbitControls(camera, renderer.domElement);',
    ].join('\n');
    const normalizedJs = normalizeThreeJsCodeImports(moduleCode);
    assert.doesNotMatch(normalizedJs, /^\s*import\s/m);
    assert.match(normalizedJs, /const \{ OrbitControls \} = window\.THREE;/);

    const rawHtml = [
        '<script type="importmap">{"imports":{"three":"https://unpkg.com/three@0.160.0/build/three.module.js"}}</script>',
        '<script src="https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js"></script>',
        '<script src="https://cdn.jsdelivr.net/npm/three@0.128.0/examples/js/controls/OrbitControls.js"></script>',
        '<script type="module">',
        "import * as THREE from 'three';",
        "import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';",
        'const controls = new OrbitControls(camera, renderer.domElement);',
        '</script>',
    ].join('\n');
    const patchedHtml = normalizeThreeJsHtmlImports(rawHtml, 'window.THREE = window.THREE || {};');
    assert.doesNotMatch(patchedHtml, /type="importmap"/i);
    assert.doesNotMatch(patchedHtml, /cdnjs\.cloudflare\.com/i);
    assert.doesNotMatch(patchedHtml, /cdn\.jsdelivr\.net/i);
    assert.doesNotMatch(patchedHtml, /type="module"/i);
    assert.match(patchedHtml, /data-unistudy-three-vendor="inline"/);
    assert.match(patchedHtml, /data-unistudy-three-orbit="inline"/);
});

test('resolveAutoMatchedEssayContext auto-switches Chinese/English rubric and clears stale pre-filled sample topic', async () => {
    const {
        ESSAY_SAMPLE_DRAFTS,
        resolveAutoMatchedEssayContext,
    } = await importRendererModule('src/modules/renderer/app/artifacts/essayGradingModel.js');

    const defaultCnSample = ESSAY_SAMPLE_DRAFTS.shanghai_zhongkao_cn;
    const studentEnglishEssay = [
        'Last Friday afternoon, our physics club built a small solar-powered car on the school playground.',
        'At first, the wheels refused to spin because we angled the panel away from the sunlight.',
        'After adjusting the circuit and tilting the panel toward the sun, the tiny car rolled smoothly across the finish line.',
    ].join(' ');

    // 1. Pasting an English essay into default Chinese rubric auto-switches to English & clears stale Chinese topic
    const autoEn = resolveAutoMatchedEssayContext({
        modeId: 'shanghai_zhongkao_cn',
        topic: defaultCnSample.topic,
        essayText: studentEnglishEssay,
        subjectName: '高二学习空间',
        userPickedMode: false,
        userEditedTopic: false,
        sampleTopic: defaultCnSample.topic,
        sampleEssay: defaultCnSample.essay,
        storage: null,
    });
    assert.equal(autoEn.modeAutoSwitched, true);
    assert.equal(autoEn.modeId, 'gaokao_en_short');
    assert.equal(autoEn.topicCleared, true);
    assert.equal(autoEn.topic, '');
    assert.match(autoEn.notice, /检测到英文作文/);

    // 2. Respects manual rubric choice (userPickedMode: true) while still clearing untouched sample topic
    const manualKeep = resolveAutoMatchedEssayContext({
        modeId: 'shanghai_zhongkao_cn',
        topic: defaultCnSample.topic,
        essayText: studentEnglishEssay,
        subjectName: '高二学习空间',
        userPickedMode: true,
        userEditedTopic: false,
        sampleTopic: defaultCnSample.topic,
        sampleEssay: defaultCnSample.essay,
        storage: null,
    });
    assert.equal(manualKeep.modeAutoSwitched, false);
    assert.equal(manualKeep.modeId, 'shanghai_zhongkao_cn');
    assert.equal(manualKeep.topicCleared, true);
    assert.equal(manualKeep.topic, '');

    // 3. Untouched sample essay preserves its matching sample topic
    const keepSample = resolveAutoMatchedEssayContext({
        modeId: 'shanghai_zhongkao_cn',
        topic: defaultCnSample.topic,
        essayText: defaultCnSample.essay,
        subjectName: '综合学习',
        userPickedMode: false,
        userEditedTopic: false,
        sampleTopic: defaultCnSample.topic,
        sampleEssay: defaultCnSample.essay,
        storage: null,
    });
    assert.equal(keepSample.modeAutoSwitched, false);
    assert.equal(keepSample.topicCleared, false);
    assert.equal(keepSample.topic, defaultCnSample.topic);
});

test('heavy-usage fixes: scroll-bottom .hidden override, Vault upload nowrap, Diary modal title, and anchor/Tag preview stripping', () => {
    const rootDir = path.resolve(__dirname, '..');
    const chatCss = fs.readFileSync(path.join(rootDir, 'src/renderer/styles/chat.css'), 'utf8');
    assert.match(chatCss, /\.v3-scroll-bottom\.dsh-scroll-bottom-btn\.hidden[\s\S]*display:\s*none\s*!important/);
    assert.match(chatCss, /\.v3-composer-actions__left\s*\{[^}]*flex-wrap:\s*wrap/);

    const sidepanelCss = fs.readFileSync(path.join(rootDir, 'src/renderer/styles/sidepanel.css'), 'utf8');
    assert.match(sidepanelCss, /\.v3-vault-upload-btn\s*\{[^}]*white-space:\s*nowrap/);

    const indexHtml = fs.readFileSync(path.join(rootDir, 'src/renderer/index.html'), 'utf8');
    assert.match(indexHtml, /aria-label="记忆详情"[\s\S]*<strong>记忆详情<\/strong>/);

    const overviewJs = fs.readFileSync(path.join(rootDir, 'src/modules/renderer/app/workspace/workspaceOverview.js'), 'utf8');
    assert.match(overviewJs, /Tags\?:/);
    assert.match(overviewJs, /\[@!\?\[/);

    const notesCtrlJs = fs.readFileSync(path.join(rootDir, 'src/modules/renderer/app/notes/notesController.js'), 'utf8');
    assert.match(notesCtrlJs, /function getTopicDisplayLabel\(topicId,\s*agentId\s*=\s*null\)/);
    const notesDomJs = fs.readFileSync(path.join(rootDir, 'src/modules/renderer/app/notes/notesDom.js'), 'utf8');
    assert.match(notesDomJs, /getTopicDisplayLabel\(normalized\.topicId,\s*normalized\.agentId\)/);

    const docProcJs = fs.readFileSync(path.join(rootDir, 'src/modules/main/knowledge-base/documentProcessor.js'), 'utf8');
    assert.match(docProcJs, /已导入图片资料，可直接在阅读器中查看原图/);
});

test('competition polish: STEM KaTeX |...| norms & symbolic tuples, V1 rich HTML prompt, and 6-tool DSH default filter', async () => {
    const { looksLikeSafeSingleDollarMath } = await importRendererModule('src/modules/renderer/contentProcessor.js');
    assert.equal(looksLikeSafeSingleDollarMath('|\\nabla f|'), true);
    assert.equal(looksLikeSafeSingleDollarMath('E = nS|\\Delta B/\\Delta t|'), true);
    assert.equal(looksLikeSafeSingleDollarMath('|x|'), true);
    assert.equal(looksLikeSafeSingleDollarMath('(u, v)'), true);
    assert.equal(looksLikeSafeSingleDollarMath('100 | 200'), false);
    assert.equal(looksLikeSafeSingleDollarMath('100 and '), false);

    const { selectToolsForStudentTurn } = await importRendererModule('src/modules/main/dsh/unistudyLlmAdapter.mjs');
    const allTools = [
        'ask_user_question', 'exit_plan_mode', 'todo_write', 'skill',
        'get_goal', 'create_goal', 'update_goal', 'study_subagent',
        'spawn_teammate', 'list_agents', 'send_message', 'wait_agent',
        'interrupt_agent', 'team_task_create', 'team_task_list',
        'team_task_get', 'team_task_update', 'unistudy_kb_search',
        'unistudy_math_verify', 'unistudy_daily_note', 'study_topic_memo',
        'study_profile_patch', 'unistudy_fsrs_schedule',
        'unistudy_record_lab_telemetry', 'vcp_memo_recall', 'vcp_memo_save',
    ].map((name) => ({ name, description: name }));

    const defaultTurn = selectToolsForStudentTurn(allTools, { lastUserText: '请讲一下电磁感应双杆导轨模型' });
    assert.deepEqual(
        defaultTurn.map((t) => t.name),
        ['unistudy_kb_search', 'unistudy_math_verify', 'unistudy_daily_note', 'study_topic_memo', 'study_profile_patch', 'unistudy_fsrs_schedule'],
    );

    const planTurn = selectToolsForStudentTurn(allTools, { lastUserText: '/plan 帮我制定物理复习计划' });
    assert.ok(planTurn.some((t) => t.name === 'todo_write'));
    assert.ok(!planTurn.some((t) => t.name === 'spawn_teammate'));

    const askTurn = selectToolsForStudentTurn(allTools, { lastUserText: '/ask 先摸底问我 3 个问题' });
    assert.ok(askTurn.some((t) => t.name === 'ask_user_question'));

    const { sanitizeSystemPromptForStudentTurn } = await importRendererModule('src/modules/main/dsh/unistudyLlmAdapter.mjs');
    const bloatedSystem = [
        '[UniStudy 导师 · Unico]\n亲切简洁。',
        '在 UniStudy 教研协作团模式下，各位成员为不同学科教研专家。',
        '**【UniStudy 学科教学视觉规范】**\n务必输出 <div id="response-root">。',
        'Agent Teams is available in this session, but create teammates only when the user explicitly asks.',
        'The Team Lead and all teammates share the same working directory and filesystem.',
        'Prefer read/edit/write for file changes. If a file operation returns FS_STALE_VERSION, retry.',
        'Use the target returned by spawn_teammate or list_agents for send_message.',
        'create_goal may infer goal intent from a direct human request in any language.',
    ].join('\n\n');

    const cleanedDefault = sanitizeSystemPromptForStudentTurn(bloatedSystem, { lastUserText: '讲一下牛顿第二定律' });
    assert.match(cleanedDefault, /UniStudy 导师 · Unico/);
    assert.match(cleanedDefault, /UniStudy 学科教学视觉规范/);
    assert.doesNotMatch(cleanedDefault, /FS_STALE_VERSION|Agent Teams|spawn_teammate|create_goal|教研协作团/);

    const cleanedTeam = sanitizeSystemPromptForStudentTurn(bloatedSystem, { lastUserText: '/team 多专家会诊这道物理压轴题' });
    assert.match(cleanedTeam, /教研协作团/);
    assert.match(cleanedTeam, /Agent Teams/);
    assert.doesNotMatch(cleanedTeam, /FS_STALE_VERSION|working directory and filesystem/);
});




