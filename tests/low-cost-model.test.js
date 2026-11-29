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

test('the embedding model is checked per chunk, so one reprocessed document does not hide the others', async () => {
    const rowWith = (id, model, doc) => ({ ...row(id, [1, 0]), embedding_model: model, document_id: doc, document_name: doc === 'd1' ? '课本' : '讲义' });
    // The library value says m2 (the last document processed), but d2 was made with m1.
    const mixed = await makeService({
        kb: { embeddingModel: 'm2', embeddingDim: 2 },
        rows: [rowWith('a', 'm2', 'd1'), rowWith('b', 'm1', 'd2'), rowWith('c', 'm1', 'd2')],
        queryVector: [1, 0],
        currentModel: 'm2',
    }).retrieveKnowledgeBaseContext({ kbId: 'kb', query: '导数' });
    assert.equal(mixed.embeddingMismatch.staleChunks, 2);
    assert.deepEqual(mixed.embeddingMismatch.staleDocuments, ['讲义']);
    assert.equal(mixed.embeddingMismatch.storedModel, 'm1');
    assert.match(mixed.embeddingMismatch.notice, /2\/3 段/);
    assert.match(mixed.embeddingMismatch.notice, /重新处理《讲义》/);

    // All chunks match the current model even though the library value is older: no notice.
    const fine = await makeService({
        kb: { embeddingModel: 'm1', embeddingDim: 2 },
        rows: [rowWith('a', 'm2', 'd1'), rowWith('b', 'm2', 'd2')],
        queryVector: [1, 0],
        currentModel: 'm2',
    }).retrieveKnowledgeBaseContext({ kbId: 'kb', query: '导数' });
    assert.equal(fine.embeddingMismatch, undefined);
});

test('more than three stale documents are summed up', () => {
    const many = describeEmbeddingMismatch({ currentModel: 'm2', staleChunks: 4, totalChunks: 4, staleDocuments: ['甲', '乙', '丙', '丁'] });
    assert.match(many.notice, /《甲》《乙》《丙》 等 4 篇/);
});

test('common local model servers are recognised by port, a local gateway preset is not', () => {
    for (const port of ['8080', '8000', '1337', '5000', '5001']) {
        assert.equal(isLocalModelEndpoint(`http://127.0.0.1:${port}/v1`), true, port);
    }
    assert.equal(isLocalModelEndpoint('http://0.0.0.0:8080/v1'), true);
    assert.equal(isLocalModelEndpoint('http://192.168.1.5:8080/v1'), false);
    assert.equal(isLocalModelEndpoint('http://127.0.0.1:8080/v1', { presetId: 'oneapi-compatible' }), false);
    assert.equal(isLocalModelEndpoint('https://api.deepseek.com/v1'), false);
});

test('chunks whose model was never recorded ask for one reprocessing', async () => {
    const legacy = (id, doc) => ({ ...row(id, [1, 0]), embedding_model: 'unknown', document_id: doc, document_name: '旧讲义' });
    const result = await makeService({
        kb: { embeddingModel: 'm2', embeddingDim: 2 },
        rows: [legacy('a', 'd1'), { ...row('b', [1, 0]), embedding_model: 'm2', document_id: 'd2', document_name: '新课本' }],
        queryVector: [1, 0],
        currentModel: 'm2',
    }).retrieveKnowledgeBaseContext({ kbId: 'kb', query: '导数' });
    assert.equal(result.embeddingMismatch.staleChunks, 1);
    assert.equal(result.embeddingMismatch.unknownChunks, 1);
    assert.deepEqual(result.embeddingMismatch.staleDocuments, ['旧讲义']);
    assert.match(result.embeddingMismatch.notice, /没有记下.*重新处理一次/);
});

test('a provider the learner marked wins over the preset and the port guess', () => {
    const { describeModelLocality } = require('../src/modules/main/utils/contextWindow');
    // 8000 is also a common proxy port: only a guess, and only for a custom provider.
    assert.deepEqual(describeModelLocality('', { presetId: 'custom-openai-compatible', apiBaseUrl: 'http://127.0.0.1:8000' }), { local: true, source: 'port' });
    assert.deepEqual(describeModelLocality('', { presetId: 'custom-openai-compatible', apiBaseUrl: 'http://127.0.0.1:8000', runsLocally: false }), { local: false, source: 'user' });
    assert.deepEqual(describeModelLocality('', { presetId: 'openai', apiBaseUrl: 'http://127.0.0.1:8080' }), { local: false, source: 'preset' });
    assert.deepEqual(describeModelLocality('', { presetId: 'ollama', apiBaseUrl: 'http://10.0.0.2:11434', runsLocally: false }), { local: false, source: 'user' });
    assert.equal(isLocalModelEndpoint('', { presetId: 'oneapi-compatible', apiBaseUrl: 'http://127.0.0.1:3000', runsLocally: true }), true);
    const service = normalizeModelService({ providers: [{ id: 'p', presetId: 'custom-openai-compatible', apiBaseUrl: 'http://127.0.0.1:8000', runsLocally: false }] });
    assert.equal(service.providers.find((p) => p.id === 'p').runsLocally, false);
});
