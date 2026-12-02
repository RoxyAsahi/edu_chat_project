/**
 * Open flashcard deck importer (Anki TSV/TXT, RFC-4180 CSV, and Markdown Q/A decks)
 * into UniStudy's unified FSRS-6 review queue.
 *
 * Pure parser: no I/O, zero dependencies, strips unsafe HTML tags cleanly so
 * community study decks (Gaokao, CET-4/6, AP, GRE, competition decks) enter
 * FSRS-6 scheduling & AI variant problem practice safely.
 */

const MAX_CARDS_DEFAULT = 500;
const MAX_FIELD_LEN = 1200;

function stripDeckHtml(raw = '') {
    return String(raw ?? '')
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<\/(?:p|div|li|tr)>/gi, '\n')
        .replace(/<script[\s\S]*?<\/script>/gi, '')
        .replace(/<style[\s\S]*?<\/style>/gi, '')
        .replace(/<[^>]+>/g, '')
        .replace(/&nbsp;/gi, ' ')
        .replace(/&amp;/gi, '&')
        .replace(/&lt;/gi, '<')
        .replace(/&gt;/gi, '>')
        .replace(/&quot;/gi, '"')
        .replace(/&#39;/gi, "'")
        .replace(/[ \t]+\n/g, '\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
}

function clipField(text = '', max = MAX_FIELD_LEN) {
    const clean = stripDeckHtml(text);
    return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

/**
 * RFC-4180 compliant delimiter-separated parser supporting quoted fields & newlines.
 */
function parseDelimitedRows(text = '', delimiter = ',') {
    const rows = [];
    let row = [];
    let field = '';
    let inQuotes = false;

    for (let i = 0; i < text.length; i += 1) {
        const ch = text[i];
        if (inQuotes) {
            if (ch === '"') {
                if (text[i + 1] === '"') {
                    field += '"';
                    i += 1;
                } else {
                    inQuotes = false;
                }
            } else {
                field += ch;
            }
            continue;
        }
        if (ch === '"' && field.length === 0) {
            inQuotes = true;
            continue;
        }
        if (ch === delimiter) {
            row.push(field);
            field = '';
            continue;
        }
        if (ch === '\r') {
            if (text[i + 1] === '\n') i += 1;
            row.push(field);
            rows.push(row);
            row = [];
            field = '';
            continue;
        }
        if (ch === '\n') {
            row.push(field);
            rows.push(row);
            row = [];
            field = '';
            continue;
        }
        field += ch;
    }

    if (field.length > 0 || row.length > 0) {
        row.push(field);
        rows.push(row);
    }
    return rows.filter((r) => r.some((cell) => String(cell || '').trim().length > 0));
}

const ANKI_CLOZE_RE = /\{\{c\d+::([^:}]+)(?:::([^}]+))?\}\}/gi;

function expandAnkiCloze(frontText = '', backText = '') {
    if (!ANKI_CLOZE_RE.test(frontText)) {
        ANKI_CLOZE_RE.lastIndex = 0;
        return { front: frontText, back: backText };
    }
    ANKI_CLOZE_RE.lastIndex = 0;
    const answers = [];
    const maskedFront = frontText.replace(ANKI_CLOZE_RE, (_match, answer, hint) => {
        const cleanAnswer = String(answer || '').trim();
        if (cleanAnswer) answers.push(cleanAnswer);
        const cleanHint = String(hint || '').trim();
        return cleanHint ? `[${cleanHint}]` : '[___]';
    });
    const combinedBack = [answers.join('；'), backText].filter(Boolean).join('\n');
    return { front: maskedFront, back: combinedBack };
}

function resolveSeparatorDirective(line = '') {
    const match = line.match(/^#separator\s*:\s*(.+)$/i);
    if (!match) return null;
    const token = match[1].trim().toLowerCase();
    if (token === 'tab' || token === '\\t') return '\t';
    if (token === 'comma' || token === ',') return ',';
    if (token === 'semicolon' || token === ';') return ';';
    if (token === 'pipe' || token === '|') return '|';
    return null;
}

function parseMarkdownQaDeck(text = '', defaultSubject = '综合') {
    const cards = [];
    const normalized = String(text || '').replace(/\r\n?/g, '\n');

    // Pattern A: `Q: ...` / `A: ...` blocks (or `问：...` / `答：...`)
    const qaBlocks = normalized.split(/\n{2,}/);
    for (const block of qaBlocks) {
        const qaMatch = block.match(/^(?:Q|问)\s*[:：]\s*([\s\S]+?)\n(?:A|答)\s*[:：]\s*([\s\S]+)$/i);
        if (qaMatch) {
            const front = clipField(qaMatch[1]);
            const back = clipField(qaMatch[2]);
            if (front && back) {
                cards.push({ front, back, subject: defaultSubject, conceptLabel: front.slice(0, 28), tags: [] });
            }
        }
    }
    if (cards.length > 0) return cards;

    // Pattern B: `## Question\nAnswer` sections
    const sections = normalized.split(/^##\s+/m).slice(1);
    for (const section of sections) {
        const idx = section.indexOf('\n');
        if (idx === -1) continue;
        const front = clipField(section.slice(0, idx));
        const back = clipField(section.slice(idx + 1));
        if (front && back) {
            cards.push({ front, back, subject: defaultSubject, conceptLabel: front.slice(0, 28), tags: [] });
        }
    }
    return cards;
}

function detectHeaderColumnMap(firstRow = []) {
    const normalized = firstRow.map((cell) => String(cell || '').trim().toLowerCase());
    const find = (names) => normalized.findIndex((c) => names.includes(c));
    const frontIdx = find(['front', 'question', 'prompt', 'term', '正面', '问题', '题干', '词条']);
    const backIdx = find(['back', 'answer', 'explanation', 'definition', '背面', '答案', '解析', '释义']);
    if (frontIdx === -1 || backIdx === -1) return null;
    return {
        frontIdx,
        backIdx,
        subjectIdx: find(['subject', 'deck', '学科', '科目', '课程']),
        conceptIdx: find(['concept', 'conceptlabel', 'topic', '知识点', '考点']),
        tagsIdx: find(['tags', 'tag', '标签']),
    };
}

/**
 * Parse raw deck text from Anki TXT/TSV, CSV, or Markdown Q/A into normalized card descriptors.
 */
export function parseFlashcardDeck(rawText = '', {
    fileName = '',
    defaultSubject = '综合',
    maxCards = MAX_CARDS_DEFAULT,
} = {}) {
    const cleanSource = String(rawText || '').replace(/^\uFEFF/, '');
    if (!cleanSource.trim()) {
        return { format: 'empty', cards: [], skippedRows: 0 };
    }

    const ext = String(fileName || '').toLowerCase().split('.').pop();
    const fallbackSubject = String(defaultSubject || '').trim() || '综合';

    // Handle Markdown Q/A decks explicitly
    if (ext === 'md' || ext === 'markdown') {
        const mdCards = parseMarkdownQaDeck(cleanSource, fallbackSubject).slice(0, maxCards);
        return { format: 'markdown', cards: mdCards, skippedRows: 0 };
    }

    // Parse Anki header directives (`#separator:tab`, `#html:true`, `#tags column:3`)
    const rawLines = cleanSource.replace(/\r\n?/g, '\n').split('\n');
    let directiveSep = null;
    let bodyStartLine = 0;
    while (bodyStartLine < rawLines.length && rawLines[bodyStartLine].trim().startsWith('#')) {
        const sep = resolveSeparatorDirective(rawLines[bodyStartLine].trim());
        if (sep) directiveSep = sep;
        bodyStartLine += 1;
    }
    const bodyText = rawLines.slice(bodyStartLine).join('\n').trim();
    if (!bodyText) {
        return { format: 'anki-tsv', cards: [], skippedRows: 0 };
    }

    // Choose delimiter: explicit directive > file extension > content heuristic
    const sampleLine = bodyText.split('\n')[0] || '';
    const delimiter = directiveSep
        || (ext === 'tsv' ? '\t' : (ext === 'csv' ? ',' : (sampleLine.includes('\t') ? '\t' : ',')));
    const format = delimiter === '\t' ? 'anki-tsv' : 'csv';

    const rows = parseDelimitedRows(bodyText, delimiter);
    if (!rows.length) {
        return { format, cards: [], skippedRows: 0 };
    }

    const headerMap = detectHeaderColumnMap(rows[0]);
    const dataRows = headerMap ? rows.slice(1) : rows;
    const colMap = headerMap || {
        frontIdx: 0,
        backIdx: 1,
        tagsIdx: 2,
        subjectIdx: 3,
        conceptIdx: 4,
    };

    const cards = [];
    const seenFronts = new Set();
    let skippedRows = 0;

    for (const row of dataRows) {
        if (cards.length >= maxCards) break;
        const rawFront = clipField(row[colMap.frontIdx] || '');
        const rawBack = clipField(row[colMap.backIdx] || '');
        const { front, back } = expandAnkiCloze(rawFront, rawBack);
        if (!front || !back) {
            skippedRows += 1;
            continue;
        }
        const dedupKey = front.toLowerCase();
        if (seenFronts.has(dedupKey)) {
            skippedRows += 1;
            continue;
        }
        seenFronts.add(dedupKey);

        const rawTags = colMap.tagsIdx >= 0 ? String(row[colMap.tagsIdx] || '') : '';
        const tags = rawTags
            .split(/[\s,，;；]+/)
            .map((t) => t.trim())
            .filter(Boolean)
            .slice(0, 8);
        const subject = (colMap.subjectIdx >= 0 && String(row[colMap.subjectIdx] || '').trim())
            ? clipField(row[colMap.subjectIdx], 32)
            : fallbackSubject;
        const conceptLabel = (colMap.conceptIdx >= 0 && String(row[colMap.conceptIdx] || '').trim())
            ? clipField(row[colMap.conceptIdx], 40)
            : (tags[0] || front.slice(0, 28));

        cards.push({
            front,
            back,
            subject,
            conceptLabel,
            tags,
        });
    }

    return { format, cards, skippedRows };
}
