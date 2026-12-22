const {
    DEFAULT_KB_SCORE_THRESHOLD,
    DEFAULT_KB_TOP_K,
} = require('./constants');
const { resolveExecutionConfig } = require('../utils/modelService');
const { buildRequestHeaders } = require('../chatClient');

const DEFAULT_EMBEDDING_BATCH_SIZE = 64;

function normalizeEmbeddingEndpoint(baseUrl) {
    if (typeof baseUrl !== 'string' || baseUrl.trim() === '') {
        throw new Error('KB Base URL is required.');
    }

    const url = new URL(baseUrl.trim());
    const pathname = url.pathname.replace(/\/+$/, '');

    if (pathname.endsWith('/embeddings')) {
        return url.toString();
    }

    if (pathname.endsWith('/rerank')) {
        url.pathname = pathname.replace(/\/rerank$/, '/embeddings');
        return url.toString();
    }

    if (pathname.endsWith('/chat/completions')) {
        url.pathname = pathname.replace(/\/chat\/completions$/, '/embeddings');
        return url.toString();
    }

    if (!pathname || pathname === '') {
        url.pathname = '/v1/embeddings';
        return url.toString();
    }

    if (pathname.endsWith('/v1')) {
        url.pathname = `${pathname}/embeddings`;
        return url.toString();
    }

    url.pathname = `${pathname}/embeddings`;
    return url.toString();
}

/** The embedding model id that requestEmbeddings would use, or ''. */
function resolveEmbeddingModelId(settings = {}) {
    try {
        const execution = resolveExecutionConfig(settings, { purpose: 'embedding' });
        return String(execution?.model?.id || settings?.kbEmbeddingModel || '').trim();
    } catch (_error) {
        return String(settings?.kbEmbeddingModel || '').trim();
    }
}

function isLocalhostEndpoint(endpoint = '') {
    try {
        const host = new URL(String(endpoint || '').trim()).hostname.toLowerCase();
        return host === 'localhost' || host === '127.0.0.1' || host === '0.0.0.0' || host === '::1' || host === '[::1]';
    } catch (_error) {
        return false;
    }
}

/**
 * Returns true only when an embedding model and reachable endpoint (+ API key for remote hosts)
 * are explicitly configured. Prevents chat-only setups (e.g., DeepSeek official key without an
 * embedding key, or an unkeyed built-in test provider) from making doomed /embeddings calls or
 * showing false stale-model warnings.
 */
function hasConfiguredEmbeddingService(settings = {}) {
    if (!settings || typeof settings !== 'object') {
        return false;
    }
    const providers = Array.isArray(settings?.modelService?.providers) ? settings.modelService.providers : [];
    if (providers.length > 0) {
        const embeddingDefault = settings?.modelService?.defaults?.embedding;
        if (!embeddingDefault || !embeddingDefault.providerId || !embeddingDefault.modelId) {
            return false;
        }
        try {
            const execution = resolveExecutionConfig(settings, { purpose: 'embedding' });
            if (execution?.source !== 'modelService' || !execution?.model?.id || !execution?.endpoint) {
                return false;
            }
            return Boolean(String(execution.apiKey || '').trim()) || isLocalhostEndpoint(execution.endpoint);
        } catch (_error) {
            return false;
        }
    }
    const baseUrl = String(settings?.kbBaseUrl || '').trim();
    const modelId = String(settings?.kbEmbeddingModel || '').trim();
    if (!baseUrl || !modelId) {
        return false;
    }
    return Boolean(String(settings?.kbApiKey || settings?.chatApiKey || '').trim()) || isLocalhostEndpoint(baseUrl);
}

async function requestEmbeddings(settings, inputs) {
    if (!Array.isArray(inputs) || inputs.length === 0) {
        return [];
    }

    const execution = resolveExecutionConfig(settings, { purpose: 'embedding' });
    const endpoint = execution?.endpoint || normalizeEmbeddingEndpoint(settings?.kbBaseUrl);
    const modelId = execution?.model?.id || String(settings?.kbEmbeddingModel || '').trim();
    if (!modelId) {
        throw new Error('KB Embedding Model is required.');
    }

    if (!endpoint) {
        throw new Error('KB Base URL is required.');
    }

    const batchSize = Math.max(1, Number(settings?.kbEmbeddingBatchSize) || DEFAULT_EMBEDDING_BATCH_SIZE);
    const allVectors = [];

    for (let start = 0; start < inputs.length; start += batchSize) {
        const batchInputs = inputs.slice(start, start + batchSize);
        const response = await fetch(endpoint, {
            method: 'POST',
            headers: buildRequestHeaders(execution?.apiKey || settings?.kbApiKey || '', execution?.extraHeaders),
            body: JSON.stringify({
                model: modelId,
                input: batchInputs,
            }),
        });

        const responseText = await response.text();
        let payload = null;

        try {
            payload = responseText ? JSON.parse(responseText) : null;
        } catch (_error) {
            payload = null;
        }

        if (!response.ok) {
            const message = payload?.error?.message || payload?.message || responseText || `Embedding request failed with ${response.status}`;
            throw new Error(message);
        }

        const vectors = Array.isArray(payload?.data)
            ? payload.data
                .slice()
                .sort((a, b) => Number(a.index || 0) - Number(b.index || 0))
                .map((item) => item.embedding)
            : [];

        if (vectors.length !== batchInputs.length) {
            throw new Error(`Embedding response count mismatch: expected ${batchInputs.length}, received ${vectors.length}.`);
        }

        allVectors.push(...vectors);
    }

    if (allVectors.length !== inputs.length) {
        throw new Error(`Embedding response count mismatch: expected ${inputs.length}, received ${allVectors.length}.`);
    }

    return allVectors;
}

function isVectorLike(value) {
    return Array.isArray(value) || ArrayBuffer.isView(value);
}

function cosineSimilarity(a, b) {
    if (!isVectorLike(a) || !isVectorLike(b) || a.length === 0 || b.length === 0 || a.length !== b.length) {
        return 0;
    }

    let dot = 0;
    let normA = 0;
    let normB = 0;

    for (let i = 0; i < a.length; i += 1) {
        const rawA = a[i];
        const rawB = b[i];
        const valueA = typeof rawA === 'number' && Number.isFinite(rawA) ? rawA : (Number(rawA) || 0);
        const valueB = typeof rawB === 'number' && Number.isFinite(rawB) ? rawB : (Number(rawB) || 0);
        dot += valueA * valueB;
        normA += valueA * valueA;
        normB += valueB * valueB;
    }

    if (normA === 0 || normB === 0) {
        return 0;
    }

    return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

function resolveRetrievalConfig(settings, overrides = {}) {
    const topK = Number(overrides.topK ?? settings?.kbTopK);
    const scoreThreshold = Number(overrides.scoreThreshold ?? settings?.kbScoreThreshold);

    return {
        topK: Number.isFinite(topK) && topK > 0 ? topK : DEFAULT_KB_TOP_K,
        scoreThreshold: Number.isFinite(scoreThreshold) ? scoreThreshold : DEFAULT_KB_SCORE_THRESHOLD,
    };
}

module.exports = {
    normalizeEmbeddingEndpoint,
    requestEmbeddings,
    resolveEmbeddingModelId,
    hasConfiguredEmbeddingService,
    cosineSimilarity,
    resolveRetrievalConfig,
};
