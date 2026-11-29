// How many tokens of context the chat model can take. Cloud models are assumed
// to take 128K. A model served on this computer (Ollama, LM Studio) usually
// runs with a much smaller window, and Ollama's OpenAI-compatible endpoint
// ignores num_ctx: its window is set by OLLAMA_CONTEXT_LENGTH or the Modelfile.
// So a local model gets a small default unless the model sets `contextWindow`,
// settings give `localContextWindow`, or the server reports the window it runs
// with (localContextProbe.js passes that in as `detected`).

const CLOUD_CONTEXT_WINDOW = 128000;
const LOCAL_CONTEXT_WINDOW = 8192;
// Ollama runs a model with 4096 tokens unless OLLAMA_CONTEXT_LENGTH or the
// Modelfile says otherwise, so when it reports only the trained maximum the
// real window is that default, not 8192.
const OLLAMA_DEFAULT_CONTEXT_WINDOW = 4096;
const MIN_CONTEXT_WINDOW = 2048;
const MAX_CONTEXT_WINDOW = 2000000;
const LOCAL_PRESET_IDS = new Set(['ollama', 'lm-studio']);
// Ollama 11434, LM Studio 1234, llama.cpp server / LocalAI 8080, vLLM 8000,
// Jan 1337, text-generation-webui 5000, KoboldCpp 5001.
const LOCAL_MODEL_PORTS = new Set(['11434', '1234', '8080', '8000', '1337', '5000', '5001']);
// A gateway on this computer that forwards to cloud models is not a local model.
const GATEWAY_PRESET_IDS = new Set(['oneapi-compatible']);
// Cloud presets are never guessed local. For the rest the port is only a guess:
// 8000/8080/5000 are also common for proxies such as LiteLLM.
const CLOUD_PRESET_IDS = new Set(['openai', 'openrouter', 'deepseek', 'siliconflow', 'dashscope-compatible']);
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]', '0.0.0.0']);

function normalizeContextWindow(value) {
    const n = Math.floor(Number(value));
    if (!Number.isFinite(n) || n <= 0) return 0;
    return Math.min(MAX_CONTEXT_WINDOW, Math.max(MIN_CONTEXT_WINDOW, n));
}

/** True when the address is this computer on a port local model servers use. */
function looksLikeLocalModelPort(raw = '') {
    const text = String(raw || '').trim();
    if (!text) return false;
    let url;
    try {
        url = new URL(/^[a-z]+:\/\//i.test(text) ? text : `http://${text}`);
    } catch {
        return false;
    }
    const host = url.hostname.toLowerCase();
    const local = LOCAL_HOSTS.has(host) || host.startsWith('127.');
    return local && LOCAL_MODEL_PORTS.has(url.port);
}

/**
 * Whether a provider runs the model on this computer, and why:
 * `user` (set in settings), `preset` (Ollama / LM Studio / a gateway), `port` (a guess), or `none`.
 */
function describeModelLocality(endpoint = '', provider = null) {
    if (typeof provider?.runsLocally === 'boolean') return { local: provider.runsLocally, source: 'user' };
    const presetId = String(provider?.presetId || '');
    if (LOCAL_PRESET_IDS.has(presetId)) return { local: true, source: 'preset' };
    if (GATEWAY_PRESET_IDS.has(presetId)) return { local: false, source: 'preset' };
    if (CLOUD_PRESET_IDS.has(presetId)) return { local: false, source: 'preset' };
    if (looksLikeLocalModelPort(endpoint || provider?.apiBaseUrl || '')) return { local: true, source: 'port' };
    return { local: false, source: 'none' };
}

/** True for a model server on this computer (see describeModelLocality). */
function isLocalModelEndpoint(endpoint = '', provider = null) {
    return describeModelLocality(endpoint, provider).local;
}

/**
 * The window to measure and compact against. Order: the model's own
 * `contextWindow`; for a local model, settings `localContextWindow`, then the
 * window the server reports (`detected`), then 8192 (for Ollama, which then
 * runs with its own default: OLLAMA_CONTEXT_LENGTH or 4096), never more than
 * the model's trained maximum when that is known; otherwise 128000.
 */
function resolveContextWindow({ model = null, provider = null, endpoint = '', settings = {}, detected = null, env = process.env } = {}) {
    const own = normalizeContextWindow(model?.contextWindow);
    if (own) return { contextWindow: own, source: 'model', local: isLocalModelEndpoint(endpoint, provider) };
    if (isLocalModelEndpoint(endpoint, provider)) {
        const configured = normalizeContextWindow(settings?.localContextWindow);
        if (configured) return { contextWindow: configured, source: 'settings', local: true };
        const reported = normalizeContextWindow(detected?.contextWindow);
        if (reported) return { contextWindow: reported, source: 'detected', local: true };
        const max = normalizeContextWindow(detected?.maxContextWindow);
        const fallback = detected?.server === 'ollama'
            ? (normalizeContextWindow(env?.OLLAMA_CONTEXT_LENGTH) || OLLAMA_DEFAULT_CONTEXT_WINDOW)
            : LOCAL_CONTEXT_WINDOW;
        return { contextWindow: max ? Math.min(max, fallback) : fallback, source: 'localDefault', local: true };
    }
    return { contextWindow: CLOUD_CONTEXT_WINDOW, source: 'default', local: false };
}

module.exports = {
    LOCAL_MODEL_PORTS,
    CLOUD_CONTEXT_WINDOW,
    LOCAL_CONTEXT_WINDOW,
    OLLAMA_DEFAULT_CONTEXT_WINDOW,
    MIN_CONTEXT_WINDOW,
    isLocalModelEndpoint,
    describeModelLocality,
    normalizeContextWindow,
    resolveContextWindow,
};
