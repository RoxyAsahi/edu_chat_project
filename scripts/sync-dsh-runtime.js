#!/usr/bin/env node
/**
 * Syncs and bundles the DeepSeek Harness (dsh) runtime core used by UniStudy
 * into a self-contained, zero-external-dependency ESM bundle at:
 *   vendor/dsh-runtime/index.mjs
 *   vendor/dsh-runtime/manifest.json
 *
 * Usage:
 *   node scripts/sync-dsh-runtime.js [--dsh-root <path>]
 */

const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const REPO_ROOT = path.resolve(__dirname, '..');
const OUTPUT_DIR = path.join(REPO_ROOT, 'vendor', 'dsh-runtime');
const OUTPUT_BUNDLE = path.join(OUTPUT_DIR, 'index.mjs');
const OUTPUT_MANIFEST = path.join(OUTPUT_DIR, 'manifest.json');

const DSH_CANDIDATES = [
    process.env.UNISTUDY_DSH_ROOT || '',
    'C:\\VCP\\vchat-develop\\deepseek-harness',
    path.resolve(REPO_ROOT, '..', '..', 'vchat-develop', 'deepseek-harness'),
    path.resolve(REPO_ROOT, '..', 'vchat-develop', 'deepseek-harness'),
];

const ENTRY_SPECS = [
    { key: 'cordis', rel: 'vendor/cordis/src/index.ts' },
    { key: 'timerMod', rel: 'vendor/timer/src/index.ts' },
    { key: 'llm', rel: 'packages/llm/llm/src/index.ts' },
    { key: 'llmRetry', rel: 'packages/llm/llm-retry/src/index.ts' },
    { key: 'tokenMeter', rel: 'packages/llm/token-meter/src/index.ts' },
    { key: 'session', rel: 'packages/core/session/src/index.ts' },
    { key: 'persistenceJsonl', rel: 'packages/session/session-persistence-jsonl/src/index.ts' },
    { key: 'sessionProjection', rel: 'packages/session/session-projection/src/index.ts' },
    { key: 'sessionStats', rel: 'packages/session/session-stats/src/index.ts' },
    { key: 'sessionTurnOutline', rel: 'packages/session/session-turn-outline/src/index.ts' },
    { key: 'sessionCheckpointPolicy', rel: 'packages/session/session-checkpoint-policy/src/index.ts' },
    { key: 'messageFeedback', rel: 'packages/feedback/message-feedback/src/index.ts' },
    { key: 'systemPrompt', rel: 'packages/core/system-prompt/src/index.ts' },
    { key: 'tools', rel: 'packages/core/tools/src/index.ts' },
    { key: 'timeoutPolicy', rel: 'packages/guard/timeout-policy/src/index.ts' },
    { key: 'repeatToolReminder', rel: 'packages/guard/repeat-tool-reminder/src/index.ts' },
    { key: 'toolResultPruner', rel: 'packages/compaction/compaction-tool-result-pruner/src/index.ts' },
    { key: 'compactionBasic', rel: 'packages/compaction/compaction-basic/src/index.ts' },
    { key: 'compactionImageOffload', rel: 'packages/compaction/compaction-image-offload/src/index.ts' },
    { key: 'userQuestions', rel: 'packages/interaction/user-questions/src/index.ts' },
    { key: 'toolAskUser', rel: 'packages/interaction/tool-ask-user/src/index.ts' },
    { key: 'goal', rel: 'packages/goal/goal/src/index.ts' },
    { key: 'toolGoal', rel: 'packages/goal/tool-goal/src/index.ts' },
    { key: 'goalRoundDriver', rel: 'packages/goal/goal-round-driver/src/index.ts' },
    { key: 'planMode', rel: 'packages/plan/plan-mode/src/index.ts' },
    { key: 'toolTodo', rel: 'packages/todo/tool-todo/src/index.ts' },
    { key: 'skillRegistry', rel: 'packages/skill/skill/src/index.ts' },
    { key: 'skillFilesystem', rel: 'packages/skill/skill-filesystem/src/index.ts' },
    { key: 'toolSkill', rel: 'packages/skill/tool-skill/src/index.ts' },
    { key: 'timeContext', rel: 'packages/context/time-context/src/index.ts' },
    { key: 'subagent', rel: 'packages/subagent/subagent/src/index.ts' },
    { key: 'subagentSpawnInProcess', rel: 'packages/subagent/subagent-spawn-in-process/src/index.ts' },
    { key: 'subagentForkInProcess', rel: 'packages/subagent/subagent-fork-in-process/src/index.ts' },
    { key: 'toolSubagent', rel: 'packages/subagent/tool-subagent/src/index.ts' },
    { key: 'agentTeam', rel: 'packages/experimental/agent-team/src/index.ts' },
    { key: 'toolAgentTeam', rel: 'packages/experimental/tool-agent-team/src/index.ts' },
    { key: 'agent', rel: 'packages/core/agent/src/index.ts' },
    { key: 'agentLoop', rel: 'packages/core/agent-loop/src/index.ts' },
    { key: 'zodMod', rel: 'packages/session/session-projection/node_modules/zod/index.js' },
];

function parseArgs(argv) {
    let explicitRoot = '';
    for (let i = 0; i < argv.length; i += 1) {
        if (argv[i] === '--dsh-root' && argv[i + 1]) {
            explicitRoot = argv[i + 1];
            i += 1;
        }
    }
    return { explicitRoot };
}

function resolveSourceDshRoot(explicitRoot = '') {
    const candidates = explicitRoot ? [explicitRoot, ...DSH_CANDIDATES] : DSH_CANDIDATES;
    for (const candidate of candidates) {
        if (!candidate) continue;
        const resolved = path.resolve(candidate);
        if (fs.existsSync(path.join(resolved, 'vendor', 'cordis', 'lib', 'index.js'))) {
            return resolved;
        }
    }
    throw new Error(
        'Cannot locate upstream DeepSeek Harness source directory. Pass --dsh-root <path> or set UNISTUDY_DSH_ROOT.',
    );
}

function loadEsbuild() {
    const searchPaths = [
        REPO_ROOT,
        path.resolve(REPO_ROOT, '..', 'edu_chat_project'),
        path.resolve(REPO_ROOT, '..'),
    ];
    for (const base of searchPaths) {
        try {
            return require(require.resolve('esbuild', { paths: [base] }));
        } catch (_error) {
            // try next
        }
    }
    throw new Error('esbuild is required to sync vendor/dsh-runtime. Install esbuild or run from workspace.');
}

function readGitCommitShort(dir) {
    try {
        return execFileSync('git', ['rev-parse', '--short', 'HEAD'], {
            cwd: dir,
            encoding: 'utf8',
            stdio: ['ignore', 'pipe', 'ignore'],
        }).trim();
    } catch (_error) {
        return 'unknown';
    }
}

const KOFFI_PURE_NODE_SHIM = `
import fs from 'node:fs';

let lastWin32Error = 0;

function mapErrnoToWin32(code) {
    switch (code) {
        case 'ENOENT': return 2;
        case 'EACCES':
        case 'EPERM': return 5;
        case 'EXDEV': return 17;
        case 'EEXIST': return 183;
        case 'EINVAL': return 123;
        default: return 5;
    }
}

function stripWin32Namespace(p) {
    const str = String(p || '');
    if (str.startsWith('\\\\\\\\?\\\\UNC\\\\')) {
        return '\\\\\\\\' + str.slice(8);
    }
    if (str.startsWith('\\\\\\\\?\\\\')) {
        return str.slice(4);
    }
    return str;
}

function moveFileExW(existingRaw, replacementRaw) {
    const existing = stripWin32Namespace(existingRaw);
    const replacement = stripWin32Namespace(replacementRaw);
    if (fs.existsSync(replacement)) {
        lastWin32Error = 183; // ERROR_ALREADY_EXISTS
        return 0;
    }
    try {
        fs.renameSync(existing, replacement);
        lastWin32Error = 0;
        return 1;
    } catch (error) {
        if (error && (error.code === 'EPERM' || error.code === 'EBUSY')) {
            // Brief spin retry for transient Windows AV / indexer locks
            const deadline = Date.now() + 80;
            while (Date.now() < deadline) {
                try {
                    if (fs.existsSync(replacement)) {
                        lastWin32Error = 183;
                        return 0;
                    }
                    fs.renameSync(existing, replacement);
                    lastWin32Error = 0;
                    return 1;
                } catch (retryErr) {
                    error = retryErr;
                }
            }
        }
        lastWin32Error = mapErrnoToWin32(error && error.code);
        return 0;
    }
}

function getLastError() {
    return lastWin32Error;
}

const semaphoresByName = new Map();
const handlesToName = new Map();
let nextHandleId = 1;

function createSemaphoreW(_sec, initialCount, maxCount, name) {
    const key = String(name || '');
    let sem = semaphoresByName.get(key);
    if (!sem) {
        sem = { count: Math.max(0, Number(initialCount) || 0), max: Math.max(1, Number(maxCount) || 1), refs: 0 };
        semaphoresByName.set(key, sem);
    }
    sem.refs += 1;
    const handle = nextHandleId++;
    handlesToName.set(handle, key);
    lastWin32Error = 0;
    return handle;
}

function waitForSingleObject(handle, _ms) {
    const key = handlesToName.get(handle);
    const sem = key !== undefined ? semaphoresByName.get(key) : null;
    if (!sem) {
        lastWin32Error = 6; // ERROR_INVALID_HANDLE
        return 0xFFFFFFFF;
    }
    if (sem.count > 0) {
        sem.count -= 1;
        lastWin32Error = 0;
        return 0; // WAIT_OBJECT_0
    }
    lastWin32Error = 0;
    return 0x00000102; // WAIT_TIMEOUT
}

function releaseSemaphore(handle, count, _prev) {
    const key = handlesToName.get(handle);
    const sem = key !== undefined ? semaphoresByName.get(key) : null;
    if (!sem) {
        lastWin32Error = 6;
        return 0;
    }
    sem.count = Math.min(sem.max, sem.count + Math.max(1, Number(count) || 1));
    lastWin32Error = 0;
    return 1;
}

function closeHandle(handle) {
    const key = handlesToName.get(handle);
    if (key === undefined) {
        lastWin32Error = 6;
        return 0;
    }
    handlesToName.delete(handle);
    const sem = semaphoresByName.get(key);
    if (sem) {
        sem.refs -= 1;
        if (sem.refs <= 0) semaphoresByName.delete(key);
    }
    lastWin32Error = 0;
    return 1;
}

export default {
    load(dllName) {
        if (String(dllName || '').toLowerCase() !== 'kernel32.dll') {
            throw new Error('[UniStudy DSH Runtime] Unsupported Win32 DLL shim request: ' + dllName);
        }
        return {
            func(_abi, symbolName) {
                if (symbolName === 'MoveFileExW') return moveFileExW;
                if (symbolName === 'CreateSemaphoreW') return createSemaphoreW;
                if (symbolName === 'WaitForSingleObject') return waitForSingleObject;
                if (symbolName === 'ReleaseSemaphore') return releaseSemaphore;
                if (symbolName === 'CloseHandle') return closeHandle;
                if (symbolName === 'GetLastError') return getLastError;
                throw new Error('[UniStudy DSH Runtime] Unsupported kernel32 symbol: ' + symbolName);
            },
        };
    },
};
`;

const FLOCK_PURE_NODE_SHIM = `
// Single-process desktop runtime: in-process write lease already excludes concurrent writers.
export function tryLockExclusive() {
    return true;
}
export default { tryLockExclusive };
`;

function buildVirtualEntrySource(dshRoot) {
    const imports = ENTRY_SPECS.map(({ key, rel }) => {
        const abs = path.join(dshRoot, rel);
        if (!fs.existsSync(abs)) {
            throw new Error(`Missing DSH module for bundling: ${abs}`);
        }
        return `import * as ${key} from ${JSON.stringify(abs)};`;
    });

    return [
        '// Auto-generated self-contained DeepSeek Harness runtime bundle for UniStudy.',
        ...imports,
        '',
        'export const BUNDLED_DSH_PACKAGES = {',
        '    Context: cordis.Context,',
        '    Service: cordis.Service,',
        '    TimerService: timerMod.default || timerMod.TimerService,',
        '    LlmRuntime: llm.LlmRuntime,',
        '    LlmAdapter: llm.LlmAdapter,',
        '    LlmError: llm.LlmError,',
        '    llmRetryPlugin: llmRetry,',
        '    TokenMeter: tokenMeter.TokenMeter || tokenMeter.default,',
        '    createUserMessage: llm.createUserMessage,',
        '    createDeveloperMessage: llm.createDeveloperMessage,',
        '    SessionStore: session.SessionStore,',
        '    SessionId: session.SessionId,',
        '    SessionSeq: session.SessionSeq,',
        '    JsonlSessionPersistence: persistenceJsonl.JsonlSessionPersistence || persistenceJsonl.default,',
        '    SessionProjectionRegistry: sessionProjection.SessionProjectionRegistry,',
        '    SystemPrompt: systemPrompt.SystemPrompt,',
        '    ToolRuntime: tools.ToolRuntime,',
        '    defineTool: tools.defineTool,',
        '    timeoutPolicyPlugin: timeoutPolicy,',
        '    repeatToolReminderPlugin: repeatToolReminder,',
        '    ToolResultPruner: toolResultPruner.ToolResultPruner || toolResultPruner.default,',
        '    BasicCompactionEngine: compactionBasic.BasicCompactionEngine || compactionBasic.default,',
        '    compactionImageOffloadPlugin: compactionImageOffload,',
        '    UserQuestionService: userQuestions.UserQuestionService,',
        '    UserQuestionError: userQuestions.UserQuestionError,',
        '    toolAskUser,',
        '    GoalService: goal.GoalService,',
        '    toolGoalPlugin: toolGoal,',
        '    goalRoundDriverPlugin: goalRoundDriver,',
        '    PlanModeController: planMode.PlanModeController || planMode.default,',
        '    toolTodoPlugin: toolTodo,',
        '    SkillRegistry: skillRegistry.SkillRegistry || skillRegistry.default,',
        '    skillFilesystemPlugin: skillFilesystem,',
        '    toolSkillPlugin: toolSkill,',
        '    sessionStatsPlugin: sessionStats,',
        '    sessionTurnOutlinePlugin: sessionTurnOutline,',
        '    sessionCheckpointPolicyPlugin: sessionCheckpointPolicy,',
        '    MessageFeedbackService: messageFeedback.MessageFeedbackService || messageFeedback.default,',
        '    timeContextPlugin: timeContext,',
        '    SubagentRuntime: subagent.SubagentRuntime || subagent.default,',
        '    subagentSpawnInProcessPlugin: subagentSpawnInProcess,',
        '    subagentForkInProcessPlugin: subagentForkInProcess,',
        '    toolSubagentPlugin: toolSubagent,',
        '    TeamService: agentTeam.TeamService || agentTeam.default,',
        '    toolAgentTeamPlugin: toolAgentTeam,',
        '    AgentRegistry: agent.AgentRegistry,',
        '    AgentLoop: agentLoop.AgentLoop,',
        '    zod: zodMod.z,',
        '};',
        '',
        'export default BUNDLED_DSH_PACKAGES;',
    ].join('\n');
}

async function main() {
    const { explicitRoot } = parseArgs(process.argv.slice(2));
    const dshRoot = resolveSourceDshRoot(explicitRoot);
    const esbuild = loadEsbuild();

    fs.mkdirSync(OUTPUT_DIR, { recursive: true });
    const entrySource = buildVirtualEntrySource(dshRoot);
    const inlinedPackageVersions = [];

    const dshInlinePlugin = {
        name: 'unistudy-dsh-self-contained',
        setup(build) {
            // Auto-discover all workspace packages inside dshRoot so every @deepseek-ai/dsh-*
            // resolves against the unified upstream TS source tree (avoiding stale lib/ skew).
            const workspacePkgDirs = new Map();
            for (const bucket of ['packages', 'vendor']) {
                const bucketRoot = path.join(dshRoot, bucket);
                if (!fs.existsSync(bucketRoot)) continue;
                for (const entry1 of fs.readdirSync(bucketRoot, { withFileTypes: true })) {
                    if (!entry1.isDirectory()) continue;
                    const dir1 = path.join(bucketRoot, entry1.name);
                    const pkg1 = path.join(dir1, 'package.json');
                    if (fs.existsSync(pkg1)) {
                        try {
                            const j = JSON.parse(fs.readFileSync(pkg1, 'utf8'));
                            if (j?.name) workspacePkgDirs.set(j.name, dir1);
                        } catch (_err) { /* ignore */ }
                    } else {
                        for (const entry2 of fs.readdirSync(dir1, { withFileTypes: true })) {
                            if (!entry2.isDirectory()) continue;
                            const dir2 = path.join(dir1, entry2.name);
                            const pkg2 = path.join(dir2, 'package.json');
                            if (!fs.existsSync(pkg2)) continue;
                            try {
                                const j = JSON.parse(fs.readFileSync(pkg2, 'utf8'));
                                if (j?.name) workspacePkgDirs.set(j.name, dir2);
                            } catch (_err) { /* ignore */ }
                        }
                    }
                }
            }

            const resolveVendorEntry = (pkgName) => {
                const dir = workspacePkgDirs.get(pkgName);
                if (!dir) return null;
                for (const candidate of ['src/index.ts', 'lib/index.mjs', 'lib/index.js']) {
                    const p = path.join(dir, candidate);
                    if (fs.existsSync(p)) return p;
                }
                return null;
            };

            const resolveWorkspaceImport = (specifier) => {
                if (specifier === 'zod') {
                    const zodPath = path.join(dshRoot, 'packages/session/session-projection/node_modules/zod/index.js');
                    return fs.existsSync(zodPath) ? zodPath : null;
                }
                if (specifier === '@deepseek-ai/cordis' || specifier === '@deepseek-ai/schemastery' || specifier === '@deepseek-ai/timer' || specifier === '@deepseek-ai/cosmokit') {
                    return resolveVendorEntry(specifier);
                }
                if (specifier.startsWith('@deepseek-ai/dsh-')) {
                    const parts = specifier.split('/');
                    const pkgName = `${parts[0]}/${parts[1]}`;
                    const subpath = parts.slice(2).join('/');
                    const dir = workspacePkgDirs.get(pkgName);
                    if (!dir) return null;
                    if (!subpath) {
                        for (const candidate of ['src/index.ts', 'lib/index.js']) {
                            const p = path.join(dir, candidate);
                            if (fs.existsSync(p)) return p;
                        }
                        return null;
                    }
                    for (const candidate of [
                        `src/${subpath}.ts`,
                        `src/${subpath}/index.ts`,
                        `lib/${subpath}.js`,
                        `lib/types/${subpath}.js`,
                    ]) {
                        const p = path.join(dir, candidate);
                        if (fs.existsSync(p)) return p;
                    }
                }
                return null;
            };

            build.onResolve({ filter: /^(?:@deepseek-ai\/|zod$)/ }, (args) => {
                const resolved = resolveWorkspaceImport(args.path);
                if (resolved) {
                    return { path: resolved };
                }
                return null;
            });

            build.onResolve({ filter: /^@deepseek-ai\/node-addon-system\/flock$/ }, () => ({
                path: 'unistudy-flock-shim',
                namespace: 'unistudy-shim',
            }));

            build.onLoad({ filter: /^unistudy-flock-shim$/, namespace: 'unistudy-shim' }, () => ({
                contents: FLOCK_PURE_NODE_SHIM,
                loader: 'js',
            }));

            // Replace optional native Win32 koffi dependency with pure-Node MoveFileExW + semaphore shim
            // so packaged Electron builds have zero native ABI coupling across platforms.
            build.onResolve({ filter: /^koffi$/ }, () => ({
                path: 'unistudy-koffi-shim',
                namespace: 'unistudy-shim',
            }));

            build.onLoad({ filter: /^unistudy-koffi-shim$/, namespace: 'unistudy-shim' }, () => ({
                contents: KOFFI_PURE_NODE_SHIM,
                loader: 'js',
            }));

            // Inline relative `createRequire(import.meta.url)('../package.json')` version reads
            // at bundle time so no sibling package.json lookup is needed at runtime.
            const pkgReadPattern = /createRequire\(import\.meta\.url\)\(['"]\.\.\/package\.json['"]\)/g;
            build.onLoad({ filter: /\.[jt]s$/ }, (args) => {
                if (!args.path.startsWith(dshRoot)) return null;
                const raw = fs.readFileSync(args.path, 'utf8');
                if (!pkgReadPattern.test(raw)) {
                    pkgReadPattern.lastIndex = 0;
                    return null;
                }
                pkgReadPattern.lastIndex = 0;
                const pkgPath = path.resolve(path.dirname(args.path), '../package.json');
                let version = '0.0.0';
                let name = path.basename(path.dirname(pkgPath));
                if (fs.existsSync(pkgPath)) {
                    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
                    version = pkg.version || version;
                    name = pkg.name || name;
                }
                inlinedPackageVersions.push({ name, version });
                const patched = raw.replace(
                    pkgReadPattern,
                    `(${JSON.stringify({ name, version })})`,
                );
                return { contents: patched, loader: args.path.endsWith('.ts') ? 'ts' : 'js' };
            });
        },
    };

    const result = await esbuild.build({
        stdin: {
            contents: entrySource,
            resolveDir: dshRoot,
            sourcefile: 'unistudy-dsh-runtime-entry.mjs',
            loader: 'js',
        },
        tsconfigRaw: '{}',
        bundle: true,
        format: 'esm',
        platform: 'node',
        target: ['node20'],
        banner: {
            js: "import { createRequire as __dshBundleCreateRequire } from 'node:module'; const require = __dshBundleCreateRequire(import.meta.url);",
        },
        outfile: OUTPUT_BUNDLE,
        sourcemap: false,
        minify: false,
        treeShaking: true,
        legalComments: 'none',
        metafile: true,
        plugins: [dshInlinePlugin],
        logLevel: 'info',
    });

    const bundleStat = fs.statSync(OUTPUT_BUNDLE);
    const upstreamCommit = readGitCommitShort(dshRoot);
    const manifest = {
        schemaVersion: 1,
        engine: 'DeepSeek Harness (dsh) · Bundled Cordis Runtime',
        bundledAt: new Date().toISOString(),
        upstreamCommit,
        entryCount: ENTRY_SPECS.length,
        entries: ENTRY_SPECS.map((item) => item.rel),
        inlinedPackageVersions,
        bundleFile: 'index.mjs',
        bundleSizeBytes: bundleStat.size,
        bundleSizeMB: Number((bundleStat.size / (1024 * 1024)).toFixed(2)),
    };

    fs.writeFileSync(OUTPUT_MANIFEST, JSON.stringify(manifest, null, 2) + '\n', 'utf8');

    const externalImports = new Set();
    for (const out of Object.values(result.metafile.outputs || {})) {
        for (const imp of out.imports || []) {
            if (imp.external) externalImports.add(imp.path);
        }
    }

    console.log(
        `[sync-dsh-runtime] Built ${OUTPUT_BUNDLE} (${manifest.bundleSizeMB} MB, upstream=${upstreamCommit}, externals=[${[...externalImports].join(', ')}])`,
    );
}

main().catch((error) => {
    console.error('[sync-dsh-runtime] Failed:', error?.stack || error);
    process.exit(1);
});
