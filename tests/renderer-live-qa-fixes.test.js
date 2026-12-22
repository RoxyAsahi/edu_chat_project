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

test('parseEssayGradingXml strips structural <annotation> and <paragraph> wrapper tags', async () => {
    const { parseEssayGradingXml } = await importRendererModule('src/modules/renderer/app/artifacts/essayGradingModel.js');
    const parsed = parseEssayGradingXml('<annotation><paragraph>Last weekend I <err type="grammar" reason="past tense">go</err> home.</paragraph></annotation>', 'zhongkao_en');
    const plain = parsed.annotatedTokens.map((t) => t.text || '').join('');
    assert.equal(plain.includes('<annotation>'), false);
    assert.equal(plain.includes('<paragraph>'), false);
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

test('IA consolidation: visible AI Memory rail entry, grouped Studio drawer, Composer privacy toggle, FSRS flashcard sync, and Developer Lab gate', () => {
    const html = fs.readFileSync(path.join(REPO_ROOT, 'src/renderer/index.html'), 'utf8');
    // 1. AI Memory (#openDiaryWallBtn) is promoted into primary nav rail and not hidden
    const primaryNav = html.slice(html.indexOf('v3-nav-rail__primary'), html.indexOf('v3-nav-rail__divider'));
    assert.match(primaryNav, /id="openDiaryWallBtn"/);
    assert.doesNotMatch(primaryNav, /id="openDiaryWallBtn"[^>]*\bhidden\b/);

    // 2. Right Studio drawer has 3 clear groups + visible Feynman & Self-Test triggers
    assert.match(html, /class="v3-studio-group__label">精讲与整理/);
    assert.match(html, /class="v3-studio-group__label">自测与批改/);
    assert.match(html, /class="v3-studio-group__label">教研与专注/);
    assert.match(html, /id="openFeynmanStudioBtn"/);
    assert.match(html, /id="openSelfTestStudioBtn"/);

    // 3. Composer has 1-click Incognito Privacy toggle & Flashcards has Sync All to FSRS
    assert.match(html, /id="composerPrivacyToggleBtn"/);
    assert.match(html, /id="flashcardsSyncAllFsrsBtn"/);

    // 4. Geek diagnostic tools are gated behind Developer Lab toggle (#developerModeInput)
    assert.match(html, /id="developerModeInput"/);
    assert.match(html, /id="settingsDeveloperLabBody"[^>]*\bhidden\b/);

    // 5. Slash menu filters developer-only commands when developerMode is off
    const dshComposerSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/modules/renderer/app/composer/dshComposerController.js'), 'utf8');
    assert.match(dshComposerSrc, /DEV_ONLY_SLASH_COMMANDS/);
});



