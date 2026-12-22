const test = require('node:test');
const assert = require('assert/strict');

const fs = require('fs-extra');
const os = require('os');
const path = require('path');

const {
    buildContextText,
    createEmbeddingCache,
    createRetrievalService,
    parseChunkEmbedding,
} = require('../src/modules/main/knowledge-base/retrievalService');
const { cosineSimilarity } = require('../src/modules/main/knowledge-base/embeddings');
const { createMainProcessLogger } = require('../src/modules/main/utils/mainProcessLogger');

test('retrieval falls back to vector ranking when rerank fails', async () => {
    const service = createRetrievalService({
        runtime: {
            async readSettings() {
                return {};
            },
        },
        repository: {
            async getKnowledgeBaseById(kbId) {
                return { id: kbId, name: 'KB Demo' };
            },
            async listChunkRowsByKnowledgeBase() {
                return [
                    {
                        id: 'chunk-1',
                        document_id: 'doc-1',
                        chunk_index: 0,
                        content: 'Alpha content',
                        embedding: JSON.stringify([1, 0]),
                        content_type: 'plain',
                        char_length: 13,
                        section_title: 'Intro',
                        page_number: 2,
                        paragraph_index: 1,
                        document_name: 'Alpha',
                    },
                    {
                        id: 'chunk-2',
                        document_id: 'doc-2',
                        chunk_index: 0,
                        content: 'Beta content',
                        embedding: JSON.stringify([0.4, 0]),
                        content_type: 'plain',
                        char_length: 12,
                        section_title: 'Body',
                        page_number: 3,
                        paragraph_index: 2,
                        document_name: 'Beta',
                    },
                ];
            },
        },
        requestEmbeddings: async () => [[1, 0]],
        requestRerank: async () => {
            throw new Error('rerank unavailable');
        },
        resolveRetrievalConfig: () => ({
            topK: 1,
            scoreThreshold: 0,
        }),
        resolveRerankConfig: () => ({
            useRerank: true,
            rerankModel: 'rerank-x',
            candidateTopK: 2,
        }),
        cosineSimilarity(query, embedding) {
            return query[0] * embedding[0];
        },
    });

    const result = await service.searchKnowledgeBase({
        kbId: 'kb-1',
        query: 'alpha',
    });

    assert.equal(result.kbId, 'kb-1');
    assert.equal(result.kbName, 'KB Demo');
    assert.equal(result.itemCount, 1);
    assert.equal(result.items[0].documentId, 'doc-1');
    assert.equal(result.rerankApplied, false);
    assert.equal(result.rerankFallbackReason, 'rerank unavailable');
  });

test('retrieval can be limited to selected documents', async () => {
    let requestedDocumentIds = null;
    const service = createRetrievalService({
        runtime: {
            async readSettings() {
                return {};
            },
        },
        repository: {
            async getKnowledgeBaseById(kbId) {
                return { id: kbId, name: 'KB Demo' };
            },
            async listChunkRowsByKnowledgeBase(_kbId, documentIds) {
                requestedDocumentIds = documentIds;
                return [
                    {
                        id: 'chunk-2',
                        document_id: 'doc-2',
                        chunk_index: 0,
                        content: 'Beta selected content',
                        embedding: JSON.stringify([1, 0]),
                        content_type: 'plain',
                        char_length: 21,
                        section_title: null,
                        page_number: null,
                        paragraph_index: null,
                        document_name: 'Beta',
                    },
                ];
            },
        },
        requestEmbeddings: async () => [[1, 0]],
        requestRerank: async () => [],
        resolveRetrievalConfig: () => ({
            topK: 3,
            scoreThreshold: 0,
        }),
        resolveRerankConfig: () => ({
            useRerank: false,
            rerankModel: '',
            candidateTopK: 3,
        }),
        cosineSimilarity(query, embedding) {
            return query[0] * embedding[0];
        },
    });

    const result = await service.retrieveKnowledgeBaseContext({
        kbId: 'kb-1',
        query: 'beta',
        documentIds: ['doc-2'],
    });

    assert.deepEqual(requestedDocumentIds, ['doc-2']);
    assert.equal(result.itemCount, 1);
    assert.equal(result.refs[0].documentId, 'doc-2');
});

test('retrieval returns no context when every source document is unchecked', async () => {
    let embeddingRequested = false;
    let chunksRequested = false;
    const service = createRetrievalService({
        runtime: {
            async readSettings() {
                return {};
            },
        },
        repository: {
            async getKnowledgeBaseById(kbId) {
                return { id: kbId, name: 'KB Demo' };
            },
            async listChunkRowsByKnowledgeBase() {
                chunksRequested = true;
                return [];
            },
        },
        requestEmbeddings: async () => {
            embeddingRequested = true;
            return [[1, 0]];
        },
        requestRerank: async () => [],
        resolveRetrievalConfig: () => ({
            topK: 3,
            scoreThreshold: 0,
        }),
        resolveRerankConfig: () => ({
            useRerank: false,
            rerankModel: '',
            candidateTopK: 3,
        }),
        cosineSimilarity() {
            return 0;
        },
    });

    const result = await service.retrieveKnowledgeBaseContext({
        kbId: 'kb-1',
        query: 'beta',
        documentIds: [],
    });

    assert.equal(result.itemCount, 0);
    assert.equal(result.contextText, '');
    assert.equal(embeddingRequested, false);
    assert.equal(chunksRequested, false);
});

test('buildContextText formats retrieval context with available locators', () => {
    const contextText = buildContextText([
        {
            documentName: 'Alpha',
            content: 'Important note',
            pageNumber: 7,
            paragraphIndex: 3,
            sectionTitle: 'Summary',
        },
    ]);

    assert.match(contextText, /\[1\] Alpha/);
    assert.match(contextText, /Page: 7/);
    assert.match(contextText, /Paragraph: 3/);
    assert.match(contextText, /Section: Summary/);
    assert.match(contextText, /Important note/);
});

test('embedding cache reuses parsed Float64Array vectors, invalidates on update, and bounds size', () => {
    const cache = createEmbeddingCache(16);
    const row = { id: 'c-1', embedding: JSON.stringify([0.6, 0.8]) };
    const first = parseChunkEmbedding(row, cache);
    const second = parseChunkEmbedding(row, cache);

    assert.equal(first, second);
    assert.ok(first instanceof Float64Array);
    assert.ok(Math.abs(cosineSimilarity([0.6, 0.8], first) - 1) < 1e-9);
    assert.equal(cache.stats().hits, 1);
    assert.equal(cache.stats().misses, 1);

    // Updating the raw JSON invalidates cached vector transparently.
    const updatedRow = { id: 'c-1', embedding: JSON.stringify([0, 1]) };
    const updated = parseChunkEmbedding(updatedRow, cache);
    assert.notEqual(updated, first);
    assert.equal(updated[1], 1);

    // Evicts oldest entries once capacity limit is reached.
    for (let idx = 0; idx < 25; idx += 1) {
        parseChunkEmbedding({ id: `evict-${idx}`, embedding: '[1,0]' }, cache);
    }
    assert.ok(cache.size() <= 16);
});

test('mainProcessLogger buffers async writes, rotates oversized files, and flushes synchronously on exit', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'unistudy-logger-'));
    try {
        const logger = createMainProcessLogger({
            resolveLogDir: () => tmpDir,
            flushIntervalMs: 15,
            maxBufferBytes: 1024,
            maxFileBytes: 64 * 1024,
        });

        logger.appendLine('[info] line-1');
        logger.appendLine('[info] line-2');
        await logger.flushAsync();

        const logPath = path.join(tmpDir, 'main-process.log');
        const content = await fs.readFile(logPath, 'utf8');
        assert.match(content, /line-1/);
        assert.match(content, /line-2/);

        // Sync flush path writes queued lines immediately before process exit.
        logger.appendLine('[warn] final-line');
        logger.flushSync();
        const afterSync = await fs.readFile(logPath, 'utf8');
        assert.match(afterSync, /final-line/);

        // Oversized log file rotates cleanly to .prev.log.
        await fs.writeFile(logPath, 'x'.repeat(70 * 1024), 'utf8');
        logger.appendLine('[info] post-rotate');
        logger.flushSync();
        const rotatedPath = path.join(tmpDir, 'main-process.prev.log');
        assert.equal(await fs.pathExists(rotatedPath), true);
        const freshLog = await fs.readFile(logPath, 'utf8');
        assert.match(freshLog, /post-rotate/);
    } finally {
        await fs.remove(tmpDir);
    }
});

test('retrieveKnowledgeBaseContext short-circuits empty KB without calling embeddings and degrades to lexical search on HTTP 530', async () => {
    let embedCalls = 0;
    const emptyService = createRetrievalService({
        runtime: { readSettings: async () => ({}) },
        repository: {
            async getKnowledgeBaseById(kbId) { return { id: kbId, name: 'Empty KB' }; },
            async listChunkRowsByKnowledgeBase() { return []; },
        },
        requestEmbeddings: async () => {
            embedCalls += 1;
            throw new Error('HTTP 530');
        },
        requestRerank: async () => [],
        resolveRetrievalConfig: () => ({ topK: 3, scoreThreshold: 0.2 }),
        resolveRerankConfig: () => ({ useRerank: true, rerankModel: 'rerank-1', candidateTopK: 6 }),
        cosineSimilarity: () => 0,
    });

    const emptyResult = await emptyService.retrieveKnowledgeBaseContext({ kbId: 'kb-empty', query: '勾股定理' });
    assert.equal(emptyResult.itemCount, 0);
    assert.equal(embedCalls, 0);

    let rerankCalls = 0;
    const fallbackService = createRetrievalService({
        runtime: { readSettings: async () => ({}) },
        repository: {
            async getKnowledgeBaseById(kbId) { return { id: kbId, name: 'Math KB' }; },
            async listChunkRowsByKnowledgeBase() {
                return [
                    { id: 'c1', document_id: 'd1', document_name: '几何笔记.md', chunk_index: 0, content: '勾股定理公式为 a^2 + b^2 = c^2，适用于直角三角形。', embedding: '[0,1]' },
                    { id: 'c2', document_id: 'd2', document_name: '英语课文.md', chunk_index: 0, content: 'Past simple tense uses did plus base verb.', embedding: '[1,0]' },
                ];
            },
        },
        requestEmbeddings: async () => {
            throw new Error('模型中转服务暂时不可达（HTTP 530）');
        },
        requestRerank: async () => {
            rerankCalls += 1;
            return [];
        },
        resolveRetrievalConfig: () => ({ topK: 3, scoreThreshold: 0.2 }),
        resolveRerankConfig: () => ({ useRerank: true, rerankModel: 'rerank-1', candidateTopK: 6 }),
        cosineSimilarity: () => 0,
    });

    const fallbackResult = await fallbackService.retrieveKnowledgeBaseContext({ kbId: 'kb-math', query: '勾股定理 直角三角形' });
    assert.equal(fallbackResult.itemCount, 1);
    assert.equal(fallbackResult.refs[0].documentName, '几何笔记.md');
    assert.match(fallbackResult.embeddingFallbackReason || '', /530/);
    assert.equal(rerankCalls, 0);
});

