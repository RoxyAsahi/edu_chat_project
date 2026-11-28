/**
 * Which browser permissions app pages may use.
 *
 * Electron grants every permission request by default, so without a handler an
 * AI-written HTML preview could turn on the camera or microphone. Rules:
 *  - deny by default;
 *  - the microphone (audio only, never video) for the Feynman voice dictation,
 *    only when the app's own top-level page asks, not a frame inside it;
 *  - writing to the clipboard (copy buttons) and full screen (video players)
 *    for the app's own pages.
 *
 * No Electron import: main.js passes the session in.
 */

const APP_PAGE_PERMISSIONS = new Set(['clipboard-sanitized-write', 'fullscreen']);

function isAppPageUrl(value) {
    try {
        return new URL(String(value || '')).protocol === 'file:';
    } catch (_error) {
        return false;
    }
}

/**
 * @param {string} permission
 * @param {{ requestingUrl?: string, isMainFrame?: boolean, mediaTypes?: string[], mediaType?: string }} details
 */
function isPermissionAllowed(permission, details = {}) {
    const fromAppPage = isAppPageUrl(details.requestingUrl) && details.isMainFrame !== false;
    if (!fromAppPage) return false;
    if (permission === 'media') {
        const types = Array.isArray(details.mediaTypes)
            ? details.mediaTypes
            : (details.mediaType ? [details.mediaType] : []);
        return types.length > 0 && types.every((type) => type === 'audio');
    }
    return APP_PAGE_PERMISSIONS.has(permission);
}

function attachPermissionPolicy(session, { logger = console } = {}) {
    if (!session || typeof session.setPermissionRequestHandler !== 'function') return false;
    session.setPermissionRequestHandler((_webContents, permission, callback, details = {}) => {
        const allowed = isPermissionAllowed(permission, details);
        if (!allowed) logger?.warn?.(`[PermissionPolicy] Denied ${permission} for ${String(details.requestingUrl || '').slice(0, 120)}`);
        callback(allowed);
    });
    if (typeof session.setPermissionCheckHandler === 'function') {
        session.setPermissionCheckHandler((_webContents, permission, requestingOrigin, details = {}) => (
            isPermissionAllowed(permission, {
                requestingUrl: details.requestingUrl || requestingOrigin,
                isMainFrame: details.isMainFrame,
                mediaType: details.mediaType,
            })
        ));
    }
    return true;
}

module.exports = {
    attachPermissionPolicy,
    isPermissionAllowed,
};
