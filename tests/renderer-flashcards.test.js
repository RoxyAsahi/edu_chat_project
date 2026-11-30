const test = require('node:test');
const assert = require('assert/strict');
const fs = require('fs/promises');
const path = require('path');

async function buildModuleDataUrl(filePath, moduleCache = new Map()) {
    const normalizedPath = path.resolve(filePath);
    if (moduleCache.has(normalizedPath)) {
        return moduleCache.get(normalizedPath);
    }

    let source = await fs.readFile(normalizedPath, 'utf8');
    const importMatches = [...source.matchAll(/from\s+['"](\.[^'"]+)['"]/g)];
    for (const match of importMatches) {
        const specifier = match[1];
        const dependencyPath = path.resolve(path.dirname(normalizedPath), specifier);
        const dependencyUrl = await buildModuleDataUrl(dependencyPath, moduleCache);
        source = source.replace(`from '${specifier}'`, `from '${dependencyUrl}'`);
        source = source.replace(`from "${specifier}"`, `from "${dependencyUrl}"`);
    }

    const dataUrl = `data:text/javascript;base64,${Buffer.from(source, 'utf8').toString('base64')}`;
    moduleCache.set(normalizedPath, dataUrl);
    return dataUrl;
}

async function loadFlashcardUtilsModule() {
    const modulePath = path.resolve(__dirname, '../src/modules/renderer/app/flashcards/flashcardUtils.js');
    const source = await fs.readFile(modulePath, 'utf8');
    return import(`data:text/javascript;charset=utf-8,${encodeURIComponent(source)}`);
}

async function loadFlashcardControllerModule() {
    const modulePath = path.resolve(__dirname, '../src/modules/renderer/app/flashcards/flashcardController.js');
    return import(await buildModuleDataUrl(modulePath));
}

test('normalizeFlashcardDeck filters invalid cards and applies fallback refs', async () => {
    const { normalizeFlashcardDeck } = await loadFlashcardUtilsModule();

    const deck = normalizeFlashcardDeck({
        title: '',
        cards: [
            { front: '极限的定义', back: '函数值逼近某常数', sourceDocumentRefs: null },
            { front: '   ', back: 'invalid' },
            null,
        ],
    }, ['doc-1']);

    assert.equal(deck.title, '闪卡集合');
    assert.equal(deck.cards.length, 1);
    assert.equal(deck.cards[0].front, '极限的定义');
    assert.deepEqual(deck.cards[0].sourceDocumentRefs, ['doc-1']);
});

test('parseFlashcardDeckFromResponse accepts fenced json and keeps fallback title', async () => {
    const { parseFlashcardDeckFromResponse } = await loadFlashcardUtilsModule();

    const deck = parseFlashcardDeckFromResponse(
        [
            '```json',
            '{',
            '  "cards": [',
            '    { "id": "card-1", "front": "导数是什么？", "back": "瞬时变化率" }',
            '  ]',
            '}',
            '```',
        ].join('\n'),
        '导数复习',
        ['doc-2'],
    );

    assert.equal(deck.title, '导数复习');
    assert.equal(deck.cards[0].id, 'card-1');
    assert.deepEqual(deck.cards[0].sourceDocumentRefs, ['doc-2']);
});

test('progress helpers update counts and build persist payload', async () => {
    const {
        applyFlashcardResult,
        buildFlashcardPersistPayload,
        createInitialFlashcardProgress,
        normalizeFlashcardDeck,
    } = await loadFlashcardUtilsModule();

    const deck = normalizeFlashcardDeck({
        title: '函数基础',
        cards: [
            { id: 'c1', front: '函数', back: '映射' },
            { id: 'c2', front: '极限', back: '逼近' },
        ],
    });
    const initial = createInitialFlashcardProgress(deck);
    const next = applyFlashcardResult(initial, deck, 'known', 123);

    assert.equal(next.knownCount, 1);
    assert.equal(next.unknownCount, 0);
    assert.equal(next.currentIndex, 1);
    assert.equal(next.cardStates[0].updatedAt, 123);

    const request = buildFlashcardPersistPayload({
        id: 'note-1',
        agentId: 'agent-1',
        topicId: 'topic-1',
        title: '函数基础',
        contentMarkdown: '# 函数基础',
        sourceMessageIds: ['m1'],
        sourceDocumentRefs: ['doc-1'],
        kind: 'flashcards',
        flashcardDeck: deck,
        createdAt: 10,
    }, next);

    assert.equal(request.agentId, 'agent-1');
    assert.equal(request.topicId, 'topic-1');
    assert.equal(request.payload.flashcardProgress.knownCount, 1);
    assert.equal(request.payload.flashcardProgress.cardStates[0].result, 'known');
});

test('navigation clamps within deck bounds and resets flipped state', async () => {
    const {
        createInitialFlashcardProgress,
        navigateFlashcardProgress,
        normalizeFlashcardDeck,
        toggleFlashcardProgressFlipped,
    } = await loadFlashcardUtilsModule();

    const deck = normalizeFlashcardDeck({
        title: '概率论',
        cards: [
            { id: 'c1', front: '随机变量', back: '取值不确定' },
            { id: 'c2', front: '期望', back: '均值' },
        ],
    });

    const flipped = toggleFlashcardProgressFlipped(createInitialFlashcardProgress(deck), deck);
    const next = navigateFlashcardProgress(flipped, deck, 5);
    const previous = navigateFlashcardProgress(next, deck, -10);

    assert.equal(flipped.flipped, true);
    assert.equal(next.currentIndex, 1);
    assert.equal(next.flipped, false);
    assert.equal(previous.currentIndex, 0);
});

test('pending generation array APIs clear only the requested flashcard job', async () => {
    const { createFlashcardController } = await loadFlashcardControllerModule();
    const state = {
        notes: {
            activeNoteId: 'note-1',
            activeFlashcardNoteId: 'flashcard-note',
            pendingFlashcardGeneration: null,
            pendingFlashcardGenerations: [],
        },
    };
    const store = {
        getState: () => state,
        patchState(slice, patch) {
            const current = state[slice] || {};
            state[slice] = typeof patch === 'function'
                ? patch(current, state)
                : { ...current, ...patch };
            return state[slice];
        },
    };
    let rightPanelMode = null;
    let renderCount = 0;

    const controller = createFlashcardController({
        store,
        el: {},
        chatAPI: {},
        ui: {},
        setRightPanelMode: (mode) => {
            rightPanelMode = mode;
        },
        renderNotesPanel: () => {
            renderCount += 1;
        },
    });

    controller.beginPendingGeneration({
        requestId: 'request-1',
        agentId: 'agent-1',
        topicId: 'topic-1',
        title: '第一组闪卡',
        cardCount: 8,
    });
    controller.beginPendingGeneration({
        requestId: 'request-2',
        agentId: 'agent-1',
        topicId: 'topic-1',
        title: '第二组闪卡',
        cardCount: 18,
    });

    assert.equal(rightPanelMode, 'notes');
    assert.equal(state.notes.activeFlashcardNoteId, null);
    assert.deepEqual(controller.getPendingGenerations().map((pending) => pending.requestId), ['request-1', 'request-2']);
    assert.equal(controller.getPendingGeneration().requestId, 'request-1');
    assert.equal(state.notes.pendingFlashcardGeneration.requestId, 'request-1');

    controller.updatePendingGeneration('request-1', { sourceCount: 3 });
    assert.equal(controller.getPendingGenerations()[0].sourceCount, 3);

    controller.clearPendingGeneration('request-1');
    assert.deepEqual(controller.getPendingGenerations().map((pending) => pending.requestId), ['request-2']);
    assert.equal(state.notes.pendingFlashcardGeneration.requestId, 'request-2');

    controller.clearPendingGeneration('missing-request');
    assert.deepEqual(controller.getPendingGenerations().map((pending) => pending.requestId), ['request-2']);

    controller.clearPendingGeneration();
    assert.deepEqual(controller.getPendingGenerations(), []);
    assert.equal(state.notes.pendingFlashcardGeneration, null);
    assert.ok(renderCount >= 4);
});

test('known/unknown ratings map to FSRS Good/Again for the current card', async () => {
    const { buildFlashcardRecallCard, FLASHCARD_RESULT_RATINGS } = await loadFlashcardUtilsModule();
    const deck = { title: '细胞生物学', cards: [
        { id: 'c1', front: '**线粒体**的功能？', back: '有氧呼吸' },
        { id: 'c2', front: '核糖体？', back: '合成蛋白质' },
    ] };
    assert.deepEqual(FLASHCARD_RESULT_RATINGS, { known: 3, unknown: 1 });
    const card = buildFlashcardRecallCard({ currentIndex: 1 }, deck, 'unknown');
    assert.equal(card.rating, 1);
    assert.equal(card.front, '核糖体？');
    assert.equal(card.back, '合成蛋白质');
    assert.equal(card.sourceCitation, '闪卡：细胞生物学');
    assert.equal(buildFlashcardRecallCard({ currentIndex: 0 }, deck, 'known').title, '线粒体 的功能？');
    assert.equal(buildFlashcardRecallCard({ currentIndex: 0 }, deck, 'skip'), null);
    assert.equal(buildFlashcardRecallCard({}, { cards: [] }, 'known'), null);
});

test('marking a note flashcard records it into spaced review and shows when it comes back', async () => {
    const { createFlashcardController } = await loadFlashcardControllerModule();
    const deck = { title: '细胞', cards: [
        { id: 'c1', front: '线粒体？', back: '供能' },
        { id: 'c2', front: '核糖体？', back: '蛋白质' },
    ] };
    let note = {
        id: 'n1', agentId: 'a1', topicId: 't1', title: '细胞', kind: 'flashcards',
        flashcardDeck: deck,
        flashcardProgress: { currentIndex: 0, flipped: true, cardStates: deck.cards.map((c) => ({ cardId: c.id, result: null })) },
    };
    const state = { notes: { activeFlashcardNoteId: 'n1', pendingFlashcardGenerations: [] } };
    const store = {
        getState: () => state,
        patchState(slice, patch) {
            state[slice] = { ...state[slice], ...(typeof patch === 'function' ? patch(state[slice], state) : patch) };
            return state[slice];
        },
    };
    const handlers = {};
    const button = (name) => ({
        addEventListener: (type, fn) => { handlers[name] = fn; },
        toggleAttribute() {}, classList: { add() {}, remove() {}, toggle() {} },
    });
    const el = {
        flashcardsMarkUnknownBtn: button('unknown'),
        flashcardsMarkKnownBtn: button('known'),
        flashcardsDeckMeta: { textContent: '' },
    };
    const recorded = [];
    const controller = createFlashcardController({
        store, el, ui: { showToastNotification() {} },
        chatAPI: { saveTopicNote: async (_a, _t, payload) => ({ success: true, item: payload }) },
        getNoteById: () => note,
        replaceNoteInCollections: (next) => { note = { ...note, ...next }; },
        recordRecall: async (card, sourceNote) => {
            recorded.push({ card, noteId: sourceNote.id });
            return { card: { intervalLabel: '10 分钟后' } };
        },
    });
    controller.bindEvents();

    const settle = () => new Promise((resolve) => setTimeout(resolve, 20));
    handlers.unknown();
    await settle();
    assert.equal(recorded.length, 1);
    assert.equal(recorded[0].noteId, 'n1');
    assert.equal(recorded[0].card.front, '线粒体？');
    assert.equal(recorded[0].card.rating, 1);
    assert.equal(note.flashcardProgress.currentIndex, 1);
    assert.match(el.flashcardsDeckMeta.textContent, /10 分钟后再练/);

    handlers.known();
    await settle();
    assert.equal(recorded[1].card.front, '核糖体？');
    assert.equal(recorded[1].card.rating, 3);
});

test('deck cheer appears only after every card is rated', async () => {
    const { buildFlashcardDeckCheer } = await loadFlashcardUtilsModule();
    assert.equal(buildFlashcardDeckCheer({ knownCount: 2, unknownCount: 0 }, 3), null);
    assert.equal(buildFlashcardDeckCheer({ knownCount: 0, unknownCount: 0 }, 0), null);
    const all = buildFlashcardDeckCheer({ knownCount: 3, unknownCount: 0 }, 3);
    assert.equal(all.scene, 'mastered');
    assert.match(all.text, /3 张卡全部记住了/);
    const some = buildFlashcardDeckCheer({ knownCount: 1, unknownCount: 2 }, 3);
    assert.equal(some.scene, 'oops');
    assert.match(some.text, /还有 2 张没记住/);
});

test('switching cards slides the card in and a new rating bumps its count once', async () => {
    const { createFlashcardController } = await loadFlashcardControllerModule();
    const deck = { title: '细胞', cards: [
        { id: 'c1', front: '线粒体？', back: '供能' },
        { id: 'c2', front: '核糖体？', back: '蛋白质' },
    ] };
    let note = {
        id: 'n1', agentId: 'a1', topicId: 't1', title: '细胞', kind: 'flashcards',
        flashcardDeck: deck,
        flashcardProgress: { currentIndex: 0, flipped: false, knownCount: 0, unknownCount: 0, cardStates: deck.cards.map((c) => ({ cardId: c.id, result: null })) },
    };
    const state = { notes: { activeFlashcardNoteId: 'n1', pendingFlashcardGenerations: [] } };
    const store = {
        getState: () => state,
        patchState(slice, patch) {
            state[slice] = { ...state[slice], ...(typeof patch === 'function' ? patch(state[slice], state) : patch) };
            return state[slice];
        },
    };
    const makeNode = (name, handlers) => {
        const classes = new Set();
        return {
            textContent: '',
            offsetWidth: 1,
            lastElementChild: { textContent: '' },
            added: [],
            addEventListener: (type, fn) => { if (handlers && type === 'click') handlers[name] = fn; },
            toggleAttribute() {},
            classList: {
                add(c) { classes.add(c); },
                remove(...cs) { cs.forEach((c) => classes.delete(c)); },
                toggle(c, on) { if (on) classes.add(c); else classes.delete(c); },
                contains: (c) => classes.has(c),
            },
        };
    };
    const handlers = {};
    const el = {
        flashcardCardButton: makeNode('card', handlers),
        flashcardsMarkUnknownBtn: makeNode('unknown', handlers),
        flashcardsMarkKnownBtn: makeNode('known', handlers),
        flashcardsKnownCount: makeNode('knownCount'),
        flashcardsUnknownCount: makeNode('unknownCount'),
        flashcardsDeckMeta: { textContent: '' },
    };
    const controller = createFlashcardController({
        store, el, ui: { showToastNotification() {} },
        chatAPI: { saveTopicNote: async (_a, _t, payload) => ({ success: true, item: payload }) },
        getNoteById: () => note,
        replaceNoteInCollections: (next) => { note = { ...note, ...next }; },
    });
    controller.bindEvents();

    controller.renderPractice();
    assert.equal(el.flashcardCardButton.classList.contains('flashcard-card--enter-next'), false, 'first paint does not animate');
    assert.equal(el.flashcardsUnknownCount.classList.contains('flashcards-practice__stat--bump'), false);

    handlers.unknown();
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.equal(note.flashcardProgress.currentIndex, 1);
    assert.equal(el.flashcardCardButton.classList.contains('flashcard-card--enter-next'), true);
    assert.equal(el.flashcardsUnknownCount.classList.contains('flashcards-practice__stat--bump'), true);
    assert.equal(el.flashcardsKnownCount.classList.contains('flashcards-practice__stat--bump'), false);

    const css = await fs.readFile(path.join(__dirname, '..', 'src', 'renderer', 'styles', 'sidepanel.css'), 'utf8');
    assert.match(css, /prefers-reduced-motion: reduce\)\s*\{\s*\.flashcard-card\.flashcard-card--enter-next,/);
});
