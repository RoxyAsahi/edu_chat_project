'use strict';

const {
    runCognitiveRecall,
    buildNeuralGraphSnapshot,
    estimateFsrsRetrievability,
} = require('./cognitiveRecallEngine');
const {
    buildMemoryTrayContent,
} = require('./memoryThinkingTray');

function sanitizeText(value, fallback = '') {
    const normalized = typeof value === 'string' ? value.trim() : '';
    return normalized || fallback;
}

/**
 * Sentence-boundary-aware truncation (inspired by DeepStudent's memory truncation).
 * Preserves complete Chinese/English sentences when a terminator sits near the cutoff
 * instead of slicing mid-clause.
 */
function smartTruncateAtBoundary(text = '', maxChars = 280) {
    const clean = String(text || '').trim();
    const limit = Math.max(24, Number(maxChars) || 280);
    if (clean.length <= limit) return clean;

    const slice = clean.slice(0, limit);
    const windowStart = Math.max(0, limit - 55);
    let cutPos = -1;
    for (let i = slice.length - 1; i >= windowStart; i -= 1) {
        if ('。！？.!?\n；;'.includes(slice[i])) {
            cutPos = i + 1;
            break;
        }
    }
    if (cutPos > 0) {
        return slice.slice(0, cutPos).trim();
    }
    // Fall back to last whitespace/comma in the final 30 chars to avoid splitting an English word
    for (let i = slice.length - 1; i >= Math.max(0, limit - 30); i -= 1) {
        if (' ，,、\t'.includes(slice[i])) {
            return `${slice.slice(0, i).trim()}...`;
        }
    }
    return `${slice.trim()}...`;
}

function buildDiarySnippet(markdown = '', limit = 280) {
    const plain = String(markdown || '')
        .replace(/^#+\s*/gm, '')
        .replace(/^>\s*/gm, '')
        .replace(/\n{2,}/g, '\n')
        .trim();

    return smartTruncateAtBoundary(plain, limit);
}

function buildMemoryBlock(refs = []) {
    if (!Array.isArray(refs) || refs.length === 0) {
        return '';
    }

    const lines = [
        'Study memory recall for this turn:',
    ];

    refs.forEach((ref, index) => {
        const scopeLabel = ref.scope === 'topic'
            ? 'current topic'
            : ref.scope === 'public'
                ? 'shared public notebook'
                : 'same agent fallback';
        const kindTag = ref.memoryKind === 'misconception'
            ? (ref.lifecycleStatus === 'resolved' ? ' [已攻克误区]' : ' [活跃易错点]')
            : ref.memoryKind === 'insight'
                ? ' [跨话题洞察]'
                : '';
        lines.push(
            '',
            `[${index + 1}] ${ref.dateKey} | ${scopeLabel} | [${ref.notebookName || '默认'}]${kindTag}`,
            ref.snippet,
        );
    });

    lines.push(
        '',
        'Use these memories only when they help the current answer. Do not claim they happened today unless the date matches.'
    );

    return lines.join('\n');
}

function createStudyMemoryService(options = {}) {
    const dataRoot = options.dataRoot || '';
    const settingsManager = options.settingsManager;
    const diaryProjector = options.diaryProjector;
    const studyLogStore = options.studyLogStore;
    let fsrsProvider = typeof options.getFsrsCards === 'function' ? options.getFsrsCards : null;
    let conceptsProvider = typeof options.getConcepts === 'function' ? options.getConcepts : null;

    function setFsrsProvider(fn) {
        fsrsProvider = typeof fn === 'function' ? fn : null;
    }

    function setConceptsProvider(fn) {
        conceptsProvider = typeof fn === 'function' ? fn : null;
    }

    async function readSettings() {
        if (!settingsManager || typeof settingsManager.readSettings !== 'function') {
            return {};
        }
        return settingsManager.readSettings().catch(() => ({}));
    }

    async function loadFsrsSnapshot() {
        let cards = [];
        let concepts = [];
        if (fsrsProvider) {
            try {
                const payload = await fsrsProvider();
                if (Array.isArray(payload)) {
                    cards = payload;
                } else if (payload && typeof payload === 'object') {
                    cards = Array.isArray(payload.cards) ? payload.cards : [];
                    concepts = Array.isArray(payload.concepts) ? payload.concepts : [];
                }
            } catch (_err) {
                cards = [];
            }
        }
        if (concepts.length === 0 && conceptsProvider) {
            try {
                const rawConcepts = await conceptsProvider();
                if (Array.isArray(rawConcepts)) concepts = rawConcepts;
            } catch (_err) {
                concepts = [];
            }
        }
        return { cards, concepts };
    }

    async function loadFsrsCards() {
        const snapshot = await loadFsrsSnapshot();
        return snapshot.cards;
    }

    function mapEntryCandidate(entry, scope) {
        return {
            id: entry.id,
            entryId: entry.id,
            scope,
            diaryId: entry.diaryId || `study_diary_${entry.notebookId || 'default'}_${entry.dateKey || ''}`,
            notebookId: entry.notebookId || 'default',
            notebookName: entry.notebookName || '默认',
            agentId: entry.agentId || '',
            topicId: entry.topicId || '',
            topicNameSnapshot: entry.topicNameSnapshot || '',
            dateKey: entry.dateKey || '',
            title: entry.topicNameSnapshot || entry.subjectSignature || entry.notebookName || '学习记忆',
            contentMarkdown: entry.contentMarkdown || '',
            content: entry.contentMarkdown || '',
            tags: Array.isArray(entry.tags) ? entry.tags : [],
            anchors: Array.isArray(entry.anchors) ? entry.anchors : [],
            memoryKind: entry.memoryKind || 'episode',
            lifecycle: entry.lifecycle || { status: 'active' },
            links: entry.links || {},
            createdAt: Number(entry.createdAt || 0),
            updatedAt: Number(entry.updatedAt || entry.createdAt || 0),
            recallCount: Number(entry.recallCount || 0),
            entryIds: [entry.id],
            entryRefs: [{
                agentId: entry.agentId || '',
                topicId: entry.topicId || '',
                entryId: entry.id,
            }],
        };
    }

    function mapDiaryCandidate(item, scope) {
        return {
            id: item.id,
            entryId: '',
            scope,
            diaryId: item.id,
            notebookId: item.notebookId,
            notebookName: item.notebookName,
            agentId: Array.isArray(item.agentIds) && item.agentIds.length === 1 ? item.agentIds[0] : '',
            topicId: Array.isArray(item.topicIds) && item.topicIds.length === 1 ? item.topicIds[0] : '',
            dateKey: item.dateKey,
            title: item.notebookName || '学习日记',
            contentMarkdown: item.viewContentMarkdown || item.contentMarkdown || '',
            content: item.viewContentMarkdown || item.contentMarkdown || '',
            tags: Array.isArray(item.tags) ? item.tags : [],
            anchors: [],
            memoryKind: 'episode',
            lifecycle: { status: 'active' },
            links: {},
            createdAt: Number(item.updatedAt || Date.now()),
            updatedAt: Number(item.updatedAt || Date.now()),
            entryIds: item.matchedEntryIds || item.entryIds || [],
            entryRefs: item.matchedEntryRefs || item.entryRefs || [],
        };
    }

    async function collectScopedRecords({ agentId, topicId, includeAllAgents = false, limit = 300 } = {}) {
        const records = [];

        if (studyLogStore && typeof studyLogStore.listEntries === 'function') {
            // Single-pass scan (eliminates 3x redundant disk reads per chat turn!)
            const allEntries = await studyLogStore.listEntries({ limit: Math.max(limit, 400) });
            const topicBucket = [];
            const agentBucket = [];
            const publicBucket = [];

            for (const entry of allEntries) {
                if (!entry?.id) continue;
                if (includeAllAgents || !agentId) {
                    agentBucket.push(mapEntryCandidate(entry, 'agent'));
                    continue;
                }
                if (entry.agentId === agentId && topicId && entry.topicId === topicId) {
                    topicBucket.push(mapEntryCandidate(entry, 'topic'));
                } else if (entry.agentId === agentId) {
                    agentBucket.push(mapEntryCandidate(entry, 'agent'));
                } else if (entry.notebookName === '公共' || entry.isPublicNotebook === true) {
                    publicBucket.push(mapEntryCandidate(entry, 'public'));
                }
            }

            records.push(...topicBucket, ...agentBucket, ...publicBucket);
            if (records.length > limit) {
                records.length = limit;
            }
        }

        // Legacy fallback when only projected diary files exist
        if (records.length === 0 && diaryProjector && typeof diaryProjector.listDiaryDays === 'function') {
            const topicDays = topicId
                ? await diaryProjector.listDiaryDays({ agentId, topicId, limit: 80 })
                : [];
            const agentDays = agentId
                ? await diaryProjector.listDiaryDays({ agentId, limit: 80 })
                : await diaryProjector.listDiaryDays({ limit: 80 });
            const publicDays = await diaryProjector.listDiaryDays({ notebookName: '公共', limit: 60 });

            const seenDiaries = new Set();
            const pushDiaries = (days = [], scope = 'agent') => {
                for (const d of days) {
                    if (!d?.id || seenDiaries.has(d.id)) continue;
                    seenDiaries.add(d.id);
                    records.push(mapDiaryCandidate(d, scope));
                }
            };
            pushDiaries(topicDays, 'topic');
            pushDiaries(agentDays, 'agent');
            pushDiaries(publicDays, 'public');
        }

        return records;
    }

    async function searchStudyMemory(searchOptions = {}) {
        const startedAt = Date.now();
        const agentId = sanitizeText(searchOptions.agentId);
        const topicId = sanitizeText(searchOptions.topicId);
        const query = sanitizeText(searchOptions.query);
        const topK = Math.max(1, Number(searchOptions.topK || 4));
        const mode = sanitizeText(searchOptions.mode, 'hybrid');
        const kind = sanitizeText(searchOptions.kind || searchOptions.memoryKind);
        const status = sanitizeText(searchOptions.status || searchOptions.lifecycleStatus);
        const includeArchived = searchOptions.includeArchived === true;
        const bypassGate = searchOptions.bypassGate === true;
        const markRecalled = searchOptions.markRecalled !== false;

        if (!query || (!agentId && searchOptions.includeAllAgents !== true)) {
            return {
                refs: [],
                contextText: '',
                trayText: '',
                itemCount: 0,
                trace: {
                    engine: 'cognitive-v2',
                    durationMs: Date.now() - startedAt,
                    idfGate: { passed: false, reason: 'missing-query-or-agent' },
                    omega: { omega: 0, state: 'collapsed' },
                    wave: { seedTags: [], emergentTags: [] },
                    boostSource: 'none',
                },
            };
        }

        const settings = await readSettings();
        const [records, fsrsSnapshot] = await Promise.all([
            collectScopedRecords({
                agentId,
                topicId,
                includeAllAgents: searchOptions.includeAllAgents === true,
                limit: 320,
            }),
            loadFsrsSnapshot(),
        ]);
        const fsrsCards = fsrsSnapshot.cards;
        const concepts = fsrsSnapshot.concepts;

        const recall = await runCognitiveRecall({
            query,
            records,
            fsrsCards,
            concepts,
            topK,
            mode,
            kind,
            status,
            includeArchived,
            bypassGate,
            settings,
            dataRoot,
        });

        const refs = recall.hits.map((hit) => ({
            entryId: hit.entryId || hit.id,
            diaryId: hit.diaryId,
            notebookId: hit.notebookId,
            notebookName: hit.notebookName,
            agentId: hit.agentId,
            topicId: hit.topicId,
            topicName: hit.topicNameSnapshot || '',
            dateKey: hit.dateKey,
            scope: hit.scope,
            score: Number(hit.score || 0),
            scoreSource: hit.scoreSource || 'cognitive-v3-topology',
            memoryKind: hit.memoryKind || 'episode',
            lifecycleStatus: hit.lifecycle?.status || 'active',
            tags: Array.isArray(hit.tags) ? hit.tags : [],
            anchors: Array.isArray(hit.anchors) ? hit.anchors : [],
            breakdown: hit.breakdown || null,
            evolutionChain: Array.isArray(hit.evolutionChain) ? hit.evolutionChain : [],
            entryIds: Array.isArray(hit.entryIds) ? hit.entryIds : [],
            entryRefs: Array.isArray(hit.entryRefs) ? hit.entryRefs : [],
            snippet: buildDiarySnippet(hit.contentMarkdown || hit.content || ''),
            recalledAt: Date.now(),
        }));

        if (markRecalled && refs.length > 0) {
            await diaryProjector?.markDaysRecalled?.(refs);
            await studyLogStore?.markEntriesRecalled?.(refs);
        }

        const nowMs = Date.now();
        const dueFsrsCards = fsrsCards
            .filter((c) => {
                const isDue = Number(c.dueAt || 0) > 0 && Number(c.dueAt) <= nowMs;
                const r = estimateFsrsRetrievability(c, nowMs);
                return isDue || (r !== null && r < 0.72);
            })
            .slice(0, 2);

        const contextText = buildMemoryBlock(refs);
        const trayText = buildMemoryTrayContent({
            refs,
            dueFsrsCards: refs.length > 0 ? dueFsrsCards : [],
            omega: recall.omega,
        });

        return {
            refs,
            contextText,
            trayText,
            itemCount: refs.length,
            trace: {
                engine: 'cognitive-v3-topology',
                durationMs: Date.now() - startedAt,
                idfGate: recall.idfGate,
                omega: recall.omega,
                wave: recall.wave,
                graphStats: recall.graphStats,
                boostSource: recall.boostSource,
            },
        };
    }

    async function searchMemoryEntries(params = {}) {
        return searchStudyMemory({
            ...params,
            includeAllAgents: !sanitizeText(params.agentId),
            bypassGate: true,
            markRecalled: false,
            topK: Math.max(1, Number(params.topK || 8)),
        });
    }

    async function getNeuralGraphSnapshot(params = {}) {
        const agentId = sanitizeText(params.agentId);
        const [records, fsrsCards] = await Promise.all([
            collectScopedRecords({
                agentId,
                includeAllAgents: !agentId,
                limit: Math.max(20, Number(params.maxMemories || 80)),
            }),
            loadFsrsCards(),
        ]);

        return buildNeuralGraphSnapshot(records, {
            fsrsCards,
            maxMemories: params.maxMemories,
            maxConcepts: params.maxConcepts,
        });
    }

    return {
        searchStudyMemory,
        searchMemoryEntries,
        getNeuralGraphSnapshot,
        setFsrsProvider,
        setConceptsProvider,
    };
}

module.exports = {
    smartTruncateAtBoundary,
    buildDiarySnippet,
    buildMemoryBlock,
    createStudyMemoryService,
};
