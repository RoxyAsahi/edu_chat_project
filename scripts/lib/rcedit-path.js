const fs = require('fs');
const os = require('os');
const path = require('path');

/**
 * Finds rcedit.exe for the Windows afterPack hook. rcedit is not a direct
 * dependency: it arrives with electron-builder (electron-winstaller's vendor
 * folder, or the winCodeSign cache it downloads), so look in every place it
 * can be and say plainly where we looked when it is missing.
 *
 * resolveRceditPath({ projectDir, env, exists, readdir }) -> { path, searched }
 */
function electronBuilderCacheDir(env) {
    if (env.ELECTRON_BUILDER_CACHE) return env.ELECTRON_BUILDER_CACHE;
    const localAppData = env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
    return path.join(localAppData, 'electron-builder', 'Cache');
}

function resolveRceditPath({
    projectDir,
    env = process.env,
    exists = (file) => fs.existsSync(file),
    readdir = (dir) => fs.readdirSync(dir),
} = {}) {
    const candidates = [];
    if (env.UNISTUDY_RCEDIT) candidates.push(env.UNISTUDY_RCEDIT);
    candidates.push(
        path.join(projectDir, 'node_modules', 'electron-winstaller', 'vendor', 'rcedit.exe'),
        path.join(projectDir, 'node_modules', 'rcedit', 'bin', 'rcedit-x64.exe'),
    );
    const winCodeSign = path.join(electronBuilderCacheDir(env), 'winCodeSign');
    let cacheEntries = [];
    try {
        cacheEntries = exists(winCodeSign) ? readdir(winCodeSign) : [];
    } catch (_error) {
        cacheEntries = [];
    }
    for (const entry of [...cacheEntries].sort().reverse()) {
        if (entry.endsWith('.7z')) continue;
        candidates.push(path.join(winCodeSign, entry, 'rcedit-x64.exe'));
    }
    const found = candidates.find((file) => exists(file)) || '';
    return { path: found, searched: candidates };
}

function describeMissingRcedit(searched) {
    return [
        'rcedit.exe was not found, so the Windows icon and version info cannot be written.',
        'Looked in:',
        ...searched.map((file) => `  - ${file}`),
        'Fix: run "npm install" again, or set UNISTUDY_RCEDIT to the full path of rcedit-x64.exe.',
    ].join('\n');
}

module.exports = {
    resolveRceditPath,
    describeMissingRcedit,
};
