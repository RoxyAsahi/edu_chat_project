// How many tokens of context the chat model can take. Cloud models are assumed
// to take 128K. A model served on this computer (Ollama, LM Studio) usually
// runs with a much smaller window, and Ollama's OpenAI-compatible endpoint
// ignores num_ctx: its window is set by OLLAMA_CONTEXT_LENGTH or the Modelfile.
// So a local model gets a small default unless the model sets `contextWindow`
// or settings give `localContextWindow`.

const CLOUD_CONTEXT_WINDOW = 128000;
const LOCAL_CONTEXT_WINDOW = 8192;
const MIN_CONTEXT_WINDOW = 2048;
const MAX_CONTEXT_WINDOW = 2000000;
const LOCAL_PRESET_IDS = new Set(['ollama', 'lm-studio']);
// Ollama 11434, LM Studio 1234, llama.cpp server / LocalAI 8080, vLLM 8000,
// Jan 1337, text-generation-webui 5000, KoboldCpp 5001.
const LOCAL_MODEL_PORTS = new Set(['11434', '1234', '8080', '8000', '1337', '5000', '5001']);
// A gateway on this computer that forwards to cloud models is not a local model.
const GATEWAY_PRESET_IDS = new Set(['oneapi-compatible']);
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]', '0.0.0.0']);

function normalizeContextWindow(value) {
    const n = Math.floor(Number(value));
    if (!Number.isFinite(n) || n <= 0) return 0;
    return Math.min(MAX_CONTEXT_WINDOW, Math.max(MIN_CONTEXT_WINDOW, n));
}

/** True for a model server on this computer (by preset, or by a known local model server port). */
function isLocalModelEndpoint(endpoint = '', provider = null) {
    if (LOCAL_PRESET_IDS.has(String(provider?.presetId || ''))) return true;
    if (GATEWAY_PRESET_IDS.has(String(provider?.presetId || ''))) return false;
    const raw = String(endpoint || provider?.apiBaseUrl || '').trim();
    if (!raw) return false;
    let url;
    try {
        url = new URL(/^[a-z]+:\/\//i.test(raw) ? raw : `http://${raw}`);
    } catch {
        return false;
    }
    const host = url.hostname.toLowerCase();
    const local = LOCAL_HOSTS.has(host) || host.startsWith('127.');
    return local && LOCAL_MODEL_PORTS.has(url.port);
}

/**
 * The window to measure and compact against. Order: the model's own
 * `contextWindow`; for a local model, settings `localContextWindow` or 8192;
 * otherwise 128000.
 */
function resolveContextWindow({ model = null, provider = null, endpoint = '', settings = {} } = {}) {
    const own = normalizeContextWindow(model?.contextWindow);
    if (own) return { contextWindow: own, source: 'model', local: isLocalModelEndpoint(endpoint, provider) };
    if (isLocalModelEndpoint(endpoint, provider)) {
        const configured = normalizeContextWindow(settings?.localContextWindow);
        return { contextWindow: configured || LOCAL_CONTEXT_WINDOW, source: configured ? 'settings' : 'localDefault', local: true };
    }
    return { contextWindow: CLOUD_CONTEXT_WINDOW, source: 'default', local: false };
}

module.exports = {
    LOCAL_MODEL_PORTS,
    CLOUD_CONTEXT_WINDOW,
    LOCAL_CONTEXT_WINDOW,
    MIN_CONTEXT_WINDOW,
    isLocalModelEndpoint,
    normalizeContextWindow,
    resolveContextWindow,
};
