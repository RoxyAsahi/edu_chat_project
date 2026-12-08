const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

async function loadCompanionModel() {
    const filePath = path.resolve(__dirname, '../src/modules/renderer/app/artifacts/studyCompanionModel.js');
    return import(`${pathToFileURL(filePath).href}?t=${Date.now()}`);
}

test('buildStudyCompanion builds Poisson flagship companion with LaTeX formulas and inline recall', async () => {
    const { buildStudyCompanion } = await loadCompanionModel();
    const comp = buildStudyCompanion({ presetId: 'probabilityPoisson' });
    assert.equal(comp.isBuiltin, true);
    assert.ok(comp.sections.length >= 2);
    assert.match(comp.sections[0].objective, /\\frac\{e\^\{-\s*\\mu\}/);
    assert.ok(comp.sections[0].quiz.length >= 2);
    assert.ok(comp.sections[0].flashcards.length >= 2);
});

test('buildStudyCompanion dynamically structures Markdown notes and chat explanations into sections', async () => {
    const { buildStudyCompanion } = await loadCompanionModel();
    const comp = buildStudyCompanion({
        subjectName: '物理',
        topicTitle: '牛顿第二定律',
        topicNotes: [
            {
                id: 'n1',
                kind: 'note',
                title: '动力学整理',
                contentMarkdown: [
                    '# 受力分析基础',
                    '隔离法与整体法是处理连接体问题的核心策略，必须先画正交坐标系。',
                    '# 加速度与合外力关系',
                    '根据 $F = ma$，加速度方向始终与合外力方向一致，具有瞬时对应性。',
                ].join('\n'),
            },
        ],
    });
    assert.equal(comp.isBuiltin, false);
    assert.equal(comp.sections.length, 2);
    assert.equal(comp.sections[0].code, 'S1');
    assert.equal(comp.sections[0].title, '受力分析基础');
    assert.equal(comp.sections[1].title, '加速度与合外力关系');
    assert.ok(comp.sections[0].quiz.length >= 1);
    assert.ok(comp.sections[0].flashcards.length >= 1);
});

test('loadCompanionProgress and saveCompanionProgress round-trip cleanly via storage', async () => {
    const { loadCompanionProgress, saveCompanionProgress } = await loadCompanionModel();
    const mem = new Map();
    const mockStorage = {
        getItem: (k) => (mem.has(k) ? mem.get(k) : null),
        setItem: (k, v) => mem.set(k, String(v)),
    };
    saveCompanionProgress('companion:test', {
        currentIndex: 2,
        completedIds: ['s1', 's2'],
        quizAnswers: { q1: 'A' },
        knownFlashcardIds: ['f1'],
        showAll: true,
    }, mockStorage);
    const loaded = loadCompanionProgress('companion:test', mockStorage);
    assert.equal(loaded.currentIndex, 2);
    assert.deepEqual(loaded.completedIds, ['s1', 's2']);
    assert.deepEqual(loaded.quizAnswers, { q1: 'A' });
    assert.deepEqual(loaded.knownFlashcardIds, ['f1']);
    assert.equal(loaded.showAll, true);
});

test('buildStudyCompanion converts HTML teaching cards into clean Markdown sections without leaking tags', async () => {
    const { buildStudyCompanion } = await loadCompanionModel();
    const comp = buildStudyCompanion({
        subjectName: '语文',
        topicTitle: '《匆匆》课文预习',
        chatHistory: [
            {
                role: 'assistant',
                content: [
                    '<!-- 标题区 -->',
                    '<header style="text-align: center;">',
                    '  <h1>课文预习指南：《匆匆》</h1>',
                    '  <p>作者：朱自清，现代著名散文家。</p>',
                    '</header>',
                    '<section>',
                    '  <h2>一、中心主旨</h2>',
                    '  <p>文章通过对时光流逝的细腻描摹，表达了对逝去日子的无限惋惜与珍惜时间的人生态度。</p>',
                    '</section>',
                ].join('\n'),
            },
        ],
    });
    assert.equal(comp.isBuiltin, false);
    assert.ok(comp.sections.length >= 1);
    for (const sec of comp.sections) {
        assert.doesNotMatch(sec.bodyMarkdown, /<!--|<header|<section|<div|style=/i);
    }
    assert.ok(comp.sections.some((sec) => /时光流逝|朱自清/.test(sec.bodyMarkdown)));
});
