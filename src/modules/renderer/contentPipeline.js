// modules/renderer/contentPipeline.js
/**
 * 统一内容预处理流水线（融合 VCPChat 2026-09-25 AST 代码域与多规则保护管线）
 *
 * 特性：
 * 1. 基于 markdownCodeDomainScanner 的 CommonMark 精准代码域隔离（支持 ``` / ~~~、变长围栏、行内反引号与未闭合流式尾部）
 * 2. 围栏感知思维链隔离（防止代码块内的 <think> / 思考过程示例被误渲染）
 * 3. 中文邻接粗体边界修正（修复 **“文字a”**文字b**“文字c”** CommonMark 嵌套粗体解析缺陷）
 * 4. 括号配平剥离 persona_delta / persona_expression 回填注释
 * 5. 工具请求局部处理「始/末」字段标记，避免干扰正常正文
 */

import { collectMarkdownCodeDomains, replaceMarkdownCodeDomains } from './markdownCodeDomainScanner.js';

const PIPELINE_MODES = {
    FULL_RENDER: 'full-render',
    STREAM_FAST: 'stream-fast',
};

function noop(value) {
    return value;
}

const PERSONA_BACKFILL_OPEN_REGEX = /<!--\s*persona_(?:delta|expression)\s*:/g;

function findPersonaJsonEnd(text, startIndex) {
    let depth = 0;
    let inString = false;
    let escaped = false;
    for (let i = startIndex; i < text.length; i++) {
        const ch = text[i];
        if (inString) {
            if (escaped) escaped = false;
            else if (ch === '\\') escaped = true;
            else if (ch === '"') inString = false;
            continue;
        }
        if (ch === '"') inString = true;
        else if (ch === '{') depth++;
        else if (ch === '}') {
            depth--;
            if (depth === 0) return i + 1;
        }
    }
    return -1;
}

function stripPersonaBackfillTail(text) {
    if (!text || text.indexOf('persona_') === -1) return text;
    let result = '';
    let cursor = 0;
    let strippedAny = false;
    PERSONA_BACKFILL_OPEN_REGEX.lastIndex = 0;
    let match;
    while ((match = PERSONA_BACKFILL_OPEN_REGEX.exec(text)) !== null) {
        if (match.index < cursor) continue;
        result += text.slice(cursor, match.index);
        const jsonStart = text.indexOf('{', match.index + match[0].length);
        if (jsonStart === -1) { cursor = text.length; strippedAny = true; break; }
        const jsonEnd = findPersonaJsonEnd(text, jsonStart);
        if (jsonEnd === -1) { cursor = text.length; strippedAny = true; break; }
        let end = jsonEnd;
        const closer = text.indexOf('-->', jsonEnd);
        if (closer !== -1 && text.slice(jsonEnd, closer).trim() === '') {
            end = closer + 3;
        }
        cursor = end;
        strippedAny = true;
        PERSONA_BACKFILL_OPEN_REGEX.lastIndex = end;
    }

    if (!strippedAny) {
        return text;
    }

    result += text.slice(cursor);
    return result;
}

function normalizeAdjacentBoldBoundaries(text) {
    if (typeof text !== 'string' || !text.includes('**')) return text;

    // marked/CommonMark emphasis boundary fix for Chinese punctuation adjacent to **bold**:
    // e.g. **“文字a”**文字b**“文字c”**
    const separator = '<!-- -->';
    let result = '';
    let cursor = 0;
    let inBold = false;

    const needsSeparatorAfter = (char) => !!char && !/\s/.test(char) && char !== '<' && char !== '*';
    const needsSeparatorBefore = (char) => !!char && !/\s/.test(char) && char !== '>' && char !== '*';

    while (cursor < text.length) {
        const markerIndex = text.indexOf('**', cursor);
        if (markerIndex === -1) {
            result += text.slice(cursor);
            break;
        }

        const previousChar = markerIndex > 0 ? text[markerIndex - 1] : '';
        result += text.slice(cursor, markerIndex);

        if (!inBold && result && !result.endsWith(separator) && needsSeparatorBefore(previousChar)) {
            result += separator;
        }

        result += '**';
        cursor = markerIndex + 2;
        inBold = !inBold;

        if (!inBold) {
            const nextChar = text[cursor] || '';
            if (needsSeparatorAfter(nextChar)) {
                result += separator;
            }
        }
    }

    return result;
}

function createMapPlaceholderReplacer(map) {
    if (!map || map.size === 0) {
        return noop;
    }

    return (text) => {
        let result = text;
        for (const [placeholder, original] of map.entries()) {
            if (result.includes(placeholder)) {
                result = result.replace(placeholder, () => original);
            }
        }
        return result;
    };
}

function createContentPipeline(deps = {}) {
    const {
        escapeHtml = (text) => text,
        processStartEndMarkers = (text) => text,
        fixEmoticonUrlsInMarkdown = (text) => text,
        deIndentMisinterpretedCodeBlocks = (text) => text,
        deIndentHtml = (text) => text,
        deIndentToolRequestBlocks = (text) => text,
        applyContentProcessors = (text) => text,
        transformSpecialBlocks = (text) => text,
        ensureHtmlFenced = (text) => text,
        transformMermaidPlaceholders = (text) => text,
        getToolResultRegex = null,
        getToolRequestRegex = null,
        replaceToolRequestBlocks = null,
        getDesktopPushRegex = null,
        getDesktopPushPartialRegex = null,
    } = deps;

    function createContext(inputText, options = {}) {
        return {
            mode: options.mode || PIPELINE_MODES.FULL_RENDER,
            text: typeof inputText === 'string' ? inputText : '',
            options,
            meta: {
                stepsApplied: [],
            },
            state: {
                thoughtChainMap: null,
                toolResultMap: null,
                toolRequestMap: null,
                codeBlockMap: null,
                thoughtChainPlaceholderId: 0,
                toolResultPlaceholderId: 0,
                toolRequestPlaceholderId: 0,
                codeBlockPlaceholderId: 0,
            },
        };
    }

    function step(ctx, name, handler) {
        ctx.text = handler(ctx.text, ctx) ?? ctx.text;
        ctx.meta.stepsApplied.push(name);
        return ctx;
    }

    function protectThoughtChains(text, ctx) {
        if (
            typeof text !== 'string'
            || (!text.includes('[--- 模型思考过程') && !text.includes('[--- VCP元思考链') && !/<think(?:ing)?>/i.test(text))
        ) {
            return text;
        }

        ctx.state.thoughtChainMap = new Map();

        // Fence-aware line scanner so <think> or thought-chain examples inside Markdown
        // code blocks are never mistaken for real reasoning bubbles.
        const lineRegex = /.*(?:\r\n|\n|\r|$)/g;
        const ranges = [];
        let activeFence = null;
        let activeThought = null;
        let lineMatch;

        while ((lineMatch = lineRegex.exec(text)) !== null) {
            const line = lineMatch[0];
            if (line === '' && lineMatch.index === text.length) break;

            const lineWithoutEnding = line.replace(/\r\n|\n|\r$/, '');
            const fenceMatch = lineWithoutEnding.match(/^[ \t]{0,3}(`{3,}|~{3,})(.*)$/);

            if (fenceMatch) {
                const marker = fenceMatch[1];
                const trailingText = fenceMatch[2] || '';

                if (!activeFence) {
                    activeFence = {
                        char: marker[0],
                        length: marker.length,
                    };
                } else if (
                    marker[0] === activeFence.char
                    && marker.length >= activeFence.length
                    && trailingText.trim() === ''
                ) {
                    activeFence = null;
                }
                continue;
            }

            if (activeFence) continue;

            if (!activeThought) {
                const unistudyStart = lineWithoutEnding.match(
                    /^[ \t]*\[--- 模型思考过程(?::\s*"[^"]*")?\s*---\][ \t]*$/,
                );
                const vcpStart = lineWithoutEnding.match(
                    /^[ \t]*\[--- VCP元思考链(?::\s*"[^"]*")?\s*---\][ \t]*$/,
                );
                const conventionalStart = lineWithoutEnding.match(
                    /^[ \t]*<(think(?:ing)?)>[ \t]*$/i,
                );

                if (unistudyStart) {
                    activeThought = { start: lineMatch.index, type: 'unistudy' };
                } else if (vcpStart) {
                    activeThought = { start: lineMatch.index, type: 'vcp' };
                } else if (conventionalStart) {
                    activeThought = { start: lineMatch.index, type: conventionalStart[1].toLowerCase() };
                }
                continue;
            }

            const isEnd = activeThought.type === 'unistudy'
                ? /^[ \t]*\[--- 模型思考过程结束 ---\][ \t]*$/.test(lineWithoutEnding)
                : activeThought.type === 'vcp'
                    ? /^[ \t]*\[--- 元思考链结束 ---\][ \t]*$/.test(lineWithoutEnding)
                    : new RegExp(`^[ \\t]*<\\/${activeThought.type}>[ \\t]*$`, 'i').test(lineWithoutEnding);

            if (isEnd) {
                ranges.push({
                    start: activeThought.start,
                    end: lineMatch.index + line.length,
                });
                activeThought = null;
            }
        }

        if (ranges.length === 0) return text;

        let result = text;
        for (let i = ranges.length - 1; i >= 0; i--) {
            const range = ranges[i];
            const original = text.slice(range.start, range.end);
            const placeholder = `<!--UNISTUDY_THOUGHT_CHAIN_${ctx.state.thoughtChainPlaceholderId}-->`;
            ctx.state.thoughtChainMap.set(placeholder, original);
            ctx.state.thoughtChainPlaceholderId += 1;
            result = result.slice(0, range.start) + placeholder + result.slice(range.end);
        }

        return result;
    }

    function protectToolResults(text, ctx) {
        const toolResultRegex = typeof getToolResultRegex === 'function' ? getToolResultRegex() : null;
        if (!toolResultRegex) return text;

        toolResultRegex.lastIndex = 0;
        const hasToolResults = toolResultRegex.test(text);
        toolResultRegex.lastIndex = 0;

        if (!hasToolResults) return text;

        ctx.state.toolResultMap = new Map();
        const result = text.replace(toolResultRegex, (match) => {
            const placeholder = `<!--UNISTUDY_TOOL_RESULT_${ctx.state.toolResultPlaceholderId}-->`;
            ctx.state.toolResultMap.set(placeholder, match);
            ctx.state.toolResultPlaceholderId += 1;
            return placeholder;
        });
        toolResultRegex.lastIndex = 0;
        return result;
    }

    function protectToolRequests(text, ctx) {
        const toolRequestRegex = typeof getToolRequestRegex === 'function' ? getToolRequestRegex() : null;
        if (!toolRequestRegex && typeof replaceToolRequestBlocks !== 'function') return text;

        if (!text.includes('<<<[TOOL_REQUEST]>>>')) return text;

        const codeDomains = collectMarkdownCodeDomains(text);
        const isInsideCodeDomain = (offset) => codeDomains.some(
            (domain) => offset >= domain.start && offset < domain.end,
        );

        ctx.state.toolRequestMap = new Map();
        const protectMatch = (match, offset) => {
            if (typeof offset === 'number' && isInsideCodeDomain(offset)) {
                return match;
            }
            const placeholder = `<!--UNISTUDY_TOOL_REQUEST_${ctx.state.toolRequestPlaceholderId}-->`;
            ctx.state.toolRequestMap.set(placeholder, processStartEndMarkers(match));
            ctx.state.toolRequestPlaceholderId += 1;
            return placeholder;
        };

        if (typeof replaceToolRequestBlocks === 'function') {
            return replaceToolRequestBlocks(text, (match, offset) => protectMatch(match, offset));
        }

        toolRequestRegex.lastIndex = 0;
        const result = text.replace(toolRequestRegex, (match, ...rest) => {
            const offset = rest[rest.length - 2];
            return protectMatch(match, offset);
        });
        toolRequestRegex.lastIndex = 0;
        return result;
    }

    function restoreToolRequests(text, ctx) {
        return createMapPlaceholderReplacer(ctx.state.toolRequestMap)(text);
    }

    function protectCodeBlocks(text, ctx) {
        if (typeof text !== 'string' || (!text.includes('```') && !text.includes('~~~') && !text.includes('`'))) {
            return text;
        }

        ctx.state.codeBlockMap = new Map();
        return replaceMarkdownCodeDomains(text, (match) => {
            const placeholder = `__CODE_BLOCK_PLACEHOLDER_${ctx.state.codeBlockPlaceholderId}__`;
            ctx.state.codeBlockMap.set(placeholder, match);
            ctx.state.codeBlockPlaceholderId += 1;
            return placeholder;
        }, {
            includeUnclosedInline: ctx.mode === PIPELINE_MODES.STREAM_FAST,
        });
    }

    function restoreCodeBlocks(text, ctx) {
        if (!ctx.state.codeBlockMap || ctx.state.codeBlockMap.size === 0) return text;
        let result = text;
        for (const [placeholder, original] of ctx.state.codeBlockMap.entries()) {
            result = result.split(placeholder).join(original);
        }
        return result;
    }

    function transformDesktopPush(text, ctx) {
        const desktopPushRegex = typeof getDesktopPushRegex === 'function' ? getDesktopPushRegex() : null;
        const desktopPushPartialRegex = typeof getDesktopPushPartialRegex === 'function' ? getDesktopPushPartialRegex() : null;
        if (!desktopPushRegex || !desktopPushPartialRegex) return text;

        desktopPushRegex.lastIndex = 0;
        desktopPushPartialRegex.lastIndex = 0;

        let result = text.replace(desktopPushRegex, (match, rawContent) => {
            const content = rawContent.trim();
            const escapedPreview = escapeHtml(content.length > 120 ? content.substring(0, 120) + '...' : content);
            return '<div class="unistudy-desktop-push-placeholder">'
                + '<div class="unistudy-desktop-push-header">'
                + '<span class="unistudy-desktop-push-icon material-symbols-outlined" aria-hidden="true">monitor</span>'
                + '<span class="unistudy-desktop-push-label">已推送到桌面画布</span>'
                + '</div>'
                + `<div class="unistudy-desktop-push-preview"><pre>${escapedPreview}</pre></div>`
                + '</div>';
        });

        result = result.replace(desktopPushPartialRegex, (match, partialContent) => {
            const content = partialContent.trim();
            const lines = content.split('\n');
            const totalLines = lines.length;
            const tailLines = lines.slice(-3).join('\n');
            const escapedPreview = escapeHtml(tailLines.length > 120 ? tailLines.substring(tailLines.length - 120) : tailLines);
            const lineCountInfo = totalLines > 3 ? `(${totalLines} 行)` : '';
            return '<div class="unistudy-desktop-push-placeholder constructing">'
                + '<div class="unistudy-desktop-push-header">'
                + '<span class="unistudy-desktop-push-icon material-symbols-outlined" aria-hidden="true">monitor</span>'
                + `<span class="unistudy-desktop-push-label">正在向桌面推送 ${escapeHtml(lineCountInfo)}<span class="thinking-indicator-dots">...</span></span>`
                + '</div>'
                + `<div class="unistudy-desktop-push-preview"><pre>${escapedPreview}</pre></div>`
                + '</div>';
        });

        desktopPushRegex.lastIndex = 0;
        desktopPushPartialRegex.lastIndex = 0;

        return result;
    }

    function runFullRenderPipeline(inputText, options = {}) {
        const ctx = createContext(inputText, { ...options, mode: PIPELINE_MODES.FULL_RENDER });

        if ((options.messageRole || 'assistant') === 'assistant') {
            step(ctx, 'strip-persona-backfill-tail', (text) => stripPersonaBackfillTail(text));
        }
        step(ctx, 'normalize-emoticon-urls', (text) => fixEmoticonUrlsInMarkdown(text));

        // 1. Fence-aware isolation of complete thought chains first
        step(ctx, 'protect-thought-chains', protectThoughtChains);

        // 2. Protect ToolResult payloads across outer Markdown parse
        step(ctx, 'protect-tool-results', protectToolResults);

        // 3. Protect ToolRequests and localize 「始/末」 handling inside tool fences
        if (typeof getToolRequestRegex === 'function' || typeof replaceToolRequestBlocks === 'function') {
            step(ctx, 'protect-tool-requests', protectToolRequests);
        } else {
            step(ctx, 'escape-start-end-markers', (text) => processStartEndMarkers(text));
        }

        step(ctx, 'transform-mermaid-placeholders', (text) => transformMermaidPlaceholders(text));

        // 4. Protect code domains (fenced + inline) via AST scanner
        step(ctx, 'protect-code-blocks', protectCodeBlocks);

        // 5. Line-start indentation fixes
        step(ctx, 'deindent-misinterpreted-code-blocks', (text) => deIndentMisinterpretedCodeBlocks(text));
        step(ctx, 'deindent-html', (text) => deIndentHtml(text));
        step(ctx, 'deindent-tool-request-blocks', (text) => deIndentToolRequestBlocks(text));

        // 6. Structural transformations
        step(ctx, 'transform-desktop-push', transformDesktopPush);
        step(ctx, 'restore-tool-requests', restoreToolRequests);

        // 7. Special blocks (receiving codeBlockMap & thoughtChainMap)
        step(ctx, 'transform-special-blocks', (text) => transformSpecialBlocks(
            text,
            ctx.state.codeBlockMap,
            ctx.state.thoughtChainMap,
        ));
        step(ctx, 'ensure-html-fenced', (text) => ensureHtmlFenced(text));
        step(ctx, 'apply-common-content-processors', (text) => applyContentProcessors(text));

        // 8. Fix adjacent Chinese bold boundaries while code blocks are still placeholders
        step(ctx, 'normalize-adjacent-bold-boundaries', normalizeAdjacentBoldBoundaries);

        // 9. Restore protected code domains
        step(ctx, 'restore-code-blocks', restoreCodeBlocks);

        return {
            text: ctx.text,
            meta: ctx.meta,
            state: ctx.state,
        };
    }

    function runStreamFastPipeline(inputText, options = {}) {
        const ctx = createContext(inputText, { ...options, mode: PIPELINE_MODES.STREAM_FAST });

        step(ctx, 'strip-persona-backfill-tail', (text) => stripPersonaBackfillTail(text));
        step(ctx, 'normalize-emoticon-urls', (text) => fixEmoticonUrlsInMarkdown(text));
        step(ctx, 'protect-code-blocks', protectCodeBlocks);
        step(ctx, 'deindent-misinterpreted-code-blocks', (text) => deIndentMisinterpretedCodeBlocks(text));
        step(ctx, 'apply-common-content-processors', (text) => applyContentProcessors(text));
        step(ctx, 'normalize-adjacent-bold-boundaries', normalizeAdjacentBoldBoundaries);
        step(ctx, 'restore-code-blocks', restoreCodeBlocks);

        return {
            text: ctx.text,
            meta: ctx.meta,
            state: ctx.state,
        };
    }

    function process(inputText, options = {}) {
        const mode = options.mode || PIPELINE_MODES.FULL_RENDER;
        if (mode === PIPELINE_MODES.STREAM_FAST) {
            return runStreamFastPipeline(inputText, options);
        }
        return runFullRenderPipeline(inputText, options);
    }

    return {
        process,
        runFullRenderPipeline,
        runStreamFastPipeline,
    };
}

export {
    PIPELINE_MODES,
    createContentPipeline,
    normalizeAdjacentBoldBoundaries,
    stripPersonaBackfillTail,
};
