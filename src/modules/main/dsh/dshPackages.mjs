import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const MODULE_DIR = path.dirname(fileURLToPath(import.meta.url));
const APP_ROOT = path.resolve(MODULE_DIR, '..', '..', '..', '..');

const EXTERNAL_DSH_CANDIDATES = [
    'C:\\VCP\\vchat-develop\\deepseek-harness',
    path.resolve(process.cwd(), '..', '..', 'vchat-develop', 'deepseek-harness'),
    path.resolve(process.cwd(), '..', 'vchat-develop', 'deepseek-harness'),
];

let cachedResolution = null;
let cachedPackagesPromise = null;

function isValidExternalDshRoot(dirPath) {
    if (!dirPath || typeof dirPath !== 'string') return false;
    return fs.existsSync(path.join(path.resolve(dirPath), 'vendor', 'cordis', 'lib', 'index.js'));
}

function resolveUnpackedAsarPath(candidatePath) {
    if (!candidatePath) return candidatePath;
    const asarSegment = `${path.sep}app.asar${path.sep}`;
    if (candidatePath.includes(asarSegment)) {
        const unpacked = candidatePath.replace(asarSegment, `${path.sep}app.asar.unpacked${path.sep}`);
        if (fs.existsSync(unpacked)) {
            return unpacked;
        }
    }
    return candidatePath;
}

export function resolveBundledDshRuntimePath() {
    const candidates = [
        path.join(APP_ROOT, 'vendor', 'dsh-runtime', 'index.mjs'),
        process.resourcesPath ? path.join(process.resourcesPath, 'app.asar.unpacked', 'vendor', 'dsh-runtime', 'index.mjs') : '',
        process.resourcesPath ? path.join(process.resourcesPath, 'dsh-runtime', 'index.mjs') : '',
    ].filter(Boolean);

    for (const rawCandidate of candidates) {
        const resolved = resolveUnpackedAsarPath(path.resolve(rawCandidate));
        if (fs.existsSync(resolved)) {
            return resolved;
        }
    }
    return null;
}

function readBundledManifest(bundlePath) {
    try {
        const manifestPath = path.join(path.dirname(bundlePath), 'manifest.json');
        if (fs.existsSync(manifestPath)) {
            return JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
        }
    } catch (_error) {
        // ignore invalid manifest
    }
    return null;
}

function resolveDshTarget(explicitRoot = '') {
    // 1. Explicit function argument always wins (tests or caller override).
    if (explicitRoot && typeof explicitRoot === 'string') {
        const resolved = path.resolve(explicitRoot);
        const asBundle = path.join(resolved, 'index.mjs');
        if (fs.existsSync(asBundle) && fs.existsSync(path.join(resolved, 'manifest.json'))) {
            return { mode: 'bundled', root: resolved, bundlePath: asBundle };
        }
        if (isValidExternalDshRoot(resolved)) {
            return { mode: 'external', root: resolved, bundlePath: null };
        }
    }

    // 2. Explicit environment override for upstream harness development.
    const envOverride = String(process.env.UNISTUDY_DSH_ROOT || '').trim();
    if (envOverride) {
        const resolved = path.resolve(envOverride);
        const asBundle = path.join(resolved, 'index.mjs');
        if (fs.existsSync(asBundle) && fs.existsSync(path.join(resolved, 'manifest.json'))) {
            return { mode: 'bundled', root: resolved, bundlePath: asBundle };
        }
        if (isValidExternalDshRoot(resolved)) {
            return { mode: 'external', root: resolved, bundlePath: null };
        }
    }

    if (cachedResolution) {
        return cachedResolution;
    }

    // 3. Default: self-contained bundled DSH runtime shipped inside UniStudy.
    const bundledPath = resolveBundledDshRuntimePath();
    if (bundledPath) {
        cachedResolution = {
            mode: 'bundled',
            root: path.dirname(bundledPath),
            bundlePath: bundledPath,
        };
        return cachedResolution;
    }

    // 4. Fallback: sibling upstream checkout if bundled runtime hasn't been synced yet.
    for (const candidate of EXTERNAL_DSH_CANDIDATES) {
        if (isValidExternalDshRoot(candidate)) {
            cachedResolution = {
                mode: 'external',
                root: path.resolve(candidate),
                bundlePath: null,
            };
            return cachedResolution;
        }
    }

    return null;
}

export function resolveDshRoot(explicitRoot = '') {
    const target = resolveDshTarget(explicitRoot);
    return target ? target.root : null;
}

export function isDshAvailable(explicitRoot = '') {
    return Boolean(resolveDshTarget(explicitRoot));
}

export function clearDshPackageCache() {
    cachedResolution = null;
    cachedPackagesPromise = null;
}

async function importRel(dshRoot, relPath) {
    const absPath = path.join(dshRoot, relPath);
    if (!fs.existsSync(absPath)) {
        throw new Error(`Missing DeepSeek Harness module: ${absPath}`);
    }
    return import(pathToFileURL(absPath).href);
}

async function loadBundledPackages(target) {
    const mod = await import(pathToFileURL(target.bundlePath).href);
    const bundled = mod.BUNDLED_DSH_PACKAGES || mod.default;
    if (!bundled || !bundled.Context || !bundled.AgentLoop) {
        throw new Error(`Invalid bundled DeepSeek Harness runtime at ${target.bundlePath}`);
    }
    const manifest = readBundledManifest(target.bundlePath);
    return {
        dshRoot: target.root,
        dshSource: 'bundled',
        dshManifest: manifest,
        ...bundled,
    };
}

async function loadExternalPackages(dshRoot) {
    const [
        cordis,
        timerMod,
        llm,
        llmRetry,
        tokenMeter,
        session,
        persistenceJsonl,
        sessionProjection,
        systemPrompt,
        tools,
        timeoutPolicy,
        repeatToolReminder,
        toolResultPruner,
        compactionBasic,
        userQuestions,
        toolAskUser,
        goal,
        planMode,
        toolTodo,
        subagent,
        subagentSpawnInProcess,
        toolSubagent,
        agent,
        agentLoop,
        zodMod,
    ] = await Promise.all([
        importRel(dshRoot, 'vendor/cordis/lib/index.js'),
        importRel(dshRoot, 'vendor/timer/lib/index.js'),
        importRel(dshRoot, 'packages/llm/llm/lib/index.js'),
        importRel(dshRoot, 'packages/llm/llm-retry/lib/index.js'),
        importRel(dshRoot, 'packages/llm/token-meter/lib/index.js'),
        importRel(dshRoot, 'packages/core/session/lib/index.js'),
        importRel(dshRoot, 'packages/session/session-persistence-jsonl/lib/index.js'),
        importRel(dshRoot, 'packages/session/session-projection/lib/index.js'),
        importRel(dshRoot, 'packages/core/system-prompt/lib/index.js'),
        importRel(dshRoot, 'packages/core/tools/lib/index.js'),
        importRel(dshRoot, 'packages/guard/timeout-policy/lib/index.js'),
        importRel(dshRoot, 'packages/guard/repeat-tool-reminder/lib/index.js'),
        importRel(dshRoot, 'packages/compaction/compaction-tool-result-pruner/lib/index.js'),
        importRel(dshRoot, 'packages/compaction/compaction-basic/lib/index.js'),
        importRel(dshRoot, 'packages/interaction/user-questions/lib/index.js'),
        importRel(dshRoot, 'packages/interaction/tool-ask-user/lib/index.js'),
        importRel(dshRoot, 'packages/goal/goal/lib/index.js'),
        importRel(dshRoot, 'packages/plan/plan-mode/lib/index.js'),
        importRel(dshRoot, 'packages/todo/tool-todo/lib/index.js'),
        importRel(dshRoot, 'packages/subagent/subagent/lib/index.js'),
        importRel(dshRoot, 'packages/subagent/subagent-spawn-in-process/lib/index.js'),
        importRel(dshRoot, 'packages/subagent/tool-subagent/lib/index.js'),
        importRel(dshRoot, 'packages/core/agent/lib/index.js'),
        importRel(dshRoot, 'packages/core/agent-loop/lib/index.js'),
        importRel(dshRoot, 'packages/session/session-projection/node_modules/zod/index.js'),
    ]);

    return {
        dshRoot,
        dshSource: 'external',
        dshManifest: null,
        Context: cordis.Context,
        Service: cordis.Service,
        TimerService: timerMod.default || timerMod.TimerService,
        LlmRuntime: llm.LlmRuntime,
        LlmAdapter: llm.LlmAdapter,
        LlmError: llm.LlmError,
        llmRetryPlugin: llmRetry,
        TokenMeter: tokenMeter.TokenMeter || tokenMeter.default,
        createUserMessage: llm.createUserMessage,
        createDeveloperMessage: llm.createDeveloperMessage,
        SessionStore: session.SessionStore,
        SessionId: session.SessionId,
        SessionSeq: session.SessionSeq,
        JsonlSessionPersistence: persistenceJsonl.JsonlSessionPersistence,
        SessionProjectionRegistry: sessionProjection.SessionProjectionRegistry,
        SystemPrompt: systemPrompt.SystemPrompt,
        ToolRuntime: tools.ToolRuntime,
        defineTool: tools.defineTool,
        timeoutPolicyPlugin: timeoutPolicy,
        repeatToolReminderPlugin: repeatToolReminder,
        ToolResultPruner: toolResultPruner.ToolResultPruner || toolResultPruner.default,
        BasicCompactionEngine: compactionBasic.BasicCompactionEngine || compactionBasic.default,
        UserQuestionService: userQuestions.UserQuestionService,
        UserQuestionError: userQuestions.UserQuestionError,
        toolAskUser,
        GoalService: goal.GoalService,
        PlanModeController: planMode.PlanModeController || planMode.default,
        toolTodoPlugin: toolTodo,
        SubagentRuntime: subagent.SubagentRuntime || subagent.default,
        subagentSpawnInProcessPlugin: subagentSpawnInProcess,
        toolSubagentPlugin: toolSubagent,
        AgentRegistry: agent.AgentRegistry,
        AgentLoop: agentLoop.AgentLoop,
        zod: zodMod.z,
    };
}

export async function loadDshPackages(explicitRoot = '') {
    const target = resolveDshTarget(explicitRoot);
    if (!target) {
        throw new Error(
            'Unable to locate DeepSeek Harness runtime. Run `npm run sync:dsh` to bundle vendor/dsh-runtime or set UNISTUDY_DSH_ROOT.',
        );
    }

    const useCache = !explicitRoot && !String(process.env.UNISTUDY_DSH_ROOT || '').trim();
    if (useCache && cachedPackagesPromise) {
        return cachedPackagesPromise;
    }

    const loader = target.mode === 'bundled'
        ? loadBundledPackages(target)
        : loadExternalPackages(target.root);

    if (useCache) {
        cachedPackagesPromise = loader;
    }

    return loader;
}
