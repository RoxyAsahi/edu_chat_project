const test = require('node:test');
const assert = require('assert/strict');

const loadInline = () => import('../src/modules/renderer/inlineQuestCards.js');
const loadSchema = () => import('../src/modules/main/dsh/questSchema.mjs');

const FENCE = '`'.repeat(3);

const choiceCard = {
    type: 'choice_scaffold',
    title: '牛顿第二定律',
    prompt: '合外力为零时物体的加速度是多少？',
    options: [
        { id: 'a', label: 'A', text: '为零' },
        { id: 'b', label: 'B', text: '等于 g' },
    ],
    correctOptionId: 'a',
    socraticHints: ['回忆 F = ma'],
};

const recallCard = {
    type: 'active_recall',
    title: '光合作用',
    prompt: '先在脑中作答，再翻面',
    front: '光反应发生在哪里？',
    back: '类囊体膜',
};

test('normalizeInlineQuestCard accepts valid choice and recall cards', async () => {
    const { normalizeInlineQuestCard } = await loadInline();
    const choice = normalizeInlineQuestCard(JSON.stringify(choiceCard));
    assert.equal(choice.valid, true);
    assert.equal(choice.card.options.length, 2);
    assert.equal(choice.card.correctOptionId, 'a');

    const recall = normalizeInlineQuestCard({ cards: [recallCard] });
    assert.equal(recall.valid, true);
    assert.equal(recall.card.front, '光反应发生在哪里？');
    assert.equal(recall.card.back, '类囊体膜');

    // Inline is a lenient superset: a front-only recall card borrows front as prompt.
    const frontOnly = normalizeInlineQuestCard({ type: 'active_recall', front: 'Q', back: 'A' });
    assert.equal(frontOnly.valid, true);
    assert.equal(frontOnly.card.prompt, 'Q');
});

test('normalizeInlineQuestCard rejects malformed or unsupported payloads', async () => {
    const { normalizeInlineQuestCard } = await loadInline();
    assert.equal(normalizeInlineQuestCard('{not json').valid, false);
    assert.equal(normalizeInlineQuestCard({ type: 'interactive_lab' }).valid, false);
    assert.equal(normalizeInlineQuestCard({ ...choiceCard, correctOptionId: 'z' }).valid, false);
    assert.equal(normalizeInlineQuestCard({ ...choiceCard, options: [choiceCard.options[0]] }).valid, false);
    assert.equal(normalizeInlineQuestCard({ ...recallCard, back: '' }).valid, false);
});

test('inline normalizer stays in parity with questSchema for valid cards', async () => {
    const { normalizeInlineQuestCard } = await loadInline();
    const { validateAndNormalizeCard } = await loadSchema();
    for (const raw of [choiceCard, recallCard]) {
        const inline = normalizeInlineQuestCard(raw);
        const schema = validateAndNormalizeCard(raw);
        assert.equal(inline.valid, true, `inline should accept ${raw.type}`);
        assert.equal(schema.valid, true, `questSchema should accept ${raw.type}: ${schema.errors.join('; ')}`);
        assert.equal(inline.card.type, schema.card.type);
        if (raw.type === 'choice_scaffold') {
            assert.equal(inline.card.correctOptionId, schema.card.correctOptionId);
            assert.deepEqual(inline.card.options.map((o) => o.id), schema.card.options.map((o) => o.id));
        } else {
            assert.equal(inline.card.front, schema.card.front);
            assert.equal(inline.card.back, schema.card.back);
        }
    }
});

test('inline protocol only advertises the types the renderer can mount', async () => {
    const { INLINE_QUEST_TYPES } = await loadInline();
    const { INLINE_QUEST_CARD_TYPES, INLINE_QUEST_CARD_PROTOCOL } = await loadSchema();
    assert.deepEqual([...INLINE_QUEST_TYPES].sort(), [...INLINE_QUEST_CARD_TYPES].sort());
    assert.match(INLINE_QUEST_CARD_PROTOCOL, /quest-card/);
});

test('transformInlineQuestFences swaps valid fences and leaves invalid ones as code', async () => {
    const { transformInlineQuestFences } = await loadInline();
    const valid = `前文\n${FENCE}quest-card\n${JSON.stringify(choiceCard)}\n${FENCE}\n后文`;
    const out = transformInlineQuestFences(valid);
    assert.match(out, /class="unistudy-quest-card-placeholder"/);
    assert.match(out, /前文/);
    assert.match(out, /后文/);
    assert.doesNotMatch(out, /quest-card\n/);

    const invalid = `${FENCE}quest-card\n{"type":"choice_scaffold"}\n${FENCE}`;
    assert.equal(transformInlineQuestFences(invalid), invalid);
    assert.equal(transformInlineQuestFences('plain text'), 'plain text');
});

test('card HTML escapes content and marks every button as a UI button', async () => {
    const { buildInlineQuestCardHtml, normalizeInlineQuestCard } = await loadInline();
    const { card } = normalizeInlineQuestCard({ ...choiceCard, prompt: '<script>x</script>' });
    const html = buildInlineQuestCardHtml(card);
    assert.doesNotMatch(html, /<script>/);
    const buttons = html.match(/<button\b[^>]*>/g) || [];
    assert.ok(buttons.length >= 3);
    for (const b of buttons) assert.match(b, /data-unistudy-ui-button="true"/);
});

test('draft text helpers never produce auto-send protocol and skip confident recalls', async () => {
    const { buildChoiceDraftText, buildRecallDraftText, normalizeInlineQuestCard } = await loadInline();
    const choice = normalizeInlineQuestCard(choiceCard).card;
    assert.match(buildChoiceDraftText(choice, 'a'), /答对/);
    assert.match(buildChoiceDraftText(choice, 'b'), /答错/);
    assert.equal(buildChoiceDraftText(choice, 'missing'), '');
    assert.doesNotMatch(buildChoiceDraftText(choice, 'b'), /\[\[点击按钮/);

    const recall = normalizeInlineQuestCard(recallCard).card;
    assert.match(buildRecallDraftText(recall, 1), /没想起来/);
    assert.match(buildRecallDraftText(recall, 2), /模糊/);
    assert.equal(buildRecallDraftText(recall, 3), '');
    assert.equal(buildRecallDraftText(recall, 4), '');
});
