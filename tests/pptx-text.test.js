const test = require('node:test');
const assert = require('assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');

const { createZip } = require('../src/modules/main/utils/zipLite');
const { parsePptx, pptxSlidesToText, pptxSlidesToParagraphs, PPTX_MIME_TYPE } = require('../src/modules/main/utils/pptxText');

// Reading words out of .pptx files: slide order, titles, tables, notes.

const NS = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

const run = (text) => `<a:r><a:rPr lang="zh-CN"/><a:t>${text}</a:t></a:r>`;
const para = (...runs) => `<a:p><a:pPr lvl="0"/>${runs.join('')}</a:p>`;
const shape = (phType, ...paras) => `<p:sp><p:nvSpPr><p:cNvPr id="2" name="s"/><p:cNvSpPr/><p:nvPr>${phType === null ? '' : `<p:ph${phType ? ` type="${phType}"` : ' idx="1"'}/>`}</p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/>${paras.join('')}</p:txBody></p:sp>`;
const slide = (inner, attrs = '') => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:sld ${NS}${attrs}><p:cSld><p:spTree>${inner}</p:spTree></p:cSld></p:sld>`;
const notes = (text) => `<?xml version="1.0"?><p:notes ${NS}><p:cSld><p:spTree>${shape('sldImg')}${shape('body', para(run(text)))}${shape('sldNum', para(run('3')))}</p:spTree></p:cSld></p:notes>`;
const table = (rows) => `<p:graphicFrame><p:nvGraphicFramePr/><a:graphic><a:graphicData><a:tbl>${rows.map((cells) => `<a:tr h="1">${cells.map((c) => `<a:tc><a:txBody>${para(run(c))}</a:txBody></a:tc>`).join('')}</a:tr>`).join('')}</a:tbl></a:graphicData></a:graphic></p:graphicFrame>`;

function buildDeck({ withIndex = true } = {}) {
    const entries = [
        { name: '[Content_Types].xml', data: '<Types/>' },
        { name: 'ppt/media/image1.png', data: Buffer.alloc(64, 1) },
        // slide1 is shown second, slide2 first
        { name: 'ppt/slides/slide1.xml', data: slide(
            shape('title', para(run('牛顿第二定律'))) +
            shape('', para(run('F = m &amp; a')), para(run('加速度与合力成正比'), '<a:br/>', run('与质量成反比')), '<a:p/>') +
            table([['物理量', '单位'], ['力', 'N']]) +
            shape('sldNum', para(run('2'))),
        ) },
        { name: 'ppt/slides/_rels/slide1.xml.rels', data: `<Relationships><Relationship Id="rId2" Type="${REL}/notesSlide" Target="../notesSlides/notesSlide1.xml"/></Relationships>` },
        { name: 'ppt/notesSlides/notesSlide1.xml', data: notes('先让学生猜 &lt;结论&gt; 再推导') },
        { name: 'ppt/slides/slide2.xml', data: slide(shape('ctrTitle', para(run('第三章'), run(' 力与运动'))) + shape('subTitle', para(run('高一物理')))) },
        { name: 'ppt/slides/slide3.xml', data: slide(shape(null, para(run('备用页'))), ' show="0"') },
        { name: 'ppt/slides/slide4.xml', data: slide('') },
    ];
    if (withIndex) {
        entries.push(
            { name: 'ppt/presentation.xml', data: `<p:presentation ${NS}><p:sldIdLst><p:sldId id="256" r:id="rId7"/><p:sldId id="257" r:id="rId6"/><p:sldId id="258" r:id="rId8"/><p:sldId id="259" r:id="rId9"/></p:sldIdLst></p:presentation>` },
            { name: 'ppt/_rels/presentation.xml.rels', data: `<Relationships><Relationship Id="rId6" Type="${REL}/slide" Target="slides/slide1.xml"/><Relationship Target="/ppt/slides/slide2.xml" Type="${REL}/slide" Id="rId7"/><Relationship Id="rId8" Type="${REL}/slide" Target="slides/slide3.xml"/><Relationship Id="rId9" Type="${REL}/slide" Target="slides/slide4.xml"/></Relationships>` },
        );
    }
    return createZip(entries);
}

test('pptx: slides come in show order with titles, bullets, tables and notes', () => {
    const { slides } = parsePptx(buildDeck());
    assert.equal(slides.length, 4);
    assert.deepEqual(slides.map((s) => s.title), ['第三章 力与运动', '牛顿第二定律', '', '']);
    assert.deepEqual(slides[0].lines, ['高一物理']);
    assert.deepEqual(slides[1].lines, ['F = m & a', '加速度与合力成正比\n与质量成反比', '物理量 | 单位', '力 | N']);
    assert.deepEqual(slides[1].notes, ['先让学生猜 <结论> 再推导']);
    assert.equal(slides[2].hidden, true);
    assert.deepEqual(slides[2].lines, ['备用页']);
    assert.equal(slides[0].hidden, false);
});

test('pptx: without the slide index, slides go by number', () => {
    const { slides } = parsePptx(buildDeck({ withIndex: false }));
    assert.equal(slides[0].title, '牛顿第二定律');
    assert.equal(slides[1].title, '第三章 力与运动');
});

test('pptx: text for a chat attachment marks pages and notes, skips empty slides', () => {
    const text = pptxSlidesToText(parsePptx(buildDeck()).slides);
    assert.match(text, /^第 1 页：第三章 力与运动\n高一物理/);
    assert.match(text, /第 2 页：牛顿第二定律\nF = m & a/);
    assert.match(text, /讲者备注：先让学生猜 <结论> 再推导/);
    assert.match(text, /第 3 页\n备用页/);
    assert.doesNotMatch(text, /第 4 页/);
    assert.doesNotMatch(text, /sldNum|<a:/);
});

test('pptx: paragraphs for the source library carry the slide as their section', () => {
    const paragraphs = pptxSlidesToParagraphs(parsePptx(buildDeck()).slides);
    assert.equal(paragraphs[0].sectionTitle, '第 1 页：第三章 力与运动');
    assert.ok(paragraphs.every((p, i) => p.index === i + 1));
    assert.ok(paragraphs.some((p) => p.slideNumber === 2 && p.text === '讲者备注：先让学生猜 <结论> 再推导'));
});

test('pptx: a zip that is not a presentation is refused', () => {
    assert.throws(() => parsePptx(createZip([{ name: 'word/document.xml', data: '<w/>' }])), /不是 PowerPoint/);
    assert.throws(() => parsePptx(Buffer.from('plain text, not a zip file')), { code: 'EZIP' });
});

test('pptx: a topic source and a chat attachment both get the slide text', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'unistudy-pptx-'));
    const file = path.join(dir, '第三章.pptx');
    await fs.writeFile(file, buildDeck());

    const { parseKnowledgeBaseDocument, inferMimeType } = require('../src/modules/main/knowledge-base/parserAdapter');
    assert.equal(inferMimeType({ name: '第三章.pptx' }), PPTX_MIME_TYPE);
    const parsed = await parseKnowledgeBaseDocument({ name: '第三章.pptx', storedPath: file });
    assert.equal(parsed.contentType, 'docx-text');
    assert.equal(parsed.structure.format, 'pptx');
    assert.match(parsed.text, /加速度与合力成正比/);

    const { chunkText } = require('../src/modules/main/knowledge-base/chunking');
    const chunks = chunkText(parsed.text, { contentType: parsed.contentType, structure: parsed.structure });
    assert.ok(chunks.length >= 1);
    const all = chunks.map((c) => c.text || c.content || '').join('\n');
    assert.match(all, /第 1 页：第三章 力与运动\n高一物理/);
    assert.match(all, /第 2 页：牛顿第二定律\nF = m & a/);
    assert.equal(chunks[0].pageNumber ?? chunks[0].metadata?.pageNumber, 1);

    const fileManager = require('../src/modules/main/fileManager');
    const attachment = await fileManager.getTextContent(file, PPTX_MIME_TYPE);
    assert.match(attachment.text, /第 2 页：牛顿第二定律/);

    const empty = path.join(dir, '空白.pptx');
    await fs.writeFile(empty, createZip([{ name: 'ppt/slides/slide1.xml', data: slide('') }]));
    await assert.rejects(() => parseKnowledgeBaseDocument({ name: '空白.pptx', storedPath: empty }), /没有读得出的文字/);
});
