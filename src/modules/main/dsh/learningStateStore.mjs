// Safe loading, rolling backups and version migration for learning-state.json.
//
// A file that exists but cannot be read as a learning state is never treated
// as "no data": it is copied aside as learning-state.corrupt-<time>.json and
// the newest good rolling backup is restored instead. Read errors other than
// "file not found" are thrown, so a locked or unreadable file is not replaced
// by an empty state on the next save.

import fs from 'node:fs/promises';
import path from 'node:path';

export const LEARNING_STATE_VERSION = 4;
export const MAX_STATE_BACKUPS = 7;
export const STATE_BACKUP_INTERVAL_MS = 6 * 60 * 60 * 1000;
const BACKUP_PREFIX = 'learning-state-';
const BACKUP_RE = /^learning-state-(\d{8}-\d{6})(?:-\d+)?\.json$/;
const SEED_TELEMETRY_TYPES = new Set(['runtime.boot', 'state.recovered']);

let stampNonce = 0;

function stamp(now = Date.now()) {
    const d = new Date(now);
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

function localDayKey(ts) {
    const d = new Date(ts);
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${d.getFullYear()}-${m}-${day}`;
}

export function isLearningStateShape(value) {
    return Boolean(value) && typeof value === 'object' && !Array.isArray(value) && Array.isArray(value.cards);
}

/**
 * @returns {Promise<{status: 'missing'} | {status: 'ok', data: object} | {status: 'corrupt', reason: string}>}
 */
// Antivirus scans and cloud-sync clients briefly lock files on Windows.
export const LOCKED_RETRY_DELAYS_MS = Object.freeze([200, 800, 2000]);
const LOCKED_CODES = new Set(['EBUSY', 'EPERM', 'EACCES']);

export async function readLearningStateFile(filePath, options = {}) {
    const readFile = options.readFile || ((p) => fs.readFile(p, 'utf8'));
    const delays = Array.isArray(options.retryDelaysMs) ? options.retryDelaysMs : LOCKED_RETRY_DELAYS_MS;
    const wait = options.wait || ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
    let raw;
    for (let attempt = 0; ; attempt += 1) {
        try {
            raw = await readFile(filePath);
            break;
        } catch (error) {
            if (error?.code === 'ENOENT') return { status: 'missing' };
            if (!LOCKED_CODES.has(error?.code)) throw error;
            if (attempt >= delays.length) {
                const locked = new Error('学习记录被其他程序占用（可能是杀毒软件或网盘同步），暂时打不开。请稍等片刻再试，或关闭占用它的程序后重启。');
                locked.code = error.code;
                locked.cause = error;
                throw locked;
            }
            await wait(delays[attempt]);
        }
    }
    if (!raw.trim()) return { status: 'corrupt', reason: '文件是空的' };
    let data;
    try {
        data = JSON.parse(raw.replace(/^﻿/, ''));
    } catch (error) {
        return { status: 'corrupt', reason: `JSON 解析失败：${error.message}` };
    }
    if (!isLearningStateShape(data)) return { status: 'corrupt', reason: '内容不是学习状态（缺少 cards 列表）' };
    return { status: 'ok', data };
}

/** Copies a damaged file next to it without touching the original. Returns the copy's path. */
export async function preserveCorruptFile(filePath, now = Date.now()) {
    const dir = path.dirname(filePath);
    const base = path.basename(filePath, '.json');
    stampNonce += 1;
    const target = path.join(dir, `${base}.corrupt-${stamp(now)}-${stampNonce}.json`);
    await fs.copyFile(filePath, target);
    return target;
}

export async function listStateBackups(backupDir) {
    let names;
    try {
        names = await fs.readdir(backupDir);
    } catch (error) {
        if (error?.code === 'ENOENT') return [];
        throw error;
    }
    return names
        .filter((name) => BACKUP_RE.test(name))
        .sort()
        .reverse()
        .map((name) => path.join(backupDir, name));
}

const REVIEW_LOG_BACKUP_PREFIX = 'review-log-';
const REVIEW_LOG_BACKUP_RE = /^review-log-(\d{8}-\d{6})(?:-\d+)?\.jsonl$/;

export async function listReviewLogBackups(backupDir) {
    let names;
    try {
        names = await fs.readdir(backupDir);
    } catch (error) {
        if (error?.code === 'ENOENT') return [];
        throw error;
    }
    return names
        .filter((name) => REVIEW_LOG_BACKUP_RE.test(name))
        .sort()
        .reverse()
        .map((name) => path.join(backupDir, name));
}

/** Copies the review log next to the state backups; keeps the newest `keep`. */
export async function rotateReviewLogBackup(logFile, backupDir, { now = Date.now(), keep = MAX_STATE_BACKUPS } = {}) {
    try {
        await fs.access(logFile);
    } catch (_error) {
        return null;
    }
    await fs.mkdir(backupDir, { recursive: true });
    stampNonce += 1;
    const target = path.join(backupDir, `${REVIEW_LOG_BACKUP_PREFIX}${stamp(now)}-${stampNonce}.jsonl`);
    await fs.copyFile(logFile, target);
    const all = await listReviewLogBackups(backupDir);
    for (const old of all.slice(keep)) {
        await fs.unlink(old).catch(() => {});
    }
    return target;
}

export async function latestBackupTime(backupDir) {
    const [newest] = await listStateBackups(backupDir);
    if (!newest) return 0;
    try {
        return (await fs.stat(newest)).mtimeMs;
    } catch (_error) {
        return 0;
    }
}

/**
 * Copies the current (last good) state file into backupDir and keeps only
 * the newest `keep` backups. Does nothing when the file does not exist yet.
 */
export async function rotateStateBackup(filePath, backupDir, { now = Date.now(), keep = MAX_STATE_BACKUPS } = {}) {
    const current = await readLearningStateFile(filePath);
    if (current.status !== 'ok') return null;
    await fs.mkdir(backupDir, { recursive: true });
    stampNonce += 1;
    const target = path.join(backupDir, `${BACKUP_PREFIX}${stamp(now)}-${stampNonce}.json`);
    await fs.copyFile(filePath, target);
    const all = await listStateBackups(backupDir);
    for (const old of all.slice(keep)) {
        await fs.unlink(old).catch(() => {});
    }
    return target;
}

/** Newest backup that still reads as a learning state, or null. */
export async function restoreFromBackups(backupDir) {
    for (const file of await listStateBackups(backupDir)) {
        const read = await readLearningStateFile(file).catch(() => null);
        if (read?.status === 'ok') return { data: read.data, file };
    }
    return null;
}

/**
 * Brings an older learning state up to LEARNING_STATE_VERSION in place.
 * Returns true when something changed. A newer version is left untouched.
 *
 * v2 -> v3: studyDays did not exist (the old streak was a fixed number), so
 * the study days are rebuilt from the learner's own review times and
 * telemetry. Demo cards and boot events do not count.
 * v3 -> v4: closed-book self-tests and focus sessions get their own lists.
 */
export function migrateLearningState(state) {
    const version = Number(state.version) || 1;
    if (version >= LEARNING_STATE_VERSION) return false;

    if (!Array.isArray(state.concepts)) state.concepts = [];
    if (!Array.isArray(state.telemetryLog)) state.telemetryLog = [];
    if (!state.questProgress || typeof state.questProgress !== 'object') state.questProgress = {};
    if (!Number.isFinite(Number(state.xp))) state.xp = 0;
    if (!Number.isFinite(Number(state.combo))) state.combo = 0;
    if (!Array.isArray(state.selfTests)) state.selfTests = [];
    if (!Array.isArray(state.focusSessions)) state.focusSessions = [];

    if (!Array.isArray(state.studyDays) || state.studyDays.length === 0) {
        const days = new Set();
        for (const card of state.cards) {
            const isDemo = card?.demo === true || String(card?.id || '').startsWith('seed_fsrs_');
            const ts = Number(card?.lastReviewAt);
            if (!isDemo && ts > 0) days.add(localDayKey(ts));
        }
        for (const event of state.telemetryLog) {
            const ts = Number(event?.ts);
            if (ts > 0 && !SEED_TELEMETRY_TYPES.has(event?.type) && !String(event?.id || '').startsWith('evt-seed')) {
                days.add(localDayKey(ts));
            }
        }
        state.studyDays = [...days].sort();
    }
    state.version = LEARNING_STATE_VERSION;
    return true;
}
