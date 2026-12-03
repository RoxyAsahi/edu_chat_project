/**
 * Pure logic for Pedagogical Message Feedback (backed by `@deepseek-ai/dsh-message-feedback`).
 * Maps student-friendly Chinese comprehension signals onto canonical DSH feedback categories
 * and generates safe, non-auto-sending guided repair prompts.
 */

export const PEDAGOGICAL_FEEDBACK_PRESETS = Object.freeze([
    {
        id: 'too-fast',
        label: '步骤跳太快',
        category: 'instruction-following',
        followUpPrompt: '刚才这一段步骤跳得有点快，请把每一步中间推导拆慢一点，讲完关键一步先问我有没有跟上。',
    },
    {
        id: 'need-example',
        label: '缺少直观例子',
        category: 'product-interaction',
        followUpPrompt: '这一段概念有点抽象，请换一个贴近生活的直观例子或具体数值代入，重新帮我讲明白。',
    },
    {
        id: 'spoiled-answer',
        label: '直接剧透答案了',
        category: 'instruction-following',
        followUpPrompt: '刚才直接把完整答案说出来啦！请给我出一道同考点的变式题，只先提示第一步让我自己推。',
    },
    {
        id: 'math-check',
        label: '推导或计算有疑点',
        category: 'task-result',
        followUpPrompt: '我觉得刚才的推导或计算数值有疑点，请你用数理验算工具把关键步骤重新核算一遍并标出每步结果。',
    },
]);

export function findFeedbackPreset(presetId = '') {
    return PEDAGOGICAL_FEEDBACK_PRESETS.find((item) => item.id === presetId) || null;
}

export function buildFeedbackPayload({
    agentId = '',
    topicId = '',
    messageId = '',
    dshMessageId = '',
    rating = 'positive',
    presetId = '',
    customNote = '',
} = {}) {
    const cleanRating = rating === 'negative' ? 'negative' : 'positive';
    const preset = cleanRating === 'negative' ? findFeedbackPreset(presetId) : null;
    const cleanCustom = String(customNote || '').trim();
    const note = cleanRating === 'negative'
        ? [preset?.label, cleanCustom].filter(Boolean).join('：')
        : (cleanCustom || '讲解清晰易懂');

    return {
        agentId: String(agentId || ''),
        topicId: String(topicId || ''),
        messageId: String(messageId || ''),
        dshMessageId: String(dshMessageId || ''),
        rating: cleanRating,
        category: preset?.category || (cleanRating === 'positive' ? 'task-result' : 'other'),
        note,
    };
}

export function buildFeedbackRepairPrompt(presetId = '') {
    const preset = findFeedbackPreset(presetId);
    return preset ? preset.followUpPrompt : '';
}

export function formatFeedbackSummaryBadge(summary = null) {
    if (!summary || typeof summary !== 'object') return '';
    const total = Math.max(0, Number(summary.total) || 0);
    if (total === 0) return '';
    const positive = Math.max(0, Number(summary.positive) || 0);
    const rate = Number.isFinite(Number(summary.satisfactionRate))
        ? Number(summary.satisfactionRate)
        : Math.round((positive / total) * 100);
    return `讲解认可 ${rate}%（${positive}/${total}）`;
}
