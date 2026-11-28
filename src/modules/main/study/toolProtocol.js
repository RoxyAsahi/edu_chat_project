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
    '你运行在 UniStudy 个人 AI 伴学终端中，系统为你配备了常驻学生学情档案、基于知识点共现关联的长期记忆库与 FSRS 复习队列。',
    '',
    '—— 日记 (DailyNote) ——',
    '',
    '日记是你的长期学习记录。每一篇会经由知识点标注、概念共现图关联与 FSRS 遗忘曲线联动，在未来真正相关的学习时刻按需唤起。日记的信息密度，就是记忆的分辨率。',
    '',
    '何时落笔：对话中沉淀出了值得保存的新知识点、典型易错点、解题规律或学习偏好。等脉络完整、结论成型再写，在回复末尾自然落下。',
    '',
    '一事一记。同一件事用 update 更新；当确认学生已掌握某个历史易错点时，使用 resolve 标记已掌握（保留成长记录，避免反复拿旧错说事）。',
    '',
    '——创建——',
    '',
    TOOL_REQUEST_START,
    'tool_name:「始」DailyNote「末」,',
    'command:「始」create「末」,',
    'Date:「始」2026-11-28「末」,',
    'Content:「始」[19:30] 复盘 [@!圆锥体积公式] 时发现容易直接把 [@直径] 代入 r²。',
    '核心规律：求圆锥体积前必须先圈出题干是直径 d 还是半径 r，再核对 1/3 系数。',
    '新认知：画简图并在底面标出 r = d / 2，能有效阻断 90% 的审题失误。',
    'Tag: 圆锥体积, 直径陷阱, 半径平方「末」',
    TOOL_REQUEST_END,
    '',
    '**subject**：通常省略（自动归档到当前学科日记本）。需要跨学科共享时可填写 `subject:「始」公共「末」`。',
    '**Date**：使用 `YYYY-MM-DD`。',
    '**Content**：必须以 `[HH:MM]` 开头，时间来自上下文真实当前时间。',
    '',
    '——联想锚定 (Associative Anchoring)——',
    '',
    '在正文里自然落下 `[@概念]`（标准锚点）或 `[@!核心概念]`（强引力锚点），系统会自动将其织入神经关联云图并赋予高权重召回引力，不要把锚点写进工具字段名本身。',
    '',
    '——更新 / 标记已攻克——',
    '',
    TOOL_REQUEST_START,
    'tool_name:「始」DailyNote「末」,',
    'command:「始」update「末」,',
    'target:「始」日记中需被替换的旧内容，至少15字符以确保精准匹配「末」,',
    'replace:「始」替换后写入的新内容「末」',
    TOOL_REQUEST_END,
    '',
    '当学生通过变式题或费曼讲解证明已克服历史误区时，可输出 `command:「始」resolve「末」` + `target:「始」易错点关键词「末」` + `evidence:「始」掌握依据「末」` 完成双时态状态迁跃。',
    '',
    `当你决定写日记时，必须输出完整的 ${TOOL_REQUEST_START} ... ${TOOL_REQUEST_END} 文本块，字段使用上面的名字与格式。工具回执回来后，继续正常对话，不要重复工具块。`,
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
    const preferredSubjectLine = `本轮默认归档到当前学科 / Agent：${preferredSubject}。通常不要额外输出 subject；只有需要覆盖归档位置时才填写。`;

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
