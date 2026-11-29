const test = require('node:test');
const assert = require('assert/strict');
const fs = require('fs-extra');
const os = require('os');
const path = require('path');

const { createRetrievalService, createQueryEmbeddingCache } = require('../src/modules/main/knowledge-base/retrievalService');
const { cosineSimilarity } = require('../src/modules/main/knowledge-base/embeddings');
const { initializeDatabase, closeDatabase } = require('../src/modules/main/knowledge-base/db');
const { createKnowledgeBaseRepository } = require('../src/modules/main/knowledge-base/repository');

function row(id, documentId, vector) {
    return {
        id, document_id: documentId, chunk_index: 0, content: `text ${id}`, embedding: JSON.stringify(vector),
        content_type: 'plain', char_length: 6, document_name: documentId,
    };
}

function makeService({ rows, signature }) {
    const calls = { list: 0, embed: 0 };
    const service = createRetrievalService({
        runtime: { async readSettings() { return {}; } },
        repository: {
            async getKnowledgeBaseById(kbId) { return { id: kbId, name: 'KB' }; },
            async getChunkRowsSignature() { return signature.value; },
            async listChunkRowsByKnowledgeBase() { calls.list += 1; return rows.value; },
        },
        requestEmbeddings: async () => { calls.embed += 1; return [[1, 0]]; },
        requestRerank: async () => [],
        resolveRetrievalConfig: () => ({ topK: 5, scoreThreshold: 0 }),
        resolveRerankConfig: () => ({ useRerank: false, rerankModel: '', candidateTopK: 5 }),
        cosineSimilarity,
        resolveEmbeddingModelId: () => 'embed-model',
    });
    return { service, calls };
}

test('an unchanged library is not read again, and the same question is not embedded again', async () => {
    const rows = { value: [row('c1', 'd1', [1, 0]), row('c2', 'd2', [0.5, 0.5])] };
    const signature = { value: 'v1' };
    const { service, calls } = makeService({ rows, signature });

    const first = await service.searchKnowledgeBase({ kbId: 'kb', query: '牛顿第二定律' });
    const second = await service.searchKnowledgeBase({ kbId: 'kb', query: '牛顿第二定律' });
    assert.equal(first.itemCount, 2);
    assert.deepEqual(second.items.map((item) => item.chunkId), first.items.map((item) => item.chunkId));
    assert.equal(calls.list, 1);
    assert.equal(calls.embed, 1);

    // A document filter is applied to the cached rows.
    const filtered = await service.searchKnowledgeBase({ kbId: 'kb', query: '牛顿第二定律', documentIds: ['d2'] });
    assert.deepEqual(filtered.items.map((item) => item.chunkId), ['c2']);
    assert.equal(calls.list, 1);

    // The library changed: rows are read again and the new chunk is found.
    rows.value = [...rows.value, row('c3', 'd3', [1, 0])];
    signature.value = 'v2';
    const third = await service.searchKnowledgeBase({ kbId: 'kb', query: '牛顿第二定律' });
    assert.equal(calls.list, 2);
    assert.ok(third.items.some((item) => item.chunkId === 'c3'));
});

test('a failed query embedding is not cached', async () => {
    const cache = createQueryEmbeddingCache(4);
    let calls = 0;
    await cache.get('m', 'q', async () => { calls += 1; return []; });
    const vector = await cache.get('m', 'q', async () => { calls += 1; return [1, 2]; });
    assert.deepEqual(vector, [1, 2]);
    await cache.get('m', 'q', async () => { calls += 1; return [9]; });
    assert.equal(calls, 2);
    // Another embedding model gets its own vector.
    assert.deepEqual(await cache.get('other', 'q', async () => [3]), [3]);
});

test('the library signature changes when chunks, names or document status change', async (t) => {
    const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'unistudy-kb-signature-'));
    t.after(async () => {
        await closeDatabase();
        await fs.remove(tempRoot).catch(() => {});
    });
    await initializeDatabase(tempRoot);
    const repository = createKnowledgeBaseRepository();
    const kb = await repository.createKnowledgeBase({ name: '物理' });
    const document = await repository.createDocument({
        kbId: kb.id, name: 'a.txt', storedPath: path.join(tempRoot, 'a.txt'), mimeType: 'text/plain', fileSize: 1, fileHash: 'h-a',
    });
    await repository.updateDocumentState(document.id, { status: 'done', chunkCount: 1 });
    const empty = await repository.getChunkRowsSignature(kb.id);

    await repository.insertDocumentChunk({ kbId: kb.id, documentId: document.id, chunkIndex: 0, content: 'x', embedding: [1, 0], createdAt: 1, contentType: 'plain', charLength: 1, sectionTitle: 'Intro', paragraphIndex: 1,
    });
    const withChunk = await repository.getChunkRowsSignature(kb.id);
    assert.notEqual(withChunk, empty);
    assert.equal(await repository.getChunkRowsSignature(kb.id), withChunk);

    await new Promise((resolve) => setTimeout(resolve, 5));
    await repository.renameKnowledgeBaseDocument(document.id, { name: 'b.txt' });
    const renamed = await repository.getChunkRowsSignature(kb.id);
    assert.notEqual(renamed, withChunk);

    await repository.updateDocumentState(document.id, { status: 'processing' });
    assert.notEqual(await repository.getChunkRowsSignature(kb.id), renamed);
});
