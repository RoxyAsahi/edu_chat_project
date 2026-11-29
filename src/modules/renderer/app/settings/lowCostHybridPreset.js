/**
 * 「低成本混合」：主聊天仍用云端模型，追问、话题命名、来源指南这些后台小任务
 * 交给本机模型（Ollama / LM Studio），省下大部分调用费用。
 * 纯函数：输入当前模型服务配置，返回改好的配置和改了哪些位置；不写设置。
 */

export const LOW_COST_HELPER_SLOTS = Object.freeze(['followUp', 'topicTitle', 'sourceGuide']);

const LOCAL_PRESET_IDS = new Set(['ollama', 'lm-studio']);
// Ollama, LM Studio, llama.cpp / LocalAI, vLLM, Jan, text-generation-webui, KoboldCpp.
// Keep in step with LOCAL_MODEL_PORTS in main/utils/contextWindow.js.
export const LOCAL_PORTS = Object.freeze(new Set(['11434', '1234', '8080', '8000', '1337', '5000', '5001']));
const GATEWAY_PRESET_IDS = new Set(['oneapi-compatible']);
// Cloud presets are never guessed local; for the rest the port is only a guess
// (8000/8080/5000 are common for proxies too).
const CLOUD_PRESET_IDS = new Set(['openai', 'openrouter', 'deepseek', 'siliconflow', 'dashscope-compatible']);
const EMBEDDING_NAME_RE = /embed|bge|e5-|gte-|nomic|rerank/i;

export const LOW_COST_SLOT_LABELS = Object.freeze({
    followUp: '追问',
    topicTitle: '话题命名',
    sourceGuide: '来源指南',
});

function looksLikeLocalPort(apiBaseUrl = '') {
    try {
        const url = new URL(String(apiBaseUrl || ''));
        const host = url.hostname.toLowerCase();
        return (host === 'localhost' || host === '::1' || host === '[::1]' || host === '0.0.0.0' || host.startsWith('127.')) && LOCAL_PORTS.has(url.port);
    } catch {
        return false;
    }
}

/**
 * Where a provider's model runs, and why: `user` (set in settings), `preset`,
 * `port` (a guess from the address), or `none`. Mirrors describeModelLocality in main.
 */
export function describeProviderLocality(provider = {}) {
    if (typeof provider?.runsLocally === 'boolean') return { local: provider.runsLocally, source: 'user' };
    const presetId = String(provider?.presetId || '');
    if (LOCAL_PRESET_IDS.has(presetId)) return { local: true, source: 'preset' };
    if (GATEWAY_PRESET_IDS.has(presetId) || CLOUD_PRESET_IDS.has(presetId)) return { local: false, source: 'preset' };
    if (looksLikeLocalPort(provider?.apiBaseUrl)) return { local: true, source: 'port' };
    return { local: false, source: 'none' };
}

/** The line under the address that says how the provider is treated. */
export function buildLocalityHint(provider = {}) {
    const { local, source } = describeProviderLocality(provider);
    if (source === 'user') return local ? '你已设为本机模型。' : '你已设为云端或转发服务。';
    if (source === 'port') return '已按本机模型处理，可修改。';
    if (source === 'preset') return local ? '这是本机模型。' : '按云端模型处理。';
    return '按云端模型处理，可修改。';
}

export function isLocalProvider(provider = {}) {
    if (!provider || provider.enabled === false) return false;
    return describeProviderLocality(provider).local;
}

function isChatModel(model = {}) {
    if (!model || model.enabled === false) return false;
    if (model.capabilities?.chat === false) return false;
    if (model.capabilities?.embedding === true || model.capabilities?.rerank === true) return false;
    return !EMBEDDING_NAME_RE.test(String(model.id || model.name || ''));
}

/** 第一个启用的本机服务商里第一个能聊天的模型。 */
export function findLocalChatModel(service = {}) {
    for (const provider of Array.isArray(service.providers) ? service.providers : []) {
        if (!isLocalProvider(provider)) continue;
        const model = (Array.isArray(provider.models) ? provider.models : []).find(isChatModel);
        if (model) return { provider, model };
    }
    return null;
}

/**
 * 算出套用后的配置。没有本机模型时 ok=false，并给出下一步提示。
 * 主聊天、思考、回退、学习工具、图片转写、Embedding、Rerank 都不动。
 */
export function planLowCostHybrid(service = {}) {
    const hasLocalProvider = (Array.isArray(service.providers) ? service.providers : []).some(isLocalProvider);
    const found = findLocalChatModel(service);
    if (!found) {
        return {
            ok: false,
            changes: [],
            service,
            message: hasLocalProvider
                ? '本机服务商里还没有能聊天的模型。先在 Ollama 里下载一个（例如 ollama pull qwen2.5:7b），再在服务商页点「拉取模型」。'
                : '还没有本机模型。先安装 Ollama 并拉取一个模型，然后在上面添加「Ollama」服务商。',
        };
    }
    const ref = { providerId: String(found.provider.id), modelId: String(found.model.id) };
    const defaults = { ...(service.defaults || {}) };
    const changes = [];
    for (const slot of LOW_COST_HELPER_SLOTS) {
        const current = defaults[slot];
        if (current && current.providerId === ref.providerId && current.modelId === ref.modelId) continue;
        defaults[slot] = { ...ref };
        changes.push(slot);
    }
    const labels = LOW_COST_HELPER_SLOTS.map((slot) => LOW_COST_SLOT_LABELS[slot]).join('、');
    const modelName = found.model.name || found.model.id;
    return {
        ok: true,
        changes,
        ref,
        service: { ...service, defaults },
        message: changes.length
            ? `已把${labels}交给本机模型 ${modelName}，主聊天仍用原来的模型。`
            : `${labels}已经在用本机模型 ${modelName}。`,
    };
}
