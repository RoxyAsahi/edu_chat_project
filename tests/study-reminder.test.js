const test = require('node:test');
const assert = require('assert/strict');

const {
    normalizeReminderTime,
    readReminderSettings,
    estimateReviewMinutes,
    reminderNotification,
    isReminderDue,
    buildTrayMenuTemplate,
    loginItemOptions,
    isHiddenLaunch,
    createStudyReminder,
} = require('../src/modules/main/services/studyReminder');

test('reminder settings default to off at 20:00, and launch at login stays off', () => {
    assert.deepEqual(readReminderSettings({}), { enabled: false, time: '20:00', launchAtLogin: false });
    assert.deepEqual(readReminderSettings({ studyReminderEnabled: true, studyReminderTime: '07:30', launchAtLogin: true }),
        { enabled: true, time: '07:30', launchAtLogin: true });
    assert.equal(normalizeReminderTime('25:00'), '20:00');
    assert.equal(normalizeReminderTime('7:30'), '20:00');
});

test('the notification says how many cards and about how long', () => {
    assert.equal(estimateReviewMinutes(0), 0);
    assert.equal(estimateReviewMinutes(1), 1);
    assert.equal(estimateReviewMinutes(12), 8);
    assert.equal(reminderNotification(12).body, '今天 12 张该复习，约 8 分钟');
});

test('the reminder is due once the time has passed, once a day', () => {
    const on = { enabled: true, time: '20:00' };
    assert.equal(isReminderDue(on, new Date(2026, 10, 29, 19, 59)), false);
    assert.equal(isReminderDue(on, new Date(2026, 10, 29, 20, 0)), true);
    assert.equal(isReminderDue(on, new Date(2026, 10, 29, 22, 0), '2026-11-29'), false);
    assert.equal(isReminderDue({ ...on, enabled: false }, new Date(2026, 10, 29, 21, 0)), false);
});

test('the scheduler notifies once per day, only when cards are due', async () => {
    let clock = new Date(2026, 10, 29, 19, 0);
    let due = 12;
    const shown = [];
    const seen = [];
    const reminder = createStudyReminder({
        getSettings: async () => ({ studyReminderEnabled: true, studyReminderTime: '20:00' }),
        getDueCount: async () => due,
        notify: (note) => shown.push(note),
        onSettings: (settings) => seen.push(settings.enabled),
        now: () => clock,
        log: () => {},
    });
    assert.equal(await reminder.check(), false);
    clock = new Date(2026, 10, 29, 20, 1);
    assert.equal(await reminder.check(), true);
    assert.equal(await reminder.check(), false);
    assert.equal(shown.length, 1);
    assert.match(shown[0].body, /12 张/);

    // Next day, nothing due: no notification.
    clock = new Date(2026, 10, 30, 20, 5);
    due = 0;
    assert.equal(await reminder.check(), false);
    // Learning data not loaded yet: tried again later the same day.
    clock = new Date(2026, 11, 1, 20, 5);
    due = null;
    assert.equal(await reminder.check(), false);
    due = 3;
    assert.equal(await reminder.check(), true);
    assert.equal(shown.length, 2);
    assert.ok(seen.every((value) => value === true));
});

test('tray menu, login item and the hidden launch flag', () => {
    let opened = 0;
    const menu = buildTrayMenuTemplate({ dueCount: 5, onOpen: () => { opened += 1; } });
    assert.match(menu[0].label, /5 张该复习/);
    menu[0].click();
    assert.equal(opened, 1);
    assert.equal(menu.at(-1).label, '退出');
    assert.equal(buildTrayMenuTemplate({}).at(0).label, '打开 UniStudy');
    assert.deepEqual(loginItemOptions(true), { openAtLogin: true, args: ['--hidden'] });
    assert.equal(loginItemOptions(undefined).openAtLogin, false);
    assert.equal(isHiddenLaunch(['electron', '.', '--hidden']), true);
    assert.equal(isHiddenLaunch(['electron', '.']), false);
});
