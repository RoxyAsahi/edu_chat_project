// modules/utils/settingsManager.js
const fs = require('fs-extra');
const path = require('path');
const { EventEmitter } = require('events');
const {
    cloneDefaultSettings,
    validateSettings,
} = require('./settingsSchema');
const { PLAINTEXT_CODEC } = require('./secretFieldCodec');

function createValidationIssues(result = {}) {
    const unknownKeys = Array.isArray(result.unknownKeys)
        ? [...result.unknownKeys]
        : [];

    return {
        hasIssues: result.hasIssues === true,
        unknownKeys,
    };
}

function attachValidationIssues(settings = {}, issues = null) {
    if (!settings || typeof settings !== 'object') {
        return settings;
    }

    Object.defineProperty(settings, '__validationIssues', {
        value: issues || { hasIssues: false, unknownKeys: [] },
        enumerable: false,
        configurable: true,
        writable: true,
    });
    return settings;
}

function cloneSettingsWithIssues(settings = {}, issues = null) {
    return attachValidationIssues({ ...(settings || {}) }, issues);
}

class SettingsManager extends EventEmitter {
    constructor(settingsPath, { secretCodec = PLAINTEXT_CODEC } = {}) {
        super();
        this.settingsPath = settingsPath;
        // Encrypts API keys on disk; in memory and over IPC they stay plaintext.
        this.secretCodec = secretCodec || PLAINTEXT_CODEC;
        this.queue = [];
        this.processing = false;
        this.cache = null;
        this.cacheTimestamp = 0;
        this.cacheValidationIssues = null;
        this.lockFile = settingsPath + '.lock';
        this.cleanupTimer = null;
        this.autoBackupTimer = null;
        
        this.defaultSettings = cloneDefaultSettings();
    }

    async acquireLock(timeout = 5000) {
        const startTime = Date.now();
        while (await fs.pathExists(this.lockFile)) {
            if (Date.now() - startTime > timeout) {
                console.warn('Lock acquisition timeout, removing stale lock');
                await fs.remove(this.lockFile).catch(() => {});
                break;
            }
            await new Promise(resolve => setTimeout(resolve, 100));
        }
        await fs.writeFile(this.lockFile, `${process.pid}-${Date.now()}`);
    }

    async releaseLock() {
        await fs.remove(this.lockFile).catch(() => {});
    }

    async readSettings() {
        try {
            // Use the cache when the on-disk file has not changed.
            const stats = await fs.stat(this.settingsPath).catch(() => null);
            if (stats && this.cache && stats.mtimeMs <= this.cacheTimestamp) {
                return cloneSettingsWithIssues(this.cache, this.cacheValidationIssues);
            }

            const content = await fs.readFile(this.settingsPath, 'utf8');
            const storedSettings = JSON.parse(content.replace(/^\uFEFF/, ''));
            const settings = this.secretCodec.decodeSettings(storedSettings);
            // Migrate plaintext keys from older versions on first read.
            const needsSecretMigration = this.secretCodec.hasPlaintextSecrets(storedSettings);
            const validationResult = validateSettings(settings, this.defaultSettings);
            const { validated, hasIssues } = validationResult;
            const validationIssues = createValidationIssues(validationResult);

            if (hasIssues || needsSecretMigration) {
                const tempFile = this.settingsPath + '.tmp';
                const backupFile = this.settingsPath + '.backup';
                try {
                    await fs.writeJson(tempFile, this.secretCodec.encodeSettings(validated), { spaces: 2 });
                    if (needsSecretMigration) {
                        // Copying the old file would keep a plaintext copy in the backup.
                        await fs.writeJson(backupFile, this.secretCodec.encodeSettings(storedSettings), { spaces: 2 }).catch(() => {});
                    } else {
                        await fs.copy(this.settingsPath, backupFile, { overwrite: true }).catch(() => {});
                    }
                    await fs.move(tempFile, this.settingsPath, { overwrite: true });
                } catch (rewriteError) {
                    await fs.remove(tempFile).catch(() => {});
                    console.warn('Failed to rewrite normalized settings file:', rewriteError);
                }
            }
            
            // Refresh the in-memory cache.
            const refreshedStats = await fs.stat(this.settingsPath).catch(() => stats);
            this.cache = validated;
            this.cacheValidationIssues = validationIssues;
            this.cacheTimestamp = refreshedStats ? refreshedStats.mtimeMs : Date.now();
            
            return cloneSettingsWithIssues(validated, validationIssues);
        } catch (error) {
            if (error.code === 'ENOENT') {
                return cloneSettingsWithIssues(this.defaultSettings, {
                    hasIssues: false,
                    unknownKeys: [],
                });
            }
            
            console.error('Error reading settings, attempting recovery:', error);
            
            // Try the backup before giving up.
            const backupPath = this.settingsPath + '.backup';
            if (await fs.pathExists(backupPath)) {
                try {
                    const backupContent = await fs.readFile(backupPath, 'utf8');
                    const backupSettings = this.secretCodec.decodeSettings(JSON.parse(backupContent.replace(/^\uFEFF/, '')));
                    const backupValidation = validateSettings(backupSettings, this.defaultSettings);
                    const { validated: validatedBackup } = backupValidation;
                    const backupIssues = createValidationIssues(backupValidation);
                    
                    // Only recover from a backup that contains meaningful user state.
                    const isNonDefault = validatedBackup && (
                        (Array.isArray(validatedBackup.combinedItemOrder) && validatedBackup.combinedItemOrder.length > 0) ||
                        (validatedBackup.userName && validatedBackup.userName !== 'User') ||
                        validatedBackup.chatEndpoint
                    );

                    if (isNonDefault) {
                        console.log('Recovered settings from valid backup');
                        this.cache = validatedBackup;
                        this.cacheValidationIssues = backupIssues;
                        this.cacheTimestamp = Date.now();
                        return cloneSettingsWithIssues(validatedBackup, backupIssues);
                    } else {
                        console.warn('Backup exists but appears to be default or empty, skipping recovery to prevent overwrite');
                    }
                } catch (backupError) {
                    console.error('Backup also corrupted:', backupError);
                }
            }
            
            // Refuse to overwrite a corrupted file when no valid backup is available.
            throw new Error(`Settings file corrupted and no valid backup found: ${error.message}`);
        }
    }

    async writeSettings(settings) {
        const tempFile = this.settingsPath + '.tmp';
        const backupFile = this.settingsPath + '.backup';
        
        try {
            // Validate against the Lite schema before writing.
            const validationResult = validateSettings(settings, this.defaultSettings);
            const { validated } = validationResult;
            const validationIssues = createValidationIssues(validationResult);
            
            // Write through a temp file first.
            await fs.writeJson(tempFile, this.secretCodec.encodeSettings(validated), { spaces: 2 });
            
            // Verify the temp file before promoting it.
            const verifyContent = await fs.readFile(tempFile, 'utf8');
            JSON.parse(verifyContent);
            
            // Refresh the backup when the source file already exists.
            if (await fs.pathExists(this.settingsPath)) {
                await fs.copy(this.settingsPath, backupFile, { overwrite: true });
            }
            
            // Atomically replace the source file.
            await fs.move(tempFile, this.settingsPath, { overwrite: true });
            
            // Refresh the cache after the write succeeds.
            const newTimestamp = Date.now();
            this.cache = { ...validated };
            this.cacheValidationIssues = validationIssues;
            this.cacheTimestamp = newTimestamp;
            
            // Notify listeners after the new state is durable.
            this.emit('settings-updated', validated);
            
            return true;
        } catch (error) {
            console.error('Error writing settings:', error);
            
            // Best-effort temp file cleanup.
            await fs.remove(tempFile).catch(() => {});
            
            throw error;
        }
    }

    /**
     * The user cleared these keys on purpose: a saved key that cannot be
     * decrypted on this device is not written back for them. Only settings
     * paths that name an API key are taken.
     */
    forgetClearedSecrets(paths = []) {
        if (!Array.isArray(paths)) return 0;
        let dropped = 0;
        for (const raw of paths.slice(0, 50)) {
            const path = typeof raw === 'string' ? raw.slice(0, 300) : '';
            if (!/apikeys?$/i.test(path)) continue;
            if (this.secretCodec.forgetUndecryptable?.(path)) dropped += 1;
        }
        return dropped;
    }

    async updateSettings(updater) {
        return new Promise((resolve, reject) => {
            this.queue.push({ updater, resolve, reject });
            this.processQueue();
        });
    }

    async processQueue() {
        if (this.processing || this.queue.length === 0) {
            return;
        }

        this.processing = true;
        const { updater, resolve, reject } = this.queue.shift();

        try {
            await this.acquireLock();
            
            const currentSettings = await this.readSettings();
            let newSettings;
            if (typeof updater === 'function') {
                newSettings = await updater(currentSettings);
            } else {
                // Merge on top of the Lite defaults to keep the schema complete.
                newSettings = { ...this.defaultSettings, ...currentSettings, ...updater };
            }
            
            await this.writeSettings(newSettings);
            
            resolve({ success: true, settings: newSettings });
        } catch (error) {
            reject(error);
        } finally {
            await this.releaseLock();
            this.processing = false;
            
            // Continue draining queued updates.
            if (this.queue.length > 0) {
                setImmediate(() => this.processQueue());
            }
        }
    }

    // 定期清理过期的锁文件
    startCleanupTimer() {
        if (this.cleanupTimer) {
            return this.cleanupTimer;
        }

        this.cleanupTimer = setInterval(async () => {
            if (await fs.pathExists(this.lockFile)) {
                try {
                    const lockContent = await fs.readFile(this.lockFile, 'utf8');
                    const [pid, timestamp] = lockContent.split('-');
                    
                    // 如果锁文件超过10秒，认为是过期的
                    if (Date.now() - parseInt(timestamp) > 10000) {
                        console.log('Removing stale lock file');
                        await fs.remove(this.lockFile);
                    }
                } catch (error) {
                    console.error('Error checking lock file:', error);
                }
            }
        }, 30000); // 每30秒检查一次

        return this.cleanupTimer;
    }

    /**
     * Daily backups written before keys were encrypted still hold them in
     * plain text. Re-encode each such file; the original is replaced only
     * after the encrypted copy has been written in full. Nothing is deleted:
     * a file that cannot be parsed is moved to `backups/quarantine/` (it may
     * still be someone's only copy), and a file that fails to encrypt is left
     * as it is and tried again on the next start.
     * Returns how many files were rewritten or moved.
     */
    async scrubPlaintextBackups(backupDir) {
        if (!this.secretCodec.isAvailable()) return 0;
        let changed = 0;
        const files = await fs.readdir(backupDir).catch(() => []);
        for (const name of files) {
            if (!/^settings-.*\.json$/i.test(name)) continue;
            const file = path.join(backupDir, name);
            let stored;
            try {
                stored = JSON.parse((await fs.readFile(file, 'utf8')).replace(/^\uFEFF/, ''));
            } catch (error) {
                try {
                    const quarantineDir = path.join(backupDir, 'quarantine');
                    await fs.ensureDir(quarantineDir);
                    await fs.move(file, path.join(quarantineDir, name), { overwrite: false });
                    changed += 1;
                } catch (moveError) {
                    console.warn(`Could not move unreadable backup ${name}:`, moveError?.message || moveError);
                }
                continue;
            }
            const tempFile = `${file}.tmp`;
            try {
                if (!this.secretCodec.hasPlaintextSecrets(stored)) continue;
                const encoded = this.secretCodec.encodeSettings(stored);
                if (this.secretCodec.hasPlaintextSecrets(encoded)) throw new Error('encryption failed');
                await fs.writeJson(tempFile, encoded, { spaces: 2 });
                await fs.move(tempFile, file, { overwrite: true });
                changed += 1;
            } catch (error) {
                // Keep the original; only the half-written copy is removed.
                await fs.remove(tempFile).catch(() => {});
                console.warn(`Could not re-encrypt backup ${name}, keeping it for now:`, error?.message || error);
            }
        }
        return changed;
    }

    // 自动备份机制
    startAutoBackup(userDataDir) {
        if (this.autoBackupTimer) {
            return this.autoBackupTimer;
        }

        this.backupScrub = this.scrubPlaintextBackups(path.join(userDataDir, 'backups'))
            .catch((error) => { console.warn('Could not clean old settings backups:', error?.message || error); return 0; });

        this.autoBackupTimer = setInterval(async () => {
            try {
                if (await fs.pathExists(this.settingsPath)) {
                    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
                    const backupDir = path.join(userDataDir, 'backups');
                    await fs.ensureDir(backupDir);
                    
                    const backupPath = path.join(backupDir, `settings-${timestamp}.json`);
                    await fs.copy(this.settingsPath, backupPath);
                    
                    // 只保留最近7天的备份
                    const files = await fs.readdir(backupDir);
                    const backupFiles = files.filter(f => f.startsWith('settings-'));
                    if (backupFiles.length > 7) {
                        backupFiles.sort((a, b) => b.localeCompare(a)); // 降序，最新在前
                        for (let i = 7; i < backupFiles.length; i++) {
                            await fs.remove(path.join(backupDir, backupFiles[i]));
                        }
                    }
                }
            } catch (error) {
                console.error('Auto backup failed:', error);
            }
        }, 24 * 60 * 60 * 1000); // 每天备份一次

        return this.autoBackupTimer;
    }

    // 清理缓存
    clearCache() {
        this.cache = null;
        this.cacheTimestamp = 0;
        this.cacheValidationIssues = null;
    }

    // 强制刷新缓存
    async refreshCache() {
        this.clearCache();
        return await this.readSettings();
    }

    dispose() {
        if (this.cleanupTimer) {
            clearInterval(this.cleanupTimer);
            this.cleanupTimer = null;
        }

        if (this.autoBackupTimer) {
            clearInterval(this.autoBackupTimer);
            this.autoBackupTimer = null;
        }
    }
}
module.exports = SettingsManager;
