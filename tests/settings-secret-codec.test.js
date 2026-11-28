const test = require('node:test');
const assert = require('assert/strict');
const fs = require('fs-extra');
const os = require('os');
const path = require('path');

const SettingsManager = require('../src/modules/main/utils/appSettingsManager');
const { DEFAULT_SETTINGS } = require('../src/modules/main/utils/settingsSchema');
const {
    SECRET_PREFIX,
    createSecretFieldCodec,
    createSafeStorageCipher,
    isSecretFieldName,
} = require('../src/modules/main/utils/secretFieldCodec');

// Reversible stand-in for safeStorage (DPAPI): reverses the bytes.
function fakeCipher({ available = true, failDecrypt = false } = {}) {
    return {
        isAvailable: () => available,
        encrypt: (plain) => Buffer.from(String(plain), 'utf8').reverse(),
        decrypt: (buffer) => {
            if (failDecrypt) throw new Error('wrong user');
            return Buffer.from(buffer).reverse().toString('utf8');
        },
    };
}

const quiet = { warn() {} };

function collectSecretStrings(node, out = []) {
    if (Array.isArray(node)) {
        node.forEach((item) => collectSecretStrings(item, out));
    } else if (node && typeof node === 'object') {
        for (const [key, value] of Object.entries(node)) {
            if (isSecretFieldName(key)) {
                [].concat(value).filter((v) => typeof v === 'string' && v).forEach((v) => out.push(v));
            } else {
                collectSecretStrings(value, out);
            }
        }
    }
    return out;
}

async function makeTempSettings(t) {
    const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'unistudy-secret-'));
    t.after(() => fs.remove(tempRoot));
    return path.join(tempRoot, 'settings.json');
}

test('secret field names cover top-level and provider API keys only', () => {
    assert.equal(isSecretFieldName('chatApiKey'), true);
    assert.equal(isSecretFieldName('kbApiKey'), true);
    assert.equal(isSecretFieldName('apiKeys'), true);
    assert.equal(isSecretFieldName('apiKey'), true);
    assert.equal(isSecretFieldName('chatEndpoint'), false);
    assert.equal(isSecretFieldName('apiKeyHint'), false);
});

test('codec round-trips nested keys and leaves other fields alone', () => {
    const codec = createSecretFieldCodec(fakeCipher(), { logger: quiet });
    const settings = {
        userName: 'Ada',
        chatApiKey: 'sk-top',
        kbApiKey: '',
        modelService: { providers: [{ id: 'p1', apiKeys: ['sk-a', 'sk-b'], apiBaseUrl: 'https://x' }] },
    };
    const stored = codec.encodeSettings(settings);
    assert.equal(stored.userName, 'Ada');
    assert.ok(stored.chatApiKey.startsWith(SECRET_PREFIX));
    assert.equal(stored.kbApiKey, '');
    assert.ok(stored.modelService.providers[0].apiKeys.every((k) => k.startsWith(SECRET_PREFIX)));
    assert.equal(stored.modelService.providers[0].apiBaseUrl, 'https://x');
    assert.equal(JSON.stringify(stored).includes('sk-'), false);
    // Original object is not mutated.
    assert.equal(settings.chatApiKey, 'sk-top');

    assert.deepEqual(codec.decodeSettings(stored), settings);
    assert.equal(codec.hasPlaintextSecrets(stored), false);
    assert.equal(codec.hasPlaintextSecrets(settings), true);
    // Already-encrypted values are not encrypted twice.
    assert.deepEqual(codec.encodeSettings(stored), stored);
});

test('undecryptable keys read back empty; an unavailable cipher keeps ciphertext', () => {
    const stored = createSecretFieldCodec(fakeCipher(), { logger: quiet }).encodeSettings({ chatApiKey: 'sk-x' });

    const otherMachine = createSecretFieldCodec(fakeCipher({ failDecrypt: true }), { logger: quiet });
    assert.equal(otherMachine.decodeSettings(stored).chatApiKey, '');

    const locked = createSecretFieldCodec(fakeCipher({ available: false }), { logger: quiet });
    assert.equal(locked.decodeSettings(stored).chatApiKey, stored.chatApiKey);
    assert.equal(locked.encodeSettings({ chatApiKey: 'sk-y' }).chatApiKey, 'sk-y');
    assert.equal(createSafeStorageCipher(null), null);
});

test('SettingsManager writes keys encrypted and reads them back as plaintext', async (t) => {
    const settingsPath = await makeTempSettings(t);
    const codec = createSecretFieldCodec(fakeCipher(), { logger: quiet });
    const manager = new SettingsManager(settingsPath, { secretCodec: codec });

    await manager.writeSettings({ ...DEFAULT_SETTINGS, userName: 'Writer', kbApiKey: 'sk-kb-secret' });

    const raw = await fs.readFile(settingsPath, 'utf8');
    assert.equal(raw.includes('sk-kb-secret'), false);
    const onDisk = JSON.parse(raw);
    const diskSecrets = collectSecretStrings(onDisk);
    assert.ok(diskSecrets.length > 0);
    assert.ok(diskSecrets.every((value) => value.startsWith(SECRET_PREFIX)));

    manager.clearCache();
    const settings = await manager.readSettings();
    assert.equal(settings.userName, 'Writer');
    assert.equal(settings.chatApiKey, DEFAULT_SETTINGS.chatApiKey);
    assert.ok(collectSecretStrings(settings).every((value) => !value.startsWith(SECRET_PREFIX)));
});

test('SettingsManager migrates an old plaintext settings file and its backup on first read', async (t) => {
    const settingsPath = await makeTempSettings(t);
    await fs.writeJson(settingsPath, { ...DEFAULT_SETTINGS, userName: 'Legacy', kbApiKey: 'sk-legacy-kb' }, { spaces: 2 });

    const codec = createSecretFieldCodec(fakeCipher(), { logger: quiet });
    const manager = new SettingsManager(settingsPath, { secretCodec: codec });
    const settings = await manager.readSettings();
    assert.equal(settings.userName, 'Legacy');
    assert.equal(settings.kbApiKey, 'sk-legacy-kb');

    for (const file of [settingsPath, `${settingsPath}.backup`]) {
        const raw = await fs.readFile(file, 'utf8');
        assert.equal(raw.includes('sk-legacy-kb'), false, `${path.basename(file)} still has plaintext`);
        assert.ok(collectSecretStrings(JSON.parse(raw)).every((value) => value.startsWith(SECRET_PREFIX)));
    }

    // Without a codec (old behaviour) the manager still reads plain files unchanged.
    const plainPath = await makeTempSettings(t);
    await fs.writeJson(plainPath, { ...DEFAULT_SETTINGS, kbApiKey: 'sk-plain' });
    const plain = await new SettingsManager(plainPath).readSettings();
    assert.equal(plain.kbApiKey, 'sk-plain');
    assert.equal((await fs.readJson(plainPath)).kbApiKey, 'sk-plain');
});

test('a key that cannot be decrypted keeps its ciphertext on the next save', () => {
    const stored = createSecretFieldCodec(fakeCipher(), { logger: quiet }).encodeSettings({
        chatApiKey: 'sk-x',
        modelService: { providers: [{ id: 'p1', apiKeys: ['sk-a', 'sk-b'] }] },
    });
    const otherMachine = createSecretFieldCodec(fakeCipher({ failDecrypt: true }), { logger: quiet });
    const decoded = otherMachine.decodeSettings(stored);
    assert.equal(decoded.chatApiKey, '');
    assert.deepEqual(otherMachine.keysNeedingReentry().sort(), [
        'chatApiKey', 'modelService.providers[id=p1].apiKeys[0]', 'modelService.providers[id=p1].apiKeys[1]',
    ]);

    // Saving without touching the key writes the old ciphertext back.
    const resaved = otherMachine.encodeSettings({ ...decoded, userName: 'Ada' });
    assert.equal(resaved.chatApiKey, stored.chatApiKey);
    assert.deepEqual(resaved.modelService.providers[0].apiKeys, stored.modelService.providers[0].apiKeys);

    // A newly typed key replaces it.
    const retyped = otherMachine.encodeSettings({ ...decoded, chatApiKey: 'sk-new' });
    assert.notEqual(retyped.chatApiKey, stored.chatApiKey);
    assert.ok(retyped.chatApiKey.startsWith(SECRET_PREFIX));
    assert.equal(otherMachine.keysNeedingReentry().includes('chatApiKey'), false);
});

test('a saved key follows its provider when providers are reordered or removed', () => {
    const stored = createSecretFieldCodec(fakeCipher(), { logger: quiet }).encodeSettings({
        modelService: { providers: [{ id: 'p1', apiKeys: ['sk-a'] }, { id: 'p2', apiKeys: ['sk-b'] }] },
    });
    const otherMachine = createSecretFieldCodec(fakeCipher({ failDecrypt: true }), { logger: quiet });
    const decoded = otherMachine.decodeSettings(stored);
    const [p1, p2] = decoded.modelService.providers;
    // p1 is deleted and p2 moves to the first place: p2 keeps its own key.
    const resaved = otherMachine.encodeSettings({ modelService: { providers: [p2] } });
    assert.deepEqual(resaved.modelService.providers[0].apiKeys, stored.modelService.providers[1].apiKeys);
    // A new provider in p1's old place does not inherit p1's key.
    const added = otherMachine.encodeSettings({ modelService: { providers: [{ id: 'p3', apiKeys: [''] }, p2] } });
    assert.deepEqual(added.modelService.providers[0].apiKeys, ['']);
    assert.ok(p1);
});

test('a key the user cleared is not restored', () => {
    const stored = createSecretFieldCodec(fakeCipher(), { logger: quiet }).encodeSettings({
        chatApiKey: 'sk-x',
        modelService: { providers: [{ id: 'p1', apiKeys: ['sk-a', 'sk-b'] }] },
    });
    const otherMachine = createSecretFieldCodec(fakeCipher({ failDecrypt: true }), { logger: quiet });
    const decoded = otherMachine.decodeSettings(stored);
    // Removing one entry from the list edits the list: the other blank entry stays blank.
    const edited = otherMachine.encodeSettings({
        ...decoded,
        modelService: { providers: [{ id: 'p1', apiKeys: [''] }] },
    });
    assert.deepEqual(edited.modelService.providers[0].apiKeys, ['']);
    // A single key the caller marks as cleared is written blank.
    assert.equal(otherMachine.forgetUndecryptable('chatApiKey'), true);
    assert.equal(otherMachine.encodeSettings(decoded).chatApiKey, '');
});

test('a list that only lost its blank placeholders keeps its unreadable keys', () => {
    const stored = createSecretFieldCodec(fakeCipher(), { logger: quiet }).encodeSettings({
        modelService: { providers: [{ id: 'p1', apiKeys: ['sk-a', 'sk-b'] }] },
    });
    const otherMachine = createSecretFieldCodec(fakeCipher({ failDecrypt: true }), { logger: quiet });
    otherMachine.decodeSettings(stored);
    // Settings validation strips blank entries, so the list comes back empty.
    const resaved = otherMachine.encodeSettings({ modelService: { providers: [{ id: 'p1', apiKeys: [] }] } });
    assert.deepEqual(resaved.modelService.providers[0].apiKeys, stored.modelService.providers[0].apiKeys);
    // Once the caller marks the list as cleared, it stays empty.
    otherMachine.forgetUndecryptable('modelService.providers[id=p1].apiKeys');
    assert.deepEqual(otherMachine.encodeSettings({ modelService: { providers: [{ id: 'p1', apiKeys: [] }] } }).modelService.providers[0].apiKeys, []);
});

test('saving with clearedSecretPaths drops the unreadable copy of those keys only', async (t) => {
    const settingsPath = await makeTempSettings(t);
    const stored = createSecretFieldCodec(fakeCipher(), { logger: quiet }).encodeSettings({
        ...DEFAULT_SETTINGS,
        modelService: { providers: [{ id: 'p1', apiKeys: ['sk-a'] }, { id: 'p2', apiKeys: ['sk-b'] }] },
    });
    await fs.writeJson(settingsPath, stored);
    const codec = createSecretFieldCodec(fakeCipher({ failDecrypt: true }), { logger: quiet });
    const manager = new SettingsManager(settingsPath, { secretCodec: codec });
    await manager.readSettings();
    // A provider list path drops every entry under it; a non-key path is not taken.
    assert.equal(manager.forgetClearedSecrets(['modelService.providers[id=p1].apiKeys', 'userName', 42]), 1);
    assert.equal(manager.forgetClearedSecrets('modelService.providers[id=p1].apiKeys'), 0);
    await manager.updateSettings({});
    const providers = (await fs.readJson(settingsPath)).modelService.providers;
    const byId = Object.fromEntries(providers.map((p) => [p.id, p.apiKeys]));
    assert.deepEqual(byId.p1.filter(Boolean), []);
    assert.deepEqual(byId.p2, stored.modelService.providers[1].apiKeys, 'a key not cleared keeps its saved copy');
});

test('old plaintext daily backups are re-encrypted, unreadable ones quarantined', async (t) => {
    const settingsPath = await makeTempSettings(t);
    const backupDir = path.join(path.dirname(settingsPath), 'backups');
    await fs.ensureDir(backupDir);
    const plainFile = path.join(backupDir, 'settings-2026-11-01T00-00-00-000Z.json');
    const brokenFile = path.join(backupDir, 'settings-2026-11-02T00-00-00-000Z.json');
    const otherFile = path.join(backupDir, 'notes.json');
    await fs.writeJson(plainFile, { ...DEFAULT_SETTINGS, userName: 'Old', kbApiKey: 'sk-old-backup' });
    await fs.writeFile(brokenFile, '{"kbApiKey": "sk-broken');
    await fs.writeJson(otherFile, { kbApiKey: 'not-a-settings-backup' });

    const codec = createSecretFieldCodec(fakeCipher(), { logger: quiet });
    const manager = new SettingsManager(settingsPath, { secretCodec: codec });
    assert.equal(await manager.scrubPlaintextBackups(backupDir), 2);

    const raw = await fs.readFile(plainFile, 'utf8');
    assert.equal(raw.includes('sk-old-backup'), false);
    const secrets = collectSecretStrings(JSON.parse(raw));
    assert.ok(secrets.length > 0 && secrets.every((value) => value.startsWith(SECRET_PREFIX)));
    assert.equal(JSON.parse(raw).userName, 'Old');
    assert.equal(await fs.pathExists(brokenFile), false);
    // Unreadable files are moved aside, never deleted.
    assert.equal(await fs.pathExists(path.join(backupDir, 'quarantine', path.basename(brokenFile))), true);
    assert.equal((await fs.readJson(otherFile)).kbApiKey, 'not-a-settings-backup');

    // Nothing left to do on a second pass; without a cipher nothing is touched.
    assert.equal(await manager.scrubPlaintextBackups(backupDir), 0);
    assert.equal(await new SettingsManager(settingsPath).scrubPlaintextBackups(backupDir), 0);

    // startAutoBackup runs the clean-up once at start.
    await fs.writeJson(plainFile, { ...DEFAULT_SETTINGS, kbApiKey: 'sk-again' });
    manager.startAutoBackup(path.dirname(settingsPath));
    t.after(() => manager.dispose());
    assert.equal(await manager.backupScrub, 1);
    assert.equal((await fs.readFile(plainFile, 'utf8')).includes('sk-again'), false);
});
