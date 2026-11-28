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
 * the ciphertext being sent to a provider. The codec remembers that
 * ciphertext, and a later save that still holds '' at the same place writes
 * the ciphertext back instead of wiping it (for example after a Windows
 * password reset the original account may decrypt it again). A new value
 * typed by the user replaces it as usual.
 *
 * "The same place" follows the provider, not its position: entries of a list
 * of objects with an `id` are named by that id ("providers[id=p1]"), so
 * reordering or deleting providers never moves a saved key to another one.
 * A list of keys whose length changed since it was read was edited by the
 * user, so its blank entries are treated as cleared, not restored; and
 * `forgetUndecryptable()` lets a caller drop a key the user chose to clear.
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

// A list of keys is handled as one unit: its entries have no identity of
// their own, so they are only matched while the list keeps its length.
function mapSecretListAt(value, mapString, path) {
    if (typeof value === 'string') return mapString(value, path, null);
    if (!Array.isArray(value)) return value;
    return value.map((item, index) => (typeof item === 'string'
        ? mapString(item, `${path}[${index}]`, { listPath: path, length: value.length })
        : item));
}

function elementPath(path, item, index) {
    const id = item && typeof item === 'object' && !Array.isArray(item) ? item.id : undefined;
    if ((typeof id === 'string' && id) || typeof id === 'number') return `${path}[id=${id}]`;
    return `${path}[${index}]`;
}

// onSecret(value, path, list): path names where the string sits, e.g.
// "modelService.providers[id=p1].apiKeys[1]"; list is { listPath, length }
// for an entry of a list of keys.
function walkSettings(node, onSecret, path = '') {
    if (Array.isArray(node)) {
        return node.map((item, index) => walkSettings(item, onSecret, elementPath(path, item, index)));
    }
    if (!node || typeof node !== 'object') {
        return node;
    }
    const out = {};
    for (const [key, value] of Object.entries(node)) {
        const childPath = path ? `${path}.${key}` : key;
        out[key] = isSecretFieldName(key)
            ? mapSecretListAt(value, onSecret, childPath)
            : walkSettings(value, onSecret, childPath);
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

    // Ciphertext that could not be decrypted, by settings path:
    // { cipherText, listPath, length } (listPath/length for an entry of a key list).
    const undecryptable = new Map();

    function stillUnchanged(entry, list) {
        if (!entry.listPath) return true;
        return Boolean(list) && list.listPath === entry.listPath && list.length === entry.length;
    }

    function encodeSettings(settings) {
        if (!available()) return settings;
        return walkSettings(settings, (plain, path, list) => {
            const entry = undecryptable.get(path);
            if (!plain && entry) {
                if (stillUnchanged(entry, list)) return entry.cipherText;
                // The list was edited: a blank entry now means the key was cleared.
                undecryptable.delete(path);
                return plain;
            }
            if (plain) undecryptable.delete(path);
            if (!plain || isEncryptedValue(plain)) return plain;
            try {
                return SECRET_PREFIX + Buffer.from(cipher.encrypt(plain)).toString('base64');
            } catch (error) {
                logger?.warn?.('[Settings] Could not encrypt an API key, keeping it as plain text:', error?.message || error);
                return plain;
            }
        });
    }

    /** Drops the saved ciphertext at `path` so the next save writes it as cleared. */
    function forgetUndecryptable(path) {
        return undecryptable.delete(String(path || ''));
    }

    function decodeSettings(settings) {
        // Cipher temporarily unavailable: leave ciphertext untouched so a later
        // write does not wipe keys that would decrypt fine next launch.
        if (!available()) return settings;
        let failures = 0;
        const decoded = walkSettings(settings, (stored, path, list) => {
            if (!isEncryptedValue(stored)) return stored;
            try {
                const plain = cipher.decrypt(Buffer.from(stored.slice(SECRET_PREFIX.length), 'base64'));
                undecryptable.delete(path);
                return plain;
            } catch (_error) {
                failures += 1;
                undecryptable.set(path, {
                    cipherText: stored,
                    listPath: list?.listPath || '',
                    length: list?.length ?? null,
                });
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

    /** Settings paths whose saved key must be entered again on this device. */
    function keysNeedingReentry() {
        return [...undecryptable.keys()];
    }

    return { encodeSettings, decodeSettings, hasPlaintextSecrets, keysNeedingReentry, forgetUndecryptable, isAvailable: available };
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
    keysNeedingReentry: () => [],
    forgetUndecryptable: () => false,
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
