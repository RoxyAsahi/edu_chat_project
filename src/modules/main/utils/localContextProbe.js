// Asks a model server on this computer how large a context the chat model is
// running with, so the context meter and compaction use the real window
// instead of a guess. Only Ollama and LM Studio report it:
//   Ollama:    GET /api/ps (a loaded model's context_length), else
//              POST /api/show (num_ctx in the Modelfile parameters; the
//              model_info "<arch>.context_length" is only the trained maximum).
//   LM Studio: GET /api/v0/models/<id> (loaded_context_length when loaded;
//              max_context_length is only the maximum).
// Answers are cached for a minute and a slow server is given up on quickly.

const PROBE_TIMEOUT_MS = 1200;
const CACHE_TTL_MS = 60 * 1000;

const cache = new Map();

function positiveInt(value) {
    const n = Math.floor(Number(value));
    return Number.isFinite(n) && n > 0 ? n : 0;
}

/** `ollama`, `lmstudio` or '' for an endpoint (and optional provider preset). */
function detectLocalServerKind(endpoint = '', provider = null) {
    const presetId = String(provider?.presetId || '');
    if (presetId === 'ollama') return 'ollama';
    if (presetId === 'lm-studio') return 'lmstudio';
    try {
        const url = new URL(String(endpoint || provider?.apiBaseUrl || ''));
        if (url.port === '11434') return 'ollama';
        if (url.port === '1234') return 'lmstudio';
    } catch {
        // not an address
    }
    return '';
}

function serverOrigin(endpoint = '', provider = null) {
    try {
        return new URL(String(endpoint || provider?.apiBaseUrl || '')).origin;
    } catch {
        return '';
    }
}

async function fetchJson(fetchImpl, url, init = {}) {
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS) : null;
    try {
        const res = await fetchImpl(url, { ...init, signal: controller?.signal });
        if (!res || !res.ok) return null;
        return await res.json();
    } catch {
        return null;
    } finally {
        if (timer) clearTimeout(timer);
    }
}

// Ollama names default to the ":latest" tag.
function sameOllamaModel(a, b) {
    const norm = (name) => {
        const text = String(name || '').trim().toLowerCase();
        return text.includes(':') ? text : `${text}:latest`;
    };
    return Boolean(a) && Boolean(b) && norm(a) === norm(b);
}

function numCtxFromParameters(parameters) {
    const match = /(?:^|\n)\s*num_ctx\s+(\d+)/.exec(String(parameters || ''));
    return match ? positiveInt(match[1]) : 0;
}

function trainedContextLength(modelInfo) {
    if (!modelInfo || typeof modelInfo !== 'object') return 0;
    for (const [key, value] of Object.entries(modelInfo)) {
        if (/\.context_length$/.test(key)) {
            const n = positiveInt(value);
            if (n) return n;
        }
    }
    return 0;
}

async function probeOllama(fetchImpl, origin, modelId) {
    const ps = await fetchJson(fetchImpl, `${origin}/api/ps`);
    const loaded = Array.isArray(ps?.models)
        ? ps.models.find((m) => sameOllamaModel(m?.name, modelId) || sameOllamaModel(m?.model, modelId))
        : null;
    const loadedLength = positiveInt(loaded?.context_length);
    const show = await fetchJson(fetchImpl, `${origin}/api/show`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: modelId }),
    });
    const maxContextWindow = trainedContextLength(show?.model_info);
    if (loadedLength) return { contextWindow: loadedLength, maxContextWindow, how: 'loaded' };
    const numCtx = numCtxFromParameters(show?.parameters);
    if (numCtx) return { contextWindow: numCtx, maxContextWindow, how: 'modelfile' };
    return maxContextWindow ? { contextWindow: 0, maxContextWindow, how: 'max-only' } : null;
}

async function probeLmStudio(fetchImpl, origin, modelId) {
    const info = await fetchJson(fetchImpl, `${origin}/api/v0/models/${encodeURIComponent(modelId)}`);
    if (!info) return null;
    const maxContextWindow = positiveInt(info.max_context_length);
    const loadedLength = positiveInt(info.loaded_context_length);
    if (loadedLength) return { contextWindow: loadedLength, maxContextWindow, how: 'loaded' };
    return maxContextWindow ? { contextWindow: 0, maxContextWindow, how: 'max-only' } : null;
}

/**
 * The context the local chat model runs with, or null when the server does
 * not say. Result: { contextWindow (0 = unknown), maxContextWindow, server, how }.
 */
async function probeLocalContextWindow({ endpoint = '', provider = null, modelId = '', fetchImpl = globalThis.fetch, now = Date.now() } = {}) {
    const server = detectLocalServerKind(endpoint, provider);
    const origin = serverOrigin(endpoint, provider);
    const id = String(modelId || '').trim();
    if (!server || !origin || !id || typeof fetchImpl !== 'function') return null;
    const key = `${server}|${origin}|${id}`;
    const hit = cache.get(key);
    if (hit && now - hit.at < CACHE_TTL_MS) return hit.promise;
    const promise = (server === 'ollama' ? probeOllama(fetchImpl, origin, id) : probeLmStudio(fetchImpl, origin, id))
        .then((result) => (result ? { ...result, server } : null))
        .catch(() => null);
    cache.set(key, { at: now, promise });
    return promise;
}

function clearLocalContextProbeCache() {
    cache.clear();
}

module.exports = {
    PROBE_TIMEOUT_MS,
    CACHE_TTL_MS,
    detectLocalServerKind,
    probeLocalContextWindow,
    clearLocalContextProbeCache,
};
