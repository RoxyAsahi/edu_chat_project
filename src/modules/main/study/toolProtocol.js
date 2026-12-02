const TOOL_REQUEST_START = '<<<[TOOL_REQUEST]>>>';
const TOOL_REQUEST_END = '<<<[END_TOOL_REQUEST]>>>';
const TOOL_PAYLOAD_MARKER = '<!-- TOOL_PAYLOAD -->';
const THINK_BLOCK_REGEX = /<think(?:ing)?>([\s\S]*?)<\/think(?:ing)?>/gi;
const TOOL_BLOCK_REGEX = /<<<\[TOOL_REQUEST\]>>>([\s\S]*?)<<<\[END_TOOL_REQUEST\]>>>/g;

const TOOL_NAME_ALIASES = Object.freeze({
    DailyNote: 'DailyNote',
});

const TOOL_COMMAND_ALIASES = Object.freeze({
    create: 'create',
    update: 'update',
    write: 'create',
    resolve: 'resolve',
    resolve_misconception: 'resolve',
    supersede: 'supersede',
});

const DEFAULT_DAILY_NOTE_TOOL_INSTRUCTION = [
    '你运行在 UniStudy 个人 AI 学习工作台中，系统为你配备了常驻学生学情档案、基于知识点共现与掌握度联动的长期记忆库与 FSRS-6 复习队列。',
    '',
    '—— 长期学习记录（原生工具 unistudy_daily_note） ——',
    '',
    '长期学习记录会经由知识点标注、概念关联图与 FSRS 遗忘曲线联动，在未来真正相关的学习时刻按需带出。请保持高信息密度，不要记录流水账。',
    '',
    '何时调用：对话中沉淀出值得长期保存的新知识点、典型易错点、有效解题策略或学习偏好，或学生通过变式题/复述证明已攻克历史易错点时，直接调用原生结构化工具 `unistudy_daily_note`（不要在正文里手写文本协议块）。',
    '',
    '参数规范：',
    '- `operation`：`create`（新建记录）、`update`（补充更新）、`resolve`（标记旧易错点已掌握，避免反复拿旧错说事）、`supersede`（用新认知替代旧理解）。',
    '- `subject`：所属学科名称（如数学、语文、英语）；跨学科通用方法填 `公共`。日期与时间由系统自动补全，无需手动填写。',
    '- `title`：简短标题或易错点关键词。',
    '- `content`：核心错因、规律结论或掌握依据；可在正文自然使用 `[@概念]`（普通知识点）或 `[@!核心概念]`（重点概念）锚定关键词。',
    '- `kind`：可选 `misconception` / `concept` / `insight` / `preference` / `episode`。',
    '- `tags`：2–4 个精准知识点标签数组。',
].join('\n');

function sanitizeText(value, fallback = '') {
    const normalized = typeof value === 'string' ? value.trim() : '';
    return normalized || fallback;
}

function resolvePreferredDailyNoteSubject(options = {}) {
    const agentConfig = options.agentConfig && typeof options.agentConfig === 'object'
        ? options.agentConfig
        : {};
    const context = options.context && typeof options.context === 'object'
        ? options.context
        : {};
    const agentName = sanitizeText(context.agentName || agentConfig.name || context.agentId, 'UniStudy');
    return agentName;
}

function stripThinkBlocks(content = '') {
    return String(content || '').replace(THINK_BLOCK_REGEX, '');
}

function normalizeToolName(name = '') {
    const normalized = sanitizeText(name);
    return TOOL_NAME_ALIASES[normalized] || normalized;
}

function normalizeToolCommand(command = '', requestedToolName = '') {
    const normalized = sanitizeText(command).toLowerCase();
    if (normalized) {
        return TOOL_COMMAND_ALIASES[normalized] || normalized;
    }

    return 'create';
}

function normalizeArgKey(key = '') {
    return sanitizeText(key).toLowerCase();
}

function toArray(value) {
    if (Array.isArray(value)) {
        return value.filter(Boolean).map((item) => String(item).trim()).filter(Boolean);
    }

    return String(value || '')
        .split(/[,\n|]/)
        .map((item) => item.trim())
        .filter(Boolean);
}

function normalizeProtocolArgs(rawArgs = {}) {
    const normalizedMap = new Map();
    Object.entries(rawArgs || {}).forEach(([key, value]) => {
        normalizedMap.set(normalizeArgKey(key), sanitizeText(value));
    });

    const read = (...keys) => {
        for (const key of keys) {
            const direct = rawArgs[key];
            if (typeof direct === 'string' && direct.trim()) {
                return direct.trim();
            }
            const normalized = normalizedMap.get(normalizeArgKey(key));
            if (normalized) {
                return normalized;
            }
        }
        return '';
    };

    return {
        subject: read('subject'),
        Date: read('Date', 'date', 'dateKey', 'dateString'),
        Content: read('Content', 'contentMarkdown', 'contentText', 'content', 'markdown'),
        Tag: read('Tag', 'tags'),
        archery: read('archery'),
        target: read('target'),
        replace: read('replace'),
        title: read('title'),
        summary: read('summary'),
        fileName: read('fileName', 'FileName'),
    };
}

function parseDelimitedBlock(blockContent = '') {
    const rawArgs = {};
    const paramRegex = /([\w_]+)\s*:\s*「始」([\s\S]*?)「末」\s*(?:,)?/g;
    let requestedToolName = '';
    let command = '';
    let match;

    while ((match = paramRegex.exec(blockContent)) !== null) {
        const key = sanitizeText(match[1]);
        const value = sanitizeText(match[2]);
        if (!key) {
            continue;
        }
        if (key === 'tool_name') {
            requestedToolName = value;
        } else if (key === 'command') {
            command = value;
        } else {
            rawArgs[key] = value;
        }
    }

    if (!requestedToolName) {
        return null;
    }

    const normalizedArgs = normalizeProtocolArgs(rawArgs);
    const toolName = normalizeToolName(requestedToolName);
    const normalizedCommand = normalizeToolCommand(command, requestedToolName);

    return {
        protocol: 'tool-request',
        requestedToolName,
        toolName,
        requestedCommand: command || '',
        command: normalizedCommand,
        args: normalizedArgs,
        rawArgs,
        rawBlock: blockContent,
    };
}

function parseToolRequests(content = '') {
    const cleanContent = stripThinkBlocks(content);
    const toolRequests = [];
    let match;

    TOOL_BLOCK_REGEX.lastIndex = 0;
    while ((match = TOOL_BLOCK_REGEX.exec(cleanContent)) !== null) {
        const parsed = parseDelimitedBlock(match[1] || '');
        if (parsed) {
            toolRequests.push(parsed);
        }
    }

    return toolRequests;
}

function stripToolArtifacts(content = '') {
    return String(content || '')
        .replace(THINK_BLOCK_REGEX, '')
        .replace(TOOL_BLOCK_REGEX, '')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
}

function buildToolPayloadMessage(results = []) {
    const lines = [TOOL_PAYLOAD_MARKER, 'Local tool execution summary:'];

    results.forEach((result, index) => {
        lines.push(
            '',
            `[${index + 1}] ${result?.toolName || 'DailyNote'}.${result?.command || 'create'}`,
            `status: ${result?.success ? 'success' : 'error'}`,
            `entryId: ${result?.entryId || ''}`,
            `diaryId: ${result?.diaryDayId || ''}`,
            `dateKey: ${result?.dateKey || ''}`,
            `subject: ${result?.subjectRaw || ''}`,
            `notebook: ${result?.notebookName || ''}`,
            `message: ${result?.message || ''}`,
            `tags: ${toArray(result?.tags).join(', ')}`,
        );
    });

    lines.push('', 'Continue the conversation normally. Do not repeat the tool request block.');
    return lines.join('\n').trim();
}

function extractResponseContent(response = {}) {
    return response?.choices?.[0]?.message?.content
        || response?.message?.content
        || response?.content
        || '';
}

function injectResponseContent(response = {}, content = '') {
    if (response?.choices?.[0]?.message) {
        response.choices[0].message.content = content;
        return response;
    }

    if (response?.message) {
        response.message.content = content;
        return response;
    }

    return {
        ...response,
        content,
    };
}

function resolveDailyNoteGuideInstruction(customGuide = '', options = {}) {
    const preferredSubject = resolvePreferredDailyNoteSubject(options);
    const baseInstruction = sanitizeText(customGuide, DEFAULT_DAILY_NOTE_TOOL_INSTRUCTION);
    const normalizedInstruction = baseInstruction
        .replace(/subject:「始」\[Nova\]Nova「末」,/g, `subject:「始」${preferredSubject}「末」,`);
    const preferredSubjectLine = `本轮默认归档到当前学科 / Agent：${preferredSubject}。跨学科通用规律时可将 subject 设为「公共」。`;

    if (normalizedInstruction.includes(preferredSubjectLine)) {
        return normalizedInstruction;
    }

    return `${normalizedInstruction}\n\n${preferredSubjectLine}`.trim();
}

function buildDailyNoteGuideInstruction(customGuide = '', options = {}) {
    return resolveDailyNoteGuideInstruction(customGuide, options);
}

module.exports = {
    DEFAULT_DAILY_NOTE_TOOL_INSTRUCTION,
    THINK_BLOCK_REGEX,
    TOOL_BLOCK_REGEX,
    TOOL_PAYLOAD_MARKER,
    TOOL_REQUEST_END,
    TOOL_REQUEST_START,
    buildDailyNoteGuideInstruction,
    buildToolPayloadMessage,
    extractResponseContent,
    injectResponseContent,
    normalizeToolCommand,
    normalizeToolName,
    parseToolRequests,
    resolvePreferredDailyNoteSubject,
    resolveDailyNoteGuideInstruction,
    stripToolArtifacts,
    toArray,
};
