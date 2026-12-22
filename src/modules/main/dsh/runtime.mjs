import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import { loadDshPackages, resolveDshRoot } from './dshPackages.mjs';
import { createCompilerLlmCaller } from './compilerLlmClient.mjs';
import { createUnistudyLlmAdapter } from './unistudyLlmAdapter.mjs';
import { summarizeLabEffectiveness } from './labEffectiveness.mjs';
import {
    buildEnrichedSkillList,
    deleteCustomSkillFile,
    mountEduSkillsProvider,
    saveCustomSkillFile,
    validateSkillSlug,
} from './eduSkills.mjs';
import {
    unistudyKnowledgeBasePlugin,
    unistudyMemoryPlugin,
    unistudyQuestPlugin,
} from './plugins/studyDomainPlugins.mjs';
import {
    vcpTagMemoWavePlugin,
} from './plugins/vcpEcosystemPlugins.mjs';
import {
    TUTOR_PERSONA_SECTION_NAME,
    TUTOR_PERSONA_SECTION_ORDER,
    tutorPersonaFor,
} from './tutorPersona.mjs';

const require = createRequire(import.meta.url);
const {
    parseToolRequests,
    stripToolArtifacts,
} = require('../study/toolProtocol');
const { resolveContextWindow, isLocalModelEndpoint, MIN_CONTEXT_WINDOW } = require('../utils/contextWindow');
const { probeLocalContextWindow } = require('../utils/localContextProbe');
const { resolveExecutionConfig } = require('../utils/modelService');

const MOUNTED_PLUGINS = [
    '@deepseek-ai/cordis',
    '@deepseek-ai/dsh-llm',
    '@deepseek-ai/dsh-llm-retry',
    '@deepseek-ai/dsh-token-meter',
    '@deepseek-ai/dsh-session',
    '@deepseek-ai/dsh-session-persistence-jsonl',
    '@deepseek-ai/dsh-session-projection',
    '@deepseek-ai/dsh-session-stats',
    '@deepseek-ai/dsh-session-turn-outline',
    '@deepseek-ai/dsh-session-checkpoint-policy',
    '@deepseek-ai/dsh-message-feedback',
    '@deepseek-ai/dsh-system-prompt',
    '@deepseek-ai/dsh-tools',
    '@deepseek-ai/dsh-tool-call-timeout-policy',
    '@deepseek-ai/dsh-repeat-tool-reminder',
    '@deepseek-ai/dsh-compaction-tool-result-pruner',
    '@deepseek-ai/dsh-compaction-basic',
    '@deepseek-ai/dsh-compaction-image-offload',
    '@deepseek-ai/dsh-user-questions',
    '@deepseek-ai/dsh-tool-ask-user',
    '@deepseek-ai/dsh-goal',
    '@deepseek-ai/dsh-tool-goal',
    '@deepseek-ai/dsh-goal-round-driver',
    '@deepseek-ai/dsh-plan-mode',
    '@deepseek-ai/dsh-tool-todo',
    '@deepseek-ai/dsh-skill',
    '@deepseek-ai/dsh-skill-filesystem',
    '@deepseek-ai/dsh-tool-skill',
    '@deepseek-ai/dsh-time-context',
    '@deepseek-ai/dsh-subagent',
    '@deepseek-ai/dsh-subagent-spawn-in-process',
    '@deepseek-ai/dsh-subagent-fork-in-process',
    '@deepseek-ai/dsh-tool-subagent',
    '@deepseek-ai/dsh-experimental-agent-team',
    '@deepseek-ai/dsh-experimental-tool-agent-team',
    '@deepseek-ai/dsh-agent',
    '@deepseek-ai/dsh-agent-loop',
    'unistudy-edu-skills-plugin',
    'unistudy-kb-grounding-plugin',
    'unistudy-memory-fsrs-plugin',
    'unistudy-quest-lab-plugin',
    'vcp-tagmemo-wave-plugin',
];

const REGISTERED_TOOLS = [
    'ask_user_question',
    'exit_plan_mode',
    'todo_write',
    'skill',
    'get_goal',
    'create_goal',
    'update_goal',
    'study_subagent',
    'spawn_teammate',
    'list_agents',
    'send_message',
    'wait_agent',
    'interrupt_agent',
    'team_task_create',
    'team_task_list',
    'team_task_get',
    'team_task_update',
    'unistudy_kb_search',
    'unistudy_math_verify',
    'unistudy_daily_note',
    'study_topic_memo',
    'study_profile_patch',
    'unistudy_fsrs_schedule',
    'unistudy_record_lab_telemetry',
    'vcp_memo_recall',
    'vcp_memo_save',
];

const UNISTUDY_EDU_TEAM_POLICY = [
    '在 UniStudy 教研协作团模式下，各位成员为不同学科教研专家（如错因诊断师、变式命题与验算师、笔记导图整理师），共享同一份课题资料库与共享任务板。',
    '仅当学习者明确发起 /team 或要求多专家协作会诊时才组建教研团队；普通单导师辅导不要擅自创建成员。',
    '成员之间通过 team_task_create / team_task_list / team_task_update 拆分并认领教研子任务，借助 unistudy_kb_search、unistudy_math_verify、study_topic_memo 完成专业教研工作，再用 send_message 向主导师汇报精炼结论。',
].join('\n');

const UNISTUDY_SUBAGENT_PERSONA = [
    '你是 UniStudy 教研子智能体（进程内子智能体）。',
    '职责：在独立隔离上下文中快速完成专项任务（如编制同考点变式题、逐步验算学生错题、提炼长文档考点提纲），不进行闲聊寒暄，只向主导师 Unico 返回精准、结构化、可直接使用的教研结果。',
].join('\n');

const UNISTUDY_PLAN_MODE_POLICY = [
    '当前处于 UniStudy 教学计划模式（教学计划模式）。',
    '请先围绕学习者的目标、当前薄弱点和资料内容，拆解清晰的分步学习方案（前置诊断 → 核心推导 → 易错防坑 → 随堂检测），暂不直接代写全部答案。',
    '你可以使用 todo_write 列出分步学习清单；当完整学习计划准备好后，调用 exit_plan_mode 工具（以 # 标题开头的 Markdown 提交完整计划）等待学习者确认后再执行。',
].join('\n');

function sanitizeIdPart(raw = '', fallback = 'default') {
    const cleaned = String(raw || '').trim().replace(/[^a-zA-Z0-9_-]/g, '_');
    return cleaned || fallback;
}

export function buildTopicSessionId(agentId = 'default', topicId = 'default') {
    return `unistudy__${sanitizeIdPart(agentId)}__${sanitizeIdPart(topicId)}`;
}

function normalizeUserContentToBlocks(content) {
    if (typeof content === 'string') {
        return [{ type: 'text', text: content }];
    }
    if (Array.isArray(content)) {
        const blocks = [];
        for (const part of content) {
            if (part?.type === 'text' && typeof part.text === 'string') {
                blocks.push({ type: 'text', text: part.text });
            } else if (part?.type === 'image_url' && part.image_url?.url) {
                const url = String(part.image_url.url);
                const match = url.match(/^data:([^;]+);base64,(.+)$/i);
                if (match) {
                    blocks.push({ type: 'image', mediaType: match[1], data: match[2] });
                } else {
                    blocks.push({ type: 'text', text: `[图片附件: ${url}]` });
                }
            }
        }
        return blocks.length > 0 ? blocks : [{ type: 'text', text: '' }];
    }
    return [{ type: 'text', text: String(content || '') }];
}

function splitPreprocessedMessages(messages = []) {
    const systemTexts = [];
    const nonSystem = [];
    for (const msg of Array.isArray(messages) ? messages : []) {
        if (!msg || typeof msg !== 'object') continue;
        if (msg.role === 'system') {
            const text = typeof msg.content === 'string'
                ? msg.content.trim()
                : (Array.isArray(msg.content) ? msg.content.map((p) => p?.text || '').join('\n').trim() : '');
            if (text) systemTexts.push(text);
        } else {
            nonSystem.push(msg);
        }
    }

    let lastUserIndex = -1;
    for (let i = nonSystem.length - 1; i >= 0; i -= 1) {
        if (nonSystem[i].role === 'user') {
            lastUserIndex = i;
            break;
        }
    }

    const lastUserMessage = lastUserIndex >= 0 ? nonSystem[lastUserIndex] : null;
    const prefixMessages = lastUserIndex > 0 ? nonSystem.slice(0, lastUserIndex) : [];

    return {
        systemPromptText: systemTexts.join('\n\n').trim(),
        prefixMessages,
        lastUserMessage,
    };
}

function safeSendStream(webContents, channel, payload) {
    if (!webContents || typeof webContents.send !== 'function') {
        return;
    }
    if (typeof webContents.isDestroyed === 'function' && webContents.isDestroyed()) {
        return;
    }
    webContents.send(channel, payload);
}

export async function createUnistudyDshRuntime(options = {}) {
    const dataRoot = path.resolve(options.dataRoot || path.join(process.cwd(), '.tmp', 'dsh-data'));
    const sessionsRoot = path.join(dataRoot, 'DshSessions');
    const exportsDir = path.join(dataRoot, 'DshLearningState', 'exports');
    const skillsRoot = path.join(dataRoot, 'Skills');
    await fs.mkdir(sessionsRoot, { recursive: true });
    await fs.mkdir(exportsDir, { recursive: true });
    await fs.mkdir(skillsRoot, { recursive: true });

    const dsh = await loadDshPackages(options.dshRoot || '');
    const {
        Context,
        TimerService,
        LlmRuntime,
        LlmAdapter,
        llmRetryPlugin,
        TokenMeter,
        createUserMessage,
        SessionStore,
        SessionId,
        JsonlSessionPersistence,
        SessionProjectionRegistry,
        sessionStatsPlugin,
        sessionTurnOutlinePlugin,
        sessionCheckpointPolicyPlugin,
        MessageFeedbackService,
        SystemPrompt,
        ToolRuntime,
        timeoutPolicyPlugin,
        repeatToolReminderPlugin,
        ToolResultPruner,
        BasicCompactionEngine,
        compactionImageOffloadPlugin,
        UserQuestionService,
        UserQuestionError,
        toolAskUser,
        GoalService,
        toolGoalPlugin,
        goalRoundDriverPlugin,
        PlanModeController,
        toolTodoPlugin,
        SkillRegistry,
        skillFilesystemPlugin,
        toolSkillPlugin,
        timeContextPlugin,
        SubagentRuntime,
        subagentSpawnInProcessPlugin,
        subagentForkInProcessPlugin,
        toolSubagentPlugin,
        TeamService,
        toolAgentTeamPlugin,
        AgentRegistry,
        AgentLoop,
    } = dsh;

    const ctx = new Context();
    await ctx.plugin(TimerService);
    await ctx.plugin(LlmRuntime);
    await ctx.plugin(SessionStore);
    await ctx.plugin(JsonlSessionPersistence, { root: sessionsRoot, compression: 'none' });
    await ctx.plugin(SessionProjectionRegistry);
    if (sessionStatsPlugin) await ctx.plugin(sessionStatsPlugin);
    if (sessionTurnOutlinePlugin) await ctx.plugin(sessionTurnOutlinePlugin);
    if (MessageFeedbackService) await ctx.plugin(MessageFeedbackService, { maxNoteBytes: 4096 });
    await ctx.plugin(TokenMeter);
    await ctx.plugin(ToolResultPruner);
    await ctx.plugin(BasicCompactionEngine, { auto: false, maxTokens: 4096 });
    await ctx.plugin(SystemPrompt, {
        includeHarnessIdentity: false,
        includeRuntimeContext: false,
    });
    await ctx.plugin(ToolRuntime, { mode: 'native' });
    if (sessionCheckpointPolicyPlugin) await ctx.plugin(sessionCheckpointPolicyPlugin);
    await ctx.plugin(timeoutPolicyPlugin);
    await ctx.plugin(repeatToolReminderPlugin, { thresholds: [3, 5, 8] });
    await ctx.plugin(UserQuestionService);
    await ctx.plugin(toolAskUser);
    await ctx.plugin(GoalService);
    await ctx.plugin(PlanModeController, { section: UNISTUDY_PLAN_MODE_POLICY });
    await ctx.plugin(toolTodoPlugin, { allowParallelInProgress: false });
    await ctx.plugin(AgentRegistry);
    if (compactionImageOffloadPlugin) await ctx.plugin(compactionImageOffloadPlugin);
    // Safety fence registered BEFORE goal-round-driver: keeps study goals disarmed
    // unless the learner explicitly enables autonomous multi-round progression.
    const autonomousGoalSessions = new Set();
    const offGoalSafetyFence = ctx.on('goal/changed', ({ agent }) => {
        if (!agent) return;
        const sidStr = String(agent.id || '');
        if (!sidStr || autonomousGoalSessions.has(sidStr)) {
            return;
        }
        try {
            const g = ctx.goals.get(agent);
            if (g?.activation === 'armed') {
                ctx.goals.disarm(agent);
            }
        } catch (_err) {
            // Ignore if already disarmed.
        }
    });
    if (toolGoalPlugin) await ctx.plugin(toolGoalPlugin, { blockedAfterConsecutiveRounds: 3 });
    if (goalRoundDriverPlugin) await ctx.plugin(goalRoundDriverPlugin);
    if (timeContextPlugin) await ctx.plugin(timeContextPlugin, { refreshIntervalMs: 600_000 });
    let eduSkillsHandle = null;
    if (SkillRegistry) {
        await ctx.plugin(SkillRegistry);
        if (skillFilesystemPlugin) {
            await ctx.plugin(skillFilesystemPlugin, {
                includeDefaultRoots: false,
                customSkillDirs: [skillsRoot],
                watch: false,
            });
        }
        eduSkillsHandle = mountEduSkillsProvider(ctx.skills, skillsRoot);
        if (toolSkillPlugin) {
            await ctx.plugin(toolSkillPlugin, { catalogDescriptionMaxLength: 260 });
        }
    }
    await ctx.plugin(SubagentRuntime);
    await ctx.plugin(subagentSpawnInProcessPlugin, { providerName: 'spawn' });
    if (subagentForkInProcessPlugin) {
        await ctx.plugin(subagentForkInProcessPlugin, { providerName: 'fork' });
    }
    await ctx.plugin(toolSubagentPlugin, {
        provider: 'spawn',
        toolName: 'study_subagent',
        enableRunInBackground: false,
        maxDepth: 1,
        persona: UNISTUDY_SUBAGENT_PERSONA,
    });
    if (TeamService) {
        await ctx.plugin(TeamService, { maxMembers: 6, maxTasks: 32 });
        if (toolAgentTeamPlugin) {
            await ctx.plugin(toolAgentTeamPlugin, { freshProvider: 'spawn', forkProvider: 'fork' });
        }
    }
    ctx.systemPrompt.section({
        name: 'unistudy:edu-team-policy',
        order: 96,
        interpolate: false,
        text: UNISTUDY_EDU_TEAM_POLICY,
    });
    await ctx.plugin(llmRetryPlugin);
    await ctx.plugin(AgentLoop, { agents: [] });

    const llmAdapter = createUnistudyLlmAdapter(LlmAdapter, {
        mockStreamHandler: options.mockStreamHandler,
    });
    ctx.llm.registerAdapter(['unistudy-openai'], llmAdapter);

    // Live handles keyed by SessionId string
    const agentHandles = new Map();
    const agentSystemPromptOverrides = new Map();
    // Agent name per topic session: picks the tutor or the general persona.
    const topicAgentNames = new Map();
    const activeTurnMap = new Map();
    const activeSessionStreamTargets = new Map();
    const pendingUserQuestions = new Map();
    let userQuestionSeq = 0;
    let activeTopicContext = {};
    let latestUserQuery = '';

    const dispatchUserQuestionRequest = async (request) => {
        const sidString = request?.agent ? String(request.agent.id) : '';
        const target = sidString ? activeSessionStreamTargets.get(sidString) : null;
        if (!target || !target.webContents) {
            throw new UserQuestionError('no active renderer stream target for ask_user_question', 'NO_PROVIDER');
        }
        const questionId = `dsh_uq_${Date.now()}_${++userQuestionSeq}`;
        return new Promise((resolve, reject) => {
            const onAbort = () => {
                pendingUserQuestions.delete(questionId);
                reject(new UserQuestionError('ask_user_question was aborted', 'ASK_ABORTED'));
            };
            if (request.signal) {
                if (request.signal.aborted) {
                    onAbort();
                    return;
                }
                request.signal.addEventListener('abort', onAbort, { once: true });
            }
            const cleanup = () => {
                pendingUserQuestions.delete(questionId);
                if (request.signal) {
                    request.signal.removeEventListener('abort', onAbort);
                }
            };
            pendingUserQuestions.set(questionId, {
                questionId,
                sessionId: sidString,
                requestId: target.requestId,
                questions: request.questions,
                resolve(answer) {
                    cleanup();
                    resolve(answer);
                },
                reject(error) {
                    cleanup();
                    reject(error);
                },
            });
            safeSendStream(target.webContents, target.streamChannel, {
                type: 'user_question_request',
                requestId: target.requestId,
                context: target.context,
                questionId,
                sessionId: sidString,
                questions: request.questions,
            });
        });
    };

    // Register official provider / waterfall answerer for @deepseek-ai/dsh-user-questions (supports both built & newer dsh)
    if (typeof ctx.userQuestions?.registerProvider === 'function') {
        ctx.userQuestions.registerProvider({
            ask: dispatchUserQuestionRequest,
        });
    } else {
        ctx.on('user-questions/request', async (request, next) => {
            const sidString = request?.agent ? String(request.agent.id) : '';
            if (!sidString || !activeSessionStreamTargets.has(sidString)) {
                return next();
            }
            return dispatchUserQuestionRequest(request);
        }, { global: true });
    }

    const getTopicAgent = (agentId, topicId) => {
        const sid = buildTopicSessionId(agentId, topicId);
        return agentHandles.get(sid)?.agent || null;
    };

    const invokeCompilerLlm = createCompilerLlmCaller({
        readSettings: typeof options.settingsManager?.readSettings === 'function'
            ? () => options.settingsManager.readSettings()
            : null,
        logger: console,
    });

    const resolvedKnowledgeBase = options.knowledgeBase || options.studyServices?.knowledgeBase || null;

    await ctx.plugin(unistudyKnowledgeBasePlugin, {
        dsh,
        knowledgeBase: resolvedKnowledgeBase,
        getActiveTopicContext: () => activeTopicContext,
    });

    await ctx.plugin(unistudyMemoryPlugin, {
        dsh,
        dataRoot,
        studyServices: options.studyServices || null,
        getActiveTopicContext: () => activeTopicContext,
    });

    await ctx.plugin(unistudyQuestPlugin, {
        dsh,
        dataRoot,
        studyServices: options.studyServices || null,
        knowledgeBase: resolvedKnowledgeBase,
        getActiveTopicContext: () => activeTopicContext,
        getTopicAgent,
        invokeCompilerLlm,
    });

    await ctx.plugin(vcpTagMemoWavePlugin, {
        dsh,
        dataRoot,
        studyServices: options.studyServices || null,
        getActiveTopicContext: () => activeTopicContext,
        getLatestUserQuery: () => latestUserQuery,
    });

    // Bridge live FSRS-6 cards, concept mastery & auxiliary Dream LLM into unified StudyServices
    options.studyServices?.setFsrsProvider?.(async () => {
        const raw = await ctx.unistudyMemory?.getRawState?.();
        return {
            cards: Array.isArray(raw?.cards) ? raw.cards : [],
            concepts: Array.isArray(raw?.concepts) ? raw.concepts : [],
        };
    });
    options.studyServices?.setDreamLlmProvider?.(invokeCompilerLlm);

    await ctx.vcpEcosystem.ensureLoaded();

    // Observe real DSH in-process subagent delegations for Inspector Trajectory & Telemetry
    ctx.on('subagent/start', (info) => {
        void ctx.unistudyMemory?.appendTelemetry?.(
            'subagent.start',
            `启动教研子智能体 (${info?.provider || 'spawn'} · ${String(info?.id || '').slice(0, 24)})`,
            { runId: info?.runId, childId: info?.id, provider: info?.provider },
        );
    }, { global: true });

    ctx.on('subagent/end', (info) => {
        void ctx.unistudyMemory?.appendTelemetry?.(
            'subagent.end',
            `教研子智能体完成 (${info?.stopReason || 'completed'} · ${String(info?.id || '').slice(0, 24)})`,
            { runId: info?.runId, childId: info?.id, stopReason: info?.stopReason },
        );
    }, { global: true });

    async function getOrCreateTopicHandle({ agentId, topicId, model }) {
        const sidString = buildTopicSessionId(agentId, topicId);
        const existing = agentHandles.get(sidString);
        if (existing) {
            return existing;
        }

        const sid = SessionId(sidString);
        const persistedList = await ctx.sessionPersistence.list().catch(() => []);
        const hasPersisted = Array.isArray(persistedList) && persistedList.some((item) => (
            item?.id === sidString || item?.header?.id === sidString
        ));

        const setupAgent = (agentCtx) => {
            // Constant text ahead of the topic prompt: keeps the prompt prefix cacheable.
            agentCtx.systemPrompt.section({
                name: TUTOR_PERSONA_SECTION_NAME,
                order: TUTOR_PERSONA_SECTION_ORDER,
                interpolate: false,
                text: () => tutorPersonaFor(topicAgentNames.get(sidString) || ''),
            });
            agentCtx.systemPrompt.section({
                name: 'unistudy:topic-system-prompt',
                order: 100,
                interpolate: false,
                text: () => agentSystemPromptOverrides.get(sidString) || '',
            });
            agentCtx.systemPrompt.section({
                name: 'unistudy:active-goal',
                order: 115,
                interpolate: false,
                text: () => {
                    const liveHandle = agentHandles.get(sidString);
                    if (!liveHandle?.agent) return '';
                    try {
                        const goal = ctx.goals.get(liveHandle.agent);
                        if (!goal || goal.phase === 'complete') return '';
                        const phaseHint = goal.phase === 'paused' ? '（当前已暂停，按常规对话回应即可）' : '（进行中，请围绕该目标循序渐进引导）';
                        return `[当前学习目标 ${phaseHint}]\n${goal.objective}`;
                    } catch (_err) {
                        return '';
                    }
                },
            });
        };

        let handle;
        if (hasPersisted) {
            try {
                handle = await ctx.agents.resume({
                    resumeSessionId: sid,
                    agentOptions: {
                        provider: 'unistudy-openai',
                        model: model || 'unistudy-default',
                    },
                    setup: setupAgent,
                });
            } catch (_resumeErr) {
                handle = await ctx.agents.create({
                    sessionId: sid,
                    meta: { cwd: sessionsRoot },
                    agentOptions: {
                        provider: 'unistudy-openai',
                        model: model || 'unistudy-default',
                    },
                    setup: setupAgent,
                });
            }
        } else {
            handle = await ctx.agents.create({
                sessionId: sid,
                meta: { cwd: sessionsRoot },
                agentOptions: {
                    provider: 'unistudy-openai',
                    model: model || 'unistudy-default',
                },
                setup: setupAgent,
            });
        }

        agentHandles.set(sidString, handle);
        return handle;
    }

    async function runChatTurn(turnOptions = {}) {
        const {
            requestId = `dsh_req_${Date.now()}`,
            endpoint = '',
            apiKey = '',
            extraHeaders = {},
            fallbackExecution = null,
            messages = [],
            modelConfig = {},
            context = {},
            webContents = null,
            streamChannel = 'chat-stream-event',
            onStreamEnd = null,
            mockStreamHandler = null,
        } = turnOptions;

        const agentId = context?.agentId || 'default-agent';
        const topicId = context?.topicId || 'default-topic';
        const modelName = modelConfig?.model || context?.model || 'unistudy-default';

        // Refresh active topic KB metadata for native KB search tool
        let knowledgeBaseId = context?.knowledgeBaseId || '';
        let selectedKnowledgeBaseDocumentIds = context?.selectedKnowledgeBaseDocumentIds || undefined;
        if (!knowledgeBaseId && options.agentConfigManager?.readAgentConfig && context?.agentId && context?.topicId) {
            try {
                const cfg = await options.agentConfigManager.readAgentConfig(context.agentId);
                const topic = (cfg?.topics || []).find((t) => t?.id === context.topicId);
                if (topic) {
                    knowledgeBaseId = topic.knowledgeBaseId || '';
                    selectedKnowledgeBaseDocumentIds = topic.selectedKnowledgeBaseDocumentIds;
                }
            } catch (_cfgErr) {
                // Ignore config lookup errors.
            }
        }
        const isPrivacyMode = context?.privacyMode === true;
        activeTopicContext = {
            agentId,
            agentName: context?.agentName || '',
            topicId,
            knowledgeBaseId,
            selectedKnowledgeBaseDocumentIds,
            privacyMode: isPrivacyMode,
        };

        if (context?.agentName) topicAgentNames.set(buildTopicSessionId(agentId, topicId), String(context.agentName));
        const handle = await getOrCreateTopicHandle({
            agentId,
            topicId,
            model: modelName,
        });
        const sidString = String(handle.agent.id);

        const { systemPromptText, prefixMessages, lastUserMessage } = splitPreprocessedMessages(messages);
        const policy = turnOptions?.settings?.studyLogPolicy && typeof turnOptions.settings.studyLogPolicy === 'object'
            ? turnOptions.settings.studyLogPolicy
            : {};

        // Layer 1: Append stable CoreLearnerProfile to static system prompt (KV-Cache friendly)
        // Strictly skipped when privacyMode is enabled so incognito turns never read profile data.
        let effectiveSystemPrompt = systemPromptText;
        if (!isPrivacyMode && options.studyServices?.learnerProfileStore && policy.enableCoreLearnerProfile !== false) {
            const profileBlock = await options.studyServices.learnerProfileStore.renderProfilePromptBlock({
                agentId,
                agentName: context?.agentName || '',
            }).catch(() => '');
            if (profileBlock) {
                effectiveSystemPrompt = [effectiveSystemPrompt, profileBlock].filter(Boolean).join('\n\n').trim();
            }
        }
        if (effectiveSystemPrompt) {
            agentSystemPromptOverrides.set(sidString, effectiveSystemPrompt);
        } else if (isPrivacyMode) {
            agentSystemPromptOverrides.delete(sidString);
        }
        latestUserQuery = typeof lastUserMessage?.content === 'string'
            ? lastUserMessage.content
            : (Array.isArray(lastUserMessage?.content)
                ? lastUserMessage.content.map((p) => p?.text || '').join(' ').trim()
                : '');

        // Layer 3: Zero-embedding passive recall -> Depth=1 MemoryThinkingTray (preserves KV-Cache!)
        let passiveMemoryResult = { refs: [], trayText: '', contextText: '', trace: null };
        if (isPrivacyMode) {
            passiveMemoryResult = {
                refs: [],
                trayText: '',
                contextText: '',
                trace: {
                    engine: 'privacy-gate',
                    privacyMode: true,
                    durationMs: 0,
                    idfGate: { passed: false, reason: 'privacy-mode' },
                },
            };
        } else if (options.studyServices?.studyMemoryService?.searchStudyMemory && latestUserQuery && policy.enabled !== false) {
            passiveMemoryResult = await options.studyServices.studyMemoryService.searchStudyMemory({
                agentId,
                topicId,
                query: latestUserQuery,
                topK: Number(policy.memoryTopK || 4),
                fallbackTopK: Number(policy.memoryFallbackTopK || 2),
            }).catch(() => ({ refs: [], trayText: '', contextText: '', trace: null }));
        }

        // Only inject prior UniStudy chat history if this dsh session has no user turns yet
        const hasExistingSessionMessages = handle.agent.session.deriveMessages().some((m) => m.role === 'user');
        let fallbackMeta = null;

        const turnConfig = {
            endpoint,
            apiKey,
            extraHeaders,
            fallbackExecution,
            modelConfig,
            prefixMessages: hasExistingSessionMessages ? [] : prefixMessages,
            disableNativeTools: context?.executionMode === 'direct-stream',
            memoryTrayContent: passiveMemoryResult.trayText || passiveMemoryResult.contextText || '',
            memoryInjectionMode: policy.memoryInjectionMode === 'system' ? 'system' : 'thinking-tray',
            memoryTrayDepth: Number.isFinite(Number(policy.memoryTrayDepth)) ? Number(policy.memoryTrayDepth) : 1,
            enableTrayCacheBreakpoint: policy.enableTrayCacheBreakpoint === true,
            mockStreamHandler,
            onFallbackUsed: (meta) => {
                fallbackMeta = meta;
            },
        };
        llmAdapter.setTurnConfig(sidString, turnConfig);
        llmAdapter.setTurnConfig(modelName, turnConfig);

        let fullResponse = '';
        let reasoningContent = '';
        let turnError = null;
        let wasCancelled = false;
        const toolEvents = [];
        const dshToolTrace = [];
        const studyMemoryRefs = Array.isArray(passiveMemoryResult.refs) ? [...passiveMemoryResult.refs] : [];
        const studyMemoryTrace = passiveMemoryResult.trace
            ? {
                ...passiveMemoryResult.trace,
                tray: {
                    injected: Boolean(turnConfig.memoryTrayContent),
                    mode: turnConfig.memoryInjectionMode,
                    depth: turnConfig.memoryTrayDepth,
                },
            }
            : null;

        const parseMaybeJsonArgs = (rawArgs) => {
            if (rawArgs && typeof rawArgs === 'object') return rawArgs;
            if (typeof rawArgs === 'string') {
                const trimmed = rawArgs.trim();
                if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
                    try {
                        return JSON.parse(trimmed);
                    } catch (_err) {
                        return rawArgs;
                    }
                }
            }
            return rawArgs || {};
        };

        const extractToolResultText = (message) => {
            const blocks = Array.isArray(message?.content) ? message.content : [];
            const parts = [];
            for (const block of blocks) {
                if (!block) continue;
                if (typeof block.text === 'string' && block.text) {
                    parts.push(block.text);
                } else if (Array.isArray(block.content)) {
                    for (const nested of block.content) {
                        if (typeof nested?.text === 'string' && nested.text) {
                            parts.push(nested.text);
                        }
                    }
                } else if (typeof block.content === 'string' && block.content) {
                    parts.push(block.content);
                }
            }
            return parts.join('\n').trim();
        };

        const summarizeToolArgs = (args) => {
            const parsed = parseMaybeJsonArgs(args);
            const cleanPiece = (s) => String(s || '').replace(/\[@([^\]]+)\]/g, '$1').replace(/\s+/g, ' ').trim().slice(0, 120);
            if (!parsed || typeof parsed !== 'object') {
                return typeof parsed === 'string' ? cleanPiece(parsed) : '';
            }
            const preferredKeys = [
                'extracted', 'expression', 'description', 'query', 'q', 'topic', 'title',
                'concept', 'question', 'name', 'content', 'front', 'rule', 'subject',
                'keyword', 'toolName', 'tool', 'command', 'conceptId', 'cardId', 'path', 'url', 'prompt',
            ];
            for (const key of preferredKeys) {
                const val = parsed[key];
                if (typeof val === 'string' && val.trim()) {
                    return cleanPiece(val);
                }
                if (Array.isArray(val) && val.length > 0) {
                    const firstItem = val[0];
                    if (typeof firstItem === 'string' && firstItem.trim()) {
                        return cleanPiece(firstItem);
                    }
                    if (firstItem && typeof firstItem === 'object') {
                        const sub = firstItem.front || firstItem.title || firstItem.concept || firstItem.question || '';
                        if (typeof sub === 'string' && sub.trim()) return cleanPiece(sub);
                    }
                }
            }
            for (const val of Object.values(parsed)) {
                if (typeof val === 'string' && val.trim()) {
                    return cleanPiece(val);
                }
            }
            return '';
        };

        let needsPostToolNewline = false;

        const handleStreamChunk = (chunk) => {
            if (!chunk || typeof chunk !== 'object') {
                return;
            }
            if (chunk.type === 'text-delta' && chunk.text) {
                let deltaText = chunk.text;
                if (needsPostToolNewline) {
                    needsPostToolNewline = false;
                    if (fullResponse.trim() && !fullResponse.endsWith('\n') && !deltaText.startsWith('\n')) {
                        deltaText = `\n\n${deltaText}`;
                    }
                }
                fullResponse += deltaText;
                safeSendStream(webContents, streamChannel, {
                    type: 'data',
                    requestId,
                    context,
                    chunk: { content: deltaText },
                    textDelta: deltaText,
                    reasoningDelta: '',
                    hasRenderableText: true,
                    hasRenderableReasoning: false,
                });
            } else if (chunk.type === 'reasoning-delta' && chunk.text) {
                reasoningContent += chunk.text;
                safeSendStream(webContents, streamChannel, {
                    type: 'data',
                    requestId,
                    context,
                    chunk: { reasoning_content: chunk.text },
                    textDelta: '',
                    reasoningDelta: chunk.text,
                    hasRenderableText: false,
                    hasRenderableReasoning: true,
                });
            }
        };

        const offAssistantStream = ctx.on('agent/assistant-stream', (payload) => {
            if (payload?.agent !== handle.agent || payload?.frame?.type !== 'chunk') {
                return;
            }
            handleStreamChunk(payload.frame.chunk);
        }, { global: true });

        const offSessionEvent = ctx.on('session/event', (session, event) => {
            if (session !== handle.agent.session) {
                return;
            }
            if (event.type === 'assistant/chunk') {
                handleStreamChunk(event.data?.chunk);
            } else if (event.type === 'tool/call') {
                if (fullResponse.trim()) {
                    needsPostToolNewline = true;
                }
                const name = event.data?.name || event.data?.call?.name || 'tool';
                const callId = event.data?.callId || event.data?.id || event.data?.call?.id || `call_${Date.now()}_${dshToolTrace.length}`;
                const rawArgs = parseMaybeJsonArgs(event.data?.arguments ?? event.data?.call?.arguments ?? {});
                const argsSummary = summarizeToolArgs(rawArgs);
                const startedAt = Date.now();
                toolEvents.push({
                    type: 'tool_call',
                    name,
                    callId,
                    arguments: rawArgs,
                    status: 'running',
                    startedAt,
                });
                dshToolTrace.push({
                    callId,
                    name,
                    arguments: rawArgs,
                    argsSummary,
                    status: 'running',
                    isError: false,
                    summary: '',
                    startedAt,
                    durationMs: 0,
                });
                safeSendStream(webContents, streamChannel, {
                    type: 'tool_status',
                    requestId,
                    context,
                    phase: 'start',
                    toolName: name,
                    callId,
                    arguments: rawArgs,
                    argsSummary,
                });
            } else if (event.type === 'tool/result') {
                const resultMsg = event.data?.message;
                const firstBlock = Array.isArray(resultMsg?.content) ? resultMsg.content[0] : null;
                const callId = resultMsg?.source?.callId
                    || firstBlock?.toolCallId
                    || resultMsg?.toolCallId
                    || event.data?.callId
                    || '';
                const matchedCall = toolEvents.find((e) => e.type === 'tool_call' && e.callId === callId);
                const traceItem = dshToolTrace.find((e) => e.callId === callId)
                    || dshToolTrace.slice().reverse().find((e) => e.status === 'running');
                const text = extractToolResultText(resultMsg);
                const isError = Boolean(event.data?.isError || firstBlock?.isError);
                const durationMs = traceItem?.startedAt ? Math.max(1, Date.now() - traceItem.startedAt) : 0;
                const summary = text.slice(0, 480);
                if (traceItem) {
                    traceItem.status = isError ? 'error' : 'done';
                    traceItem.isError = isError;
                    traceItem.summary = summary;
                    traceItem.durationMs = durationMs;
                }
                toolEvents.push({
                    type: 'tool_result',
                    callId,
                    isError,
                    summary: text.slice(0, 320),
                    status: isError ? 'error' : 'done',
                    durationMs,
                });
                safeSendStream(webContents, streamChannel, {
                    type: 'tool_status',
                    requestId,
                    context,
                    phase: 'done',
                    toolName: matchedCall?.name || traceItem?.name || 'tool',
                    callId,
                    isError,
                    summary,
                    durationMs,
                });
            } else if (event.type === 'todo/write') {
                safeSendStream(webContents, streamChannel, {
                    type: 'todo_update',
                    requestId,
                    context,
                    todos: Array.isArray(event.data?.todos) ? event.data.todos : [],
                });
            } else if (event.type === 'plan/mode') {
                safeSendStream(webContents, streamChannel, {
                    type: 'plan_mode_update',
                    requestId,
                    context,
                    active: Boolean(event.data?.active),
                });
            } else if (event.type === 'turn/end') {
                const endKind = event.data?.reason?.kind;
                if (endKind === 'cancelled' || endKind === 'user' || endKind === 'aborted') {
                    wasCancelled = true;
                }
            }
        }, { global: true });

        const offAgentError = ctx.on('agent/error', (payload) => {
            if (payload?.agent === handle.agent && payload.error) {
                turnError = payload.error;
            }
        }, { global: true });

        activeTurnMap.set(requestId, {
            agent: handle.agent,
            sidString,
            markCancelled: () => {
                wasCancelled = true;
            },
        });
        activeSessionStreamTargets.set(sidString, {
            requestId,
            context,
            webContents,
            streamChannel,
        });

        try {
            const userBlocks = lastUserMessage
                ? normalizeUserContentToBlocks(lastUserMessage.content)
                : [{ type: 'text', text: '' }];

            handle.agent.followup(createUserMessage({
                source: { kind: 'user' },
                content: userBlocks,
            }));

            await handle.agent.whenIdle();
            await ctx.sessions.flush(handle.agent.session);

            // Backward compatibility: if model emitted legacy <<<[TOOL_REQUEST]>>> blocks, execute them seamlessly
            // (skipped during privacyMode so incognito turns never write study logs).
            if (!isPrivacyMode && !turnError && fullResponse && fullResponse.includes('<<<[TOOL_REQUEST]>>>')) {
                try {
                    const legacyRequests = parseToolRequests(fullResponse);
                    if (legacyRequests.length > 0 && options.studyServices?.studyToolRuntime?.executeToolRequest) {
                        for (const req of legacyRequests) {
                            const execRes = await options.studyServices.studyToolRuntime.executeToolRequest(req, context);
                            toolEvents.push({
                                type: 'legacy_tool_result',
                                name: req.toolName || 'DailyNote',
                                command: req.command || '',
                                result: execRes,
                            });
                            if (execRes?.entry?.id) {
                                studyMemoryRefs.push({ id: execRes.entry.id, title: execRes.entry.title || '' });
                            }
                        }
                        fullResponse = stripToolArtifacts(fullResponse);
                    }
                } catch (_legacyErr) {
                    // Keep visible reply intact even if legacy block parse fails.
                }
            }

            const finalizedToolTrace = dshToolTrace.map((item) => ({
                callId: item.callId,
                name: item.name,
                arguments: item.arguments,
                argsSummary: item.argsSummary,
                summary: item.summary,
                isError: Boolean(item.isError),
                status: item.status === 'running' ? (wasCancelled ? 'stopped' : 'done') : item.status,
                durationMs: item.durationMs || 0,
            }));

            if (turnError) {
                const errMsg = turnError instanceof Error ? turnError.message : String(turnError);
                safeSendStream(webContents, streamChannel, {
                    type: 'error',
                    requestId,
                    context,
                    error: errMsg,
                    partialResponse: fullResponse,
                    reasoning_content: reasoningContent,
                    dshToolEvents: finalizedToolTrace,
                    interrupted: wasCancelled,
                    fallbackMeta,
                });
                return {
                    error: errMsg,
                    fullResponse,
                    reasoning_content: reasoningContent,
                    toolEvents,
                    dshToolEvents: finalizedToolTrace,
                    studyMemoryRefs,
                    fallbackMeta,
                    dshSessionId: sidString,
                };
            }

            const contextMetrics = await getContextMetrics({
                agentId,
                topicId,
            }).catch(() => null);
            const projectionSnapshot = ctx.sessionProjections.snapshot(handle.agent.session);
            const activeGoalSnapshot = (() => {
                try {
                    return ctx.goals.get(handle.agent) || null;
                } catch (_err) {
                    return null;
                }
            })();
            const sessionInsights = {
                sessionId: sidString,
                sessionStats: projectionSnapshot?.values?.sessionStats || null,
                turnOutline: Array.isArray(projectionSnapshot?.values?.turnOutline)
                    ? projectionSnapshot.values.turnOutline
                    : [],
                agentTeam: projectionSnapshot?.values?.agentTeam || null,
                goal: activeGoalSnapshot,
            };

            const endPayload = {
                type: 'end',
                requestId,
                context,
                fullResponse,
                reasoning_content: reasoningContent,
                dshToolEvents: finalizedToolTrace,
                studyMemoryRefs,
                studyMemoryTrace,
                contextMetrics,
                sessionInsights,
                finishReason: wasCancelled ? 'cancelled_by_user' : 'completed',
                interrupted: wasCancelled,
                timedOut: false,
                error: '',
                fallbackMeta,
                dshSessionId: sidString,
            };
            safeSendStream(webContents, streamChannel, endPayload);

            if (typeof onStreamEnd === 'function') {
                onStreamEnd(endPayload);
            }

            return {
                streamingStarted: true,
                fullResponse,
                reasoning_content: reasoningContent,
                finishReason: endPayload.finishReason,
                toolEvents,
                dshToolEvents: finalizedToolTrace,
                contextMetrics,
                sessionInsights,
                studyMemoryRefs,
                studyMemoryTrace,
                fallbackMeta,
                dshSessionId: sidString,
                dshProjection: projectionSnapshot,
            };
        } finally {
            offAssistantStream();
            offSessionEvent();
            offAgentError();
            activeTurnMap.delete(requestId);
            if (activeSessionStreamTargets.get(sidString)?.requestId === requestId) {
                activeSessionStreamTargets.delete(sidString);
            }
        }
    }

    function abortTurn(requestId) {
        const active = activeTurnMap.get(requestId);
        if (!active?.agent) {
            return false;
        }
        try {
            active.markCancelled?.();
            active.agent.cancel({ kind: 'user' });
            return true;
        } catch (_err) {
            return false;
        }
    }

    async function forkTopicSession({ agentId, topicId, newTopicId }) {
        const sourceSid = buildTopicSessionId(agentId, topicId);
        const childSid = buildTopicSessionId(agentId, newTopicId || `${topicId}_branch_${Date.now().toString(36)}`);
        const sourceHandle = await getOrCreateTopicHandle({ agentId, topicId });
        const forkedSession = ctx.sessions.fork(sourceHandle.agent.session, undefined, SessionId(childSid));
        await ctx.unistudyMemory.appendTelemetry('session.fork', `从会话 ${sourceSid} 分叉新探索分支 ${childSid}`, {
            parentSessionId: sourceSid,
            childSessionId: childSid,
            inheritedSeq: forkedSession.seq,
        });
        return {
            parentSessionId: sourceSid,
            childSessionId: String(forkedSession.id),
            seq: forkedSession.seq,
        };
    }

    async function getRuntimeStatus(params = {}) {
        const fsrs = await ctx.unistudyMemory.getFsrsDashboard();
        const persisted = await ctx.sessionPersistence.list().catch(() => []);
        let activeSession = null;
        if (params.agentId && params.topicId) {
            const sid = buildTopicSessionId(params.agentId, params.topicId);
            const liveHandle = agentHandles.get(sid);
            if (liveHandle) {
                const projection = ctx.sessionProjections.snapshot(liveHandle.agent.session);
                const goal = ctx.goals.get(liveHandle.agent) || null;
                activeSession = {
                    sessionId: sid,
                    status: liveHandle.agent.status,
                    seq: liveHandle.agent.session.seq,
                    projection,
                    goal,
                };
            } else {
                const found = persisted.find((p) => (p?.id === sid || p?.header?.id === sid));
                activeSession = {
                    sessionId: sid,
                    status: found ? 'persisted-idle' : 'ready-lazy',
                    seq: found?.eventCount || 0,
                    projection: null,
                    goal: null,
                };
            }
        }

        const vcpPlugins = await ctx.vcpEcosystem.listPluginDescriptors();
        return {
            engine: '学习引擎 · 插件运行时',
            dshSource: dsh.dshSource || 'external',
            dshBundledCommit: dsh.dshManifest?.upstreamCommit || '',
            dshRoot: dsh.dshRoot,
            sessionsRoot,
            mountedPlugins: MOUNTED_PLUGINS,
            registeredTools: REGISTERED_TOOLS,
            liveAgentCount: agentHandles.size,
            persistedSessionCount: Array.isArray(persisted) ? persisted.length : 0,
            activeSession,
            fsrsSummary: fsrs.summary,
            streakDays: fsrs.streakDays,
            xp: fsrs.xp,
            vcpPlugins,
        };
    }

    async function listPlugins() {
        const descriptors = await ctx.vcpEcosystem.listPluginDescriptors();
        return {
            mountedPlugins: MOUNTED_PLUGINS,
            registeredTools: REGISTERED_TOOLS,
            ...descriptors,
        };
    }

    async function togglePlugin(pluginId, enabled, patch = null) {
        const updated = await ctx.vcpEcosystem.setPluginEnabled(pluginId, enabled, patch);
        const catalog = await listPlugins();
        return { pluginId, updated, catalog };
    }

    async function probeVcpBridge() {
        return ctx.vcpEcosystem.probeVcpToolbox();
    }

    async function waveRecall(query = '', recallOptions = {}) {
        return ctx.vcpEcosystem.runWaveRecall(query, recallOptions);
    }

    async function exportExperimentTelemetry() {
        const rawState = await ctx.unistudyMemory.getRawState();
        const ts = new Date().toISOString().replace(/[:.]/g, '-');
        const exportPath = path.join(exportsDir, `unistudy-dsh-experiment-${ts}.jsonl`);

        const lines = [];
        lines.push(JSON.stringify({
            kind: 'experiment_header',
            exportedAt: new Date().toISOString(),
            engine: 'DeepSeek Harness (dsh) Cordis',
            dshRoot: dsh.dshRoot,
            mountedPlugins: MOUNTED_PLUGINS,
            fsrsSummary: (await ctx.unistudyMemory.getFsrsDashboard()).summary,
        }));

        for (const evt of rawState.telemetryLog || []) {
            lines.push(JSON.stringify({ kind: 'telemetry_event', ...evt }));
        }

        for (const [sid, handle] of agentHandles.entries()) {
            const projection = ctx.sessionProjections.snapshot(handle.agent.session);
            lines.push(JSON.stringify({
                kind: 'dsh_session_projection',
                sessionId: sid,
                seq: handle.agent.session.seq,
                projection,
            }));
        }

        await fs.writeFile(exportPath, `${lines.join('\n')}\n`, 'utf8');
        return {
            path: exportPath,
            lineCount: lines.length,
        };
    }

    async function getGoal({ agentId, topicId } = {}) {
        if (!agentId || !topicId) return { goal: null };
        const sid = buildTopicSessionId(agentId, topicId);
        let handle = agentHandles.get(sid);
        if (!handle) {
            const persisted = await ctx.sessionPersistence.list().catch(() => []);
            const hasPersisted = Array.isArray(persisted) && persisted.some((p) => (p?.id === sid || p?.header?.id === sid));
            if (!hasPersisted) return { goal: null, sessionId: sid };
            handle = await getOrCreateTopicHandle({ agentId, topicId });
        }
        const goal = ctx.goals.get(handle.agent) || null;
        return { goal, sessionId: sid };
    }

    async function setGoal({ agentId, topicId, objective, maxGoalRounds, autoDrive = false } = {}) {
        if (!agentId || !topicId) throw new Error('agentId and topicId are required to set a goal.');
        const cleanObjective = String(objective || '').trim();
        if (!cleanObjective) throw new Error('学习目标不能为空。');
        const handle = await getOrCreateTopicHandle({ agentId, topicId });
        const sidStr = String(handle.agent.id);
        if (autoDrive === true) {
            autonomousGoalSessions.add(sidStr);
        } else {
            autonomousGoalSessions.delete(sidStr);
        }
        const existing = ctx.goals.get(handle.agent);
        let goal;
        if (existing && existing.phase !== 'complete') {
            goal = ctx.goals.edit(handle.agent, { id: existing.id, revision: existing.revision }, {
                objective: cleanObjective,
                ...(maxGoalRounds ? { maxGoalRounds } : {}),
            });
            if (goal.phase === 'paused') {
                goal = ctx.goals.resume(handle.agent, { id: goal.id, revision: goal.revision });
            }
        } else {
            goal = ctx.goals.create(handle.agent, {
                objective: cleanObjective,
                ...(maxGoalRounds ? { maxGoalRounds } : {}),
            });
        }
        if (autoDrive !== true && goal?.activation === 'armed') {
            try {
                goal = ctx.goals.disarm(handle.agent) || ctx.goals.get(handle.agent) || goal;
            } catch (_err) { /* already disarmed */ }
        }
        await ctx.sessions.flush(handle.agent.session);
        return { goal, sessionId: sidStr };
    }

    async function editGoal({ agentId, topicId, objective } = {}) {
        const cleanObjective = String(objective || '').trim();
        if (!cleanObjective) throw new Error('学习目标不能为空。');
        const handle = await getOrCreateTopicHandle({ agentId, topicId });
        const existing = ctx.goals.get(handle.agent);
        if (!existing || existing.phase === 'complete') {
            return setGoal({ agentId, topicId, objective: cleanObjective });
        }
        const goal = ctx.goals.edit(handle.agent, { id: existing.id, revision: existing.revision }, {
            objective: cleanObjective,
        });
        await ctx.sessions.flush(handle.agent.session);
        return { goal, sessionId: String(handle.agent.id) };
    }

    async function pauseGoal({ agentId, topicId } = {}) {
        const handle = await getOrCreateTopicHandle({ agentId, topicId });
        const existing = ctx.goals.get(handle.agent);
        if (!existing || existing.phase !== 'active') {
            return { goal: existing || null, sessionId: String(handle.agent.id) };
        }
        const goal = ctx.goals.pause(handle.agent, { id: existing.id, revision: existing.revision });
        await ctx.sessions.flush(handle.agent.session);
        return { goal, sessionId: String(handle.agent.id) };
    }

    async function resumeGoal({ agentId, topicId, autoDrive = false } = {}) {
        const handle = await getOrCreateTopicHandle({ agentId, topicId });
        const sidStr = String(handle.agent.id);
        if (autoDrive === true) {
            autonomousGoalSessions.add(sidStr);
        } else {
            autonomousGoalSessions.delete(sidStr);
        }
        const existing = ctx.goals.get(handle.agent);
        if (!existing) return { goal: null, sessionId: sidStr };
        if (existing.phase === 'active' && (autoDrive !== true || existing.activation === 'armed')) {
            return { goal: existing, sessionId: sidStr };
        }
        let goal = ctx.goals.resume(handle.agent, { id: existing.id, revision: existing.revision });
        if (autoDrive !== true && goal?.activation === 'armed') {
            try {
                goal = ctx.goals.disarm(handle.agent) || ctx.goals.get(handle.agent) || goal;
            } catch (_err) { /* already disarmed */ }
        }
        await ctx.sessions.flush(handle.agent.session);
        return { goal, sessionId: sidStr };
    }

    async function completeGoal({ agentId, topicId } = {}) {
        const handle = await getOrCreateTopicHandle({ agentId, topicId });
        const sidStr = String(handle.agent.id);
        autonomousGoalSessions.delete(sidStr);
        const existing = ctx.goals.get(handle.agent);
        if (!existing || existing.phase === 'complete') {
            return { goal: existing || null, sessionId: sidStr };
        }
        const goal = ctx.goals.complete(handle.agent, { id: existing.id, revision: existing.revision });
        await ctx.sessions.flush(handle.agent.session);
        return { goal, sessionId: sidStr };
    }

    async function clearGoal({ agentId, topicId } = {}) {
        const handle = await getOrCreateTopicHandle({ agentId, topicId });
        const sidStr = String(handle.agent.id);
        autonomousGoalSessions.delete(sidStr);
        const existing = ctx.goals.get(handle.agent);
        if (!existing) return { goal: null, cleared: false, sessionId: sidStr };
        ctx.goals.clear(handle.agent, { id: existing.id, revision: existing.revision });
        await ctx.sessions.flush(handle.agent.session);
        return { goal: null, cleared: true, sessionId: sidStr };
    }

    // The chat model's window when the caller gives none. A local model gets
    // the window its server reports (Ollama / LM Studio), else a small one.
    async function defaultContextWindow() {
        try {
            const settings = typeof options.settingsManager?.readSettings === 'function'
                ? (await options.settingsManager.readSettings()) || {}
                : {};
            const exec = resolveExecutionConfig(settings, { purpose: 'chat' });
            const base = { model: exec?.model, provider: exec?.provider, endpoint: exec?.endpoint, settings };
            let detected = null;
            const needsProbe = !exec?.model?.contextWindow
                && !settings?.localContextWindow
                && isLocalModelEndpoint(exec?.endpoint, exec?.provider);
            if (needsProbe) {
                detected = await probeLocalContextWindow({
                    endpoint: exec?.endpoint,
                    provider: exec?.provider,
                    modelId: exec?.model?.id,
                    fetchImpl: options.fetchImpl || globalThis.fetch,
                }).catch(() => null);
            }
            return resolveContextWindow({ ...base, detected });
        } catch {
            return resolveContextWindow();
        }
    }

    async function getContextMetrics({ agentId, topicId, historyMessages = [], contextWindow } = {}) {
        const resolved = Number(contextWindow) ? null : await defaultContextWindow();
        const requested = Number(contextWindow) || resolved.contextWindow;
        const windowSize = Math.max(MIN_CONTEXT_WINDOW, requested);
        const sid = agentId && topicId ? buildTopicSessionId(agentId, topicId) : '';
        const liveHandle = sid ? agentHandles.get(sid) : null;

        let systemTokens = 0;
        let toolsTokens = 0;
        let messageTokens = 0;
        let totalTokens = 0;
        let source = 'heuristic';
        let seq = 0;

        if (liveHandle?.agent?.session) {
            const session = liveHandle.agent.session;
            seq = session.seq;
            try {
                const measured = ctx.tokenMeter.measure(session);
                const snapshot = ctx.sessionProjections.snapshot(session);
                const breakdown = snapshot?.values?.contextBreakdown;
                if (breakdown && (breakdown.systemTokens || breakdown.toolsTokens || breakdown.messageTokens)) {
                    systemTokens = Math.max(0, Number(breakdown.systemTokens) || 0);
                    toolsTokens = Math.max(0, Number(breakdown.toolsTokens) || 0);
                    messageTokens = Math.max(0, Number(breakdown.messageTokens) || 0);
                } else {
                    messageTokens = Math.max(0, Number(measured?.surfaceTokens) || 0);
                    toolsTokens = REGISTERED_TOOLS.length * 145;
                    systemTokens = Math.max(0, (Number(measured?.totalTokens) || 0) - messageTokens - toolsTokens);
                }
                totalTokens = Math.max(
                    Number(measured?.totalTokens) || 0,
                    systemTokens + toolsTokens + messageTokens,
                );
                source = 'dsh-token-meter';
            } catch (_meterErr) {
                // Fall back to history heuristic below if session has no request header yet.
            }
        }

        if (totalTokens === 0) {
            const estimateChars = (text) => Math.ceil(String(text || '').length / 3.2);
            const msgs = Array.isArray(historyMessages) ? historyMessages : [];
            systemTokens = 620;
            toolsTokens = REGISTERED_TOOLS.length * 145;
            messageTokens = msgs.reduce((sum, msg) => {
                const contentStr = typeof msg?.content === 'string'
                    ? msg.content
                    : JSON.stringify(msg?.content || '');
                const reasoningStr = typeof msg?.reasoning_content === 'string' ? msg.reasoning_content : '';
                return sum + estimateChars(contentStr) + estimateChars(reasoningStr) + 8;
            }, 0);
            totalTokens = systemTokens + toolsTokens + messageTokens;
        }

        const percent = Math.min(100, Math.max(totalTokens > 0 ? 1 : 0, Math.round((totalTokens / windowSize) * 100)));
        return {
            sessionId: sid,
            seq,
            source,
            usedTokens: totalTokens,
            contextWindow: windowSize,
            windowSource: resolved ? resolved.source : 'caller',
            percent,
            breakdown: {
                systemTokens,
                toolsTokens,
                messageTokens,
            },
        };
    }

    function answerUserQuestion({ questionId, answer, cancelled = false } = {}) {
        const pending = pendingUserQuestions.get(String(questionId || ''));
        if (!pending) {
            return { settled: false, reason: 'not_found' };
        }
        if (cancelled) {
            pending.reject(new UserQuestionError('用户取消了交互问答', 'ASK_ABORTED'));
            return { settled: true, cancelled: true };
        }
        const answers = Array.isArray(answer?.answers) ? answer.answers : [];
        pending.resolve({ answers });
        return { settled: true, cancelled: false, answerCount: answers.length };
    }

    async function getPlanMode({ agentId, topicId } = {}) {
        if (!agentId || !topicId) return { active: false, pending: false };
        const sid = buildTopicSessionId(agentId, topicId);
        let handle = agentHandles.get(sid);
        if (!handle) {
            const persisted = await ctx.sessionPersistence.list().catch(() => []);
            const hasPersisted = Array.isArray(persisted) && persisted.some((p) => (p?.id === sid || p?.header?.id === sid));
            if (!hasPersisted) return { active: false, pending: false, sessionId: sid };
            handle = await getOrCreateTopicHandle({ agentId, topicId });
        }
        const state = ctx.planMode.get(handle.agent);
        return {
            active: Boolean(state?.active),
            pending: state?.pending !== undefined ? Boolean(state.pending) : undefined,
            sessionId: sid,
        };
    }

    async function setPlanMode({ agentId, topicId, active } = {}) {
        if (!agentId || !topicId) throw new Error('agentId and topicId are required to toggle plan mode.');
        const handle = await getOrCreateTopicHandle({ agentId, topicId });
        const outcome = ctx.planMode.set(handle.agent, Boolean(active));
        await ctx.sessions.flush(handle.agent.session);
        const state = ctx.planMode.get(handle.agent);
        return {
            active: Boolean(state?.active),
            pending: state?.pending !== undefined ? Boolean(state.pending) : undefined,
            outcome,
            sessionId: String(handle.agent.id),
        };
    }

    async function getTodos({ agentId, topicId } = {}) {
        if (!agentId || !topicId) return { todos: [] };
        const sid = buildTopicSessionId(agentId, topicId);
        const handle = agentHandles.get(sid);
        if (!handle?.agent?.session) {
            return { todos: [], sessionId: sid };
        }
        const snapshot = ctx.sessionProjections.snapshot(handle.agent.session);
        const todos = Array.isArray(snapshot?.values?.todos) ? snapshot.values.todos : [];
        return { todos, sessionId: sid };
    }

    async function compactSession({ agentId, topicId, endpoint = '', apiKey = '', model = '', contextWindow } = {}) {
        if (!agentId || !topicId) {
            throw new Error('请先选择学习话题后再压缩上下文。');
        }
        const handle = await getOrCreateTopicHandle({ agentId, topicId, model: model || undefined });
        const session = handle.agent.session;
        const beforeMetrics = await getContextMetrics({ agentId, topicId, contextWindow });

        // Stage 1: Deterministic model-free tool-result pruning
        let prunedCount = 0;
        let prunedChars = 0;
        try {
            const pruneRes = ctx.toolResultPruner?.pruneSession?.(session);
            if (pruneRes) {
                prunedCount = Array.isArray(pruneRes.pruned) ? pruneRes.pruned.length : 0;
                prunedChars = Number(pruneRes.charsRemoved || 0);
            }
        } catch (_pruneErr) {
            // Keep going to LLM compaction attempt.
        }

        // Configure adapter if endpoint/apiKey passed so BasicCompactionEngine.summarize can invoke LLM
        if (endpoint && apiKey) {
            const targetModel = model || session.requestHeader()?.config?.model || handle.agent.options?.model || 'unistudy-default';
            llmAdapter.setTurnConfig(targetModel, {
                endpoint,
                apiKey,
                modelConfig: { model: targetModel, stream: false },
                disableNativeTools: true,
            });
        }

        let summaryResult = null;
        let compactionNote = '';
        const abortController = new AbortController();
        try {
            summaryResult = await ctx.compaction.compactNow(handle.agent, abortController.signal);
        } catch (err) {
            compactionNote = err instanceof Error ? err.message : String(err);
        }

        await ctx.sessions.flush(session);
        const afterMetrics = await getContextMetrics({ agentId, topicId, contextWindow });
        const savedTokens = Math.max(0, (beforeMetrics.usedTokens || 0) - (afterMetrics.usedTokens || 0));

        if (summaryResult) {
            await ctx.unistudyMemory.appendTelemetry('session.compact', `手动压缩上下文：合并 ${summaryResult.shadowedSeqs?.length || 0} 条事件，释放约 ${savedTokens} tokens`, {
                sessionId: String(session.id),
                shadowedCount: summaryResult.shadowedSeqs?.length || 0,
                shadowedTokenCount: summaryResult.shadowedTokenCount || 0,
                prunedCount,
                savedTokens,
            });
            return {
                compacted: true,
                method: 'dsh-compaction-basic',
                shadowedCount: summaryResult.shadowedSeqs?.length || 0,
                shadowedTokenCount: summaryResult.shadowedTokenCount || 0,
                prunedCount,
                prunedChars,
                savedTokens,
                beforeTokens: beforeMetrics.usedTokens,
                afterTokens: afterMetrics.usedTokens,
                contextMetrics: afterMetrics,
            };
        }

        if (prunedCount > 0) {
            return {
                compacted: true,
                method: 'tool-result-pruner',
                shadowedCount: 0,
                prunedCount,
                prunedChars,
                savedTokens,
                beforeTokens: beforeMetrics.usedTokens,
                afterTokens: afterMetrics.usedTokens,
                note: compactionNote,
                contextMetrics: afterMetrics,
            };
        }

        return {
            compacted: false,
            method: 'noop',
            shadowedCount: 0,
            prunedCount: 0,
            savedTokens: 0,
            beforeTokens: beforeMetrics.usedTokens,
            afterTokens: afterMetrics.usedTokens,
            note: compactionNote || '当前会话上下文较短，暂无可压缩的历史跨度。',
            contextMetrics: afterMetrics,
        };
    }

    async function getSessionTrajectory({ agentId, topicId, limit = 80 } = {}) {
        const sid = agentId && topicId ? buildTopicSessionId(agentId, topicId) : '';
        let handle = sid ? agentHandles.get(sid) : null;
        if (!handle && sid) {
            const persisted = await ctx.sessionPersistence.list().catch(() => []);
            const hasPersisted = Array.isArray(persisted) && persisted.some((p) => (p?.id === sid || p?.header?.id === sid));
            if (hasPersisted) {
                handle = await getOrCreateTopicHandle({ agentId, topicId }).catch(() => null);
            }
        }

        const rawState = await ctx.unistudyMemory.getRawState().catch(() => ({ telemetryLog: [] }));
        const telemetryEvents = (rawState.telemetryLog || []).slice(-30).reverse();
        const labEffectiveness = summarizeLabEffectiveness(rawState.telemetryLog || []);
        const feedbackData = sid
            ? await listMessageFeedback({ agentId, topicId }).catch(() => ({ items: [], byMessageId: {}, summary: null }))
            : { items: [], byMessageId: {}, summary: null };

        if (!handle?.agent?.session) {
            return {
                sessionId: sid,
                seq: 0,
                surfaceCount: 0,
                events: [],
                sessionStats: null,
                feedbackSummary: feedbackData.summary,
                telemetryEvents,
                labEffectiveness,
            };
        }

        const session = handle.agent.session;
        const maxItems = Math.max(10, Math.min(200, Number(limit) || 80));
        const summarized = [];
        const allEvents = typeof session.eventAt === 'function'
            ? Array.from({ length: Number(session.seq) || 0 }, (_, idx) => session.eventAt(idx))
            : (Array.isArray(session.events) ? session.events : []);
        const toolCallStarted = new Map();
        const stepStarted = new Map();
        let currentTurn = 0;
        let currentStep = 0;

        for (const evt of allEvents) {
            if (!evt || evt.type === 'assistant/chunk') continue;
            if (evt.type === 'turn/start' && Number.isFinite(Number(evt.data?.turn))) {
                currentTurn = Number(evt.data.turn);
                currentStep = 0;
            }
            if (evt.type === 'step/start') {
                if (Number.isFinite(Number(evt.data?.turn))) currentTurn = Number(evt.data.turn);
                if (Number.isFinite(Number(evt.data?.step))) currentStep = Number(evt.data.step);
                if (Number.isFinite(Number(evt.timestamp))) {
                    stepStarted.set(`${currentTurn}:${currentStep}`, Number(evt.timestamp));
                }
            }
            let detail = '';
            let toolName = '';
            let callId = '';
            let isError = false;
            let durationMs = null;

            if (evt.type === 'user/message') {
                const blocks = evt.data?.content || evt.data?.message?.content || [];
                const text = Array.isArray(blocks) ? blocks.map((b) => b?.text || '').join(' ').trim() : '';
                detail = text.slice(0, 140);
            } else if (evt.type === 'assistant/message') {
                const blocks = evt.data?.message?.content || [];
                const text = Array.isArray(blocks)
                    ? blocks.filter((b) => b?.type === 'text').map((b) => b.text).join(' ').trim()
                    : '';
                const toolCalls = Array.isArray(blocks) ? blocks.filter((b) => b?.type === 'tool-call').length : 0;
                detail = text ? text.slice(0, 140) : (toolCalls > 0 ? `发起 ${toolCalls} 个工具调用` : '助手消息');
                const startedAt = stepStarted.get(`${evt.data?.turn ?? currentTurn}:${evt.data?.step ?? currentStep}`);
                if (Number.isFinite(startedAt) && Number.isFinite(Number(evt.timestamp))) {
                    durationMs = Math.max(0, Number(evt.timestamp) - startedAt);
                }
            } else if (evt.type === 'tool/call') {
                toolName = String(evt.data?.name || evt.data?.call?.name || 'tool');
                callId = String(evt.data?.callId || evt.data?.id || evt.data?.call?.id || '');
                detail = toolName;
                if (callId && Number.isFinite(Number(evt.timestamp))) {
                    toolCallStarted.set(callId, { ts: Number(evt.timestamp), name: toolName });
                }
            } else if (evt.type === 'tool/result') {
                callId = String(evt.data?.callId || evt.data?.message?.toolCallId || evt.data?.message?.source?.callId || '');
                const startInfo = callId ? toolCallStarted.get(callId) : null;
                toolName = String(evt.data?.name || startInfo?.name || '');
                if (startInfo && Number.isFinite(Number(evt.timestamp))) {
                    durationMs = Math.max(0, Number(evt.timestamp) - startInfo.ts);
                }
                const blocks = Array.isArray(evt.data?.message?.content) ? evt.data.message.content : [];
                const parts = [];
                let nestedErr = false;
                for (const b of blocks) {
                    if (b?.isError) nestedErr = true;
                    if (typeof b?.text === 'string' && b.text) parts.push(b.text);
                    else if (Array.isArray(b?.content)) {
                        for (const n of b.content) {
                            if (typeof n?.text === 'string' && n.text) parts.push(n.text);
                        }
                    }
                }
                isError = Boolean(evt.data?.isError || nestedErr);
                const text = parts.join(' ').trim();
                detail = `${isError ? '[ERR] ' : ''}${text.slice(0, 120)}`;
            } else if (evt.type === 'plan/mode') {
                detail = evt.data?.active ? '进入教学计划模式' : '退出教学计划模式';
            } else if (evt.type === 'todo/write') {
                const list = Array.isArray(evt.data?.todos) ? evt.data.todos : [];
                detail = `更新 ${list.length} 项任务清单`;
            } else if (evt.type === 'compaction/summary') {
                detail = `合并 ${evt.data?.shadowedSeqs?.length || 0} 个节点（~${evt.data?.shadowedTokenCount || 0} tokens）`;
            } else if (evt.type?.startsWith('goal/')) {
                detail = evt.data?.objective || evt.type;
            } else if (evt.type === 'feedback/message-put') {
                const item = evt.data?.item || {};
                detail = `${item.rating === 'positive' ? '赞同讲透了' : '待改进'}${item.note ? `：${String(item.note).slice(0, 80)}` : ''}`;
            } else if (evt.type === 'feedback/message-delete') {
                detail = '撤回教学评价';
            } else if (evt.type === 'session/end-seed') {
                detail = '会话基线检查点';
            } else if (evt.type === 'turn/end') {
                detail = evt.data?.reason?.kind || 'completed';
            }
            summarized.push({
                seq: evt.seq,
                type: evt.type,
                turn: Number.isFinite(Number(evt.data?.turn)) ? Number(evt.data.turn) : (currentTurn || null),
                step: Number.isFinite(Number(evt.data?.step)) ? Number(evt.data.step) : (currentStep || null),
                timestamp: evt.timestamp || null,
                durationMs,
                toolName,
                callId,
                isError,
                detail,
            });
        }

        const snapshot = ctx.sessionProjections.snapshot(session);
        return {
            sessionId: String(session.id),
            seq: session.seq,
            surfaceCount: session.surface?.nodes?.length || 0,
            events: summarized.slice(-maxItems).reverse(),
            sessionStats: snapshot?.values?.sessionStats || null,
            feedbackSummary: feedbackData.summary,
            telemetryEvents,
            labEffectiveness,
        };
    }

    const feedbackFilePath = path.join(dataRoot, 'DshLearningState', 'message-feedback.json');
    const VALID_FEEDBACK_CATEGORIES = new Set([
        'task-result',
        'instruction-following',
        'product-interaction',
        'service-stability',
        'resource-cost',
        'security-privacy-permission',
        'other',
    ]);

    async function readLocalFeedbackStore() {
        try {
            const raw = await fs.readFile(feedbackFilePath, 'utf8');
            const parsed = JSON.parse(raw);
            return parsed && typeof parsed === 'object' ? parsed : {};
        } catch (_err) {
            return {};
        }
    }

    async function writeLocalFeedbackStore(map) {
        await fs.mkdir(path.dirname(feedbackFilePath), { recursive: true });
        const tmpPath = `${feedbackFilePath}.${process.pid}.${Date.now()}.tmp`;
        await fs.writeFile(tmpPath, JSON.stringify(map, null, 2), 'utf8');
        await fs.rename(tmpPath, feedbackFilePath);
    }

    function summarizeFeedbackItems(items = []) {
        const list = Array.isArray(items) ? items : [];
        const positive = list.filter((i) => i?.rating === 'positive').length;
        const negative = list.filter((i) => i?.rating === 'negative').length;
        const total = positive + negative;
        const satisfactionRate = total > 0 ? Math.round((positive / total) * 100) : null;
        const issueCounts = new Map();
        for (const item of list) {
            if (item?.rating === 'negative' && item.note) {
                const tag = String(item.note).split('：')[0].trim().slice(0, 32);
                if (tag) issueCounts.set(tag, (issueCounts.get(tag) || 0) + 1);
            }
        }
        const topIssues = [...issueCounts.entries()]
            .sort((a, b) => b[1] - a[1])
            .slice(0, 4)
            .map(([label, count]) => ({ label, count }));
        return { total, positive, negative, satisfactionRate, topIssues };
    }

    function resolveCanonicalAssistantMessageId(session, preferredId = '') {
        if (!session) return '';
        const allEvents = typeof session.eventAt === 'function'
            ? Array.from({ length: Number(session.seq) || 0 }, (_, idx) => session.eventAt(idx))
            : (Array.isArray(session.events) ? session.events : []);
        let latestId = '';
        for (const evt of allEvents) {
            if (evt?.type === 'assistant/message') {
                const mid = String(evt.data?.message?.id || '');
                if (mid) {
                    if (preferredId && mid === preferredId) return mid;
                    latestId = mid;
                }
            }
        }
        return latestId;
    }

    async function listMessageFeedback({ agentId, topicId } = {}) {
        const sid = agentId && topicId ? buildTopicSessionId(agentId, topicId) : '';
        const store = await readLocalFeedbackStore();
        const topicMap = sid && store[sid] && typeof store[sid] === 'object' ? { ...store[sid] } : {};
        const items = Object.values(topicMap).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
        return {
            sessionId: sid,
            items,
            byMessageId: topicMap,
            summary: summarizeFeedbackItems(items),
        };
    }

    async function putMessageFeedback({
        agentId,
        topicId,
        messageId,
        dshMessageId = '',
        rating,
        category = undefined,
        note = '',
    } = {}) {
        const cleanMsgId = String(messageId || '').trim();
        const cleanRating = rating === 'positive' || rating === 'negative' ? rating : '';
        if (!agentId || !topicId || !cleanMsgId || !cleanRating) {
            throw new Error('评价参数不完整。');
        }
        const cleanCategory = VALID_FEEDBACK_CATEGORIES.has(category) ? category : undefined;
        const cleanNote = String(note || '').trim().slice(0, 400);
        const sid = buildTopicSessionId(agentId, topicId);

        let canonicalWritten = false;
        let canonicalMessageId = '';
        if (ctx.messageFeedback) {
            const handle = agentHandles.get(sid) || null;
            const liveSession = handle?.agent?.session || ctx.sessions.get(SessionId(sid));
            canonicalMessageId = resolveCanonicalAssistantMessageId(liveSession, dshMessageId || cleanMsgId);
            if (canonicalMessageId) {
                try {
                    const listed = await ctx.messageFeedback.list({ sessionId: SessionId(sid) });
                    const existing = listed?.ok
                        ? listed.value.items.find((it) => it.messageId === canonicalMessageId)
                        : null;
                    const putRes = await ctx.messageFeedback.put({
                        sessionId: SessionId(sid),
                        messageId: canonicalMessageId,
                        rating: cleanRating,
                        ...(cleanCategory ? { category: cleanCategory } : {}),
                        ...(cleanNote ? { note: cleanNote } : {}),
                        ifVersion: existing?.version ?? null,
                    });
                    canonicalWritten = Boolean(putRes?.ok);
                } catch (_err) {
                    canonicalWritten = false;
                }
            }
        }

        const now = Date.now();
        const store = await readLocalFeedbackStore();
        if (!store[sid] || typeof store[sid] !== 'object') store[sid] = {};
        const prev = store[sid][cleanMsgId];
        const record = {
            messageId: cleanMsgId,
            dshMessageId: canonicalMessageId || dshMessageId || '',
            rating: cleanRating,
            ...(cleanCategory ? { category: cleanCategory } : {}),
            ...(cleanNote ? { note: cleanNote } : {}),
            canonicalWritten,
            createdAt: prev?.createdAt || now,
            updatedAt: now,
        };
        store[sid][cleanMsgId] = record;
        await writeLocalFeedbackStore(store);

        const items = Object.values(store[sid]);
        return {
            item: record,
            canonicalWritten,
            summary: summarizeFeedbackItems(items),
        };
    }

    async function deleteMessageFeedback({ agentId, topicId, messageId, dshMessageId = '' } = {}) {
        const cleanMsgId = String(messageId || '').trim();
        if (!agentId || !topicId || !cleanMsgId) {
            throw new Error('缺少要撤回评价的消息标识。');
        }
        const sid = buildTopicSessionId(agentId, topicId);
        const store = await readLocalFeedbackStore();
        const existingLocal = store[sid]?.[cleanMsgId] || null;
        const targetDshId = dshMessageId || existingLocal?.dshMessageId || '';
        if (ctx.messageFeedback && targetDshId) {
            try {
                const listed = await ctx.messageFeedback.list({ sessionId: SessionId(sid) });
                const existing = listed?.ok
                    ? listed.value.items.find((it) => it.messageId === targetDshId)
                    : null;
                if (existing?.version) {
                    await ctx.messageFeedback.delete({
                        sessionId: SessionId(sid),
                        messageId: targetDshId,
                        ifVersion: existing.version,
                    });
                }
            } catch (_err) {
                // Best-effort canonical log delete
            }
        }
        if (store[sid] && store[sid][cleanMsgId]) {
            delete store[sid][cleanMsgId];
            await writeLocalFeedbackStore(store);
        }
        const items = store[sid] ? Object.values(store[sid]) : [];
        return {
            deleted: true,
            messageId: cleanMsgId,
            summary: summarizeFeedbackItems(items),
        };
    }

    async function listSkills() {
        if (!ctx.skills) {
            return { skills: [], skillsRoot };
        }
        const skills = await buildEnrichedSkillList(ctx.skills, skillsRoot);
        return { skills, skillsRoot };
    }

    async function getSkill(name) {
        if (!ctx.skills) return { skill: null };
        const slug = validateSkillSlug(name);
        if (!slug) return { skill: null };
        const def = await ctx.skills.get(slug);
        if (!def) return { skill: null };
        const list = await buildEnrichedSkillList(ctx.skills, skillsRoot);
        const meta = list.find((item) => item.name === slug) || {};
        return {
            skill: {
                ...meta,
                name: def.name,
                description: meta.description || def.description,
                whenToUse: meta.whenToUse || def.whenToUse || '',
                content: def.content,
            },
        };
    }

    async function saveCustomSkill(payload = {}) {
        const saved = await saveCustomSkillFile(skillsRoot, payload);
        eduSkillsHandle?.invalidate?.();
        const skills = ctx.skills ? await buildEnrichedSkillList(ctx.skills, skillsRoot) : [];
        return { skill: saved, skills, skillsRoot };
    }

    async function deleteCustomSkill(name = '') {
        const result = await deleteCustomSkillFile(skillsRoot, name);
        eduSkillsHandle?.invalidate?.();
        const skills = ctx.skills ? await buildEnrichedSkillList(ctx.skills, skillsRoot) : [];
        return { ...result, skills, skillsRoot };
    }

    async function getSessionInsights({ agentId, topicId } = {}) {
        if (!agentId || !topicId) {
            return {
                sessionId: null,
                sessionStats: null,
                turnOutline: [],
                agentTeam: null,
                goal: null,
            };
        }
        const sid = buildTopicSessionId(agentId, topicId);
        let handle = agentHandles.get(sid);
        if (!handle) {
            const persisted = await ctx.sessionPersistence.list().catch(() => []);
            const hasPersisted = Array.isArray(persisted) && persisted.some((p) => (p?.id === sid || p?.header?.id === sid));
            if (hasPersisted) {
                handle = await getOrCreateTopicHandle({ agentId, topicId }).catch(() => null);
            }
        }
        const fb = await listMessageFeedback({ agentId, topicId }).catch(() => ({ summary: null }));
        if (!handle?.agent?.session) {
            return {
                sessionId: sid,
                sessionStats: null,
                turnOutline: [],
                agentTeam: null,
                goal: null,
                feedbackSummary: fb.summary,
            };
        }
        const snapshot = ctx.sessionProjections.snapshot(handle.agent.session);
        let goal = null;
        try {
            goal = ctx.goals.get(handle.agent) || null;
        } catch (_err) {
            goal = null;
        }
        return {
            sessionId: String(handle.agent.id),
            sessionStats: snapshot?.values?.sessionStats || null,
            turnOutline: Array.isArray(snapshot?.values?.turnOutline) ? snapshot.values.turnOutline : [],
            agentTeam: snapshot?.values?.agentTeam || null,
            goal,
            feedbackSummary: fb.summary,
        };
    }

    async function dispose() {
        try {
            offGoalSafetyFence?.();
        } catch (_err) { /* ignore */ }
        try {
            eduSkillsHandle?.dispose?.();
        } catch (_err) { /* ignore */ }
        autonomousGoalSessions.clear();
        for (const pending of pendingUserQuestions.values()) {
            try {
                pending.reject(new UserQuestionError('Runtime disposed', 'ASK_ABORTED'));
            } catch (_err) {
                // Ignore teardown error.
            }
        }
        pendingUserQuestions.clear();
        activeSessionStreamTargets.clear();
        for (const handle of agentHandles.values()) {
            try {
                await handle.dispose();
            } catch (_err) {
                // Ignore individual teardown errors.
            }
        }
        agentHandles.clear();
        activeTurnMap.clear();
        try {
            await ctx.registry.delete(AgentLoop);
        } catch (_err) {
            // Best-effort cleanup.
        }
    }

    return {
        ctx,
        dsh,
        llmAdapter,
        sessionsRoot,
        runChatTurn,
        abortTurn,
        forkTopicSession,
        getRuntimeStatus,
        listPlugins,
        togglePlugin,
        probeVcpBridge,
        waveRecall,
        getGoal,
        setGoal,
        editGoal,
        pauseGoal,
        resumeGoal,
        completeGoal,
        clearGoal,
        listSkills,
        getSkill,
        saveCustomSkill,
        deleteCustomSkill,
        getSessionInsights,
        listMessageFeedback,
        putMessageFeedback,
        deleteMessageFeedback,
        getContextMetrics,
        answerUserQuestion,
        getPlanMode,
        setPlanMode,
        getTodos,
        compactSession,
        getSessionTrajectory,
        exportExperimentTelemetry,
        dispose,
        quest: ctx.unistudyQuest,
        memory: ctx.unistudyMemory,
        vcpEcosystem: ctx.vcpEcosystem,
    };
}

export { resolveDshRoot };
