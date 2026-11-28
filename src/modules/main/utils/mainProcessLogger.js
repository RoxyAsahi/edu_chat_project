const fs = require('fs-extra');
const path = require('path');

const DEFAULT_FLUSH_INTERVAL_MS = 50;
const DEFAULT_MAX_BUFFER_BYTES = 32 * 1024;
const DEFAULT_MAX_FILE_BYTES = 4 * 1024 * 1024;

function createMainProcessLogger(options = {}) {
    const resolveLogDir = typeof options.resolveLogDir === 'function'
        ? options.resolveLogDir
        : () => path.join(process.cwd(), '.tmp');
    const filename = String(options.filename || 'main-process.log');
    const rotatedFilename = String(options.rotatedFilename || 'main-process.prev.log');
    const flushIntervalMs = Math.max(10, Number(options.flushIntervalMs) || DEFAULT_FLUSH_INTERVAL_MS);
    const maxBufferBytes = Math.max(1024, Number(options.maxBufferBytes) || DEFAULT_MAX_BUFFER_BYTES);
    const maxFileBytes = Math.max(64 * 1024, Number(options.maxFileBytes) || DEFAULT_MAX_FILE_BYTES);

    const ensuredDirs = new Set();
    let pendingChunks = [];
    let pendingBytes = 0;
    let flushTimer = null;
    let flushing = false;
    let flushCount = 0;
    let currentDir = null;

    function resolveTargetPaths() {
        const logDir = resolveLogDir();
        return {
            logDir,
            logFile: path.join(logDir, filename),
            rotatedFile: path.join(logDir, rotatedFilename),
        };
    }

    async function ensureDirAsync(logDir) {
        if (ensuredDirs.has(logDir)) {
            return;
        }
        await fs.ensureDir(logDir);
        ensuredDirs.add(logDir);
    }

    function ensureDirOnceSync(logDir) {
        if (ensuredDirs.has(logDir)) {
            return;
        }
        fs.ensureDirSync(logDir);
        ensuredDirs.add(logDir);
    }

    async function rotateIfOversizedAsync(logFile, rotatedFile) {
        try {
            const stat = await fs.stat(logFile).catch(() => null);
            if (stat && stat.size >= maxFileBytes) {
                await fs.move(logFile, rotatedFile, { overwrite: true }).catch(() => {});
            }
        } catch (_err) {
            // Non-blocking rotation guard.
        }
    }

    function rotateIfOversizedSync(logFile, rotatedFile) {
        try {
            if (!fs.existsSync(logFile)) return;
            const stat = fs.statSync(logFile);
            if (stat && stat.size >= maxFileBytes) {
                fs.moveSync(logFile, rotatedFile, { overwrite: true });
            }
        } catch (_err) {
            // Non-blocking rotation guard.
        }
    }

    async function flushAsync() {
        if (flushing || pendingChunks.length === 0) {
            return;
        }
        if (flushTimer) {
            clearTimeout(flushTimer);
            flushTimer = null;
        }
        flushing = true;
        try {
            while (pendingChunks.length > 0) {
                const payload = pendingChunks.join('');
                pendingChunks = [];
                pendingBytes = 0;

                const { logDir, logFile, rotatedFile } = resolveTargetPaths();
                await ensureDirAsync(logDir);
                flushCount += 1;
                if (flushCount === 1 || flushCount % 16 === 0) {
                    await rotateIfOversizedAsync(logFile, rotatedFile);
                }
                await fs.appendFile(logFile, payload, 'utf8');
            }
        } catch (_err) {
            // Logging must never crash the main process.
        } finally {
            flushing = false;
            if (pendingChunks.length > 0 && !flushTimer) {
                scheduleFlush();
            }
        }
    }

    function scheduleFlush() {
        if (flushTimer) {
            return;
        }
        flushTimer = setTimeout(() => {
            flushTimer = null;
            void flushAsync();
        }, flushIntervalMs);
        if (typeof flushTimer.unref === 'function') {
            flushTimer.unref();
        }
    }

    function appendLine(line) {
        if (!line) return;
        const text = line.endsWith('\n') ? line : `${line}\n`;
        const nextDir = resolveLogDir();
        if (currentDir && nextDir !== currentDir && pendingChunks.length > 0) {
            // Drain synchronously before log directory switches (e.g., bootstrap -> DATA_ROOT).
            flushSync();
        }
        currentDir = nextDir;
        pendingChunks.push(text);
        pendingBytes += Buffer.byteLength(text, 'utf8');
        if (pendingBytes >= maxBufferBytes) {
            void flushAsync();
        } else {
            scheduleFlush();
        }
    }

    function flushSync() {
        if (flushTimer) {
            clearTimeout(flushTimer);
            flushTimer = null;
        }
        if (pendingChunks.length === 0) {
            return;
        }
        const payload = pendingChunks.join('');
        pendingChunks = [];
        pendingBytes = 0;
        try {
            const { logDir, logFile, rotatedFile } = resolveTargetPaths();
            ensureDirOnceSync(logDir);
            rotateIfOversizedSync(logFile, rotatedFile);
            fs.appendFileSync(logFile, payload, 'utf8');
        } catch (_err) {
            // Logging must never crash process shutdown.
        }
    }

    return {
        appendLine,
        flushAsync,
        flushSync,
        getPendingBytes: () => pendingBytes,
    };
}

module.exports = {
    DEFAULT_FLUSH_INTERVAL_MS,
    DEFAULT_MAX_BUFFER_BYTES,
    DEFAULT_MAX_FILE_BYTES,
    createMainProcessLogger,
};
