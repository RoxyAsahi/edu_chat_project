/**
 * What the app may open outside itself when the renderer asks.
 *
 * A file: URL handed to shell.openExternal on Windows runs whatever it points
 * at, so one click on a crafted "attachment" link could start a program.
 * Rules:
 *  - http, https and mailto open in the system browser or mail app;
 *  - file: URLs open with shell.openPath only when they name an existing
 *    regular file whose extension is a known document, image or media type;
 *  - everything else (executables, scripts, shortcuts, magnet:, javascript:,
 *    UNC paths, unknown types) is refused.
 *
 * No Electron import: callers pass shell and fs in.
 */

const path = require('path');
const { fileURLToPath } = require('url');

const EXTERNAL_PROTOCOLS = new Set(['http:', 'https:', 'mailto:']);

const OPENABLE_FILE_EXTENSIONS = new Set([
    // documents
    '.pdf', '.txt', '.md', '.markdown', '.csv', '.tsv', '.json', '.rtf',
    '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx', '.odt', '.ods', '.odp', '.epub',
    // images
    '.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp', '.svg', '.tif', '.tiff', '.heic',
    // audio and video
    '.mp3', '.wav', '.m4a', '.ogg', '.flac', '.aac', '.mp4', '.webm', '.mov', '.mkv', '.avi',
]);

function parseUrl(value) {
    try {
        return new URL(String(value || ''));
    } catch (_error) {
        return null;
    }
}

/**
 * Decide what to do with a link.
 * @returns {{ kind: 'external', url: string } | { kind: 'file', filePath: string } | { kind: 'blocked', reason: string }}
 */
function classifyExternalLink(value) {
    const parsed = parseUrl(value);
    if (!parsed) return { kind: 'blocked', reason: 'invalid-url' };
    if (EXTERNAL_PROTOCOLS.has(parsed.protocol)) return { kind: 'external', url: parsed.href };
    if (parsed.protocol !== 'file:') return { kind: 'blocked', reason: 'protocol' };
    // file://server/share/... is a network path: never open it from a click.
    if (parsed.host) return { kind: 'blocked', reason: 'network-path' };
    let filePath;
    try {
        filePath = fileURLToPath(parsed);
    } catch (_error) {
        return { kind: 'blocked', reason: 'invalid-path' };
    }
    if (filePath.startsWith('\\\\')) return { kind: 'blocked', reason: 'network-path' };
    const ext = path.extname(filePath).toLowerCase();
    if (!OPENABLE_FILE_EXTENSIONS.has(ext)) return { kind: 'blocked', reason: 'file-type' };
    return { kind: 'file', filePath };
}

/**
 * Open a link if the policy allows it.
 * @returns {Promise<{ opened: boolean, reason?: string }>}
 */
async function openExternalLinkSafely(value, { shell, fs, logger = console } = {}) {
    const decision = classifyExternalLink(value);
    if (decision.kind === 'external') {
        await shell.openExternal(decision.url);
        return { opened: true };
    }
    if (decision.kind === 'file') {
        let stat = null;
        try {
            stat = await fs.stat(decision.filePath);
        } catch (_error) {
            stat = null;
        }
        if (!stat || !stat.isFile()) {
            logger?.warn?.('[ExternalLinkPolicy] File not found, not opening:', decision.filePath);
            return { opened: false, reason: 'missing' };
        }
        const error = await shell.openPath(decision.filePath);
        if (error) {
            logger?.warn?.('[ExternalLinkPolicy] Could not open file:', error);
            return { opened: false, reason: 'open-failed' };
        }
        return { opened: true };
    }
    logger?.warn?.(`[ExternalLinkPolicy] Refused to open link (${decision.reason}):`, String(value || '').slice(0, 200));
    return { opened: false, reason: decision.reason };
}

module.exports = {
    OPENABLE_FILE_EXTENSIONS,
    classifyExternalLink,
    openExternalLinkSafely,
};
