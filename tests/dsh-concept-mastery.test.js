const test = require('node:test');
const assert = require('assert/strict');

const loadMastery = () => import('../src/modules/main/dsh/conceptMastery.mjs');
const loadEngine = () => import('../src/modules/main/dsh/fsrsEngine.mjs');
const NOW = 1700000000000;
const DAY = 24 * 60 * 60 * 1000;

function reviewedCard(overrides = {}) {
    return {
        id: 'card', conceptId: 'k', state: 'review', reps: 3, lapses: 0,
        stability: 20, difficulty: 5, lastReviewAt: NOW - DAY, dueAt: NOW + 10 * DAY,
        ...overrides,
    };
}

test('concept tags normalize to one stable id', async () => {
    const m = await loadMastery();
    assert.equal(m.conceptIdForLabel('  半径  平方 '), m.conceptIdForLabel('半径 平方'));
    assert.match(m.conceptIdForLabel('Newton Law'), /^tag_[0-9a-z]+$/);
    assert.equal(m.conceptIdForLabel('newton law'), m.conceptIdForLabel('Newton  Law'));
    assert.equal(m.conceptIdForLabel('   '), '');
});

test('mastery comes from card retrievability, weighted by reps and pulled toward the prior', async () => {
    const m = await loadMastery();
    const { getCardRetrievability } = await loadEngine();
    const card = reviewedCard();
    const [node] = m.computeConceptMastery([{ id: 'k', label: 'K', mastery: 0.2, attempts: 3 }], [card], NOW);
    const r = getCardRetrievability(card, NOW);
    const expected = (3 * r + m.MASTERY_PRIOR) / (3 + m.MASTERY_PRIOR_WEIGHT);
    assert.ok(Math.abs(node.mastery - expected) < 1e-3);
    assert.equal(node.masterySource, 'cards');
    assert.equal(node.storedMastery, 0.2);
    assert.equal(node.cardCount, 1);
    assert.equal(node.dueCount, 0);

    // More evidence moves mastery further from the prior.
    const [heavy] = m.computeConceptMastery([{ id: 'k', attempts: 3 }], [reviewedCard({ reps: 9 })], NOW);
    assert.ok(heavy.mastery > node.mastery);
});

test('status: due beats everything, solid needs high mastery and stable cards, untouched concepts are new', async () => {
    const m = await loadMastery();
    const concepts = [
        { id: 'due', attempts: 2, mastery: 0.9 },
        { id: 'solid', attempts: 5 },
        { id: 'shaky', attempts: 5 },
        { id: 'weak', attempts: 4, mastery: 0.3 },
        { id: 'fresh', attempts: 0, mastery: 0.45 },
    ];
    const cards = [
        reviewedCard({ id: 'a', conceptId: 'due', dueAt: NOW - DAY }),
        reviewedCard({ id: 'b', conceptId: 'solid', reps: 8, stability: 40, lastReviewAt: NOW - 2 * DAY }),
        reviewedCard({ id: 'c', conceptId: 'shaky', reps: 8, stability: 2, lastReviewAt: NOW - 2 * DAY }),
    ];
    const byId = Object.fromEntries(m.computeConceptMastery(concepts, cards, NOW).map((c) => [c.id, c]));
    assert.equal(byId.due.status, 'due');
    assert.equal(byId.solid.status, 'solid');
    assert.notEqual(byId.shaky.status, 'solid', 'short stability is not solid yet');
    assert.equal(byId.weak.status, 'weak');
    assert.equal(byId.weak.masterySource, 'practice');
    assert.equal(byId.fresh.status, 'new');
    // A brand-new card (never reviewed) counts as practice but not as evidence.
    const [newCardOnly] = m.computeConceptMastery([{ id: 'n', attempts: 0, mastery: 0.5 }],
        [{ id: 'x', conceptId: 'n', state: 'new', reps: 0, stability: 0, dueAt: NOW + DAY }], NOW);
    assert.equal(newCardOnly.masterySource, 'practice');
    assert.equal(newCardOnly.status, 'weak');
});

test('next steps: review first, repair a weak prerequisite, advance only when prerequisites are ready', async () => {
    const m = await loadMastery();
    const concepts = [
        { id: 'base', label: '半径', attempts: 3, mastery: 0.35, edges: ['top'] },
        { id: 'top', label: '圆锥体积', attempts: 2, mastery: 0.3, edges: [] },
        { id: 'due', label: '到期点', attempts: 2, mastery: 0.7, edges: [] },
        { id: 'ready', label: '已会', attempts: 4, mastery: 0.9, edges: ['next'] },
        { id: 'next', label: '新知识', attempts: 0, mastery: 0.45, edges: [] },
        { id: 'blocked', label: '还早', attempts: 0, mastery: 0.45, edges: [] },
        { id: 'gate', label: '没学好', attempts: 1, mastery: 0.4, edges: ['blocked'] },
    ];
    const cards = [reviewedCard({ id: 'd', conceptId: 'due', dueAt: NOW - DAY })];
    const enriched = m.computeConceptMastery(concepts, cards, NOW);
    const steps = m.recommendNextSteps(enriched, { limit: 10 });

    assert.equal(steps[0].kind, 'review');
    assert.equal(steps[0].conceptId, 'due');
    const repair = steps.find((s) => s.forConceptId === 'top');
    assert.ok(repair, 'weak concept with a weak prerequisite points at the prerequisite');
    assert.equal(repair.conceptId, 'base');
    assert.match(repair.reason, /半径/);
    assert.equal(steps.filter((s) => s.conceptId === 'base').length, 1, 'one step per concept');
    assert.ok(steps.some((s) => s.kind === 'advance' && s.conceptId === 'next'));
    assert.ok(!steps.some((s) => s.conceptId === 'blocked'), 'unready prerequisites block advancing');
    assert.ok(steps.every((s) => s.prompt && s.reason));

    // Deterministic and limited.
    assert.deepEqual(m.recommendNextSteps(enriched, { limit: 10 }), steps);
    assert.equal(m.recommendNextSteps(enriched).length, 3);
    assert.deepEqual(m.recommendNextSteps([]), []);
});

test('next steps line for tool summaries', async () => {
    const m = await loadMastery();
    assert.equal(m.formatNextStepsLine([]), '');
    assert.equal(
        m.formatNextStepsLine([{ kind: 'review', label: 'A' }, { kind: 'advance', label: 'B' }]),
        '建议下一步：复习「A」；开始学「B」。',
    );
});
