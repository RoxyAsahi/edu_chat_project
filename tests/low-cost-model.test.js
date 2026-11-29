const test = require('node:test');
const assert = require('assert/strict');

const {
    CLOUD_CONTEXT_WINDOW,
    LOCAL_CONTEXT_WINDOW,
    isLocalModelEndpoint,
    resolveContextWindow,
} = require('../src/modules/main/utils/contextWindow');
const { normalizeModelService } = require('../src/modules/main/utils/modelService');
const {
    createRetrievalService,
    describeEmbeddingMismatch,
} = require('../src/modules/main/knowledge-base/retrievalService');
const { cosineSimilarity } = require('../src/modules/main/knowledge-base/embeddings');

test('a model on this computer gets a small context window unless one is set', () => {
    assert.equal(isLocalModelEndpoint('http://127.0.0.1:11434/v1/chat/completions'), true);
    assert.equal(isLocalModelEndpoint('http://localhost:1234/v1'), true);
    assert.equal(isLocalModelEndpoint('', { presetId: 'ollama', apiBaseUrl: 'http://192.168.1.5:11434' }), true);
    // A local OneAPI proxy forwards to cloud models, so it keeps the cloud window.
    assert.equal(isLocalModelEndpoint('http://127.0.0.1:3000/v1'), false);
    assert.equal(isLocalModelEndpoint('https://api.deepseek.com/v1'), false);
    assert.equal(isLocalModelEndpoint('not a url ::'), false);

    assert.equal(resolveContextWindow().contextWindow, CLOUD_CONTEXT_WINDOW);
    assert.equal(resolveContextWindow({ endpoint: 'http://127.0.0.1:11434/v1' }).contextWindow, LOCAL_CONTEXT_WINDOW);
    assert.equal(resolveContextWindow({ endpoint: 'http://127.0.0.1:11434/v1', settings: { localContextWindow: 32768 } }).contextWindow, 32768);
    const own = resolveContextWindow({ endpoint: 'http://127.0.0.1:11434/v1', model: { contextWindow: 16384 } });
    assert.deepEqual(own, { contextWindow: 16384, source: 'model', local: true });
    assert.equal(resolveContextWindow({ model: { contextWindow: 1 } }).contextWindow, 2048);
    assert.equal(resolveContextWindow({ model: { contextWindow: 'x' } }).contextWindow, CLOUD_CONTEXT_WINDOW);
});

test('a model keeps its contextWindow through settings normalization', () => {
    const service = normalizeModelService({
        providers: [{
            id: 'local',
            presetId: 'ollama',
            name: 'Ollama',
            apiBaseUrl: 'http://127.0.0.1:11434',
            models: [{ id: 'qwen2.5:7b', contextWindow: 32768 }, { id: 'llama3' }],
        }],
    });
    const models = service.providers[0].models;
    assert.equal(models.find((m) => m.id === 'qwen2.5:7b').contextWindow, 32768);
    assert.equal('contextWindow' in models.find((m) => m.id === 'llama3'), false);
});

test('a changed embedding model is reported with a notice to reprocess', () => {
    assert.equal(describeEmbeddingMismatch({ kb: { embeddingModel: 'bge-m3', embeddingDim: 1024 }, currentModel: 'bge-m3', queryDim: 1024 }), null);
    // An old library with nothing recorded and matching vectors is fine.
    assert.equal(describeEmbeddingMismatch({ kb: {}, currentModel: 'bge-m3', queryDim: 1024 }), null);
    const changed = describeEmbeddingMismatch({ kb: { embeddingModel: 'bge-m3', embeddingDim: 1024 }, currentModel: 'nomic-embed-text', queryDim: 768, staleChunks: 3, totalChunks: 3 });
    assert.equal(changed.storedModel, 'bge-m3');
    assert.equal(changed.queryDim, 768);
    assert.match(changed.notice, /另一个向量模型/);
    assert.match(changed.notice, /3\/3 段/);
    assert.match(changed.notice, /重新处理/);
});

function makeService({ kb, rows, queryVector, currentModel }) {
    return createRetrievalService({
        runtime: { async readSettings() { return {}; } },
        repository: {
            async getKnowledgeBaseById(kbId) { return { id: kbId, name: '课本', ...kb }; },
            async listChunkRowsByKnowledgeBase() { return rows; },
        },
        requestEmbeddings: async () => [queryVector],
        resolveEmbeddingModelId: () => currentModel,
        requestRerank: async () => [],
        resolveRetrievalConfig: () => ({ topK: 3, scoreThreshold: 0.1 }),
        resolveRerankConfig: () => ({ useRerank: false, rerankModel: '', candidateTopK: 3 }),
        cosineSimilarity,
    });
}

const row = (id, embedding) => ({
    id, document_id: `doc-${id}`, chunk_index: 0, content: `片段 ${id}`, embedding: JSON.stringify(embedding),
    content_type: 'plain', char_length: 4, document_name: '课本',
});

test('retrieval counts chunks whose vector size differs from the query and returns the chunks', async () => {
    const ok = await makeService({
        kb: { embeddingModel: 'm1', embeddingDim: 2 },
        rows: [row('a', [1, 0]), row('b', [0, 1])],
        queryVector: [1, 0],
        currentModel: 'm1',
    }).retrieveKnowledgeBaseContext({ kbId: 'kb', query: '导数' });
    assert.equal(ok.embeddingMismatch, undefined);
    assert.equal(ok.chunks.length, 1);
    assert.equal(ok.chunks[0].content, '片段 a');

    const stale = await makeService({
        kb: { embeddingModel: 'm1', embeddingDim: 3 },
        rows: [row('a', [1, 0, 0]), row('b', [0, 1, 0])],
        queryVector: [1, 0],
        currentModel: 'm2',
    }).retrieveKnowledgeBaseContext({ kbId: 'kb', query: '导数' });
    assert.equal(stale.itemCount, 0);
    assert.equal(stale.embeddingMismatch.staleChunks, 2);
    assert.equal(stale.embeddingMismatch.currentModel, 'm2');
});
