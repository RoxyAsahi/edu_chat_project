/**
 * "截图提问": lets the student box a region of the screen with the system's
 * own snipping tool, then hands the picture back as PNG.
 *
 *   - Windows 10/11: opens `ms-screenclip:`; the snip lands on the clipboard,
 *     so the clipboard is watched until a new image shows up.
 *   - macOS: runs `screencapture -i -c` (interactive region to clipboard) and
 *     reads the clipboard once it exits.
 *   - Elsewhere: not supported; the renderer falls back to an image already
 *     on the clipboard.
 *
 * No Electron import here: every system call is passed in, so this file can be
 * tested with plain Node.
 */

const DEFAULT_TIMEOUT_MS = 60_000;
const DEFAULT_POLL_MS = 400;

/** How to start a region snip on this system, or null when there is none. */
function snipCommand(platform = process.platform) {
    if (platform === 'win32') return { kind: 'url', target: 'ms-screenclip:' };
    if (platform === 'darwin') return { kind: 'exec', file: 'screencapture', args: ['-i', '-c'] };
    return null;
}

/** Cheap fingerprint so an image already on the clipboard is not taken as the new snip. */
function imageSignature(buffer) {
    if (!buffer || !buffer.length) return '';
    let hash = 0;
    const step = Math.max(1, Math.floor(buffer.length / 4096));
    for (let i = 0; i < buffer.length; i += step) {
        hash = (hash * 31 + buffer[i]) >>> 0;
    }
    return `${buffer.length}:${hash}`;
}

/**
 * captureScreenRegion({
 *   platform,
 *   readClipboardPng,   // () => Buffer | null
 *   openUrl,            // async (url) => void
 *   runCommand,         // async (file, args) => void, resolves when the tool exits
 *   sleep, now, timeoutMs, pollMs,
 * }) -> { success: true, data: base64, extension: 'png' }
 *      | { success: false, reason: 'unsupported' | 'timeout' | 'failed', error? }
 */
async function captureScreenRegion(options = {}) {
    const platform = options.platform || process.platform;
    const readClipboardPng = typeof options.readClipboardPng === 'function' ? options.readClipboardPng : () => null;
    const sleep = typeof options.sleep === 'function' ? options.sleep : (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    const now = typeof options.now === 'function' ? options.now : () => Date.now();
    const timeoutMs = Math.max(1000, Number(options.timeoutMs) || DEFAULT_TIMEOUT_MS);
    const pollMs = Math.max(50, Number(options.pollMs) || DEFAULT_POLL_MS);

    const command = snipCommand(platform);
    if (!command) return { success: false, reason: 'unsupported' };

    const readSafely = () => {
        try {
            return readClipboardPng() || null;
        } catch (_error) {
            return null;
        }
    };
    const before = imageSignature(readSafely());
    const taken = () => {
        const png = readSafely();
        const signature = imageSignature(png);
        return signature && signature !== before ? png : null;
    };

    try {
        if (command.kind === 'exec') {
            await options.runCommand(command.file, command.args);
            const png = taken();
            // Pressing Esc in the picker leaves the clipboard as it was.
            return png ? { success: true, data: png.toString('base64'), extension: 'png' } : { success: false, reason: 'timeout' };
        }
        await options.openUrl(command.target);
    } catch (error) {
        return { success: false, reason: 'failed', error: error?.message || String(error) };
    }

    const deadline = now() + timeoutMs;
    while (now() < deadline) {
        await sleep(pollMs);
        const png = taken();
        if (png) return { success: true, data: png.toString('base64'), extension: 'png' };
    }
    return { success: false, reason: 'timeout' };
}

/**
 * Wraps fn so that while one call is running, further calls get the same
 * result instead of opening a second snip and a second clipboard watch.
 */
function singleFlight(fn) {
    let running = null;
    return (...args) => {
        if (running) return running;
        running = Promise.resolve()
            .then(() => fn(...args))
            .finally(() => { running = null; });
        return running;
    };
}

module.exports = {
    DEFAULT_TIMEOUT_MS,
    singleFlight,
    snipCommand,
    imageSignature,
    captureScreenRegion,
};
