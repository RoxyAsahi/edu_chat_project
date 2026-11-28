import assert from 'node:assert/strict';
import test from 'node:test';

import {
    buildFsrsMasteryReportMarkdown,
    countFsrsMasteryTiers,
    escapeCsvCell,
    filterFsrsMasteryNodes,
    flashcardsToAnkiCsv,
    getMasteryTier,
    getMissedFlashcardIndices,
    getMissedQuizIndices,
} from '../src/modules/renderer/app/artifacts/recallExportUtils.js';
import {
    buildNotesCollectionMarkdown,
    buildSingleNoteMarkdown,
    filterAndSortManualNotes,
    sanitizeExportFilename,
} from '../src/modules/renderer/app/notes/notesUtils.js';
import {
    isEligibleSelectionText,
    normalizeHighlightedExcerpt,
} from '../src/modules/renderer/app/artifacts/selectionActionBar.js';

test('flashcardsToAnkiCsv exports UTF-8 BOM RFC-4180 CSV with escaped quotes and commas', () => {
    const csv = flashcardsToAnkiCsv([
        { front: 'What is "Past Simple", really?', back: 'Completed action, past time' },
        { front: 'E[X] for Poi(μ)', back: 'μ' },
    ], '英语 · 一般过去时');

    assert.ok(csv.startsWith('\uFEFFFront,Back,Tags\r\n'));
    assert.match(csv, /"What is ""Past Simple"", really\?","Completed action, past time",英语_一般过去时/);
    assert.equal(escapeCsvCell('plain text'), 'plain text');
});

test('getMissedQuizIndices and getMissedFlashcardIndices accurately isolate missed items', () => {
    const quizItems = [
        { correctOptionId: 'a' },
        { correctOptionId: 'b' },
        { correctOptionId: 'c' },
    ];
    assert.deepEqual(getMissedQuizIndices(quizItems, { 0: 'a', 1: 'd', 2: 'a' }), [1, 2]);
    assert.deepEqual(getMissedQuizIndices(quizItems, { 0: 'a', 1: 'b' }), []);

    const cards = [{ front: '1' }, { front: '2' }, { front: '3' }];
    assert.deepEqual(
        getMissedFlashcardIndices(cards, new Set([0]), new Set([0, 2])),
        [2],
    );
});

test('selectionActionBar excerpt normalization and length guard work cleanly', () => {
    assert.equal(normalizeHighlightedExcerpt('  hello \n   world  '), 'hello world');
    assert.equal(isEligibleSelectionText('abc'), false);
    assert.equal(isEligibleSelectionText('一般过去时助动词 did'), true);
    assert.equal(isEligibleSelectionText('a'.repeat(650)), false);
});

test('FSRS mastery tier filtering, counting, and Markdown diagnostic report export work accurately', () => {
    const concepts = [
        { id: 'c1', label: '圆锥体积', subject: '数学', mastery: 0.32 },
        { id: 'c2', label: '凸透镜成像', subject: '物理', mastery: 0.64 },
        { id: 'c3', label: '一般过去时', subject: '英语', mastery: 0.88 },
    ];
    assert.equal(getMasteryTier(0.32), 'weak');
    assert.equal(getMasteryTier(0.64), 'growing');
    assert.equal(getMasteryTier(0.88), 'mastered');
    assert.deepEqual(countFsrsMasteryTiers(concepts), { all: 3, weak: 1, growing: 1, mastered: 1 });
    assert.equal(filterFsrsMasteryNodes(concepts, { tier: 'weak' }).length, 1);
    assert.equal(filterFsrsMasteryNodes(concepts, { tier: 'all', query: '物理 透镜' }).length, 1);

    const report = buildFsrsMasteryReportMarkdown({
        summary: { dueCount: 2, avgRetrievability: 0.61, avgStability: 4.5 },
        streakDays: 5,
        xp: 240,
        concepts,
        allCards: [{ subject: '数学', front: '圆锥体积公式？', back: 'V = 1/3 Sh', retrievability: 0.35 }],
    }, { exportedAt: Date.UTC(2026, 10, 28, 8, 0) });

    assert.match(report, /# UniStudy FSRS-4\.5 知识点掌握度报告/);
    assert.match(report, /薄弱考点预警/);
    assert.match(report, /圆锥体积/);
    assert.match(report, /V = 1\/3 Sh/);
});

test('Notes Library search, sort, single-note and batch Markdown exports produce clean offline docs', () => {
    const notes = [
        { id: 'n1', agentId: 'math', topicId: 't1', title: '二项分布笔记', contentMarkdown: '公式 P(X=k)', updatedAt: 1000 },
        { id: 'n2', agentId: 'phy', topicId: 't2', title: '安培力与洛伦兹力', contentMarkdown: '右手定则与左手定则', updatedAt: 3000 },
        { id: 'n3', agentId: 'math', topicId: 't1', title: '泊松近似条件', contentMarkdown: '当 n 很大 p 很小时用二项分布近似', updatedAt: 2000 },
    ];

    const byUpdated = filterAndSortManualNotes(notes, { sort: 'updated' });
    assert.deepEqual(byUpdated.map((n) => n.id), ['n2', 'n3', 'n1']);

    const byOldest = filterAndSortManualNotes(notes, { sort: 'oldest' });
    assert.deepEqual(byOldest.map((n) => n.id), ['n1', 'n3', 'n2']);

    const searched = filterAndSortManualNotes(notes, { query: '二项分布', sort: 'updated' });
    assert.deepEqual(searched.map((n) => n.id), ['n3', 'n1']);

    const singleMd = buildSingleNoteMarkdown(notes[0], { agentName: '数学', topicName: '概率统计' });
    assert.match(singleMd, /^# 二项分布笔记/);
    assert.match(singleMd, /学科：数学 · 话题：概率统计/);

    const batchMd = buildNotesCollectionMarkdown(searched, {
        heading: 'UniStudy · 数学笔记',
        resolveAgentName: () => '数学',
        resolveTopicName: () => '概率统计',
        exportedAt: Date.UTC(2026, 10, 28, 8, 0),
    });
    assert.match(batchMd, /## 目录/);
    assert.match(batchMd, /## 1\. 泊松近似条件/);
    assert.match(batchMd, /## 2\. 二项分布笔记/);
    assert.equal(sanitizeExportFilename('概率:统计/第1讲*?.md'), '概率_统计_第1讲_.md');
});
