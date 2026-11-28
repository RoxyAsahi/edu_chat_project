/**
 * Encrypts API keys inside settings.json at rest.
 *
 * Every string stored under a key ending in `apiKey` / `apiKeys` (chatApiKey,
 * kbApiKey, modelService.providers[].apiKeys, ...) is written as
 * `enc:v1:<base64>` using an injected cipher (Electron safeStorage in the app,
 * i.e. Windows DPAPI / macOS Keychain / libsecret). In memory and over IPC the
 * values stay plaintext, so callers of SettingsManager see no difference.
 *
 * When no cipher is available the file is written as before (and existing
 * ciphertext is left untouched rather than wiped). Values that
 * cannot be decrypted (for example a data folder copied from another user or
 * machine) read back as '' so the user is asked for the key again instead of
 * the ciphertext being sent to a provider.
 *
 * No Electron import here: the cipher is passed in by src/main/main.js.
 */

const SECRET_PREFIX = 'enc:v1:';
const SECRET_KEY_PATTERN = /apikeys?$/i;

function isSecretFieldName(key) {
    return typeof key === 'string' && SECRET_KEY_PATTERN.test(key);
}

function isEncryptedValue(value) {
    return typeof value === 'string' && value.startsWith(SECRET_PREFIX);
}

function mapSecretStrings(value, mapString) {
    if (typeof value === 'string') return mapString(value);
    if (Array.isArray(value)) return value.map((item) => mapSecretStrings(item, mapString));
    return value;
}

function walkSettings(node, onSecret) {
    if (Array.isArray(node)) {
        return node.map((item) => walkSettings(item, onSecret));
    }
    if (!node || typeof node !== 'object') {
        return node;
    }
    const out = {};
    for (const [key, value] of Object.entries(node)) {
        out[key] = isSecretFieldName(key)
            ? mapSecretStrings(value, onSecret)
            : walkSettings(value, onSecret);
    }
    return out;
}

/**
 * @param {{ isAvailable: () => boolean, encrypt: (plain: string) => Buffer, decrypt: (cipher: Buffer) => string }} cipher
 */
function createSecretFieldCodec(cipher = null, { logger = console } = {}) {
    const available = () => {
        try {
            return Boolean(cipher && typeof cipher.isAvailable === 'function' && cipher.isAvailable());
        } catch (_error) {
            return false;
        }
    };

    function encodeSettings(settings) {
        if (!available()) return settings;
        return walkSettings(settings, (plain) => {
            if (!plain || isEncryptedValue(plain)) return plain;
            try {
                return SECRET_PREFIX + Buffer.from(cipher.encrypt(plain)).toString('base64');
            } catch (error) {
                logger?.warn?.('[Settings] Could not encrypt an API key, keeping it as plain text:', error?.message || error);
                return plain;
            }
        });
    }

    function decodeSettings(settings) {
        // Cipher temporarily unavailable: leave ciphertext untouched so a later
        // write does not wipe keys that would decrypt fine next launch.
        if (!available()) return settings;
        let failures = 0;
        const decoded = walkSettings(settings, (stored) => {
            if (!isEncryptedValue(stored)) return stored;
            try {
                return cipher.decrypt(Buffer.from(stored.slice(SECRET_PREFIX.length), 'base64'));
            } catch (_error) {
                failures += 1;
                return '';
            }
        });
        if (failures > 0) {
            logger?.warn?.(`[Settings] ${failures} saved API key(s) could not be decrypted on this device; please enter them again.`);
        }
        return decoded;
    }

    function hasPlaintextSecrets(settings) {
        if (!available()) return false;
        let found = false;
        walkSettings(settings, (value) => {
            if (value && !isEncryptedValue(value)) found = true;
            return value;
        });
        return found;
    }

    return { encodeSettings, decodeSettings, hasPlaintextSecrets, isAvailable: available };
}

/** Adapter for Electron's safeStorage. */
function createSafeStorageCipher(safeStorage) {
    if (!safeStorage) return null;
    return {
        isAvailable: () => safeStorage.isEncryptionAvailable(),
        encrypt: (plain) => safeStorage.encryptString(plain),
        decrypt: (buffer) => safeStorage.decryptString(buffer),
    };
}

/** Pass-through codec used when nothing is injected (tests, scripts). */
const PLAINTEXT_CODEC = Object.freeze({
    encodeSettings: (settings) => settings,
    decodeSettings: (settings) => settings,
    hasPlaintextSecrets: () => false,
    isAvailable: () => false,
});

module.exports = {
    SECRET_PREFIX,
    PLAINTEXT_CODEC,
    createSafeStorageCipher,
    createSecretFieldCodec,
    isEncryptedValue,
    isSecretFieldName,
};
