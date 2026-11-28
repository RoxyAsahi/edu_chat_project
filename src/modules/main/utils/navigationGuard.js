/**
 * Keeps every app window on its own page.
 *
 * Without this, clicking a link inside an AI reply navigates the main window
 * to that web page (with the app's preload API still attached), and a
 * target="_blank" link opens an unconfigured Electron window. Instead:
 *  - renderer-initiated top-level navigation to another document is blocked;
 *  - new windows are denied;
 *  - http(s) and mailto links from either path open in the system browser.
 *
 * Same-document navigation (only the #hash changes) and loads started by the
 * main process (loadFile/loadURL/reload) are not affected.
 *
 * No Electron import: main.js passes shell.openExternal in.
 */

const EXTERNAL_PROTOCOLS = new Set(['http:', 'https:', 'mailto:']);

function parseUrl(value) {
    try {
        return new URL(String(value || ''));
    } catch (_error) {
        return null;
    }
}

function isExternalUrl(value) {
    const parsed = parseUrl(value);
    return Boolean(parsed && EXTERNAL_PROTOCOLS.has(parsed.protocol));
}

function isSameDocument(targetUrl, currentUrl) {
    const target = parseUrl(targetUrl);
    const current = parseUrl(currentUrl);
    if (!target || !current) return false;
    target.hash = '';
    current.hash = '';
    return target.href === current.href;
}

function attachNavigationGuard(contents, { openExternal, logger = console } = {}) {
    if (!contents || typeof contents.on !== 'function') return false;

    const openOutside = (url) => {
        if (!isExternalUrl(url) || typeof openExternal !== 'function') return;
        Promise.resolve()
            .then(() => openExternal(url))
            .catch((error) => logger?.warn?.('[NavigationGuard] Could not open link in browser:', error?.message || error));
    };

    contents.on('will-navigate', (event, url) => {
        const currentUrl = typeof contents.getURL === 'function' ? contents.getURL() : '';
        if (isSameDocument(url, currentUrl)) return;
        event.preventDefault();
        openOutside(url);
    });

    if (typeof contents.setWindowOpenHandler === 'function') {
        contents.setWindowOpenHandler(({ url }) => {
            openOutside(url);
            return { action: 'deny' };
        });
    }
    return true;
}

module.exports = {
    attachNavigationGuard,
    isExternalUrl,
    isSameDocument,
};
