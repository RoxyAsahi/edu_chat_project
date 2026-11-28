/**
 * Pure model utilities for the Claude Artifacts × ZCode Side-Pane system.
 * Extracts deliverable artifacts from chat messages and saved topic notes so
 * they can be surfaced both as clickable In-Chat Cards and in the Right Artifact Stage.
 */

export const ARTIFACT_KIND_META = Object.freeze({
    'html-artifact': { label: '交互卡片', icon: 'auto_awesome', badge: 'Artifact' },
    companion: { label: '分节伴读', icon: 'menu_book', badge: '伴读' },
    mindmap: { label: '思维导图', icon: 'account_tree', badge: '导图' },
    audio: { label: '听讲概览', icon: 'podcasts', badge: '播客' },
    briefing: { label: '考前速查', icon: 'fact_check', badge: '速查' },
    feynman: { label: '费曼检验', icon: 'record_voice_over', badge: '费曼' },
    quiz: { label: '随堂测验', icon: 'quiz', badge: '测验' },
    flashcards: { label: '记忆闪卡', icon: 'style', badge: '闪卡' },
    analysis: { label: '深度分析', icon: 'insights', badge: '分析' },
    note: { label: '学习笔记', icon: 'description', badge: '笔记' },
});

export function stripHtmlTags(html = '') {
    return String(html || '')
        .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
        .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
        .replace(/<[^>]+>/g, ' ')
        .replace(/&nbsp;/gi, ' ')
        .replace(/&amp;/gi, '&')
        .replace(/&lt;/gi, '<')
        .replace(/&gt;/gi, '>')
        .replace(/&quot;/gi, '"')
        .replace(/&#39;/gi, "'")
        .replace(/\s+/g, ' ')
        .trim();
}

export function cleanArtifactTitle(raw = '', fallback = '交互式学习卡片') {
    const cleaned = String(raw || '')
        .replace(/^#+\s*/, '')
        .replace(/\*\*|__|`/g, '')
        .replace(/\s+/g, ' ')
        .trim();
    if (!cleaned) return fallback;
    return cleaned.length > 44 ? `${cleaned.slice(0, 43)}…` : cleaned;
}

/**
 * Detect whether raw assistant message content contains a rich HTML Visual Artifact
 * (such as VCP Visual Synesthesia `<div id="response-root">` or standalone styled HTML cards).
 */
export function hasRichHtmlArtifact(rawContent = '') {
    const text = String(rawContent || '');
    if (!text) return false;
    if (/<div\b[^>]*id\s*=\s*["']response-root["']/i.test(text)) return true;
    if (/<style\b[^>]*>[\s\S]*?<\/style>/i.test(text) && /<(?:div|section|article|main)\b/i.test(text)) return true;
    const styledDivMatches = text.match(/<(?:div|section|article)\b[^>]*style\s*=\s*["'][^"']{24,}["']/gi);
    if (styledDivMatches && styledDivMatches.length >= 2 && text.length >= 320) return true;
    return false;
}

/**
 * Extract a clean display title from raw HTML/Markdown content.
 * Prioritizes top-level h1/h2 and hero/large-font title blocks near the start
 * of `#response-root` before falling back to deeper h3 subheadings.
 */
export function extractTitleFromContent(rawContent = '', fallback = '交互式学习卡片') {
    const text = String(rawContent || '');
    // 1. Check top-level h1 / h2 headings first
    const h12 = text.match(/<h[12]\b[^>]*>([\s\S]*?)<\/h[12]>/i);
    if (h12?.[1]) {
        const plain = stripHtmlTags(h12[1]);
        if (plain && plain.length >= 2) return cleanArtifactTitle(plain, fallback);
    }
    // 2. Check styled large-font hero heading near the top of the card (common in VCP visual cards)
    const headSlice = text.slice(0, 1800);
    const heroStyled = headSlice.match(/<(?:div|p|span|header)\b[^>]*style\s*=\s*["'][^"']*font-size\s*:\s*(?:2[2-9]|[3-5]\d|1\.[6-9]r?em|[2-4](?:\.\d+)?r?em)[^"']*["'][^>]*>([\s\S]*?)<\/(?:div|p|span|header)>/i);
    if (heroStyled?.[1]) {
        const plain = stripHtmlTags(heroStyled[1]);
        if (plain && plain.length >= 2 && plain.length <= 64) return cleanArtifactTitle(plain, fallback);
    }
    // 3. Check class-based title/heading elements near the top
    const styledTitle = headSlice.match(/<(?:div|p|span|header)\b[^>]*class\s*=\s*["'][^"']*(?:title|heading|header|hero)[^"']*["'][^>]*>([\s\S]*?)<\/(?:div|p|span|header)>/i);
    if (styledTitle?.[1]) {
        const plain = stripHtmlTags(styledTitle[1]);
        if (plain && plain.length >= 2 && plain.length <= 60) return cleanArtifactTitle(plain, fallback);
    }
    // 4. Fallback to h3
    const h3 = text.match(/<h3\b[^>]*>([\s\S]*?)<\/h3>/i);
    if (h3?.[1]) {
        const plain = stripHtmlTags(h3[1]);
        if (plain && plain.length >= 2) return cleanArtifactTitle(plain, fallback);
    }
    // 5. Check Markdown headings
    const mdHeading = text.match(/^#{1,3}\s+(.+)$/m);
    if (mdHeading?.[1]) {
        return cleanArtifactTitle(mdHeading[1], fallback);
    }
    // 6. First meaningful non-empty line
    const plain = stripHtmlTags(text);
    const firstSentence = plain.split(/[。！？!?\n]/).find((s) => s.trim().length >= 3) || '';
    return cleanArtifactTitle(firstSentence, fallback);
}

/**
 * Build a concise 1-line summary from an artifact's text content.
 */
export function extractSummaryFromContent(rawContent = '', title = '') {
    const plain = stripHtmlTags(rawContent);
    if (!plain) return '交互式学习产物 · 点击在右侧伴读栏打开';
    const withoutTitle = title && plain.startsWith(title)
        ? plain.slice(title.length).replace(/^[\s·：:—\-]+/, '')
        : plain;
    const compact = withoutTitle.trim();
    if (!compact) return '交互式学习产物 · 点击在右侧伴读栏打开';
    return compact.length > 68 ? `${compact.slice(0, 67)}…` : compact;
}

/**
 * Extract a normalized artifact descriptor from a chat message if it qualifies
 * as a rich HTML visual artifact or a substantial multi-section study artifact.
 */
export function extractChatMessageArtifact(message = {}, domHtml = '') {
    if (!message || message.role !== 'assistant' || message.isThinking) {
        return null;
    }
    const rawContent = typeof message.content === 'string' ? message.content : '';
    const isRichHtml = hasRichHtmlArtifact(rawContent) || /id\s*=\s*["']response-root["']/i.test(domHtml);

    if (!isRichHtml) {
        return null;
    }

    const title = extractTitleFromContent(rawContent || domHtml, '可视化学习卡片');
    const summary = extractSummaryFromContent(rawContent || domHtml, title);
    return {
        id: `msg-artifact:${message.id}`,
        kind: 'html-artifact',
        title,
        subtitle: '交互式学习产物 · 仅限您本人',
        summary,
        messageId: String(message.id || ''),
        rawContent,
        renderedHtml: domHtml || '',
        createdAt: Number(message.timestamp || Date.now()),
        sourceRefs: Array.isArray(message.kbContextRefs) ? message.kbContextRefs : [],
    };
}

/**
 * Convert a saved UniStudy Note (manual note, analysis report, quiz, flashcards)
 * into a unified Artifact descriptor for the Right Artifact Canvas & Switcher.
 */
export function noteToArtifact(note = {}) {
    if (!note?.id) return null;
    const rawKind = String(note.kind || 'note').trim();
    let kind = 'note';
    if (rawKind === 'quiz' || note.quizSet?.items?.length) {
        kind = 'quiz';
    } else if (rawKind === 'flashcards' || note.flashcardDeck?.cards?.length) {
        kind = 'flashcards';
    } else if (rawKind === 'analysis') {
        kind = 'analysis';
    }
    const meta = ARTIFACT_KIND_META[kind] || ARTIFACT_KIND_META.note;
    const title = cleanArtifactTitle(note.title || meta.label, meta.label);
    let subtitle = `${meta.label} · 当前学科产物`;
    if (kind === 'quiz' && note.quizSet?.items?.length) {
        subtitle = `选择题测验 · 共 ${note.quizSet.items.length} 题`;
    } else if (kind === 'flashcards' && note.flashcardDeck?.cards?.length) {
        subtitle = `记忆闪卡 · 共 ${note.flashcardDeck.cards.length} 张`;
    }
    return {
        id: `note-artifact:${note.id}`,
        noteId: String(note.id),
        kind,
        title,
        subtitle,
        summary: extractSummaryFromContent(note.contentMarkdown || '', title),
        messageId: Array.isArray(note.sourceMessageIds) && note.sourceMessageIds[0]
            ? String(note.sourceMessageIds[0])
            : '',
        note,
        rawContent: String(note.contentMarkdown || ''),
        createdAt: Number(note.updatedAt || note.createdAt || Date.now()),
    };
}

/**
 * Merge chat artifacts, saved topic notes, and dynamic custom artifacts (Companions,
 * Mind Maps, Audio Overviews) into a single ordered catalog for the Switcher dropdown.
 */
export function buildArtifactCatalog({
    chatArtifacts = [],
    topicNotes = [],
    customArtifacts = [],
} = {}) {
    const map = new Map();
    for (const item of customArtifacts) {
        if (item?.id) map.set(item.id, item);
    }
    for (const item of chatArtifacts) {
        if (item?.id) map.set(item.id, item);
    }
    for (const note of topicNotes) {
        const artifact = noteToArtifact(note);
        if (artifact?.id && !map.has(artifact.id)) {
            map.set(artifact.id, artifact);
        }
    }
    return Array.from(map.values());
}
