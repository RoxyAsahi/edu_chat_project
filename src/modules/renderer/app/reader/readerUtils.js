function toFiniteNumber(value) {
    const normalized = Number(value);
    return Number.isFinite(normalized) && normalized !== 0
        ? normalized
        : null;
}

function createInitialReaderState() {
    return {
        documentId: null,
        documentName: '',
        contentType: null,
        status: 'idle',
        isIndexed: false,
        view: null,
        imagePreviewUrl: null,
        activePageNumber: null,
        activeParagraphIndex: null,
        activeSectionTitle: null,
        pendingSelection: null,
        guideStatus: 'idle',
        guideMarkdown: '',
        guideGeneratedAt: null,
        guideError: null,
    };
}

function isReaderSupportedDocument(documentItem = {}) {
    const contentType = String(documentItem.contentType || '').trim();
    if (['pdf-text', 'docx-text', 'plain', 'markdown', 'html'].includes(contentType)) {
        return true;
    }

    const mimeType = String(documentItem.mimeType || '').trim().toLowerCase();
    if (mimeType.startsWith('text/')) {
        return true;
    }

    if (mimeType === 'application/pdf'
        || mimeType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
        || mimeType === 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
        || mimeType === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        || mimeType === 'application/vnd.ms-excel'
        || mimeType === 'application/x-subrip'
        || mimeType === 'text/vtt'
        || mimeType === 'application/xml') {
        return true;
    }

    const name = String(documentItem.name || '').trim().toLowerCase();
    return /\.(md|markdown|txt|html|htm|pdf|docx|pptx|xlsx|xls|srt|vtt)$/i.test(name);
}

/**
 * Determine whether a reader document supports native visual rendering via
 * bundled ZCode-aligned pure-JS viewers (`pptx` | `docx` | `pdf` | `xlsx`).
 */
function detectVisualOfficeKind(doc = {}) {
    const name = String(doc?.documentName || doc?.name || '').trim().toLowerCase();
    const mime = String(doc?.mimeType || '').trim().toLowerCase();
    const viewFormat = String(doc?.view?.format || '').trim().toLowerCase();
    const viewType = String(doc?.view?.type || '').trim().toLowerCase();

    if (
        viewFormat === 'pptx'
        || mime === 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
        || name.endsWith('.pptx')
    ) {
        return 'pptx';
    }
    if (
        viewFormat === 'xlsx'
        || mime === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        || mime === 'application/vnd.ms-excel'
        || name.endsWith('.xlsx')
        || name.endsWith('.xls')
    ) {
        return 'xlsx';
    }
    if (
        viewType === 'pdf'
        || mime === 'application/pdf'
        || name.endsWith('.pdf')
    ) {
        return 'pdf';
    }
    if (
        mime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
        || name.endsWith('.docx')
    ) {
        return 'docx';
    }
    return null;
}

function getReaderLocatorLabel(ref = {}) {
    if (ref.pageNumber !== null && ref.pageNumber !== undefined && Number.isFinite(Number(ref.pageNumber))) {
        return `第 ${Number(ref.pageNumber)} 页`;
    }
    if (ref.paragraphIndex !== null && ref.paragraphIndex !== undefined && Number.isFinite(Number(ref.paragraphIndex))) {
        return `第 ${Number(ref.paragraphIndex)} 段`;
    }
    if (ref.sectionTitle) {
        return String(ref.sectionTitle);
    }
    return '未定位';
}

function resolveReaderInitialLocation({ locator = {}, view = {} } = {}) {
    const pages = Array.isArray(view.pages) ? view.pages : [];
    const paragraphs = Array.isArray(view.paragraphs) ? view.paragraphs : [];
    const firstPage = pages[0] || null;
    const firstPageParagraph = Array.isArray(firstPage?.paragraphs) ? firstPage.paragraphs[0] : null;
    const firstParagraph = paragraphs[0] || firstPageParagraph || null;
    const hasExplicitLocation = Boolean(
        toFiniteNumber(locator.pageNumber)
        || toFiniteNumber(locator.paragraphIndex)
        || locator.sectionTitle
    );

    return {
        activePageNumber: toFiniteNumber(locator.pageNumber) ?? toFiniteNumber(firstPage?.pageNumber),
        activeParagraphIndex: toFiniteNumber(locator.paragraphIndex) ?? toFiniteNumber(firstParagraph?.index),
        activeSectionTitle: locator.sectionTitle || firstParagraph?.sectionTitle || null,
        preferredTab: locator.preferTab === 'content' || hasExplicitLocation
            ? 'content'
            : 'guide',
    };
}

function shouldRefreshReaderGuide(current = {}, options = {}) {
    if (options.forceRefresh === true) {
        return true;
    }
    if (!current?.success) {
        return true;
    }
    return !current.guideMarkdown && !['processing', 'pending'].includes(current.guideStatus);
}

function buildReaderSelectionPayload(readerState = {}, selection = {}) {
    const selectionText = String(selection.selectionText || '').replace(/\s+/g, ' ').trim();
    if (!selectionText || !readerState.documentId) {
        return null;
    }

    return {
        documentId: readerState.documentId,
        documentName: readerState.documentName,
        contentType: readerState.contentType,
        selectionText,
        snippet: selectionText.slice(0, 180),
        pageNumber: toFiniteNumber(selection.pageNumber),
        paragraphIndex: toFiniteNumber(selection.paragraphIndex),
        sectionTitle: selection.sectionTitle || null,
    };
}

function getReaderNavigationTarget(readerState = {}, step = 1) {
    if (!readerState.documentId || !readerState.view) {
        return null;
    }

    if (readerState.view.type === 'pdf') {
        const pages = Array.isArray(readerState.view.pages) ? readerState.view.pages : [];
        if (pages.length === 0) {
            return null;
        }

        const currentIndex = Math.max(0, pages.findIndex((page) => Number(page.pageNumber) === Number(readerState.activePageNumber)));
        const nextIndex = Math.min(Math.max(currentIndex + step, 0), Math.max(pages.length - 1, 0));
        const nextPage = pages[nextIndex] || null;
        if (!nextPage) {
            return null;
        }

        return {
            pageNumber: toFiniteNumber(nextPage.pageNumber),
            paragraphIndex: toFiniteNumber(nextPage.paragraphs?.[0]?.index) ?? toFiniteNumber(readerState.activeParagraphIndex),
            sectionTitle: readerState.activeSectionTitle || null,
        };
    }

    const paragraphs = Array.isArray(readerState.view.paragraphs) ? readerState.view.paragraphs : [];
    if (paragraphs.length === 0) {
        return null;
    }

    const currentIndex = Math.max(0, paragraphs.findIndex((paragraph) => Number(paragraph.index) === Number(readerState.activeParagraphIndex)));
    const nextIndex = Math.min(Math.max(currentIndex + step, 0), Math.max(paragraphs.length - 1, 0));
    const nextParagraph = paragraphs[nextIndex] || null;
    if (!nextParagraph) {
        return null;
    }

    return {
        pageNumber: null,
        paragraphIndex: toFiniteNumber(nextParagraph.index),
        sectionTitle: nextParagraph.sectionTitle || null,
    };
}

const SOURCE_GUIDE_STOPWORDS = new Set([
    '我们', '你们', '他们', '这个', '那个', '这些', '那些', '可以', '需要', '进行', '通过', '以及',
    '因为', '所以', '如果', '但是', '虽然', '或者', '已经', '一个', '一些', '主要', '相关', '内容',
    '部分', '问题', '方法', '学习', '分析', '说明', '如下', '其中', '对于', '关于', '使用', '应该',
    '时候', '就是', '不是', '还有', '怎么', '为什么', '什么', '今天', '大家', '同学', '这里', '那样',
    'unico', '小研', '导师', '导师主讲', '学习搭子', '搭子', '主讲', '播客', '导学', '开场', '欢迎收听',
    'the', 'and', 'for', 'with', 'that', 'this', 'from', 'are', 'was', 'were', 'have', 'has', 'not',
]);

const SOURCE_GUIDE_GLUE_RE = /(就必须|的时候|是什么|为什么|是不是|一定要|其实是|就可以|会发生|怎么样|收听)/;

function extractHighlightedGuideTerms(rawText = '') {
    const picked = [];
    const pushClean = (raw) => {
        const clean = String(raw || '').replace(/[*`#「」『』《》【】]/g, '').trim();
        if (clean.length < 2 || clean.length > 14) return;
        const lower = clean.toLowerCase();
        if (SOURCE_GUIDE_STOPWORDS.has(lower) || SOURCE_GUIDE_GLUE_RE.test(clean)) return;
        if (/^(unico|小研|导师|学习搭子)/i.test(clean)) return;
        picked.push(clean);
    };
    for (const m of String(rawText || '').matchAll(/[「『【]([^「」『』【】\n]{2,14})[」』】]/g)) {
        pushClean(m[1]);
    }
    for (const m of String(rawText || '').matchAll(/\*\*([^*#\n]{2,14})\*\*/g)) {
        if (!/[:：（）()]/.test(m[1])) pushClean(m[1]);
    }
    return picked;
}

function flattenReaderParagraphs(view = {}) {
    if (!view || typeof view !== 'object') return [];
    if (view.type === 'pdf' && Array.isArray(view.pages)) {
        const list = [];
        view.pages.forEach((page) => {
            const pageNum = toFiniteNumber(page?.pageNumber);
            (Array.isArray(page?.paragraphs) ? page.paragraphs : []).forEach((p) => {
                list.push({
                    pageNumber: pageNum,
                    paragraphIndex: toFiniteNumber(p?.index),
                    sectionTitle: p?.sectionTitle || (pageNum ? `第 ${pageNum} 页` : null),
                    text: String(p?.text || '').trim(),
                });
            });
        });
        return list;
    }
    return (Array.isArray(view.paragraphs) ? view.paragraphs : []).map((p) => ({
        pageNumber: null,
        paragraphIndex: toFiniteNumber(p?.index),
        sectionTitle: p?.sectionTitle || null,
        text: String(p?.text || '').trim(),
    }));
}

function buildInstantSourceGuide(readerState = {}) {
    const docName = String(readerState?.documentName || '当前资料').replace(/\.[a-z0-9]{1,6}$/i, '').trim() || '当前资料';
    const items = flattenReaderParagraphs(readerState?.view || {});
    const fullText = items.map((p) => p.text).filter(Boolean).join('\n');
    const cleanText = fullText.replace(/[#>*`_\-[\]()]/g, ' ').replace(/\s+/g, ' ').trim();
    const totalChars = cleanText.length;
    const readingMinutes = Math.max(1, Math.round(totalChars / 380));
    const pageCount = readerState?.view?.type === 'pdf' && Array.isArray(readerState?.view?.pages)
        ? readerState.view.pages.length
        : 0;

    // 1) Clickable outline items (from markdown headings, DOCX sectionTitles, or PDF pages)
    const outline = [];
    const seenOutline = new Set();
    items.forEach((item) => {
        if (outline.length >= 7) return;
        const mdHeading = item.text.match(/^#{1,3}\s+(.{2,42})/m);
        const label = String(mdHeading?.[1] || item.sectionTitle || '').replace(/[*`#]/g, '').trim();
        if (!label || label === '正文' || seenOutline.has(label)) return;
        seenOutline.add(label);
        outline.push({
            label: label.length > 26 ? `${label.slice(0, 25)}…` : label,
            pageNumber: item.pageNumber,
            paragraphIndex: item.paragraphIndex,
            sectionTitle: item.sectionTitle,
        });
    });
    if (outline.length === 0 && items.length > 0) {
        const stride = Math.max(1, Math.floor(items.length / 4));
        for (let i = 0; i < items.length && outline.length < 4; i += stride) {
            const p = items[i];
            const snippet = p.text.replace(/^#+\s*/, '').slice(0, 22).trim();
            if (!snippet) continue;
            outline.push({
                label: p.pageNumber ? `第 ${p.pageNumber} 页 · ${snippet}` : `第 ${p.paragraphIndex || i + 1} 段 · ${snippet}`,
                pageNumber: p.pageNumber,
                paragraphIndex: p.paragraphIndex || i + 1,
                sectionTitle: p.sectionTitle,
            });
        }
    }

    // 2) Key concepts: prioritize bracketed/bold academic terms + clean term frequency (filtering speaker roles & clause glue)
    const freq = new Map();
    const boostTerms = extractHighlightedGuideTerms(fullText);
    boostTerms.forEach((term) => {
        freq.set(term, (freq.get(term) || 0) + 4);
    });
    const strippedForFreq = cleanText.replace(/\b(?:Unico|小研|导师主讲|学习搭子)\b/gi, ' ');
    const cjkMatches = strippedForFreq.match(/[\u4e00-\u9fa5]{2,4}/g) || [];
    const enMatches = strippedForFreq.match(/\b[A-Za-z][A-Za-z0-9-]{3,16}\b/g) || [];
    [...cjkMatches, ...enMatches].forEach((raw) => {
        const token = raw.trim();
        const lower = token.toLowerCase();
        if (token.length < 2 || SOURCE_GUIDE_STOPWORDS.has(lower) || SOURCE_GUIDE_GLUE_RE.test(token)) return;
        freq.set(token, (freq.get(token) || 0) + 1);
    });
    const keyTerms = [...freq.entries()]
        .sort((a, b) => b[1] - a[1] || b[0].length - a[0].length)
        .slice(0, 6)
        .map(([term]) => term);

    // 3) Lead summary excerpt
    const leadParagraph = items.find((p) => p.text.replace(/^#+\s*/, '').trim().length >= 20) || items[0];
    const leadExcerpt = leadParagraph
        ? leadParagraph.text.replace(/[#>*`]/g, '').replace(/\s+/g, ' ').trim().slice(0, 140)
        : '';

    // 4) NotebookLM-style contextual suggested questions
    const topTerm = keyTerms[0] || outline[0]?.label || docName;
    const secondTerm = keyTerms[1] || outline[1]?.label || '核心易错点';
    const suggestedQuestions = [
        `请基于《${docName}》，用 3 分钟梳理核心框架与最常考的知识点。`,
        `帮我结合资料原文，讲透「${topTerm}」的原理并举一个典型例题。`,
        `围绕《${docName}》里的「${secondTerm}」，给我出 2 道容易踩坑的检测题。`,
    ];

    return {
        documentName: docName,
        totalChars,
        readingMinutes,
        paragraphCount: items.length,
        pageCount,
        leadExcerpt,
        outline,
        keyTerms,
        suggestedQuestions,
    };
}

const LEVEL_REWRITE_HEADER = '【按我的水平改写】';

/**
 * "按我的水平改写": composer text asking the tutor to rewrite this source for
 * the learner's level, section by section, with one inline quest card after
 * each section. The cards go through the normal FSRS path, so the results feed
 * concept mastery. Pure; the learner decides whether to send.
 */
function buildLevelRewriteRequest(guide = {}, { maxSections = 4 } = {}) {
    const docName = String(guide?.documentName || '当前资料').trim() || '当前资料';
    const sections = (Array.isArray(guide?.outline) ? guide.outline : [])
        .map((item) => String(item?.label || '').trim())
        .filter(Boolean)
        .slice(0, maxSections);
    const lines = [`${LEVEL_REWRITE_HEADER}《${docName}》`];
    if (sections.length > 0) {
        lines.push(`按这几部分来：${sections.map((s, i) => `${i + 1}. ${s}`).join('；')}`);
    } else {
        lines.push(`自己把原文分成不超过 ${maxSections} 节。`);
    }
    lines.push('要求：先用 unistudy_kb_search 查原文，按我的学情档案（年级、兴趣、薄弱点）改写成我读得懂的导读；每节 200 字以内，先讲直觉再讲结论，举我熟悉的例子，关键句后标出原文出处。');
    lines.push('每节末尾出一张 quest-card 检查我读懂没有，conceptLabel 用这一节的知识点名；等我答完这张再写下一节，不要一次写完。');
    return lines.join('\n');
}

export {
    LEVEL_REWRITE_HEADER,
    buildLevelRewriteRequest,
    buildInstantSourceGuide,
    buildReaderSelectionPayload,
    createInitialReaderState,
    detectVisualOfficeKind,
    getReaderLocatorLabel,
    getReaderNavigationTarget,
    isReaderSupportedDocument,
    resolveReaderInitialLocation,
    shouldRefreshReaderGuide,
};
