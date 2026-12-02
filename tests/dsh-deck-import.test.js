const test = require('node:test');
const assert = require('assert/strict');

test('deckImport parses Anki TSV exports, RFC-4180 CSV decks, and Markdown Q/A files cleanly', async () => {
    const { parseFlashcardDeck } = await import('../src/modules/main/dsh/deckImport.mjs');

    // 1. Anki tab-separated export with directives & HTML tags
    const ankiTxt = [
        '#separator:tab',
        '#html:true',
        '圆锥体积公式是什么？\t<b>V = 1/3 π r² h</b><br>注意先将直径除以 2\t数学 圆锥',
        '一般过去时否定句结构？\tdidn&#39;t + 动词原形\t英语 过去时',
        '圆锥体积公式是什么？\t重复条目应自动跳过\t重复',
    ].join('\n');

    const ankiParsed = parseFlashcardDeck(ankiTxt, { fileName: 'midterm.txt', defaultSubject: '综合' });
    assert.equal(ankiParsed.format, 'anki-tsv');
    assert.equal(ankiParsed.cards.length, 2);
    assert.equal(ankiParsed.skippedRows, 1);
    assert.equal(ankiParsed.cards[0].front, '圆锥体积公式是什么？');
    assert.match(ankiParsed.cards[0].back, /V = 1\/3 π r² h/);
    assert.doesNotMatch(ankiParsed.cards[0].back, /<b>/);
    assert.deepEqual(ankiParsed.cards[0].tags, ['数学', '圆锥']);
    assert.equal(ankiParsed.cards[1].back, "didn't + 动词原形");

    // 2. CSV with header row, quoted commas, and explicit subject/concept columns
    const csv = [
        'Front,Back,Subject,Concept,Tags',
        '"凸透镜 u > 2f 成像特点？","倒立、缩小、实像，用于照相机","物理","凸透镜成像","光学 实像"',
        '"导数 f\'(x0)=0 一定是极值点吗？","不一定，还需检查左右导数是否变号","数学","极值判定","导数"',
    ].join('\n');

    const csvParsed = parseFlashcardDeck(csv, { fileName: 'science.csv' });
    assert.equal(csvParsed.format, 'csv');
    assert.equal(csvParsed.cards.length, 2);
    assert.equal(csvParsed.cards[0].subject, '物理');
    assert.equal(csvParsed.cards[0].conceptLabel, '凸透镜成像');
    assert.match(csvParsed.cards[0].back, /倒立、缩小、实像/);

    // 3. Markdown Q/A deck
    const md = [
        'Q: 鸡兔同笼假设法第一步是什么？',
        'A: 先假设全是鸡，算出脚数差再除以单只脚数差。',
        '',
        'Q: 泊松分布近似二项分布的条件？',
        'A: 当 n 较大且 p 较小时，λ = np。',
    ].join('\n');

    const mdParsed = parseFlashcardDeck(md, { fileName: 'notes.md', defaultSubject: '数学' });
    assert.equal(mdParsed.format, 'markdown');
    assert.equal(mdParsed.cards.length, 2);
    assert.equal(mdParsed.cards[0].subject, '数学');

    // 4. Mid-field unquoted quotation marks (e.g., 5" screen) and Anki Cloze cards
    const ankiEdge = [
        '#separator:tab',
        'A 5" screen diagonal is measured in?\tInches\tphysics',
        '{{c1::线粒体::细胞器}} 是细胞有氧呼吸的主要场所。\t\t生物',
        'Normal card after quote\tStill parsed cleanly\tgeneral',
    ].join('\n');

    const edgeParsed = parseFlashcardDeck(ankiEdge, { fileName: 'cloze.txt', defaultSubject: '综合' });
    assert.equal(edgeParsed.cards.length, 3);
    assert.equal(edgeParsed.cards[0].front, 'A 5" screen diagonal is measured in?');
    assert.equal(edgeParsed.cards[1].front, '[细胞器] 是细胞有氧呼吸的主要场所。');
    assert.equal(edgeParsed.cards[1].back, '线粒体');
    assert.equal(edgeParsed.cards[2].front, 'Normal card after quote');
});
