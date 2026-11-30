const test = require('node:test');
const assert = require('assert/strict');
const { JSDOM } = require('jsdom');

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
    assert.match(INLINE_QUEST_CARD_PROTOCOL, /"pretest":true/);
    assert.match(INLINE_QUEST_CARD_PROTOCOL, /study_profile_patch/);
    assert.match(INLINE_QUEST_CARD_PROTOCOL, /【变式练习】/);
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

test('calibration and FSRS rating helpers reward honest, unaided answers only', async () => {
    const {
        describeCalibration, choiceFsrsRating, recallFsrsRating, allowsChoiceRetry, confidenceLabel, normalizeInlineQuestCard,
    } = await loadInline();
    assert.equal(describeCalibration('high', false).tone, 'warning');
    assert.match(describeCalibration('low', true).text, /比你以为的/);
    assert.equal(describeCalibration('mid', true), null);
    assert.equal(confidenceLabel('high'), '很有把握');

    assert.equal(choiceFsrsRating({ isCorrect: false }), 1);
    assert.equal(choiceFsrsRating({ isCorrect: true, confidence: 'high' }), 3);
    assert.equal(choiceFsrsRating({ isCorrect: true, attempts: 2 }), 2);
    assert.equal(choiceFsrsRating({ isCorrect: true, hintsUsed: 1 }), 2);
    assert.equal(choiceFsrsRating({ isCorrect: true, confidence: 'low' }), 2);
    assert.equal(recallFsrsRating(4, 0), 4);
    assert.equal(recallFsrsRating(4, 1), 2);
    assert.equal(recallFsrsRating(1, 1), 1);

    assert.equal(allowsChoiceRetry(normalizeInlineQuestCard(choiceCard).card), false);
    assert.equal(allowsChoiceRetry(normalizeInlineQuestCard(threeOptionCard).card), true);
});

const threeOptionCard = {
    ...choiceCard,
    options: [...choiceCard.options, { id: 'c', label: 'C', text: '无法确定', feedback: '合外力为零有确定结论。' }],
};

function mountInDom(mod, card) {
    const dom = new JSDOM('<!doctype html><body><div id="host"></div></body>');
    const { document } = dom.window;
    const host = document.getElementById('host');
    host.innerHTML = mod.transformInlineQuestFences(`${FENCE}quest-card\n${JSON.stringify(card)}\n${FENCE}`);
    assert.equal(mod.mountInlineQuestCards(host), 1);
    const events = [];
    document.addEventListener(mod.INLINE_QUEST_DRAFT_EVENT, (e) => events.push({ kind: 'draft', ...e.detail }));
    document.addEventListener(mod.INLINE_QUEST_FSRS_EVENT, (e) => events.push({ kind: 'fsrs', ...e.detail }));
    const click = (selector) => {
        const el = host.querySelector(selector);
        assert.ok(el, `missing ${selector}`);
        el.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
    };
    return { host, events, click };
}

test('choice card: confidence first, hints after a try, one retry before the answer shows', async () => {
    const mod = await loadInline();
    const { host, events, click } = mountInDom(mod, threeOptionCard);
    const hintBtn = host.querySelector('[data-quest-action="hint"]');
    assert.ok([...host.querySelectorAll('.unistudy-quest-card__option')].every((b) => b.disabled));
    assert.equal(hintBtn.disabled, true);

    click('[data-option-id="b"]');
    assert.equal(events.length, 0, 'options are locked until confidence is chosen');

    click('[data-confidence="high"]');
    assert.ok([...host.querySelectorAll('.unistudy-quest-card__option')].every((b) => !b.disabled));
    assert.equal(hintBtn.disabled, true, 'hints stay locked before the first attempt');

    click('[data-option-id="b"]');
    assert.equal(events.length, 0, 'a first wrong pick does not finish the card');
    assert.equal(host.querySelector('.unistudy-quest-card__option.is-correct'), null, 'correct option stays hidden');
    assert.equal(hintBtn.disabled, false);

    click('[data-quest-action="hint"]');
    click('[data-option-id="a"]');
    const draft = events.find((e) => e.kind === 'draft');
    const fsrs = events.find((e) => e.kind === 'fsrs');
    assert.match(draft.text, /第一次选了 B/);
    assert.match(draft.text, /作答前我的把握：很有把握/);
    assert.equal(fsrs.card.rating, 2);
    assert.equal(fsrs.card.front, threeOptionCard.prompt);
    assert.match(fsrs.card.back, /A\. 为零/);
    assert.ok(host.querySelector('.unistudy-quest-card__option.is-correct'));
    assert.ok(host.querySelector('.unistudy-quest-card__calibration'));
});

test('two-option choice card has no retry and flags confident mistakes', async () => {
    const mod = await loadInline();
    const { host, events, click } = mountInDom(mod, choiceCard);
    click('[data-confidence="high"]');
    click('[data-option-id="b"]');
    const fsrs = events.find((e) => e.kind === 'fsrs');
    assert.equal(fsrs.card.rating, 1);
    assert.equal(host.querySelector('.unistudy-quest-card__calibration').dataset.tone, 'warning');
    assert.match(events.find((e) => e.kind === 'draft').text, /原本很有把握/);
});

test('recall card: reveal waits for confidence and hints cap the rating', async () => {
    const mod = await loadInline();
    const { host, events, click } = mountInDom(mod, { ...recallCard, socraticHints: ['想想叶绿体结构'] });
    assert.equal(host.querySelector('[data-quest-action="reveal"]').disabled, true);
    click('[data-confidence="mid"]');
    click('[data-quest-action="hint"]');
    click('[data-quest-action="reveal"]');
    assert.equal(host.querySelector('.unistudy-quest-card__answer').hidden, false);
    click('[data-rating="4"]');
    const fsrs = events.find((e) => e.kind === 'fsrs');
    assert.equal(fsrs.card.rating, 2);
    assert.equal(fsrs.card.confidence, 'mid');
    assert.match(host.querySelector('.unistudy-quest-card__feedback').textContent, /看过提示/);
    assert.equal(fsrs.card.conceptLabel, '', 'no tag from the model means no concept grouping');
});

test('a conceptLabel from the model travels with the FSRS event', async () => {
    const mod = await loadInline();
    const { events, click } = mountInDom(mod, { ...choiceCard, conceptLabel: '  合外力与加速度 ' });
    click('[data-confidence="high"]');
    click('[data-option-id="a"]');
    assert.equal(events.find((e) => e.kind === 'fsrs').card.conceptLabel, '合外力与加速度');
});

test('pretest helpers build one numbered result list across cards', async () => {
    const {
        buildPretestRequest, buildPretestLine, mergePretestDraft, PRETEST_DRAFT_HEADER, normalizeInlineQuestCard, allowsChoiceRetry,
    } = await loadInline();
    assert.match(buildPretestRequest(), /前测/);
    const choice = normalizeInlineQuestCard({ ...threeOptionCard, pretest: true, conceptLabel: '合外力' }).card;
    assert.equal(choice.pretest, true);
    assert.equal(allowsChoiceRetry(choice), false, 'pretest picks count on the first try');
    assert.equal(normalizeInlineQuestCard(choiceCard).card.pretest, false);

    const first = buildPretestLine(choice, { isCorrect: false, confidence: 'high' });
    assert.match(first, /合外力/);
    assert.match(first, /答错，作答前把握：很有把握/);
    const recall = normalizeInlineQuestCard({ ...recallCard, pretest: true }).card;
    const second = buildPretestLine(recall, { rating: 3, confidence: 'low' });
    assert.match(second, /记得/);

    let draft = mergePretestDraft('随便写的草稿', first);
    assert.ok(draft.startsWith(PRETEST_DRAFT_HEADER));
    draft = mergePretestDraft(draft, second);
    assert.match(draft, /\n1\. .*\n2\. /);
});

test('pretest cards emit result lines even for confident recalls', async () => {
    const mod = await loadInline();
    const { host, events, click } = mountInDom(mod, { ...recallCard, pretest: true });
    assert.match(host.querySelector('.unistudy-quest-card__badge').textContent, /前测/);
    click('[data-confidence="high"]');
    click('[data-quest-action="reveal"]');
    click('[data-rating="4"]');
    const draft = events.find((e) => e.kind === 'draft');
    assert.ok(draft, 'a confident pretest recall still reports a line');
    assert.match(draft.pretestLine, /秒杀/);
    assert.ok(events.find((e) => e.kind === 'fsrs'));

    const choice = mountInDom(mod, { ...threeOptionCard, pretest: true });
    choice.click('[data-confidence="low"]');
    choice.click('[data-option-id="b"]');
    const line = choice.events.find((e) => e.kind === 'draft');
    assert.match(line.pretestLine, /答错/);
    assert.equal(choice.events.find((e) => e.kind === 'fsrs').card.rating, 1);
});

test('variant practice: a miss reveals a button that asks for a same-concept variant', async () => {
    const mod = await loadInline();
    const request = mod.buildVariantRequest(mod.normalizeInlineQuestCard({ ...choiceCard, conceptLabel: '合外力' }).card, { wrongOptionText: '等于 g' });
    assert.match(request, /【变式练习】合外力/);
    assert.match(request, /我选了：等于 g/);
    assert.match(request, /换数字、换情境或换问法/);

    const { host, events, click } = mountInDom(mod, choiceCard);
    const variant = host.querySelector('[data-quest-action="variant"]');
    assert.equal(variant.hidden, true);
    click('[data-confidence="mid"]');
    click('[data-option-id="b"]');
    assert.equal(variant.hidden, false);
    click('[data-quest-action="variant"]');
    const draft = events.filter((e) => e.kind === 'draft').pop();
    assert.equal(draft.variant, true);
    assert.match(draft.text, /【变式练习】/);
    assert.equal(variant.disabled, true);

    const right = mountInDom(mod, choiceCard);
    right.click('[data-confidence="mid"]');
    right.click('[data-option-id="a"]');
    assert.equal(right.host.querySelector('[data-quest-action="variant"]').hidden, true, 'no variant after a correct answer');

    const recall = mountInDom(mod, recallCard);
    recall.click('[data-confidence="mid"]');
    recall.click('[data-quest-action="reveal"]');
    recall.click('[data-rating="1"]');
    assert.equal(recall.host.querySelector('[data-quest-action="variant"]').hidden, false);

    const pre = mountInDom(mod, { ...choiceCard, pretest: true });
    pre.click('[data-confidence="mid"]');
    pre.click('[data-option-id="b"]');
    assert.equal(pre.host.querySelector('[data-quest-action="variant"]').hidden, true, 'pretests teach afterwards, not by drilling');
});

test('keyboard focus follows the card flow instead of falling back to the page', async () => {
    const mod = await loadInline();
    const { host, click } = mountInDom(mod, threeOptionCard);
    const doc = host.ownerDocument;
    const press = (selector) => {
        host.querySelector(selector).focus();
        click(selector);
    };
    press('[data-confidence="mid"]');
    assert.equal(doc.activeElement, host.querySelector('[data-option-id="a"]'));
    press('[data-option-id="b"]');
    assert.equal(doc.activeElement.disabled, false);
    assert.ok(doc.activeElement.classList.contains('unistudy-quest-card__option'));
    press('[data-option-id="a"]');
    assert.ok(doc.activeElement.classList.contains('unistudy-quest-card__feedback'));
    assert.equal(doc.activeElement.getAttribute('aria-live'), 'polite');

    const recall = mountInDom(mod, recallCard);
    const rdoc = recall.host.ownerDocument;
    recall.host.querySelector('[data-confidence="low"]').focus();
    recall.click('[data-confidence="low"]');
    assert.equal(rdoc.activeElement, recall.host.querySelector('[data-quest-action="reveal"]'));
    rdoc.activeElement.focus();
    recall.click('[data-quest-action="reveal"]');
    assert.equal(rdoc.activeElement.dataset.questAction, 'rate');
    recall.click('[data-rating="1"]');
    assert.equal(rdoc.activeElement.dataset.questAction, 'variant', 'a miss offers variant practice next');
});

test('the card never steals focus from the composer', async () => {
    const mod = await loadInline();
    const { host, click } = mountInDom(mod, choiceCard);
    const doc = host.ownerDocument;
    const input = doc.createElement('textarea');
    doc.body.appendChild(input);
    input.focus();
    click('[data-confidence="high"]');
    assert.equal(doc.activeElement, input);
});

test('reviewCardId survives normalization and defaults to empty', async () => {
    const { normalizeInlineQuestCard } = await loadInline();
    const withId = normalizeInlineQuestCard({ type: 'active_recall', title: 't', front: 'Q', back: 'A', reviewCardId: ' seed_fsrs_a ' });
    assert.equal(withId.card.reviewCardId, 'seed_fsrs_a');
    const without = normalizeInlineQuestCard({ type: 'active_recall', title: 't', front: 'Q', back: 'A' });
    assert.equal(without.card.reviewCardId, '');
});

test('answer feedback shows Unico (thumbs up when right, thinking otherwise) with reduced-motion off', () => {
    const fs = require('fs');
    const path = require('path');
    const css = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'styles', 'chat.css'), 'utf8');
    assert.match(css, /\.unistudy-quest-card__feedback\[data-tone\]:not\(\[hidden\]\)::before \{[^}]*unico\/think\.webp/);
    assert.match(css, /\.unistudy-quest-card__feedback\[data-tone="success"\]:not\(\[hidden\]\)::before \{[^}]*unico\/right\.webp/);
    assert.match(css, /prefers-reduced-motion: reduce\)\s*\{\s*\.unistudy-quest-card__feedback\[data-tone\]:not\(\[hidden\]\),/);
    for (const scene of ['think', 'right']) {
        assert.ok(fs.existsSync(path.join(__dirname, '..', 'src', 'assets', 'illustrations', 'unico', `${scene}.webp`)));
    }
});
