const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

async function loadModel() {
    const filePath = path.resolve(__dirname, '../src/modules/renderer/app/artifacts/artifactCanvasModel.js');
    return import(`${pathToFileURL(filePath).href}?t=${Date.now()}`);
}

test('hasRichHtmlArtifact detects response-root and styled HTML teaching cards', async () => {
    const { hasRichHtmlArtifact } = await loadModel();
    assert.equal(hasRichHtmlArtifact('<div id="response-root"><h1>一般过去时</h1></div>'), true);
    assert.equal(hasRichHtmlArtifact('<style>.card{color:red}</style><div class="card">内容</div>'), true);
    assert.equal(hasRichHtmlArtifact('普通 Markdown 回答，没有任何 HTML 卡片。'), false);
});

test('extractTitleFromContent prioritizes HTML headings over fallback text', async () => {
    const { extractTitleFromContent } = await loadModel();
    const html = '<div id="response-root"><h1>Past Simple · 一般过去时</h1><p>从课本出发</p></div>';
    assert.equal(extractTitleFromContent(html), 'Past Simple · 一般过去时');
    assert.equal(extractTitleFromContent('# 概率论与统计 1 中文伴读\n内容'), '概率论与统计 1 中文伴读');
});

test('extractChatMessageArtifact creates Claude/ZCode deliverable descriptor for assistant visual HTML', async () => {
    const { extractChatMessageArtifact } = await loadModel();
    const userMsg = { id: 'm1', role: 'user', content: '<div id="response-root">test</div>' };
    assert.equal(extractChatMessageArtifact(userMsg), null);

    const assistantMsg = {
        id: 'm2',
        role: 'assistant',
        content: '<div id="response-root"><h2>定风波 · 东坡居士</h2><p>莫听穿林打叶声</p></div>',
        kbContextRefs: [{ documentId: 'doc-1', documentName: '宋词讲义.pdf' }],
    };
    const artifact = extractChatMessageArtifact(assistantMsg);
    assert.ok(artifact);
    assert.equal(artifact.id, 'msg-artifact:m2');
    assert.equal(artifact.kind, 'html-artifact');
    assert.equal(artifact.title, '定风波 · 东坡居士');
    assert.equal(artifact.sourceRefs.length, 1);
});

test('noteToArtifact and buildArtifactCatalog unify quizzes, flashcards, analyses, and chat artifacts', async () => {
    const { noteToArtifact, buildArtifactCatalog } = await loadModel();
    const quizArtifact = noteToArtifact({
        id: 'n1',
        kind: 'quiz',
        title: '一般过去时随堂测验',
        quizSet: { items: [{ id: 'q1' }, { id: 'q2' }] },
    });
    assert.equal(quizArtifact.kind, 'quiz');
    assert.match(quizArtifact.subtitle, /共 2 题/);

    const fcArtifact = noteToArtifact({
        id: 'n2',
        kind: 'flashcards',
        title: '高频不规则动词闪卡',
        flashcardDeck: { cards: [{ front: 'go', back: 'went' }] },
    });
    assert.equal(fcArtifact.kind, 'flashcards');
    assert.match(fcArtifact.subtitle, /共 1 张/);

    const catalog = buildArtifactCatalog({
        chatArtifacts: [{ id: 'msg-artifact:m2', kind: 'html-artifact', title: '一般过去时' }],
        topicNotes: [
            { id: 'n1', kind: 'quiz', title: '测验', quizSet: { items: [{ id: 'q1' }] } },
        ],
        customArtifacts: [{ id: 'companion:1', kind: 'companion', title: '一节一节学' }],
    });
    assert.equal(catalog.length, 3);
    assert.equal(catalog[0].id, 'companion:1');
    assert.equal(catalog[1].id, 'msg-artifact:m2');
    assert.equal(catalog[2].id, 'note-artifact:n1');
});

test('describeQuizFinish only appears once every question is answered and picks Unico by score', async () => {
    const { describeQuizFinish } = await loadModel();
    const items = [{ correctOptionId: 'a' }, { correctOptionId: 'b' }, { correctOptionId: 'c' }, { correctOptionId: 'd' }, { correctOptionId: 'a' }];
    assert.equal(describeQuizFinish(items, { 0: 'a', 1: 'b' }), null);
    assert.equal(describeQuizFinish([], {}), null);
    const perfect = describeQuizFinish(items, { 0: 'a', 1: 'b', 2: 'c', 3: 'd', 4: 'a' });
    assert.equal(perfect.scene, 'celebrate');
    assert.equal(perfect.missed, 0);
    assert.match(perfect.title, /全对！5 \/ 5/);
    const mostly = describeQuizFinish(items, { 0: 'a', 1: 'b', 2: 'c', 3: 'x', 4: 'x' });
    assert.equal(mostly.scene, 'done');
    assert.equal(mostly.missed, 2);
    assert.match(mostly.title, /答对 3 \/ 5/);
    const rough = describeQuizFinish(items, { 0: 'a', 1: 'x', 2: 'x', 3: 'x', 4: 'x' });
    assert.equal(rough.scene, 'think');
    assert.match(rough.text, /4 道没选对/);
});

test('describeFlashcardFinish appears only when every card is marked as remembered', async () => {
    const { describeFlashcardFinish } = await loadModel();
    assert.equal(describeFlashcardFinish(0, 0), null);
    assert.equal(describeFlashcardFinish(6, 5), null);
    const done = describeFlashcardFinish(6, 6);
    assert.equal(done.scene, 'mastered');
    assert.match(done.title, /6 张卡片全部记住了/);
});

test('quiz and flashcard canvases render the Unico finish card, with reduced-motion off', () => {
    const fs = require('node:fs');
    const root = path.resolve(__dirname, '../src');
    const controller = fs.readFileSync(path.join(root, 'modules/renderer/app/artifacts/artifactCanvasController.js'), 'utf8');
    assert.match(controller, /describeQuizFinish\(items, state\.answers\)/);
    assert.match(controller, /describeFlashcardFinish\(cards\.length, state\.known\.size\)/);
    assert.match(controller, /data-art-fc-restart/);
    assert.match(controller, /querySelectorAll\('\[data-art-quiz-retry-missed\]'\)/);
    const css = fs.readFileSync(path.join(root, 'renderer/styles/sidepanel.css'), 'utf8');
    assert.match(css, /\.v3-artifact-finish \{/);
    assert.match(css, /prefers-reduced-motion: reduce\)\s*\{\s*\.v3-artifact-finish,\s*\.v3-artifact-finish \.unico-art \{\s*animation: none;/);
});
