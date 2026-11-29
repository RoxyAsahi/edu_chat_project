const fs = require('fs-extra');
const path = require('path');

/**
 * A plain-text diagnostics file the student can send when something goes
 * wrong: versions, system, where the data lives, settings with every secret
 * hidden, and the end of the main-process logs.
 */

const HIDDEN = '[已隐藏]';
// apiKey / apiKeys / kbApiKey / token / accessToken / secret / password ...
const SECRET_KEY_PATTERN = /(api_?keys?|token|secret|password|passwd|authorization|cookie)$/i;
const DEFAULT_LOG_TAIL_BYTES = 256 * 1024;

function redactSettings(value, key = '') {
    if (key && SECRET_KEY_PATTERN.test(key)) {
        if (value === null || value === undefined || value === '') return value;
        if (Array.isArray(value)) return value.map(() => HIDDEN);
        return HIDDEN;
    }
    if (Array.isArray(value)) return value.map((item) => redactSettings(item));
    if (value && typeof value === 'object') {
        const out = {};
        for (const [childKey, childValue] of Object.entries(value)) {
            out[childKey] = redactSettings(childValue, childKey);
        }
        return out;
    }
    if (typeof value === 'string') return hideInlineSecrets(value);
    return value;
}

// Keys pasted into URLs or free text: sk-..., Bearer ..., ?key=...
function hideInlineSecrets(text) {
    return String(text)
        .replace(/\b(sk|ak|rk)-[A-Za-z0-9_-]{8,}/g, `$1-${HIDDEN}`)
        .replace(/(Bearer\s+)[A-Za-z0-9._~+/=-]{8,}/gi, `$1${HIDDEN}`)
        .replace(/([?&](?:api_?key|key|token|access_token)=)[^&#\s]+/gi, `$1${HIDDEN}`);
}

async function readLogTail(filePath, maxBytes = DEFAULT_LOG_TAIL_BYTES) {
    try {
        const stat = await fs.stat(filePath);
        const size = stat.size;
        const start = Math.max(0, size - maxBytes);
        const handle = await fs.open(filePath, 'r');
        try {
            const buffer = Buffer.alloc(size - start);
            await fs.read(handle, buffer, 0, buffer.length, start);
            let text = buffer.toString('utf8');
            if (start > 0) {
                const firstBreak = text.indexOf('\n');
                text = `……（前面省略 ${start} 字节）\n${firstBreak >= 0 ? text.slice(firstBreak + 1) : text}`;
            }
            return text;
        } finally {
            await fs.close(handle);
        }
    } catch (_error) {
        return '';
    }
}

function section(title, body) {
    return `===== ${title} =====\n${String(body || '').trimEnd() || '（无）'}\n`;
}

/**
 * buildDiagnosticsReport({ appInfo, settings, logs: [{ name, text }], generatedAt }) -> string
 */
function buildDiagnosticsReport({ appInfo = {}, settings = null, logs = [], generatedAt = new Date() } = {}) {
    const info = Object.entries(appInfo)
        .filter(([, value]) => value !== undefined && value !== null && value !== '')
        .map(([key, value]) => `${key}: ${typeof value === 'object' ? JSON.stringify(value) : value}`)
        .join('\n');
    const parts = [
        `UniStudy 诊断信息\n生成时间：${generatedAt.toISOString()}\n这份文件里的密钥、令牌和密码都已隐藏。\n`,
        section('版本与系统', info),
        section('设置（已隐藏密钥）', settings ? JSON.stringify(redactSettings(settings), null, 2) : ''),
    ];
    for (const log of logs) {
        parts.push(section(`日志 ${log.name}`, hideInlineSecrets(log.text || '')));
    }
    return parts.join('\n');
}

function defaultDiagnosticsFileName(date = new Date()) {
    const pad = (n) => String(n).padStart(2, '0');
    const stamp = `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}`;
    return `UniStudy-诊断-${stamp}.txt`;
}

/**
 * collectDiagnostics({ appInfo, readSettings, logDir, logFiles }) -> report text.
 * Never throws: a part that cannot be read is left out.
 */
async function collectDiagnostics({ appInfo = {}, readSettings, logDir = '', logFiles = ['main-process.log', 'main-process.prev.log'] } = {}) {
    let settings = null;
    try {
        settings = typeof readSettings === 'function' ? await readSettings() : null;
    } catch (_error) {
        settings = null;
    }
    const logs = [];
    if (logDir) {
        // Older log first, so the file reads top to bottom in time order.
        for (const name of [...logFiles].reverse()) {
            const text = await readLogTail(path.join(logDir, name));
            if (text) logs.push({ name, text });
        }
    }
    return buildDiagnosticsReport({ appInfo, settings, logs });
}

module.exports = {
    redactSettings,
    hideInlineSecrets,
    readLogTail,
    buildDiagnosticsReport,
    defaultDiagnosticsFileName,
    collectDiagnostics,
};
