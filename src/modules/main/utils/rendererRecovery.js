/**
 * Brings the main window back when its page process dies (out of memory, a GPU
 * driver fault, a crash in a page script). A few crashes in a short time are
 * reloaded quietly; after that the student is asked, so a page that crashes on
 * every load does not loop forever.
 *
 * attachRendererRecovery(win, {
 *   crashLimit,      // quiet reloads allowed inside crashWindowMs (default 3)
 *   crashWindowMs,   // default 60 s
 *   reloadDelayMs,   // default 300 ms
 *   askToRecover,    // async () => 'reload' | 'quit'; shown once the limit is hit
 *   onQuit,          // called when the student picks quit
 *   log, now, setTimer,
 * }) -> { getCrashCount }
 */
function attachRendererRecovery(win, options = {}) {
    const crashLimit = Math.max(1, Number(options.crashLimit) || 3);
    const crashWindowMs = Math.max(1000, Number(options.crashWindowMs) || 60_000);
    const reloadDelayMs = Math.max(0, Number(options.reloadDelayMs ?? 300));
    const log = typeof options.log === 'function' ? options.log : (...args) => console.error(...args);
    const now = typeof options.now === 'function' ? options.now : () => Date.now();
    const setTimer = typeof options.setTimer === 'function' ? options.setTimer : (fn, ms) => setTimeout(fn, ms);
    const askToRecover = typeof options.askToRecover === 'function' ? options.askToRecover : async () => 'reload';
    const onQuit = typeof options.onQuit === 'function' ? options.onQuit : () => {};

    let crashTimes = [];
    let asking = false;

    const alive = () => Boolean(win) && !(typeof win.isDestroyed === 'function' && win.isDestroyed());
    const reload = () => {
        if (alive()) win.webContents.reload();
    };

    win.webContents.on('render-process-gone', (_event, details = {}) => {
        log('[UniStudyWindow] render-process-gone:', details);
        // A normal exit (the window is closing) needs nothing.
        if (details.reason === 'clean-exit' || !alive()) return;
        const at = now();
        crashTimes = [...crashTimes.filter((time) => at - time < crashWindowMs), at];
        if (crashTimes.length <= crashLimit) {
            setTimer(reload, reloadDelayMs);
            return;
        }
        if (asking) return;
        asking = true;
        Promise.resolve()
            .then(() => askToRecover({ reason: details.reason, crashes: crashTimes.length }))
            .catch(() => 'reload')
            .then((choice) => {
                asking = false;
                if (choice === 'quit') {
                    onQuit();
                    return;
                }
                crashTimes = [];
                reload();
            });
    });

    return {
        getCrashCount: () => crashTimes.length,
    };
}

/** Text for the dialog shown after repeated crashes. */
const RECOVERY_DIALOG = Object.freeze({
    title: 'UniStudy',
    message: '界面出错了，已经连续自动恢复了几次。',
    detail: '你的资料和对话都保存在本地，不会丢。可以再试一次；如果一直这样，请在“设置 → 关于”里导出诊断包发给开发者。',
    buttons: ['点此恢复', '退出'],
});

module.exports = {
    attachRendererRecovery,
    RECOVERY_DIALOG,
};
