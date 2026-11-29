'use strict';

// Built-in & custom outfit discovery, custom protocol resolution (`unistudy-deskpet://`),
// and user image/spritesheet import for UniStudy DeskPet.

const fs = require('fs-extra');
const path = require('path');

const DESKPET_SCHEME = 'unistudy-deskpet';
const DESKPET_HOST = 'pet';

const EMOTION_KEYS = Object.freeze([
    'neutral', 'calm', 'happy', 'excited', 'shy', 'affectionate',
    'curious', 'surprised', 'concerned', 'sad', 'tired', 'angry',
    'thinking', 'tool', 'error', 'talk',
]);

const IMAGE_EXTS = new Set(['.png', '.webp', '.jpg', '.jpeg', '.gif']);

const MIME_BY_EXT = Object.freeze({
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.mjs': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.png': 'image/png',
    '.webp': 'image/webp',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.gif': 'image/gif',
    '.svg': 'image/svg+xml',
    '.woff2': 'font/woff2',
});

// Sprite outfits that were removed; a saved choice moves to the Unico sprite.
const RETIRED_OUTFIT_IDS = Object.freeze({
    'builtin:codex-keqing': 'builtin:codex-unico',
    'builtin:codex-rana': 'builtin:codex-unico',
});

function sanitizeOutfitSlug(name) {
    const cleaned = String(name || '')
        .trim()
        .replace(/[^a-zA-Z0-9\u4e00-\u9fa5_-]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 48);
    return cleaned || `custom-${Date.now()}`;
}

function isPathInside(parentDir, targetPath) {
    const rel = path.relative(path.resolve(parentDir), path.resolve(targetPath));
    return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
}

function petUrl(routePath) {
    const segments = String(routePath || '')
        .replace(/^\/+/, '')
        .split('/')
        .filter(Boolean)
        .map((seg) => encodeURIComponent(seg));
    return `${DESKPET_SCHEME}://${DESKPET_HOST}/${segments.join('/')}`;
}

async function scanPortraitDirectory(dirPath, urlPrefix) {
    if (!dirPath || !(await fs.pathExists(dirPath))) return null;
    const entries = await fs.readdir(dirPath, { withFileTypes: true }).catch(() => []);
    const images = entries
        .filter((entry) => entry.isFile() && IMAGE_EXTS.has(path.extname(entry.name).toLowerCase()))
        .map((entry) => entry.name)
        .sort();
    if (!images.length) return null;

    const portraits = {};
    let fallback = null;
    for (const filename of images) {
        const stem = path.basename(filename, path.extname(filename)).toLowerCase();
        const url = petUrl(`${urlPrefix}/${filename}`);
        if (stem === 'portrait' || stem === 'default' || stem === 'neutral') {
            portraits.neutral = url;
            if (!fallback) fallback = url;
            continue;
        }
        const prefixed = stem.startsWith('portrait.') ? stem.slice('portrait.'.length) : stem;
        if (EMOTION_KEYS.includes(prefixed)) {
            portraits[prefixed] = url;
            if (!fallback) fallback = url;
        } else if (!fallback) {
            fallback = url;
        }
    }
    if (!portraits.neutral && fallback) {
        portraits.neutral = fallback;
    }
    return Object.keys(portraits).length ? portraits : null;
}

async function readJsonSafe(filePath) {
    try {
        if (await fs.pathExists(filePath)) {
            return await fs.readJson(filePath);
        }
    } catch (_error) {
        // Ignore malformed optional metadata files.
    }
    return null;
}

async function inspectCustomOutfitDir(dirPath, slug) {
    const outfitMeta = (await readJsonSafe(path.join(dirPath, 'outfit.json'))) || {};
    const petJson = await readJsonSafe(path.join(dirPath, 'pet.json'));
    const urlPrefix = `user-outfits/${slug}`;

    // Check for Codex spritesheet first
    const entries = await fs.readdir(dirPath, { withFileTypes: true }).catch(() => []);
    const sheetEntry = entries.find((e) => e.isFile() && /^spritesheet\.(webp|png)$/i.test(e.name));
    if (sheetEntry) {
        const version = Number(petJson?.version) === 2 ? 2 : 1;
        const previewEntry = entries.find((e) => e.isFile() && /^preview\.(webp|png|jpg)$/i.test(e.name));
        return {
            id: `custom:${slug}`,
            slug,
            name: String(outfitMeta.name || petJson?.name || slug),
            description: String(outfitMeta.description || '自定义 Codex 精灵动画桌宠'),
            kind: 'sprite',
            builtin: false,
            order: Number.isFinite(outfitMeta.order) ? outfitMeta.order : 100,
            previewUrl: previewEntry ? petUrl(`${urlPrefix}/${previewEntry.name}`) : petUrl(`${urlPrefix}/${sheetEntry.name}`),
            sprite: {
                sheetUrl: petUrl(`${urlPrefix}/${sheetEntry.name}`),
                version,
            },
        };
    }

    const portraits = await scanPortraitDirectory(dirPath, urlPrefix);
    if (!portraits) return null;
    return {
        id: `custom:${slug}`,
        slug,
        name: String(outfitMeta.name || slug),
        description: String(outfitMeta.description || '自定义差分立绘桌宠'),
        kind: 'portrait',
        builtin: false,
        order: Number.isFinite(outfitMeta.order) ? outfitMeta.order : 100,
        previewUrl: portraits.neutral,
        portraits,
    };
}

function createPetAssets({ srcRoot, dataRoot }) {
    const assetsRoot = path.join(srcRoot, 'assets');
    const builtinDeskpetRoot = path.join(assetsRoot, 'deskpet');
    const rendererDeskpetRoot = path.join(srcRoot, 'modules', 'renderer', 'deskpet');
    const userOutfitsRoot = path.join(dataRoot, 'deskpet', 'outfits');

    async function listOutfits({ agentAvatarUrl = '' } = {}) {
        const outfits = [];

        // 1. Built-in VCPChat Nova Chibi (16 transparent expression portraits)
        const novaChibiDir = path.join(builtinDeskpetRoot, 'nova', 'chibi');
        const novaPortraits = await scanPortraitDirectory(novaChibiDir, 'builtin/nova/chibi');
        if (novaPortraits) {
            const meta = (await readJsonSafe(path.join(novaChibiDir, 'outfit.json'))) || {};
            outfits.push({
                id: 'builtin:nova-chibi',
                name: meta.name || 'Nova Q 版',
                description: meta.description || 'VCPChat 原生内置 Q 版差分形象（16 种情绪与状态）',
                kind: 'portrait',
                builtin: true,
                order: 1,
                badge: 'VCPChat 差分',
                previewUrl: novaPortraits.neutral,
                portraits: novaPortraits,
            });
        }

        // 2. Built-in Unico sprite animation (Codex 8x9 spritesheet layout)
        for (const [slug, fallbackName, order] of [
            ['unico', 'Unico 动画', 2],
        ]) {
            const dir = path.join(builtinDeskpetRoot, 'codex', slug);
            const sheetFile = path.join(dir, 'spritesheet.webp');
            if (await fs.pathExists(sheetFile)) {
                const meta = (await readJsonSafe(path.join(dir, 'outfit.json'))) || {};
                const petJson = (await readJsonSafe(path.join(dir, 'pet.json'))) || {};
                const hasPreview = await fs.pathExists(path.join(dir, 'preview.webp'));
                outfits.push({
                    id: `builtin:codex-${slug}`,
                    name: meta.name || petJson.name || fallbackName,
                    description: meta.description || '内置精灵动画（9 种待机/行走/工作/跳跃动作）',
                    kind: 'sprite',
                    builtin: true,
                    order,
                    badge: '精灵动画',
                    previewUrl: hasPreview
                        ? petUrl(`builtin/codex/${slug}/preview.webp`)
                        : petUrl(`builtin/codex/${slug}/spritesheet.webp`),
                    sprite: {
                        sheetUrl: petUrl(`builtin/codex/${slug}/spritesheet.webp`),
                        version: Number(petJson.version) === 2 ? 2 : 1,
                    },
                });
            }
        }

        // 3. UniStudy native Unico companion portraits (transparent cutouts)
        const unicoDir = path.join(builtinDeskpetRoot, 'unico');
        const unicoCutouts = await scanPortraitDirectory(unicoDir, 'builtin/unico');
        if (unicoCutouts) {
            const portraits = {
                ...unicoCutouts,
                thinking: unicoCutouts.neutral,
                curious: unicoCutouts.neutral,
                excited: unicoCutouts.happy || unicoCutouts.neutral,
                affectionate: unicoCutouts.happy || unicoCutouts.neutral,
                calm: unicoCutouts.tool || unicoCutouts.neutral,
            };
            outfits.push({
                id: 'builtin:unico-study',
                name: 'Unico 伴学',
                description: 'UniStudy 原生透明伴学立绘（思考 / 拍照 / 写作业差分）',
                kind: 'portrait',
                builtin: true,
                order: 4,
                badge: 'UniStudy',
                previewUrl: portraits.happy || portraits.neutral,
                portraits,
            });
        }

        // 4. Custom imported user outfits
        if (await fs.pathExists(userOutfitsRoot)) {
            const entries = await fs.readdir(userOutfitsRoot, { withFileTypes: true }).catch(() => []);
            for (const entry of entries) {
                if (!entry.isDirectory()) continue;
                const inspected = await inspectCustomOutfitDir(path.join(userOutfitsRoot, entry.name), entry.name);
                if (inspected) {
                    inspected.badge = inspected.kind === 'sprite' ? '自定义精灵' : '自定义立绘';
                    outfits.push(inspected);
                }
            }
        }

        // 5. Fallback: Current subject avatar + emotion ring
        outfits.push({
            id: 'builtin:agent-avatar',
            name: '学科头像',
            description: '显示当前学科头像与实时情绪光环（极简轻量化）',
            kind: 'avatar',
            builtin: true,
            order: 999,
            badge: '极简光环',
            previewUrl: agentAvatarUrl || petUrl('unico/default_avatar.png'),
            avatar: agentAvatarUrl || petUrl('unico/default_avatar.png'),
        });

        outfits.sort((a, b) => (a.order - b.order) || a.name.localeCompare(b.name, 'zh-CN'));
        return outfits;
    }

    function pickOutfit(outfits, requestedId) {
        if (!Array.isArray(outfits) || !outfits.length) return null;
        if (requestedId) {
            const wanted = RETIRED_OUTFIT_IDS[requestedId] || requestedId;
            const exact = outfits.find((item) => item.id === wanted);
            if (exact) return exact;
        }
        return outfits[0];
    }

    async function importOutfitFiles(filePaths = [], { name = '' } = {}) {
        const validPaths = (Array.isArray(filePaths) ? filePaths : [])
            .map((p) => (typeof p === 'string' ? path.resolve(p) : ''))
            .filter(Boolean);
        if (!validPaths.length) {
            return { success: false, error: '未选择任何形象文件。' };
        }

        await fs.ensureDir(userOutfitsRoot);
        const firstPath = validPaths[0];
        const firstStat = await fs.stat(firstPath).catch(() => null);
        if (!firstStat) {
            return { success: false, error: '所选文件或文件夹不存在。' };
        }

        const baseName = name || (firstStat.isDirectory()
            ? path.basename(firstPath)
            : path.basename(firstPath, path.extname(firstPath)));
        let slug = sanitizeOutfitSlug(baseName);
        if (await fs.pathExists(path.join(userOutfitsRoot, slug))) {
            slug = `${slug}-${Date.now().toString(36).slice(-4)}`;
        }
        const targetDir = path.join(userOutfitsRoot, slug);
        await fs.ensureDir(targetDir);

        let copied = 0;
        if (firstStat.isDirectory()) {
            const dirEntries = await fs.readdir(firstPath, { withFileTypes: true });
            for (const entry of dirEntries) {
                if (!entry.isFile()) continue;
                const ext = path.extname(entry.name).toLowerCase();
                if (IMAGE_EXTS.has(ext) || ext === '.json') {
                    await fs.copy(path.join(firstPath, entry.name), path.join(targetDir, entry.name));
                    copied += 1;
                }
            }
        } else {
            // If user picked pet.json, also copy sibling spritesheet
            for (const srcPath of validPaths) {
                const stat = await fs.stat(srcPath).catch(() => null);
                if (!stat || !stat.isFile()) continue;
                const fileName = path.basename(srcPath);
                const ext = path.extname(fileName).toLowerCase();
                if (!IMAGE_EXTS.has(ext) && fileName.toLowerCase() !== 'pet.json') continue;
                await fs.copy(srcPath, path.join(targetDir, fileName));
                copied += 1;
                if (fileName.toLowerCase() === 'pet.json') {
                    const siblingDir = path.dirname(srcPath);
                    for (const sheetName of ['spritesheet.webp', 'spritesheet.png']) {
                        const sheetSrc = path.join(siblingDir, sheetName);
                        if (await fs.pathExists(sheetSrc)) {
                            await fs.copy(sheetSrc, path.join(targetDir, sheetName));
                            copied += 1;
                            break;
                        }
                    }
                }
            }
        }

        if (copied === 0) {
            await fs.remove(targetDir).catch(() => {});
            return { success: false, error: '仅支持导入 PNG / WebP / JPG 图像或 Codex 精灵（spritesheet + pet.json）。' };
        }

        const outfitMetaPath = path.join(targetDir, 'outfit.json');
        if (!(await fs.pathExists(outfitMetaPath))) {
            await fs.writeJson(outfitMetaPath, {
                name: baseName.slice(0, 32) || slug,
                description: '本地导入的自定义桌宠形象',
            }, { spaces: 2 });
        }

        const inspected = await inspectCustomOutfitDir(targetDir, slug);
        if (!inspected) {
            await fs.remove(targetDir).catch(() => {});
            return { success: false, error: '导入的文件中未检测到可用立绘或精灵图。' };
        }
        return { success: true, outfit: inspected };
    }

    async function deleteCustomOutfit(outfitId) {
        if (typeof outfitId !== 'string' || !outfitId.startsWith('custom:')) {
            return { success: false, error: '内置形象不可删除。' };
        }
        const slug = outfitId.slice('custom:'.length);
        if (!slug || /[\\/]/.test(slug) || slug.includes('..')) {
            return { success: false, error: '非法的形象 ID。' };
        }
        const targetDir = path.join(userOutfitsRoot, slug);
        if (!isPathInside(userOutfitsRoot, targetDir)) {
            return { success: false, error: '越界路径已拦截。' };
        }
        await fs.remove(targetDir);
        return { success: true };
    }

    /**
     * Resolve `unistudy-deskpet://pet/<namespace>/...` safely to an allowlisted local file path.
     */
    function resolveProtocolFile(rawUrl) {
        let parsed;
        try {
            parsed = new URL(rawUrl);
        } catch (_error) {
            return null;
        }
        if (parsed.protocol !== `${DESKPET_SCHEME}:` || parsed.hostname !== DESKPET_HOST) {
            return null;
        }

        const segments = parsed.pathname
            .split('/')
            .filter(Boolean)
            .map((segment) => {
                try {
                    return decodeURIComponent(segment);
                } catch (_error) {
                    return '';
                }
            });
        if (segments.length < 2 || segments.some((s) => !s || s === '.' || s === '..' || s.includes('\\') || s.includes('/'))) {
            return null;
        }

        const [namespace, ...rest] = segments;
        let rootDir = null;
        if (namespace === 'app') rootDir = rendererDeskpetRoot;
        else if (namespace === 'builtin') rootDir = builtinDeskpetRoot;
        else if (namespace === 'unico') rootDir = assetsRoot;
        else if (namespace === 'user-outfits') rootDir = userOutfitsRoot;
        else if (namespace === 'avatars') rootDir = path.join(dataRoot, 'AgentAvatars');
        else return null;

        const targetPath = path.resolve(rootDir, ...rest);
        if (!isPathInside(rootDir, targetPath)) {
            return null;
        }
        const ext = path.extname(targetPath).toLowerCase();
        return {
            filePath: targetPath,
            mimeType: MIME_BY_EXT[ext] || 'application/octet-stream',
        };
    }

    function pageUrl() {
        return `${DESKPET_SCHEME}://${DESKPET_HOST}/app/deskpet.html`;
    }

    return {
        DESKPET_SCHEME,
        DESKPET_HOST,
        pageUrl,
        petUrl,
        listOutfits,
        pickOutfit,
        importOutfitFiles,
        deleteCustomOutfit,
        resolveProtocolFile,
        userOutfitsRoot,
    };
}

module.exports = {
    DESKPET_SCHEME,
    DESKPET_HOST,
    EMOTION_KEYS,
    petUrl,
    createPetAssets,
};
