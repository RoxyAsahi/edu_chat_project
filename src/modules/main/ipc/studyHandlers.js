const { ipcMain } = require('electron');
const fs = require('fs-extra');
const path = require('path');
const { createStudyServices } = require('../study');

let registered = false;
let studyServices = null;
let agentDir = '';
let orphanCleanupPromise = null;

async function listExistingAgentIds() {
    if (!agentDir || !await fs.pathExists(agentDir)) {
        return null;
    }

    const entries = await fs.readdir(agentDir).catch(() => []);
    const agentIds = [];
    for (const entry of entries) {
        const fullPath = path.join(agentDir, entry);
        const stat = await fs.stat(fullPath).catch(() => null);
        if (stat?.isDirectory()) {
            agentIds.push(entry);
        }
    }
    return agentIds;
}

async function cleanupOrphanStudyData() {
    if (!studyServices?.diaryProjector?.cleanupMissingAgents) {
        return null;
    }
    if (orphanCleanupPromise) {
        return orphanCleanupPromise;
    }

    orphanCleanupPromise = (async () => {
        const agentIds = await listExistingAgentIds();
        if (!Array.isArray(agentIds)) {
            return null;
        }
        return studyServices.diaryProjector.cleanupMissingAgents(agentIds);
    })();

    return orphanCleanupPromise;
}

function initialize(context = {}) {
    if (registered) {
        return;
    }

    studyServices = context.studyServices || createStudyServices({
        dataRoot: context.DATA_ROOT,
        agentsDir: context.AGENT_DIR,
        userDataDir: context.USER_DATA_DIR,
        settingsManager: context.settingsManager,
        chatClient: context.chatClient,
    });
    agentDir = context.AGENT_DIR || '';

    ipcMain.handle('list-study-log-days', async (_event, payload = {}) => {
        try {
            await cleanupOrphanStudyData();
            const scope = payload.scope === 'agent'
                ? 'agent'
                : payload.scope === 'global'
                    ? 'global'
                    : 'topic';
            const topicId = scope === 'topic' ? payload.topicId : '';
            const items = await studyServices.diaryProjector.listDiaryDays({
                agentId: payload.agentId,
                topicId,
                query: payload.query,
                limit: payload.limit,
                dateKey: payload.dateKey,
                notebookId: payload.notebookId,
                notebookName: payload.notebookName,
                tag: payload.tag,
            });
            return { success: true, items };
        } catch (error) {
            return { success: false, error: error.message, items: [] };
        }
    });

    ipcMain.handle('list-study-log-entries', async (_event, payload = {}) => {
        try {
            await cleanupOrphanStudyData();
            const scope = payload.scope === 'agent'
                ? 'agent'
                : payload.scope === 'global'
                    ? 'global'
                    : 'topic';
            const topicId = scope === 'topic' ? payload.topicId : '';
            const items = await studyServices.studyLogStore.listEntries({
                agentId: payload.agentId,
                topicId,
                dateKey: payload.dateKey,
                query: payload.query,
                limit: payload.limit,
                notebookId: payload.notebookId,
                notebookName: payload.notebookName,
                tag: payload.tag,
            });
            return { success: true, items };
        } catch (error) {
            return { success: false, error: error.message, items: [] };
        }
    });

    ipcMain.handle('get-study-log-entry', async (_event, payload = {}) => {
        try {
            const item = await studyServices.studyLogStore.getEntry(payload);
            return { success: true, item };
        } catch (error) {
            return { success: false, error: error.message, item: null };
        }
    });

    ipcMain.handle('get-study-diary-day', async (_event, payload = {}) => {
        try {
            const item = await studyServices.diaryProjector.getDiaryDay(payload);
            return { success: true, item };
        } catch (error) {
            return { success: false, error: error.message, item: null };
        }
    });

    ipcMain.handle('list-study-diary-wall-cards', async (_event, payload = {}) => {
        try {
            await cleanupOrphanStudyData();
            const items = await studyServices.diaryProjector.listDiaryWallCards(payload);
            return { success: true, items };
        } catch (error) {
            return { success: false, error: error.message, items: [] };
        }
    });

    ipcMain.handle('get-study-diary-wall-detail', async (_event, payload = {}) => {
        try {
            const item = await studyServices.diaryProjector.getDiaryWallDetail(payload);
            return { success: true, item };
        } catch (error) {
            return { success: false, error: error.message, item: null };
        }
    });

    ipcMain.handle('update-study-log-entry', async (_event, payload = {}) => {
        try {
            const item = await studyServices.diaryProjector.updateDiaryEntry({
                agentId: payload.agentId,
                topicId: payload.topicId,
                entryId: payload.entryId,
                updates: payload.updates || {},
            });
            return { success: Boolean(item), item, error: item ? '' : '未找到要编辑的日记条目' };
        } catch (error) {
            return { success: false, error: error.message, item: null };
        }
    });

    ipcMain.handle('delete-study-log-entry', async (_event, payload = {}) => {
        try {
            const item = await studyServices.diaryProjector.deleteDiaryEntry({
                agentId: payload.agentId,
                topicId: payload.topicId,
                entryId: payload.entryId,
            });
            return { success: Boolean(item), item, error: item ? '' : '未找到要删除的日记条目' };
        } catch (error) {
            return { success: false, error: error.message, item: null };
        }
    });

    ipcMain.handle('delete-study-diary-wall-card', async (_event, payload = {}) => {
        try {
            const result = await studyServices.diaryProjector.deleteDiaryWallCard(payload);
            return { success: true, ...result };
        } catch (error) {
            return { success: false, error: error.message, deletedCount: 0, removed: [], rebuilt: [] };
        }
    });

    ipcMain.handle('search-study-memory', async (_event, payload = {}) => {
        try {
            const result = await studyServices.studyMemoryService.searchStudyMemory(payload);
            return { success: true, ...result };
        } catch (error) {
            return {
                success: false,
                error: error.message,
                refs: [],
                contextText: '',
                itemCount: 0,
            };
        }
    });

    // === Cognitive Active Memory v2: Learner Profile, Lifecycle, Neural Graph, StudyDream, TopicMemo ===
    ipcMain.handle('study-memory:get-profile', async (_event, payload = {}) => {
        try {
            const profile = await studyServices.learnerProfileStore.getProfiles(payload);
            return { success: true, ...profile };
        } catch (error) {
            return { success: false, error: error.message };
        }
    });

    ipcMain.handle('study-memory:save-profile', async (_event, payload = {}) => {
        try {
            const section = await studyServices.learnerProfileStore.saveProfileSection(payload);
            return { success: true, section };
        } catch (error) {
            return { success: false, error: error.message };
        }
    });

    ipcMain.handle('study-memory:patch-profile', async (_event, payload = {}) => {
        try {
            const result = await studyServices.learnerProfileStore.patchProfile({
                ...payload,
                source: payload?.source || 'manual',
            });
            return { success: result.applied !== false, ...result };
        } catch (error) {
            return { success: false, error: error.message };
        }
    });

    ipcMain.handle('study-memory:set-lifecycle', async (_event, payload = {}) => {
        try {
            const item = await studyServices.studyLogStore.setEntryLifecycle(payload);
            if (item && studyServices.diaryProjector?.rebuildDiaryDay) {
                await studyServices.diaryProjector.rebuildDiaryDay({
                    notebookId: item.notebookId,
                    notebookName: item.notebookName,
                    dateKey: item.dateKey,
                }).catch(() => {});
            }
            if (item && payload.promoteMilestone !== false && payload.status === 'resolved' && studyServices.learnerProfileStore) {
                const primaryAnchor = Array.isArray(item.anchors)
                    ? (item.anchors.find((a) => a?.strong && a?.label)?.label || item.anchors.find((a) => a?.label)?.label || '')
                    : '';
                const firstTag = Array.isArray(item.tags) ? (item.tags.find((t) => String(t || '').trim()) || '') : '';
                const topicSnap = String(item.topicNameSnapshot || '').trim();
                const isPlaceholderTopic = /^新对话(?:\s*\d+)?$/i.test(topicSnap);
                const text = String(
                    payload.milestoneText
                    || primaryAnchor
                    || firstTag
                    || (!isPlaceholderTopic ? topicSnap : '')
                    || topicSnap
                    || ''
                ).trim();
                if (text) {
                    await studyServices.learnerProfileStore.patchProfile({
                        scope: item.agentId ? 'subject' : 'global',
                        agentId: item.agentId,
                        agentName: item.notebookName,
                        op: 'promote_milestone',
                        text,
                        evidence: payload.resolutionEvidence || '学习者在记忆中心手动标记已攻克',
                        source: 'manual',
                    }).catch(() => {});
                }
            }
            return { success: Boolean(item), item, error: item ? '' : '未找到目标记忆条目' };
        } catch (error) {
            return { success: false, error: error.message, item: null };
        }
    });

    ipcMain.handle('study-memory:get-neural-graph', async (_event, payload = {}) => {
        try {
            await cleanupOrphanStudyData();
            const graph = await studyServices.studyMemoryService.getNeuralGraphSnapshot(payload);
            return { success: true, ...graph };
        } catch (error) {
            return { success: false, error: error.message, nodes: [], edges: [], stats: {} };
        }
    });

    ipcMain.handle('study-memory:dream-run', async (_event, payload = {}) => {
        try {
            await cleanupOrphanStudyData();
            const settings = context.settingsManager?.readSettings
                ? await context.settingsManager.readSettings().catch(() => ({}))
                : {};
            const enableLlmDream = payload.enableLlmDream !== undefined
                ? Boolean(payload.enableLlmDream)
                : settings?.studyLogPolicy?.enableLlmDreamSynthesis === true;
            const result = await studyServices.studyDreamConsolidator.runConsolidation({
                agentId: payload.agentId,
                enableLlmDream,
            });
            return { success: true, ...result };
        } catch (error) {
            return { success: false, error: error.message };
        }
    });

    ipcMain.handle('study-memory:dream-list', async (_event, payload = {}) => {
        try {
            const result = await studyServices.studyDreamConsolidator.listProposals(payload);
            return { success: true, ...result };
        } catch (error) {
            return { success: false, error: error.message, proposals: [], pendingCount: 0 };
        }
    });

    ipcMain.handle('study-memory:dream-approve', async (_event, payload = {}) => {
        try {
            const result = await studyServices.studyDreamConsolidator.approveProposal(payload.proposalId || payload.id);
            return result;
        } catch (error) {
            return { success: false, error: error.message };
        }
    });

    ipcMain.handle('study-memory:dream-reject', async (_event, payload = {}) => {
        try {
            const result = await studyServices.studyDreamConsolidator.rejectProposal(
                payload.proposalId || payload.id,
                payload.reason || ''
            );
            return result;
        } catch (error) {
            return { success: false, error: error.message };
        }
    });

    ipcMain.handle('study-memory:topic-memo', async (_event, payload = {}) => {
        try {
            const action = String(payload.action || 'list').toLowerCase();
            if (action === 'outline') {
                return { success: true, ...(await studyServices.topicMemoReader.outlineTopic(payload)) };
            }
            if (action === 'search') {
                return { success: true, ...(await studyServices.topicMemoReader.searchTopic(payload)) };
            }
            if (action === 'slice') {
                return { success: true, ...(await studyServices.topicMemoReader.getTopicSlice(payload)) };
            }
            return { success: true, ...(await studyServices.topicMemoReader.listTopics(payload)) };
        } catch (error) {
            return { success: false, error: error.message };
        }
    });

    registered = true;
}

module.exports = {
    initialize,
};
