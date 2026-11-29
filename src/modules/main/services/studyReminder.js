/**
 * Daily review reminder and the tray icon that keeps it alive.
 *
 * When the student turns the reminder on, closing the window hides UniStudy
 * to the tray instead of quitting, and once a day at the time they chose a
 * system notification says how many cards are due ("今天 12 张该复习，约 8
 * 分钟"). Launch at login is a separate switch, off by default; a login
 * launch starts hidden in the tray.
 *
 * Pure helpers plus a small scheduler with injected clock, settings and
 * notification, so the timing can be tested without Electron.
 */

const DEFAULT_REMINDER_TIME = '20:00';
const SECONDS_PER_CARD = 40;
const HIDDEN_LAUNCH_ARG = '--hidden';
const TIME_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/;

function normalizeReminderTime(value) {
    const text = String(value ?? '').trim();
    return TIME_PATTERN.test(text) ? text : DEFAULT_REMINDER_TIME;
}

function minutesOfDay(time) {
    const match = TIME_PATTERN.exec(normalizeReminderTime(time));
    return Number(match[1]) * 60 + Number(match[2]);
}

function dateKey(date) {
    const pad = (n) => String(n).padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** The reminder part of the settings, with safe defaults. */
function readReminderSettings(settings = {}) {
    return {
        enabled: settings?.studyReminderEnabled === true,
        time: normalizeReminderTime(settings?.studyReminderTime),
        launchAtLogin: settings?.launchAtLogin === true,
    };
}

/** About 40 seconds a card, at least one minute when anything is due. */
function estimateReviewMinutes(dueCount) {
    const count = Math.max(0, Math.floor(Number(dueCount) || 0));
    if (count === 0) return 0;
    return Math.max(1, Math.round((count * SECONDS_PER_CARD) / 60));
}

function reminderNotification(dueCount) {
    const count = Math.max(0, Math.floor(Number(dueCount) || 0));
    return {
        title: 'UniStudy 复习提醒',
        body: `今天 ${count} 张该复习，约 ${estimateReviewMinutes(count)} 分钟`,
    };
}

/** True once the chosen time has passed today and today's reminder is not out yet. */
function isReminderDue({ enabled, time }, now = new Date(), lastShownKey = '') {
    if (!enabled) return false;
    if (lastShownKey === dateKey(now)) return false;
    return now.getHours() * 60 + now.getMinutes() >= minutesOfDay(time);
}

/** Menu for the tray icon. */
function buildTrayMenuTemplate({ dueCount = 0, onOpen, onQuit } = {}) {
    const count = Math.max(0, Math.floor(Number(dueCount) || 0));
    return [
        { label: count > 0 ? `打开 UniStudy（${count} 张该复习）` : '打开 UniStudy', click: () => onOpen?.() },
        { type: 'separator' },
        { label: '退出', click: () => onQuit?.() },
    ];
}

/** Options for app.setLoginItemSettings. */
function loginItemOptions(enabled) {
    return { openAtLogin: enabled === true, args: [HIDDEN_LAUNCH_ARG] };
}

function isHiddenLaunch(argv = []) {
    return Array.isArray(argv) && argv.includes(HIDDEN_LAUNCH_ARG);
}

/**
 * createStudyReminder({
 *   getSettings,   // () => settings object (or a promise of one)
 *   getDueCount,   // async () => number of due cards, or null when unknown
 *   notify,        // ({ title, body }) => void
 *   onSettings,    // (reminderSettings) => void, called on every check (tray, login item)
 *   now, setInterval, clearInterval, intervalMs, log,
 * }) -> { start, stop, check }
 */
function createStudyReminder(options = {}) {
    const now = typeof options.now === 'function' ? options.now : () => new Date();
    const startTimer = typeof options.setInterval === 'function' ? options.setInterval : setInterval;
    const stopTimer = typeof options.clearInterval === 'function' ? options.clearInterval : clearInterval;
    const intervalMs = Math.max(1000, Number(options.intervalMs) || 60_000);
    const log = typeof options.log === 'function' ? options.log : (...args) => console.warn(...args);
    let lastShownKey = '';
    let timer = null;
    let checking = false;

    async function check() {
        if (checking) return false;
        checking = true;
        try {
            const reminder = readReminderSettings(await options.getSettings?.());
            options.onSettings?.(reminder);
            const at = now();
            if (!isReminderDue(reminder, at, lastShownKey)) return false;
            const due = await options.getDueCount?.();
            // Unknown (learning data not loaded yet): try again next minute.
            if (due === null || due === undefined || !Number.isFinite(Number(due))) return false;
            lastShownKey = dateKey(at);
            if (Number(due) <= 0) return false;
            options.notify?.(reminderNotification(due));
            return true;
        } catch (error) {
            log('[UniStudyReminder] check failed:', error?.message || error);
            return false;
        } finally {
            checking = false;
        }
    }

    function start() {
        if (timer) return;
        timer = startTimer(() => { void check(); }, intervalMs);
        timer?.unref?.();
        void check();
    }

    function stop() {
        if (timer) stopTimer(timer);
        timer = null;
    }

    return { start, stop, check };
}

module.exports = {
    DEFAULT_REMINDER_TIME,
    HIDDEN_LAUNCH_ARG,
    normalizeReminderTime,
    readReminderSettings,
    estimateReviewMinutes,
    reminderNotification,
    isReminderDue,
    buildTrayMenuTemplate,
    loginItemOptions,
    isHiddenLaunch,
    createStudyReminder,
};
