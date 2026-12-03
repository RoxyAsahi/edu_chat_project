/**
 * Pure logic for Cross-Session Topic References (`@历史话题`),
 * modeled on `@deepseek-ai/dsh-session-reference`.
 * Filters eligible past topics in the current subject and builds a bounded,
 * read-only structured Q&A excerpt for safe context injection into the composer.
 */

function extractText(content) {
    if (typeof content === 'string') return content;
    if (Array.isArray(content)) {
        return content
            .map((part) => (typeof part === 'string' ? part : (part?.text || '')))
            .join(' ');
    }
    return '';
}

function compactLine(text = '', maxLen = 140) {
    const cleaned = String(text || '')
        .replace(/<<<\[TOOL_REQUEST\]>>>[\s\S]*?<<<\[END_TOOL_REQUEST\]>>>/g, '')
        .replace(/```[\s\S]*?```/g, '[图表/练习卡]')
        .replace(/\s+/g, ' ')
        .trim();
    if (!cleaned) return '';
    return cleaned.length > maxLen ? `${cleaned.slice(0, maxLen)}…` : cleaned;
}

export function filterReferenceTopics(topics = [], currentTopicId = '', query = '', limit = 5) {
    const list = Array.isArray(topics) ? topics : [];
    const needle = String(query || '').trim().toLowerCase();
    const results = [];
    for (const topic of list) {
        if (!topic || !topic.id || topic.id === currentTopicId) continue;
        const name = String(topic.name || '未命名话题').trim();
        if (needle && !name.toLowerCase().includes(needle)) continue;
        results.push({
            id: String(topic.id),
            name,
            updatedAt: Number(topic.updatedAt || topic.createdAt || 0) || 0,
        });
    }
    results.sort((a, b) => b.updatedAt - a.updatedAt);
    return results.slice(0, Math.max(1, Number(limit) || 5));
}

export function buildCrossSessionExcerpt(topicName = '历史话题', messages = [], {
    maxTurns = 4,
    maxChars = 900,
} = {}) {
    const list = Array.isArray(messages) ? messages : [];
    const pairs = [];
    let current = null;

    for (const msg of list) {
        if (!msg || typeof msg !== 'object') continue;
        const role = String(msg.role || '').toLowerCase();
        const text = compactLine(extractText(msg.content), 160);
        if (!text) continue;
        if (role === 'user') {
            current = { q: text, a: '' };
            pairs.push(current);
        } else if (role === 'assistant') {
            if (!current) {
                current = { q: '主题要点', a: text };
                pairs.push(current);
            } else if (!current.a) {
                current.a = text;
            }
        }
    }

    const recent = pairs.slice(-Math.max(1, Number(maxTurns) || 4));
    const lines = [
        `【跨话题只读引用 · 《${String(topicName || '历史话题').trim()}》】`,
    ];
    if (recent.length === 0) {
        lines.push('（该历史话题暂无可摘录的文字问答，仅关联话题主题。）');
    } else {
        recent.forEach((p, idx) => {
            lines.push(`${idx + 1}. 问：${p.q}`);
            if (p.a) lines.push(`   答：${p.a}`);
        });
    }
    const joined = lines.join('\n');
    const budget = Math.max(180, Number(maxChars) || 900);
    return joined.length > budget ? `${joined.slice(0, budget)}…` : joined;
}
