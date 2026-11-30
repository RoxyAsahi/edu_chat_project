const test = require('node:test');
const assert = require('assert/strict');
const path = require('path');
const { pathToFileURL } = require('url');

const MODULE = pathToFileURL(path.join(__dirname, '../src/modules/renderer/app/dshLearning/recoveryNotice.js')).href;

function memoryStorage() {
    const data = new Map();
    return { getItem: (k) => (data.has(k) ? data.get(k) : null), setItem: (k, v) => data.set(k, String(v)) };
}

test('a restored learning record shows a notice once, until 知道了', async () => {
    const { buildRecoveryNoticeMarkup, dismissRecoveryNotice, describeRecovery } = await import(MODULE);
    const storage = memoryStorage();
    const recovery = { at: Date.now(), reason: 'parse', corruptFile: 'x.corrupt', restoredFrom: 'backup.json' };

    assert.match(describeRecovery(recovery), /从最近的备份恢复/);
    assert.match(buildRecoveryNoticeMarkup(recovery, storage), /知道了/);

    dismissRecoveryNotice(recovery, storage);
    assert.equal(buildRecoveryNoticeMarkup(recovery, storage), '');

    const later = { ...recovery, at: recovery.at + 1000, restoredFrom: null };
    assert.match(buildRecoveryNoticeMarkup(later, storage), /重新开始/);
});

test('no recovery record shows nothing', async () => {
    const { buildRecoveryNoticeMarkup } = await import(MODULE);
    assert.equal(buildRecoveryNoticeMarkup(null, memoryStorage()), '');
    assert.equal(buildRecoveryNoticeMarkup({}, memoryStorage()), '');
});

test('the recovery notice shows the mending Unico', async () => {
    const { buildRecoveryNoticeMarkup } = await import(MODULE);
    const html = buildRecoveryNoticeMarkup({ at: '2026-11-30T08:00:00Z', restoredFrom: 'b.json' }, { getItem: () => null });
    assert.match(html, /unico\/restore\.webp/);
    assert.ok(require('fs').existsSync(path.join(__dirname, '../src/assets/illustrations/unico/restore.webp')), 'restore art shipped');
});
