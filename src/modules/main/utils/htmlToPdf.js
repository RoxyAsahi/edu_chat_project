const fs = require('fs-extra');
const os = require('os');
const path = require('path');

/**
 * Prints a self-contained HTML page to PDF in a hidden window that runs no
 * scripts. Used by the mistake-notebook export.
 *
 * No Electron import: the caller passes createWindow (() => BrowserWindow),
 * so this can be tested with a fake window.
 */

const PDF_OPTIONS = Object.freeze({
    pageSize: 'A4',
    printBackground: true,
    margins: { marginType: 'custom', top: 0.5, bottom: 0.5, left: 0.5, right: 0.5 },
});

const HIDDEN_WINDOW_OPTIONS = Object.freeze({
    show: false,
    width: 900,
    height: 1200,
    webPreferences: Object.freeze({
        javascript: false,
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
    }),
});

/**
 * renderHtmlToPdf(html, { createWindow, tempDir }) -> Buffer
 * The page goes through a temp file instead of a data: URL, so a long
 * notebook does not hit the URL length limit.
 */
async function renderHtmlToPdf(html, { createWindow, tempDir = os.tmpdir(), landscape = false, preferCSSPageSize = false } = {}) {
    if (typeof createWindow !== 'function') throw new Error('createWindow is required');
    const file = path.join(tempDir, `unistudy-print-${process.pid}-${Date.now().toString(36)}.html`);
    await fs.writeFile(file, String(html || ''), 'utf8');
    let win = null;
    try {
        win = createWindow({ ...HIDDEN_WINDOW_OPTIONS, webPreferences: { ...HIDDEN_WINDOW_OPTIONS.webPreferences } });
        await win.loadFile(file);
        const pdfOpts = { ...PDF_OPTIONS };
        if (landscape) pdfOpts.landscape = true;
        if (preferCSSPageSize) {
            pdfOpts.preferCSSPageSize = true;
            pdfOpts.margins = { marginType: 'none' };
        }
        return await win.webContents.printToPDF(pdfOpts);
    } finally {
        try {
            if (win && !(typeof win.isDestroyed === 'function' && win.isDestroyed())) win.destroy();
        } catch (_error) {
            // Closing the hidden window is best effort.
        }
        await fs.remove(file).catch(() => {});
    }
}

module.exports = {
    PDF_OPTIONS,
    HIDDEN_WINDOW_OPTIONS,
    renderHtmlToPdf,
};
