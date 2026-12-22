// modules/renderer/streamManager.js
import { formatMessageTimestamp } from './domBuilder.js';
import { createContentPipeline, PIPELINE_MODES } from './contentPipeline.js';
import { collectMarkdownCodeDomains } from './markdownCodeDomainScanner.js';
import {
    DSH_TOOL_META_MAP,
    escapeReasoningMarkdownOutsideCode,
    humanizeDshToolSummary,
} from './dshMessageBlocks.js';

// --- Stream State ---
const streamingChunkQueues = new Map(); // messageId -> array of original chunk strings
const streamingTimers = new Map();      // messageId -> intervalId
const accumulatedStreamText = new Map(); // messageId -> string
const accumulatedStreamReasoning = new Map(); // messageId -> native reasoning string
const accumulatedToolEvents = new Map(); // messageId -> Array<dsh tool trace entries>
const expandedToolCallIds = new Map(); // messageId -> Set<callId>
const reasoningExpandedState = new Map(); // messageId -> boolean
const reasoningStartTimes = new Map(); // messageId -> performance timestamp
const reasoningTickerTimers = new Map(); // messageId -> intervalId for live elapsed labels
const streamSegmentStates = new Map(); // messageId -> { stableCutoff, stableRenderedCutoff, stableBlocks, stableBlockSeq, stableHtml, lastTailText }
let activeStreamingMessageId = null; // Track the currently active streaming message
const elementContentLengthCache = new WeakMap(); // Track previous DOM content lengths without retaining discarded nodes.
const STREAM_CODE_LINE_SWEEP_DURATION_MS = 2400;
const STREAM_CODE_MAX_ACTIVE_SWEEPS = 3;
const TOOL_REQUEST_START = '<<<[TOOL_REQUEST]>>>';
const TOOL_REQUEST_END = '<<<[END_TOOL_REQUEST]>>>';
const TOOL_RESULT_MARKERS = [
    {
        start: '[[' + '\u0056\u0043\u0050\u8c03\u7528\u7ed3\u679c\u4fe1\u606f\u6c47\u603b',
        end: '\u0056\u0043\u0050\u8c03\u7528\u7ed3\u679c\u7ed3\u675f]]',
    },
    {
        start: '[[' + '\u5de5\u5177\u8c03\u7528\u7ed3\u679c\u4fe1\u606f\u6c47\u603b',
        end: '\u5de5\u5177\u8c03\u7528\u7ed3\u679c\u7ed3\u675f]]',
    },
];
const DESKTOP_PUSH_START = '<<<[DESKTOP_PUSH]>>>';
const DESKTOP_PUSH_END = '<<<[DESKTOP_PUSH_END]>>>';
const DAILY_NOTE_START = '<<<DailyNoteStart>>>';
const DAILY_NOTE_END = '<<<DailyNoteEnd>>>';
const ROLE_DIVIDER_REGEX = /<<<\[(END_)?ROLE_DIVIDE_(SYSTEM|ASSISTANT|USER)\]>>>/g;
const THOUGHT_CHAIN_START_LINE_REGEX = /^[ \t]*\[--- (?:\u6a21\u578b\u601d\u8003\u8fc7\u7a0b|VCP\u5143\u601d\u8003\u94fe)(?::\s*"[^"]*")?\s*---\][ \t]*(?:\r?\n|$)/gm;
const THOUGHT_CHAIN_END_LINE_REGEX = /^[ \t]*\[--- (?:\u6a21\u578b\u601d\u8003\u8fc7\u7a0b\u7ed3\u675f|\u5143\u601d\u8003\u94fe\u7ed3\u675f) ---\][ \t]*(?:\r?\n|$)/gm;
const THINK_START_REGEX = /^[ \t]*<think(?:ing)?>[ \t]*(?:\r?\n|$)/gim;
const THINK_END_REGEX = /^[ \t]*<\/think(?:ing)?>[ \t]*(?:\r?\n|$)/gim;
const MARKDOWN_SECTION_BREAK_TOKEN = '---';
const STREAM_PARAGRAPH_SAFETY_BLOCKS = 1;
const HTML_ISLAND_MAX_STACK_DEPTH = 128;
const HTML_ISLAND_MAX_CHARS = 256 * 1024;
const HTML_RAWTEXT_TAGS = new Set(['script', 'style']);
const HTML_VOID_TAGS = new Set([
    'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input',
    'link', 'meta', 'param', 'source', 'track', 'wbr',
]);
const HTML_ISLAND_STACK_TAGS = new Set([
    'a', 'article', 'aside', 'b', 'blockquote', 'button', 'canvas', 'code',
    'defs', 'div', 'em', 'figcaption', 'figure', 'filter', 'footer', 'form',
    'g', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'header', 'i', 'label', 'li',
    'lineargradient', 'main', 'nav', 'ol', 'p', 'path', 'pre', 'radialgradient',
    'section', 'select', 'span', 'strong', 'svg', 'table', 'tbody', 'td',
    'textarea', 'th', 'thead', 'tr', 'ul', ...HTML_RAWTEXT_TAGS,
]);
const STREAM_BLOCK_TAG_REGEX = /^(P|DIV|UL|OL|LI|PRE|BLOCKQUOTE|H[1-6]|TABLE|TR|FIGURE)$/;
const STREAM_PRESERVED_BLOCK_CLASSES = [
    'tool-request-bubble',
    'unistudy-tool-result-bubble',
    'learning-diary-bubble',
    'reasoning-bubble',
    'dsh-tool-timeline',
    'dsh-tool-group',
    'dsh-tool-row',
    'unistudy-role-divider',
    'mermaid',
    'katex',
];
const STREAM_PRESERVED_CHILD_ATTRS = [
    'data-vcp-preserve-children',
    'data-vcp-rendered',
    'data-vcp-html-preview',
];

// --- DOM Cache ---
const messageDomCache = new Map(); // messageId -> { messageItem, contentDiv }
const streamingTextDirtyMessages = new Set(); // messageId values whose body DOM needs another morphdom pass.

// --- Performance Caches & Throttling ---
const scrollThrottleTimers = new Map(); // messageId -> timerId
const SCROLL_THROTTLE_MS = 100; // 100ms scroll throttle
const viewContextCache = new Map(); // messageId -> boolean (is current view)
let currentViewSignature = null; // current view signature
let globalRenderLoopRunning = false;

// --- Pre-buffering state ---
const preBufferedChunks = new Map(); // messageId -> array of chunks waiting for initialization
const messageInitializationStatus = new Map(); // messageId -> 'pending' | 'ready' | 'finalized'
const messageSnapshotMap = new Map(); // messageId -> latest known message snapshot for recovery

// --- Message context mapping ---
const messageContextMap = new Map(); // messageId -> { agentId, topicId, ... }

// --- Local Reference Store ---
let refs = {};
let contentPipeline = null;

export function getActiveStreamingMessageId() {
    return activeStreamingMessageId;
}

/**
 * Initializes the Stream Manager with necessary dependencies from the main renderer.
 * @param {object} dependencies - An object containing all required functions and references.
 */
export function initStreamManager(dependencies) {
    refs = dependencies;

    contentPipeline = createContentPipeline({
        fixEmoticonUrlsInMarkdown: (text) => {
            if (!text || typeof text !== 'string' || !refs.emoticonUrlFixer) return text;

            let processedText = text;

            processedText = processedText.replace(/!\[([^\]]*)\]\(([^)]+)\)/g, (match, alt, url) => {
                const fixedUrl = refs.emoticonUrlFixer.fixEmoticonUrl(url);
                return `![${alt}](${fixedUrl})`;
            });

            processedText = processedText.replace(/<img([^>]*?)src=["']([^"']+)["']([^>]*?)>/gi, (match, before, url, after) => {
                const fixedUrl = refs.emoticonUrlFixer.fixEmoticonUrl(url);
                return `<img${before}src="${fixedUrl}"${after}>`;
            });

            return processedText;
        },
        processStartEndMarkers: (text) => refs.processStartEndMarkers ? refs.processStartEndMarkers(text) : text,
        deIndentMisinterpretedCodeBlocks: (text) => refs.deIndentMisinterpretedCodeBlocks ? refs.deIndentMisinterpretedCodeBlocks(text) : text,
        applyContentProcessors: (text) => {
            let processedText = text;
            if (refs.removeSpeakerTags) {
                processedText = refs.removeSpeakerTags(processedText);
            }
            if (refs.ensureNewlineAfterCodeBlock) {
                processedText = refs.ensureNewlineAfterCodeBlock(processedText);
            }
            if (refs.ensureSpaceAfterTilde) {
                processedText = refs.ensureSpaceAfterTilde(processedText);
            }
            if (refs.ensureSeparatorBetweenImgAndCode) {
                processedText = refs.ensureSeparatorBetweenImgAndCode(processedText);
            }
            return processedText;
        }
    });

    // Assume morphdom is passed in dependencies, warn if not present.
    if (!refs.morphdom) {
        console.warn('[StreamManager] `morphdom` not provided. Streaming rendering will fall back to inefficient innerHTML updates.');
    }
}

function shouldEnableSmoothStreaming() {
    return false;
}

function messageIsFinalized(messageId) {
    // Do not rely on current history; use initialization state instead.
    const initStatus = messageInitializationStatus.get(messageId);
    return initStatus === 'finalized';
}

function isThinkingPlaceholderText(text) {
    if (typeof text !== 'string') return false;
    const normalized = text.trim();
    return normalized === '\u601d\u8003\u4e2d...'
        || normalized === '\u601d\u8003\u4e2d'
        || normalized === 'Thinking'
        || normalized === 'Thinking...'
        || normalized === 'thinking'
        || normalized === 'thinking...';
}

function stripThinkingPlaceholderPrefix(text) {
    if (typeof text !== 'string') return '';

    return text.replace(/^(?:\u601d\u8003\u4e2d(?:\.\.\.)?|Thinking(?:\.\.\.)?|thinking(?:\.\.\.)?)\s*/u, '');
}

/**
 * Build a stable signature for the current view.
 */
function getCurrentViewSignature() {
    const currentSelectedItem = refs.currentSelectedItemRef.get();
    const currentTopicId = refs.currentTopicIdRef.get();
    return `${currentSelectedItem?.id || 'none'}-${currentTopicId || 'none'}`;
}

/**
 * Check whether a message belongs to the current view, with caching.
 */
function isMessageForCurrentView(context) {
    if (!context) return false;

    const newSignature = getCurrentViewSignature();

    // Clear cached view matches when the active view changes.
    if (currentViewSignature !== newSignature) {
        currentViewSignature = newSignature;
        viewContextCache.clear();
    }

    const currentSelectedItem = refs.currentSelectedItemRef.get();
    const currentTopicId = refs.currentTopicIdRef.get();

    if (!currentSelectedItem || !currentTopicId) return false;

    return context.agentId === currentSelectedItem.id && context.topicId === currentTopicId;
}

async function getHistoryForContext(context) {
    const { electronAPI } = refs;
    if (!context) return null;

    const { agentId, topicId } = context;

    if (!agentId || !topicId) return null;

    try {
        const historyResult = await electronAPI.getChatHistory(agentId, topicId);

        if (historyResult && !historyResult.error) {
            return historyResult;
        }
    } catch (e) {
        console.error('[StreamManager] Failed to get history for context', context, e);
    }

    return null;
}

function cloneHistorySnapshot(history) {
    if (!Array.isArray(history)) {
        return null;
    }

    return history.map((message) => ({ ...message }));
}

async function resolveHistorySnapshotForFinalization(messageId, context, isForCurrentView) {
    const currentViewHistory = isForCurrentView
        ? cloneHistorySnapshot(refs.currentChatHistoryRef.get())
        : null;

    if (currentViewHistory) {
        return currentViewHistory;
    }

    const persistedHistory = await getHistoryForContext(context);
    if (Array.isArray(persistedHistory)) {
        return persistedHistory;
    }

    return currentViewHistory;
}

function recoverMissingHistoryMessage(history = [], messageId, context = {}) {
    if (!Array.isArray(history)) {
        return null;
    }

    const snapshot = messageSnapshotMap.get(messageId);
    if (!snapshot) {
        return null;
    }

    const recoveredMessage = {
        ...snapshot,
        id: messageId,
        role: snapshot.role || 'assistant',
        agentId: snapshot.agentId || context.agentId || '',
        topicId: snapshot.topicId || context.topicId || '',
        name: snapshot.name || context.agentName || '',
        timestamp: snapshot.timestamp || Date.now(),
        isThinking: false,
    };

    history.push(recoveredMessage);
    return recoveredMessage;
}

// Debounced history saves
const historySaveQueue = new Map(); // context signature -> {context, history, timerId}
const HISTORY_SAVE_DEBOUNCE = 1000; // 1 second debounce for history writes

async function debouncedSaveHistory(context, history) {
    if (!context?.agentId || !context?.topicId) {
        return;
    }

    const signature = `${context.agentId}-${context.topicId}`;

    // Replace the pending timer so only the latest history snapshot is written.
    const existing = historySaveQueue.get(signature);
    if (existing?.timerId) {
        clearTimeout(existing.timerId);
    }

    // Schedule a new debounced save timer.
    const timerId = setTimeout(async () => {
        const queuedData = historySaveQueue.get(signature);
        if (queuedData) {
            await saveHistoryForContext(queuedData.context, queuedData.history);
            historySaveQueue.delete(signature);
        }
    }, HISTORY_SAVE_DEBOUNCE);

    // Clone the latest history snapshot to avoid stale references.
    historySaveQueue.set(signature, { context, history: [...history], timerId });
}
async function saveHistoryForContext(context, history) {
    const { electronAPI } = refs;
    if (!context?.agentId || !context?.topicId) {
        return;
    }

    const { agentId, topicId } = context;
    
    if (!agentId || !topicId) return;
    
    const historyToSave = history.filter(msg => !msg.isThinking);
    
    try {
        await electronAPI.saveChatHistory(agentId, topicId, historyToSave);
    } catch (e) {
        console.error(`[StreamManager] Failed to save history for context`, context, e);
    }
}

/**
 * Apply the lightweight preprocessors needed for streaming rendering.
 * This keeps the incremental path aligned with the full render pipeline.
 */
function applyStreamingPreprocessors(text) {
    if (!text) return '';
    if (!contentPipeline) return text;

    return contentPipeline.process(text, {
        mode: PIPELINE_MODES.STREAM_FAST
    }).text;
}

function ensureStreamingRoots(contentDiv) {
    let reasoningRoot = contentDiv.querySelector('.unistudy-stream-reasoning-root');
    let toolsRoot = contentDiv.querySelector('.unistudy-stream-tools-root');
    let stableRoot = contentDiv.querySelector('.unistudy-stream-stable-root');
    let tailRoot = contentDiv.querySelector('.unistudy-stream-tail-root');

    if (!reasoningRoot || !stableRoot || !tailRoot) {
        contentDiv.innerHTML = '';
        reasoningRoot = document.createElement('div');
        reasoningRoot.className = 'unistudy-stream-reasoning-root';
        toolsRoot = document.createElement('div');
        toolsRoot.className = 'unistudy-stream-tools-root';
        stableRoot = document.createElement('div');
        stableRoot.className = 'unistudy-stream-stable-root';
        tailRoot = document.createElement('div');
        tailRoot.className = 'unistudy-stream-tail-root';
        contentDiv.appendChild(reasoningRoot);
        contentDiv.appendChild(toolsRoot);
        contentDiv.appendChild(stableRoot);
        contentDiv.appendChild(tailRoot);
    } else if (!toolsRoot) {
        toolsRoot = document.createElement('div');
        toolsRoot.className = 'unistudy-stream-tools-root';
        reasoningRoot.insertAdjacentElement('afterend', toolsRoot);
    }

    return { reasoningRoot, toolsRoot, stableRoot, tailRoot };
}

const DSH_STREAM_TOOL_META = DSH_TOOL_META_MAP;

function formatToolDurationLabel(durationMs) {
    const ms = Number(durationMs || 0);
    if (!Number.isFinite(ms) || ms <= 0) return '';
    if (ms < 1000) return `${Math.round(ms)}ms`;
    return `${(ms / 1000).toFixed(1)}s`;
}

function formatToolArgumentsJson(args) {
    if (!args || (typeof args === 'object' && Object.keys(args).length === 0)) return '';
    if (typeof args === 'string') return args;
    try {
        return JSON.stringify(args, null, 2);
    } catch (_err) {
        return String(args);
    }
}

function renderStreamingToolTimeline(toolsRoot, messageId) {
    if (!toolsRoot) return;
    const events = accumulatedToolEvents.get(messageId) || [];
    if (events.length === 0) {
        toolsRoot.innerHTML = '';
        return;
    }

    const expandedSet = expandedToolCallIds.get(messageId) || new Set();
    const rowsHtml = events.map((evt, index) => {
        const key = evt.callId || `tool_${index}`;
        const meta = DSH_STREAM_TOOL_META[evt.name] || {
            label: evt.name || '执行工具',
            svg: '<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/>',
        };
        const state = evt.status === 'running' ? 'running' : (evt.isError ? 'error' : 'done');
        const isExpanded = expandedSet.has(key);
        const argPreview = humanizeDshToolSummary(evt.argsSummary || '', evt.arguments);
        const durationLabel = state === 'running' ? '' : formatToolDurationLabel(evt.durationMs);
        const inputText = formatToolArgumentsJson(evt.arguments);
        const outputText = typeof evt.summary === 'string' ? evt.summary.trim() : '';
        const cleanOutLine = humanizeDshToolSummary(outputText.split('\n')[0] || '');
        const hasBody = Boolean(inputText || outputText);
        const summaryDisplay = state === 'error'
            ? (cleanOutLine || argPreview || '执行失败')
            : (argPreview || (state === 'running' ? '正在执行…' : (cleanOutLine || '')));

        return `
            <div class="dsh-tool-row ${isExpanded ? 'is-expanded' : ''}" data-state="${state}" data-call-id="${escapeHtml(key)}">
                <button type="button" class="dsh-tool-row__header" ${hasBody ? '' : 'data-non-expandable="true"'} aria-expanded="${isExpanded ? 'true' : 'false'}">
                    <span class="dsh-tool-row__leading" aria-hidden="true">
                        <svg class="dsh-tool-row__icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${meta.svg}</svg>
                        <svg class="dsh-tool-row__chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="m9 6 6 6-6 6"/></svg>
                    </span>
                    <span class="dsh-tool-row__title ${state === 'running' ? 'dsh-text-shimmer' : ''}">${escapeHtml(meta.label)}</span>
                    ${summaryDisplay ? `<span class="dsh-tool-row__sep" aria-hidden="true"></span><span class="dsh-tool-row__summary ${state === 'running' ? 'dsh-text-shimmer' : ''}">${escapeHtml(summaryDisplay)}</span>` : ''}
                    ${durationLabel ? `<span class="dsh-tool-row__duration">${escapeHtml(durationLabel)}</span>` : ''}
                    <span class="dsh-tool-row__state-dot" aria-hidden="true"></span>
                </button>
                ${hasBody ? `
                    <div class="dsh-tool-row__body">
                        <div class="dsh-tool-io-card">
                            ${inputText ? `<div class="dsh-tool-io-section"><span class="dsh-tool-io-label">输入</span><pre class="dsh-tool-io-text">${escapeHtml(inputText)}</pre></div>` : ''}
                            ${inputText && outputText ? '<div class="dsh-tool-io-divider"></div>' : ''}
                            ${outputText ? `<div class="dsh-tool-io-section"><span class="dsh-tool-io-label">结果</span><pre class="dsh-tool-io-text ${state === 'error' ? 'is-error' : ''}">${escapeHtml(outputText)}</pre></div>` : ''}
                        </div>
                    </div>
                ` : ''}
            </div>
        `;
    }).join('');

    toolsRoot.innerHTML = `<div class="dsh-tool-timeline" data-live="true">${rowsHtml}</div>`;
    toolsRoot.querySelectorAll('.dsh-tool-row__header').forEach((btn) => {
        btn.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            const row = btn.closest('.dsh-tool-row');
            const key = row?.dataset?.callId;
            if (!row || !key || btn.dataset.nonExpandable === 'true') return;
            const nextExpanded = !row.classList.contains('is-expanded');
            row.classList.toggle('is-expanded', nextExpanded);
            btn.setAttribute('aria-expanded', nextExpanded ? 'true' : 'false');
            let set = expandedToolCallIds.get(messageId);
            if (!set) {
                set = new Set();
                expandedToolCallIds.set(messageId, set);
            }
            if (nextExpanded) set.add(key);
            else set.delete(key);
        });
    });
}

export function appendToolStatusEvent(messageId, eventData = {}, context = null) {
    if (!messageId || !eventData) return;
    const initStatus = messageInitializationStatus.get(messageId);
    if (initStatus === 'finalized') return;

    let list = accumulatedToolEvents.get(messageId);
    if (!list) {
        list = [];
        accumulatedToolEvents.set(messageId, list);
    }

    const callId = eventData.callId || `call_${Date.now()}_${list.length}`;
    const name = eventData.toolName || eventData.name || 'tool';
    if (eventData.phase === 'start') {
        const existing = list.find((item) => item.callId === callId);
        if (existing) {
            existing.status = 'running';
            if (eventData.argsSummary) existing.argsSummary = eventData.argsSummary;
            if (eventData.arguments) existing.arguments = eventData.arguments;
        } else {
            list.push({
                callId,
                name,
                arguments: eventData.arguments || {},
                argsSummary: eventData.argsSummary || '',
                summary: '',
                isError: false,
                status: 'running',
                durationMs: 0,
                startedAt: Date.now(),
            });
        }
    } else {
        const matched = list.find((item) => item.callId === callId)
            || list.slice().reverse().find((item) => item.name === name && item.status === 'running');
        if (matched) {
            matched.status = eventData.isError ? 'error' : 'done';
            matched.isError = Boolean(eventData.isError);
            matched.summary = typeof eventData.summary === 'string' ? eventData.summary : matched.summary;
            matched.durationMs = Number(eventData.durationMs || 0) || (matched.startedAt ? Math.max(1, Date.now() - matched.startedAt) : 0);
        } else {
            list.push({
                callId,
                name,
                arguments: eventData.arguments || {},
                argsSummary: eventData.argsSummary || '',
                summary: typeof eventData.summary === 'string' ? eventData.summary : '',
                isError: Boolean(eventData.isError),
                status: eventData.isError ? 'error' : 'done',
                durationMs: Number(eventData.durationMs || 0),
            });
        }
    }

    const storedContext = context || messageContextMap.get(messageId);
    if (storedContext && !isMessageForCurrentView(storedContext)) {
        return;
    }
    const cachedDom = getCachedMessageDom(messageId);
    if (!cachedDom?.contentDiv) return;
    const { toolsRoot } = ensureStreamingRoots(cachedDom.contentDiv);
    const streamingIndicator = cachedDom.contentDiv.querySelector('.streaming-indicator, .thinking-indicator');
    if (streamingIndicator) streamingIndicator.remove();
    renderStreamingToolTimeline(toolsRoot, messageId);
}

function extractTextFromCandidate(candidate) {
    if (typeof candidate === 'string') {
        return candidate;
    }

    if (Array.isArray(candidate)) {
        return candidate
            .map((item) => extractTextFromCandidate(item))
            .filter(Boolean)
            .join('');
    }

    if (candidate && typeof candidate === 'object') {
        if (typeof candidate.text === 'string') {
            return candidate.text;
        }
        if (typeof candidate.content === 'string') {
            return candidate.content;
        }
        if (Array.isArray(candidate.content)) {
            return extractTextFromCandidate(candidate.content);
        }
    }

    return '';
}

function extractTextDeltaFromChunk(chunkData) {
    const candidates = [
        chunkData?.textDelta,
        chunkData?.choices?.[0]?.delta?.content,
        chunkData?.choices?.[0]?.message?.content,
        chunkData?.delta?.content,
        chunkData?.content,
        chunkData?.message?.content,
    ];

    for (const candidate of candidates) {
        const text = extractTextFromCandidate(candidate);
        if (text) return text;
    }

    return typeof chunkData === 'string' ? chunkData : '';
}

function extractReasoningDeltaFromChunk(chunkData) {
    const candidates = [
        chunkData?.reasoningDelta,
        chunkData?.choices?.[0]?.delta?.reasoning_content,
        chunkData?.choices?.[0]?.delta?.reasoning,
        chunkData?.choices?.[0]?.message?.reasoning_content,
        chunkData?.choices?.[0]?.message?.reasoning,
        chunkData?.delta?.reasoning_content,
        chunkData?.delta?.reasoning,
        chunkData?.message?.reasoning_content,
        chunkData?.message?.reasoning,
        chunkData?.reasoning_content,
        chunkData?.reasoning,
    ];

    for (const candidate of candidates) {
        const text = extractTextFromCandidate(candidate);
        if (text) return text;
    }

    return '';
}

function escapeHtml(text) {
    return String(text || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function getReasoningPreviewLines(reasoningContent) {
    return String(reasoningContent || '')
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean)
        .slice(-3);
}

function getReasoningClockNow() {
    return typeof performance !== 'undefined' && typeof performance.now === 'function'
        ? performance.now()
        : Date.now();
}

function formatReasoningDuration(elapsedMs) {
    const safeElapsedMs = Math.max(100, Number(elapsedMs) || 100);
    return `${(safeElapsedMs / 1000).toFixed(1)} 秒`;
}

function formatReasoningElapsed(messageId) {
    const startedAt = reasoningStartTimes.get(messageId);
    if (!startedAt) {
        return '0.1 秒';
    }
    return formatReasoningDuration(getReasoningClockNow() - startedAt);
}

function normalizeReasoningElapsedText(value) {
    if (typeof value !== 'string') {
        return '';
    }
    return value.trim();
}

function resolveFinalReasoningElapsedText(messageId, finalPayload) {
    const payloadElapsed = normalizeReasoningElapsedText(finalPayload?.reasoningElapsed)
        || normalizeReasoningElapsedText(finalPayload?.reasoning_elapsed)
        || normalizeReasoningElapsedText(finalPayload?.reasoningElapsedText)
        || normalizeReasoningElapsedText(finalPayload?.reasoning_elapsed_text);
    if (payloadElapsed) {
        return payloadElapsed;
    }

    const startedAt = reasoningStartTimes.get(messageId);
    if (!startedAt) {
        return '';
    }
    return formatReasoningDuration(getReasoningClockNow() - startedAt);
}

function createStableReasoningBubble(messageId) {
    const bubble = document.createElement('div');
    bubble.className = 'native-reasoning-bubble reasoning-bubble collapsible unistudy-live-reasoning-bubble';
    bubble.dataset.thoughtTitle = '原生思维链';

    const header = document.createElement('div');
    header.className = 'unistudy-thought-chain-header unistudy-live-reasoning-header';
    header.setAttribute('role', 'button');
    header.setAttribute('tabindex', '0');
    header.setAttribute('aria-expanded', 'false');

    const icon = document.createElement('span');
    icon.className = 'unistudy-thought-chain-icon unistudy-live-reasoning-icon';
    icon.innerHTML = '<svg class="dsh-disclosure-icon-idle" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5a3 3 0 1 0-5.997.125 4 4 0 0 0-2.526 5.77 4 4 0 0 0 .556 6.588A4 4 0 1 0 12 18Z" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/><path d="M12 5a3 3 0 1 1 5.997.125 4 4 0 0 1 2.526 5.77 4 4 0 0 1-.556 6.588A4 4 0 1 1 12 18Z" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg>';

    const textWrap = document.createElement('span');
    textWrap.className = 'unistudy-live-reasoning-text-wrap';

    const titleRow = document.createElement('span');
    titleRow.className = 'unistudy-live-reasoning-title-row';

    const label = document.createElement('span');
    label.className = 'unistudy-thought-chain-label unistudy-live-reasoning-label';
    label.textContent = 'AI 正在思考';

    const preview = document.createElement('span');
    preview.className = 'unistudy-live-reasoning-preview';

    const toggleIcon = document.createElement('span');
    toggleIcon.className = 'unistudy-live-reasoning-toggle';
    toggleIcon.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';

    const content = document.createElement('div');
    content.className = 'unistudy-thought-chain-collapsible-content';

    const body = document.createElement('div');
    body.className = 'unistudy-thought-chain-body unistudy-live-reasoning-body';

    titleRow.appendChild(label);
    textWrap.appendChild(titleRow);
    textWrap.appendChild(preview);
    header.appendChild(icon);
    header.appendChild(textWrap);
    header.appendChild(toggleIcon);
    content.appendChild(body);
    bubble.appendChild(header);
    bubble.appendChild(content);

    const applyExpandedState = (expanded) => {
        reasoningExpandedState.set(messageId, expanded);
        bubble.classList.toggle('expanded', expanded);
        header.setAttribute('aria-expanded', expanded ? 'true' : 'false');
    };

    const shouldIgnoreToggleTarget = (target) => {
        if (!target || typeof target.closest !== 'function') {
            return false;
        }

        if (bubble.classList.contains('expanded') && target.closest('.unistudy-thought-chain-collapsible-content')) {
            return true;
        }

        return Boolean(target.closest('a, button, input, textarea, select, [contenteditable="true"]'));
    };

    const toggleExpanded = (event) => {
        if (shouldIgnoreToggleTarget(event?.target)) {
            return false;
        }
        event?.preventDefault?.();
        event?.stopPropagation?.();
        applyExpandedState(!bubble.classList.contains('expanded'));
        return true;
    };

    let pointerHandled = false;
    bubble.addEventListener('pointerdown', (event) => {
        pointerHandled = toggleExpanded(event) === true;
    }, true);
    bubble.addEventListener('click', (event) => {
        if (pointerHandled) {
            pointerHandled = false;
            event.preventDefault();
            event.stopPropagation();
            return;
        }
        toggleExpanded(event);
    }, true);
    header.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' || event.key === ' ') {
            toggleExpanded(event);
        }
    });

    applyExpandedState(reasoningExpandedState.get(messageId) === true);
    return bubble;
}

function getOrCreateStableReasoningBubble(reasoningRoot, messageId) {
    let bubble = reasoningRoot.querySelector('.unistudy-live-reasoning-bubble');
    if (!bubble) {
        reasoningRoot.textContent = '';
        bubble = createStableReasoningBubble(messageId);
        reasoningRoot.appendChild(bubble);
    }
    return bubble;
}

function renderStreamingReasoning(reasoningRoot, messageId) {
    const reasoningContent = accumulatedStreamReasoning.get(messageId) || '';
    if (!reasoningContent.trim()) {
        reasoningRoot.innerHTML = '';
        return;
    }

    const bubble = getOrCreateStableReasoningBubble(reasoningRoot, messageId);
    const isExpanded = reasoningExpandedState.get(messageId) === true;
    bubble.classList.toggle('expanded', isExpanded);
    bubble.querySelector('.unistudy-live-reasoning-header')?.setAttribute('aria-expanded', isExpanded ? 'true' : 'false');

    const label = bubble.querySelector('.unistudy-live-reasoning-label');
    if (label) {
        label.textContent = `思考中（用时 ${formatReasoningElapsed(messageId)}）`;
    }

    const preview = bubble.querySelector('.unistudy-live-reasoning-preview');
    const raw = reasoningContent.trim();
    const reasoningSig = `${raw.length}:${raw.slice(-24)}`;
    if (preview && preview.dataset.renderedSig !== reasoningSig) {
        preview.dataset.renderedSig = reasoningSig;
        const lines = getReasoningPreviewLines(reasoningContent);
        preview.innerHTML = lines.map((line) => `<span>${escapeHtml(line)}</span>`).join('');
        preview.style.setProperty('--reasoning-preview-lines', String(Math.max(1, Math.min(lines.length, 3))));
    }

    const body = bubble.querySelector('.unistudy-live-reasoning-body');
    if (body && body.dataset.renderedSig !== reasoningSig) {
        body.dataset.renderedSig = reasoningSig;
        body.innerHTML = refs.markedInstance.parse(escapeReasoningMarkdownOutsideCode(raw));
    }
}

function updateLiveReasoningElapsedLabel(messageId) {
    if (!reasoningStartTimes.has(messageId) || messageInitializationStatus.get(messageId) !== 'ready') {
        return false;
    }

    const context = messageContextMap.get(messageId);
    if (!isMessageForCurrentView(context)) {
        return true;
    }

    const cachedDom = getCachedMessageDom(messageId);
    const label = cachedDom?.contentDiv?.querySelector(
        '.unistudy-live-reasoning-bubble:not(.is-complete) .unistudy-live-reasoning-label'
    );
    if (!label) {
        return true;
    }

    label.textContent = `思考中（用时 ${formatReasoningElapsed(messageId)}）`;
    return true;
}

function stopReasoningElapsedTicker(messageId) {
    if (!reasoningTickerTimers.has(messageId)) {
        return;
    }

    const timerId = reasoningTickerTimers.get(messageId);
    clearInterval(timerId);
    reasoningTickerTimers.delete(messageId);
}

function startReasoningElapsedTicker(messageId) {
    if (reasoningTickerTimers.has(messageId) || typeof setInterval !== 'function') {
        return;
    }

    const timerId = setInterval(() => {
        if (!updateLiveReasoningElapsedLabel(messageId)) {
            stopReasoningElapsedTicker(messageId);
        }
    }, 250);
    timerId?.unref?.();
    reasoningTickerTimers.set(messageId, timerId);
}

function getOrCreateStreamSegmentState(messageId) {
    let state = streamSegmentStates.get(messageId);
    if (!state) {
        state = {
            stableCutoff: 0,
            stableRenderedCutoff: 0,
            stableBlocks: [],
            stableBlockSeq: 0,
            stableHtml: '',
            lastTailText: '',
        };
        streamSegmentStates.set(messageId, state);
    }
    return state;
}

function resetStableBlockState(segmentState) {
    segmentState.stableRenderedCutoff = 0;
    segmentState.stableBlocks = [];
    segmentState.stableBlockSeq = 0;
    segmentState.stableHtml = '';
}

function parseStreamTail(text) {
    if (typeof refs.parseTail === 'function') {
        return refs.parseTail(text);
    }
    const processedText = applyStreamingPreprocessors(text);
    return refs.markedInstance?.parse ? refs.markedInstance.parse(processedText) : processedText;
}

function appendStableBlockFragment(stableRoot, segmentState, sourceText, html) {
    if (!stableRoot || !sourceText) return null;

    const id = `stream-stable-block-${segmentState.stableBlockSeq++}`;
    const start = segmentState.stableRenderedCutoff;
    const end = start + sourceText.length;

    const blockEl = document.createElement('div');
    blockEl.className = 'unistudy-stream-stable-block';
    blockEl.dataset.unistudyStreamStableBlock = 'true';
    blockEl.dataset.vcpBlockKey = id;
    blockEl.dataset.vcpStableStart = String(start);
    blockEl.dataset.vcpStableEnd = String(end);
    blockEl.innerHTML = html;

    stableRoot.appendChild(blockEl);
    if (typeof refs.processRenderedContent === 'function') {
        refs.processRenderedContent(blockEl);
    }

    const record = { id, start, end, source: sourceText, html, element: blockEl };
    segmentState.stableBlocks.push(record);
    segmentState.stableRenderedCutoff = end;
    segmentState.stableHtml += html;
    return record;
}

function appendNewStableRange(stableRoot, segmentState, textForRendering, nextStableCutoff) {
    if (nextStableCutoff <= segmentState.stableRenderedCutoff) return [];

    if (segmentState.stableRenderedCutoff > nextStableCutoff) {
        stableRoot.textContent = '';
        resetStableBlockState(segmentState);
    }

    const sourceText = textForRendering.slice(segmentState.stableRenderedCutoff, nextStableCutoff);
    if (!sourceText) return [];

    const processedStableText = applyStreamingPreprocessors(sourceText);
    const stableHtml = refs.markedInstance.parse(processedStableText);
    const record = appendStableBlockFragment(stableRoot, segmentState, sourceText, stableHtml);
    return record ? [record] : [];
}

function restoreStableBlocksForRecreatedDom(stableRoot, segmentState) {
    if (!stableRoot || !segmentState.stableBlocks || segmentState.stableBlocks.length === 0) {
        return false;
    }

    const allMountedHere = segmentState.stableBlocks.every(
        (record) => record.element?.isConnected && record.element.parentNode === stableRoot,
    );
    if (allMountedHere) return false;

    stableRoot.replaceChildren();
    for (const record of segmentState.stableBlocks) {
        const blockEl = document.createElement('div');
        blockEl.className = 'unistudy-stream-stable-block';
        blockEl.dataset.unistudyStreamStableBlock = 'true';
        blockEl.dataset.vcpBlockKey = record.id;
        blockEl.dataset.vcpStableStart = String(record.start);
        blockEl.dataset.vcpStableEnd = String(record.end);
        blockEl.innerHTML = record.html;
        stableRoot.appendChild(blockEl);
        record.element = blockEl;
        if (typeof refs.processRenderedContent === 'function') {
            refs.processRenderedContent(blockEl);
        }
    }
    return true;
}

function startsWithAt(text, index, token) {
    return text.startsWith(token, index);
}

function getToolResultMarkerAt(text, index) {
    for (const marker of TOOL_RESULT_MARKERS) {
        if (startsWithAt(text, index, marker.start)) {
            return marker;
        }
    }
    return null;
}

function findFenceOpeningAt(text, startIndex) {
    const lineStart = startIndex === 0 ? 0 : text.lastIndexOf('\n', startIndex - 1) + 1;
    const prefix = text.slice(lineStart, startIndex);
    if (!/^[ \t]{0,3}$/.test(prefix)) return null;
    const match = text.slice(startIndex).match(/^(`{3,}|~{3,})([^\n]*)/);
    if (!match) return null;
    return { markerChar: match[1][0], markerLength: match[1].length };
}

function findMatchingFenceEnd(text, startIndex) {
    const opening = findFenceOpeningAt(text, startIndex);
    if (!opening) return -1;
    const openEnd = text.indexOf('\n', startIndex);
    if (openEnd === -1) return -1;

    let lineStart = openEnd + 1;
    while (lineStart <= text.length) {
        const lineEndIndex = text.indexOf('\n', lineStart);
        const lineEnd = lineEndIndex === -1 ? text.length : lineEndIndex;
        const line = text.slice(lineStart, lineEnd);
        const closeMatch = line.match(/^[ \t]{0,3}(`{3,}|~{3,})[ \t]*$/);
        if (
            closeMatch
            && closeMatch[1][0] === opening.markerChar
            && closeMatch[1].length >= opening.markerLength
        ) {
            return lineEndIndex === -1 ? text.length : lineEndIndex + 1;
        }
        if (lineEndIndex === -1) break;
        lineStart = lineEndIndex + 1;
    }

    return -1;
}

function isLineOnlyToken(text, tokenStart, tokenLength) {
    const lineStart = tokenStart === 0 ? 0 : text.lastIndexOf('\n', tokenStart - 1) + 1;
    const lineEndIndex = text.indexOf('\n', tokenStart + tokenLength);
    const lineEnd = lineEndIndex === -1 ? text.length : lineEndIndex;
    const before = text.slice(lineStart, tokenStart);
    const after = text.slice(tokenStart + tokenLength, lineEnd);
    return before.trim() === '' && after.trim() === '';
}

function findDisplayMathBlockEnd(text, startIndex, openDelimiter, closeDelimiter = openDelimiter) {
    if (!isLineOnlyToken(text, startIndex, openDelimiter.length)) {
        return -1;
    }

    let searchIndex = startIndex + openDelimiter.length;
    while (searchIndex < text.length) {
        const closeIndex = text.indexOf(closeDelimiter, searchIndex);
        if (closeIndex === -1) return -1;

        if (isLineOnlyToken(text, closeIndex, closeDelimiter.length)) {
            const lineEnd = text.indexOf('\n', closeIndex + closeDelimiter.length);
            return lineEnd === -1 ? text.length : lineEnd + 1;
        }

        searchIndex = closeIndex + closeDelimiter.length;
    }

    return -1;
}

function findLineDelimitedBlockStart(text, startIndex, startRegex) {
    startRegex.lastIndex = startIndex;
    const match = startRegex.exec(text);
    startRegex.lastIndex = 0;
    return match ? match.index : -1;
}

function findLineDelimitedBlockEnd(text, startIndex, endRegex) {
    endRegex.lastIndex = startIndex;
    const match = endRegex.exec(text);
    endRegex.lastIndex = 0;
    return match ? match.index + match[0].length : -1;
}

function findRoleDividerSectionEnd(text, startIndex) {
    ROLE_DIVIDER_REGEX.lastIndex = startIndex;
    const startMatch = ROLE_DIVIDER_REGEX.exec(text);
    ROLE_DIVIDER_REGEX.lastIndex = 0;
    if (!startMatch || startMatch.index !== startIndex || startMatch[1]) {
        return -1;
    }
    const role = startMatch[2];
    const endToken = `<<<[END_ROLE_DIVIDE_${role}]>>>`;
    const endIndex = text.indexOf(endToken, startIndex + startMatch[0].length);
    return endIndex === -1 ? -1 : endIndex + endToken.length;
}

function findParagraphStableCutoff(text, floorOffset) {
    const recentBoundaries = [];
    const retainedBoundaryCount = STREAM_PARAGRAPH_SAFETY_BLOCKS + 1;
    let searchIndex = Math.max(0, floorOffset);

    while (searchIndex < text.length) {
        const boundaryIndex = text.indexOf('\n\n', searchIndex);
        if (boundaryIndex === -1) break;
        const cutoff = boundaryIndex + 2;
        if (cutoff > floorOffset) {
            recentBoundaries.push(cutoff);
            if (recentBoundaries.length > retainedBoundaryCount) recentBoundaries.shift();
        }
        searchIndex = cutoff;
    }

    return recentBoundaries.length < retainedBoundaryCount
        ? floorOffset
        : recentBoundaries[0];
}

function findHtmlTagEnd(text, tagStart) {
    let quote = null;
    for (let i = tagStart + 1; i < text.length; i++) {
        const char = text[i];
        if (quote) {
            if (char === quote) quote = null;
            continue;
        }
        if (char === '"' || char === "'") {
            quote = char;
            continue;
        }
        if (char === '>') return i;
    }
    return -1;
}

function parseHtmlTagToken(text, tagStart) {
    if (startsWithAt(text, tagStart, '<!--')) {
        return { type: 'comment' };
    }
    const tagEnd = findHtmlTagEnd(text, tagStart);
    if (tagEnd === -1) return { type: 'incomplete' };

    const trimmed = text.slice(tagStart + 1, tagEnd).trim();
    if (!trimmed) return { type: 'unknown', tagEnd };
    if (trimmed[0] === '!' || trimmed[0] === '?') return { type: 'declaration', tagEnd };

    const isClosing = trimmed[0] === '/';
    const nameSource = isClosing ? trimmed.slice(1).trimStart() : trimmed;
    const nameMatch = nameSource.match(/^([a-zA-Z][a-zA-Z0-9:-]*)/);
    if (!nameMatch) return { type: 'unknown', tagEnd };

    return {
        type: 'tag',
        tagEnd,
        name: nameMatch[1].toLowerCase(),
        isClosing,
        isSelfClosing: /\/\s*$/.test(trimmed),
    };
}

function popHtmlIslandStack(stack, tagName) {
    const topIndex = stack.lastIndexOf(tagName);
    if (topIndex === -1) return false;
    stack.splice(topIndex);
    return true;
}

function isBareDivIslandLineStart(text, tagStart) {
    const lineStart = tagStart === 0 ? 0 : text.lastIndexOf('\n', tagStart - 1) + 1;
    return text.slice(lineStart, tagStart).trim() === '';
}

function scanBareDivIslandEnd(text, startIndex) {
    const stack = [];
    let index = startIndex;
    const lowerText = text.toLowerCase();

    while (index < text.length) {
        if (index - startIndex > HTML_ISLAND_MAX_CHARS) {
            return { end: -1, blocked: true, abandoned: true };
        }
        const tagStart = text.indexOf('<', index);
        if (tagStart === -1) return { end: -1, blocked: true };
        if (tagStart - startIndex > HTML_ISLAND_MAX_CHARS) {
            return { end: -1, blocked: true, abandoned: true };
        }

        if (startsWithAt(text, tagStart, '<!--')) {
            const commentEnd = text.indexOf('-->', tagStart + 4);
            if (commentEnd === -1) return { end: -1, blocked: true };
            index = commentEnd + 3;
            continue;
        }

        const token = parseHtmlTagToken(text, tagStart);
        if (token.type === 'incomplete') return { end: -1, blocked: true };
        if (token.type !== 'tag') {
            index = (token.tagEnd ?? tagStart) + 1;
            continue;
        }

        const { name, tagEnd, isClosing, isSelfClosing } = token;
        if (isClosing) {
            popHtmlIslandStack(stack, name);
            index = tagEnd + 1;
            if (stack.length === 0) return { end: index, blocked: false };
            continue;
        }

        const shouldPush = !isSelfClosing && !HTML_VOID_TAGS.has(name) && HTML_ISLAND_STACK_TAGS.has(name);
        if (!shouldPush) {
            index = tagEnd + 1;
            continue;
        }

        stack.push(name);
        if (stack.length > HTML_ISLAND_MAX_STACK_DEPTH) {
            return { end: -1, blocked: true, abandoned: true };
        }
        index = tagEnd + 1;

        if (HTML_RAWTEXT_TAGS.has(name)) {
            const rawTextCloseStart = lowerText.indexOf(`</${name}`, index);
            if (rawTextCloseStart === -1) return { end: -1, blocked: true };
            const rawTextCloseToken = parseHtmlTagToken(text, rawTextCloseStart);
            if (rawTextCloseToken.type === 'incomplete') return { end: -1, blocked: true };
            if (rawTextCloseToken.type === 'tag' && rawTextCloseToken.isClosing && rawTextCloseToken.name === name) {
                popHtmlIslandStack(stack, name);
                index = rawTextCloseToken.tagEnd + 1;
                if (stack.length === 0) return { end: index, blocked: false };
            } else {
                index = rawTextCloseStart + 2;
            }
        }
    }

    return { end: -1, blocked: true };
}

function findBareDivIslandStableCutoff(text, startOffset = 0, codeDomains = []) {
    if (typeof text !== 'string') {
        return { cutoff: startOffset, blocked: false };
    }

    let index = Math.max(0, startOffset);
    let cutoff = startOffset;
    let codeDomainIndex = 0;

    while (codeDomainIndex < codeDomains.length && codeDomains[codeDomainIndex].end <= index) {
        codeDomainIndex += 1;
    }

    while (index < text.length) {
        const tagStart = text.indexOf('<', index);
        if (tagStart === -1) break;

        while (codeDomainIndex < codeDomains.length && codeDomains[codeDomainIndex].end <= tagStart) {
            codeDomainIndex += 1;
        }
        const containingCodeDomain = codeDomains[codeDomainIndex];
        if (containingCodeDomain && tagStart >= containingCodeDomain.start && tagStart < containingCodeDomain.end) {
            index = containingCodeDomain.end;
            continue;
        }

        if (startsWithAt(text, tagStart, '<!--')) {
            const commentEnd = text.indexOf('-->', tagStart + 4);
            if (commentEnd === -1) return { cutoff, blocked: true };
            index = commentEnd + 3;
            continue;
        }

        const token = parseHtmlTagToken(text, tagStart);
        if (token.type === 'incomplete') return { cutoff, blocked: true };
        if (token.type !== 'tag') {
            index = (token.tagEnd ?? tagStart) + 1;
            continue;
        }

        if (!token.isClosing && token.name === 'div' && !token.isSelfClosing && isBareDivIslandLineStart(text, tagStart)) {
            const island = scanBareDivIslandEnd(text, tagStart);
            if (island.end > tagStart) {
                cutoff = island.end;
                index = island.end;
                continue;
            }
            return { cutoff, blocked: true, abandoned: island.abandoned === true };
        }

        index = token.tagEnd + 1;
    }

    return { cutoff, blocked: false };
}

export function findExplicitStablePrefix(text, startOffset = 0) {
    let index = Math.max(0, startOffset);
    let stableCutoff = startOffset;
    let paragraphFloor = startOffset;
    let blockedByUnclosedExplicitBlock = false;
    const codeDomains = collectMarkdownCodeDomains(text, {
        includeUnclosedInline: true,
    });
    let codeDomainIndex = 0;

    while (codeDomainIndex < codeDomains.length && codeDomains[codeDomainIndex].end <= index) {
        codeDomainIndex += 1;
    }

    while (index < text.length) {
        while (codeDomainIndex < codeDomains.length && codeDomains[codeDomainIndex].end <= index) {
            codeDomainIndex += 1;
        }
        const codeDomain = codeDomains[codeDomainIndex];
        if (codeDomain && index >= codeDomain.start && index < codeDomain.end) {
            if (!codeDomain.closed) {
                blockedByUnclosedExplicitBlock = true;
                break;
            }
            if (codeDomain.kind === 'fence') {
                stableCutoff = Math.max(stableCutoff, codeDomain.end);
                paragraphFloor = Math.max(paragraphFloor, codeDomain.end);
            }
            index = codeDomain.end;
            codeDomainIndex += 1;
            continue;
        }

        if ((text[index] === '`' || text[index] === '~') && findFenceOpeningAt(text, index)) {
            const fenceEnd = findMatchingFenceEnd(text, index);
            if (fenceEnd === -1) {
                blockedByUnclosedExplicitBlock = true;
                break;
            }
            stableCutoff = fenceEnd;
            paragraphFloor = fenceEnd;
            index = fenceEnd;
            continue;
        }

        if (startsWithAt(text, index, '$$') && isLineOnlyToken(text, index, 2)) {
            const mathEnd = findDisplayMathBlockEnd(text, index, '$$');
            if (mathEnd === -1) {
                blockedByUnclosedExplicitBlock = true;
                break;
            }
            stableCutoff = mathEnd;
            paragraphFloor = mathEnd;
            index = mathEnd;
            continue;
        }

        if (startsWithAt(text, index, '\\[') && isLineOnlyToken(text, index, 2)) {
            const mathEnd = findDisplayMathBlockEnd(text, index, '\\[', '\\]');
            if (mathEnd === -1) {
                blockedByUnclosedExplicitBlock = true;
                break;
            }
            stableCutoff = mathEnd;
            paragraphFloor = mathEnd;
            index = mathEnd;
            continue;
        }

        if (startsWithAt(text, index, TOOL_REQUEST_START)) {
            const endIndex = text.indexOf(TOOL_REQUEST_END, index + TOOL_REQUEST_START.length);
            if (endIndex === -1) {
                blockedByUnclosedExplicitBlock = true;
                break;
            }
            stableCutoff = endIndex + TOOL_REQUEST_END.length;
            paragraphFloor = stableCutoff;
            index = stableCutoff;
            continue;
        }

        const toolResultMarker = getToolResultMarkerAt(text, index);
        if (toolResultMarker) {
            const endIndex = text.indexOf(toolResultMarker.end, index + toolResultMarker.start.length);
            if (endIndex === -1) {
                blockedByUnclosedExplicitBlock = true;
                break;
            }
            stableCutoff = endIndex + toolResultMarker.end.length;
            paragraphFloor = stableCutoff;
            index = stableCutoff;
            continue;
        }

        if (startsWithAt(text, index, '<<<[ROLE_DIVIDE_')) {
            const sectionEnd = findRoleDividerSectionEnd(text, index);
            if (sectionEnd === -1) {
                blockedByUnclosedExplicitBlock = true;
                break;
            }
            stableCutoff = sectionEnd;
            paragraphFloor = stableCutoff;
            index = stableCutoff;
            continue;
        }

        if (startsWithAt(text, index, DESKTOP_PUSH_START)) {
            const endIndex = text.indexOf(DESKTOP_PUSH_END, index + DESKTOP_PUSH_START.length);
            if (endIndex === -1) {
                blockedByUnclosedExplicitBlock = true;
                break;
            }
            stableCutoff = endIndex + DESKTOP_PUSH_END.length;
            paragraphFloor = stableCutoff;
            index = stableCutoff;
            continue;
        }

        if (startsWithAt(text, index, DAILY_NOTE_START)) {
            const endIndex = text.indexOf(DAILY_NOTE_END, index + DAILY_NOTE_START.length);
            if (endIndex === -1) {
                blockedByUnclosedExplicitBlock = true;
                break;
            }
            stableCutoff = endIndex + DAILY_NOTE_END.length;
            paragraphFloor = stableCutoff;
            index = stableCutoff;
            continue;
        }

        if (findLineDelimitedBlockStart(text, index, THOUGHT_CHAIN_START_LINE_REGEX) === index) {
            const thoughtEnd = findLineDelimitedBlockEnd(text, index, THOUGHT_CHAIN_END_LINE_REGEX);
            if (thoughtEnd === -1) {
                blockedByUnclosedExplicitBlock = true;
                break;
            }
            stableCutoff = thoughtEnd;
            paragraphFloor = thoughtEnd;
            index = thoughtEnd;
            continue;
        }

        if (startsWithAt(text, index, MARKDOWN_SECTION_BREAK_TOKEN)) {
            if (isLineOnlyToken(text, index, MARKDOWN_SECTION_BREAK_TOKEN.length)) {
                stableCutoff = index + MARKDOWN_SECTION_BREAK_TOKEN.length;
                paragraphFloor = stableCutoff;
            }
            index += MARKDOWN_SECTION_BREAK_TOKEN.length;
            continue;
        }

        if (findLineDelimitedBlockStart(text, index, THINK_START_REGEX) === index) {
            const thinkEnd = findLineDelimitedBlockEnd(text, index, THINK_END_REGEX);
            if (thinkEnd === -1) {
                blockedByUnclosedExplicitBlock = true;
                break;
            }
            stableCutoff = thinkEnd;
            paragraphFloor = thinkEnd;
            index = thinkEnd;
            continue;
        }

        index += 1;
    }

    if (blockedByUnclosedExplicitBlock) {
        return stableCutoff;
    }

    const divIslandResult = findBareDivIslandStableCutoff(text, paragraphFloor, codeDomains);
    if (divIslandResult.cutoff > stableCutoff) {
        stableCutoff = divIslandResult.cutoff;
        paragraphFloor = divIslandResult.cutoff;
    }

    if (divIslandResult.blocked) {
        return stableCutoff;
    }

    const paragraphCutoff = findParagraphStableCutoff(text, paragraphFloor);
    return Math.max(stableCutoff, paragraphCutoff);
}

/**
 * Get or refresh cached DOM references for a message.
 */
function getCachedMessageDom(messageId) {
    let cached = messageDomCache.get(messageId);

    if (cached) {
        // Verify that the cached DOM nodes are still attached.
        if (cached.messageItem.isConnected) {
            return cached;
        }
        // Drop invalid DOM cache entries.
        messageDomCache.delete(messageId);
    }
    // Re-query the DOM and refresh the cache.
    const { chatMessagesDiv } = refs;
    const messageItem = chatMessagesDiv.querySelector(`.message-item[data-message-id="${messageId}"]`);
    
    if (!messageItem) return null;
    
    const contentDiv = messageItem.querySelector('.md-content');
    if (!contentDiv) return null;
    
    cached = { messageItem, contentDiv };
    messageDomCache.set(messageId, cached);
    
    return cached;
}

/**
 * Sets up onload and onerror handlers for an emoticon image to fix its URL on error
 * and prevent flickering by controlling its visibility.
 * @param {HTMLImageElement} img The image element.
 */
function setupEmoticonHandlers(img) {
    img.onload = function() {
        this.style.visibility = 'visible';
        this.onload = null;
        this.onerror = null;
    };
    
    img.onerror = function() {
        // If a fix was already attempted, make it visible (as a broken image) and stop.
        if (this.dataset.emoticonFixAttempted === 'true') {
            this.style.visibility = 'visible';
            this.onload = null;
            this.onerror = null;
            return;
        }
        this.dataset.emoticonFixAttempted = 'true';
        
        const fixedSrc = refs.emoticonUrlFixer.fixEmoticonUrl(this.src);
        if (fixedSrc !== this.src) {
            this.src = fixedSrc; // This will re-trigger either onload or onerror
        } else {
            // If the URL can't be fixed, show the broken image and clean up handlers.
            this.style.visibility = 'visible';
            this.onload = null;
            this.onerror = null;
        }
    };
}

function processStreamTailImages(container) {
    if (!refs.emoticonUrlFixer || !container) return;

    const newImages = container.querySelectorAll('img[src*=\"\u8868\u60c5\u5305\"]:not([data-emoticon-handler-attached])');

    newImages.forEach(img => {
        img.dataset.emoticonHandlerAttached = 'true';
        img.style.visibility = 'hidden';

        if (img.complete && img.naturalWidth > 0) {
            img.style.visibility = 'visible';
        } else {
            setupEmoticonHandlers(img);
        }
    });
}

function cleanupRuntimeNode(node) {
    if (!node || node.nodeType !== 1) return;

    try {
        if (typeof refs.cleanupPreviewsInContent === 'function') {
            refs.cleanupPreviewsInContent(node);
        }
    } catch (error) {
        console.debug('[StreamManager] Preview cleanup skipped during morphdom discard:', error);
    }

    try {
        if (typeof refs.cleanupAnimationsInContent === 'function') {
            refs.cleanupAnimationsInContent(node);
        }
    } catch (error) {
        console.debug('[StreamManager] Animation cleanup skipped during morphdom discard:', error);
    }
}

function isActivePreviewElement(element) {
    return element?.classList?.contains('unistudy-html-preview-container')
        && element.classList.contains('preview-mode');
}

function hasAnyClass(el, classNames) {
    return !!el?.classList && classNames.some((className) => el.classList.contains(className));
}

function hasAnyAttribute(el, attrNames) {
    return !!el?.hasAttribute && attrNames.some((attrName) => el.hasAttribute(attrName));
}

function shouldPreserveStreamElement(fromEl, toEl) {
    if (!fromEl || fromEl.nodeType !== 1) return false;
    if (isActivePreviewElement(fromEl)) return true;
    if (hasAnyClass(fromEl, STREAM_PRESERVED_BLOCK_CLASSES)) return true;
    if (hasAnyAttribute(fromEl, STREAM_PRESERVED_CHILD_ATTRS)) return true;
    if (fromEl.tagName === 'CODE' && fromEl.classList.contains('hljs')) return true;
    if (
        fromEl.classList.contains('vcp-stream-code-line')
        && fromEl.dataset.vcpStreamCodeHighlighted === 'true'
        && toEl?.dataset?.vcpStreamCodeCompleted === 'true'
    ) {
        return true;
    }
    if (fromEl.closest?.('.katex')) return true;
    return false;
}

function shouldSkipStreamChildren(fromEl) {
    if (!fromEl || fromEl.nodeType !== 1) return false;
    if (isActivePreviewElement(fromEl)) return true;
    if (hasAnyClass(fromEl, STREAM_PRESERVED_BLOCK_CLASSES)) return true;
    if (hasAnyAttribute(fromEl, STREAM_PRESERVED_CHILD_ATTRS)) return true;
    if (fromEl.tagName === 'PRE' && fromEl.dataset.rawContent) return true;
    return false;
}

function preserveDynamicStreamState(fromEl, toEl) {
    if (!fromEl || !toEl || fromEl.nodeType !== 1 || toEl.nodeType !== 1) return;
    if (fromEl.classList.contains('expanded')) toEl.classList.add('expanded');
    if (fromEl.classList.contains('is-expanded')) toEl.classList.add('is-expanded');
    if (fromEl.classList.contains('preview-mode')) toEl.classList.add('preview-mode');
    if (fromEl.dataset.vcpInteractive === 'true') toEl.dataset.vcpInteractive = 'true';
    if (fromEl.dataset.vcpBlockType) toEl.dataset.vcpBlockType = fromEl.dataset.vcpBlockType;
    if (fromEl.dataset.vcpKey) toEl.dataset.vcpKey = fromEl.dataset.vcpKey;
    if (fromEl.dataset.vcpStreamCodeAnimated === 'true') toEl.dataset.vcpStreamCodeAnimated = 'true';
    if (fromEl.dataset.vcpStreamCodeHighlighted === 'true') toEl.dataset.vcpStreamCodeHighlighted = 'true';
}

function highlightCompletedStreamingCodeLine(lineElement) {
    if (!lineElement || lineElement.dataset.vcpStreamCodeHighlighted === 'true') return;
    const syntaxHighlighter = refs.hljs || (typeof window !== 'undefined' ? window.hljs : null);
    if (!syntaxHighlighter) return;

    const codeElement = lineElement.closest('code');
    const languageClass = codeElement
        ? Array.from(codeElement.classList).find((className) => className.startsWith('language-'))
        : '';
    const language = languageClass ? languageClass.slice('language-'.length) : '';
    const lineText = lineElement.textContent === '\u200b' ? '' : (lineElement.textContent || '');

    try {
        let highlightedHtml = '';
        if (lineText && language && syntaxHighlighter.getLanguage?.(language)) {
            highlightedHtml = syntaxHighlighter.highlight(lineText, {
                language,
                ignoreIllegals: true,
            }).value;
        } else if (lineText && typeof syntaxHighlighter.highlightAuto === 'function') {
            highlightedHtml = syntaxHighlighter.highlightAuto(lineText).value;
        }
        if (highlightedHtml) {
            lineElement.innerHTML = highlightedHtml;
        }
        lineElement.dataset.vcpStreamCodeHighlighted = 'true';
    } catch (_error) {
        lineElement.dataset.vcpStreamCodeHighlighted = 'true';
    }
}

function playStreamingCodeLineSweep(lineElement, delayMs = 0) {
    if (!lineElement || typeof lineElement.animate !== 'function') return;
    if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;

    const isLightTheme = document?.body?.classList?.contains('light-theme');
    const baseColor = isLightTheme ? '#333333' : '#abb2bf';
    const colorSweep = isLightTheme
        ? 'linear-gradient(90deg, transparent 0%, transparent 24%, #0077b6 37%, #6f42c1 46%, #d63384 54%, #b26a00 63%, #238636 70%, transparent 82%, transparent 100%)'
        : 'linear-gradient(90deg, transparent 0%, transparent 24%, #61dafb 37%, #c678dd 46%, #ff79c6 54%, #e5c07b 63%, #98c379 70%, transparent 82%, transparent 100%)';
    const baseLayer = `linear-gradient(${baseColor}, ${baseColor})`;

    lineElement.style.backgroundImage = `${colorSweep}, ${baseLayer}`;
    lineElement.style.backgroundSize = '210% 100%, 100% 100%';
    lineElement.style.backgroundRepeat = 'no-repeat, no-repeat';
    lineElement.classList.add('vcp-stream-code-line--sweeping');
    lineElement.style.webkitBackgroundClip = 'text';
    lineElement.style.backgroundClip = 'text';
    lineElement.style.webkitTextFillColor = 'transparent';
    lineElement.style.color = 'transparent';

    const animation = lineElement.animate([
        { backgroundPosition: '110% 50%, 0 0' },
        { backgroundPosition: '78% 50%, 0 0', offset: 0.16 },
        { backgroundPosition: '52% 50%, 0 0', offset: 0.36 },
        { backgroundPosition: '18% 50%, 0 0', offset: 0.64 },
        { backgroundPosition: '-12% 50%, 0 0', offset: 0.84 },
        { backgroundPosition: '-45% 50%, 0 0' },
    ], {
        duration: STREAM_CODE_LINE_SWEEP_DURATION_MS,
        delay: delayMs,
        easing: 'cubic-bezier(0.22, 0.61, 0.36, 1)',
        fill: 'both',
    });

    animation.addEventListener('finish', () => {
        if (!lineElement.isConnected) return;
        lineElement.style.removeProperty('background-image');
        lineElement.style.removeProperty('background-size');
        lineElement.style.removeProperty('background-repeat');
        lineElement.style.removeProperty('-webkit-background-clip');
        lineElement.style.removeProperty('background-clip');
        lineElement.style.removeProperty('-webkit-text-fill-color');
        lineElement.style.removeProperty('color');
        lineElement.classList.remove('vcp-stream-code-line--sweeping');
    }, { once: true });
}

function decorateStreamingCodeLines(container) {
    if (!container) return;
    const newCompletedLines = Array.from(container.querySelectorAll(
        '.vcp-stream-code-line[data-vcp-stream-code-completed="true"]:not([data-vcp-stream-code-animated="true"])',
    ));
    if (newCompletedLines.length === 0) return;

    newCompletedLines.forEach((lineElement) => {
        highlightCompletedStreamingCodeLine(lineElement);
        lineElement.dataset.vcpStreamCodeAnimated = 'true';
    });

    const linesToAnimate = newCompletedLines.slice(-STREAM_CODE_MAX_ACTIVE_SWEEPS);
    const activeSweeps = Array.from(container.querySelectorAll('.vcp-stream-code-line--sweeping'));
    const excessActiveCount = Math.max(0, activeSweeps.length + linesToAnimate.length - STREAM_CODE_MAX_ACTIVE_SWEEPS);
    activeSweeps.slice(0, excessActiveCount).forEach((lineElement) => {
        lineElement.getAnimations?.().forEach((animation) => animation.finish());
    });

    linesToAnimate.forEach((lineElement) => {
        playStreamingCodeLineSweep(lineElement, 0);
    });
}

function preserveFormControlState(fromEl, toEl) {
    const tagName = fromEl.tagName;
    if (tagName === 'INPUT') {
        toEl.value = fromEl.value;
        if (fromEl.type === 'checkbox' || fromEl.type === 'radio') {
            toEl.checked = fromEl.checked;
        }
        toEl.disabled = fromEl.disabled;
        return;
    }

    if (tagName === 'TEXTAREA' || tagName === 'SELECT') {
        toEl.value = fromEl.value;
        toEl.disabled = fromEl.disabled;
    }
}

/**
 * Renders a single frame of the streaming message using morphdom for efficient DOM updates.
 * Completed blocks are appended once into stableRoot; only the active tail is diffed in tailRoot.
 * @param {string} messageId The ID of the message.
 */
function renderStreamFrame(messageId) {
    // Prefer cached view membership when available.
    let isForCurrentView = viewContextCache.get(messageId);
    
    // Fall back to a live view check for uncached or restored messages.
    if (isForCurrentView === undefined) {
        const context = messageContextMap.get(messageId);
        isForCurrentView = isMessageForCurrentView(context);
        viewContextCache.set(messageId, isForCurrentView);
    }
    
    if (!isForCurrentView) return;

    // Use cached DOM references when possible.
    const cachedDom = getCachedMessageDom(messageId);
    if (!cachedDom) return;
    
    const { contentDiv } = cachedDom;
    const { reasoningRoot, toolsRoot, stableRoot, tailRoot } = ensureStreamingRoots(contentDiv);
    const segmentState = getOrCreateStreamSegmentState(messageId);

    // Restore already-committed stable blocks if the message DOM was recreated after view switch.
    restoreStableBlocksForRecreatedDom(stableRoot, segmentState);

    const textForRendering = accumulatedStreamText.get(messageId) || "";
    const currentStableCutoff = segmentState.stableCutoff;
    const nextStableCutoff = findExplicitStablePrefix(textForRendering, currentStableCutoff);

    renderStreamingReasoning(reasoningRoot, messageId);
    if ((accumulatedToolEvents.get(messageId) || []).length > 0 && !toolsRoot.firstChild) {
        renderStreamingToolTimeline(toolsRoot, messageId);
    }

    // Remove the temporary thinking indicator before painting streamed content.
    const streamingIndicator = contentDiv.querySelector('.streaming-indicator, .thinking-indicator');
    if (streamingIndicator) streamingIndicator.remove();

    const nextTailText = textForRendering.slice(nextStableCutoff > currentStableCutoff ? nextStableCutoff : currentStableCutoff);
    const bodyNeedsRender = streamingTextDirtyMessages.has(messageId)
        || nextStableCutoff > currentStableCutoff
        || nextTailText !== segmentState.lastTailText;

    if (!bodyNeedsRender) {
        return;
    }

    if (nextStableCutoff > segmentState.stableCutoff) {
        segmentState.stableCutoff = nextStableCutoff;
        appendNewStableRange(stableRoot, segmentState, textForRendering, nextStableCutoff);
    }

    const tailText = textForRendering.slice(segmentState.stableCutoff);
    const rawHtml = parseStreamTail(tailText);

    if (refs.morphdom) {
        try {
            refs.morphdom(tailRoot, `<div>${rawHtml}</div>`, {
                childrenOnly: true,

                getNodeKey: function(node) {
                    if (!node || node.nodeType !== 1) return undefined;
                    return node.id || node.dataset?.vcpKey || node.dataset?.vcpBlockKey || undefined;
                },

                skipFromChildren: function(fromEl) {
                    return shouldSkipStreamChildren(fromEl);
                },
                
                onBeforeElUpdated: function(fromEl, toEl) {
                // Skip identical nodes.
                if (fromEl.isEqualNode(toEl)) {
                    return false;
                }

                if (isActivePreviewElement(fromEl)) {
                    return false;
                }

                if (fromEl.tagName === 'IFRAME' && fromEl.closest('.unistudy-html-preview-container.preview-mode')) {
                    return false;
                }

                preserveDynamicStreamState(fromEl, toEl);

                if (shouldPreserveStreamElement(fromEl, toEl)) {
                    return false;
                }
                
                // Preserve runtime animation classes that do not exist in marked output.
                if (fromEl.classList.contains('unistudy-stream-element-fade-in')) {
                    toEl.classList.add('unistudy-stream-element-fade-in');
                }
                if (fromEl.classList.contains('unistudy-stream-content-pulse')) {
                    toEl.classList.add('unistudy-stream-content-pulse');
                }

                // Detect meaningful block-level growth and pulse the element once.
                if (STREAM_BLOCK_TAG_REGEX.test(fromEl.tagName)) {
                    const oldLength = elementContentLengthCache.get(fromEl) || fromEl.textContent.length;
                    const newLength = toEl.textContent.length;
                    const lengthDiff = newLength - oldLength;
                    
                    // Trigger a pulse when content grows significantly.
                    if (lengthDiff > 20) {
                        // Use a pulse instead of a slide animation.
                        fromEl.classList.add('unistudy-stream-content-pulse');
                        setTimeout(() => {
                            fromEl.classList.remove('unistudy-stream-content-pulse');
                        }, 300);
                    }
                    
                    // Refresh the cached length.
                    elementContentLengthCache.set(fromEl, newLength);
                }
                
                // Preserve interactive button state.
                if (fromEl.tagName === 'BUTTON') {
                    if (fromEl.disabled) {
                        toEl.disabled = true;
                        toEl.style.opacity = fromEl.style.opacity;
                        toEl.textContent = fromEl.textContent; // Preserve completion markers.
                    }
                    if (fromEl.getAttribute('aria-pressed')) {
                        toEl.setAttribute('aria-pressed', fromEl.getAttribute('aria-pressed'));
                    }
                    if (fromEl.dataset.interacted === 'true') {
                        toEl.dataset.interacted = 'true';
                    }
                }

                if (fromEl.tagName === 'INPUT' || fromEl.tagName === 'TEXTAREA' || fromEl.tagName === 'SELECT') {
                    preserveFormControlState(fromEl, toEl);
                }
                
                // Preserve active media playback.
                if ((fromEl.tagName === 'VIDEO' || fromEl.tagName === 'AUDIO') && !fromEl.paused) {
                    return false; // Do not replace currently playing media.
                }
                
                // Preserve input focus.
                if (fromEl === document.activeElement) {
                    requestAnimationFrame(() => toEl.focus());
                }
                
                // Simplify image handling to state preservation only.
                if (fromEl.tagName === 'IMG') {
                    // Preserve the handler-attached flag.
                    if (fromEl.dataset.emoticonHandlerAttached) {
                        toEl.dataset.emoticonHandlerAttached = 'true';
                    }
                    if (fromEl.dataset.emoticonFixAttempted) {
                        toEl.dataset.emoticonFixAttempted = 'true';
                    }
                    
                    // Preserve DOM event handlers copied by morphdom.
                    if (fromEl.onerror && !toEl.onerror) {
                        toEl.onerror = fromEl.onerror;
                    }
                    if (fromEl.onload && !toEl.onload) {
                        toEl.onload = fromEl.onload;
                    }
                    
                    // Preserve visibility state.
                    if (fromEl.style.visibility) {
                        toEl.style.visibility = fromEl.style.visibility;
                    }
                    
                    // Do not replace images that have already loaded successfully.
                    if (fromEl.complete && fromEl.naturalWidth > 0) {
                        return false;
                    }
                }
                
                return true;
            },
            
            onBeforeNodeDiscarded: function(node) {
                // Keep nodes that are explicitly marked as persistent.
                if (node.classList?.contains('keep-alive') || isActivePreviewElement(node)) {
                    return false;
                }
                cleanupRuntimeNode(node);
                return true;
            },
            
            onNodeAdded: function(node) {
                // Animate common block elements so list and table updates stay smooth.
                if (node.nodeType === 1 && STREAM_BLOCK_TAG_REGEX.test(node.tagName)) {
                    // Mark new nodes for entry animation.
                    node.classList.add('unistudy-stream-element-fade-in');
                    
                    // Cache initial text length for later pulse detection.
                    elementContentLengthCache.set(node, node.textContent.length);
                    
                    // Remove the animation class after the DOM has settled.
                    setTimeout(() => {
                        if (node && node.classList) {
                            node.classList.remove('unistudy-stream-element-fade-in');
                        }
                    }, 1000);
                }
                return node;
            }
        });
        } catch (error) {
            // Catch morphdom failures caused by incomplete HTML while streaming.
            // This is expected mid-stream; a later chunk usually completes the structure.
            console.debug('[StreamManager] morphdom skipped frame due to incomplete HTML, waiting for more chunks...');
        }
    } else {
        tailRoot.innerHTML = rawHtml;
    }

    decorateStreamingCodeLines(tailRoot);
    processStreamTailImages(stableRoot);
    processStreamTailImages(tailRoot);
    segmentState.lastTailText = tailText;
    streamingTextDirtyMessages.delete(messageId);
}

/**
 * Scroll-to-bottom helper with simple throttling.
 */
function throttledScrollToBottom(messageId) {
    if (scrollThrottleTimers.has(messageId)) {
        return; // Skip while the throttle window is active.
    }
    
    refs.uiHelper.scrollToBottom();
    
    const timerId = setTimeout(() => {
        scrollThrottleTimers.delete(messageId);
    }, SCROLL_THROTTLE_MS);
    
    scrollThrottleTimers.set(messageId, timerId);
}

function processAndRenderSmoothChunk(messageId) {
    const queue = streamingChunkQueues.get(messageId);
    if (!queue || queue.length === 0) return;

    const globalSettings = refs.globalSettingsRef.get();
    const minChunkSize = globalSettings.minChunkBufferSize !== undefined && globalSettings.minChunkBufferSize >= 1 ? globalSettings.minChunkBufferSize : 1;

    // Drain a small batch from the queue. The rendering uses the accumulated text,
    // so we don't need the return value here. This just advances the stream.
    let processedChars = 0;
    while (queue.length > 0 && processedChars < minChunkSize) {
        processedChars += queue.shift().length;
    }

    // Render the current state of the accumulated text using our lightweight method.
    renderStreamFrame(messageId);
    
    // Scroll if the message is in the current view.
    const context = messageContextMap.get(messageId);
    if (isMessageForCurrentView(context)) {
        throttledScrollToBottom(messageId);
    }
}

function renderChunkDirectlyToDOM(messageId, textToAppend) {
    // For non-smooth streaming, we just render the new frame immediately using the lightweight method.
    // The check for whether it's in the current view is handled inside renderStreamFrame.
    renderStreamFrame(messageId);
}

export async function startStreamingMessage(message, passedMessageItem = null) {
    const messageId = message.id;
    
    // Reuse the existing DOM node when initialization already matches the current thinking state.
    const currentStatus = messageInitializationStatus.get(messageId);
    const cached = getCachedMessageDom(messageId);
    const isCurrentlyThinking = cached?.messageItem?.classList.contains('thinking');

    if ((currentStatus === 'pending' || currentStatus === 'ready') && (isCurrentlyThinking === !!message.isThinking)) {
        console.debug(`[StreamManager] Message ${messageId} already initialized (${currentStatus}) with same thinking state, skipping re-init`);
        return cached?.messageItem || null;
    }

    // Store the context for this message - ensure proper context structure
    const context = {
        agentId: message.agentId || message.context?.agentId || refs.currentSelectedItemRef.get()?.id,
        topicId: message.topicId || message.context?.topicId || refs.currentTopicIdRef.get(),
        agentName: message.name || message.context?.agentName,
        avatarUrl: message.avatarUrl || message.context?.avatarUrl,
        avatarColor: message.avatarColor || message.context?.avatarColor,
    };
    
    // Validate context
    if (!context.topicId || !context.agentId) {
        console.error(`[StreamManager] Invalid context for message ${messageId}`, context);
        return null;
    }
    
    messageContextMap.set(messageId, context);
    
    // Avoid resetting an already initialized message back to pending.
    if (!currentStatus || currentStatus === 'finalized') {
        messageInitializationStatus.set(messageId, 'pending');
    }
    
    activeStreamingMessageId = messageId;
    
    const { chatMessagesDiv, electronAPI, currentChatHistoryRef, uiHelper } = refs;
    const isForCurrentView = isMessageForCurrentView(context);
    // Cache the current view result for later frames.
    viewContextCache.set(messageId, isForCurrentView);
    
    // Get the correct history for this message's context
    let historyForThisMessage;
    if (isForCurrentView) {
        historyForThisMessage = currentChatHistoryRef.get();
    } else {
        // For background chats, load from disk
        historyForThisMessage = await getHistoryForContext(context);
        if (!historyForThisMessage) {
            console.error(`[StreamManager] Could not load history for background message ${messageId}`, context);
            messageInitializationStatus.set(messageId, 'finalized');
            return null;
        }
    }
    // Only manipulate the DOM when the message belongs to the visible view.
    let messageItem = null;
    if (isForCurrentView) {
        messageItem = passedMessageItem || chatMessagesDiv.querySelector(`.message-item[data-message-id="${message.id}"]`);
        if (!messageItem) {
            const placeholderMessage = {
                ...message,
                content: message.content || '\u601d\u8003\u4e2d...',
                isThinking: true,
                timestamp: message.timestamp || Date.now()
            };
            messageItem = refs.renderMessage(placeholderMessage, false);
            if (!messageItem) {
                console.error(`[StreamManager] Failed to render message item for ${message.id}`);
                messageInitializationStatus.set(messageId, 'finalized');
                return null;
            }
        }

        if (messageItem.classList) {
            messageItem.classList.add('streaming');
            messageItem.classList.remove('thinking');
        }
    }

    // Initialize streaming state
    if (shouldEnableSmoothStreaming()) {
        if (!streamingChunkQueues.has(messageId)) {
            streamingChunkQueues.set(messageId, []);
        }
    }
    
    // Prefer the longer accumulated text unless we are still holding a placeholder.
    const existingText = accumulatedStreamText.get(messageId);
    const newText = isThinkingPlaceholderText(message.content) ? '' : (message.content || '');
    const shouldOverwrite = !existingText
        || isThinkingPlaceholderText(existingText)
        || newText.length > existingText.length;
    
    if (shouldOverwrite) {
        accumulatedStreamText.set(messageId, newText);
        if (newText) {
            streamingTextDirtyMessages.add(messageId);
        }
    }
    
    // Prepare placeholder for history
    const placeholderForHistory = {
        ...message,
        content: newText,
        isThinking: false,
        timestamp: message.timestamp || Date.now(),
        name: context.agentName,
        agentId: context.agentId
    };
    
    // Update the appropriate history
    const historyIndex = historyForThisMessage.findIndex(m => m.id === message.id);
    if (historyIndex === -1) {
        historyForThisMessage.push(placeholderForHistory);
    } else {
        historyForThisMessage[historyIndex] = { ...historyForThisMessage[historyIndex], ...placeholderForHistory };
    }
    const storedMessage = historyIndex === -1
        ? historyForThisMessage[historyForThisMessage.length - 1]
        : historyForThisMessage[historyIndex];
    messageSnapshotMap.set(messageId, { ...storedMessage });
    
    // Save the history
    if (isForCurrentView) {
        // Update in-memory reference for current view
        currentChatHistoryRef.set([...historyForThisMessage]);
        window.updateSendButtonState?.();
    }
    
    // Save history through the debounced writer.
    debouncedSaveHistory(context, historyForThisMessage);
    
    // Initialization is complete, message is ready to process chunks.
    messageInitializationStatus.set(messageId, 'ready');
    
    // Process any chunks that were pre-buffered during initialization.
    const bufferedChunks = preBufferedChunks.get(messageId);
    if (bufferedChunks && bufferedChunks.length > 0) {
        console.debug(`[StreamManager] Processing ${bufferedChunks.length} pre-buffered chunks for message ${messageId}`);
        for (const chunkData of bufferedChunks) {
            appendStreamChunk(messageId, chunkData.chunk, chunkData.context);
        }
        preBufferedChunks.delete(messageId);
    }
    
    if (isForCurrentView) {
        // If the message leaves thinking mode, rerender immediately to clear the placeholder.
        if (!message.isThinking && isCurrentlyThinking) {
            renderStreamFrame(messageId);
        }
        uiHelper.scrollToBottom();
    }
    
    return messageItem;
}

// Global render loop used instead of one timer per message.
let lastFrameTime = 0;
const TARGET_FPS = 30; // 30fps is enough for streaming updates.
const FRAME_INTERVAL = 1000 / TARGET_FPS;

function startGlobalRenderLoop() {
    if (globalRenderLoopRunning) return;

    globalRenderLoopRunning = true;
    lastFrameTime = 0; // Reset the frame timestamp.

    function renderLoop(currentTime) {
        if (streamingTimers.size === 0) {
            globalRenderLoopRunning = false;
            return;
        }

        // Enforce the target frame rate.
        if (!currentTime) { // Fallback for browsers that don't pass currentTime
            currentTime = performance.now();
        }
        if (!lastFrameTime) {
            lastFrameTime = currentTime;
        }
        const elapsed = currentTime - lastFrameTime;
        if (elapsed < FRAME_INTERVAL) {
            requestAnimationFrame(renderLoop);
            return;
        }

        lastFrameTime = currentTime - (elapsed % FRAME_INTERVAL); // More accurate timing

        // Process all active streaming messages.
        for (const [messageId, _] of streamingTimers) {
            processAndRenderSmoothChunk(messageId);

            const currentQueue = streamingChunkQueues.get(messageId);
            if ((!currentQueue || currentQueue.length === 0) && messageIsFinalized(messageId)) {
                streamingTimers.delete(messageId);

                const storedContext = messageContextMap.get(messageId);
                const isForCurrentView = viewContextCache.get(messageId) ?? isMessageForCurrentView(storedContext);

                if (isForCurrentView) {
                    const finalMessageItem = getCachedMessageDom(messageId)?.messageItem;
                    if (finalMessageItem) finalMessageItem.classList.remove('streaming');
                }

                streamingChunkQueues.delete(messageId);
            }
        }

        requestAnimationFrame(renderLoop);
    }

    requestAnimationFrame(renderLoop);
}

/**
 * Split streamed text by semantic units rather than individual characters.
 */
function intelligentChunkSplit(text) {
    const MIN_SPLIT_SIZE = 20;
    const MAX_CHUNK_SIZE = 10; // Maximum semantic units per chunk.

    if (text.length < MIN_SPLIT_SIZE) {
        return [text];
    }

    // matchAll keeps the tokenizer concise and fast enough here.
    const regex = /[\u4e00-\u9fa5]+|[a-zA-Z0-9]+|[^\u4e00-\u9fa5a-zA-Z0-9\s]+|\s+/g;
    const semanticUnits = [...text.matchAll(regex)].map(m => m[0]);

    // Merge semantic units into reasonably sized chunks.
    const chunks = [];
    let currentChunk = '';

    for (const unit of semanticUnits) {
        if (currentChunk.length + unit.length > MAX_CHUNK_SIZE) {
            if (currentChunk) { // Avoid pushing empty strings
                chunks.push(currentChunk);
            }
            currentChunk = unit;
        } else {
            currentChunk += unit;
        }
    }

    if (currentChunk) chunks.push(currentChunk);

    return chunks;
}

/**
 * Desktop-push streaming interceptor.
 * It captures <<<[DESKTOP_PUSH]>>> blocks from token flow and forwards them live.
 *
 * Tool-result blocks do not need extra protection here because:
 * 1. They arrive as a single assembled block rather than token-by-token text.
 * 2. preprocessFullContent already protects them with toolResultMap.
 * 3. Character-level tool-result parsing here would conflict with push marker detection.
 */
function processDesktopPushToken(_messageId, textToAppend) {
    return textToAppend;
}
/**
 * Reset desktop-push state tracked for a message.
 */
function cleanupDesktopPushState(_messageId) {}

function cleanupFinalizedMessageState(messageId) {
    streamingChunkQueues.delete(messageId);
    accumulatedStreamText.delete(messageId);
    accumulatedStreamReasoning.delete(messageId);
    accumulatedToolEvents.delete(messageId);
    expandedToolCallIds.delete(messageId);
    reasoningExpandedState.delete(messageId);
    stopReasoningElapsedTicker(messageId);
    reasoningStartTimes.delete(messageId);
    streamSegmentStates.delete(messageId);
    streamingTextDirtyMessages.delete(messageId);
    cleanupDesktopPushState(messageId);

    setTimeout(() => {
        messageDomCache.delete(messageId);
        messageInitializationStatus.delete(messageId);
        preBufferedChunks.delete(messageId);
        messageContextMap.delete(messageId);
        messageSnapshotMap.delete(messageId);
        viewContextCache.delete(messageId);
    }, 5000);
}


export function appendStreamChunk(messageId, chunkData, context) {
    const initStatus = messageInitializationStatus.get(messageId);
    
    if (!initStatus || initStatus === 'pending') {
        if (!preBufferedChunks.has(messageId)) {
            preBufferedChunks.set(messageId, []);
        }
        const buffer = preBufferedChunks.get(messageId);
        buffer.push({ chunk: chunkData, context });
        
        // Guard against unbounded pre-buffer growth if initialization stalls.
        if (buffer.length > 1000) {
            console.warn(`[StreamManager] Pre-buffer overflow for ${messageId}, discarding old chunks.`);
            buffer.splice(0, buffer.length - 1000); // Keep only the newest 1000 buffered chunks.
            return;
        }
        return;
    }
    
    if (initStatus === 'finalized') {
        console.warn(`[StreamManager] Received chunk for already finalized message ${messageId}. Ignoring.`);
        return;
    }
    
    // Extract text from chunk
    // Drop malformed JSON chunks silently; they are only useful for diagnostics.
    if (chunkData?.error === 'json_parse_error') {
        console.warn(`[StreamManager] Filtered JSON parse error chunk for messageId: ${messageId}`, chunkData.raw);
        return;
    }
    
    let textToAppend = extractTextDeltaFromChunk(chunkData);
    const reasoningToAppend = extractReasoningDeltaFromChunk(chunkData);

    if (!textToAppend && chunkData?.raw && !chunkData?.error) {
        // Surface raw payloads only when the chunk is not already flagged as an error.
        textToAppend = chunkData.raw;
    }

    if (!textToAppend && !reasoningToAppend) return;

    // Intercept desktop-push markers before they are appended to accumulated text.
    // The returned value only contains normal message text.
    const normalText = textToAppend ? processDesktopPushToken(messageId, textToAppend) : '';
    
    // Keep the raw accumulated text intact so final transforms can still see the full marker stream.
    if (textToAppend) {
        let currentAccumulated = accumulatedStreamText.get(messageId) || "";
        currentAccumulated += textToAppend; // Preserve full text for final rendering.
        accumulatedStreamText.set(messageId, currentAccumulated);
        streamingTextDirtyMessages.add(messageId);
    }

    if (reasoningToAppend) {
        if (!reasoningStartTimes.has(messageId)) {
            reasoningStartTimes.set(messageId, getReasoningClockNow());
        }
        startReasoningElapsedTicker(messageId);
        const currentReasoning = accumulatedStreamReasoning.get(messageId) || "";
        accumulatedStreamReasoning.set(messageId, currentReasoning + reasoningToAppend);
    }
    
    // Update context if provided
    if (context) {
        const storedContext = messageContextMap.get(messageId);
        if (storedContext) {
            if (context.agentName) storedContext.agentName = context.agentName;
            if (context.agentId) storedContext.agentId = context.agentId;
            messageContextMap.set(messageId, storedContext);
        }
    }
    
    if (shouldEnableSmoothStreaming()) {
        const queue = streamingChunkQueues.get(messageId);
        if (queue) {
            // Use semantic chunk splitting for smoother streaming.
            const semanticChunks = intelligentChunkSplit(textToAppend || reasoningToAppend);
            for (const chunk of semanticChunks) {
                queue.push(chunk);
            }
        } else {
            renderChunkDirectlyToDOM(messageId, textToAppend || reasoningToAppend);
            return;
        }
        
        // Use the global loop instead of per-message timers.
        if (!streamingTimers.has(messageId)) {
            streamingTimers.set(messageId, true); // Marker only; no timer id is stored.
            startGlobalRenderLoop(); // Start or keep the shared render loop alive.
        }
    } else {
        renderChunkDirectlyToDOM(messageId, textToAppend || reasoningToAppend);
    }
}

export async function finalizeStreamedMessage(messageId, finishReason, context, finalPayload = null, options = {}) {
    const deferDomRender = options?.deferDomRender === true;
    // With the global render loop, we no longer need to manually drain the queue here or clear timers.
    // The loop will continue to process chunks until the queue is empty and the message is finalized, then clean itself up.
    if (activeStreamingMessageId === messageId) {
        activeStreamingMessageId = null;
    }
    
    // Clear any pending scroll throttle timer.
    const scrollTimer = scrollThrottleTimers.get(messageId);
    if (scrollTimer) {
        clearTimeout(scrollTimer);
        scrollThrottleTimers.delete(messageId);
    }
    
    messageInitializationStatus.set(messageId, 'finalized');
    
    // Get the stored context for this message
    const storedContext = messageContextMap.get(messageId) || context;
    if (!storedContext) {
        console.error(`[StreamManager] No context available for message ${messageId}`);
        return;
    }
    
    const { chatMessagesDiv, markedInstance, uiHelper } = refs;
    const isForCurrentView = isMessageForCurrentView(storedContext);

    try {
        // Get the most up-to-date history snapshot for this message. Current-view streams can
        // finish before the debounced disk write lands, so prefer in-memory history first.
        const historyForThisMessage = await resolveHistorySnapshotForFinalization(
            messageId,
            storedContext,
            isForCurrentView,
        );
        if (!historyForThisMessage) {
            console.error('[StreamManager] Could not load history for finalization', storedContext);
            return;
        }

        // Find and update the message
        const accumulatedText = accumulatedStreamText.get(messageId) || "";
        const cleanedAccumulatedText = stripThinkingPlaceholderPrefix(accumulatedText);
        const payloadFullResponse = typeof finalPayload?.fullResponse === 'string' ? finalPayload.fullResponse : "";
        const payloadError = typeof finalPayload?.error === 'string' ? finalPayload.error.trim() : "";
        const payloadReasoningContent = typeof finalPayload?.reasoningContent === 'string'
            ? finalPayload.reasoningContent
            : (typeof finalPayload?.reasoning_content === 'string' ? finalPayload.reasoning_content : "");
        const accumulatedReasoningContent = accumulatedStreamReasoning.get(messageId) || "";
        const finalReasoningContent = payloadReasoningContent.trim()
            ? payloadReasoningContent
            : accumulatedReasoningContent;
        const finalReasoningElapsed = finalReasoningContent.trim()
            ? resolveFinalReasoningElapsedText(messageId, finalPayload)
            : "";
        const payloadFallbackMeta = finalPayload?.fallbackMeta && typeof finalPayload.fallbackMeta === 'object'
            ? finalPayload.fallbackMeta
            : null;
        const payloadToolEvents = Array.isArray(finalPayload?.dshToolEvents) && finalPayload.dshToolEvents.length > 0
            ? finalPayload.dshToolEvents
            : (accumulatedToolEvents.get(messageId) || []).map((item) => ({
                callId: item.callId,
                name: item.name,
                arguments: item.arguments,
                argsSummary: item.argsSummary,
                summary: item.summary,
                isError: Boolean(item.isError),
                status: item.status === 'running' ? 'done' : item.status,
                durationMs: item.durationMs || 0,
            }));
        const streamedTextIsUsable = cleanedAccumulatedText.trim() !== "" && !isThinkingPlaceholderText(cleanedAccumulatedText);
        const payloadResponseIsUsable = payloadFullResponse.trim() !== "" && !isThinkingPlaceholderText(payloadFullResponse);

        let finalFullText = cleanedAccumulatedText;

        // --- Consistency Logic: Choose the most complete text available ---
        // If the main process payload has more content (as in error recovery) or is explicitly marked as recovery, prefer it.
        if (payloadResponseIsUsable && (
            !streamedTextIsUsable
            || payloadFullResponse.length >= cleanedAccumulatedText.length
            || cleanedAccumulatedText !== accumulatedText
            || payloadFullResponse.includes('[!WARNING]')
        )) {
            finalFullText = payloadFullResponse;
        }

        if (!finalFullText || isThinkingPlaceholderText(finalFullText)) {
            if (payloadError) {
                finalFullText = `[System Error] ${payloadError}`;
            } else {
                finalFullText = "";
            }
        }
        let messageIndex = historyForThisMessage.findIndex((message) => message.id === messageId);
        let message = messageIndex === -1 ? null : historyForThisMessage[messageIndex];

        if (!message) {
            message = recoverMissingHistoryMessage(historyForThisMessage, messageId, storedContext);
            messageIndex = historyForThisMessage.findIndex((entry) => entry.id === messageId);
            if (message) {
                console.warn(`[StreamManager] Recovered missing message ${messageId} from stream snapshot`, storedContext);
            }
        }

        if (!message || messageIndex === -1) {
            console.error(`[StreamManager] Message ${messageId} not found in history`, storedContext);
            return;
        }

        message.content = finalFullText;
        message.finishReason = finishReason;
        message.isThinking = false;
        if (finalReasoningContent.trim()) {
            message.reasoning_content = finalReasoningContent;
            if (finalReasoningElapsed) {
                message.reasoning_elapsed = finalReasoningElapsed;
            }
        }
        if (payloadFallbackMeta) {
            message.fallbackMeta = payloadFallbackMeta;
        }
        if (payloadToolEvents.length > 0) {
            message.dshToolEvents = payloadToolEvents;
        }
        if (Array.isArray(finalPayload?.studyMemoryRefs) && finalPayload.studyMemoryRefs.length > 0) {
            message.studyMemoryRefs = finalPayload.studyMemoryRefs;
        }
        if (finalPayload?.studyMemoryTrace && typeof finalPayload.studyMemoryTrace === 'object') {
            message.studyMemoryTrace = finalPayload.studyMemoryTrace;
        }
        messageSnapshotMap.set(messageId, { ...message });

        // Update UI if it's the current view
        if (isForCurrentView) {
            refs.currentChatHistoryRef.set([...historyForThisMessage]);

            const messageItem = chatMessagesDiv.querySelector(`.message-item[data-message-id="${messageId}"]`);
            if (messageItem) {
                messageItem.classList.remove('streaming', 'thinking');

                if (!deferDomRender) {
                    const contentDiv = messageItem.querySelector('.md-content');
                    if (contentDiv) {
                        cleanupRuntimeNode(contentDiv);
                        contentDiv.querySelectorAll('.unistudy-stream-reasoning-root, .unistudy-stream-tools-root, .unistudy-stream-stable-root, .unistudy-stream-tail-root').forEach((el) => el.remove());

                        // markedInstance is the renderer wrapper; it owns full preprocessing,
                        // LaTeX protection, and ToolResult restoration for the final render.
                        let rawHtml = markedInstance.parse(finalFullText);
                        if (typeof refs.prependNativeReasoningBubble === 'function') {
                            rawHtml = refs.prependNativeReasoningBubble(rawHtml, message);
                        }

                        // Perform the final, high-quality render using the original global refresh method.
                        // This ensures images, KaTeX, code highlighting, etc., are all processed correctly.
                        refs.setContentAndProcessImages(contentDiv, rawHtml, messageId);

                        // Step 1: Run synchronous processors (KaTeX, hljs, etc.)
                        refs.processRenderedContent(contentDiv);

                        // Step 2: Defer TreeWalker-based highlighters to ensure DOM is stable
                        setTimeout(() => {
                            if (contentDiv && contentDiv.isConnected) {
                                refs.runTextHighlights(contentDiv);
                            }
                        }, 0);

                        // Step 3: Process animations, scripts, and 3D scenes
                        if (refs.processAnimationsInContent) {
                            refs.processAnimationsInContent(contentDiv);
                        }
                    }
                }

                const nameTimeBlock = messageItem.querySelector('.name-time-block');
                if (nameTimeBlock && !nameTimeBlock.querySelector('.message-timestamp')) {
                    const timestampDiv = document.createElement('div');
                    timestampDiv.classList.add('message-timestamp');
                    timestampDiv.textContent = formatMessageTimestamp(message.timestamp || Date.now());
                    nameTimeBlock.appendChild(timestampDiv);
                }

                uiHelper.scrollToBottom();
            }

            window.updateSendButtonState?.();
        }

        // Save history through the debounced writer.
        debouncedSaveHistory(storedContext, historyForThisMessage);
    } finally {
        cleanupFinalizedMessageState(messageId);
    }
}
