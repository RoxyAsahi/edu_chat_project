const test = require('node:test');
const assert = require('assert/strict');
const fs = require('fs-extra');
const os = require('os');
const path = require('path');

const { findStaleEmbeddingDocuments, createEmbeddingStatusService } = require('../src/modules/main/knowledge-base/embeddingStatus');
const { UNKNOWN_EMBEDDING_MODEL } = require('../src/modules/main/knowledge-base/helpers');
const { initializeDatabase, closeDatabase } = require('../src/modules/main/knowledge-base/db');
const { createKnowledgeBaseRepository } = require('../src/modules/main/knowledge-base/repository');

test('documents made with another or an unrecorded model are stale; current ones are not', () => {
    const rows = [
        { documentId: 'd1', documentName: 'a', embeddingModel: 'new', chunks: 3 },
        { documentId: 'd2', documentName: 'b', embeddingModel: 'old', chunks: 2 },
        { documentId: 'd2', documentName: 'b', embeddingModel: 'new', chunks: 1 },
        { documentId: 'd3', documentName: 'c', embeddingModel: UNKNOWN_EMBEDDING_MODEL, chunks: 4 },
        // No model on the chunk: the library-wide model stands in.
        { documentId: 'd4', documentName: 'd', embeddingModel: '', chunks: 1 },
    ];
    const stale = findStaleEmbeddingDocuments(rows, { currentModel: 'new', fallbackModel: 'new' });
    assert.deepEqual(stale.map((item) => item.documentId), ['d2', 'd3']);
    assert.deepEqual(stale[0], { documentId: 'd2', documentName: 'b', staleChunks: 2, models: ['old'] });
    assert.deepEqual(stale[1].models, []);

    assert.deepEqual(
        findStaleEmbeddingDocuments(rows, { currentModel: 'new', fallbackModel: 'old' }).map((item) => item.documentId),
        ['d2', 'd3', 'd4'],
    );
    // Without a current model nothing can be compared except unrecorded chunks.
    assert.deepEqual(findStaleEmbeddingDocuments(rows, { currentModel: '' }).map((item) => item.documentId), ['d3']);
});

test('reprocessing retries only the stale documents, and does nothing without an embedding model', async () => {
    const retried = [];
    let model = 'new';
    const service = createEmbeddingStatusService({
        runtime: { async readSettings() { return {}; } },
        repository: {
            async getKnowledgeBaseById(id) { return { id, embeddingModel: 'new' }; },
            async listDocumentEmbeddingModels() {
                return [
                    { documentId: 'd1', embeddingModel: 'new', chunks: 1 },
                    { documentId: 'd2', embeddingModel: 'old', chunks: 1 },
                ];
            },
        },
        resolveEmbeddingModelId: () => model,
        retryDocument: async (id) => { retried.push(id); },
    });
    assert.deepEqual([...(await service.listStaleDocumentIds('kb'))], ['d2']);
    assert.deepEqual(await service.reprocessStaleDocuments('kb'), { count: 1, documentIds: ['d2'] });
    assert.deepEqual(retried, ['d2']);

    model = '';
    assert.deepEqual(await service.reprocessStaleDocuments('kb'), { count: 0, documentIds: [] });
    assert.deepEqual(retried, ['d2']);
});

test('the repository groups chunk models per finished document', async (t) => {
    const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'unistudy-kb-embedding-status-'));
    t.after(async () => {
        await closeDatabase();
        await fs.remove(tempRoot).catch(() => {});
    });
    await initializeDatabase(tempRoot);
    const repository = createKnowledgeBaseRepository();
    const kb = await repository.createKnowledgeBase({ name: '化学' });
    const makeDoc = async (name) => {
        const document = await repository.createDocument({
            kbId: kb.id, name, storedPath: path.join(tempRoot, name), mimeType: 'text/plain', fileSize: 1, fileHash: `h-${name}`,
        });
        return document;
    };
    const done = await makeDoc('done.txt');
    const pending = await makeDoc('pending.txt');
    await repository.updateDocumentState(done.id, { status: 'done', chunkCount: 2 });
    const chunk = (documentId, chunkIndex, embeddingModel) => repository.insertDocumentChunk({
        kbId: kb.id, documentId, chunkIndex, content: 'x', embedding: [1, 0], createdAt: 1,
        contentType: 'plain', charLength: 1, sectionTitle: '', paragraphIndex: chunkIndex, embeddingModel,
    });
    await chunk(done.id, 0, 'old');
    await chunk(done.id, 1, 'old');
    await chunk(pending.id, 0, 'old');

    const rows = await repository.listDocumentEmbeddingModels(kb.id);
    assert.deepEqual(rows, [{ documentId: done.id, documentName: 'done.txt', embeddingModel: 'old', chunks: 2 }]);
});
