// modules/renderer/contentProcessor.js

import { scopeCss } from './scopedCss.js';
import { mountInlineQuestCards } from './inlineQuestCards.js';
import { INLINE_LAB_TELEMETRY_EVENT, INLINE_LAB_TELEMETRY_MESSAGE, PREVIEW_IFRAME_SANDBOX, buildLabBridgeScript, buildSandboxStorageShimScript, sanitizeLabTelemetryState } from './inlineLabTelemetry.js';

let mainRefs = {};

/**
 * Initializes the content processor with necessary references.
 * @param {object} refs - References to main modules and utilities.
 */
function initializeContentProcessor(refs) {
    mainRefs = refs;
}

/**
 * A helper function to escape HTML special characters.
 * @param {string} text The text to escape.
 * @returns {string} The escaped text.
 */
function escapeHtml(text) {
    if (typeof text !== 'string') return '';
    return text
        .replace(/&/g, '\x26amp;')    // & -> &
        .replace(/</g, '\x26lt;')     // < -> <
        .replace(/>/g, '\x26gt;')     // > -> >
        .replace(/"/g, '\x26quot;')   // " -> "
        .replace(/'/g, '\x26#039;');  // ' -> &#039;
}

/**
 * 处理「始」和「末」之间的内容，将其视为纯文本并转义。
 * 支持流式传输中未闭合的情况。
 * @param {string} text 输入文本
 * @returns {string} 处理后的文本
 */
function processStartEndMarkers(text) {
    if (typeof text !== 'string' || !text.includes('「始」')) return text;
    
    // 使用非贪婪匹配，同时支持匹配到字符串末尾（处理流式传输中未闭合的情况）
    return text.replace(/「始」([\s\S]*?)(「末」|$)/g, (match, content, end) => {
        return `「始」${escapeHtml(content)}${end}`;
    });
}

/**
 * Ensures that triple backticks for code blocks are followed by a newline.
 * @param {string} text The input string.
 * @returns {string} The processed string with newlines after ``` if they were missing.
 */
function ensureNewlineAfterCodeBlock(text) {
    if (typeof text !== 'string') return text;
    // VCPChat 2026-09-25 (c31f6af9): only split inline code immediately after a fence + optional info string
    // (e.g. ```html <div>), never insert a newline between ``` and the language tag itself.
    return text.replace(/^([ \t]{0,3}(?:`{3,}|~{3,})[^\S\r\n]*\w*)[^\S\r\n]+(\S.*)$/gm, '$1\n$2');
}

/**
 * Ensures that a tilde (~) is followed by a space, to prevent accidental strikethrough.
 * It avoids doing this for tildes inside URLs or file paths.
 * @param {string} text The input string.
 * @returns {string} The processed string with spaces after tildes where they were missing.
 */
function ensureSpaceAfterTilde(text) {
    if (typeof text !== 'string') return text;
    // Replace a tilde `~` with `~ ` to prevent it from being interpreted as a strikethrough marker.
    // This should not affect tildes in URLs (e.g., `.../~user/`) or code (e.g., `var_~a`).
    // The regex matches a tilde if it's:
    // 1. At the start of the string (`^`).
    // 2. Preceded by a character that is NOT a word character (`\w`), path separator (`/`, `\`), or equals sign (`=`).
    // It also ensures it's not already followed by a space or another tilde `(?![\s~])`.
    return text.replace(/(^|[^\w/\\=])~(?![\s~])/g, '$1~ ');
}

/**
 * Removes leading whitespace from lines starting with ``` (code block markers).
 * This only removes indentation from the fence markers themselves, NOT the code content.
 * @param {string} text The input string.
 * @returns {string} The processed string.
 */
function removeIndentationFromCodeBlockMarkers(text) {
    if (typeof text !== 'string') return text;
    // Only remove indentation from the opening and closing fence markers
    // Do NOT touch the content between them
    const lines = text.split('\n');
    let inCodeBlock = false;
    
    return lines.map(line => {
        const trimmedLine = line.trim();
        
        // Check if this is a fence marker
        if (trimmedLine.startsWith('```')) {
            inCodeBlock = !inCodeBlock;
            return trimmedLine; // Remove indentation from fence markers
        }
        
        // Keep original formatting for code content
        return line;
    }).join('\n');
}

/**
 * Removes speaker tags like "[Sender's speech]: " from the beginning of a string.
 * @param {string} text The input string.
 * @returns {string} The processed string without the leading speaker tag.
 */
function removeSpeakerTags(text) {
    if (typeof text !== 'string') return text;
    const speakerTagRegex = /^\[(?:(?!\]:\s).)*的发言\]:\s*/;
    let newText = text;
    // Loop to remove all occurrences of the speaker tag at the beginning of the string
    while (speakerTagRegex.test(newText)) {
        newText = newText.replace(speakerTagRegex, '');
    }
    return newText;
}

/**
* Ensures there is a separator between an <img> tag and a subsequent code block fence (```).
* This prevents the markdown parser from failing to recognize the code block.
* It inserts a double newline and an HTML comment. The comment acts as a "hard" separator
* for the markdown parser, forcing it to reset its state after the raw HTML img tag.
* @param {string} text The input string.
* @returns {string} The processed string.
*/
/**
 * VCPChat 2026-09-25 (4d0d160e): Ensures a standalone raw HTML <img> line has a
 * blank-line boundary before subsequent Markdown so CommonMark type-6 raw HTML
 * blocks do not swallow following backticks, lists, or emphasis.
 * Fenced code domains are left byte-for-byte unchanged.
 */
function ensureBlankLineAfterStandaloneImageTag(text) {
    if (typeof text !== 'string' || !/<img\b/i.test(text)) return text;

    const lines = text.split('\n');
    const result = [];
    let activeFence = null;

    for (let index = 0; index < lines.length; index++) {
        const line = lines[index];
        const fenceMatch = line.match(/^[ \t]{0,3}(`{3,}|~{3,})(.*)$/);

        if (fenceMatch) {
            const marker = fenceMatch[1];
            const trailingText = fenceMatch[2] || '';
            if (!activeFence) {
                activeFence = { char: marker[0], length: marker.length };
            } else if (
                marker[0] === activeFence.char
                && marker.length >= activeFence.length
                && trailingText.trim() === ''
            ) {
                activeFence = null;
            }
            result.push(line);
            continue;
        }

        result.push(line);

        if (
            !activeFence
            && /^[ \t]*<img\b(?:[^>"']|"[^"]*"|'[^']*')*\/?>[ \t]*\r?$/i.test(line)
            && index + 1 < lines.length
            && lines[index + 1].trim() !== ''
        ) {
            result.push('');
        }
    }

    return result.join('\n');
}

function ensureSeparatorBetweenImgAndCode(text) {
    if (typeof text !== 'string') return text;
    const normalizedText = ensureBlankLineAfterStandaloneImageTag(text);
    return normalizedText.replace(/(<img[^>]+>)\s*(```)/g, '$1\n\n<!-- UniStudy-Renderer-Separator -->\n\n$2');
}


/**
 * Removes leading whitespace from special tool-protocol blocks like tool requests.
 * This prevents the markdown parser from misinterpreting the entire indented
 * block as a single code block before it can be transformed into a bubble.
 * @param {string} text The input string.
 * @returns {string} The processed string.
 */
function deIndentToolRequestBlocks(text) {
    if (typeof text !== 'string') return text;

    const lines = text.split('\n');
    let inToolBlock = false;

    return lines.map(line => {
        // 🟢 加固：排除被反引号包裹的占位符（如 `<<<[TOOL_REQUEST]>>>`）
        const isBacktickWrapped = /`[^`]*<<<\[TOOL_REQUEST\]>>>[^`]*`/.test(line) ||
                                   /`[^`]*<<<\[END_TOOL_REQUEST\]>>>[^`]*`/.test(line);
        
        const isStart = !isBacktickWrapped && line.includes('<<<[TOOL_REQUEST]>>>');
        const isEnd = !isBacktickWrapped && line.includes('<<<[END_TOOL_REQUEST]>>>');

        let needsTrim = false;
        // If a line contains the start marker, we begin trimming.
        if (isStart) {
            needsTrim = true;
            inToolBlock = true;
        }
        // If we are already in a block, we continue trimming.
        else if (inToolBlock) {
            needsTrim = true;
        }

        const processedLine = needsTrim ? line.trimStart() : line;

        // If a line contains the end marker, we stop trimming from the *next* line.
        if (isEnd) {
            inToolBlock = false;
        }

        return processedLine;
    }).join('\n');
}


/**
 * Parses tool_name from a tool request block.
 * @param {string} toolContent - The raw string content of the tool request.
 * @returns {string|null} The extracted tool name or null.
 */
function extractToolNameFromRequest(toolContent) {
    const match = toolContent.match(/tool_name:\s*「始」([^「」]+)「末」/);
    return match ? match[1] : null;
}

function extractToolFieldFromRequest(toolContent, fieldName) {
    const escapedFieldName = String(fieldName || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = String(toolContent || '').match(new RegExp(`${escapedFieldName}:\\s*「始」([\\s\\S]*?)「末」`, 'i'));
    return match ? match[1].trim() : '';
}

/**
 * Prettifies a single <pre> code block for DailyNote or tool use.
 * @param {HTMLElement} preElement - The <pre> element to prettify.
 * @param {'dailynote' | 'toolrequest'} type - The type of block.
 * @param {string} relevantContent - The relevant text content for the block.
 */
function prettifySinglePreElement(preElement, type, relevantContent) {
    if (!preElement || preElement.dataset.toolRequestPrettified === "true" || preElement.dataset.learningDiaryPrettified === "true") {
        return;
    }

    // Remove the <code> element to prevent Turndown's default code block rule from matching
    // This ensures our custom Turndown rule can handle these special blocks
    const codeElement = preElement.querySelector('code');
    if (codeElement) {
        // Move any copy buttons or other elements before removing
        const copyButton = codeElement.querySelector('.code-copy, .fa-copy');
        if (copyButton) {
            copyButton.remove();
        }
        // Remove the code wrapper, we'll set content directly on pre
        preElement.innerHTML = '';
    }

    if (type === 'toolrequest') {
        const toolName = extractToolNameFromRequest(relevantContent);
        const command = extractToolFieldFromRequest(relevantContent, 'command').toLowerCase();

        if (toolName === 'DailyNote' && (command === 'create' || command === 'update')) {
            preElement.classList.add('learning-diary-bubble');

            const notebook = extractToolFieldFromRequest(relevantContent, 'subject');
            const date = extractToolFieldFromRequest(relevantContent, 'Date')
                || extractToolFieldFromRequest(relevantContent, 'date');
            const diaryTitle = command === 'update'
                ? '学习日志更新 Learning Log Update'
                : '学习日志 Learning Log';
            const diaryContent = command === 'update'
                ? [
                    '<strong>Original</strong>',
                    '',
                    escapeHtml(extractToolFieldFromRequest(relevantContent, 'target') || '[Original content unavailable]'),
                    '',
                    '<strong>Updated</strong>',
                    '',
                    escapeHtml(extractToolFieldFromRequest(relevantContent, 'replace') || '[Updated content unavailable]'),
                ].join('<br>')
                : escapeHtml(extractToolFieldFromRequest(relevantContent, 'Content') || '[Diary content unavailable]').replace(/\n/g, '<br>');

            let html = `<div class="diary-header">`;
            html += `<span class="diary-title">${escapeHtml(diaryTitle)}</span>`;
            if (date) {
                html += `<span class="diary-date">${escapeHtml(date)}</span>`;
            }
            html += `</div>`;

            if (notebook) {
                html += `<div class="diary-notebook-info">`;
                html += `<span class="diary-notebook-label">日志本:</span> `;
                html += `<span class="diary-notebook-name">${escapeHtml(notebook)}</span>`;
                html += `</div>`;
            }

            html += `<div class="diary-content">${diaryContent}</div>`;
            preElement.innerHTML = html;
            preElement.dataset.learningDiaryPrettified = "true";
            return;
        }

        preElement.classList.add('tool-request-bubble');

        let newInnerHtml = `<span class="unistudy-tool-label">Tool Use:</span>`;
        if (toolName) {
            newInnerHtml += `<span class="unistudy-tool-name-highlight">${toolName}</span>`;
        } else {
            newInnerHtml += `<span class="unistudy-tool-name-highlight">UnknownTool</span>`;
        }

        preElement.innerHTML = newInnerHtml;
        preElement.dataset.toolRequestPrettified = "true";

    } else if (type === 'dailynote') {
        preElement.classList.add('learning-diary-bubble');
        let actualNoteContent = relevantContent.trim();

        let finalHtml = "";
        const lines = actualNoteContent.split('\n');
        const firstLineTrimmed = lines[0] ? lines[0].trim() : "";

        if (firstLineTrimmed.startsWith('Subject:') || firstLineTrimmed.startsWith('日志本:')) {
            finalHtml = `<span class="diary-notebook-inline-label">${lines.shift().trim()}</span>`;
            finalHtml += lines.join('\n');
        } else if (firstLineTrimmed.startsWith('Subject') || firstLineTrimmed.startsWith('日志本')) {
            finalHtml = `<span class="diary-notebook-inline-label">${lines.shift().trim()}</span>`;
            finalHtml += lines.join('\n');
        } else {
            finalHtml = actualNoteContent;
        }

        preElement.innerHTML = finalHtml.replace(/\n/g, '<br>');
        preElement.dataset.learningDiaryPrettified = "true";
    }
}

const TAG_REGEX = /@([\u4e00-\u9fa5A-Za-z0-9_]+)/g;
const ALERT_TAG_REGEX = /@!([\u4e00-\u9fa5A-Za-z0-9_]+)/g;
const BOLD_REGEX = /\*\*([^\*]+)\*\*/g;
const QUOTE_REGEX = /(?:"([^"]*)"|“([^”]*)”)/g; // Matches English "..." and Chinese “...”

/**
 * 一次性高亮所有文本模式（标签、粗体、引号），替换旧的多次遍历方法
 * @param {HTMLElement} messageElement The message content element.
 */
function highlightAllPatternsInMessage(messageElement) {
    if (!messageElement) return;

    const walker = document.createTreeWalker(
        messageElement,
        NodeFilter.SHOW_TEXT,
        (node) => {
            let parent = node.parentElement;
            while (parent && parent !== messageElement) {
                if (['PRE', 'CODE', 'STYLE', 'SCRIPT', 'STRONG', 'B'].includes(parent.tagName) ||
                    parent.classList.contains('highlighted-tag') ||
                    parent.classList.contains('highlighted-quote') ||
                    parent.classList.contains('reasoning-bubble') ||
                    parent.classList.contains('dsh-tool-timeline') ||
                    parent.classList.contains('dsh-code-block') ||
                    parent.classList.contains('dsh-message-actions')) {
                    return NodeFilter.FILTER_REJECT;
                }
                parent = parent.parentElement;
            }
            return NodeFilter.FILTER_ACCEPT;
        },
        false
    );

    const nodesToProcess = [];
    let node;

    try {
        while ((node = walker.nextNode())) {
            const text = node.nodeValue || '';
            if (!text) continue;
            const matches = [];

            // 收集所有匹配
            let match;
            while ((match = TAG_REGEX.exec(text)) !== null) {
                matches.push({ type: 'tag', index: match.index, length: match[0].length, content: match[0] });
            }
            while ((match = ALERT_TAG_REGEX.exec(text)) !== null) {
                matches.push({ type: 'alert-tag', index: match.index, length: match[0].length, content: match[0] });
            }
            while ((match = BOLD_REGEX.exec(text)) !== null) {
                matches.push({ type: 'bold', index: match.index, length: match[0].length, content: match[1] });
            }
            while ((match = QUOTE_REGEX.exec(text)) !== null) {
                // 确保引号内有内容
                if (match[1] || match[2]) {
                    matches.push({ type: 'quote', index: match.index, length: match[0].length, content: match[0] });
                }
            }

            if (matches.length > 0) {
                // 按位置排序
                matches.sort((a, b) => a.index - b.index);
                nodesToProcess.push({ node, matches });
            }
        }
    } catch (error) {
        if (!error.message.includes("no longer runnable")) {
            console.error("highlightAllPatterns: TreeWalker error", error);
        }
    }

    // 逆序处理节点
    for (let i = nodesToProcess.length - 1; i >= 0; i--) {
        const { node, matches } = nodesToProcess[i];
        if (!node.parentNode) continue;

        // 健壮的重叠匹配过滤逻辑
        const filteredMatches = [];
        let lastIndexProcessed = -1;
        for (const currentMatch of matches) {
            if (currentMatch.index >= lastIndexProcessed) {
                filteredMatches.push(currentMatch);
                lastIndexProcessed = currentMatch.index + currentMatch.length;
            }
        }

        if (filteredMatches.length === 0) continue;

        const fragment = document.createDocumentFragment();
        let lastIndex = 0;

        // 构建新的节点结构
        filteredMatches.forEach(match => {
            // 添加匹配前的文本
            if (match.index > lastIndex) {
                fragment.appendChild(document.createTextNode(node.nodeValue.substring(lastIndex, match.index)));
            }

            // 创建高亮元素
            const span = document.createElement(match.type === 'bold' ? 'strong' : 'span');
            if (match.type === 'tag') {
                span.className = 'highlighted-tag';
                span.textContent = match.content;
            } else if (match.type === 'alert-tag') {
                span.className = 'highlighted-alert-tag';
                span.textContent = match.content;
            } else if (match.type === 'quote') {
                span.className = 'highlighted-quote';
                span.textContent = match.content;
            } else { // bold
                span.textContent = match.content;
            }
            fragment.appendChild(span);

            lastIndex = match.index + match.length;
        });

        // 添加剩余文本
        if (lastIndex < node.nodeValue.length) {
            fragment.appendChild(document.createTextNode(node.nodeValue.substring(lastIndex)));
        }

        node.parentNode.replaceChild(fragment, node);
    }
}

/**
 * Processes all relevant <pre> blocks within a message's contentDiv AFTER marked.parse().
 * @param {HTMLElement} contentDiv - The div containing the parsed Markdown.
 */
function processAllPreBlocksInContentDiv(contentDiv) {
    if (!contentDiv) return;

    const allPreElements = contentDiv.querySelectorAll('pre');
    allPreElements.forEach(preElement => {
        // 🟢 增加防御性检查：确保 preElement 仍在 DOM 中
        // 在嵌套的 pre 场景下，外层 pre 的处理可能会导致内层 pre 被移出 DOM
        if (!preElement || !preElement.parentElement) return;

        if (preElement.dataset.toolRequestPrettified === "true" ||
            preElement.dataset.learningDiaryPrettified === "true" ||
            preElement.dataset.richHtmlPreview === "true" ||
            preElement.dataset.richHtmlPreview === "blocked") {
            return; // Already processed or blocked
        }

        // 🟢 首先检查是否在工具协议气泡内
        const isInsideRichBubble = preElement.closest('.tool-request-bubble, .unistudy-tool-result-bubble, .learning-diary-bubble');
        if (isInsideRichBubble) {
            // 在气泡内的 pre 不应该被处理为可预览的 HTML
            preElement.dataset.richHtmlPreview = "blocked";
            return;
        }

        const codeElement = preElement.querySelector('code');
        const blockText = codeElement ? (codeElement.textContent || "") : (preElement.textContent || "");
        // 在美化前，将原始文本内容存储到 data-* 属性中
        // 这是为了在后续的上下文净化过程中，能够恢复原始内容，避免特殊字符被转义
        preElement.setAttribute('data-raw-content', blockText);

        // Check for tool request blocks
        if (blockText.includes('<<<[TOOL_REQUEST]>>>') && blockText.includes('<<<[END_TOOL_REQUEST]>>>')) {
            const toolRequestContentMatch = blockText.match(/<<<\[TOOL_REQUEST\]>>>([\s\S]*?)<<<\[END_TOOL_REQUEST\]>>>/);
            const actualToolRequestText = toolRequestContentMatch ? toolRequestContentMatch[1].trim() : "";
            prettifySinglePreElement(preElement, 'toolrequest', actualToolRequestText);
        }
        // Check for DailyNote
        else if (blockText.includes('<<<DailyNoteStart>>>') && blockText.includes('<<<DailyNoteEnd>>>')) {
            const dailyNoteContentMatch = blockText.match(/<<<DailyNoteStart>>>([\s\S]*?)<<<DailyNoteEnd>>>/);
            const actualDailyNoteText = dailyNoteContentMatch ? dailyNoteContentMatch[1].trim() : "";
            prettifySinglePreElement(preElement, 'dailynote', actualDailyNoteText);
        }
        // Check for HTML code block
        else if (codeElement && (codeElement.classList.contains('language-html') || blockText.trim().startsWith('<!DOCTYPE html>') || blockText.trim().startsWith('<html'))) {
            setupHtmlPreview(preElement, blockText);
        }
        // Check for standalone Three.js code. AI-rendered learning cards often emit
        // raw <pre><code> blocks without a language class, so content detection matters.
        else if (codeElement && isThreeJsCodeBlock(codeElement, blockText)) {
            setupThreeJsPreview(preElement, blockText);
        }
    });
}

function isThreeJsCodeBlock(codeElement, blockText) {
    if (!codeElement || typeof blockText !== 'string') return false;

    const classLooksLikeScript = Array.from(codeElement.classList || [])
        .some(cls => /^language-(javascript|js|threejs)$/i.test(cls));
    const contentLooksLikeThree = /\bTHREE\./.test(blockText)
        || /\bfrom\s+['"](?:three|https?:\/\/[^'"]*three)/i.test(blockText);
    const trimmed = blockText.trim().toLowerCase();
    const looksLikeFullHtml = trimmed.startsWith('<!doctype html>') || trimmed.startsWith('<html');

    return contentLooksLikeThree && !looksLikeFullHtml && (
        classLooksLikeScript
        || /\bnew\s+(?:THREE\.)?WebGLRenderer\b/.test(blockText)
        || /\b(?:THREE\.)?(Scene|PerspectiveCamera|BoxGeometry|Mesh|WebGLRenderer)\b/.test(blockText)
    );
}

/**
 * Self-contained offline THREE.OrbitControls implementation (supports mouse/touch drag orbit,
 * right-drag / Shift+drag pan, wheel & pinch zoom, damping, autoRotate, target, events, and dispose).
 * Kept dependency-free so it can run directly in window or be serialized into sandboxed iframes.
 */
function installOfflineOrbitControls(win) {
    if (!win || !win.THREE) return;
    if (win.THREE.OrbitControls) {
        if (!win.OrbitControls) win.OrbitControls = win.THREE.OrbitControls;
        return;
    }

    const THREE = win.THREE;
    function OrbitControls(object, domElement) {
        const self = this;
        this.object = object;
        this.domElement = domElement
            || (win.document && (win.document.getElementById('unistudy-three-mount') || win.document.body))
            || null;
        this.enabled = true;
        this.target = THREE.Vector3
            ? new THREE.Vector3(0, 0, 0)
            : { x: 0, y: 0, z: 0, set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; }, copy(v) { this.x = v.x; this.y = v.y; this.z = v.z; return this; } };

        this.minDistance = 0.2;
        this.maxDistance = Infinity;
        this.minPolarAngle = 0.02;
        this.maxPolarAngle = Math.PI - 0.02;
        this.minAzimuthAngle = -Infinity;
        this.maxAzimuthAngle = Infinity;

        this.enableDamping = false;
        this.dampingFactor = 0.08;
        this.enableZoom = true;
        this.zoomSpeed = 1.0;
        this.enableRotate = true;
        this.rotateSpeed = 1.0;
        this.enablePan = true;
        this.panSpeed = 1.0;
        this.autoRotate = false;
        this.autoRotateSpeed = 2.0;

        const listeners = {};
        this.addEventListener = function (type, fn) {
            if (!type || typeof fn !== 'function') return;
            (listeners[type] = listeners[type] || []).push(fn);
        };
        this.removeEventListener = function (type, fn) {
            const arr = listeners[type];
            if (!arr) return;
            const idx = arr.indexOf(fn);
            if (idx >= 0) arr.splice(idx, 1);
        };
        this.dispatchEvent = function (evt) {
            const arr = listeners[evt && evt.type];
            if (!arr) return;
            for (let i = 0; i < arr.length; i += 1) {
                try { arr[i].call(self, evt); } catch (_e) { /* ignore */ }
            }
        };

        let radius = 5;
        let phi = Math.PI / 3;
        let theta = 0;
        let dTheta = 0;
        let dPhi = 0;
        let scale = 1;
        let panX = 0;
        let panY = 0;
        let interactionState = 'none';
        let prevX = 0;
        let prevY = 0;
        let pinchDist = 0;
        let lastCam = { x: NaN, y: NaN, z: NaN };
        let lastTgt = { x: NaN, y: NaN, z: NaN };
        let savedTarget = { x: 0, y: 0, z: 0 };
        let savedPos = { x: 0, y: 0, z: 5 };
        let rerenderQueued = false;

        function syncFromCameraIfMoved() {
            const pos = self.object && self.object.position;
            const tgt = self.target;
            if (!pos || !tgt) return;
            const moved = Math.abs(pos.x - lastCam.x) > 1e-5
                || Math.abs(pos.y - lastCam.y) > 1e-5
                || Math.abs(pos.z - lastCam.z) > 1e-5
                || Math.abs(tgt.x - lastTgt.x) > 1e-5
                || Math.abs(tgt.y - lastTgt.y) > 1e-5
                || Math.abs(tgt.z - lastTgt.z) > 1e-5;
            if (!moved && !Number.isNaN(lastCam.x)) return;
            const dx = pos.x - tgt.x;
            const dy = pos.y - tgt.y;
            const dz = pos.z - tgt.z;
            const r = Math.sqrt(dx * dx + dy * dy + dz * dz);
            if (r > 1e-6) {
                radius = r;
                theta = Math.atan2(dx, dz);
                phi = Math.acos(Math.max(-1, Math.min(1, dy / r)));
            }
            lastCam = { x: pos.x, y: pos.y, z: pos.z };
            lastTgt = { x: tgt.x, y: tgt.y, z: tgt.z };
        }

        function scheduleFallbackRerender() {
            if (rerenderQueued || typeof win.__unistudyScheduleThreeRerender !== 'function') return;
            rerenderQueued = true;
            const schedule = win.requestAnimationFrame || function (cb) { return setTimeout(cb, 16); };
            schedule(function () {
                rerenderQueued = false;
                win.__unistudyScheduleThreeRerender();
            });
        }

        this.saveState = function () {
            if (self.target) savedTarget = { x: self.target.x, y: self.target.y, z: self.target.z };
            if (self.object && self.object.position) {
                const p = self.object.position;
                savedPos = { x: p.x, y: p.y, z: p.z };
            }
        };

        this.reset = function () {
            if (self.target && self.target.set) self.target.set(savedTarget.x, savedTarget.y, savedTarget.z);
            else if (self.target) { self.target.x = savedTarget.x; self.target.y = savedTarget.y; self.target.z = savedTarget.z; }
            if (self.object && self.object.position) {
                if (self.object.position.set) self.object.position.set(savedPos.x, savedPos.y, savedPos.z);
                else { self.object.position.x = savedPos.x; self.object.position.y = savedPos.y; self.object.position.z = savedPos.z; }
            }
            dTheta = 0; dPhi = 0; scale = 1; panX = 0; panY = 0;
            lastCam = { x: NaN, y: NaN, z: NaN };
            self.update();
        };

        this.update = function () {
            const cam = self.object;
            if (!cam || !cam.position) return false;
            syncFromCameraIfMoved();

            if (self.enabled && self.autoRotate && interactionState === 'none') {
                dTheta -= ((2 * Math.PI) / 60 / 60) * self.autoRotateSpeed;
            }

            const hasDelta = Math.abs(dTheta) > 1e-6
                || Math.abs(dPhi) > 1e-6
                || Math.abs(scale - 1) > 1e-6
                || Math.abs(panX) > 1e-6
                || Math.abs(panY) > 1e-6;

            const damp = self.enableDamping ? Math.max(0.15, Math.min(1, self.dampingFactor * 2.5)) : 1;
            theta += dTheta * damp;
            phi += dPhi * damp;
            theta = Math.max(self.minAzimuthAngle, Math.min(self.maxAzimuthAngle, theta));
            const minP = Math.max(1e-3, self.minPolarAngle);
            const maxP = Math.min(Math.PI - 1e-3, self.maxPolarAngle);
            phi = Math.max(minP, Math.min(maxP, phi));

            if (Math.abs(panX) > 1e-7 || Math.abs(panY) > 1e-7) {
                const px = panX * damp * radius;
                const py = panY * damp * radius;
                const rx = Math.cos(theta);
                const rz = -Math.sin(theta);
                const ux = -Math.cos(phi) * Math.sin(theta);
                const uy = Math.sin(phi);
                const uz = -Math.cos(phi) * Math.cos(theta);
                self.target.x += rx * px + ux * py;
                self.target.y += uy * py;
                self.target.z += rz * px + uz * py;
            }

            radius = Math.max(self.minDistance, Math.min(self.maxDistance, radius * scale));
            scale = 1;

            if (self.enableDamping) {
                const keep = Math.max(0, 1 - damp);
                dTheta *= keep;
                dPhi *= keep;
                panX *= keep;
                panY *= keep;
            } else {
                dTheta = 0;
                dPhi = 0;
                panX = 0;
                panY = 0;
            }

            const sinPhiR = Math.sin(phi) * radius;
            const nx = self.target.x + sinPhiR * Math.sin(theta);
            const ny = self.target.y + Math.cos(phi) * radius;
            const nz = self.target.z + sinPhiR * Math.cos(theta);

            if (typeof cam.position.set === 'function') cam.position.set(nx, ny, nz);
            else { cam.position.x = nx; cam.position.y = ny; cam.position.z = nz; }
            if (typeof cam.lookAt === 'function') cam.lookAt(self.target);

            lastCam = { x: cam.position.x, y: cam.position.y, z: cam.position.z };
            lastTgt = { x: self.target.x, y: self.target.y, z: self.target.z };

            if (hasDelta) {
                self.dispatchEvent({ type: 'change' });
                scheduleFallbackRerender();
            }
            return hasDelta;
        };

        const el = this.domElement;
        if (el && el.style) {
            if (!el.style.touchAction) el.style.touchAction = 'none';
            if (!el.style.cursor) el.style.cursor = 'grab';
        }

        function onMouseMove(e) {
            if (!self.enabled || interactionState === 'none') return;
            const dx = e.clientX - prevX;
            const dy = e.clientY - prevY;
            prevX = e.clientX;
            prevY = e.clientY;
            const w = (el && el.clientWidth) || 600;
            const h = (el && el.clientHeight) || 400;
            if (interactionState === 'rotate' && self.enableRotate) {
                dTheta -= ((2 * Math.PI * dx) / w) * self.rotateSpeed;
                dPhi -= ((Math.PI * dy) / h) * self.rotateSpeed;
                self.update();
            } else if (interactionState === 'pan' && self.enablePan) {
                panX -= (dx / w) * 1.5 * self.panSpeed;
                panY += (dy / h) * 1.5 * self.panSpeed;
                self.update();
            }
        }

        function onMouseUp() {
            if (interactionState === 'none') return;
            interactionState = 'none';
            if (el && el.style && el.style.cursor === 'grabbing') el.style.cursor = 'grab';
            if (win.removeEventListener) {
                win.removeEventListener('mousemove', onMouseMove);
                win.removeEventListener('mouseup', onMouseUp);
            }
            self.dispatchEvent({ type: 'end' });
        }

        function onMouseDown(e) {
            if (!self.enabled) return;
            interactionState = (e.button === 2 || e.shiftKey) ? 'pan' : 'rotate';
            prevX = e.clientX;
            prevY = e.clientY;
            if (el && el.style) el.style.cursor = 'grabbing';
            if (win.addEventListener) {
                win.addEventListener('mousemove', onMouseMove);
                win.addEventListener('mouseup', onMouseUp);
            }
            self.dispatchEvent({ type: 'start' });
        }

        function onWheel(e) {
            if (!self.enabled || !self.enableZoom) return;
            if (e.preventDefault) e.preventDefault();
            const factor = Math.pow(0.9, self.zoomSpeed);
            scale *= (e.deltaY > 0 ? 1 / factor : factor);
            self.update();
        }

        function onContextMenu(e) {
            if (self.enabled && self.enablePan && e.preventDefault) e.preventDefault();
        }

        function onTouchStart(e) {
            if (!self.enabled || !e.touches) return;
            if (e.touches.length === 1 && self.enableRotate) {
                interactionState = 'rotate';
                prevX = e.touches[0].clientX;
                prevY = e.touches[0].clientY;
                self.dispatchEvent({ type: 'start' });
            } else if (e.touches.length === 2 && self.enableZoom) {
                interactionState = 'pinch';
                const dx = e.touches[0].clientX - e.touches[1].clientX;
                const dy = e.touches[0].clientY - e.touches[1].clientY;
                pinchDist = Math.sqrt(dx * dx + dy * dy) || 1;
                self.dispatchEvent({ type: 'start' });
            }
        }

        function onTouchMove(e) {
            if (!self.enabled || !e.touches || interactionState === 'none') return;
            if (e.preventDefault) e.preventDefault();
            if (interactionState === 'rotate' && e.touches.length === 1) {
                const dx = e.touches[0].clientX - prevX;
                const dy = e.touches[0].clientY - prevY;
                prevX = e.touches[0].clientX;
                prevY = e.touches[0].clientY;
                const w = (el && el.clientWidth) || 600;
                const h = (el && el.clientHeight) || 400;
                dTheta -= ((2 * Math.PI * dx) / w) * self.rotateSpeed;
                dPhi -= ((Math.PI * dy) / h) * self.rotateSpeed;
                self.update();
            } else if (interactionState === 'pinch' && e.touches.length === 2) {
                const dx = e.touches[0].clientX - e.touches[1].clientX;
                const dy = e.touches[0].clientY - e.touches[1].clientY;
                const nextDist = Math.sqrt(dx * dx + dy * dy) || 1;
                scale *= pinchDist / nextDist;
                pinchDist = nextDist;
                self.update();
            }
        }

        function onTouchEnd() {
            if (interactionState === 'none') return;
            interactionState = 'none';
            self.dispatchEvent({ type: 'end' });
        }

        if (el && el.addEventListener) {
            el.addEventListener('mousedown', onMouseDown);
            el.addEventListener('wheel', onWheel, { passive: false });
            el.addEventListener('contextmenu', onContextMenu);
            el.addEventListener('touchstart', onTouchStart, { passive: false });
            el.addEventListener('touchmove', onTouchMove, { passive: false });
            el.addEventListener('touchend', onTouchEnd);
        }

        this.dispose = function () {
            onMouseUp();
            if (el && el.removeEventListener) {
                el.removeEventListener('mousedown', onMouseDown);
                el.removeEventListener('wheel', onWheel);
                el.removeEventListener('contextmenu', onContextMenu);
                el.removeEventListener('touchstart', onTouchStart);
                el.removeEventListener('touchmove', onTouchMove);
                el.removeEventListener('touchend', onTouchEnd);
            }
        };

        this.saveState();
        this.update();
    }

    try {
        THREE.OrbitControls = OrbitControls;
    } catch (_err) {
        win.THREE = Object.assign({}, THREE, { OrbitControls });
    }
    win.OrbitControls = OrbitControls;
}

function buildOfflineOrbitControlsShimScript() {
    return `(${installOfflineOrbitControls.toString()})(window);`;
}

/**
 * Rewrites ES module Three.js / OrbitControls imports into globals backed by offline window.THREE,
 * so LLM snippets written with `import * as THREE from 'three'` or `import { OrbitControls } from ...`
 * run cleanly inside offline non-module sandbox scripts.
 */
function normalizeThreeJsCodeImports(code = '') {
    return String(code || '')
        .replace(
            /^\s*import\s+\*\s+as\s+([A-Za-z_$][\w$]*)\s+from\s+['"][^'"]*three[^'"]*['"]\s*;?/gm,
            (_m, alias) => (alias === 'THREE' ? '/* THREE provided offline */' : `const ${alias} = window.THREE;`),
        )
        .replace(
            /^\s*import\s+([A-Za-z_$][\w$]*)\s+from\s+['"][^'"]*three[^'"]*['"]\s*;?/gm,
            (_m, alias) => (alias === 'THREE' ? '/* THREE provided offline */' : `const ${alias} = window.THREE;`),
        )
        .replace(
            /^\s*import\s*\{([^}]+)\}\s*from\s+['"][^'"]*(?:three|OrbitControls)[^'"]*['"]\s*;?/gim,
            (_m, specifiers) => {
                const destructured = String(specifiers)
                    .split(',')
                    .map((s) => s.trim())
                    .filter(Boolean)
                    .map((s) => s.replace(/\s+as\s+/i, ': '))
                    .join(', ');
                return destructured ? `const { ${destructured} } = window.THREE;` : '';
            },
        );
}

function resolveThreeVendorSrc() {
    try {
        return new URL('../../vendor/three.min.js', window.location.href).href;
    } catch (_error) {
        return '../../vendor/three.min.js';
    }
}

// The preview frame is sandboxed with an opaque origin, which cannot load
// file:// scripts. The parent reads the local vendor build once and the
// preview inlines it; if that read fails we fall back to <script src>.
let threeVendorSourcePromise = null;
function loadThreeVendorSource() {
    if (!threeVendorSourcePromise) {
        const pending = typeof fetch === 'function'
            ? Promise.resolve()
                .then(() => fetch(resolveThreeVendorSrc()))
                .then((res) => (res && res.ok ? res.text() : null))
                .catch(() => null)
            : Promise.resolve(null);
        threeVendorSourcePromise = pending.then((text) => {
            if (!text) threeVendorSourcePromise = null;
            return text || null;
        });
    }
    return threeVendorSourcePromise;
}

function buildThreeJsPreviewHtml(codeContent, frameId, vendorSource = null) {
    const normalizedCode = normalizeThreeJsCodeImports(codeContent);
    const safeScriptContent = String(normalizedCode || '').replace(/<\/script/gi, '<\\/script');
    const threeScriptSrc = resolveThreeVendorSrc();
    const threeScriptTag = vendorSource
        ? `<script data-unistudy-three-vendor="inline">${String(vendorSource).replace(/<\/script/gi, '<\\/script')}<\/script>`
        : `<script src="${escapeHtml(threeScriptSrc)}"><\/script>`;
    const orbitShimTag = `<script data-unistudy-three-orbit="inline">${buildOfflineOrbitControlsShimScript().replace(/<\/script/gi, '<\\/script')}<\/script>`;

    return `
        <!DOCTYPE html>
        <html>
        <head>
            <meta charset="UTF-8">
            <script>${buildSandboxStorageShimScript()}<\/script>
            <style>
                html, body {
                    width: 100%;
                    height: 100%;
                    margin: 0;
                    overflow: hidden;
                    background: #020617;
                }
                #unistudy-three-mount {
                    width: 100%;
                    height: 420px;
                    min-height: 360px;
                    overflow: hidden;
                    position: relative;
                }
                canvas {
                    display: block;
                    max-width: 100%;
                }
                .unistudy-three-error {
                    color: #fecaca;
                    background: #450a0a;
                    border: 1px solid #ef4444;
                    font: 13px/1.5 'UniStudy Code', 'Cascadia Code', Consolas, Monaco, monospace;
                    margin: 16px;
                    padding: 14px;
                    border-radius: 8px;
                    white-space: pre-wrap;
                }
                .unistudy-three-status {
                    color: #bae6fd;
                    background: rgba(14, 116, 144, 0.18);
                    border: 1px solid rgba(56, 189, 248, 0.35);
                    font: 13px/1.5 'UniStudy Code', 'Cascadia Code', Consolas, Monaco, monospace;
                    margin: 16px;
                    padding: 14px;
                    border-radius: 8px;
                    white-space: pre-wrap;
                }
            </style>
        </head>
        <body>
            <div id="unistudy-three-mount"></div>
            ${threeScriptTag}
            ${orbitShimTag}
            <script>
                const frameId = ${JSON.stringify(frameId)};
                const mount = document.getElementById('unistudy-three-mount');
                const container = mount;
                window.container = mount;
                window.mount = mount;
                const originalBodyAppendChild = document.body.appendChild.bind(document.body);
                const originalBodyInsertBefore = document.body.insertBefore.bind(document.body);
                let firstRenderer = null;
                let lastPreviewStatus = 'loading';

                function shouldMountInsidePreview(node) {
                    return node && node.nodeType === 1 && String(node.tagName || '').toUpperCase() === 'CANVAS';
                }

                function clearInlineStatus() {
                    mount.querySelectorAll('.unistudy-three-status').forEach(element => element.remove());
                }

                document.body.appendChild = function(node) {
                    if (shouldMountInsidePreview(node)) {
                        clearInlineStatus();
                        return mount.appendChild(node);
                    }
                    return originalBodyAppendChild(node);
                };

                document.body.insertBefore = function(node, before) {
                    if (shouldMountInsidePreview(node)) {
                        clearInlineStatus();
                        return mount.insertBefore(node, before && before.parentNode === mount ? before : null);
                    }
                    return originalBodyInsertBefore(node, before);
                };

                const originalMountAppendChild = mount.appendChild.bind(mount);
                mount.appendChild = function(node) {
                    if (shouldMountInsidePreview(node)) {
                        clearInlineStatus();
                    }
                    return originalMountAppendChild(node);
                };

                function postStatus(status, message) {
                    if (status === 'ready') {
                        clearInlineStatus();
                    }
                    lastPreviewStatus = status;
                    window.parent.postMessage({
                        type: 'unistudy-preview-status',
                        status,
                        message: message || '',
                        frameId
                    }, '*');
                }

                function reportHeight() {
                    const height = Math.max(360, mount.scrollHeight || mount.clientHeight || document.body.scrollHeight || 360);
                    window.parent.postMessage({
                        type: 'unistudy-html-resize',
                        height,
                        frameId
                    }, '*');
                }

                function showError(error) {
                    mount.innerHTML = '<div class="unistudy-three-error">' +
                        'Three.js preview failed:\\n\\n' +
                        String(error && (error.stack || error.message) || error)
                            .replace(/[&<>]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[ch])) +
                        '</div>';
                    postStatus('error', String(error && (error.message || error.stack) || error));
                    reportHeight();
                }

                function showStatus(message) {
                    if (mount.children.length === 0) {
                        mount.innerHTML = '<div class="unistudy-three-status">' +
                            String(message || 'Preparing Three.js preview...')
                                .replace(/[&<>]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[ch])) +
                            '</div>';
                    }
                }

                function assertWebGlAvailable() {
                    const canvas = document.createElement('canvas');
                    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl') || canvas.getContext('experimental-webgl');
                    if (!gl) {
                        throw new Error('WebGL is not available in this preview iframe.');
                    }
                }

                function canvasLooksBlank(canvas) {
                    if (!canvas || typeof canvas.getContext !== 'function') {
                        return true;
                    }

                    const width = Math.max(1, Math.min(canvas.width || canvas.clientWidth || 1, 64));
                    const height = Math.max(1, Math.min(canvas.height || canvas.clientHeight || 1, 64));
                    const probe = document.createElement('canvas');
                    probe.width = width;
                    probe.height = height;
                    const ctx = probe.getContext('2d');
                    if (!ctx) {
                        return false;
                    }

                    try {
                        ctx.drawImage(canvas, 0, 0, width, height);
                        const pixels = ctx.getImageData(0, 0, width, height).data;
                        for (let index = 3; index < pixels.length; index += 4) {
                            if (pixels[index] !== 0 || pixels[index - 1] !== 0 || pixels[index - 2] !== 0 || pixels[index - 3] !== 0) {
                                return false;
                            }
                        }
                        return true;
                    } catch (_error) {
                        return false;
                    }
                }

                function reportReadyOrBlank() {
                    const canvas = mount.querySelector('canvas');
                    if (!canvas) {
                        postStatus('blank', 'Three.js 代码执行完成，但没有创建 canvas。请确认 renderer.domElement 已挂载。');
                        return;
                    }

                    if (canvasLooksBlank(canvas)) {
                        postStatus('blank', 'Three.js canvas 已创建，但首帧看起来仍是空白。可能尚未调用 renderer.render(scene, camera)。');
                        return;
                    }

                    postStatus('ready', 'Three.js 预览已渲染');
                }

                window.addEventListener('error', (event) => {
                    showError(event.error || event.message || 'Three.js preview runtime error');
                });

                window.addEventListener('unhandledrejection', (event) => {
                    showError(event.reason || 'Three.js preview promise rejection');
                });

                window.addEventListener('load', () => {
                    try {
                        postStatus('loading', '正在加载本地 Three.js vendor...');
                        if (!window.THREE) {
                            throw new Error('THREE is not available. Check vendor/three.min.js path: ${String(threeScriptSrc).replace(/\\/g, '\\\\').replace(/'/g, "\\'")}');
                        }
                        assertWebGlAvailable();
                        showStatus('Three.js 已加载，正在执行预览脚本...');

                        const OriginalRenderer = THREE.WebGLRenderer;
                        THREE.WebGLRenderer = function(...args) {
                            let patchedArgs = args;
                            if (args.length === 0) {
                                patchedArgs = [{ preserveDrawingBuffer: true }];
                            } else if (args[0] && typeof args[0] === 'object' && args[0].preserveDrawingBuffer === undefined) {
                                patchedArgs = [{ ...args[0], preserveDrawingBuffer: true }, ...args.slice(1)];
                            }
                            let renderer;
                            try {
                                renderer = new OriginalRenderer(...patchedArgs);
                            } catch (error) {
                                throw new Error('THREE.WebGLRenderer 初始化失败：' + (error && error.message || error));
                            }
                            firstRenderer = firstRenderer || renderer;
                            if (renderer && renderer.domElement && !renderer.domElement.isConnected) {
                                mount.appendChild(renderer.domElement);
                            }

                            const originalRender = renderer.render.bind(renderer);
                            let lastScene = null;
                            let lastCamera = null;
                            let renderedSinceTick = false;
                            window.__unistudyScheduleThreeRerender = function () {
                                if (!renderedSinceTick && lastScene && lastCamera) {
                                    try { originalRender(lastScene, lastCamera); } catch (_e) { /* ignore */ }
                                }
                                renderedSinceTick = false;
                            };
                            renderer.render = function(scene, camera) {
                                lastScene = scene;
                                lastCamera = camera;
                                renderedSinceTick = true;
                                const result = originalRender(scene, camera);
                                if (lastPreviewStatus !== 'ready') {
                                    if (scene && Array.isArray(scene.children) && scene.children.length > 0 && !canvasLooksBlank(renderer.domElement)) {
                                        postStatus('ready', 'Three.js 预览已渲染');
                                    } else {
                                        reportReadyOrBlank();
                                    }
                                }
                                setTimeout(function () { renderedSinceTick = false; }, 0);
                                return result;
                            };

                            const originalSetSize = renderer.setSize.bind(renderer);
                            renderer.setSize = function(width, height, updateStyle) {
                                const nextWidth = Number.isFinite(width) && width > 0 ? Math.min(width, mount.clientWidth || width) : (mount.clientWidth || 640);
                                const nextHeight = Number.isFinite(height) && height > 0 ? Math.min(height, 720) : 420;
                                return originalSetSize(nextWidth, nextHeight, updateStyle);
                            };

                            return renderer;
                        };
                        THREE.WebGLRenderer.prototype = OriginalRenderer.prototype;

                        ${safeScriptContent}

                        setTimeout(reportHeight, 50);
                        setTimeout(reportHeight, 500);
                        setTimeout(() => {
                            if (lastPreviewStatus !== 'ready' && lastPreviewStatus !== 'error' && lastPreviewStatus !== 'blank') {
                                reportReadyOrBlank();
                            }
                        }, 700);
                    } catch (error) {
                        showError(error);
                    }
                });

                if (window.ResizeObserver) {
                    new ResizeObserver(reportHeight).observe(mount);
                } else {
                    setInterval(reportHeight, 500);
                }
            <\/script>
        </body>
        </html>
    `;
}

function shouldBlockPreviewBlock(preElement, content) {
    if (preElement.dataset.richHtmlPreview === "true" ||
        preElement.dataset.richHtmlPreview === "blocked") return true;

    const isInsideRichBubble = preElement.closest('.tool-request-bubble, .unistudy-tool-result-bubble, .learning-diary-bubble');
    if (isInsideRichBubble) {
        console.log('[ContentProcessor] Skipping preview: inside rich-render bubble');
        preElement.dataset.richHtmlPreview = "blocked";
        return true;
    }

    if (String(content || '').includes('「始」') || String(content || '').includes('「末」')) {
        console.log('[ContentProcessor] Skipping preview: contains tool markers');
        preElement.dataset.richHtmlPreview = "blocked";
        return true;
    }

    return false;
}

function resolveHostPreviewThemeSnapshot() {
    const isLight = typeof document !== 'undefined'
        && Boolean(document.body?.classList?.contains('light-theme'));
    const theme = isLight ? 'light' : 'dark';
    const tokens = isLight
        ? {
            bg: '#ffffff',
            surface: '#f6f7f9',
            ink: '#18181b',
            muted: '#52525b',
            border: 'rgba(15, 23, 42, 0.1)',
            accent: '#4d6bfe',
        }
        : {
            bg: '#1b1d21',
            surface: '#23262d',
            ink: '#e8eaed',
            muted: '#9aa0a6',
            border: 'rgba(255, 255, 255, 0.11)',
            accent: '#7aa2ff',
        };
    return { theme, tokens };
}

function buildHtmlPreviewDocument(htmlContent, frameId) {
    const safeFrameId = JSON.stringify(frameId);
    const { theme, tokens } = resolveHostPreviewThemeSnapshot();
    const cssVars = [
        `--unistudy-bg: ${tokens.bg};`,
        `--unistudy-surface: ${tokens.surface};`,
        `--unistudy-ink: ${tokens.ink};`,
        `--unistudy-muted: ${tokens.muted};`,
        `--unistudy-border: ${tokens.border};`,
        `--unistudy-accent: ${tokens.accent};`,
        `--dsw-alias-bg-layer-1: ${tokens.bg};`,
        `--dsw-alias-bg-module-platform: ${tokens.surface};`,
        `--dsw-alias-label-primary: ${tokens.ink};`,
        `--dsw-alias-label-secondary: ${tokens.muted};`,
        `--dsw-alias-border-l2: ${tokens.border};`,
        `--accent-color: ${tokens.accent};`,
    ].join('\n                    ');
    return `
        <!DOCTYPE html>
        <html data-theme="${theme}">
        <head>
            <meta charset="UTF-8">
            <style>
                :root {
                    color-scheme: ${theme};
                    ${cssVars}
                }
                html, body { margin: 0; padding: 0; overflow: hidden; height: auto; }
                body {
                    padding: 20px;
                    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
                    background: var(--unistudy-bg);
                    color: var(--unistudy-ink);
                    line-height: 1.5;
                    box-sizing: border-box;
                    min-height: 100px;
                    transition: background-color 0.2s ease, color 0.2s ease;
                }
                * { box-sizing: border-box; }
                img { max-width: 100%; height: auto; }
                a { color: var(--unistudy-accent); }
            </style>
            <script>${buildSandboxStorageShimScript()}<\/script>
            <script>(function () { const frameId = ${safeFrameId};${buildLabBridgeScript()}
            })();<\/script>
            <script>
                window.addEventListener('message', (event) => {
                    const msg = event && event.data;
                    if (!msg || msg.type !== 'unistudy-theme-sync') return;
                    const nextTheme = msg.theme === 'dark' ? 'dark' : 'light';
                    document.documentElement.setAttribute('data-theme', nextTheme);
                    document.documentElement.style.colorScheme = nextTheme;
                    const t = msg.tokens || {};
                    const rootStyle = document.documentElement.style;
                    if (t.bg) { rootStyle.setProperty('--unistudy-bg', t.bg); rootStyle.setProperty('--dsw-alias-bg-layer-1', t.bg); }
                    if (t.surface) { rootStyle.setProperty('--unistudy-surface', t.surface); rootStyle.setProperty('--dsw-alias-bg-module-platform', t.surface); }
                    if (t.ink) { rootStyle.setProperty('--unistudy-ink', t.ink); rootStyle.setProperty('--dsw-alias-label-primary', t.ink); }
                    if (t.muted) { rootStyle.setProperty('--unistudy-muted', t.muted); rootStyle.setProperty('--dsw-alias-label-secondary', t.muted); }
                    if (t.border) { rootStyle.setProperty('--unistudy-border', t.border); rootStyle.setProperty('--dsw-alias-border-l2', t.border); }
                    if (t.accent) { rootStyle.setProperty('--unistudy-accent', t.accent); rootStyle.setProperty('--accent-color', t.accent); }
                });
            <\/script>
        </head>
        <body>
            <div id="unistudy-preview-wrapper">${htmlContent}</div>
            <script>
                const frameId = ${safeFrameId};
                function postStatus(status, message) {
                    window.parent.postMessage({
                        type: 'unistudy-preview-status',
                        status,
                        message: message || '',
                        frameId
                    }, '*');
                }
                function updateHeight() {
                    const wrapper = document.getElementById('unistudy-preview-wrapper');
                    if (!wrapper) return;
                    const height = Math.max(wrapper.scrollHeight + 40, document.body.scrollHeight);
                    window.parent.postMessage({
                        type: 'unistudy-html-resize',
                        height: height,
                        frameId
                    }, '*');
                }
                window.addEventListener('error', (event) => {
                    postStatus('error', String(event.error && (event.error.stack || event.error.message) || event.message || 'HTML preview runtime error'));
                });
                window.addEventListener('unhandledrejection', (event) => {
                    postStatus('error', String(event.reason && (event.reason.stack || event.reason.message) || event.reason || 'HTML preview promise rejection'));
                });
                window.onload = () => {
                    postStatus('ready', 'HTML 预览已加载');
                    setTimeout(updateHeight, 50);
                    setTimeout(updateHeight, 500);
                };
                if (window.ResizeObserver) {
                    new ResizeObserver(updateHeight).observe(document.body);
                } else {
                    setInterval(updateHeight, 500);
                }
            <\/script>
        </body>
        </html>
    `;
}

function createIframePreview(preElement, options) {
    if (shouldBlockPreviewBlock(preElement, options.content)) return;

    preElement.dataset.richHtmlPreview = "true";

    const container = document.createElement('div');
    container.className = options.containerClassName || 'unistudy-html-preview-container';
    preElement.parentNode.insertBefore(container, preElement);
    container.appendChild(preElement);

    const actionBtn = document.createElement('button');
    actionBtn.className = 'unistudy-html-preview-toggle';
    actionBtn.innerHTML = options.openLabel || '<span>▶️ 播放</span>';
    actionBtn.title = options.title || '切换预览 / 源码';
    actionBtn.dataset.interactivePreview = 'true';
    actionBtn.type = 'button';
    container.appendChild(actionBtn);

    const statusEl = document.createElement('div');
    statusEl.className = 'unistudy-html-preview-status';
    statusEl.hidden = true;
    statusEl.setAttribute('role', 'status');
    container.appendChild(statusEl);

    let previewFrame = null;
    let messageHandler = null;
    let themeObserver = null;
    let loadTimeout = null;
    let previewStatus = 'idle';
    const frameId = `${options.frameIdPrefix || 'unistudy-frame'}-${Math.random().toString(36).substr(2, 9)}`;

    const setPreviewStatus = (status, message = '') => {
        previewStatus = status;
        container.dataset.previewStatus = status;
        statusEl.hidden = status === 'idle' || status === 'ready';
        statusEl.className = `unistudy-html-preview-status is-${status}`;
        // 出错/空白时先给一句好懂的话，原始信息放在下面的小字和悬停提示里。
        const friendlyTitle = {
            error: '这个互动没能顺利跑起来',
            blank: '这个互动暂时是空白的',
        }[status];
        const fallback = {
            loading: '正在把互动画出来…',
            error: '可以切到代码看看，或者让我重新生成一次。',
            blank: '内容已经运行完，但画面里还没有东西。',
            ready: '预览已就绪',
        }[status] || '';
        const text = String(message || fallback);
        statusEl.replaceChildren();
        statusEl.removeAttribute('title');
        if (friendlyTitle) {
            const titleEl = statusEl.ownerDocument.createElement('span');
            titleEl.className = 'unistudy-html-preview-status__title';
            titleEl.textContent = friendlyTitle;
            const detailEl = statusEl.ownerDocument.createElement('span');
            detailEl.className = 'unistudy-html-preview-status__detail';
            detailEl.textContent = text;
            statusEl.append(titleEl, detailEl);
            statusEl.title = text;
        } else {
            statusEl.textContent = text;
        }

        if (status === 'ready' || status === 'error' || status === 'blank') {
            if (loadTimeout) {
                clearTimeout(loadTimeout);
                loadTimeout = null;
            }
        }
    };

    const destroyPreview = () => {
        if (themeObserver) {
            themeObserver.disconnect();
            themeObserver = null;
        }
        if (messageHandler) {
            window.removeEventListener('message', messageHandler);
            messageHandler = null;
        }
        if (loadTimeout) {
            clearTimeout(loadTimeout);
            loadTimeout = null;
        }
        if (previewFrame) {
            try {
                previewFrame.srcdoc = '';
                previewFrame.src = 'about:blank';
                previewFrame.contentWindow?.stop?.();
            } catch (e) { /* ignore */ }
            previewFrame.remove();
            previewFrame = null;
        }
        setPreviewStatus('idle');
    };

    container._previewCleanup = destroyPreview;

    const openPreview = () => {
        if (container.classList.contains('preview-mode')) return;

        const initialHeight = Math.max(preElement.offsetHeight || 0, options.fallbackHeight || 220);
        container.style.minHeight = initialHeight + 'px';
        container.classList.add('preview-mode');
        actionBtn.innerHTML = options.closeLabel || '<span class="material-symbols-outlined ui-icon" aria-hidden="true">undo</span><span>返回</span>';
        setPreviewStatus('loading', options.loadingLabel || '正在把互动画出来…');

        if (!previewFrame) {
            previewFrame = document.createElement('iframe');
            previewFrame.className = options.frameClassName || 'unistudy-html-preview-frame';
            previewFrame.dataset.frameId = frameId;
            if (options.sandbox) {
                previewFrame.setAttribute('sandbox', options.sandbox);
            }
            previewFrame.style.height = initialHeight + 'px';
            previewFrame.addEventListener('load', () => {
                try {
                    const snapshot = resolveHostPreviewThemeSnapshot();
                    previewFrame?.contentWindow?.postMessage({
                        type: 'unistudy-theme-sync',
                        theme: snapshot.theme,
                        tokens: snapshot.tokens,
                    }, '*');
                } catch (_err) { /* ignore cross-origin */ }
                if (previewStatus === 'loading') {
                    setPreviewStatus('ready', '预览已加载');
                }
            });

            if (typeof MutationObserver !== 'undefined' && document.body) {
                themeObserver = new MutationObserver(() => {
                    if (!previewFrame?.contentWindow) return;
                    try {
                        const snapshot = resolveHostPreviewThemeSnapshot();
                        previewFrame.contentWindow.postMessage({
                            type: 'unistudy-theme-sync',
                            theme: snapshot.theme,
                            tokens: snapshot.tokens,
                        }, '*');
                    } catch (_err) { /* ignore */ }
                });
                themeObserver.observe(document.body, { attributes: true, attributeFilter: ['class'] });
            }

            messageHandler = (msg) => {
                if (msg.data && msg.data.type === 'unistudy-html-resize' && msg.data.frameId === frameId) {
                    if (previewFrame) {
                        previewFrame.style.transition = 'height 0.3s ease';
                        previewFrame.style.height = msg.data.height + 'px';
                        container.style.minHeight = msg.data.height + 'px';
                    }
                } else if (msg.data && msg.data.type === 'unistudy-preview-status' && msg.data.frameId === frameId) {
                    setPreviewStatus(msg.data.status || 'ready', msg.data.message || '');
                } else if (msg.data && msg.data.type === INLINE_LAB_TELEMETRY_MESSAGE && msg.data.frameId === frameId
                    && previewFrame && msg.source === previewFrame.contentWindow) {
                    const state = sanitizeLabTelemetryState(msg.data.state);
                    if (state) {
                        document.dispatchEvent(new CustomEvent(INLINE_LAB_TELEMETRY_EVENT, { detail: { frameId, state } }));
                    }
                }
            };
            window.addEventListener('message', messageHandler);

            loadTimeout = setTimeout(() => {
                if (previewStatus === 'loading') {
                    setPreviewStatus('error', options.timeoutLabel || '等了一会儿还没画出来，可能是代码里有地方卡住了。');
                }
            }, options.loadTimeoutMs || 3000);

            const frameForSrcdoc = previewFrame;
            const srcdoc = options.buildSrcdoc(frameId);
            if (srcdoc && typeof srcdoc.then === 'function') {
                srcdoc.then((html) => {
                    if (previewFrame === frameForSrcdoc) previewFrame.srcdoc = html;
                }, (error) => {
                    if (previewFrame === frameForSrcdoc) setPreviewStatus('error', String(error && error.message || error));
                });
            } else {
                previewFrame.srcdoc = srcdoc;
            }
            container.appendChild(previewFrame);
        }

        setTimeout(() => {
            preElement.style.display = 'none';
        }, 50);
    };

    const showSource = () => {
        if (!container.classList.contains('preview-mode')) return;

        container.classList.remove('preview-mode');
        actionBtn.innerHTML = options.openLabel || '<span class="material-symbols-outlined ui-icon" aria-hidden="true">play_arrow</span><span>播放</span>';
        preElement.style.display = 'block';
        destroyPreview();
        container.style.minHeight = '';
    };

    actionBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();

        if (container.classList.contains('preview-mode')) {
            showSource();
        } else {
            openPreview();
        }
    });

    if (options.autoOpen === true && !preElement.closest('.is-streaming, .streaming-message, [data-streaming="true"]')) {
        openPreview();
    }
}

function setupThreeJsPreview(preElement, codeContent) {
    createIframePreview(preElement, {
        content: codeContent,
        frameIdPrefix: 'unistudy-three',
        containerClassName: 'unistudy-html-preview-container unistudy-three-preview-container',
        frameClassName: 'unistudy-html-preview-frame unistudy-three-preview-frame',
        openLabel: '<span class="material-symbols-outlined ui-icon" aria-hidden="true">play_arrow</span><span>预览 3D 演示</span>',
        closeLabel: '<span class="material-symbols-outlined ui-icon" aria-hidden="true">undo</span><span>返回源码</span>',
        title: '切换 Three.js 预览 / 源码',
        fallbackHeight: 420,
        sandbox: PREVIEW_IFRAME_SANDBOX,
        autoOpen: true,
        buildSrcdoc: (frameId) => loadThreeVendorSource()
            .then((vendorSource) => buildThreeJsPreviewHtml(codeContent, frameId, vendorSource)),
    });
}

const HTML_THREE_CDN_DETECT_RE = /<script\b[^>]*\bsrc=["']https?:\/\/[^"']*(?:three(?:\.min|\.module)?\.js|OrbitControls(?:\.js)?)[^"']*["'][^>]*>\s*<\/script>/i;
const HTML_THREE_CDN_STRIP_RE = /<script\b[^>]*\bsrc=["']https?:\/\/[^"']*(?:three(?:\.min|\.module)?\.js|OrbitControls(?:\.js)?)[^"']*["'][^>]*>\s*<\/script>/gi;
const HTML_THREE_IMPORTMAP_RE = /<script\b[^>]*\btype=["']importmap["'][^>]*>[\s\S]*?\bthree\b[\s\S]*?<\/script>/gi;
const HTML_MODULE_SCRIPT_RE = /<script\b([^>]*?)\btype=["']module["']([^>]*)>([\s\S]*?)<\/script>/gi;

function htmlNeedsThreeVendor(htmlContent = '') {
    const raw = String(htmlContent || '');
    return HTML_THREE_CDN_DETECT_RE.test(raw)
        || /\bTHREE\.(?:Scene|WebGLRenderer|PerspectiveCamera|Mesh|OrbitControls)\b/.test(raw)
        || /\bfrom\s+['"](?:three|https?:\/\/[^'"]*three)/i.test(raw);
}

function normalizeThreeJsHtmlImports(htmlContent = '', vendorSource = null) {
    let patched = String(htmlContent || '')
        .replace(HTML_THREE_CDN_STRIP_RE, '')
        .replace(HTML_THREE_IMPORTMAP_RE, '')
        .replace(HTML_MODULE_SCRIPT_RE, (full, beforeAttrs, afterAttrs, body) => {
            if (!/\b(?:three|OrbitControls)\b/i.test(body)) return full;
            const attrs = `${beforeAttrs || ''} ${afterAttrs || ''}`.trim();
            const openTag = attrs ? `<script ${attrs}>` : '<script>';
            return `${openTag}\n${normalizeThreeJsCodeImports(body)}\n</script>`;
        });

    const vendorTag = vendorSource
        ? `<script data-unistudy-three-vendor="inline">${String(vendorSource).replace(/<\/script/gi, '<\\/script')}<\/script>`
        : `<script src="${escapeHtml(resolveThreeVendorSrc())}"><\/script>`;
    const orbitTag = `<script data-unistudy-three-orbit="inline">${buildOfflineOrbitControlsShimScript().replace(/<\/script/gi, '<\\/script')}
(function () {
    if (!window.THREE || !window.THREE.WebGLRenderer || window.THREE.__unistudyHtmlRerenderHooked) return;
    const Orig = window.THREE.WebGLRenderer;
    function WrappedRenderer() {
        const inst = Reflect.construct(Orig, arguments, new.target || Orig);
        const origRender = inst.render.bind(inst);
        let lastScene = null;
        let lastCam = null;
        let rendered = false;
        window.__unistudyScheduleThreeRerender = function () {
            if (!rendered && lastScene && lastCam) {
                try { origRender(lastScene, lastCam); } catch (_e) { /* ignore */ }
            }
            rendered = false;
        };
        inst.render = function (s, c) {
            lastScene = s;
            lastCam = c;
            rendered = true;
            const out = origRender(s, c);
            setTimeout(function () { rendered = false; }, 0);
            return out;
        };
        return inst;
    }
    WrappedRenderer.prototype = Orig.prototype;
    WrappedRenderer.__unistudyHtmlRerenderHooked = true;
    window.THREE.WebGLRenderer = WrappedRenderer;
    window.THREE.__unistudyHtmlRerenderHooked = true;
})();<\/script>`;
    patched = `${vendorTag}\n${orbitTag}\n${patched}`;
    return patched;
}

/**
 * Sets up a play/return toggle for HTML code blocks.
 * @param {HTMLElement} preElement - The pre element containing the code.
 * @param {string} htmlContent - The raw HTML content.
 */
function setupHtmlPreview(preElement, htmlContent) {
    const needsThree = htmlNeedsThreeVendor(htmlContent);
    const shouldAutoOpen = needsThree || /<(?:script|canvas|svg)\b/i.test(String(htmlContent || ''));
    createIframePreview(preElement, {
        content: htmlContent,
        frameIdPrefix: 'unistudy-frame',
        openLabel: '<span class="material-symbols-outlined ui-icon" aria-hidden="true">play_arrow</span><span>播放互动演示</span>',
        closeLabel: '<span class="material-symbols-outlined ui-icon" aria-hidden="true">undo</span><span>返回源码</span>',
        title: '切换 HTML 预览 / 源码',
        fallbackHeight: needsThree ? 420 : 360,
        sandbox: PREVIEW_IFRAME_SANDBOX,
        autoOpen: shouldAutoOpen,
        buildSrcdoc: (frameId) => {
            if (needsThree) {
                return loadThreeVendorSource().then((vendorSource) => (
                    buildHtmlPreviewDocument(normalizeThreeJsHtmlImports(htmlContent, vendorSource), frameId)
                ));
            }
            return buildHtmlPreviewDocument(htmlContent, frameId);
        },
    });
}

/**
 * Processes interactive buttons in AI messages
 * @param {HTMLElement} contentDiv The message content element.
 */
function processInteractiveButtons(contentDiv, settings = {}) {
    if (!contentDiv) return;

    // 如果在全局设置中禁用了AI消息按钮，则直接返回
    if (settings.enableAiMessageButtons === false) {
        return;
    }

    // Find all button elements
    const buttons = contentDiv.querySelectorAll('button');

    buttons.forEach(button => {
        // Skip internal UniStudy / DeepSeek Harness chrome buttons so clicks toggle UI instead of sending chat messages
        if (button.dataset.interactivePreview === 'true'
            || button.dataset.unistudyUiButton === 'true'
            || button.classList.contains('dsh-tool-row__header')
            || button.classList.contains('dsh-code-copy-btn')
            || button.classList.contains('message-citation-chip')
            || button.classList.contains('unistudy-html-preview-toggle')
            || button.closest('.dsh-tool-timeline, .dsh-code-block, .reasoning-bubble, .unistudy-html-preview-container, .dsh-message-actions, .message-follow-ups, .study-message-actions')) {
            return;
        }

        // Mark as processed
        button.dataset.interactivePreview = 'true';

        // Set up button styling
        setupButtonStyle(button);

        // Add click event listener
        button.addEventListener('click', handleAIButtonClick);

        console.log('[ContentProcessor] Processed interactive button:', button.textContent.trim());
    });
}

/**
 * Sets up functional properties for interactive buttons (no styling)
 * @param {HTMLElement} button The button element
 */
function setupButtonStyle(button) {
    // Ensure button looks clickable
    button.style.cursor = 'pointer';

    // Prevent any form submission or default behavior
    button.type = 'button';
    button.setAttribute('type', 'button');

    // Note: Visual styling is left to AI-defined CSS classes and styles
}

/**
 * Handles click events on AI-generated buttons
 * @param {Event} event The click event
 */
function handleAIButtonClick(event) {
    const button = event.target;

    // Completely prevent any default behavior
    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();

    // Check if button is disabled
    if (button.disabled) {
        return false;
    }

    // Get text to send (priority: data-send attribute > button text)
    const sendText = button.dataset.send || button.textContent.trim();

    // Validate text
    if (!sendText || sendText.length === 0) {
        console.warn('[ContentProcessor] Button has no text to send');
        return false;
    }

    // Format the text to be sent
    let finalSendText = `[[点击按钮:${sendText}]]`;

    // Truncate if the final text is too long
    if (finalSendText.length > 500) {
        console.warn('[ContentProcessor] Button text too long, truncating');
        const maxTextLength = 500 - '[[点击按钮:]]'.length; // Account for '[[点击按钮:' and ']]'
        const truncatedText = sendText.substring(0, maxTextLength);
        finalSendText = `[[点击按钮:${truncatedText}]]`;
    }

    // Disable button to prevent double-click
    disableButton(button);

    // Send the message asynchronously to avoid blocking
    setTimeout(() => {
        sendButtonMessage(finalSendText, button);
    }, 10);

    return false;
}

/**
 * Disables a button and provides visual feedback
 * @param {HTMLElement} button The button to disable
 */
function disableButton(button) {
    button.disabled = true;
    button.style.opacity = '0.6';
    button.style.cursor = 'not-allowed';

    // Add checkmark to indicate it was clicked
    const originalText = button.textContent;
    button.textContent = originalText + ' ?';

    // Store original text for potential restoration
    button.dataset.originalText = originalText;
}

/**
 * Restores a button to its original state
 * @param {HTMLElement} button The button to restore
 */
function restoreButton(button) {
    button.disabled = false;
    button.style.opacity = '1';
    button.style.cursor = 'pointer';

    // Restore original text if available
    if (button.dataset.originalText) {
        button.textContent = button.dataset.originalText;
        delete button.dataset.originalText;
    }
}

/**
 * Sends a message triggered by button click
 * @param {string} text The text to send
 * @param {HTMLElement} button The button that triggered the send
 */
function sendButtonMessage(text, button) {
    try {
        if (window.sendMessage && typeof window.sendMessage === 'function') {
            window.sendMessage(text);
        } else {
            throw new Error('No message sending function available');
        }

        console.log('[ContentProcessor] Button message sent:', text);

    } catch (error) {
        console.error('[ContentProcessor] Failed to send button message:', error);

        // Restore button on error
        restoreButton(button);

        // Show error notification
        showErrorNotification('发送失败，请重试');
    }
}

/**
 * Sends message via main chat interface
 * @param {string} text The text to send
 */
function sendMessageViaMainChat(text) {
    if (window.sendMessage && typeof window.sendMessage === 'function') {
        window.sendMessage(text);
        return;
    }

    throw new Error('UniStudy sendMessage bridge is not available');
}

/**
 * Shows an error notification to the user
 * @param {string} message The error message
 */
function showErrorNotification(message) {
    // Try to use existing notification system
    if (window.uiHelper && typeof window.uiHelper.showToastNotification === 'function') {
        window.uiHelper.showToastNotification(message, 'error');
        return;
    }

    // Fallback: create a simple notification
    const notification = document.createElement('div');
    notification.textContent = message;
    notification.style.cssText = `
        position: fixed;
        top: 20px;
        right: 20px;
        background: #ff4444;
        color: white;
        padding: 12px 20px;
        border-radius: 4px;
        z-index: 10000;
        font-size: 14px;
        box-shadow: 0 2px 8px rgba(0,0,0,0.2);
    `;

    document.body.appendChild(notification);

    // Auto remove after 3 seconds
    setTimeout(() => {
        if (notification.parentNode) {
            document.body.removeChild(notification);
        }
    }, 3000);
}

/**
 * Applies synchronous post-render processing to the message content.
 * This handles tasks like KaTeX, code highlighting, and button processing
 * that do not depend on a fully stable DOM tree from complex innerHTML.
 * @param {HTMLElement} contentDiv The message content element.
 */
function enhanceStandardCodeBlocks(contentDiv) {
    if (!contentDiv || typeof document === 'undefined') return;
    const preBlocks = contentDiv.querySelectorAll('pre');
    preBlocks.forEach((pre) => {
        if (!pre || !pre.parentElement) return;
        if (pre.dataset.dshCodeEnhanced === 'true') return;
        if (pre.dataset.toolRequestPrettified === 'true' || pre.dataset.learningDiaryPrettified === 'true') return;
        if (pre.closest('.tool-request-bubble, .unistudy-tool-result-bubble, .learning-diary-bubble, .dsh-tool-timeline, .unistudy-html-preview-container, .dsh-code-block, .unistudy-desktop-push-placeholder')) {
            return;
        }
        const codeEl = pre.querySelector('code');
        if (!codeEl) return;

        pre.dataset.dshCodeEnhanced = 'true';
        const langClass = Array.from(codeEl.classList || []).find((c) => c.startsWith('language-'));
        const langLabel = langClass ? langClass.replace(/^language-/, '') : 'code';

        const wrapper = document.createElement('div');
        wrapper.className = 'dsh-code-block';

        const banner = document.createElement('div');
        banner.className = 'dsh-code-block__banner';

        const info = document.createElement('span');
        info.className = 'dsh-code-block__lang';
        info.textContent = langLabel;

        const copyBtn = document.createElement('button');
        copyBtn.type = 'button';
        copyBtn.className = 'dsh-code-copy-btn';
        copyBtn.setAttribute('aria-label', '复制代码');
        const copyIconSvg = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/></svg>';
        const checkIconSvg = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>';
        copyBtn.innerHTML = `${copyIconSvg}<span>复制</span>`;
        let resetTimer = null;
        copyBtn.addEventListener('click', async (ev) => {
            ev.preventDefault();
            ev.stopPropagation();
            const rawCode = pre.getAttribute('data-raw-content') || codeEl.textContent || '';
            try {
                await navigator.clipboard?.writeText?.(rawCode);
                copyBtn.innerHTML = `${checkIconSvg}<span>已复制</span>`;
                copyBtn.classList.add('is-copied');
                clearTimeout(resetTimer);
                resetTimer = setTimeout(() => {
                    copyBtn.innerHTML = `${copyIconSvg}<span>复制</span>`;
                    copyBtn.classList.remove('is-copied');
                }, 1200);
            } catch (_err) {
                // Ignore clipboard errors in non-interactive test environments.
            }
        });

        banner.appendChild(info);
        banner.appendChild(copyBtn);
        pre.parentNode.insertBefore(wrapper, pre);
        wrapper.appendChild(banner);
        wrapper.appendChild(pre);
    });
}

function enhanceMarkdownTables(contentDiv) {
    if (!contentDiv || typeof document === 'undefined') return;
    const ownerDoc = contentDiv.ownerDocument || document;
    const tables = contentDiv.querySelectorAll('table');
    tables.forEach((table) => {
        if (!table || !table.parentElement) return;
        if (table.parentElement.classList.contains('md-table-scroll')) return;
        if (table.closest('.tool-request-bubble, .unistudy-tool-result-bubble, .learning-diary-bubble, .dsh-tool-timeline, .unistudy-html-preview-container, .unistudy-desktop-push-placeholder')) {
            return;
        }
        const wrapper = ownerDoc.createElement('div');
        wrapper.className = 'md-table-scroll';
        table.parentElement.insertBefore(wrapper, table);
        wrapper.appendChild(table);
    });
}

function looksLikeSafeSingleDollarMath(content) {
    const trimmedContent = (content || '').trim();
    if (!trimmedContent) return false;

    const hasExplicitMathSignal = /\\|[\^_=+\-*/<>]|[A-Za-z]\s*\(|\b(?:lim|sum|int|frac|sqrt|text|mathrm|mathbf|alpha|beta|gamma|theta|lambda|mu|sigma|pi|infty|nabla|Delta|Phi)\b/i.test(trimmedContent);
    const isSimpleNumericMath = /^[+-]?(?:\d+(?:[.,]\d+)*|\.\d+)(?:\s*(?:%|\\%|‰|°))?$/.test(trimmedContent);
    const isSimpleNumericTuple = /^\(?\s*[+-]?\d+(?:\.\d+)?(?:\s*,\s*[+-]?\d+(?:\.\d+)?)+\s*\)?$/.test(trimmedContent);
    const isSimpleSymbolicTuple = /^\(\s*[A-Za-z_][A-Za-z0-9_']*(?:\s*,\s*[A-Za-z_][A-Za-z0-9_']*)+\s*\)$/.test(trimmedContent);
    const isSimpleIdentifierMath = /^[A-Za-z_][A-Za-z0-9_]*$/.test(trimmedContent);
    const hasPairedAbsBars = /\|[^|\s][^|]*\|/.test(trimmedContent);

    if (/^\d/.test(trimmedContent) && !hasExplicitMathSignal && !isSimpleNumericMath && !isSimpleNumericTuple) return false;
    if (trimmedContent.startsWith('/')) return false;
    if (trimmedContent.startsWith('{') && trimmedContent.endsWith('}')) return false;
    if (trimmedContent.includes('|')) {
        const looksLikeTableDivider = /\s\|\s/.test(trimmedContent) && !/\\(?:mid|vert|left|right)/.test(trimmedContent);
        if (looksLikeTableDivider || (!hasPairedAbsBars && !hasExplicitMathSignal)) {
            return false;
        }
    }

    return hasExplicitMathSignal || hasPairedAbsBars || isSimpleNumericMath || isSimpleNumericTuple || isSimpleSymbolicTuple || isSimpleIdentifierMath;
}

function normalizeSafeSingleDollarMathInTextNodes(root) {
    if (!root) return;
    const ownerDocument = root.ownerDocument || (typeof document !== 'undefined' ? document : null);
    const NodeFilterRef = ownerDocument?.defaultView?.NodeFilter || (typeof NodeFilter !== 'undefined' ? NodeFilter : null);
    if (!ownerDocument || !NodeFilterRef) return;

    const walker = ownerDocument.createTreeWalker(
        root,
        NodeFilterRef.SHOW_TEXT,
        (node) => {
            const parent = node.parentElement;
            if (!parent) return NodeFilterRef.FILTER_REJECT;

            if (parent.closest('pre, code, script, style, textarea, .katex, .dsh-tool-timeline, .dsh-tool-io-card, .dsh-code-block__banner')) {
                return NodeFilterRef.FILTER_REJECT;
            }

            return node.nodeValue && node.nodeValue.includes('$')
                ? NodeFilterRef.FILTER_ACCEPT
                : NodeFilterRef.FILTER_REJECT;
        },
        false,
    );

    const nodes = [];
    let node;
    while ((node = walker.nextNode())) {
        nodes.push(node);
    }

    nodes.forEach((textNode) => {
        textNode.nodeValue = textNode.nodeValue.replace(/(^|[^\w\\$])\$([^\$\n]{1,1200}?)\$(?![\w])/g, (match, prefix, content) => {
            if (!looksLikeSafeSingleDollarMath(content)) return match;
            return `${prefix}\\(${content.trim()}\\)`;
        });
    });
}

function processRenderedContent(contentDiv, settings = {}) {
    if (!contentDiv) return;
    const ownerWindow = contentDiv.ownerDocument?.defaultView || (typeof window !== 'undefined' ? window : null);

    // Inline DSH Quest cards first, so KaTeX below also renders math inside them.
    mountInlineQuestCards(contentDiv);

    // VCPChat 2026-09-25: Convert validated single-dollar math to \(...\) so currency
    // expressions like "$100 ... $200" are never mistakenly parsed by KaTeX.
    normalizeSafeSingleDollarMathInTextNodes(contentDiv);

    // KaTeX rendering
    if (ownerWindow?.renderMathInElement) {
        ownerWindow.renderMathInElement(contentDiv, {
            delimiters: [
                { left: '$$', right: '$$', display: true },
                { left: '\\(', right: '\\)', display: false },
                { left: '\\[', right: '\\]', display: true },
            ],
            ignoredTags: ['script', 'noscript', 'style', 'textarea', 'pre', 'code'],
            ignoredClasses: ['dsh-tool-timeline', 'dsh-tool-io-card', 'dsh-code-block__banner'],
            throwOnError: false,
        });
    }

    // Special block formatting (tool protocol / diary)
    processAllPreBlocksInContentDiv(contentDiv);

    // Process interactive buttons, passing settings
    processInteractiveButtons(contentDiv, settings);

    // Apply syntax highlighting to code blocks
    if (ownerWindow?.hljs) {
        contentDiv.querySelectorAll('pre code').forEach((block) => {
            if (block && block.parentElement) {
                if (!block.parentElement.dataset.toolRequestPrettified && !block.parentElement.dataset.learningDiaryPrettified) {
                    ownerWindow.hljs.highlightElement(block);
                }
            }
        });
    }

    // Wrap standard code blocks with DeepSeek Harness sticky header & copy control
    enhanceStandardCodeBlocks(contentDiv);

    // Wrap Markdown tables in horizontal scroll containers so narrow bubbles never clip
    enhanceMarkdownTables(contentDiv);
}



/**
 * Applies a series of common text processing rules in a single pass.
 * @param {string} text The input string.
 * @returns {string} The processed string.
 */
function applyContentProcessors(text) {
    if (typeof text !== 'string') return text;

    let processedText = text;
    processedText = removeIndentationFromCodeBlockMarkers(processedText);
    processedText = ensureBlankLineAfterStandaloneImageTag(processedText);

    return processedText
        // ensureNewlineAfterCodeBlock (VCPChat c31f6af9)
        .replace(/^([ \t]{0,3}(?:`{3,}|~{3,})[^\S\r\n]*\w*)[^\S\r\n]+(\S.*)$/gm, '$1\n$2')
        // ensureSpaceAfterTilde
        .replace(/(^|[^\w/\\=])~(?![\s~])/g, '$1~ ')
        // removeSpeakerTags
        .replace(/^(\[(?:(?!\]:\s).)*的发言\]:\s*)+/g, '')
        // ensureSeparatorBetweenImgAndCode
        .replace(/(<img[^>]+>)\s*(```)/g, '$1\n\n<!-- UniStudy-Renderer-Separator -->\n\n$2');
}


/**
 * 智能地移除被错误解析为代码块的行首缩进。
 * 它会跳过代码围栏 (```) 内部的内容和 Markdown 列表项。
 * @param {string} text 输入文本。
 * @returns {string} 处理后的文本。
 */
/**
 * 智能地移除被错误解析为代码块的行首缩进。
 * 只处理HTML标签的缩进，完全保护代码块和普通文本的格式。
 * @param {string} text 输入文本。
 * @returns {string} 处理后的文本。
 */
function deIndentMisinterpretedCodeBlocks(text) {
    if (typeof text !== 'string') return text;

    const lines = text.split('\n');
    let inFence = false;
    
    // 匹配 Markdown 列表标记，例如 *, -, 1.
    const listRegex = /^\s*([-*]|\d+\.)\s+/;
    
    // 匹配可能导致Markdown解析问题的HTML标签
    const htmlTagRegex = /^\s*<\/?(div|p|img|span|a|h[1-6]|ul|ol|li|table|tr|td|th|section|article|header|footer|nav|aside|main|figure|figcaption|blockquote|pre|code|style|script|button|form|input|textarea|select|label|iframe|video|audio|canvas|svg)[\s>\/]/i;

    // 匹配中文字符开头，用于识别首行缩进的段落
    const chineseParagraphRegex = /^[\u4e00-\u9fa5]/;

    return lines.map(line => {
        // 检测代码围栏
        if (line.trim().startsWith('```')) {
            inFence = !inFence;
            // 移除代码围栏标记本身的缩进
            return line.trimStart();
        }

        // 如果在代码块内，完全不处理
        if (inFence) {
            return line;
        }

        const trimmedStartLine = line.trimStart();
        const hasIndentation = line.length > trimmedStartLine.length;

        // 只处理有缩进的行
        if (hasIndentation) {
            // 如果是列表项，则不处理
            if (listRegex.test(line)) {
                return line;
            }
            
            // 🟢 如果是HTML标签或中文段落，则移除缩进
            if (htmlTagRegex.test(line) || chineseParagraphRegex.test(trimmedStartLine)) {
                return trimmedStartLine;
            }
        }

        // 其他所有情况，保持原样
        return line;
    }).join('\n');
}



/**
 * 清理指定容器及其子元素中所有的 HTML 预览资源（iframe、事件监听器等）。
 * @param {HTMLElement} contentDiv - 存储消息内容的容器。
 */
function cleanupPreviewsInContent(contentDiv) {
    if (!contentDiv) return;
    const containers = [
        ...(contentDiv.matches?.('.unistudy-html-preview-container') ? [contentDiv] : []),
        ...contentDiv.querySelectorAll('.unistudy-html-preview-container'),
    ];
    containers.forEach(container => {
        if (typeof container._previewCleanup === 'function') {
            try {
                container._previewCleanup();
            } catch (e) {
                console.error('[ContentProcessor] Error during preview cleanup:', e);
            }
            delete container._previewCleanup;
        }
    });
}


export {
    initializeContentProcessor,
    ensureNewlineAfterCodeBlock,
    ensureBlankLineAfterStandaloneImageTag,
    ensureSpaceAfterTilde,
    removeIndentationFromCodeBlockMarkers,
    removeSpeakerTags,
    ensureSeparatorBetweenImgAndCode,
    deIndentToolRequestBlocks,
    deIndentMisinterpretedCodeBlocks,
    looksLikeSafeSingleDollarMath,
    normalizeSafeSingleDollarMathInTextNodes,
    processAllPreBlocksInContentDiv,
    processRenderedContent,
    processInteractiveButtons,
    handleAIButtonClick,
    highlightAllPatternsInMessage, // Export the new async highlighter
    sendButtonMessage,
    scopeCss, // Export the new CSS scoping function
    applyContentProcessors, // Export the new batch processor
    escapeHtml,
    processStartEndMarkers,
    cleanupPreviewsInContent,
    installOfflineOrbitControls,
    buildOfflineOrbitControlsShimScript,
    normalizeThreeJsCodeImports,
    normalizeThreeJsHtmlImports,
};
