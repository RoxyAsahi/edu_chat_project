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
    'interactionRules',
    'learningStyle',
    'currentGoals',
    'activeWeaknesses',
    'conqueredMilestones',
]);

const RULE_CHAR_BUDGET_MAX = 1500;
const MAX_PROFILE_SNAPSHOTS = 10;

function createEmptySection(label = '') {
    return {
        label: sanitizeText(label),
        interactionRules: [],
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
            const rawHistory = Array.isArray(raw.history) ? raw.history.slice(0, MAX_PROFILE_SNAPSHOTS) : [];
            cache = {
                version: Number(raw.version || 1),
                global: normalizeSection(raw.global, '跨学科总览'),
                subjects,
                history: rawHistory,
                updatedAt: Number(raw.updatedAt || Date.now()),
            };
        } else {
            cache = {
                version: 1,
                global: createEmptySection('跨学科总览'),
                subjects: {},
                history: [],
                updatedAt: Date.now(),
            };
        }
        return cache;
    }

    function countSectionStats(globalSec, subjectsMap = {}) {
        const allSecs = [globalSec, ...Object.values(subjectsMap || {})].filter(Boolean);
        let ruleCount = 0;
        let weakCount = 0;
        let goalCount = 0;
        let ruleChars = 0;
        for (const sec of allSecs) {
            const rules = Array.isArray(sec.interactionRules) ? sec.interactionRules : [];
            ruleCount += rules.length;
            ruleChars += rules.reduce((sum, r) => sum + String(r?.text || '').length, 0);
            weakCount += (sec.activeWeaknesses || []).length;
            goalCount += (sec.currentGoals || []).length;
        }
        return { ruleCount, weakCount, goalCount, ruleChars };
    }

    function pushHistorySnapshot(state, summary = '画像变更前快照') {
        const stats = countSectionStats(state.global, state.subjects);
        const snapVersion = Number(state.version || 1);
        const entry = {
            version: snapVersion,
            savedAt: Date.now(),
            summary: sanitizeText(summary, '画像快照'),
            ruleCount: stats.ruleCount,
            weakCount: stats.weakCount,
            goalCount: stats.goalCount,
            global: structuredClone(state.global),
            subjects: structuredClone(state.subjects),
        };
        const existing = Array.isArray(state.history) ? state.history : [];
        state.history = [entry, ...existing].slice(0, MAX_PROFILE_SNAPSHOTS);
        state.version = snapVersion + 1;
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
        const promptPreview = await renderProfilePromptBlock({ agentId, agentName });
        const stats = countSectionStats(state.global, state.subjects);
        const historyMeta = (Array.isArray(state.history) ? state.history : []).map((h) => ({
            version: h.version,
            savedAt: h.savedAt,
            summary: h.summary || '历史快照',
            ruleCount: Number(h.ruleCount || 0),
            weakCount: Number(h.weakCount || 0),
            goalCount: Number(h.goalCount || 0),
        }));
        const baseMeta = {
            version: Number(state.version || 1),
            promptPreview,
            history: historyMeta,
            ruleCharBudget: { used: stats.ruleChars, max: RULE_CHAR_BUDGET_MAX },
            updatedAt: state.updatedAt,
        };
        if (agentId && !state.subjects[agentId]) {
            const emptySubject = createEmptySection(agentName || agentId);
            return {
                global: structuredClone(state.global),
                subject: emptySubject,
                subjects: structuredClone(state.subjects),
                ...baseMeta,
            };
        }
        return {
            global: structuredClone(state.global),
            subject: agentId ? structuredClone(state.subjects[agentId]) : null,
            subjects: structuredClone(state.subjects),
            ...baseMeta,
        };
    }

    /**
     * Save full section edits from the user UI (source='manual', allowed to touch locked items).
     */
    async function saveProfileSection({ scope = 'global', agentId = '', agentName = '', sectionData = {} } = {}) {
        const state = await loadState();
        pushHistorySnapshot(state, `保存${scope === 'subject' ? (agentName || '学科') : '全局'}档案`);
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
        const op = sanitizeText(patch.op, 'add').toLowerCase(); // 'add' | 'remove' | 'toggle_lock' | 'promote_milestone' | 'set_notes' | 'rollback_snapshot'
        const source = sanitizeText(patch.source, 'ai');
        const isManual = source === 'manual';

        if (op === 'rollback_snapshot') {
            const targetVer = Number(patch.version);
            const snap = (Array.isArray(state.history) ? state.history : []).find((h) => Number(h.version) === targetVer);
            if (!snap) {
                return { applied: false, reason: `Snapshot v${patch.version} not found` };
            }
            pushHistorySnapshot(state, `回滚至 v${targetVer} 前自动备份`);
            state.global = normalizeSection(snap.global, '跨学科总览');
            const nextSubjects = {};
            for (const [k, v] of Object.entries(snap.subjects || {})) {
                nextSubjects[k] = normalizeSection(v, k);
            }
            state.subjects = nextSubjects;
            await persistState(state);
            return { applied: true, rolledBackTo: targetVer, version: state.version };
        }

        const target = scope === 'global'
            ? state.global
            : (state.subjects[agentId] || (state.subjects[agentId] = createEmptySection(agentName)));

        if (op === 'set_notes') {
            if (target.lockedCustomNotes && !isManual) {
                return { applied: false, blockedByLock: true, reason: 'customNotes is locked by learner', profile: structuredClone(target) };
            }
            pushHistorySnapshot(state, '更新学情补充备注');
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
            }
            pushHistorySnapshot(state, '易错点晋升已掌握里程碑');
            if (idx >= 0) {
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
            const removed = structuredClone(list[idx]);
            pushHistorySnapshot(state, `移除${section === 'interactionRules' ? '互动硬规则' : '画像条目'}`);
            list.splice(idx, 1);
            target.updatedAt = Date.now();
            await persistState(state);
            return { applied: true, blockedByLock: false, removedItem: removed, profile: structuredClone(target) };
        }

        // Default: add or update
        if (!itemText) {
            return { applied: false, reason: 'Profile item text is required', profile: structuredClone(target) };
        }

        const existingIdx = list.findIndex((entry) => (
            (itemId && entry.id === itemId)
            || entry.text.toLowerCase() === itemText.toLowerCase()
        ));

        if (existingIdx >= 0 && list[existingIdx].locked && !isManual) {
            return { applied: false, blockedByLock: true, reason: 'Item is locked by learner', profile: structuredClone(target) };
        }

        pushHistorySnapshot(state, `更新${section === 'interactionRules' ? '互动硬规则' : '学情画像'}`);

        if (existingIdx >= 0) {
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
        const maxChars = Math.max(420, Number(optionsArg.maxChars || 1600));

        const g = state.global;
        const s = agentId && state.subjects[agentId] ? state.subjects[agentId] : null;

        const formatList = (items = [], limit = 4) => items
            .slice(0, limit)
            .map((item) => item.text)
            .filter(Boolean)
            .join('；');

        // Turn-1 Hard Interaction Rules (locked/mustFollow prioritized first so they survive truncation)
        const combinedRules = [...(s?.interactionRules || []), ...(g.interactionRules || [])]
            .sort((a, b) => Number(Boolean(b?.locked)) - Number(Boolean(a?.locked)));
        const ruleLines = [];
        let ruleChars = 0;
        for (const r of combinedRules) {
            const txt = sanitizeText(r?.text);
            if (!txt) continue;
            if (ruleChars + txt.length > RULE_CHAR_BUDGET_MAX && ruleLines.length > 0) break;
            ruleChars += txt.length;
            ruleLines.push(`- ${r.locked ? '[必遵] ' : ''}${txt}`);
        }

        const styleText = formatList([...(s?.learningStyle || []), ...(g.learningStyle || [])], 4);
        const goalText = formatList([...(s?.currentGoals || []), ...(g.currentGoals || [])], 3);
        const weakText = formatList([...(s?.activeWeaknesses || []), ...(g.activeWeaknesses || [])], 5);
        const milestoneText = formatList([...(s?.conqueredMilestones || []), ...(g.conqueredMilestones || [])], 4);
        const notesText = [s?.customNotes, g.customNotes].filter(Boolean).join(' / ');

        if (ruleLines.length === 0 && !styleText && !goalText && !weakText && !milestoneText && !notesText) {
            return '';
        }

        const lines = [];
        if (ruleLines.length > 0) {
            lines.push(`【互动硬规则 · 首轮 100% 强制遵循${agentName ? ` (${agentName})` : ''}】`);
            lines.push(...ruleLines);
        }
        if (styleText || goalText || weakText || milestoneText || notesText) {
            lines.push(`【学习者常驻核心画像${agentName ? ` (${agentName})` : ''}】`);
            if (styleText) lines.push(`- 讲解与学习偏好：${styleText}`);
            if (goalText) lines.push(`- 当前学习目标：${goalText}`);
            if (weakText) lines.push(`- 活跃待攻关薄弱点：${weakText}`);
            if (milestoneText) lines.push(`- 近期已攻克里程碑（正向肯定，勿再当弱项重复指责）：${milestoneText}`);
            if (notesText) lines.push(`- 补充备注：${notesText}`);
        }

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
