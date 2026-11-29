// Learning-record backup file: what goes into it and how it is checked on the
// way back in. The zip itself is made and opened in main (utils/zipLite.js);
// this module only deals with the files inside it.
//
//   manifest.json        format, version, when, counts
//   learning-state.json  cards, concepts, self-tests, focus sessions, study days ...
//   review-log.jsonl     every rating, one per line (deleted cards already left out)
//   settings.json        exam dates and 7-day goals (restored by the renderer)

import { LEARNING_STATE_VERSION, isLearningStateShape } from './learningStateStore.mjs';
import { parseReviewLogJsonl, reviewLogToJsonl } from './reviewLog.mjs';

export const BACKUP_FORMAT = 'unistudy-learning-backup';
export const BACKUP_VERSION = 1;
export const BACKUP_FILES = Object.freeze({
    manifest: 'manifest.json',
    state: 'learning-state.json',
    reviewLog: 'review-log.jsonl',
    settings: 'settings.json',
});

function isDemoCard(card) {
    return card?.demo === true || String(card?.id || '').startsWith('seed_fsrs_');
}

/** Counts a student recognises: their own cards, ratings, study days. */
export function summarizeLearningState(state = {}, reviewLog = []) {
    const cards = Array.isArray(state?.cards) ? state.cards.filter((c) => !isDemoCard(c)) : [];
    const days = Array.isArray(state?.studyDays) ? [...state.studyDays].sort() : [];
    const log = Array.isArray(reviewLog) ? reviewLog : [];
    return {
        cards: cards.length,
        reviews: log.filter((entry) => entry && !entry.demo && !entry.deleted && !String(entry.cardId || '').startsWith('seed_fsrs_')).length,
        studyDays: days.length,
        lastStudyDay: days.length ? String(days[days.length - 1]) : '',
    };
}

function pad(n) {
    return String(n).padStart(2, '0');
}

export function backupFileName(now = Date.now()) {
    const d = new Date(now);
    return `UniStudy-学习记录-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}.zip`;
}

function pickSettings(settings = {}) {
    const s = settings && typeof settings === 'object' ? settings : {};
    const out = {};
    if (Array.isArray(s.examPlans)) out.examPlans = s.examPlans;
    if (s.weeklyGoals && typeof s.weeklyGoals === 'object' && !Array.isArray(s.weeklyGoals)) out.weeklyGoals = s.weeklyGoals;
    return out;
}

/**
 * @returns {{name: string, data: string}[]} the files for the zip
 */
export function buildLearningBackupEntries({ state, reviewLog = [], settings = {}, appVersion = '', now = Date.now() } = {}) {
    if (!isLearningStateShape(state)) throw new Error('学习记录还没准备好，稍后再试。');
    const { reviewLog: _inline, ...rest } = state;
    const log = Array.isArray(reviewLog) ? reviewLog : [];
    const manifest = {
        format: BACKUP_FORMAT,
        version: BACKUP_VERSION,
        stateVersion: Number(state.version) || LEARNING_STATE_VERSION,
        exportedAt: new Date(now).toISOString(),
        appVersion: String(appVersion || ''),
        summary: summarizeLearningState(state, log),
    };
    return [
        { name: BACKUP_FILES.manifest, data: `${JSON.stringify(manifest, null, 2)}\n` },
        { name: BACKUP_FILES.state, data: JSON.stringify(rest) },
        { name: BACKUP_FILES.reviewLog, data: reviewLogToJsonl(log) },
        { name: BACKUP_FILES.settings, data: `${JSON.stringify(pickSettings(settings), null, 2)}\n` },
    ];
}

function backupError(message) {
    const error = new Error(message);
    error.code = 'EBACKUP';
    return error;
}

function readJson(files, name, { required = true } = {}) {
    const buf = files.get(name);
    if (!buf) {
        if (required) throw backupError(`备份文件里缺少 ${name}，可能不是 UniStudy 的学习记录备份。`);
        return null;
    }
    try {
        return JSON.parse(buf.toString('utf8').replace(/^﻿/, ''));
    } catch (_error) {
        throw backupError(`备份文件里的 ${name} 读不出来，文件可能损坏了。`);
    }
}

/**
 * Checks the unpacked files of a backup.
 * @param {Map<string, Buffer>} files
 */
export function parseLearningBackup(files) {
    if (!(files instanceof Map)) throw backupError('备份文件打不开。');
    const manifest = readJson(files, BACKUP_FILES.manifest);
    if (manifest?.format !== BACKUP_FORMAT) throw backupError('这不是 UniStudy 的学习记录备份。');
    if (Number(manifest.version) > BACKUP_VERSION || Number(manifest.stateVersion) > LEARNING_STATE_VERSION) {
        throw backupError('这个备份来自更新版本的 UniStudy，请先升级再恢复。');
    }
    const state = readJson(files, BACKUP_FILES.state);
    if (!isLearningStateShape(state)) throw backupError('备份里的学习记录不完整（缺少复习卡列表）。');
    const reviewLog = parseReviewLogJsonl(files.get(BACKUP_FILES.reviewLog)?.toString('utf8') || '');
    const settings = pickSettings(readJson(files, BACKUP_FILES.settings, { required: false }) || {});
    return {
        manifest,
        state,
        reviewLog,
        settings,
        summary: summarizeLearningState(state, reviewLog),
    };
}
