/**
 * UniStudy — Unified Local Memory Recall Plugin for DeepSeek Harness (dsh)
 *
 * Mounts `vcp-tagmemo-wave-plugin` backed directly by `cognitiveRecallEngine.js`
 * (local zero-vector BM25 + tag co-occurrence + anchor gravity + FSRS linkage + filler gate).
 *
 * Retired legacy V1 VCP components (no longer mounted):
 *   - `vcp-toolbox-bridge-plugin` (external localhost:6005 VCPToolBox HTTP bridge)
 *   - `vcp-visual-synesthesia-plugin` (duplicated UniStudy's main bubble-card prompt setting)
 *   - Hardcoded demo `customMemories` & external marketplace catalog ads
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import {
    cleanTagList,
    buildTagCooccurrenceGraph,
} from '../tagMemoWave.mjs';

const require = createRequire(import.meta.url);
const { runCognitiveRecall } = require('../../study/cognitiveRecallEngine');

const DEFAULT_MEMORY_PLUGIN_CONFIG = {
    version: 1,
    plugins: {
        'vcp-tagmemo-wave-plugin': {
            enabled: true,
            passiveInjection: true,
            idfGateEnabled: true,
        },
    },
    customMemories: [],
};

async function readJsonSafe(filePath, fallback) {
    try {
        const raw = await fs.readFile(filePath, 'utf8');
        return JSON.parse(raw);
    } catch {
        return structuredClone(fallback);
    }
}

async function writeJsonAtomic(filePath, data) {
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(data, null, 2), 'utf8');
    await fs.rename(tmp, filePath);
}

export function buildTagsForFsrsCard(card = {}) {
    const base = [];
    if (card.subject) base.push(...String(card.subject).split(/[·\s/]+/).filter(Boolean));
    if (card.conceptLabel) base.push(card.conceptLabel);
    if (Array.isArray(card.misconceptionTags)) base.push(...card.misconceptionTags);
    if (card.sourceRef?.docName) base.push(card.sourceRef.docName.replace(/\.[^.]+$/, ''));

    // Enrich with structured domain tags so co-occurrence links FSRS cards & StudyLogs seamlessly
    const text = `${card.front || ''} ${card.back || ''} ${card.conceptLabel || ''}`;
    if (/圆锥|圆柱|体积|半径|直径|周长/.test(text)) base.push('圆锥', '体积公式', '直径防坑', '半径平方律');
    if (/秋思|望月|古诗|牵牛|擢|炼字/.test(text)) base.push('古诗赏析', '炼字', '化虚为实', '十五夜望月');
    if (/did|past|went|ate|bought|过去时|原形/i.test(text)) base.push('一般过去时', 'did照妖镜', '动词原形', '不规则动词');
    if (/凸透镜|焦距|实像|虚像|光屏|光路|物距|像距/.test(text)) base.push('凸透镜', '实像与虚像', '焦距分界', '物近像远像变大');
    if (/鸡兔|假设法|脚数|三轮车|倒扣分/.test(text)) base.push('鸡兔同笼', '假设法', '脚数差', '假鸡得兔');
    if (/导数|极值|驻点|切线|斜率|单调/.test(text)) base.push('导数', '极值判定', '切线斜率', '驻点变号');
    if (/论文|消融|泄露|基线|科研/.test(text)) base.push('论文精读', '数据泄露', '消融实验', '科研规范');
    return cleanTagList(base);
}

/**
 * Shared local memory plugin manager + Cordis plugin `vcp-tagmemo-wave-plugin`
 */
export function vcpTagMemoWavePlugin(ctx, config = {}) {
    const { dsh, dataRoot, getLatestUserQuery, studyServices = null, getActiveTopicContext = null } = config;
    const { defineTool } = dsh;

    const configFile = path.join(dataRoot, 'DshLearningState', 'vcp-plugins.json');
    const diaryDir = path.join(dataRoot, 'DshLearningState', 'TagMemoDiaries');

    let pluginState = null;
    let loadPromise = null;

    async function ensureLoaded() {
        if (pluginState) return pluginState;
        if (!loadPromise) {
            loadPromise = (async () => {
                const loaded = await readJsonSafe(configFile, DEFAULT_MEMORY_PLUGIN_CONFIG);
                // Strip retired hardcoded demo seed entries (`tm_seed_*`) so only real user/saved memories remain
                const loadedMemories = Array.isArray(loaded?.customMemories)
                    ? loaded.customMemories.filter((m) => m && typeof m.id === 'string' && !m.id.startsWith('tm_seed_'))
                    : [];
                pluginState = {
                    version: 1,
                    plugins: {
                        ...structuredClone(DEFAULT_MEMORY_PLUGIN_CONFIG.plugins),
                        ...(loaded?.plugins?.['vcp-tagmemo-wave-plugin']
                            ? { 'vcp-tagmemo-wave-plugin': loaded.plugins['vcp-tagmemo-wave-plugin'] }
                            : {}),
                    },
                    customMemories: loadedMemories,
                };
                return pluginState;
            })();
        }
        return loadPromise;
    }

    async function savePluginState() {
        if (!pluginState) return;
        await writeJsonAtomic(configFile, pluginState);
    }

    async function getAllCorpusRecords() {
        const ps = await ensureLoaded();
        const memState = ctx.unistudyMemory ? await ctx.unistudyMemory.getRawState() : { cards: [] };
        const cardRecords = (memState.cards || []).map((card) => ({
            id: card.id,
            kind: 'fsrs_card',
            memoryKind: 'concept',
            title: card.conceptLabel || card.front?.slice(0, 28) || '记忆卡片',
            subject: card.subject || '综合',
            content: `${card.front || ''} ${card.back || ''} ${card.variant?.front || ''}`,
            tags: buildTagsForFsrsCard(card),
            cardRef: card,
        }));

        // Unified SSOT: pull real StudyLogs entries first!
        let studyLogRecords = [];
        if (studyServices?.studyLogStore?.listEntries) {
            try {
                const entries = await studyServices.studyLogStore.listEntries({ limit: 300 });
                studyLogRecords = entries
                    .filter((e) => (e.lifecycle?.status || 'active') !== 'superseded' && (e.lifecycle?.status || 'active') !== 'archived')
                    .map((e) => ({
                        id: e.id,
                        kind: 'study_log',
                        memoryKind: e.memoryKind || 'episode',
                        lifecycle: e.lifecycle || { status: 'active' },
                        title: e.topicNameSnapshot || e.notebookName || '学习记忆',
                        subject: e.notebookName || e.agentNameSnapshot || '综合',
                        content: e.contentMarkdown || '',
                        tags: cleanTagList(e.tags || []),
                        anchors: Array.isArray(e.anchors) ? e.anchors : [],
                        createdAt: e.createdAt,
                    }));
            } catch (_err) {
                studyLogRecords = [];
            }
        }

        const seenIds = new Set(studyLogRecords.map((r) => r.id));
        const diaryRecords = (ps.customMemories || [])
            .filter((m) => !seenIds.has(m.id))
            .map((m) => ({
                id: m.id,
                kind: 'tagmemo_diary',
                memoryKind: m.memoryKind || 'episode',
                title: m.title,
                subject: m.subject || '综合',
                content: m.content,
                tags: cleanTagList(m.tags || []),
                createdAt: m.createdAt,
            }));
        return [...studyLogRecords, ...diaryRecords, ...cardRecords];
    }

    async function runWaveRecall(query = '', options = {}) {
        const ps = await ensureLoaded();
        const cfg = ps.plugins['vcp-tagmemo-wave-plugin'] || {};
        const records = await getAllCorpusRecords();
        const memState = ctx.unistudyMemory ? await ctx.unistudyMemory.getRawState() : { cards: [] };

        const recall = await runCognitiveRecall({
            query,
            records,
            fsrsCards: memState.cards || [],
            concepts: memState.concepts || [],
            topK: Number(options.topK || 6),
            mode: options.mode || 'hybrid',
            kind: options.kind || '',
            status: options.status || '',
            includeArchived: options.includeArchived === true,
            bypassGate: cfg.idfGateEnabled === false || options.bypassGate === true,
        });

        const hits = recall.hits.map((h) => ({
            id: h.id,
            kind: h.kind || 'study_log',
            memoryKind: h.memoryKind || 'episode',
            lifecycleStatus: h.lifecycle?.status || 'active',
            title: h.title,
            subject: h.subject,
            content: String(h.content || h.contentMarkdown || '').slice(0, 220),
            tags: h.tags,
            bm25Score: h.breakdown?.bm25 ?? 0,
            waveEnergy: h.breakdown?.tagWave ?? 0,
            anchorPull: h.breakdown?.anchorPull ?? 0,
            fusedScore: h.score,
            activatedTags: h.breakdown?.activatedTags || [],
            hopTraces: h.breakdown?.hopTraces || [],
            breakdown: h.breakdown || null,
        }));

        return {
            enabled: cfg.enabled !== false,
            injected: cfg.enabled !== false && hits.length > 0,
            idfGate: recall.idfGate,
            omega: recall.omega,
            graphStats: recall.graphStats,
            wave: recall.wave,
            hits,
        };
    }

    async function saveTagMemo({ title, subject = '综合', content, tags = [], kind = '' }) {
        const ps = await ensureLoaded();
        const cleanedTags = cleanTagList(tags);
        const now = Date.now();
        const dateStr = new Date(now).toISOString().slice(0, 10);
        const timeStr = new Date(now).toTimeString().slice(0, 5);
        const activeCtx = typeof getActiveTopicContext === 'function' ? getActiveTopicContext() : {};
        const finalTags = cleanedTags.length > 0 ? cleanedTags : [subject];
        const formattedContent = String(content || '').trim();

        let unifiedId = '';
        if (studyServices?.studyLogStore?.writeEntry) {
            try {
                const body = formattedContent.startsWith('[')
                    ? formattedContent
                    : `[${timeStr}] ${String(title || '学习记忆').trim()}\n${formattedContent}`;
                const written = await studyServices.studyLogStore.writeEntry({
                    agentId: activeCtx?.agentId || 'default',
                    agentNameSnapshot: subject || activeCtx?.agentName || '综合',
                    topicId: activeCtx?.topicId || 'default',
                    topicNameSnapshot: String(title || '学习记忆').trim(),
                    dateKey: dateStr,
                    notebookName: String(subject || '综合').trim(),
                    contentMarkdown: finalTags.length > 0 ? `${body}\nTag: ${finalTags.join(', ')}` : body,
                    tags: finalTags,
                    memoryKind: kind || undefined,
                    requestedToolName: 'vcp_memo_save',
                    requestedCommand: 'create',
                });
                unifiedId = written.id;
                await studyServices.diaryProjector?.projectEntry?.(written);
            } catch (_err) {
                unifiedId = '';
            }
        }

        const entry = {
            id: unifiedId || `tm_${now.toString(36)}`,
            title: String(title || '学习记忆').trim(),
            subject: String(subject || '综合').trim(),
            content: formattedContent,
            tags: finalTags,
            createdAt: now,
        };
        ps.customMemories.unshift(entry);
        await savePluginState();

        // Mirror to human-readable Markdown diary (vcp-memo / dsh-vcprag format: [HH:MM] + trailing Tag line)
        try {
            await fs.mkdir(diaryDir, { recursive: true });
            const mdLine = [
                `\n### [${timeStr}] ${entry.title} (${entry.subject})`,
                entry.content,
                `Tag: ${entry.tags.join(', ')}\n`,
            ].join('\n');
            await fs.appendFile(path.join(diaryDir, `${dateStr}.md`), mdLine, 'utf8');
        } catch {
            // Non-fatal mirror write.
        }

        await ctx.unistudyMemory?.appendTelemetry?.('vcp.tagmemo_save', `统一认知记忆写入：${entry.title}`, {
            id: entry.id,
            tags: entry.tags,
            unified: Boolean(unifiedId),
        });
        return entry;
    }

    // Native DSH Tool: vcp_memo_recall (now unified onto CognitiveRecallEngine v2!)
    ctx.tools.register(defineTool({
        name: 'vcp_memo_recall',
        description: '使用免向量混合关联检索（BM25 + 概念共现图多跳 + 核心概念锚点 + 错题状态/FSRS遗忘曲线）或正则精确搜索，跨会话召回学生历史学习记忆与易错点。',
        parameters: {
            query: { type: 'string', required: true, description: '要检索的知识点、问题或正则表达式' },
            mode: { type: 'string', enum: ['hybrid', 'bm25', 'regex', 'tag'], description: '检索模式：hybrid 混合关联（默认）、bm25 关键词、regex 精确正则、tag 仅按标签' },
            kind: { type: 'string', enum: ['episode', 'misconception', 'concept', 'insight', 'preference'], description: '可选按记忆类型过滤' },
            status: { type: 'string', enum: ['active', 'resolved'], description: '可选按状态过滤（默认活跃优先，历史已掌握自动降权）' },
            topK: { type: 'integer', description: '返回条数，默认 5' },
        },
        output: {
            schema: {
                type: 'object',
                properties: {
                    injected: { type: 'boolean', required: true },
                    hits: { type: 'array' },
                },
                additionalProperties: true,
            },
            render: (_args, value) => {
                if (value.privacyBlocked) {
                    return [{ type: 'text', text: '无痕模式已开启，已暂停检索长期学习记忆。' }];
                }
                if (!value.idfGate?.passed) {
                    return [{ type: 'text', text: `[闲聊过滤拦截] 查询未包含有效学科实词 (${value.idfGate?.reason})，跳过记忆注入以避免噪音。` }];
                }
                if (!value.hits || value.hits.length === 0) {
                    return [{ type: 'text', text: '未检索到相关学习记忆条目。' }];
                }
                const lines = value.hits.map((h, i) => (
                    `${i + 1}. [${h.subject} · ${h.lifecycleStatus === 'resolved' ? '已掌握' : (h.memoryKind === 'misconception' ? '活跃易错' : '记录')}] ${h.title}（综合分 ${h.fusedScore} | BM25=${h.bm25Score} | 图关联=${h.waveEnergy}）\n   ${h.content}\n   Tags: ${(h.tags || []).join(', ')}`
                ));
                return [{ type: 'text', text: lines.join('\n') }];
            },
        },
        isConcurrencySafe: () => true,
        async execute(args) {
            const activeCtx = typeof getActiveTopicContext === 'function' ? getActiveTopicContext() : {};
            if (activeCtx?.privacyMode === true) {
                return {
                    enabled: false,
                    injected: false,
                    privacyBlocked: true,
                    idfGate: { passed: false, reason: 'privacy-mode' },
                    hits: [],
                };
            }
            return runWaveRecall(args.query, {
                topK: args.topK || 5,
                mode: args.mode || 'hybrid',
                kind: args.kind || '',
                status: args.status || '',
            });
        },
    }));

    // Native DSH Tool: vcp_memo_save
    ctx.tools.register(defineTool({
        name: 'vcp_memo_save',
        description: '写入一条带保序 Tag 链的跨会话长期学习记忆，自动更新 Tag 共现图并同步 Markdown 日记。',
        parameters: {
            title: { type: 'string', required: true, description: '简短记忆标题' },
            subject: { type: 'string', description: '所属学科，例如 数学、语文、英语' },
            content: { type: 'string', required: true, description: '核心学习结论、错因反思或偏好' },
            tags: { type: 'array', items: { type: 'string' }, description: '有序语义标签链（优先复用已有 Tag）' },
        },
        output: {
            schema: {
                type: 'object',
                properties: {
                    saved: { type: 'boolean', required: true },
                    id: { type: 'string', required: true },
                },
                additionalProperties: true,
            },
            render: (_args, value) => [{
                type: 'text',
                text: value.privacyBlocked
                    ? (value.message || '无痕模式已开启，已暂停写入长期学习记忆。')
                    : `已写入长期记忆 #${value.id}（Tags: ${(value.tags || []).join(', ')}）`,
            }],
        },
        async execute(args) {
            const activeCtx = typeof getActiveTopicContext === 'function' ? getActiveTopicContext() : {};
            if (activeCtx?.privacyMode === true) {
                return {
                    saved: false,
                    privacyBlocked: true,
                    id: '',
                    tags: [],
                    message: '无痕模式已开启，已暂停写入长期学习记忆。',
                };
            }
            const entry = await saveTagMemo(args);
            return { saved: true, ...entry };
        },
    }));

    // Static tool discipline in System Prompt (KV-Cache friendly: dynamic per-turn recall now rides in Depth=1 MemoryThinkingTray!)
    ctx.systemPrompt.section({
        name: 'vcp:tagmemo-passive-memory',
        order: 2200,
        interpolate: false,
        text: () => {
            if (typeof getActiveTopicContext === 'function' && getActiveTopicContext()?.privacyMode === true) {
                return '【无痕模式已开启】本轮对话已暂停读取与写入任何长期学习记忆、历史话题或学情档案，请勿尝试保存记忆。';
            }
            if (!pluginState || pluginState.plugins['vcp-tagmemo-wave-plugin']?.enabled === false) {
                return '';
            }
            return '【UniStudy 主动记忆协作规范】本轮相关学习记录已附在当前提问上下文中；如需进一步查账或翻阅往期课程，请主动调用 vcp_memo_recall（混合关联/正则检索）、study_topic_memo（按目录渐进翻阅历史话题）、unistudy_daily_note（记录日记或标记易错点已掌握）或 study_profile_patch（更新学生学情档案）。';
        },
    });

    ctx.provide('vcpEcosystem');
    ctx.vcpEcosystem = {
        ensureLoaded,
        savePluginState,
        getAllCorpusRecords,
        runWaveRecall,
        saveTagMemo,
        async getPluginConfig(pluginId) {
            const ps = await ensureLoaded();
            return ps.plugins[pluginId] || null;
        },
        async setPluginEnabled(pluginId, enabled, patch = null) {
            const ps = await ensureLoaded();
            if (!ps.plugins[pluginId]) {
                throw new Error(`Unknown VCP plugin: ${pluginId}`);
            }
            const nextCfg = {
                ...ps.plugins[pluginId],
                ...(patch && typeof patch === 'object' ? patch : {}),
                ...(enabled !== undefined ? { enabled: Boolean(enabled) } : {}),
            };
            ps.plugins[pluginId] = nextCfg;
            await savePluginState();
            await ctx.unistudyMemory?.appendTelemetry?.('vcp.plugin_toggle', `${nextCfg.enabled ? '启用' : '停用'}插件：${pluginId}`, {
                pluginId,
                enabled: Boolean(nextCfg.enabled),
            });
            return ps.plugins[pluginId];
        },
        async getTagGraphStats() {
            const records = await getAllCorpusRecords();
            const graph = buildTagCooccurrenceGraph(records);
            return {
                nodeCount: graph.nodeCount,
                edgeCount: graph.edgeCount,
                recordCount: records.length,
                diaryCount: (pluginState?.customMemories || []).length,
                topTags: [...graph.nodes.values()]
                    .sort((a, b) => b.occurrences - a.occurrences)
                    .slice(0, 12)
                    .map((n) => ({ tag: n.tag, occurrences: n.occurrences, degree: n.outEdges.size })),
            };
        },
        async listPluginDescriptors() {
            const ps = await ensureLoaded();
            const graphStats = await ctx.vcpEcosystem.getTagGraphStats();
            return {
                plugins: [
                    {
                        id: 'vcp-tagmemo-wave-plugin',
                        name: '本地多维学习记忆检索',
                        description: '零向量默认本地检索：过滤日常寒暄，结合关键词匹配、知识点共现关联与 FSRS 遗忘紧迫度，从真实学习日志与复习卡中召回相关记录。',
                        tools: ['vcp_memo_recall', 'vcp_memo_save'],
                        enabled: ps.plugins['vcp-tagmemo-wave-plugin']?.enabled !== false,
                        config: ps.plugins['vcp-tagmemo-wave-plugin'],
                    },
                ],
                graphStats,
            };
        },
        async probeVcpToolbox() {
            return {
                reachable: false,
                deprecated: true,
                status: 0,
                latencyMs: 0,
                message: '外部 VCPToolBox (:6005) 桥接已下线，UniStudy 已全面采用内置本地记忆与工具引擎。',
            };
        },
    };
}
vcpTagMemoWavePlugin.inject = ['tools', 'systemPrompt', 'unistudyMemory'];
