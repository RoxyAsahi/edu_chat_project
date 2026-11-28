#!/usr/bin/env node
/**
 * Ensures compiled preload bundles (src/preloads/runtime/*.bundle.js) are up-to-date
 * whenever any preload source under src/preloads/ changes.
 */
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const repoRoot = path.resolve(__dirname, '..');
const preloadsDir = path.join(repoRoot, 'src', 'preloads');
const runtimeDir = path.join(preloadsDir, 'runtime');
const buildScript = path.join(repoRoot, 'scripts', 'build-preloads.js');
const targetBundles = [
    path.join(runtimeDir, 'lite.bundle.js'),
    path.join(runtimeDir, 'viewer.bundle.js'),
    path.join(runtimeDir, 'deskpet.bundle.js'),
];

function collectSourceMtimes(dir) {
    let newest = 0;
    if (!fs.existsSync(dir)) return newest;
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
            if (entry.name === 'runtime') continue;
            newest = Math.max(newest, collectSourceMtimes(full));
        } else if (entry.isFile() && /\.(js|cjs|mjs|json)$/i.test(entry.name)) {
            newest = Math.max(newest, fs.statSync(full).mtimeMs);
        }
    }
    return newest;
}

function needsRebuild(force = false) {
    if (force) return true;
    const buildScriptMtime = fs.existsSync(buildScript) ? fs.statSync(buildScript).mtimeMs : 0;
    const newestSourceMtime = Math.max(buildScriptMtime, collectSourceMtimes(preloadsDir));
    for (const bundlePath of targetBundles) {
        if (!fs.existsSync(bundlePath)) return true;
        const bundleMtime = fs.statSync(bundlePath).mtimeMs;
        if (bundleMtime < newestSourceMtime) return true;
    }
    return false;
}

function main() {
    const force = process.argv.includes('--force');
    if (!needsRebuild(force)) {
        if (!process.argv.includes('--quiet')) {
            console.log('[ensure-preloads] Preload bundles are up to date.');
        }
        return;
    }
    console.log('[ensure-preloads] Rebuilding stale preload bundles...');
    const res = spawnSync(process.execPath, [buildScript], {
        cwd: repoRoot,
        stdio: 'inherit',
    });
    if (res.status !== 0) {
        process.exit(res.status || 1);
    }
}

if (require.main === module) {
    main();
}

module.exports = { needsRebuild };
