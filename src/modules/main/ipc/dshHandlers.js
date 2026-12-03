const { app, BrowserWindow, dialog, ipcMain, shell } = require('electron');
const fs = require('fs-extra');
const path = require('path');
const { ok, fail } = require('./ipcResult');
const { renderHtmlToPdf } = require('../utils/htmlToPdf');
const { createPrintRichText } = require('../utils/printRichText');
const { createZip, readZip } = require('../utils/zipLite');

// The learning-record backup holds a few JSON files; anything bigger is not ours.
const BACKUP_MAX_BYTES = 200 * 1024 * 1024;
const BACKUP_FILE_NAMES = new Set(['manifest.json', 'learning-state.json', 'review-log.jsonl', 'settings.json']);

function backupStamp(now = new Date()) {
    const p = (n) => String(n).padStart(2, '0');
    return `${now.getFullYear()}${p(now.getMonth() + 1)}${p(now.getDate())}`;
}

function describeBackupSummary(summary = {}) {
    const parts = [`${Number(summary.cards) || 0} 张复习卡`, `${Number(summary.reviews) || 0} 次作答`, `${Number(summary.studyDays) || 0} 天学习`];
    if (summary.lastStudyDay) parts.push(`最近一次 ${summary.lastStudyDay}`);
    return parts.join('，');
}

let handlersRegistered = false;
let bridgeRef = null;
let getMainWindowRef = null;

// Learning events change the learner's record (redo cards, study days), so only
// the main window may send them. Without a window getter every sender is refused.
function isMainWindowSender(event) {
    if (typeof getMainWindowRef !== 'function') return false;
    const win = getMainWindowRef();
    if (!win || (typeof win.isDestroyed === 'function' && win.isDestroyed())) return false;
    return Boolean(event?.sender) && event.sender === win.webContents;
}

function initialize(context = {}) {
    bridgeRef = context.dshBridge || null;
    getMainWindowRef = typeof context.getMainWindow === 'function' ? context.getMainWindow : null;

    if (handlersRegistered) {
        return;
    }

    const withRuntime = async (actionName, handler) => {
        try {
            if (!bridgeRef) {
                return fail('DeepSeek Harness bridge is not configured.');
            }
            const rt = await bridgeRef.ensureReady();
            if (!rt) {
                return fail('DeepSeek Harness runtime is unavailable.');
            }
            const data = await handler(rt);
            return ok(data);
        } catch (error) {
            console.error(`[Main - dshHandlers] ${actionName} failed:`, error);
            return fail(error);
        }
    };

    ipcMain.handle('dsh:get-status', async (_event, params = {}) => (
        withRuntime('dsh:get-status', (rt) => rt.getRuntimeStatus(params))
    ));

    ipcMain.handle('dsh:get-topic-quest', async (_event, params = {}) => (
        withRuntime('dsh:get-topic-quest', (rt) => rt.quest.getTopicQuest(params))
    ));

    ipcMain.handle('dsh:compile-topic-quest', async (_event, params = {}) => (
        withRuntime('dsh:compile-topic-quest', (rt) => rt.quest.compileTopicQuest(params))
    ));

    ipcMain.handle('dsh:start-quest-node', async (_event, params = {}) => (
        withRuntime('dsh:start-quest-node', (rt) => rt.quest.startQuestNode(params))
    ));

    ipcMain.handle('dsh:submit-quest-answer', async (_event, params = {}) => (
        withRuntime('dsh:submit-quest-answer', (rt) => rt.quest.submitQuestAnswer(params))
    ));

    ipcMain.handle('dsh:record-lab-telemetry', async (_event, params = {}) => (
        withRuntime('dsh:record-lab-telemetry', (rt) => rt.quest.recordLabTelemetry(params))
    ));

    ipcMain.handle('dsh:request-socratic-hint', async (_event, params = {}) => (
        withRuntime('dsh:request-socratic-hint', (rt) => rt.quest.requestSocraticHint(params))
    ));

    ipcMain.handle('dsh:get-fsrs-dashboard', async (_event, params = {}) => (
        withRuntime('dsh:get-fsrs-dashboard', (rt) => rt.memory.getFsrsDashboard(params))
    ));

    // Mistake notebook as a PDF: the page is built in main from the learner's
    // own record, printed in a hidden window, then saved where they choose.
    ipcMain.handle('dsh:export-mistake-book', async (_event, params = {}) => (
        withRuntime('dsh:export-mistake-book', async (rt) => {
            const { html, count, fileName } = await rt.memory.getMistakeBookHtml({
                subject: params?.subject || '',
                // Formulas and Markdown are rendered here; the print window runs no scripts.
                richText: createPrintRichText(),
            });
            if (!count) return { empty: true };
            const owner = getMainWindowRef?.() || undefined;
            const { canceled, filePath } = await dialog.showSaveDialog(owner, {
                title: '导出错题本',
                defaultPath: path.join(app.getPath('documents'), fileName),
                filters: [{ name: 'PDF 文件', extensions: ['pdf'] }],
            });
            if (canceled || !filePath) return { canceled: true };
            const pdf = await renderHtmlToPdf(html, { createWindow: (options) => new BrowserWindow(options) });
            await fs.writeFile(filePath, pdf);
            try {
                shell.showItemInFolder(filePath);
            } catch (_error) {
                // Showing the folder is a convenience only.
            }
            return { path: filePath, count };
        })
    ));

    // Privacy-preserving 1-page Parent & Teacher Study Brief (PDF or Markdown; zero chat logs).
    ipcMain.handle('dsh:export-study-brief', async (event, params = {}) => {
        if (!isMainWindowSender(event)) return fail('只有主窗口可以导出家校学情简报。');
        return withRuntime('dsh:export-study-brief', async (rt) => {
            const payload = await rt.memory.getStudyBrief({
                subject: params?.subject || '',
                studentName: params?.studentName || '',
            });
            const owner = getMainWindowRef?.() || undefined;
            const { canceled, filePath } = await dialog.showSaveDialog(owner, {
                title: '导出家校学情简报（脱敏无聊天记录）',
                defaultPath: path.join(app.getPath('documents'), payload.pdfFileName),
                filters: [
                    { name: 'PDF 简报（推荐打印/分享）', extensions: ['pdf'] },
                    { name: 'Markdown 简报 (.md)', extensions: ['md'] },
                ],
            });
            if (canceled || !filePath) return { canceled: true };
            if (String(filePath).toLowerCase().endsWith('.md')) {
                await fs.writeFile(filePath, payload.markdown, 'utf8');
            } else {
                const pdf = await renderHtmlToPdf(payload.html, { createWindow: (options) => new BrowserWindow(options) });
                await fs.writeFile(filePath, pdf);
            }
            try {
                shell.showItemInFolder(filePath);
            } catch (_error) {
                // Convenience only.
            }
            return {
                path: filePath,
                format: String(filePath).toLowerCase().endsWith('.md') ? 'md' : 'pdf',
                isDemoPreview: Boolean(payload.isDemoPreview),
            };
        });
    });

    // Open flashcard deck import (Anki TSV/TXT, CSV, Markdown Q/A -> unified FSRS-6 queue).
    ipcMain.handle('dsh:import-deck', async (event, params = {}) => {
        if (!isMainWindowSender(event)) return fail('只有主窗口可以导入闪卡包。');
        return withRuntime('dsh:import-deck', async (rt) => {
            const owner = getMainWindowRef?.() || undefined;
            const { canceled, filePaths } = await dialog.showOpenDialog(owner, {
                title: '导入开源闪卡包（Anki TSV / CSV / Markdown）',
                defaultPath: app.getPath('documents'),
                properties: ['openFile'],
                filters: [
                    { name: '闪卡包文件 (CSV / TSV / TXT / MD)', extensions: ['csv', 'tsv', 'txt', 'md'] },
                ],
            });
            const filePath = Array.isArray(filePaths) ? filePaths[0] : '';
            if (canceled || !filePath) return { canceled: true };
            const stat = await fs.stat(filePath);
            if (stat.size > 5 * 1024 * 1024) {
                throw new Error('卡包文件超过 5 MB 上限，请分批导入。');
            }
            const rawText = await fs.readFile(filePath, 'utf8');
            return rt.memory.importFlashcardDeck({
                rawText,
                fileName: path.basename(filePath),
                defaultSubject: params?.subject || '综合',
            });
        });
    });

    // Whole learning record as one .zip, to move to another computer or keep safe.
    ipcMain.handle('dsh:backup-export', async (event, params = {}) => {
        if (!isMainWindowSender(event)) return fail('只有主窗口可以导出学习记录。');
        return withRuntime('dsh:backup-export', async (rt) => {
            const entries = await rt.memory.exportBackupEntries({
                settings: params?.settings || {},
                appVersion: typeof app?.getVersion === 'function' ? app.getVersion() : '',
            });
            const owner = getMainWindowRef?.() || undefined;
            const { canceled, filePath } = await dialog.showSaveDialog(owner, {
                title: '备份学习记录',
                defaultPath: path.join(app.getPath('documents'), `UniStudy-学习记录-${backupStamp()}.zip`),
                filters: [{ name: '学习记录备份', extensions: ['zip'] }],
            });
            if (canceled || !filePath) return { canceled: true };
            await fs.writeFile(filePath, createZip(entries));
            try {
                shell.showItemInFolder(filePath);
            } catch (_error) {
                // Showing the folder is a convenience only.
            }
            return { path: filePath };
        });
    });

    // Restore from a backup: pick the file, show what is in it next to what is
    // here now, and only replace the record after the student confirms.
    ipcMain.handle('dsh:backup-import', async (event) => {
        if (!isMainWindowSender(event)) return fail('只有主窗口可以恢复学习记录。');
        return withRuntime('dsh:backup-import', async (rt) => {
            const owner = getMainWindowRef?.() || undefined;
            const { canceled, filePaths } = await dialog.showOpenDialog(owner, {
                title: '从备份恢复学习记录',
                defaultPath: app.getPath('documents'),
                properties: ['openFile'],
                filters: [{ name: '学习记录备份', extensions: ['zip'] }],
            });
            const filePath = Array.isArray(filePaths) ? filePaths[0] : '';
            if (canceled || !filePath) return { canceled: true };
            const stat = await fs.stat(filePath);
            if (stat.size > BACKUP_MAX_BYTES) throw new Error('这个文件太大，不像是学习记录备份。');
            const files = readZip(await fs.readFile(filePath), { only: (name) => BACKUP_FILE_NAMES.has(name) });
            const info = await rt.memory.inspectBackup(files);
            const when = info.exportedAt ? new Date(info.exportedAt).toLocaleString('zh-CN', { hour12: false }) : '未知时间';
            const { response } = await dialog.showMessageBox(owner, {
                type: 'warning',
                title: '从备份恢复',
                message: '用这份备份替换现在的学习记录？',
                detail: [
                    `备份（${when}）：${describeBackupSummary(info.backup)}`,
                    `现在：${describeBackupSummary(info.current)}`,
                    '',
                    '现在的记录会先另存一份在学习记录文件夹的 backups 里，想回去还能找回。',
                ].join('\n'),
                buttons: ['恢复', '取消'],
                defaultId: 1,
                cancelId: 1,
                noLink: true,
            });
            if (response !== 0) return { canceled: true };
            const restored = await rt.memory.restoreBackup(files);
            return { restored: true, summary: restored.summary, settings: restored.settings };
        });
    });

    ipcMain.handle('dsh:fsrs-record-card', async (_event, params = {}) => (
        withRuntime('dsh:fsrs-record-card', async (rt) => {
            const card = await rt.memory.recordStandaloneCard(params);
            return { card };
        })
    ));

    ipcMain.handle('dsh:record-learning-event', async (event, params = {}) => {
        if (!isMainWindowSender(event)) return fail('只有主窗口可以记录学习事件。');
        return withRuntime('dsh:record-learning-event', (rt) => rt.memory.recordLearningEvent(params));
    });

    // Closed-book self-test and focus session. Reads are open to any window;
    // anything that changes the record comes only from the main window.
    const memoryChannels = [
        ['dsh:selftest-active', 'getActiveSelfTest', false],
        ['dsh:selftest-list', 'listSelfTests', false],
        ['dsh:selftest-create', 'createSelfTest', true],
        ['dsh:selftest-save', 'saveSelfTest', true],
        ['dsh:selftest-submit', 'submitSelfTest', true],
        ['dsh:selftest-override', 'overrideSelfTest', true],
        ['dsh:selftest-abandon', 'abandonSelfTest', true],
        ['dsh:focus-active', 'getActiveFocus', true],
        ['dsh:focus-start', 'startFocus', true],
        ['dsh:focus-update', 'updateFocus', true],
        ['dsh:focus-end', 'endFocus', true],
    ];
    for (const [channel, method, mainOnly] of memoryChannels) {
        ipcMain.handle(channel, async (event, params = {}) => {
            if (mainOnly && !isMainWindowSender(event)) return fail('只有主窗口可以修改学习记录。');
            return withRuntime(channel, (rt) => rt.memory[method](params || {}));
        });
    }

    ipcMain.handle('dsh:review-fsrs-card', async (_event, params = {}) => (
        withRuntime('dsh:review-fsrs-card', async (rt) => {
            const card = await rt.memory.reviewCard(params.cardId, params.rating, {
                usedVariant: Boolean(params.usedVariant),
            });
            const dashboard = await rt.memory.getFsrsDashboard();
            return { card, dashboard };
        })
    ));

    ipcMain.handle('dsh:delete-fsrs-cards', async (_event, params = {}) => (
        withRuntime('dsh:delete-fsrs-cards', async (rt) => {
            const result = await rt.memory.deleteCards(params);
            const dashboard = await rt.memory.getFsrsDashboard();
            return { ...result, dashboard };
        })
    ));

    ipcMain.handle('dsh:rank-cognitive-memory', async (_event, params = {}) => (
        withRuntime('dsh:rank-cognitive-memory', async (rt) => {
            const items = await rt.memory.rankMemories(params.query || '', params.weights || {});
            return { items };
        })
    ));

    ipcMain.handle('dsh:fork-topic-session', async (_event, params = {}) => (
        withRuntime('dsh:fork-topic-session', (rt) => rt.forkTopicSession(params))
    ));

    ipcMain.handle('dsh:export-experiment-jsonl', async (_event, params = {}) => (
        withRuntime('dsh:export-experiment-jsonl', async (rt) => {
            const exported = await rt.exportExperimentTelemetry();
            if (params.revealInFolder !== false && exported?.path) {
                try {
                    shell.showItemInFolder(exported.path);
                } catch (_err) {
                    // Ignore in headless tests.
                }
            }
            return exported;
        })
    ));

    ipcMain.handle('dsh:list-plugins', async () => (
        withRuntime('dsh:list-plugins', (rt) => rt.listPlugins())
    ));

    ipcMain.handle('dsh:toggle-plugin', async (_event, params = {}) => (
        withRuntime('dsh:toggle-plugin', (rt) => (
            rt.togglePlugin(params.pluginId, params.enabled, params.patch || null)
        ))
    ));

    ipcMain.handle('dsh:probe-vcp-bridge', async (_event, params = {}) => (
        withRuntime('dsh:probe-vcp-bridge', (rt) => rt.probeVcpBridge(params || {}))
    ));

    ipcMain.handle('dsh:wave-recall', async (_event, params = {}) => (
        withRuntime('dsh:wave-recall', (rt) => rt.waveRecall(params.query || '', params.options || {}))
    ));

    ipcMain.handle('dsh:goal-get', async (_event, params = {}) => (
        withRuntime('dsh:goal-get', (rt) => rt.getGoal(params || {}))
    ));

    ipcMain.handle('dsh:goal-set', async (_event, params = {}) => (
        withRuntime('dsh:goal-set', (rt) => rt.setGoal(params || {}))
    ));

    ipcMain.handle('dsh:goal-edit', async (_event, params = {}) => (
        withRuntime('dsh:goal-edit', (rt) => rt.editGoal(params || {}))
    ));

    ipcMain.handle('dsh:goal-pause', async (_event, params = {}) => (
        withRuntime('dsh:goal-pause', (rt) => rt.pauseGoal(params || {}))
    ));

    ipcMain.handle('dsh:goal-resume', async (_event, params = {}) => (
        withRuntime('dsh:goal-resume', (rt) => rt.resumeGoal(params || {}))
    ));

    ipcMain.handle('dsh:goal-complete', async (_event, params = {}) => (
        withRuntime('dsh:goal-complete', (rt) => rt.completeGoal(params || {}))
    ));

    ipcMain.handle('dsh:goal-clear', async (_event, params = {}) => (
        withRuntime('dsh:goal-clear', (rt) => rt.clearGoal(params || {}))
    ));

    ipcMain.handle('dsh:list-skills', async () => (
        withRuntime('dsh:list-skills', (rt) => rt.listSkills())
    ));

    ipcMain.handle('dsh:get-skill', async (_event, params = {}) => (
        withRuntime('dsh:get-skill', (rt) => rt.getSkill(params?.name || ''))
    ));

    ipcMain.handle('dsh:save-custom-skill', async (event, params = {}) => {
        if (!isMainWindowSender(event)) return fail('只有主窗口可以保存自定义教研技能。');
        return withRuntime('dsh:save-custom-skill', (rt) => rt.saveCustomSkill(params || {}));
    });

    ipcMain.handle('dsh:delete-custom-skill', async (event, params = {}) => {
        if (!isMainWindowSender(event)) return fail('只有主窗口可以删除自定义教研技能。');
        return withRuntime('dsh:delete-custom-skill', (rt) => rt.deleteCustomSkill(params?.name || ''));
    });

    ipcMain.handle('dsh:get-session-insights', async (_event, params = {}) => (
        withRuntime('dsh:get-session-insights', (rt) => rt.getSessionInsights(params || {}))
    ));

    ipcMain.handle('dsh:message-feedback-list', async (_event, params = {}) => (
        withRuntime('dsh:message-feedback-list', (rt) => rt.listMessageFeedback(params || {}))
    ));

    ipcMain.handle('dsh:message-feedback-put', async (event, params = {}) => {
        if (!isMainWindowSender(event)) {
            return fail('只允许主窗口提交教学评价。');
        }
        return withRuntime('dsh:message-feedback-put', (rt) => rt.putMessageFeedback(params || {}));
    });

    ipcMain.handle('dsh:message-feedback-delete', async (event, params = {}) => {
        if (!isMainWindowSender(event)) {
            return fail('只允许主窗口撤回教学评价。');
        }
        return withRuntime('dsh:message-feedback-delete', (rt) => rt.deleteMessageFeedback(params || {}));
    });

    // Sandboxed zero-script HTML/Markdown export (used by PPTX-to-PDF and Study Session Handout).
    ipcMain.handle('dsh:export-printable-document', async (event, params = {}) => {
        if (!isMainWindowSender(event)) return fail('只有主窗口可以导出学习文档。');
        try {
            const safeBase = String(params?.suggestedName || 'UniStudy-学习讲义')
                .replace(/[<>:"/\\|?*\u0000-\u001f]+/g, '_')
                .slice(0, 80) || 'UniStudy-学习讲义';
            const hasHtml = typeof params?.html === 'string' && params.html.trim().length > 0;
            const hasMd = typeof params?.markdown === 'string' && params.markdown.trim().length > 0;
            if (!hasHtml && !hasMd) {
                return fail('没有可导出的内容。');
            }
            const filters = [];
            if (hasHtml) filters.push({ name: 'PDF 讲义（推荐打印/分享）', extensions: ['pdf'] });
            if (hasMd) filters.push({ name: 'Markdown 讲义 (.md)', extensions: ['md'] });
            const defaultExt = hasHtml ? '.pdf' : '.md';
            const owner = getMainWindowRef?.() || undefined;
            const { canceled, filePath } = await dialog.showSaveDialog(owner, {
                title: String(params?.title || '导出学习讲义'),
                defaultPath: path.join(app.getPath('documents'), `${safeBase}${defaultExt}`),
                filters,
            });
            if (canceled || !filePath) return ok({ canceled: true });
            const lower = String(filePath).toLowerCase();
            if (lower.endsWith('.md') && hasMd) {
                await fs.writeFile(filePath, params.markdown, 'utf8');
            } else {
                const pdf = await renderHtmlToPdf(params.html, {
                    createWindow: (options) => new BrowserWindow(options),
                    landscape: Boolean(params?.landscape),
                    preferCSSPageSize: Boolean(params?.preferCSSPageSize),
                });
                await fs.writeFile(filePath, pdf);
            }
            try {
                shell.showItemInFolder(filePath);
            } catch (_error) {
                // Best-effort folder reveal.
            }
            return ok({
                path: filePath,
                format: lower.endsWith('.md') ? 'md' : 'pdf',
            });
        } catch (error) {
            return fail(error);
        }
    });

    ipcMain.handle('dsh:get-context-metrics', async (_event, params = {}) => (
        withRuntime('dsh:get-context-metrics', (rt) => rt.getContextMetrics(params || {}))
    ));

    ipcMain.handle('dsh:answer-user-question', async (_event, params = {}) => (
        withRuntime('dsh:answer-user-question', (rt) => rt.answerUserQuestion(params || {}))
    ));

    ipcMain.handle('dsh:compact-session', async (_event, params = {}) => (
        withRuntime('dsh:compact-session', (rt) => rt.compactSession(params || {}))
    ));

    ipcMain.handle('dsh:plan-mode-get', async (_event, params = {}) => (
        withRuntime('dsh:plan-mode-get', (rt) => rt.getPlanMode(params || {}))
    ));

    ipcMain.handle('dsh:plan-mode-set', async (_event, params = {}) => (
        withRuntime('dsh:plan-mode-set', (rt) => rt.setPlanMode(params || {}))
    ));

    ipcMain.handle('dsh:todos-get', async (_event, params = {}) => (
        withRuntime('dsh:todos-get', (rt) => rt.getTodos(params || {}))
    ));

    ipcMain.handle('dsh:get-session-trajectory', async (_event, params = {}) => (
        withRuntime('dsh:get-session-trajectory', (rt) => rt.getSessionTrajectory(params || {}))
    ));

    handlersRegistered = true;
}

module.exports = {
    initialize,
    isMainWindowSender,
};
