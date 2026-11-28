'use strict';

const fs = require('fs-extra');
const path = require('path');

function sanitizeText(value, fallback = '') {
    const normalized = typeof value === 'string' ? value.trim() : '';
    return normalized || fallback;
}

function extractPlainMessageText(content) {
    if (content === null || content === undefined) return '';
    if (typeof content === 'string') return content;
    if (Array.isArray(content)) {
        return content
            .map((part) => {
                if (typeof part === 'string') return part;
                if (part && typeof part === 'object') {
                    if (typeof part.text === 'string') return part.text;
                    if (part.type === 'image_url') return '[图片]';
                }
                return '';
            })
            .filter(Boolean)
            .join('\n');
    }
    if (typeof content === 'object' && typeof content.text === 'string') {
        return content.text;
    }
    return String(content);
}

function cleanFloorText(raw = '') {
    return String(raw || '')
        .replace(/<think(?:ing)?>[\s\S]*?<\/think(?:ing)?>/gi, '')
        .replace(/<<<\[TOOL_REQUEST\]>>>[\s\S]*?<<<\[END_TOOL_REQUEST\]>>>/g, '[工具调用]')
        .replace(/data:image\/[^;\s]+;base64,[a-zA-Z0-9+/=]+/g, '[图片]')
        .replace(/\r/g, '')
        .trim();
}

function summarizeFirstLine(text = '', limit = 90) {
    const cleaned = cleanFloorText(text)
        .replace(/^#+\s*/gm, '')
        .split('\n')
        .map((line) => line.trim())
        .find(Boolean) || '';
    if (cleaned.length <= limit) return cleaned;
    return `${cleaned.slice(0, limit)}…`;
}

/**
 * Progressive 4-stage TopicMemo reader (inspired by VCPChat TopicMemo):
 *   1) listTopics   -> discover past learning topics with message counts & previews
 *   2) outlineTopic -> lightweight floor outline (#seq, role, time, chars, firstLine)
 *   3) searchTopic  -> literal/regex floor search inside a topic
 *   4) getTopicSlice -> progressive windowed slice (tail / startSeq..endSeq / maxCharsPerTurn)
 *
 * Reads from ChatHistory libSQL store if available, seamlessly falling back to legacy JSON files
 * under `DATA_ROOT/UserData/<agentId>/topics/<topicId>/history.json`.
 */
function createTopicMemoReader(options = {}) {
    const dataRoot = options.dataRoot || '';
    const agentsDir = options.agentsDir || (dataRoot ? path.join(dataRoot, 'Agents') : '');
    const userDataDir = options.userDataDir || (dataRoot ? path.join(dataRoot, 'UserData') : '');
    const getChatHistoryStore = typeof options.getChatHistoryStore === 'function'
        ? options.getChatHistoryStore
        : () => options.chatHistoryStore || null;

    async function readAgentConfigMap() {
        const map = new Map();
        if (!agentsDir || !await fs.pathExists(agentsDir)) return map;
        const dirs = await fs.readdir(agentsDir).catch(() => []);
        for (const agentId of dirs) {
            const cfgPath = path.join(agentsDir, agentId, 'config.json');
            const cfg = await fs.readJson(cfgPath).catch(() => null);
            if (cfg && typeof cfg === 'object') {
                map.set(agentId, cfg);
            }
        }
        return map;
    }

    async function readTopicMessages(agentId, topicId) {
        const cleanAgentId = sanitizeText(agentId);
        const cleanTopicId = sanitizeText(topicId);
        if (!cleanAgentId || !cleanTopicId) return [];

        const store = getChatHistoryStore();
        if (store && typeof store.getHistory === 'function') {
            try {
                const res = await store.getHistory(cleanAgentId, cleanTopicId);
                if (Array.isArray(res) && res.length > 0) {
                    return res;
                }
                if (Array.isArray(res?.history) && res.history.length > 0) {
                    return res.history;
                }
            } catch (_err) {
                // Fall back to file-based history below.
            }
        }

        if (userDataDir) {
            const historyPath = path.join(userDataDir, cleanAgentId, 'topics', cleanTopicId, 'history.json');
            const raw = await fs.readJson(historyPath).catch(() => null);
            if (Array.isArray(raw)) return raw;
            if (Array.isArray(raw?.messages)) return raw.messages;
        }
        return [];
    }

    async function resolveTopicOwnership(topicId, preferredAgentId = '') {
        const cleanTopicId = sanitizeText(topicId);
        const cleanAgentId = sanitizeText(preferredAgentId);
        if (cleanAgentId && cleanTopicId) {
            const msgs = await readTopicMessages(cleanAgentId, cleanTopicId);
            if (msgs.length > 0) return { agentId: cleanAgentId, topicId: cleanTopicId, messages: msgs };
        }
        const cfgMap = await readAgentConfigMap();
        for (const [aid, cfg] of cfgMap.entries()) {
            const topics = Array.isArray(cfg.topics) ? cfg.topics : [];
            if (topics.some((t) => t?.id === cleanTopicId)) {
                const msgs = await readTopicMessages(aid, cleanTopicId);
                return { agentId: aid, topicId: cleanTopicId, messages: msgs };
            }
        }
        if (userDataDir && await fs.pathExists(userDataDir)) {
            const dirs = await fs.readdir(userDataDir).catch(() => []);
            for (const aid of dirs) {
                const candidatePath = path.join(userDataDir, aid, 'topics', cleanTopicId, 'history.json');
                if (await fs.pathExists(candidatePath)) {
                    const msgs = await readTopicMessages(aid, cleanTopicId);
                    return { agentId: aid, topicId: cleanTopicId, messages: msgs };
                }
            }
        }
        return { agentId: cleanAgentId, topicId: cleanTopicId, messages: [] };
    }

    function normalizeVisibleFloors(rawMessages = []) {
        const floors = [];
        for (const msg of Array.isArray(rawMessages) ? rawMessages : []) {
            if (!msg || typeof msg !== 'object') continue;
            const role = sanitizeText(msg.role);
            if (role === 'system') continue;
            const text = cleanFloorText(extractPlainMessageText(msg.content));
            if (!text) continue;
            floors.push({
                seq: floors.length + 1,
                id: sanitizeText(msg.id, `floor_${floors.length + 1}`),
                role,
                timestamp: Number(msg.timestamp || msg.createdAt || 0),
                text,
            });
        }
        return floors;
    }

    async function listTopics(params = {}) {
        const targetAgentId = sanitizeText(params.agentId);
        const query = sanitizeText(params.query).toLowerCase();
        const limit = Math.max(1, Math.min(50, Number(params.limit || 20)));
        const offset = Math.max(0, Number(params.offset || 0));

        const cfgMap = await readAgentConfigMap();
        const agentIds = targetAgentId
            ? [targetAgentId]
            : [...new Set([
                ...cfgMap.keys(),
                ...(userDataDir && await fs.pathExists(userDataDir)
                    ? (await fs.readdir(userDataDir).catch(() => [])).filter((d) => d !== 'attachments')
                    : []),
            ])];

        const topicSummaries = [];
        for (const aid of agentIds) {
            const cfg = cfgMap.get(aid) || {};
            const agentName = sanitizeText(cfg.name, aid);
            const topicMap = new Map();

            for (const t of Array.isArray(cfg.topics) ? cfg.topics : []) {
                if (t?.id) {
                    topicMap.set(t.id, {
                        topicId: t.id,
                        topicName: sanitizeText(t.name, t.id),
                        updatedAt: Number(t.updatedAt || t.createdAt || 0),
                    });
                }
            }

            const topicsDir = userDataDir ? path.join(userDataDir, aid, 'topics') : '';
            if (topicsDir && await fs.pathExists(topicsDir)) {
                const subdirs = await fs.readdir(topicsDir).catch(() => []);
                for (const tid of subdirs) {
                    if (!topicMap.has(tid)) {
                        topicMap.set(tid, { topicId: tid, topicName: tid, updatedAt: 0 });
                    }
                }
            }

            for (const item of topicMap.values()) {
                const rawMsgs = await readTopicMessages(aid, item.topicId);
                const floors = normalizeVisibleFloors(rawMsgs);
                const lastFloor = floors[floors.length - 1] || null;
                const summary = {
                    agentId: aid,
                    agentName,
                    topicId: item.topicId,
                    topicName: item.topicName,
                    messageCount: floors.length,
                    lastTimestamp: Number(lastFloor?.timestamp || item.updatedAt || 0),
                    preview: lastFloor ? summarizeFirstLine(lastFloor.text, 70) : '',
                };
                if (!query
                    || summary.topicName.toLowerCase().includes(query)
                    || summary.agentName.toLowerCase().includes(query)
                    || summary.preview.toLowerCase().includes(query)) {
                    topicSummaries.push(summary);
                }
            }
        }

        topicSummaries.sort((a, b) => (b.lastTimestamp || 0) - (a.lastTimestamp || 0));
        return {
            total: topicSummaries.length,
            offset,
            limit,
            topics: topicSummaries.slice(offset, offset + limit),
        };
    }

    async function outlineTopic(params = {}) {
        const resolved = await resolveTopicOwnership(params.topicId, params.agentId);
        const floors = normalizeVisibleFloors(resolved.messages);
        const limit = Math.max(1, Math.min(80, Number(params.limit || 40)));
        const startSeq = Number.isFinite(Number(params.startSeq)) ? Math.max(1, Number(params.startSeq)) : null;
        const endSeq = Number.isFinite(Number(params.endSeq)) ? Math.max(1, Number(params.endSeq)) : null;

        let sliced = floors;
        if (startSeq !== null || endSeq !== null) {
            const s = startSeq || 1;
            const e = endSeq || floors.length;
            sliced = floors.filter((f) => f.seq >= s && f.seq <= e).slice(0, limit);
        } else {
            sliced = floors.slice(-limit);
        }

        return {
            agentId: resolved.agentId,
            topicId: resolved.topicId,
            totalFloors: floors.length,
            outline: sliced.map((f) => ({
                seq: f.seq,
                role: f.role,
                timestamp: f.timestamp,
                chars: f.text.length,
                firstLine: summarizeFirstLine(f.text, 90),
            })),
        };
    }

    async function searchTopic(params = {}) {
        const query = sanitizeText(params.query);
        if (!query) {
            return { agentId: sanitizeText(params.agentId), topicId: sanitizeText(params.topicId), totalFloors: 0, matches: [] };
        }
        const resolved = await resolveTopicOwnership(params.topicId, params.agentId);
        const floors = normalizeVisibleFloors(resolved.messages);
        const maxResults = Math.max(1, Math.min(30, Number(params.maxResults || 12)));
        const flags = params.caseSensitive === true ? 'g' : 'gi';
        let regex = null;
        if (params.isRegex === true) {
            try {
                regex = new RegExp(query, flags);
            } catch (_err) {
                regex = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), flags);
            }
        } else {
            regex = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), flags);
        }

        const matches = [];
        for (const f of floors) {
            regex.lastIndex = 0;
            const m = regex.exec(f.text);
            if (!m) continue;
            const start = Math.max(0, m.index - 60);
            const end = Math.min(f.text.length, m.index + m[0].length + 120);
            matches.push({
                seq: f.seq,
                role: f.role,
                timestamp: f.timestamp,
                snippet: `${start > 0 ? '…' : ''}${f.text.slice(start, end).trim()}${end < f.text.length ? '…' : ''}`,
            });
            if (matches.length >= maxResults) break;
        }

        return {
            agentId: resolved.agentId,
            topicId: resolved.topicId,
            totalFloors: floors.length,
            matches,
        };
    }

    async function getTopicSlice(params = {}) {
        const resolved = await resolveTopicOwnership(params.topicId, params.agentId);
        const floors = normalizeVisibleFloors(resolved.messages);
        const maxCharsPerTurn = Math.max(120, Math.min(3000, Number(params.maxCharsPerTurn || 650)));
        const startSeq = Number.isFinite(Number(params.startSeq)) ? Math.max(1, Number(params.startSeq)) : null;
        const endSeq = Number.isFinite(Number(params.endSeq)) ? Math.max(1, Number(params.endSeq)) : null;
        const tail = Math.max(1, Math.min(40, Number(params.tail || 12)));

        let sliced;
        if (startSeq !== null || endSeq !== null) {
            const s = startSeq || 1;
            const e = endSeq || Math.min(floors.length, s + tail - 1);
            sliced = floors.filter((f) => f.seq >= s && f.seq <= e).slice(0, 40);
        } else {
            sliced = floors.slice(-tail);
        }

        return {
            agentId: resolved.agentId,
            topicId: resolved.topicId,
            totalFloors: floors.length,
            range: sliced.length > 0 ? [sliced[0].seq, sliced[sliced.length - 1].seq] : [0, 0],
            messages: sliced.map((f) => ({
                seq: f.seq,
                role: f.role,
                timestamp: f.timestamp,
                content: f.text.length > maxCharsPerTurn ? `${f.text.slice(0, maxCharsPerTurn).trim()}…` : f.text,
            })),
        };
    }

    return {
        listTopics,
        outlineTopic,
        searchTopic,
        getTopicSlice,
    };
}

module.exports = {
    createTopicMemoReader,
};
