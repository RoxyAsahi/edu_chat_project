/**
 * UniStudy 2.0 — VCP Ecosystem Cordis Plugins for DeepSeek Harness (dsh)
 *
 * Mounts 3 hot-toggleable Cordis plugins adapted directly from the DSH VCP plugin marketplace:
 *   1) `vcp-tagmemo-wave-plugin`     (reedflame40224/vcp-memo TagMemo V9.1 + YumenoSayuri/dsh-vcprag IDF Gate)
 *   2) `vcp-toolbox-bridge-plugin`   (Asaka-RUM/dsh-vcp-bridge HTTP/Bearer protocol to VCPToolBox :6005)
 *   3) `vcp-visual-synesthesia-plugin` (plolpl789/dsh-raw-html-v2 VCP visual rendering discipline)
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import {
    cleanTagList,
    buildBm25Index,
    evaluateIdfContentGate,
    scoreBm25,
    buildTagCooccurrenceGraph,
    propagateTagMemoWave,
    computeItemWaveEnergy,
} from '../tagMemoWave.mjs';

const require = createRequire(import.meta.url);
const { runCognitiveRecall } = require('../../study/cognitiveRecallEngine');

export const UPSTREAM_VCP_MARKETPLACE_CATALOG = Object.freeze([
    {
        id: 'plolpl789/dsh-raw-html-v2',
        name: 'dsh-raw-html-v2',
        stars: 98,
        role: 'VCP 视觉通感协议渲染器（Slot API 版）',
        installCmd: 'dsh plugin --profile web add github:plolpl789/dsh-raw-html-v2',
        mappedLocalPlugin: 'vcp-visual-synesthesia-plugin',
    },
    {
        id: 'YumenoSayuri/dsh-vcprag',
        name: 'dsh-vcprag',
        stars: 10,
        role: 'BM25 + 向量混合检索 · IDF 实词闸门 · 日记式记忆',
        installCmd: 'dsh plugin --profile web add github:YumenoSayuri/dsh-vcprag',
        mappedLocalPlugin: 'vcp-tagmemo-wave-plugin',
    },
    {
        id: 'reedflame40224/vcp-memo',
        name: 'vcp-memo',
        stars: 2,
        role: 'TagMemo V9.1 浪潮共现图传播零依赖 Cordis 插件',
        installCmd: 'dsh plugin --profile web add github:reedflame40224/vcp-memo',
        mappedLocalPlugin: 'vcp-tagmemo-wave-plugin',
    },
    {
        id: 'Asaka-RUM/dsh-vcp-bridge',
        name: 'dsh-vcp-bridge',
        stars: 2,
        role: 'DSH ↔ 本机 VCPToolBox :6005 万能工具与记忆桥',
        installCmd: 'dsh plugin --profile web add github:Asaka-RUM/dsh-vcp-bridge',
        mappedLocalPlugin: 'vcp-toolbox-bridge-plugin',
    },
]);

const DEFAULT_VCP_PLUGIN_CONFIG = {
    version: 1,
    plugins: {
        'vcp-tagmemo-wave-plugin': {
            enabled: true,
            passiveInjection: true,
            idfGateEnabled: true,
        },
        'vcp-visual-synesthesia-plugin': {
            enabled: true,
            preferInteractiveCards: true,
        },
        'vcp-toolbox-bridge-plugin': {
            enabled: false,
            baseUrl: 'http://127.0.0.1:6005',
            key: '',
            defaultMaid: 'Unico',
            timeoutMs: 30000,
        },
    },
    customMemories: [
        {
            id: 'tm_seed_cone_1',
            title: '圆锥体积 1/3 与半径平方缩放实验记录',
            subject: '数学',
            content: '学生通过 3D 实验室拖动半径 r 从 1.5 到 3.0，亲眼验证体积变为 4 倍，明确区分半径 r 与直径 d。',
            tags: ['圆锥', '体积公式', '半径平方律', '直径防坑', '3D实验', '立体几何'],
            createdAt: Date.now() - 86400000 * 2,
        },
        {
            id: 'tm_seed_poetry_1',
            title: '《十五夜望月》“落”字化虚为实赏析笔记',
            subject: '语文',
            content: '今夜月明人尽望，不知秋思落谁家。“落”字将抽象秋思化虚为实，与《迢迢牵牛星》叠词炼字同属期中高频考点。',
            tags: ['古诗赏析', '十五夜望月', '化虚为实', '炼字', '迢迢牵牛星', '形近字擢'],
            createdAt: Date.now() - 86400000 * 3,
        },
        {
            id: 'tm_seed_english_1',
            title: '一般过去时助动词 did 照妖镜口诀',
            subject: '英语',
            content: '疑问句与否定句中出现 did / didn\'t 后，实义动词必须打回原形（went→go, ate→eat, bought→buy），切忌双重过去式。',
            tags: ['一般过去时', 'did照妖镜', '动词原形', '不规则动词', '语法排雷'],
            createdAt: Date.now() - 86400000 * 1,
        },
        {
            id: 'tm_seed_optics_1',
            title: '凸透镜成像口诀与遮挡半透镜实验记录',
            subject: '物理',
            content: '一倍焦距分虚实、二倍焦距分大小；物近像远像变大；虚像不能落在光屏上；遮住透镜一半像仍完整但变暗。',
            tags: ['凸透镜', '实像与虚像', '焦距分界', '物近像远像变大', '光路实验', '初中物理'],
            createdAt: Date.now() - 86400000 * 1,
        },
        {
            id: 'tm_seed_elem_cr_1',
            title: '小学数学“鸡兔同笼”假设法与倒扣分迁移笔记',
            subject: '小学数学',
            content: '假设全是鸡，差脚数除以 (4-2) 算出的一定是兔子数量（假鸡得兔）；迁移到竞赛倒扣分题时分差要相加。',
            tags: ['鸡兔同笼', '假设法', '脚数差', '假鸡得兔', '小学数学'],
            createdAt: Date.now() - 86400000 * 2,
        },
        {
            id: 'tm_seed_high_deriv_1',
            title: '高中导数极值变号判定与 x³ 反例备忘',
            subject: '高中数学',
            content: 'f\'(x₀)=0 只是极值必要条件而非充分条件，f(x)=x³ 在 x=0 两侧导数恒正不变号故无极值；三次函数有极值需 Δ>0。',
            tags: ['导数', '极值判定', '切线斜率', '驻点变号', '高中数学', '高考压轴'],
            createdAt: Date.now() - 86400000 * 1,
        },
        {
            id: 'tm_seed_uni_paper_1',
            title: '科研论文精读：Split-before-Fit 防数据泄露与消融规范',
            subject: '大学科研',
            content: '归一化与 IDF 统计必须在划分 Train/Test 后仅在训练集 fit；消融实验用于验证每个子模块的独立净贡献。',
            tags: ['论文精读', '数据泄露', '消融实验', '控制变量', '科研规范'],
            createdAt: Date.now() - 86400000 * 1,
        },
    ],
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

/**
 * Format VCPToolBox `/v1/human/tool` request body (exact VCP wire protocol with delimiter guard).
 */
export function buildVcpToolRequestBody(toolName, params = {}) {
    const sanitize = (v) => String(v ?? '').replace(/「始」|「末」/g, '');
    const lines = ['<<<[TOOL_REQUEST]>>>'];
    lines.push(`tool_name:「始」${sanitize(toolName)}「末」,`);
    const entries = Object.entries(params || {});
    entries.forEach(([k, v], idx) => {
        const comma = idx < entries.length - 1 ? ',' : '';
        lines.push(`${sanitize(k)}:「始」${sanitize(v)}「末」${comma}`);
    });
    lines.push('<<<[END_TOOL_REQUEST]>>>');
    return lines.join('\n');
}

export function buildTagsForFsrsCard(card = {}) {
    const base = [];
    if (card.subject) base.push(...String(card.subject).split(/[·\s/]+/).filter(Boolean));
    if (card.conceptLabel) base.push(card.conceptLabel);
    if (Array.isArray(card.misconceptionTags)) base.push(...card.misconceptionTags);
    if (card.sourceRef?.docName) base.push(card.sourceRef.docName.replace(/\.[^.]+$/, ''));

    // Enrich with structured domain tags so co-occurrence links FSRS cards & TagMemo diaries seamlessly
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
 * Shared VCP Ecosystem state manager + Cordis Plugin 1: `vcp-tagmemo-wave-plugin`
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
                const loaded = await readJsonSafe(configFile, DEFAULT_VCP_PLUGIN_CONFIG);
                const loadedMemories = Array.isArray(loaded?.customMemories) && loaded.customMemories.length > 0
                    ? [...loaded.customMemories]
                    : structuredClone(DEFAULT_VCP_PLUGIN_CONFIG.customMemories);
                // Seamlessly merge newly added subject seed diaries (e.g. physics optics) without overwriting user memories
                for (const seedMemo of DEFAULT_VCP_PLUGIN_CONFIG.customMemories) {
                    if (!loadedMemories.some((m) => m.id === seedMemo.id)) {
                        loadedMemories.push(structuredClone(seedMemo));
                    }
                }
                pluginState = {
                    version: 1,
                    plugins: {
                        ...structuredClone(DEFAULT_VCP_PLUGIN_CONFIG.plugins),
                        ...(loaded?.plugins || {}),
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
        description: '按 VCP TagMemo 规范写入一条带保序 Tag 链的跨会话长期学习记忆，自动更新 Tag 共现图并同步 Markdown 日记。',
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
            render: (_args, value) => [{ type: 'text', text: `已写入 VCP TagMemo 记忆 #${value.id}（Tags: ${(value.tags || []).join(', ')}）` }],
        },
        async execute(args) {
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
        isVisualSynesthesiaEnabled: () => pluginState?.plugins?.['vcp-visual-synesthesia-plugin']?.enabled !== false,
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
            if (typeof nextCfg.baseUrl === 'string') {
                nextCfg.baseUrl = nextCfg.baseUrl.trim().replace(/\/+$/, '') || 'http://127.0.0.1:6005';
            }
            ps.plugins[pluginId] = nextCfg;
            await savePluginState();
            await ctx.unistudyMemory?.appendTelemetry?.('vcp.plugin_toggle', `${nextCfg.enabled ? '启用' : '停用'}插件：${pluginId}`, {
                pluginId,
                enabled: Boolean(nextCfg.enabled),
            });
            return ps.plugins[pluginId];
        },
        async updateBridgeConfig(patch = {}) {
            const ps = await ensureLoaded();
            const current = ps.plugins['vcp-toolbox-bridge-plugin'] || {};
            ps.plugins['vcp-toolbox-bridge-plugin'] = {
                ...current,
                ...(patch.baseUrl !== undefined ? { baseUrl: String(patch.baseUrl).trim().replace(/\/+$/, '') } : {}),
                ...(patch.key !== undefined ? { key: String(patch.key).trim() } : {}),
                ...(patch.enabled !== undefined ? { enabled: Boolean(patch.enabled) } : {}),
                ...(patch.defaultMaid !== undefined ? { defaultMaid: String(patch.defaultMaid).trim() || 'Unico' } : {}),
            };
            await savePluginState();
            return ps.plugins['vcp-toolbox-bridge-plugin'];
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
                        name: 'VCP TagMemo V9.1 浪潮记忆与 IDF 闸门',
                        upstreamRepo: 'reedflame40224/vcp-memo + YumenoSayuri/dsh-vcprag',
                        description: '零依赖非对称 Tag 共现图多跳浪潮传播 + 中文 BM25 & IDF 实词闸门（闲聊自动拦截，零噪音注入），并与 FSRS-4.5 遗忘曲线深度融合。',
                        tools: ['vcp_memo_recall', 'vcp_memo_save'],
                        enabled: ps.plugins['vcp-tagmemo-wave-plugin']?.enabled !== false,
                        config: ps.plugins['vcp-tagmemo-wave-plugin'],
                    },
                    {
                        id: 'vcp-visual-synesthesia-plugin',
                        name: 'VCP 视觉通感交互卡片协议',
                        upstreamRepo: 'plolpl789/dsh-raw-html-v2',
                        description: '对齐 dsh-raw-html-v2 协议，动态向 SystemPrompt 注入高表现力学习卡片规范，支持几何/物理/古诗内联 HTML/SVG/KaTeX 沙盒渲染。',
                        tools: ['systemPrompt:vcp:visual-synesthesia-protocol'],
                        enabled: ps.plugins['vcp-visual-synesthesia-plugin']?.enabled !== false,
                        config: ps.plugins['vcp-visual-synesthesia-plugin'],
                    },
                    {
                        id: 'vcp-toolbox-bridge-plugin',
                        name: 'VCPToolBox (:6005) 本机外挂插件桥',
                        upstreamRepo: 'Asaka-RUM/dsh-vcp-bridge',
                        description: '通过 HTTP Bearer + VCP 定界符协议直连本机 VCPToolBox，按需扩展 300+ 工具；未启动时自动降级离线运行。',
                        tools: ['vcp_toolbox_status', 'vcp_toolbox_call'],
                        enabled: Boolean(ps.plugins['vcp-toolbox-bridge-plugin']?.enabled),
                        config: ps.plugins['vcp-toolbox-bridge-plugin'],
                    },
                ],
                graphStats,
                upstreamCatalog: UPSTREAM_VCP_MARKETPLACE_CATALOG,
            };
        },
    };
}
vcpTagMemoWavePlugin.inject = ['tools', 'systemPrompt', 'unistudyMemory'];

/**
 * Cordis Plugin 2: `vcp-toolbox-bridge-plugin` (Asaka-RUM/dsh-vcp-bridge protocol)
 */
export function vcpToolboxBridgePlugin(ctx, config = {}) {
    const { dsh } = config;
    const { defineTool } = dsh;

    async function probeVcpToolbox(override = {}) {
        const cfg = (await ctx.vcpEcosystem.getPluginConfig('vcp-toolbox-bridge-plugin')) || {};
        const baseUrl = String(override.baseUrl || cfg.baseUrl || 'http://127.0.0.1:6005').replace(/\/+$/, '');
        const key = String(override.key !== undefined ? override.key : (cfg.key || '')).trim();
        const started = Date.now();
        try {
            const headers = key ? { Authorization: `Bearer ${key}` } : {};
            const res = await fetch(`${baseUrl}/v1/models`, {
                method: 'GET',
                headers,
                signal: AbortSignal.timeout(4500),
            });
            const latencyMs = Date.now() - started;
            if (!res.ok) {
                return {
                    reachable: false,
                    baseUrl,
                    status: res.status,
                    latencyMs,
                    message: `VCPToolBox 返回 HTTP ${res.status}（请检查 Key 或服务状态）`,
                };
            }
            const json = await res.json().catch(() => ({}));
            const modelCount = Array.isArray(json?.data) ? json.data.length : 0;
            return {
                reachable: true,
                baseUrl,
                status: res.status,
                latencyMs,
                modelCount,
                message: `已连通 VCPToolBox (${baseUrl})，延迟 ${latencyMs}ms，发现 ${modelCount} 个上游模型路由。`,
            };
        } catch (error) {
            return {
                reachable: false,
                baseUrl,
                status: 0,
                latencyMs: Date.now() - started,
                message: `未检测到运行中的 VCPToolBox (${baseUrl})：${error.message}（不影响 UniStudy 独立离线运行）`,
            };
        }
    }

    async function callVcpTool(toolName, params = {}) {
        const cfg = (await ctx.vcpEcosystem.getPluginConfig('vcp-toolbox-bridge-plugin')) || {};
        if (!cfg.enabled) {
            return {
                ok: false,
                message: 'vcp-toolbox-bridge-plugin 当前处于关闭状态，请在「⚡ dsh → VCP 插件中心」中开启并配置 VCPToolBox 地址。',
            };
        }
        const baseUrl = String(cfg.baseUrl || 'http://127.0.0.1:6005').replace(/\/+$/, '');
        const bodyText = buildVcpToolRequestBody(toolName, params);
        const headers = {
            'Content-Type': 'text/plain; charset=utf-8',
            ...(cfg.key ? { Authorization: `Bearer ${cfg.key}` } : {}),
        };
        try {
            const res = await fetch(`${baseUrl}/v1/human/tool`, {
                method: 'POST',
                headers,
                body: bodyText,
                signal: AbortSignal.timeout(Number(cfg.timeoutMs || 30000)),
            });
            const text = await res.text();
            return {
                ok: res.ok,
                status: res.status,
                output: text.slice(0, 4000),
                message: res.ok ? `VCP 工具 ${toolName} 执行完成。` : `VCP 工具调用失败 (HTTP ${res.status})`,
            };
        } catch (error) {
            return {
                ok: false,
                status: 0,
                output: '',
                message: `无法连接 VCPToolBox (${baseUrl})：${error.message}`,
            };
        }
    }

    ctx.tools.register(defineTool({
        name: 'vcp_toolbox_status',
        description: '检查本机或远程 VCPToolBox (:6005) 的连通性状态。',
        parameters: {},
        output: {
            schema: {
                type: 'object',
                properties: {
                    reachable: { type: 'boolean', required: true },
                    message: { type: 'string', required: true },
                },
                additionalProperties: true,
            },
            render: (_args, value) => [{ type: 'text', text: value.message }],
        },
        isConcurrencySafe: () => true,
        async execute() {
            return probeVcpToolbox();
        },
    }));

    ctx.tools.register(defineTool({
        name: 'vcp_toolbox_call',
        description: '通过 dsh-vcp-bridge 协议调用本机 VCPToolBox 的 300+ 外挂插件（如 SciCalculator / BrowserSearch / DailyNote）。',
        parameters: {
            toolName: { type: 'string', required: true, description: 'VCPToolBox 插件名，如 SciCalculator' },
            params: { type: 'object', additionalProperties: true, description: '传给该 VCP 插件的键值参数' },
        },
        output: {
            schema: {
                type: 'object',
                properties: {
                    ok: { type: 'boolean', required: true },
                    message: { type: 'string', required: true },
                },
                additionalProperties: true,
            },
            render: (_args, value) => [{ type: 'text', text: value.output || value.message }],
        },
        async execute(args) {
            return callVcpTool(args.toolName, args.params || {});
        },
    }));

    ctx.vcpEcosystem.probeVcpToolbox = probeVcpToolbox;
    ctx.vcpEcosystem.callVcpTool = callVcpTool;
}
vcpToolboxBridgePlugin.inject = ['tools', 'vcpEcosystem'];

/**
 * Cordis Plugin 3: `vcp-visual-synesthesia-plugin` (aligned with plolpl789/dsh-raw-html-v2)
 */
export function vcpVisualSynesthesiaPlugin(ctx) {
    ctx.systemPrompt.section({
        name: 'vcp:visual-synesthesia-protocol',
        order: 2300,
        interpolate: false,
        text: () => {
            // Checked dynamically at every prompt assembly so hot-toggle works immediately without restart!
            return ctx.vcpEcosystem?.isVisualSynesthesiaEnabled?.() === false
                ? ''
                : [
                    '【VCP 视觉通感协议 · 高表现力学习卡片】',
                    '当讲解几何空间变换、物理受力过程、函数图像或古诗意象结构，且可视化卡片明显优于纯文本时，可直接输出干净、内联样式作用域化的 HTML/SVG/KaTeX 交互式学习卡片（兼容 UniStudy 安全沙盒渲染管线）。',
                ].join('\n');
        },
    });
}
vcpVisualSynesthesiaPlugin.inject = ['systemPrompt', 'vcpEcosystem'];
