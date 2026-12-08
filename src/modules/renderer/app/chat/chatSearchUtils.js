/**
 * In-Chat & Cross-Topic Full-Text Search Utilities (VCPChat SearchManager Parity for UniStudy-dsh).
 * Pure, DOM-safe helpers for extracting searchable message text, building match snippets,
 * highlighting DOM text nodes without corrupting KaTeX / event listeners, and unwrapping cleanly.
 */

const THOUGHT_BLOCK_RE = /\[--- 模型思考过程[\s\S]*?\[--- 模型思考过程结束 ---\]/g;
const THINK_TAG_RE = /<think(?:ing)?>[\s\S]*?<\/think(?:ing)?>/gi;
const TOOL_BLOCK_RE = /<<<\[TOOL_REQUEST\]>>>[\s\S]*?<<<\[END_TOOL_REQUEST\]>>>/g;
const DAILY_NOTE_RE = /<<<DailyNoteStart>>>[\s\S]*?<<<DailyNoteEnd>>>/g;
const STYLE_SCRIPT_RE = /<(style|script)\b[^>]*>[\s\S]*?<\/\1>/gi;
const HTML_TAG_RE = /<[^>]+>/g;

const SKIP_HIGHLIGHT_SELECTOR = [
    '.katex',
    '.katex-display',
    'math',
    '.mermaid',
    '.mermaid-placeholder',
    '.mermaid-viewer',
    'pre',
    'code',
    'script',
    'style',
    'textarea',
    'input',
    'select',
    'button',
    'svg',
    '.dsh-code-block__banner',
    '.dsh-message-actions',
    '.dsh-chat-artifact-card',
    '.dsh-tool-timeline',
    '.tool-request-bubble',
    '.unistudy-tool-result-bubble',
    '.message-follow-ups',
    '.study-message-actions',
    '.dsh-search-bar',
    'mark.dsh-search-mark',
].join(', ');

export function extractSearchableMessageText(message = {}) {
    const raw = typeof message?.content === 'string'
        ? message.content
        : (typeof message?.content?.text === 'string' ? message.content.text : '');
    if (!raw) return '';
    return raw
        .replace(THOUGHT_BLOCK_RE, ' ')
        .replace(THINK_TAG_RE, ' ')
        .replace(TOOL_BLOCK_RE, ' ')
        .replace(DAILY_NOTE_RE, ' ')
        .replace(STYLE_SCRIPT_RE, ' ')
        .replace(HTML_TAG_RE, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

export function buildMatchSnippet(text = '', query = '', maxLen = 96) {
    const clean = String(text || '').replace(/\s+/g, ' ').trim();
    const q = String(query || '').trim();
    if (!clean) return '';
    if (!q) return clean.length > maxLen ? `${clean.slice(0, maxLen - 1)}…` : clean;

    const lowerText = clean.toLowerCase();
    const lowerQuery = q.toLowerCase();
    const idx = lowerText.indexOf(lowerQuery);
    if (idx === -1) {
        return clean.length > maxLen ? `${clean.slice(0, maxLen - 1)}…` : clean;
    }

    const half = Math.max(16, Math.floor((maxLen - q.length) / 2));
    const start = Math.max(0, idx - half);
    const end = Math.min(clean.length, start + maxLen);
    const prefix = start > 0 ? '…' : '';
    const suffix = end < clean.length ? '…' : '';
    return `${prefix}${clean.slice(start, end)}${suffix}`;
}

export function countOccurrences(text = '', query = '') {
    const hay = String(text || '').toLowerCase();
    const needle = String(query || '').trim().toLowerCase();
    if (!hay || !needle) return 0;
    let count = 0;
    let pos = 0;
    while ((pos = hay.indexOf(needle, pos)) !== -1) {
        count += 1;
        pos += needle.length;
    }
    return count;
}

export function searchMessagesList(messages = [], query = '', meta = {}) {
    const q = String(query || '').trim();
    if (!q || !Array.isArray(messages)) return [];
    const results = [];
    for (const msg of messages) {
        if (!msg || msg.isThinking || !msg.id) continue;
        if (msg.role !== 'user' && msg.role !== 'assistant') continue;
        const plain = extractSearchableMessageText(msg);
        const matchCount = countOccurrences(plain, q);
        if (matchCount <= 0) continue;
        results.push({
            messageId: String(msg.id),
            topicId: String(meta.topicId || msg.topicId || ''),
            topicName: String(meta.topicName || ''),
            agentId: String(meta.agentId || msg.agentId || ''),
            role: msg.role,
            snippet: buildMatchSnippet(plain, q, 96),
            matchCount,
            timestamp: Number(msg.timestamp || 0),
        });
    }
    return results;
}

export function clearHighlightsInContainer(rootEl, markClass = 'dsh-search-mark') {
    if (!rootEl) return 0;
    const marks = Array.from(rootEl.querySelectorAll(`mark.${markClass}`));
    let removed = 0;
    for (const mark of marks) {
        const parent = mark.parentNode;
        if (!parent) continue;
        const ownerDoc = mark.ownerDocument || rootEl.ownerDocument;
        const textNode = ownerDoc.createTextNode(mark.textContent || '');
        parent.replaceChild(textNode, mark);
        parent.normalize();
        removed += 1;
    }
    return removed;
}

export function highlightTextNodesInContainer(rootEl, query = '', options = {}) {
    const markClass = options.markClass || 'dsh-search-mark';
    if (!rootEl) return [];
    clearHighlightsInContainer(rootEl, markClass);

    const needle = String(query || '').trim();
    if (!needle) return [];

    const ownerDoc = options.documentObj || rootEl.ownerDocument || (typeof document !== 'undefined' ? document : null);
    const NodeFilterRef = ownerDoc?.defaultView?.NodeFilter || (typeof NodeFilter !== 'undefined' ? NodeFilter : null);
    if (!ownerDoc || !NodeFilterRef) return [];

    const lowerNeedle = needle.toLowerCase();
    const textNodes = [];
    const walker = ownerDoc.createTreeWalker(
        rootEl,
        NodeFilterRef.SHOW_TEXT,
        (node) => {
            const parent = node.parentElement;
            if (!parent) return NodeFilterRef.FILTER_REJECT;
            if (!parent.closest('.md-content')) return NodeFilterRef.FILTER_REJECT;
            if (parent.closest(SKIP_HIGHLIGHT_SELECTOR)) return NodeFilterRef.FILTER_REJECT;
            const val = node.nodeValue || '';
            return val.toLowerCase().includes(lowerNeedle)
                ? NodeFilterRef.FILTER_ACCEPT
                : NodeFilterRef.FILTER_REJECT;
        },
        false,
    );

    let current;
    while ((current = walker.nextNode())) {
        textNodes.push(current);
    }

    const createdMarks = [];
    for (const textNode of textNodes) {
        const original = textNode.nodeValue || '';
        const lower = original.toLowerCase();
        const frag = ownerDoc.createDocumentFragment();
        let cursor = 0;
        let hitIdx = lower.indexOf(lowerNeedle, cursor);
        if (hitIdx === -1) continue;

        while (hitIdx !== -1) {
            if (hitIdx > cursor) {
                frag.appendChild(ownerDoc.createTextNode(original.slice(cursor, hitIdx)));
            }
            const mark = ownerDoc.createElement('mark');
            mark.className = markClass;
            mark.textContent = original.slice(hitIdx, hitIdx + needle.length);
            frag.appendChild(mark);
            createdMarks.push(mark);

            cursor = hitIdx + needle.length;
            hitIdx = lower.indexOf(lowerNeedle, cursor);
        }
        if (cursor < original.length) {
            frag.appendChild(ownerDoc.createTextNode(original.slice(cursor)));
        }
        textNode.parentNode?.replaceChild(frag, textNode);
    }

    return createdMarks;
}
