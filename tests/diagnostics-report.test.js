const test = require('node:test');
const assert = require('assert/strict');
const fs = require('fs-extra');
const os = require('os');
const path = require('path');

const {
    redactSettings,
    hideInlineSecrets,
    readLogTail,
    collectDiagnostics,
    defaultDiagnosticsFileName,
    DIAGNOSTICS_NOTICE,
} = require('../src/modules/main/utils/diagnosticsReport');

test('every key, token and password in the settings is hidden; the rest is kept', () => {
    const redacted = redactSettings({
        chatApiKey: 'sk-live-1234567890',
        kbApiKey: '',
        modelService: {
            providers: [{ id: 'p1', baseUrl: 'https://api.example.com/v1', apiKeys: ['a1', 'a2'], models: ['m'] }],
        },
        sync: { accessToken: 'tok', password: 'pw' },
        maxTokens: 4096,
        note: 'my key is sk-abcdefghijklmnop',
    });
    assert.equal(redacted.chatApiKey, '[已隐藏]');
    assert.equal(redacted.kbApiKey, '');
    assert.deepEqual(redacted.modelService.providers[0].apiKeys, ['[已隐藏]', '[已隐藏]']);
    assert.equal(redacted.modelService.providers[0].baseUrl, 'https://api.example.com/v1');
    assert.equal(redacted.sync.accessToken, '[已隐藏]');
    assert.equal(redacted.sync.password, '[已隐藏]');
    assert.equal(redacted.maxTokens, 4096);
    assert.doesNotMatch(redacted.note, /abcdefghijklmnop/);
});

test('keys inside log lines and URLs are hidden too', () => {
    const text = hideInlineSecrets('Authorization: Bearer abcdefghijklmnop GET https://x.test/v1?key=SECRET123&q=1 sk-0123456789abcdef');
    assert.doesNotMatch(text, /abcdefghijklmnop|SECRET123|0123456789abcdef/);
    assert.match(text, /q=1/);
});

test('only the end of a long log is read', async (t) => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'unistudy-diag-'));
    t.after(() => fs.remove(dir).catch(() => {}));
    const file = path.join(dir, 'main-process.log');
    await fs.writeFile(file, `${'old line\n'.repeat(1000)}last line\n`);
    const tail = await readLogTail(file, 100);
    assert.match(tail, /前面省略/);
    assert.match(tail, /last line/);
    assert.ok(tail.length < 200);
    assert.equal(await readLogTail(path.join(dir, 'missing.log')), '');
});

test('the report holds versions, hidden settings and both logs, even when settings fail to load', async (t) => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'unistudy-diag-'));
    t.after(() => fs.remove(dir).catch(() => {}));
    await fs.writeFile(path.join(dir, 'main-process.prev.log'), 'earlier run\n');
    await fs.writeFile(path.join(dir, 'main-process.log'), 'this run, key sk-zzzzzzzzzzzzzzzz\n');

    const report = await collectDiagnostics({
        appInfo: { 应用版本: '2.0.0', 系统: 'win32' },
        readSettings: async () => ({ chatApiKey: 'sk-secretsecret', theme: 'light' }),
        logDir: dir,
    });
    assert.match(report, /应用版本: 2.0.0/);
    assert.match(report, /"theme": "light"/);
    assert.doesNotMatch(report, /sk-secretsecret|zzzzzzzzzzzzzzzz/);
    assert.ok(report.indexOf('earlier run') < report.indexOf('this run'));

    const withoutSettings = await collectDiagnostics({ readSettings: async () => { throw new Error('broken'); }, logDir: dir });
    assert.match(withoutSettings, /this run/);

    assert.match(report, /可能含提问内容/);
    assert.match(DIAGNOSTICS_NOTICE.message, /可能含提问内容/);
    assert.equal(DIAGNOSTICS_NOTICE.buttons[0], '继续导出');

    assert.match(defaultDiagnosticsFileName(new Date(2026, 10, 29, 9, 5)), /^UniStudy-诊断-20261129-0905\.txt$/);
});
