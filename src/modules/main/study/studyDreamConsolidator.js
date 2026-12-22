'use strict';

const fs = require('fs-extra');
const path = require('path');
const {
    tokenizeText,
    estimateFsrsRetrievability,
    cleanTagList,
} = require('./cognitiveRecallEngine');
const {
    normalizeAnchors,
    inferMemoryKind,
    normalizeLifecycle,
    mergeAnchorsIntoTags,
} = require('./memoryAnchorParser');

function makeId(prefix = 'dream') {
    return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function sanitizeText(value, fallback = '') {
    const normalized = typeof value === 'string' ? value.trim() : '';
    return normalized || fallback;
}

function jaccardSimilarity(tokensA = [], tokensB = []) {
    const setA = new Set(tokensA);
    const setB = new Set(tokensB);
    if (setA.size === 0 || setB.size === 0) return 0;
    let intersection = 0;
    for (const tok of setA) {
        if (setB.has(tok)) intersection += 1;
    }
    const union = setA.size + setB.size - intersection;
    return union > 0 ? intersection / union : 0;
}

function stripTimePrefix(text = '') {
    return String(text || '')
        .replace(/^\[?\d{2}:\d{2}\]?\s*/m, '')
        .replace(/(?:^|\n)Tag:\s*.+$/im, '')
        .trim();
}

/**
 * StudyDreamConsolidator (inspired by VCPToolBox AgentDream + Letta Sleep-Time Compute):
 *   - L1 Deterministic Local Engine (0 API cost, offline-safe):
 *       1) Merge near-duplicate fragment logs within same notebook/agent
 *       2) Propose resolving active misconceptions whose linked/matching FSRS cards graduated
 *       3) Propose promoting recurring anchors into CoreLearnerProfile.activeWeaknesses
 *   - L2 Optional Auxiliary Model Dream Engine:
 *       Generates warm reflective narrative + cross-topic DreamInsight proposals
 *   - Human-in-the-loop Firewall:
 *       ALL proposals land in `pending_review` and NEVER mutate memories until explicitly approved!
 */
function createStudyDreamConsolidator(options = {}) {
    const dataRoot = options.dataRoot || process.cwd();
    const studyLogStore = options.studyLogStore;
    const diaryProjector = options.diaryProjector;
    const learnerProfileStore = options.learnerProfileStore;
    const getFsrsCards = typeof options.getFsrsCards === 'function'
        ? options.getFsrsCards
        : async () => [];
    const invokeDreamLlm = typeof options.invokeDreamLlm === 'function'
        ? options.invokeDreamLlm
        : null;

    const stateFile = path.join(dataRoot, 'StudyMemory', 'dream-proposals.json');
    let stateCache = null;

    async function loadState() {
        if (stateCache) return stateCache;
        const raw = await fs.readJson(stateFile).catch(() => null);
        if (raw && typeof raw === 'object') {
            stateCache = {
                version: 1,
                lastRunAt: Number(raw.lastRunAt || 0),
                dreams: Array.isArray(raw.dreams) ? raw.dreams : [],
                proposals: Array.isArray(raw.proposals) ? raw.proposals : [],
            };
        } else {
            stateCache = {
                version: 1,
                lastRunAt: 0,
                dreams: [],
                proposals: [],
            };
        }
        return stateCache;
    }

    async function saveState(state) {
        stateCache = state;
        await fs.ensureDir(path.dirname(stateFile));
        const tmp = `${stateFile}.${process.pid}.${Date.now()}.tmp`;
        await fs.writeJson(tmp, state, { spaces: 2 });
        try {
            await fs.move(tmp, stateFile, { overwrite: true });
        } catch (_err) {
            await fs.writeJson(stateFile, state, { spaces: 2 });
            await fs.remove(tmp).catch(() => {});
        }
        return state;
    }

    function hasEquivalentProposal(existingProposals = [], fingerprint = '') {
        if (!fingerprint) return false;
        return existingProposals.some((p) => (
            p.fingerprint === fingerprint && (p.status === 'pending_review' || p.status === 'approved')
        ));
    }

    async function runConsolidation(runOptions = {}) {
        const state = await loadState();
        const now = Number(runOptions.nowMs || Date.now());
        const targetAgentId = sanitizeText(runOptions.agentId);
        const enableLlmDream = runOptions.enableLlmDream === true;

        const allEntries = studyLogStore
            ? await studyLogStore.listEntries({ agentId: targetAgentId, limit: 400 })
            : [];
        const activeEntries = allEntries.filter((entry) => {
            const lc = normalizeLifecycle(entry.lifecycle, entry.createdAt);
            return lc.status === 'active';
        });
        const fsrsCards = await getFsrsCards().catch(() => []);
        const newProposals = [];

        // === L1.1: Detect near-duplicate fragment entries to propose `merge` ===
        const groupedByNotebook = new Map();
        for (const entry of activeEntries) {
            const groupKey = `${entry.agentId}::${entry.notebookId || 'default'}`;
            if (!groupedByNotebook.has(groupKey)) groupedByNotebook.set(groupKey, []);
            groupedByNotebook.get(groupKey).push(entry);
        }

        const mergedEntryIds = new Set();
        for (const entries of groupedByNotebook.values()) {
            const sorted = [...entries].sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0));
            for (let i = 0; i < sorted.length && newProposals.length < 6; i += 1) {
                const a = sorted[i];
                if (mergedEntryIds.has(a.id)) continue;
                const tokA = tokenizeText(stripTimePrefix(a.contentMarkdown));
                const tagsA = new Set(mergeAnchorsIntoTags(a.tags, normalizeAnchors(a.anchors, a.contentMarkdown)).map((t) => t.toLowerCase()));

                for (let j = i + 1; j < sorted.length; j += 1) {
                    const b = sorted[j];
                    if (mergedEntryIds.has(b.id)) continue;
                    const ageDiffDays = Math.abs(Number(a.createdAt || 0) - Number(b.createdAt || 0)) / (24 * 60 * 60 * 1000);
                    if (ageDiffDays > 10) continue;

                    const tokB = tokenizeText(stripTimePrefix(b.contentMarkdown));
                    const sim = jaccardSimilarity(tokA, tokB);
                    const tagsB = mergeAnchorsIntoTags(b.tags, normalizeAnchors(b.anchors, b.contentMarkdown));
                    const sharedTags = tagsB.filter((t) => tagsA.has(t.toLowerCase()));

                    if (sim >= 0.48 || (sharedTags.length >= 2 && sim >= 0.25)) {
                        const pairIds = [a.id, b.id].sort();
                        const fp = `merge:${pairIds.join('+')}`;
                        if (hasEquivalentProposal([...state.proposals, ...newProposals], fp)) continue;

                        const mergedTags = cleanTagList([...(a.tags || []), ...(b.tags || [])]);
                        const bodyA = stripTimePrefix(a.contentMarkdown);
                        const bodyB = stripTimePrefix(b.contentMarkdown);
                        const timeTag = new Date(Number(a.createdAt || now)).toTimeString().slice(0, 5);
                        const mergedBody = bodyA.includes(bodyB)
                            ? `[${timeTag}] ${bodyA}`
                            : `[${timeTag}] ${bodyA}\n\n补充脉络：${bodyB}`;

                        newProposals.push({
                            id: makeId('prop'),
                            fingerprint: fp,
                            type: 'merge',
                            status: 'pending_review',
                            source: 'local-l1',
                            agentId: a.agentId,
                            notebookName: a.notebookName || '默认',
                            title: `合并相似碎片记忆（${sharedTags.slice(0, 2).join(' · ') || a.topicNameSnapshot || a.dateKey}）`,
                            rationale: `两条记忆在 ${Math.round(ageDiffDays * 10) / 10} 天内高度重叠（词元相似度 ${Math.round(sim * 100)}%${sharedTags.length > 0 ? `，共同标签：${sharedTags.join('、')}` : ''}），合并后可减少重复召回噪音。`,
                            sourceEntries: [
                                { id: a.id, agentId: a.agentId, topicId: a.topicId, dateKey: a.dateKey, contentMarkdown: a.contentMarkdown, tags: a.tags },
                                { id: b.id, agentId: b.agentId, topicId: b.topicId, dateKey: b.dateKey, contentMarkdown: b.contentMarkdown, tags: b.tags },
                            ],
                            proposedContent: mergedTags.length > 0 ? `${mergedBody}\nTag: ${mergedTags.join(', ')}` : mergedBody,
                            proposedTags: mergedTags,
                            createdAt: now,
                        });
                        mergedEntryIds.add(a.id);
                        mergedEntryIds.add(b.id);
                        break;
                    }
                }
            }
        }

        // === L1.2: Cross-check active misconceptions vs graduated FSRS cards ===
        for (const entry of activeEntries) {
            if (inferMemoryKind(entry) !== 'misconception') continue;
            const entryToks = tokenizeText(`${entry.contentMarkdown} ${(entry.tags || []).join(' ')}`);
            const linkedIds = new Set(entry.links?.fsrsCardIds || []);

            const graduatedCard = fsrsCards.find((card) => {
                const stability = Number(card.stability || 0);
                const r = estimateFsrsRetrievability(card, now);
                const isGraduated = (stability >= 5 && r >= 0.82) || (Number(card.reps || 0) >= 3 && Number(card.lapses || 0) === 0 && r >= 0.85);
                if (!isGraduated) return false;
                if (linkedIds.has(card.id)) return true;
                const cardToks = tokenizeText(`${card.conceptLabel || ''} ${card.front || ''} ${card.back || ''} ${(card.misconceptionTags || []).join(' ')}`);
                return jaccardSimilarity(entryToks, cardToks) >= 0.22;
            });

            if (graduatedCard) {
                const fp = `resolve:${entry.id}`;
                if (hasEquivalentProposal([...state.proposals, ...newProposals], fp)) continue;
                const rPct = Math.round((estimateFsrsRetrievability(graduatedCard, now) || 0.9) * 100);
                const snippet = stripTimePrefix(entry.contentMarkdown).slice(0, 68);
                newProposals.push({
                    id: makeId('prop'),
                    fingerprint: fp,
                    type: 'resolve_misconception',
                    status: 'pending_review',
                    source: 'local-l1',
                    agentId: entry.agentId,
                    topicId: entry.topicId,
                    entryId: entry.id,
                    notebookName: entry.notebookName || '默认',
                    title: `易错点达标毕业：${graduatedCard.conceptLabel || snippet.slice(0, 24)}`,
                    rationale: `关联 FSRS 卡片稳定性已达 S=${Number(graduatedCard.stability || 0).toFixed(1)} 天、记忆保持率 ${rPct}%，建议将该历史误区标记为「已攻克」并晋升为学习里程碑。`,
                    sourceContent: entry.contentMarkdown,
                    resolutionEvidence: `FSRS 稳定掌握（S=${Number(graduatedCard.stability || 0).toFixed(1)}d, R=${rPct}%）`,
                    milestoneText: graduatedCard.conceptLabel || snippet.slice(0, 36),
                    createdAt: now,
                });
            }
        }

        // === L1.3: Promote recurring concept anchors into CoreLearnerProfile ===
        if (learnerProfileStore) {
            const anchorCounts = new Map();
            for (const entry of activeEntries) {
                const kind = inferMemoryKind(entry);
                if (kind !== 'misconception' && kind !== 'episode') continue;
                const anchors = normalizeAnchors(entry.anchors, entry.contentMarkdown);
                const labels = anchors.length > 0
                    ? anchors.map((a) => a.label)
                    : (entry.tags || []).slice(0, 2);
                for (const label of labels) {
                    const key = `${entry.agentId}::${label.toLowerCase()}`;
                    const current = anchorCounts.get(key) || { agentId: entry.agentId, notebookName: entry.notebookName, label, count: 0, misconceptionHits: 0 };
                    current.count += 1;
                    if (kind === 'misconception') current.misconceptionHits += 1;
                    anchorCounts.set(key, current);
                }
            }

            for (const info of anchorCounts.values()) {
                if (info.misconceptionHits < 1) continue;
                const profiles = await learnerProfileStore.getProfiles({ agentId: info.agentId });
                const existingWeaknesses = profiles.subject?.activeWeaknesses || [];
                // Cold-start friendliness: when a subject profile has no tracked weaknesses yet,
                // surface verified single-occurrence misconceptions so students get actionable proposals immediately.
                const minCount = existingWeaknesses.length === 0 ? 1 : 2;
                if (info.count < minCount) continue;
                const alreadyInProfile = existingWeaknesses.some((w) => w.text.toLowerCase().includes(info.label.toLowerCase()));
                if (alreadyInProfile) continue;

                const fp = `profile_weakness:${info.agentId}:${info.label.toLowerCase()}`;
                if (hasEquivalentProposal([...state.proposals, ...newProposals], fp)) continue;

                newProposals.push({
                    id: makeId('prop'),
                    fingerprint: fp,
                    type: 'profile_patch',
                    status: 'pending_review',
                    source: 'local-l1',
                    agentId: info.agentId,
                    notebookName: info.notebookName || '默认',
                    title: `将易错知识点「${info.label}」加入学情档案`,
                    rationale: `在近期学习记录中发现与「${info.label}」相关的易错点（出现 ${info.count} 次），加入常驻学情档案后 AI 无需检索即可在后续解答中主动防坑提醒。`,
                    patch: {
                        scope: info.agentId ? 'subject' : 'global',
                        agentId: info.agentId,
                        agentName: info.notebookName,
                        section: 'activeWeaknesses',
                        op: 'add',
                        text: `重点防坑：${info.label}`,
                        conceptTag: info.label,
                    },
                    createdAt: now,
                });
                if (newProposals.length >= 6) break;
            }
        }

        // === L2 Optional Auxiliary Model Dream Narrative + Cross-Topic DreamInsight ===
        let dreamNarrative = '';
        let llmDreamSucceeded = false;
        if (enableLlmDream && invokeDreamLlm && activeEntries.length >= 2) {
            try {
                const sample = activeEntries.slice(0, 6);
                const prompt = [
                    '你是 UniStudy 的「课后学习整理助手」。请阅读以下近期学习记忆记录，以简洁清晰的口吻完成两件事：',
                    '1) 写一段 80-140 字的复盘总结（narrative），概括学生近期的进步与薄弱环节；',
                    '2) 提炼 1 条真正实用的跨话题学习提醒（insightTitle + insightContent + tags）。',
                    '仅返回合法 JSON：{"narrative":"...","insightTitle":"...","insightContent":"...","tags":["标签1","标签2"]}',
                    '',
                    ...sample.map((e, idx) => `${idx + 1}. [${e.notebookName || '默认'} · ${e.dateKey}] ${stripTimePrefix(e.contentMarkdown).slice(0, 180)}`),
                ].join('\n');

                const rawReply = await invokeDreamLlm([
                    { role: 'system', content: '你只输出严格的 JSON 对象，不输出 Markdown 代码围栏。' },
                    { role: 'user', content: prompt },
                ]);
                const cleaned = String(rawReply || '').replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
                const parsed = cleaned.startsWith('{') ? JSON.parse(cleaned) : null;
                if (parsed?.narrative) {
                    dreamNarrative = sanitizeText(parsed.narrative);
                    llmDreamSucceeded = true;
                }
                if (parsed?.insightContent) {
                    llmDreamSucceeded = true;
                    const fp = `insight:${sanitizeText(parsed.insightTitle || parsed.insightContent.slice(0, 30)).toLowerCase()}`;
                    if (!hasEquivalentProposal([...state.proposals, ...newProposals], fp)) {
                        newProposals.push({
                            id: makeId('prop'),
                            fingerprint: fp,
                            type: 'dream_insight',
                            status: 'pending_review',
                            source: 'llm-l2',
                            agentId: targetAgentId || sample[0]?.agentId || 'default',
                            topicId: sample[0]?.topicId || 'default',
                            notebookName: '公共',
                            title: sanitizeText(parsed.insightTitle, '课后整理 · 跨话题学习总结'),
                            rationale: '跨话题汇总提炼的共性学习提醒，经确认后写入学习记忆库。',
                            proposedContent: sanitizeText(parsed.insightContent),
                            proposedTags: cleanTagList([...(Array.isArray(parsed.tags) ? parsed.tags : []), '跨话题总结']),
                            createdAt: now,
                        });
                    }
                }
            } catch (_llmErr) {
                // Non-fatal: L1 deterministic proposals still succeed.
            }
        }

        if (!dreamNarrative && activeEntries.length > 0) {
            const topTags = cleanTagList(activeEntries.slice(0, 8).flatMap((e) => e.tags || [])).slice(0, 4);
            dreamNarrative = `本次课后整理共扫描 ${activeEntries.length} 条活跃记忆${topTags.length > 0 ? `，主要涉及「${topTags.join('、')}」` : ''}，生成 ${newProposals.length} 条待确认建议；需你批准后才会写入正式档案或记忆库。`;
        }

        const dreamRecord = {
            id: makeId('dream'),
            timestamp: now,
            agentId: targetAgentId || 'all',
            scannedCount: activeEntries.length,
            proposalCount: newProposals.length,
            mode: llmDreamSucceeded ? 'hybrid-l1-l2' : 'local-l1',
            narrative: dreamNarrative,
        };

        state.lastRunAt = now;
        state.dreams = [dreamRecord, ...state.dreams].slice(0, 20);
        state.proposals = [...newProposals, ...state.proposals].slice(0, 100);
        await saveState(state);

        return {
            dream: dreamRecord,
            createdProposals: newProposals,
            pendingCount: state.proposals.filter((p) => p.status === 'pending_review').length,
        };
    }

    async function listProposals(filter = {}) {
        const state = await loadState();
        const statusFilter = sanitizeText(filter.status);
        const agentFilter = sanitizeText(filter.agentId);
        const items = state.proposals.filter((p) => {
            if (statusFilter && p.status !== statusFilter) return false;
            if (agentFilter && p.agentId && p.agentId !== agentFilter) return false;
            return true;
        });
        return {
            lastRunAt: state.lastRunAt,
            pendingCount: state.proposals.filter((p) => p.status === 'pending_review').length,
            latestDream: state.dreams[0] || null,
            dreams: state.dreams.slice(0, 5),
            proposals: items,
        };
    }

    async function approveProposal(proposalId) {
        const state = await loadState();
        const proposal = state.proposals.find((p) => p.id === proposalId);
        if (!proposal) {
            return { success: false, error: 'Proposal not found' };
        }
        if (proposal.status !== 'pending_review') {
            return { success: false, error: `Proposal already ${proposal.status}`, proposal };
        }

        let effect = null;
        const now = Date.now();

        if (proposal.type === 'merge' && studyLogStore) {
            const sources = Array.isArray(proposal.sourceEntries) ? proposal.sourceEntries : [];
            const primary = sources[0];
            if (primary) {
                const mergedEntry = await studyLogStore.writeEntry({
                    agentId: primary.agentId,
                    topicId: primary.topicId,
                    dateKey: primary.dateKey || new Date(now).toISOString().slice(0, 10),
                    notebookName: proposal.notebookName || '默认',
                    contentMarkdown: proposal.proposedContent,
                    tags: proposal.proposedTags || [],
                    memoryKind: 'concept',
                    requestedToolName: 'StudyDream',
                    requestedCommand: 'merge',
                });
                if (diaryProjector) {
                    await diaryProjector.projectEntry(mergedEntry);
                }
                const rebuildTargets = new Map();
                for (const src of sources) {
                    const updatedSrc = await studyLogStore.updateEntry({
                        agentId: src.agentId,
                        topicId: src.topicId,
                        entryId: src.id,
                        updater: (curr) => ({
                            ...curr,
                            lifecycle: {
                                ...normalizeLifecycle(curr.lifecycle, curr.createdAt),
                                status: 'superseded',
                                supersededBy: mergedEntry.id,
                            },
                        }),
                    });
                    const nbId = updatedSrc?.notebookId || mergedEntry.notebookId;
                    const nbName = updatedSrc?.notebookName || proposal.notebookName || '默认';
                    const dk = updatedSrc?.dateKey || src.dateKey;
                    if (nbId && dk) {
                        rebuildTargets.set(`${nbId}::${dk}`, { notebookId: nbId, notebookName: nbName, dateKey: dk });
                    }
                }
                if (diaryProjector?.rebuildDiaryDay) {
                    for (const target of rebuildTargets.values()) {
                        await diaryProjector.rebuildDiaryDay(target);
                    }
                }
                effect = { mergedEntryId: mergedEntry.id, supersededIds: sources.map((s) => s.id) };
            }
        } else if (proposal.type === 'resolve_misconception' && studyLogStore) {
            const updated = await studyLogStore.updateEntry({
                agentId: proposal.agentId,
                topicId: proposal.topicId,
                entryId: proposal.entryId,
                updater: (curr) => ({
                    ...curr,
                    lifecycle: {
                        ...normalizeLifecycle(curr.lifecycle, curr.createdAt),
                        status: 'resolved',
                        resolvedAt: now,
                        resolutionEvidence: proposal.resolutionEvidence || '经伴学复盘审批确认已攻克',
                    },
                }),
            });
            if (updated && diaryProjector?.rebuildDiaryDay) {
                await diaryProjector.rebuildDiaryDay({
                    notebookId: updated.notebookId,
                    notebookName: updated.notebookName,
                    dateKey: updated.dateKey,
                }).catch(() => {});
            }
            if (learnerProfileStore && proposal.milestoneText) {
                await learnerProfileStore.patchProfile({
                    scope: proposal.agentId ? 'subject' : 'global',
                    agentId: proposal.agentId,
                    agentName: proposal.notebookName,
                    op: 'promote_milestone',
                    text: proposal.milestoneText,
                    evidence: proposal.resolutionEvidence,
                    source: 'manual',
                });
            }
            effect = { resolvedEntryId: updated?.id || proposal.entryId };
        } else if (proposal.type === 'dream_insight' && studyLogStore) {
            const timeStr = new Date(now).toTimeString().slice(0, 5);
            const dateKey = new Date(now).toISOString().slice(0, 10);
            const rawContent = proposal.proposedContent.startsWith('[')
                ? proposal.proposedContent
                : `[${timeStr}] ${proposal.title}\n${proposal.proposedContent}`;
            const created = await studyLogStore.writeEntry({
                agentId: proposal.agentId || 'default',
                topicId: proposal.topicId || 'default',
                dateKey,
                notebookName: proposal.notebookName || '公共',
                contentMarkdown: rawContent,
                tags: proposal.proposedTags || ['梦境感悟'],
                memoryKind: 'insight',
                requestedToolName: 'StudyDream',
                requestedCommand: 'insight',
            });
            if (diaryProjector) {
                await diaryProjector.projectEntry(created);
            }
            effect = { insightEntryId: created.id };
        } else if (proposal.type === 'profile_patch' && learnerProfileStore && proposal.patch) {
            const patchRes = await learnerProfileStore.patchProfile({
                ...proposal.patch,
                source: 'manual',
            });
            effect = { profileApplied: patchRes.applied };
        }

        proposal.status = 'approved';
        proposal.reviewedAt = now;
        proposal.effect = effect;
        await saveState(state);

        return {
            success: true,
            proposal,
            effect,
            pendingCount: state.proposals.filter((p) => p.status === 'pending_review').length,
        };
    }

    async function rejectProposal(proposalId, reason = '') {
        const state = await loadState();
        const proposal = state.proposals.find((p) => p.id === proposalId);
        if (!proposal) {
            return { success: false, error: 'Proposal not found' };
        }
        proposal.status = 'rejected';
        proposal.reviewedAt = Date.now();
        proposal.rejectReason = sanitizeText(reason);
        await saveState(state);
        return {
            success: true,
            proposal,
            pendingCount: state.proposals.filter((p) => p.status === 'pending_review').length,
        };
    }

    let idleTimer = null;

    function cancelIdleConsolidation() {
        if (idleTimer) {
            clearTimeout(idleTimer);
            idleTimer = null;
        }
    }

    /**
     * Real debounced idle-auto scheduler when user selects `dreamConsolidationMode: 'idle-auto'`.
     * Uses unref() so it never keeps Node tests or Electron shutdown hanging; all outputs still
     * require human approval in `pending_review`.
     */
    function scheduleIdleConsolidation(scheduleOptions = {}) {
        const settingsManager = scheduleOptions.settingsManager;
        const agentId = sanitizeText(scheduleOptions.agentId);
        const delayMs = Math.max(50, Number(scheduleOptions.delayMs ?? 8000));
        const cooldownMs = Math.max(0, Number(scheduleOptions.cooldownMs ?? 30 * 60 * 1000));

        cancelIdleConsolidation();
        idleTimer = setTimeout(async () => {
            idleTimer = null;
            try {
                const settings = typeof settingsManager?.readSettings === 'function'
                    ? await settingsManager.readSettings().catch(() => ({}))
                    : (scheduleOptions.settings || {});
                const policy = settings?.studyLogPolicy || {};
                if (policy.enabled === false || policy.dreamConsolidationMode !== 'idle-auto') {
                    return;
                }
                const state = await loadState();
                if (cooldownMs > 0 && state.lastRunAt && (Date.now() - state.lastRunAt) < cooldownMs) {
                    return;
                }
                await runConsolidation({
                    agentId,
                    enableLlmDream: policy.enableLlmDreamSynthesis === true,
                });
            } catch (_err) {
                // Background idle consolidation is strictly best-effort and non-fatal.
            }
        }, delayMs);

        if (typeof idleTimer?.unref === 'function') {
            idleTimer.unref();
        }
        return true;
    }

    return {
        stateFile,
        runConsolidation,
        scheduleIdleConsolidation,
        cancelIdleConsolidation,
        listProposals,
        approveProposal,
        rejectProposal,
    };
}

module.exports = {
    createStudyDreamConsolidator,
};
