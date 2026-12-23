import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { injectMemoryThinkingTray } = require('../study/memoryThinkingTray');

function summarizeHttpErrorBody(status, statusText = '', rawBody = '') {
    const raw = String(rawBody || '').trim();
    const statusLabel = `HTTP ${status}${statusText ? ` ${statusText}` : ''}`;
    if (!raw) {
        return `模型服务请求失败（${statusLabel}）`;
    }

    // Try JSON error payload first (OpenAI / DeepSeek / SiliconFlow style)
    if (raw.startsWith('{')) {
        try {
            const parsed = JSON.parse(raw);
            const msg = parsed?.error?.message || parsed?.message || parsed?.detail || '';
            if (typeof msg === 'string' && msg.trim()) {
                return `模型服务错误（${statusLabel}）：${msg.trim().slice(0, 180)}`;
            }
        } catch (_parseErr) {
            // Fall through to HTML/text cleanup
        }
    }

    // Detect HTML error pages (e.g., Cloudflare 530/502/504, Nginx gateway errors)
    if (/<(?:!doctype|html|head|body|title|div|style)\b/i.test(raw)) {
        const titleMatch = raw.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
        const cfCodeMatch = raw.match(/Error\s+(\d{3,4})/i);
        const titleText = titleMatch ? titleMatch[1].replace(/\s+/g, ' ').trim() : '';
        if (status === 530 || /1033|Argo Tunnel/i.test(raw)) {
            return `模型中转服务暂时不可达（HTTP ${status}${cfCodeMatch ? ` · Cloudflare Error ${cfCodeMatch[1]}` : ''}），请检查模型接口地址或在设置中切换备用模型。`;
        }
        if (status === 502 || status === 503 || status === 504) {
            return `模型网关暂时不可用（${statusLabel}${titleText ? ` · ${titleText.slice(0, 60)}` : ''}），请稍后重试或切换模型。`;
        }
        const stripped = titleText || raw
            .replace(/<style[\s\S]*?<\/style>/gi, ' ')
            .replace(/<script[\s\S]*?<\/script>/gi, ' ')
            .replace(/<[^>]+>/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();
        return `模型服务返回异常页面（${statusLabel}）：${stripped.slice(0, 140)}`;
    }

    const compact = raw.replace(/\s+/g, ' ').trim();
    return `${statusLabel}: ${compact.slice(0, 180)}`;
}

function buildHeaders(apiKey = '', extraHeaders = {}) {
    const headers = {
        'Content-Type': 'application/json',
        ...(extraHeaders && typeof extraHeaders === 'object' && !Array.isArray(extraHeaders) ? extraHeaders : {}),
    };
    const trimmedKey = String(apiKey || '').trim();
    if (trimmedKey) {
        headers.Authorization = `Bearer ${trimmedKey}`;
    } else {
        delete headers.Authorization;
    }
    return headers;
}

function serializeDshMessageToOpenAi(message) {
    if (!message || typeof message !== 'object') {
        return null;
    }

    const blocks = Array.isArray(message.content) ? message.content : [];

    if (message.role === 'system' || message.role === 'developer') {
        const text = blocks
            .filter((block) => block?.type === 'text' && typeof block.text === 'string')
            .map((block) => block.text)
            .join('\n')
            .trim();
        return text ? { role: 'system', content: text } : null;
    }

    if (message.role === 'user') {
        const parts = [];
        for (const block of blocks) {
            if (block?.type === 'text' && typeof block.text === 'string') {
                parts.push({ type: 'text', text: block.text });
            } else if (block?.type === 'image' && block.data) {
                const mime = block.mediaType || 'image/png';
                const url = String(block.data).startsWith('data:')
                    ? block.data
                    : `data:${mime};base64,${block.data}`;
                parts.push({ type: 'image_url', image_url: { url } });
            }
        }
        if (parts.length === 0) {
            return { role: 'user', content: '' };
        }
        if (parts.every((part) => part.type === 'text')) {
            return { role: 'user', content: parts.map((part) => part.text).join('\n') };
        }
        return { role: 'user', content: parts };
    }

    if (message.role === 'assistant') {
        const textParts = [];
        const reasoningParts = [];
        const toolCalls = [];
        for (const block of blocks) {
            if (block?.type === 'text' && typeof block.text === 'string') {
                textParts.push(block.text);
            } else if (block?.type === 'thinking' && typeof block.text === 'string') {
                reasoningParts.push(block.text);
            } else if (block?.type === 'tool-call') {
                toolCalls.push({
                    id: block.id,
                    type: 'function',
                    function: {
                        name: block.name,
                        arguments: typeof block.arguments === 'string'
                            ? block.arguments
                            : JSON.stringify(block.arguments ?? {}),
                    },
                });
            }
        }
        const entry = {
            role: 'assistant',
            content: textParts.join('') || (toolCalls.length > 0 ? null : ''),
        };
        if (reasoningParts.length > 0) {
            entry.reasoning_content = reasoningParts.join('');
        }
        if (toolCalls.length > 0) {
            entry.tool_calls = toolCalls;
        }
        return entry;
    }

    if (message.role === 'tool') {
        const text = blocks
            .map((block) => (block?.type === 'text' ? block.text : JSON.stringify(block)))
            .join('\n');
        return {
            role: 'tool',
            tool_call_id: message.toolCallId || message.source?.callId || 'tool-call',
            content: text,
        };
    }

    return null;
}

const CORE_STUDENT_TOOLS = new Set([
    'unistudy_kb_search',
    'unistudy_daily_note',
    'study_topic_memo',
    'study_profile_patch',
    'unistudy_math_verify',
    'unistudy_fsrs_schedule',
]);

const OPTIONAL_WORKFLOW_TOOL_GROUPS = {
    ask: new Set(['ask_user_question']),
    plan: new Set(['todo_write', 'exit_plan_mode']),
    goal: new Set(['get_goal', 'create_goal', 'update_goal']),
    team: new Set([
        'study_subagent',
        'spawn_teammate',
        'list_agents',
        'send_message',
        'wait_agent',
        'interrupt_agent',
        'team_task_create',
        'team_task_list',
        'team_task_get',
        'team_task_update',
    ]),
    skill: new Set(['skill']),
    lab: new Set(['unistudy_record_lab_telemetry']),
    legacyVcp: new Set(['vcp_memo_recall', 'vcp_memo_save']),
};

const ALL_MANAGED_OPTIONAL_TOOLS = new Set(
    Object.values(OPTIONAL_WORKFLOW_TOOL_GROUPS).flatMap((set) => [...set]),
);

function extractLastUserText(messages = []) {
    if (!Array.isArray(messages)) return '';
    for (let i = messages.length - 1; i >= 0; i -= 1) {
        const msg = messages[i];
        if (msg?.role !== 'user') continue;
        if (typeof msg.content === 'string') return msg.content;
        if (Array.isArray(msg.content)) {
            return msg.content
                .filter((p) => p && (p.type === 'text' || typeof p.text === 'string'))
                .map((p) => p.text || '')
                .join('\n');
        }
    }
    return '';
}

export function selectToolsForStudentTurn(tools = [], options = {}) {
    if (!Array.isArray(tools) || tools.length === 0) {
        return [];
    }
    const lastUser = String(options.lastUserText || '').trim();
    const systemText = String(options.systemText || '');
    const turnCfg = options.turnCfg || {};
    const hasDailyNote = tools.some((t) => t?.name === 'unistudy_daily_note');

    const allowAsk = /\/ask\b|摸底问卷|问我几个问题|弹窗提问/.test(lastUser);
    const allowPlan = turnCfg.planModeActive === true || /\/plan\b|当前处于 UniStudy 教学计划模式/.test(`${lastUser}\n${systemText}`);
    const allowGoal = turnCfg.goalActive === true || /\/goal\b|\[当前学习目标/.test(`${lastUser}\n${systemText}`);
    const allowTeam = /\/team\b|教研团|多专家协作|协同会诊/.test(lastUser);
    const allowSkill = /\/skill\b|学科讲法|加载讲法/.test(lastUser);
    const allowLab = /实验遥测|inline_lab|UniStudyLab/.test(lastUser);

    return tools.filter((tool) => {
        const name = String(tool?.name || '').trim();
        if (!name) return false;
        if (CORE_STUDENT_TOOLS.has(name)) return true;
        if (!ALL_MANAGED_OPTIONAL_TOOLS.has(name)) return true;
        if (OPTIONAL_WORKFLOW_TOOL_GROUPS.legacyVcp.has(name)) return !hasDailyNote;
        if (OPTIONAL_WORKFLOW_TOOL_GROUPS.ask.has(name)) return allowAsk;
        if (OPTIONAL_WORKFLOW_TOOL_GROUPS.plan.has(name)) return allowPlan;
        if (OPTIONAL_WORKFLOW_TOOL_GROUPS.goal.has(name)) return allowGoal;
        if (OPTIONAL_WORKFLOW_TOOL_GROUPS.team.has(name)) return allowTeam;
        if (OPTIONAL_WORKFLOW_TOOL_GROUPS.skill.has(name)) return allowSkill;
        if (OPTIONAL_WORKFLOW_TOOL_GROUPS.lab.has(name)) return allowLab;
        return false;
    });
}

const ALWAYS_STRIP_SYSTEM_BLOCK_PATTERNS = [
    /^Prefer read\/edit\/write for file changes\./i,
    /^The Team Lead and all teammates share the same working directory and filesystem\./i,
];

const TEAM_ONLY_SYSTEM_BLOCK_PATTERNS = [
    /^Agent Teams is available in this session,/i,
    /^Use the target returned by spawn_teammate or list_agents/i,
    /^在 UniStudy 教研协作团模式下，/,
];

const GOAL_ONLY_SYSTEM_BLOCK_PATTERNS = [
    /^create_goal may infer goal intent from a direct human request/i,
];

export function sanitizeSystemPromptForStudentTurn(systemText = '', options = {}) {
    const raw = String(systemText || '');
    if (!raw.trim()) return raw;
    const lastUser = String(options.lastUserText || '').trim();
    const turnCfg = options.turnCfg || {};
    const allowTeam = /\/team\b|教研团|多专家协作|协同会诊/.test(lastUser);
    const allowGoal = turnCfg.goalActive === true || /\/goal\b|\[当前学习目标/.test(`${lastUser}\n${raw}`);

    const blocks = raw.split(/\n{2,}/);
    const kept = blocks.filter((block) => {
        const trimmed = block.trim();
        if (!trimmed) return false;
        if (ALWAYS_STRIP_SYSTEM_BLOCK_PATTERNS.some((re) => re.test(trimmed))) {
            return false;
        }
        if (!allowTeam && TEAM_ONLY_SYSTEM_BLOCK_PATTERNS.some((re) => re.test(trimmed))) {
            return false;
        }
        if (!allowGoal && GOAL_ONLY_SYSTEM_BLOCK_PATTERNS.some((re) => re.test(trimmed))) {
            return false;
        }
        return true;
    });
    return kept.join('\n\n').trim();
}

function serializeTools(tools = [], filterOptions = null) {
    if (!Array.isArray(tools) || tools.length === 0) {
        return undefined;
    }
    const effective = filterOptions ? selectToolsForStudentTurn(tools, filterOptions) : tools;
    if (effective.length === 0) {
        return undefined;
    }
    return effective.map((tool) => ({
        type: 'function',
        function: {
            name: tool.name,
            description: tool.description || '',
            parameters: tool.parameters || { type: 'object', properties: {} },
        },
    }));
}

function safeParseJsonObject(raw) {
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
        return raw;
    }
    const text = String(raw || '').trim();
    if (!text) {
        return {};
    }
    try {
        const parsed = JSON.parse(text);
        return parsed && typeof parsed === 'object' ? parsed : { value: parsed };
    } catch (_error) {
        return { _raw: text };
    }
}

function mapFinishReason(reason, hasToolCalls) {
    if (hasToolCalls || reason === 'tool_calls' || reason === 'function_call') {
        return { kind: 'tool-calls' };
    }
    if (reason === 'length' || reason === 'max_tokens') {
        return { kind: 'max-tokens' };
    }
    return { kind: 'stop' };
}

function extractTextDelta(payload) {
    const candidate = payload?.choices?.[0]?.delta?.content
        ?? payload?.choices?.[0]?.message?.content
        ?? payload?.delta?.content
        ?? '';
    if (typeof candidate === 'string') {
        return candidate;
    }
    if (Array.isArray(candidate)) {
        return candidate.map((part) => part?.text || '').join('');
    }
    return '';
}

function extractReasoningDelta(payload) {
    const candidate = payload?.choices?.[0]?.delta?.reasoning_content
        ?? payload?.choices?.[0]?.delta?.reasoning
        ?? payload?.choices?.[0]?.message?.reasoning_content
        ?? payload?.choices?.[0]?.message?.reasoning
        ?? '';
    return typeof candidate === 'string' ? candidate : '';
}

export function createUnistudyLlmAdapter(LlmAdapterBase, options = {}) {
    const turnConfigs = new Map();
    let defaultTurnConfig = null;
    let mockStreamHandler = typeof options.mockStreamHandler === 'function' ? options.mockStreamHandler : null;

    class UnistudyOpenAiAdapter extends LlmAdapterBase {
        setTurnConfig(key, config) {
            if (key) {
                turnConfigs.set(String(key), config);
            }
            defaultTurnConfig = config;
        }

        clearTurnConfig(key) {
            if (key) {
                turnConfigs.delete(String(key));
            }
        }

        setMockStreamHandler(handler) {
            mockStreamHandler = typeof handler === 'function' ? handler : null;
        }

        resolveTurnConfig(generateOptions) {
            if (generateOptions?.sessionId && turnConfigs.has(String(generateOptions.sessionId))) {
                return turnConfigs.get(String(generateOptions.sessionId));
            }
            if (generateOptions?.model && turnConfigs.has(generateOptions.model)) {
                return turnConfigs.get(generateOptions.model);
            }
            if (defaultTurnConfig) {
                return defaultTurnConfig;
            }
            for (const value of turnConfigs.values()) {
                return value;
            }
            return {};
        }

        async *stream(generateOptions) {
            const turnCfg = this.resolveTurnConfig(generateOptions);

            if (typeof turnCfg.mockStreamHandler === 'function') {
                yield* turnCfg.mockStreamHandler(generateOptions);
                return;
            }
            if (mockStreamHandler) {
                yield* mockStreamHandler(generateOptions);
                return;
            }

            const endpoint = String(turnCfg.endpoint || '').trim();
            if (!endpoint) {
                throw new Error('模型服务地址（endpoint）未配置，请先在设置中配置模型服务。');
            }

            const openAiMessages = [];
            const leadingSystemMessages = [];
            const bodyMessages = [];
            let stillLeadingSystem = true;
            for (const msg of generateOptions.messages || []) {
                const converted = serializeDshMessageToOpenAi(msg);
                if (!converted) continue;
                if (stillLeadingSystem && converted.role === 'system') {
                    leadingSystemMessages.push(converted);
                } else {
                    stillLeadingSystem = false;
                    bodyMessages.push(converted);
                }
            }
            const lastUserText = extractLastUserText(bodyMessages.length > 0 ? bodyMessages : (turnCfg.prefixMessages || []));
            if (typeof generateOptions.system === 'string' && generateOptions.system.trim()) {
                const cleaned = sanitizeSystemPromptForStudentTurn(generateOptions.system.trim(), {
                    lastUserText,
                    turnCfg,
                });
                if (cleaned) {
                    openAiMessages.push({ role: 'system', content: cleaned });
                }
            }
            for (const sysMsg of leadingSystemMessages) {
                if (typeof sysMsg.content === 'string') {
                    const cleaned = sanitizeSystemPromptForStudentTurn(sysMsg.content, {
                        lastUserText,
                        turnCfg,
                    });
                    if (cleaned) {
                        openAiMessages.push({ ...sysMsg, content: cleaned });
                    }
                } else {
                    openAiMessages.push(sysMsg);
                }
            }
            if (Array.isArray(turnCfg.prefixMessages) && turnCfg.prefixMessages.length > 0) {
                for (const msg of turnCfg.prefixMessages) {
                    if (msg && msg.role && msg.role !== 'system') {
                        openAiMessages.push({ role: msg.role, content: msg.content });
                    }
                }
            }
            for (const msg of bodyMessages) {
                openAiMessages.push(msg);
            }

            let finalMessages = openAiMessages;
            if (typeof turnCfg.memoryTrayContent === 'string' && turnCfg.memoryTrayContent.trim()) {
                if (turnCfg.memoryInjectionMode === 'system') {
                    if (finalMessages[0]?.role === 'system') {
                        finalMessages = [
                            { ...finalMessages[0], content: `${finalMessages[0].content}\n\n${turnCfg.memoryTrayContent.trim()}` },
                            ...finalMessages.slice(1),
                        ];
                    } else {
                        finalMessages = [
                            { role: 'system', content: turnCfg.memoryTrayContent.trim() },
                            ...finalMessages,
                        ];
                    }
                } else {
                    const trayRes = injectMemoryThinkingTray(finalMessages, turnCfg.memoryTrayContent, {
                        depth: Number.isFinite(Number(turnCfg.memoryTrayDepth)) ? Number(turnCfg.memoryTrayDepth) : 1,
                        enableCacheBreakpoint: turnCfg.enableTrayCacheBreakpoint === true,
                    });
                    finalMessages = trayRes.messages;
                }
            }

            const modelConfig = turnCfg.modelConfig && typeof turnCfg.modelConfig === 'object'
                ? turnCfg.modelConfig
                : {};
            const useStream = modelConfig.stream !== false;
            const requestBody = {
                model: modelConfig.model || generateOptions.model,
                messages: finalMessages,
                stream: useStream,
            };

            if (typeof modelConfig.temperature === 'number') {
                requestBody.temperature = modelConfig.temperature;
            } else if (typeof generateOptions.temperature === 'number') {
                requestBody.temperature = generateOptions.temperature;
            }
            if (typeof modelConfig.max_tokens === 'number') {
                requestBody.max_tokens = modelConfig.max_tokens;
            } else if (typeof generateOptions.maxTokens === 'number') {
                requestBody.max_tokens = generateOptions.maxTokens;
            }
            for (const passthroughKey of ['top_p', 'enable_thinking', 'thinking_budget', 'thinking', 'reasoning', 'reasoning_effort']) {
                if (modelConfig[passthroughKey] !== undefined) {
                    requestBody[passthroughKey] = modelConfig[passthroughKey];
                }
            }

            const serializedTools = turnCfg.disableNativeTools
                ? undefined
                : serializeTools(generateOptions.tools, {
                    lastUserText: extractLastUserText(finalMessages),
                    systemText: typeof generateOptions.system === 'string' ? generateOptions.system : '',
                    turnCfg,
                });
            if (serializedTools && serializedTools.length > 0) {
                requestBody.tools = serializedTools;
                requestBody.tool_choice = 'auto';
            }

            const executeFetch = async (targetEndpoint, targetApiKey, targetHeaders, targetModel) => {
                const body = targetModel ? { ...requestBody, model: targetModel } : requestBody;
                const response = await fetch(targetEndpoint, {
                    method: 'POST',
                    headers: buildHeaders(targetApiKey, targetHeaders),
                    body: JSON.stringify(body),
                    signal: generateOptions.signal,
                });
                if (!response.ok) {
                    const errText = await response.text().catch(() => '');
                    const err = new Error(summarizeHttpErrorBody(response.status, response.statusText, errText));
                    err.status = response.status;
                    throw err;
                }
                return response;
            };

            let response;
            try {
                response = await executeFetch(endpoint, turnCfg.apiKey, turnCfg.extraHeaders, requestBody.model);
            } catch (primaryError) {
                const fallback = turnCfg.fallbackExecution;
                if (
                    !generateOptions.signal?.aborted
                    && fallback?.endpoint
                    && fallback?.model?.id
                    && (fallback.endpoint !== endpoint || fallback.model.id !== requestBody.model)
                ) {
                    response = await executeFetch(
                        fallback.endpoint,
                        fallback.apiKey,
                        fallback.extraHeaders,
                        fallback.model.id,
                    );
                    if (typeof turnCfg.onFallbackUsed === 'function') {
                        turnCfg.onFallbackUsed({
                            attempted: true,
                            used: true,
                            primary: { endpoint, model: requestBody.model },
                            fallback: { endpoint: fallback.endpoint, model: fallback.model.id },
                            reason: primaryError.message,
                        });
                    }
                } else {
                    throw primaryError;
                }
            }

            const contentType = String(response.headers.get('content-type') || '').toLowerCase();
            if (!useStream || contentType.includes('application/json')) {
                const json = await response.json();
                const message = json?.choices?.[0]?.message || {};
                let blockIndex = 0;
                const reasoning = extractReasoningDelta(json);
                if (reasoning) {
                    yield { type: 'block-start', index: blockIndex, blockType: 'thinking' };
                    yield { type: 'reasoning-delta', index: blockIndex, text: reasoning };
                    yield { type: 'block-end', index: blockIndex, block: { type: 'thinking', text: reasoning } };
                    blockIndex += 1;
                }
                const text = extractTextDelta(json);
                if (text) {
                    yield { type: 'block-start', index: blockIndex, blockType: 'text' };
                    yield { type: 'text-delta', index: blockIndex, text };
                    yield { type: 'block-end', index: blockIndex, block: { type: 'text', text } };
                    blockIndex += 1;
                }
                const toolCalls = Array.isArray(message.tool_calls) ? message.tool_calls : [];
                for (const tc of toolCalls) {
                    const id = tc.id || `tc_${Date.now()}_${blockIndex}`;
                    const name = tc.function?.name || '';
                    const argsRaw = tc.function?.arguments || '{}';
                    const argsJson = typeof argsRaw === 'string' ? argsRaw : JSON.stringify(argsRaw ?? {});
                    yield { type: 'block-start', index: blockIndex, blockType: 'tool-call' };
                    yield { type: 'tool-call-delta', index: blockIndex, id, name, argumentsDelta: argsJson };
                    yield {
                        type: 'block-end',
                        index: blockIndex,
                        block: { type: 'tool-call', id, name, arguments: argsJson },
                    };
                    blockIndex += 1;
                }
                if (json?.usage) {
                    yield {
                        type: 'usage',
                        usage: {
                            inputTokens: Number(json.usage.prompt_tokens || 0),
                            outputTokens: Number(json.usage.completion_tokens || 0),
                        },
                    };
                }
                yield {
                    type: 'finish',
                    reason: mapFinishReason(json?.choices?.[0]?.finish_reason, toolCalls.length > 0),
                };
                return;
            }

            if (!response.body) {
                yield { type: 'finish', reason: { kind: 'stop' } };
                return;
            }

            const reader = response.body.getReader();
            const decoder = new TextDecoder('utf-8');
            let buffer = '';
            let nextBlockIndex = 0;
            let thinkingIndex = -1;
            let thinkingText = '';
            let textIndex = -1;
            let textContent = '';
            const toolCallStates = new Map();
            let finalFinishReason = null;
            let finalUsage = null;

            const closeThinkingIfOpen = () => {
                if (thinkingIndex >= 0) {
                    const idx = thinkingIndex;
                    const txt = thinkingText;
                    thinkingIndex = -1;
                    return { type: 'block-end', index: idx, block: { type: 'thinking', text: txt } };
                }
                return null;
            };

            const closeTextIfOpen = () => {
                if (textIndex >= 0) {
                    const idx = textIndex;
                    const txt = textContent;
                    textIndex = -1;
                    return { type: 'block-end', index: idx, block: { type: 'text', text: txt } };
                }
                return null;
            };

            try {
                while (true) {
                    const { value, done } = await reader.read();
                    if (done) {
                        break;
                    }
                    buffer += decoder.decode(value, { stream: true });
                    const lines = buffer.split(/\r?\n/);
                    buffer = lines.pop() || '';

                    for (const rawLine of lines) {
                        const line = rawLine.trim();
                        if (!line || line.startsWith(':') || !line.startsWith('data:')) {
                            continue;
                        }
                        const dataStr = line.slice(5).trim();
                        if (!dataStr || dataStr === '[DONE]') {
                            continue;
                        }
                        let parsed;
                        try {
                            parsed = JSON.parse(dataStr);
                        } catch (_parseErr) {
                            continue;
                        }

                        if (parsed?.usage) {
                            finalUsage = {
                                inputTokens: Number(parsed.usage.prompt_tokens || 0),
                                outputTokens: Number(parsed.usage.completion_tokens || 0),
                            };
                        }

                        const choice = parsed?.choices?.[0];
                        if (choice?.finish_reason) {
                            finalFinishReason = choice.finish_reason;
                        }

                        const reasoningDelta = extractReasoningDelta(parsed);
                        if (reasoningDelta) {
                            if (thinkingIndex < 0) {
                                thinkingIndex = nextBlockIndex++;
                                yield { type: 'block-start', index: thinkingIndex, blockType: 'thinking' };
                            }
                            thinkingText += reasoningDelta;
                            yield { type: 'reasoning-delta', index: thinkingIndex, text: reasoningDelta };
                        }

                        const textDelta = extractTextDelta(parsed);
                        if (textDelta) {
                            const closedThink = closeThinkingIfOpen();
                            if (closedThink) yield closedThink;
                            if (textIndex < 0) {
                                textIndex = nextBlockIndex++;
                                yield { type: 'block-start', index: textIndex, blockType: 'text' };
                            }
                            textContent += textDelta;
                            yield { type: 'text-delta', index: textIndex, text: textDelta };
                        }

                        const deltaToolCalls = choice?.delta?.tool_calls;
                        if (Array.isArray(deltaToolCalls)) {
                            const closedThink = closeThinkingIfOpen();
                            if (closedThink) yield closedThink;
                            const closedText = closeTextIfOpen();
                            if (closedText) yield closedText;

                            for (const tcDelta of deltaToolCalls) {
                                const slot = Number.isInteger(tcDelta.index) ? tcDelta.index : 0;
                                let state = toolCallStates.get(slot);
                                if (!state) {
                                    state = {
                                        blockIndex: nextBlockIndex++,
                                        id: tcDelta.id || `tc_${Date.now()}_${slot}`,
                                        name: tcDelta.function?.name || '',
                                        argumentsText: '',
                                    };
                                    toolCallStates.set(slot, state);
                                    yield { type: 'block-start', index: state.blockIndex, blockType: 'tool-call' };
                                }
                                if (tcDelta.id) state.id = tcDelta.id;
                                if (tcDelta.function?.name) state.name = tcDelta.function.name;
                                const argDelta = tcDelta.function?.arguments || '';
                                if (argDelta) {
                                    state.argumentsText += argDelta;
                                }
                                yield {
                                    type: 'tool-call-delta',
                                    index: state.blockIndex,
                                    id: state.id,
                                    ...(tcDelta.function?.name ? { name: state.name } : {}),
                                    argumentsDelta: argDelta,
                                };
                            }
                        }
                    }
                }
            } finally {
                reader.releaseLock();
            }

            const closedThink = closeThinkingIfOpen();
            if (closedThink) yield closedThink;
            const closedText = closeTextIfOpen();
            if (closedText) yield closedText;

            for (const state of toolCallStates.values()) {
                yield {
                    type: 'block-end',
                    index: state.blockIndex,
                    block: {
                        type: 'tool-call',
                        id: state.id,
                        name: state.name,
                        arguments: state.argumentsText || '{}',
                    },
                };
            }

            if (finalUsage) {
                yield { type: 'usage', usage: finalUsage };
            }

            yield {
                type: 'finish',
                reason: mapFinishReason(finalFinishReason, toolCallStates.size > 0),
            };
        }
    }

    return new UnistudyOpenAiAdapter();
}
