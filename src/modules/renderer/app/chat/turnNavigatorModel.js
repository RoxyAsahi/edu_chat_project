/**
 * Pure logic for DeepSeek Harness-inspired Conversation Turn Outline Navigator.
 * Builds a compact, searchable turn outline combining rendered history and
 * `@deepseek-ai/dsh-session-turn-outline` projection entries.
 */

export function compactOutlinePreview(raw = '', maxLen = 54) {
    const cleaned = String(raw || '')
        .replace(/```[\s\S]*?```/g, '[代码/实验]')
        .replace(/!\[[^\]]*\]\([^)]*\)/g, '[图片]')
        .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
        .replace(/[#>*`_~]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    if (!cleaned) return '';
    return cleaned.length > maxLen ? `${cleaned.slice(0, maxLen)}…` : cleaned;
}

export function buildTurnOutlineItems(messages = [], dshTurnOutline = []) {
    const items = [];
    const list = Array.isArray(messages) ? messages : [];
    const outlineByTurn = new Map();
    for (const entry of Array.isArray(dshTurnOutline) ? dshTurnOutline : []) {
        if (entry && Number.isFinite(Number(entry.turn))) {
            outlineByTurn.set(Number(entry.turn), entry);
        }
    }

    let current = null;
    let turnNumber = 0;

    for (let i = 0; i < list.length; i += 1) {
        const msg = list[i];
        if (!msg || typeof msg !== 'object') continue;
        const role = String(msg.role || '').toLowerCase();
        const rawText = typeof msg.content === 'string'
            ? msg.content
            : (Array.isArray(msg.content) ? msg.content.map((p) => p?.text || '').join(' ') : '');

        if (role === 'user') {
            turnNumber += 1;
            const dshEntry = outlineByTurn.get(turnNumber);
            current = {
                turn: turnNumber,
                messageId: String(msg.id || `turn_${turnNumber}`),
                prompt: compactOutlinePreview(rawText, 48) || dshEntry?.prompt || `第 ${turnNumber} 轮提问`,
                response: dshEntry?.response || '',
                toolCount: 0,
                hasQuestCard: false,
                hasCitation: false,
                timestamp: Number(msg.timestamp) || null,
            };
            items.push(current);
        } else if (role === 'assistant') {
            if (!current) {
                turnNumber += 1;
                current = {
                    turn: turnNumber,
                    messageId: String(msg.id || `turn_${turnNumber}`),
                    prompt: `第 ${turnNumber} 轮开场`,
                    response: '',
                    toolCount: 0,
                    hasQuestCard: false,
                    hasCitation: false,
                    timestamp: Number(msg.timestamp) || null,
                };
                items.push(current);
            }
            const preview = compactOutlinePreview(rawText, 92);
            if (preview && !current.response) {
                current.response = preview;
            }
            if (Array.isArray(msg.dshToolEvents) && msg.dshToolEvents.length > 0) {
                current.toolCount += msg.dshToolEvents.length;
            }
            if (/```quest-card\b|data-inline-quest-card/i.test(rawText)) {
                current.hasQuestCard = true;
            }
            if (Array.isArray(msg.knowledgeBaseRefs) && msg.knowledgeBaseRefs.length > 0) {
                current.hasCitation = true;
            }
        }
    }

    return items;
}

export function filterTurnOutlineItems(items = [], query = '') {
    const list = Array.isArray(items) ? items : [];
    const needle = String(query || '').trim().toLowerCase();
    if (!needle) return list;
    return list.filter((item) => (
        String(item.prompt || '').toLowerCase().includes(needle)
        || String(item.response || '').toLowerCase().includes(needle)
        || `第 ${item.turn} 轮`.includes(needle)
        || String(item.turn) === needle
    ));
}
