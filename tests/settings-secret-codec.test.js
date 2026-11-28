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
