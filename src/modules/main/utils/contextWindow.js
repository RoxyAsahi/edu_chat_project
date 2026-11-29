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
const LOCAL_MODEL_PORTS = new Set(['11434', '1234']);
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]', '0.0.0.0']);

function normalizeContextWindow(value) {
    const n = Math.floor(Number(value));
    if (!Number.isFinite(n) || n <= 0) return 0;
    return Math.min(MAX_CONTEXT_WINDOW, Math.max(MIN_CONTEXT_WINDOW, n));
}

/** True for a model server on this computer (Ollama or LM Studio ports). */
function isLocalModelEndpoint(endpoint = '', provider = null) {
    if (LOCAL_PRESET_IDS.has(String(provider?.presetId || ''))) return true;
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
    CLOUD_CONTEXT_WINDOW,
    LOCAL_CONTEXT_WINDOW,
    MIN_CONTEXT_WINDOW,
    isLocalModelEndpoint,
    normalizeContextWindow,
    resolveContextWindow,
};
