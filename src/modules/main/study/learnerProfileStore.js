'use strict';

const fs = require('fs-extra');
const path = require('path');

function makeId(prefix = 'prof') {
    return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function sanitizeText(value, fallback = '') {
    const normalized = typeof value === 'string' ? value.trim() : '';
    return normalized || fallback;
}

const VALID_LIST_SECTIONS = Object.freeze([
    'learningStyle',
    'currentGoals',
    'activeWeaknesses',
    'conqueredMilestones',
]);

function createEmptySection(label = '') {
    return {
        label: sanitizeText(label),
        learningStyle: [],
        currentGoals: [],
        activeWeaknesses: [],
        conqueredMilestones: [],
        customNotes: '',
        lockedCustomNotes: false,
        updatedAt: Date.now(),
    };
}

function normalizeProfileItem(item = {}, section = '') {
    if (typeof item === 'string') {
        const text = sanitizeText(item);
        if (!text) return null;
        return {
            id: makeId('item'),
            text,
            conceptTag: '',
            evidence: '',
            locked: false,
            source: 'manual',
            updatedAt: Date.now(),
        };
    }
    if (!item || typeof item !== 'object') return null;
    const text = sanitizeText(item.text || item.label || item.title);
    if (!text) return null;
    return {
        id: sanitizeText(item.id, makeId('item')),
        text,
        conceptTag: sanitizeText(item.conceptTag || item.tag),
        evidence: sanitizeText(item.evidence || item.resolutionEvidence),
        locked: item.locked === true,
        source: sanitizeText(item.source, 'manual'),
        updatedAt: Number(item.updatedAt || Date.now()),
        ...(section === 'conqueredMilestones' ? { conqueredAt: Number(item.conqueredAt || Date.now()) } : {}),
    };
}

function normalizeSection(raw = {}, fallbackLabel = '') {
    const src = raw && typeof raw === 'object' ? raw : {};
    const out = createEmptySection(sanitizeText(src.label, fallbackLabel));
    for (const key of VALID_LIST_SECTIONS) {
        const list = Array.isArray(src[key]) ? src[key] : [];
        const dedup = new Map();
        for (const item of list) {
            const norm = normalizeProfileItem(item, key);
            if (!norm) continue;
            const dedupKey = norm.text.toLowerCase();
            if (!dedup.has(dedupKey)) {
                dedup.set(dedupKey, norm);
            }
        }
        out[key] = [...dedup.values()].slice(0, 12);
    }
    out.customNotes = sanitizeText(src.customNotes);
    out.lockedCustomNotes = src.lockedCustomNotes === true;
    out.updatedAt = Number(src.updatedAt || Date.now());
    return out;
}

function createLearnerProfileStore(options = {}) {
    const dataRoot = options.dataRoot || process.cwd();
    const storeFile = path.join(dataRoot, 'StudyMemory', 'learner-profiles.json');
    let cache = null;
    let writeChain = Promise.resolve();

    async function loadState() {
        if (cache) return cache;
        const raw = await fs.readJson(storeFile).catch(() => null);
        if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
            const subjects = {};
            if (raw.subjects && typeof raw.subjects === 'object') {
                for (const [agentId, sec] of Object.entries(raw.subjects)) {
                    if (!agentId) continue;
                    subjects[agentId] = normalizeSection(sec, agentId);
                }
            }
            cache = {
                version: 1,
                global: normalizeSection(raw.global, '跨学科总览'),
                subjects,
                updatedAt: Number(raw.updatedAt || Date.now()),
            };
        } else {
            cache = {
                version: 1,
                global: createEmptySection('跨学科总览'),
                subjects: {},
                updatedAt: Date.now(),
            };
        }
        return cache;
    }

    async function persistState(state) {
        state.updatedAt = Date.now();
        cache = state;
        const nextWrite = writeChain
            .catch(() => {})
            .then(async () => {
                await fs.ensureDir(path.dirname(storeFile));
                const tmpPath = `${storeFile}.${process.pid}.${Date.now()}.tmp`;
                await fs.writeJson(tmpPath, state, { spaces: 2 });
                try {
                    await fs.move(tmpPath, storeFile, { overwrite: true });
                } catch (_err) {
                    await fs.writeJson(storeFile, state, { spaces: 2 });
                    await fs.remove(tmpPath).catch(() => {});
                }
            });
        writeChain = nextWrite;
        await nextWrite;
        return state;
    }

    async function getProfiles(optionsArg = {}) {
        const state = await loadState();
        const agentId = sanitizeText(optionsArg.agentId);
        const agentName = sanitizeText(optionsArg.agentName);
        if (agentId && !state.subjects[agentId]) {
            const emptySubject = createEmptySection(agentName || agentId);
            return {
                global: structuredClone(state.global),
                subject: emptySubject,
                subjects: structuredClone(state.subjects),
                updatedAt: state.updatedAt,
            };
        }
        return {
            global: structuredClone(state.global),
            subject: agentId ? structuredClone(state.subjects[agentId]) : null,
            subjects: structuredClone(state.subjects),
            updatedAt: state.updatedAt,
        };
    }

    /**
     * Save full section edits from the user UI (source='manual', allowed to touch locked items).
     */
    async function saveProfileSection({ scope = 'global', agentId = '', agentName = '', sectionData = {} } = {}) {
        const state = await loadState();
        const targetKey = scope === 'subject' && sanitizeText(agentId) ? sanitizeText(agentId) : 'global';
        const fallbackLabel = targetKey === 'global' ? '跨学科总览' : sanitizeText(agentName || targetKey);
        const normalized = normalizeSection({
            ...sectionData,
            label: sanitizeText(sectionData.label, fallbackLabel),
            updatedAt: Date.now(),
        }, fallbackLabel);

        if (targetKey === 'global') {
            state.global = normalized;
        } else {
            state.subjects[targetKey] = normalized;
        }
        await persistState(state);
        return structuredClone(normalized);
    }

    /**
     * Incremental patch used by both AI tools (`study_profile_patch`) and manual quick actions.
     * Respects `locked: true` whenever `source !== 'manual'`.
     */
    async function patchProfile(patch = {}) {
        const state = await loadState();
        const scope = patch.scope === 'subject' && sanitizeText(patch.agentId) ? 'subject' : 'global';
        const agentId = sanitizeText(patch.agentId);
        const agentName = sanitizeText(patch.agentName || agentId);
        const section = sanitizeText(patch.section);
        const op = sanitizeText(patch.op, 'add').toLowerCase(); // 'add' | 'remove' | 'toggle_lock' | 'promote_milestone' | 'set_notes'
        const source = sanitizeText(patch.source, 'ai');
        const isManual = source === 'manual';

        const target = scope === 'global'
            ? state.global
            : (state.subjects[agentId] || (state.subjects[agentId] = createEmptySection(agentName)));

        if (op === 'set_notes') {
            if (target.lockedCustomNotes && !isManual) {
                return { applied: false, blockedByLock: true, reason: 'customNotes is locked by learner', profile: structuredClone(target) };
            }
            target.customNotes = sanitizeText(patch.text ?? patch.customNotes);
            if (isManual && typeof patch.locked === 'boolean') {
                target.lockedCustomNotes = patch.locked;
            }
            target.updatedAt = Date.now();
            await persistState(state);
            return { applied: true, blockedByLock: false, profile: structuredClone(target) };
        }

        if (op === 'promote_milestone') {
            const text = sanitizeText(patch.text || patch.item?.text);
            const evidence = sanitizeText(patch.evidence || patch.item?.evidence);
            const itemId = sanitizeText(patch.itemId || patch.item?.id);
            if (!text && !itemId) {
                return { applied: false, reason: 'Missing milestone text or itemId', profile: structuredClone(target) };
            }
            const idx = target.activeWeaknesses.findIndex((w) => (
                (itemId && w.id === itemId)
                || (text && w.text.toLowerCase() === text.toLowerCase())
            ));
            let milestoneText = text;
            if (idx >= 0) {
                const existing = target.activeWeaknesses[idx];
                if (existing.locked && !isManual) {
                    return { applied: false, blockedByLock: true, reason: 'Target weakness item is locked by learner', profile: structuredClone(target) };
                }
                milestoneText = milestoneText || existing.text;
                target.activeWeaknesses.splice(idx, 1);
            }
            const already = target.conqueredMilestones.some((m) => m.text.toLowerCase() === milestoneText.toLowerCase());
            if (!already && milestoneText) {
                target.conqueredMilestones.unshift(normalizeProfileItem({
                    text: milestoneText,
                    conceptTag: sanitizeText(patch.conceptTag || patch.item?.conceptTag),
                    evidence,
                    source,
                    conqueredAt: Date.now(),
                }, 'conqueredMilestones'));
                target.conqueredMilestones = target.conqueredMilestones.slice(0, 12);
            }
            target.updatedAt = Date.now();
            await persistState(state);
            return { applied: true, blockedByLock: false, profile: structuredClone(target) };
        }

        if (!VALID_LIST_SECTIONS.includes(section)) {
            return { applied: false, reason: `Unknown profile section: ${section}`, profile: structuredClone(target) };
        }

        const list = target[section];
        const itemId = sanitizeText(patch.itemId || patch.item?.id);
        const itemText = sanitizeText(patch.text || patch.item?.text);

        if (op === 'toggle_lock') {
            const found = list.find((entry) => entry.id === itemId || (itemText && entry.text.toLowerCase() === itemText.toLowerCase()));
            if (!found) {
                return { applied: false, reason: 'Item not found', profile: structuredClone(target) };
            }
            found.locked = typeof patch.locked === 'boolean' ? patch.locked : !found.locked;
            found.updatedAt = Date.now();
            target.updatedAt = Date.now();
            await persistState(state);
            return { applied: true, blockedByLock: false, item: structuredClone(found), profile: structuredClone(target) };
        }

        if (op === 'remove') {
            const idx = list.findIndex((entry) => entry.id === itemId || (itemText && entry.text.toLowerCase() === itemText.toLowerCase()));
            if (idx === -1) {
                return { applied: false, reason: 'Item not found', profile: structuredClone(target) };
            }
            if (list[idx].locked && !isManual) {
                return { applied: false, blockedByLock: true, reason: 'Item is locked by learner', profile: structuredClone(target) };
            }
            list.splice(idx, 1);
            target.updatedAt = Date.now();
            await persistState(state);
            return { applied: true, blockedByLock: false, profile: structuredClone(target) };
        }

        // Default: add or update
        if (!itemText) {
            return { applied: false, reason: 'Profile item text is required', profile: structuredClone(target) };
        }

        const existingIdx = list.findIndex((entry) => (
            (itemId && entry.id === itemId)
            || entry.text.toLowerCase() === itemText.toLowerCase()
        ));

        if (existingIdx >= 0) {
            if (list[existingIdx].locked && !isManual) {
                return { applied: false, blockedByLock: true, reason: 'Item is locked by learner', profile: structuredClone(target) };
            }
            list[existingIdx] = {
                ...list[existingIdx],
                text: itemText,
                conceptTag: sanitizeText(patch.conceptTag || patch.item?.conceptTag, list[existingIdx].conceptTag),
                evidence: sanitizeText(patch.evidence || patch.item?.evidence, list[existingIdx].evidence),
                ...(isManual && typeof patch.locked === 'boolean' ? { locked: patch.locked } : {}),
                source,
                updatedAt: Date.now(),
            };
        } else {
            const created = normalizeProfileItem({
                text: itemText,
                conceptTag: sanitizeText(patch.conceptTag || patch.item?.conceptTag),
                evidence: sanitizeText(patch.evidence || patch.item?.evidence),
                locked: isManual && patch.locked === true,
                source,
            }, section);
            list.unshift(created);
            if (list.length > 12) {
                list.length = 12;
            }
        }

        target.updatedAt = Date.now();
        await persistState(state);
        return { applied: true, blockedByLock: false, profile: structuredClone(target) };
    }

    /**
     * Render compact, stable Core Learner Profile block (~300-450 tokens) for static System Prompt area.
     */
    async function renderProfilePromptBlock(optionsArg = {}) {
        const state = await loadState();
        const agentId = sanitizeText(optionsArg.agentId);
        const agentName = sanitizeText(optionsArg.agentName);
        const maxChars = Math.max(320, Number(optionsArg.maxChars || 1200));

        const g = state.global;
        const s = agentId && state.subjects[agentId] ? state.subjects[agentId] : null;

        const formatList = (items = [], limit = 4) => items
            .slice(0, limit)
            .map((item) => item.text)
            .filter(Boolean)
            .join('；');

        const lines = [];
        const styleText = formatList([...(s?.learningStyle || []), ...(g.learningStyle || [])], 4);
        const goalText = formatList([...(s?.currentGoals || []), ...(g.currentGoals || [])], 3);
        const weakText = formatList([...(s?.activeWeaknesses || []), ...(g.activeWeaknesses || [])], 5);
        const milestoneText = formatList([...(s?.conqueredMilestones || []), ...(g.conqueredMilestones || [])], 4);
        const notesText = [s?.customNotes, g.customNotes].filter(Boolean).join(' / ');

        if (!styleText && !goalText && !weakText && !milestoneText && !notesText) {
            return '';
        }

        lines.push(`【学习者常驻核心画像 · CoreLearnerProfile${agentName ? ` (${agentName})` : ''}】`);
        if (styleText) lines.push(`- 讲解与学习偏好：${styleText}`);
        if (goalText) lines.push(`- 当前学习目标：${goalText}`);
        if (weakText) lines.push(`- 活跃待攻关薄弱点：${weakText}`);
        if (milestoneText) lines.push(`- 近期已攻克里程碑（正向肯定，勿再当弱项重复指责）：${milestoneText}`);
        if (notesText) lines.push(`- 补充备注：${notesText}`);

        const joined = lines.join('\n');
        return joined.length > maxChars ? `${joined.slice(0, maxChars - 1)}…` : joined;
    }

    return {
        storeFile,
        getProfiles,
        saveProfileSection,
        patchProfile,
        renderProfilePromptBlock,
    };
}

module.exports = {
    VALID_LIST_SECTIONS,
    createLearnerProfileStore,
};
