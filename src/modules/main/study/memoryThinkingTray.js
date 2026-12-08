'use strict';

const MEMORY_TRAY_MARKER = '<!-- UNISTUDY_MEMORY_TRAY -->';
const MEMORY_TRAY_END_MARKER = '<!-- /UNISTUDY_MEMORY_TRAY -->';
const MEMORY_TRAY_BLOCK_REGEX = /<!-- UNISTUDY_MEMORY_TRAY -->[\s\S]*?<!-- \/UNISTUDY_MEMORY_TRAY -->\s*/g;

function cloneMessage(msg) {
    if (!msg || typeof msg !== 'object') return msg;
    if (Array.isArray(msg.content)) {
        return {
            ...msg,
            content: msg.content.map((part) => (part && typeof part === 'object' ? { ...part } : part)),
        };
    }
    return { ...msg };
}

function stripExistingTrayBlock(content) {
    if (typeof content === 'string') {
        return content.replace(MEMORY_TRAY_BLOCK_REGEX, '').trimStart();
    }
    if (Array.isArray(content)) {
        return content
            .map((part) => {
                if (part?.type === 'text' && typeof part.text === 'string') {
                    const cleaned = part.text.replace(MEMORY_TRAY_BLOCK_REGEX, '').trimStart();
                    return cleaned ? { ...part, text: cleaned } : null;
                }
                return part;
            })
            .filter(Boolean);
    }
    return content;
}

function isToolProtocolMessage(msg) {
    if (!msg || typeof msg !== 'object') return false;
    if (msg.role === 'tool') return true;
    if (msg.role === 'assistant' && Array.isArray(msg.tool_calls) && msg.tool_calls.length > 0) return true;
    return false;
}

function hasNonEmptyText(msg) {
    if (!msg || typeof msg !== 'object') return false;
    if (typeof msg.content === 'string') return msg.content.trim().length > 0;
    if (Array.isArray(msg.content)) {
        return msg.content.some((part) => part?.type === 'text' && typeof part.text === 'string' && part.text.trim().length > 0);
    }
    return false;
}

/**
 * Attach optional upstream ephemeral cache_control breakpoint to the nearest preceding
 * user/assistant message before the anchored user turn.
 */
function attachCacheBreakpointBefore(messages, anchorIndex) {
    for (let i = anchorIndex - 1; i >= 0; i -= 1) {
        const msg = messages[i];
        if (!msg || (msg.role !== 'user' && msg.role !== 'assistant')) {
            continue;
        }
        if (!hasNonEmptyText(msg)) {
            continue;
        }
        if (typeof msg.content === 'string') {
            messages[i] = {
                ...msg,
                content: [
                    {
                        type: 'text',
                        text: msg.content,
                        cache_control: { type: 'ephemeral' },
                    },
                ],
            };
            return i;
        }
        if (Array.isArray(msg.content)) {
            for (let p = msg.content.length - 1; p >= 0; p -= 1) {
                const part = msg.content[p];
                if (part?.type === 'text' && typeof part.text === 'string' && part.text.trim()) {
                    const nextContent = msg.content.map((item, idx) => (
                        idx === p
                            ? { ...item, cache_control: item.cache_control || { type: 'ephemeral' } }
                            : item
                    ));
                    messages[i] = { ...msg, content: nextContent };
                    return i;
                }
            }
        }
    }
    return -1;
}

/**
 * Format dynamic recalled memories + FSRS review alerts into a clean, concise context block.
 */
function buildMemoryTrayContent(options = {}) {
    const refs = Array.isArray(options.refs) ? options.refs : [];
    const dueFsrsCards = Array.isArray(options.dueFsrsCards) ? options.dueFsrsCards : [];

    if (refs.length === 0 && dueFsrsCards.length === 0) {
        return '';
    }

    const lines = [
        '[本轮相关学习记忆 · Study memory recall for this turn]',
    ];

    refs.forEach((ref, index) => {
        const kindLabel = ref.memoryKind === 'misconception'
            ? (ref.lifecycleStatus === 'resolved' ? '已掌握历史误区' : '活跃易错点')
            : ref.memoryKind === 'insight'
                ? '跨话题规律总结'
                : ref.memoryKind === 'concept'
                    ? '核心知识点'
                    : ref.memoryKind === 'preference'
                        ? '学习偏好'
                        : '学习记录';
        const scopeLabel = ref.scope === 'topic'
            ? '当前话题'
            : ref.scope === 'public'
                ? '公共笔记'
                : '本学科';
        const reasonBits = [];
        const bd = ref.breakdown || {};
        if (bd.matchedAnchors?.length > 0) {
            reasonBits.push(`核心概念:${bd.matchedAnchors.map((a) => a.label).slice(0, 2).join('/')}`);
        }
        if (bd.hopTraces?.length > 0) {
            reasonBits.push(`关联路径:${bd.hopTraces[0]}`);
        } else if (bd.bm25 > 0) {
            reasonBits.push(`关键词相关度=${bd.bm25}`);
        }
        if (bd.fsrsUrgency > 0 && bd.retrievability !== null) {
            reasonBits.push(`记忆保持率=${Math.round(bd.retrievability * 100)}%`);
        }
        if (bd.blindSpotCapture === true) {
            reasonBits.push('盲区补充维度');
        }

        const header = `[${index + 1}] ${ref.dateKey || ''} | ${kindLabel} | ${scopeLabel} | [${ref.notebookName || '默认'}]${reasonBits.length > 0 ? ` (${reasonBits.join(' · ')})` : ''}`;
        lines.push('', header, ref.snippet || '');
        if (Array.isArray(ref.evolutionChain) && ref.evolutionChain.length > 1) {
            const chainSummary = ref.evolutionChain
                .map((step) => `${step.dateKey || '历史'}[${step.lifecycleStatus === 'resolved' ? '已攻克' : '活跃'}] ${step.summary.slice(0, 32)}`)
                .join(' → ');
            lines.push(`  ↳ 认知演化轨迹：${chainSummary}`);
        }
    });

    if (dueFsrsCards.length > 0) {
        lines.push('', '【近期临近遗忘的复习点】');
        dueFsrsCards.slice(0, 2).forEach((card) => {
            lines.push(`- [${card.subject || '复习'}] ${card.conceptLabel || card.front?.slice(0, 42) || '待复习考点'}（可在合适时机穿插一道小变式巩固）`);
        });
    }

    lines.push(
        '',
        '使用原则：仅当以上记录有助于当前解答时自然参考，不要生硬复述或编造日期；若确认学生已真正掌握某个「活跃易错点」，可主动将其状态标记为已掌握。'
    );

    return lines.join('\n').trim();
}

/**
 * Cache-friendly context injection anchored onto the latest real `user` message before any trailing
 * tool-call sequence.
 *
 * Why anchor into the latest `user` message instead of inserting a second `role: 'user'` message?
 *   1) Strict role alternation (`system -> user -> assistant -> user`): 100% compatible with
 *      DeepSeek-Reasoner, Claude, Gemini, Qwen, and OpenAI gateways (zero HTTP 400 alternation errors).
 *   2) Full KV-Cache prefix preservation: leading `system` prompt and all prior conversation turns
 *      remain byte-for-byte identical.
 *   3) Multi-round tool-loop safe: even during tool-call round 2 (`[..., user(Q), assistant(tool_calls), tool(res)]`),
 *      it cleanly anchors onto `user(Q)` (idempotently deduplicated) without ever splitting tool protocol sequences.
 */
function injectMemoryThinkingTray(messages = [], trayContent = '', options = {}) {
    const normalizedContent = String(trayContent || '').trim();
    const cloned = (Array.isArray(messages) ? messages : []).map((msg) => {
        const copy = cloneMessage(msg);
        if (copy && copy.role === 'user') {
            copy.content = stripExistingTrayBlock(copy.content);
        }
        return copy;
    });

    if (!normalizedContent) {
        return {
            messages: cloned,
            injected: false,
            insertIndex: -1,
            cacheIndex: -1,
        };
    }

    // Walk backward past any trailing tool-call/tool-result turn to find the active turn's `user` message
    let cursor = cloned.length - 1;
    while (cursor >= 0 && isToolProtocolMessage(cloned[cursor])) {
        cursor -= 1;
    }

    let targetUserIndex = -1;
    for (let i = cursor; i >= 0; i -= 1) {
        if (cloned[i]?.role === 'user') {
            targetUserIndex = i;
            break;
        }
    }

    const wrappedBlock = `${MEMORY_TRAY_MARKER}\n<study_memory_context>\n${normalizedContent}\n</study_memory_context>\n${MEMORY_TRAY_END_MARKER}`;

    if (targetUserIndex === -1) {
        // Rare fallback: no user message exists at all -> append at end
        const nextMessages = [...cloned, { role: 'user', content: wrappedBlock }];
        const insertIndex = nextMessages.length - 1;
        const cacheIndex = options.enableCacheBreakpoint === true
            ? attachCacheBreakpointBefore(nextMessages, insertIndex)
            : -1;
        return {
            messages: nextMessages,
            injected: true,
            insertIndex,
            cacheIndex,
        };
    }

    const targetMsg = cloned[targetUserIndex];
    if (Array.isArray(targetMsg.content)) {
        cloned[targetUserIndex] = {
            ...targetMsg,
            content: [
                { type: 'text', text: `${wrappedBlock}\n\n` },
                ...targetMsg.content,
            ],
        };
    } else {
        const userText = typeof targetMsg.content === 'string' ? targetMsg.content : String(targetMsg.content || '');
        cloned[targetUserIndex] = {
            ...targetMsg,
            content: userText ? `${wrappedBlock}\n\n${userText}` : wrappedBlock,
        };
    }

    const cacheIndex = options.enableCacheBreakpoint === true
        ? attachCacheBreakpointBefore(cloned, targetUserIndex)
        : -1;

    return {
        messages: cloned,
        injected: true,
        insertIndex: targetUserIndex,
        cacheIndex,
    };
}

module.exports = {
    MEMORY_TRAY_MARKER,
    MEMORY_TRAY_END_MARKER,
    buildMemoryTrayContent,
    injectMemoryThinkingTray,
};
