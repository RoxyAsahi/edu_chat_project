const path = require('path');
const { readZip } = require('./zipLite');

/**
 * Reads the words out of a PowerPoint file (.pptx): slide titles, body text,
 * tables and speaker notes, in the order the slides are shown. Only the slide
 * and notes XML is unpacked; pictures, video and fonts stay in the archive.
 * Old binary .ppt files are not handled here.
 */

const PPTX_MIME_TYPE = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';

const WANTED = /^ppt\/(?:presentation\.xml|_rels\/presentation\.xml\.rels|slides\/slide\d+\.xml|slides\/_rels\/slide\d+\.xml\.rels|notesSlides\/notesSlide\d+\.xml)$/;
const SKIPPED_PLACEHOLDERS = new Set(['sldNum', 'dt', 'ftr', 'hdr', 'sldImg']);
const TITLE_PLACEHOLDERS = new Set(['title', 'ctrTitle']);
const NAMED_ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

function decodeXml(text) {
    return String(text || '').replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (match, entity) => {
        if (entity[0] === '#') {
            const code = entity[1] === 'x' || entity[1] === 'X'
                ? parseInt(entity.slice(2), 16)
                : parseInt(entity.slice(1), 10);
            return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
        }
        return NAMED_ENTITIES[entity.toLowerCase()] ?? match;
    });
}

function attr(tag, name) {
    const match = new RegExp(`\\s${name}\\s*=\\s*"([^"]*)"`).exec(tag) || new RegExp(`\\s${name}\\s*=\\s*'([^']*)'`).exec(tag);
    return match ? decodeXml(match[1]) : '';
}

/** Lines of text in a piece of DrawingML, one per <a:p>. */
function paragraphsOf(xml) {
    const out = [];
    const paragraphRe = /<a:p\b[^>]*?(?:\/>|>([\s\S]*?)<\/a:p>)/g;
    let p;
    while ((p = paragraphRe.exec(xml))) {
        const inner = p[1] || '';
        let line = '';
        const tokenRe = /<a:t\b[^>]*>([\s\S]*?)<\/a:t>|<a:br\b[^>]*\/?>/g;
        let t;
        while ((t = tokenRe.exec(inner))) {
            line += t[1] !== undefined ? decodeXml(t[1]) : '\n';
        }
        const clean = line.replace(/[ \t ]+/g, ' ').replace(/ *\n */g, '\n').trim();
        if (clean) out.push(clean);
    }
    return out;
}

function tableRowsOf(xml) {
    const rows = [];
    const rowRe = /<a:tr\b[\s\S]*?<\/a:tr>/g;
    let r;
    while ((r = rowRe.exec(xml))) {
        const cells = [];
        const cellRe = /<a:tc\b[^>]*?(?:\/>|>([\s\S]*?)<\/a:tc>)/g;
        let c;
        while ((c = cellRe.exec(r[0]))) cells.push(paragraphsOf(c[1] || '').join(' '));
        if (cells.some(Boolean)) rows.push(cells.join(' | '));
    }
    return rows;
}

/** Title and body lines of one slide (or notes page), in document order. */
function readShapes(xml) {
    const titles = [];
    const body = [];
    const shapeRe = /<p:sp\b[\s\S]*?<\/p:sp>|<p:graphicFrame\b[\s\S]*?<\/p:graphicFrame>/g;
    let s;
    while ((s = shapeRe.exec(xml))) {
        const shape = s[0];
        if (shape.startsWith('<p:graphicFrame')) {
            body.push(...tableRowsOf(shape));
            continue;
        }
        const ph = /<p:ph\b[^>]*>/.exec(shape);
        const type = ph ? (attr(ph[0], 'type') || 'body') : '';
        if (SKIPPED_PLACEHOLDERS.has(type)) continue;
        const lines = paragraphsOf(shape);
        if (TITLE_PLACEHOLDERS.has(type)) titles.push(...lines);
        else body.push(...lines);
    }
    return { title: titles.join(' ').replace(/\s+/g, ' ').trim(), body };
}

function readRelationships(xml) {
    const rels = new Map();
    const relRe = /<Relationship\b[^>]*>/g;
    let m;
    while ((m = relRe.exec(String(xml || '')))) {
        const id = attr(m[0], 'Id');
        if (id) rels.set(id, { type: attr(m[0], 'Type'), target: attr(m[0], 'Target'), external: attr(m[0], 'TargetMode') === 'External' });
    }
    return rels;
}

function resolvePart(fromDir, target) {
    if (!target) return '';
    const joined = target.startsWith('/') ? target.slice(1) : path.posix.join(fromDir, target);
    return path.posix.normalize(joined);
}

function slideNumberOf(name) {
    return Number((/slide(\d+)\.xml$/.exec(name) || [])[1]) || 0;
}

/** Slide parts in show order; falls back to slide1, slide2 ... if the index is missing. */
function slideOrder(files) {
    const presentation = files.get('ppt/presentation.xml')?.toString('utf8') || '';
    const rels = readRelationships(files.get('ppt/_rels/presentation.xml.rels')?.toString('utf8'));
    const ordered = [];
    const idRe = /<p:sldId\b[^>]*>/g;
    let m;
    while ((m = idRe.exec(presentation))) {
        const rel = rels.get(attr(m[0], 'r:id'));
        if (!rel || rel.external) continue;
        const part = resolvePart('ppt', rel.target);
        if (files.has(part) && !ordered.includes(part)) ordered.push(part);
    }
    if (ordered.length) return ordered;
    return [...files.keys()]
        .filter((name) => /^ppt\/slides\/slide\d+\.xml$/.test(name))
        .sort((a, b) => slideNumberOf(a) - slideNumberOf(b));
}

function notesFor(files, slidePart) {
    const relsName = slidePart.replace(/^ppt\/slides\//, 'ppt/slides/_rels/') + '.rels';
    const rels = readRelationships(files.get(relsName)?.toString('utf8'));
    for (const rel of rels.values()) {
        if (rel.external || !/\/notesSlide$/.test(rel.type)) continue;
        const xml = files.get(resolvePart('ppt/slides', rel.target))?.toString('utf8');
        if (xml) return readShapes(xml).body;
    }
    return [];
}

/**
 * @param {Buffer} buffer the .pptx file
 * @returns {{slides: {number: number, title: string, lines: string[], notes: string[], hidden: boolean}[]}}
 */
function parsePptx(buffer) {
    const files = readZip(buffer, { only: (name) => WANTED.test(name) });
    if (!files.has('ppt/presentation.xml') && ![...files.keys()].some((n) => n.startsWith('ppt/slides/'))) {
        const error = new Error('这不是 PowerPoint 文件（.pptx）。');
        error.code = 'EPPTX';
        throw error;
    }
    const slides = slideOrder(files).map((part, index) => {
        const xml = files.get(part).toString('utf8');
        const { title, body } = readShapes(xml);
        const sld = /<p:sld\b[^>]*>/.exec(xml);
        return {
            number: index + 1,
            title,
            lines: body,
            notes: notesFor(files, part),
            hidden: Boolean(sld && attr(sld[0], 'show') === '0'),
        };
    });
    return { slides };
}

function slideHeading(slide) {
    return slide.title ? `第 ${slide.number} 页：${slide.title}` : `第 ${slide.number} 页`;
}

function hasWords(slide) {
    return Boolean(slide.title || slide.lines.length || slide.notes.length);
}

/** Plain text for a chat attachment: one block per slide, notes marked. */
function pptxSlidesToText(slides = []) {
    return slides
        .filter(hasWords)
        .map((slide) => [
            slideHeading(slide),
            ...slide.lines,
            ...slide.notes.map((note) => `讲者备注：${note}`),
        ].join('\n'))
        .join('\n\n')
        .trim();
}

/**
 * Paragraphs for the topic source library, in the same shape as a Word file
 * (each paragraph's section is its slide), so chunking, citations and the
 * reader treat slides like headed sections.
 */
function pptxSlidesToParagraphs(slides = []) {
    const paragraphs = [];
    let index = 1;
    for (const slide of slides) {
        if (!hasWords(slide)) continue;
        const sectionTitle = slideHeading(slide);
        const lines = [...slide.lines, ...slide.notes.map((note) => `讲者备注：${note}`)];
        if (!lines.length) lines.push(slide.title);
        for (const text of lines) paragraphs.push({ index: index++, sectionTitle, slideNumber: slide.number, text });
    }
    return paragraphs;
}

module.exports = {
    PPTX_MIME_TYPE,
    parsePptx,
    pptxSlidesToText,
    pptxSlidesToParagraphs,
    paragraphsOf,
    decodeXml,
};
