/**
 * "截图提问": the student boxes a question on screen (or uses an image already
 * on the clipboard), the picture becomes an attachment, and the draft asks
 * the tutor to start from the student's own thinking instead of the answer.
 *
 * Pure helpers only (no DOM, no IPC).
 */

export const SCREENSHOT_GUIDED_PROMPT = '这道题我卡住了。先别直接给答案：先问问我是怎么想的、卡在哪一步，再一步步提示我。';

/** Fill the draft only when the student has not typed anything yet. */
export function screenshotDraft(currentText = '') {
    return String(currentText || '').trim() ? null : SCREENSHOT_GUIDED_PROMPT;
}

/**
 * Picks the image to use: a fresh region snip first; when the system has no
 * snipping tool, an image already on the clipboard.
 *   snip: result of captureScreenRegion, clip: result of readImageFromClipboard
 * Returns { image: { data, extension } } or { message } for a toast.
 */
export function pickScreenshotImage(snip, clip) {
    if (snip?.success && snip.data) {
        return { image: { data: snip.data, extension: snip.extension || 'png' } };
    }
    const reason = snip?.reason || 'unsupported';
    if ((reason === 'unsupported' || reason === 'failed') && clip?.data) {
        return { image: { data: clip.data, extension: clip.extension || 'png' } };
    }
    return { message: screenshotFailureMessage(reason) };
}

export function screenshotFailureMessage(reason) {
    if (reason === 'timeout') return '没等到截图。框选好题目后会自动加进来，可以再点一次“截图提问”。';
    if (reason === 'failed') return '截图工具没打开。可以先用系统截图复制题目，再点一次“截图提问”。';
    return '这台电脑没有可用的截图工具。先把题目截图复制到剪贴板，再点一次“截图提问”。';
}

/** Whether the snip result needs the clipboard as a second chance. */
export function needsClipboardFallback(snip) {
    return !snip?.success && (snip?.reason === 'unsupported' || snip?.reason === 'failed' || !snip);
}
