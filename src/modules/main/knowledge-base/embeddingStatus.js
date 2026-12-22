const { UNKNOWN_EMBEDDING_MODEL, LEXICAL_ONLY_EMBEDDING_MODEL } = require('./helpers');

/**
 * Finished documents whose chunks were made with another embedding model than
 * the one set now (or with an unrecorded one). Their vectors cannot be compared
 * with a new question, so they need one more processing run.
 *
 * rows: from repository.listDocumentEmbeddingModels. fallbackModel: the
 * library-wide model, standing in for chunks that carry none of their own.
 * Same rule as isStaleChunk in retrievalService (without the vector-size check,
 * which needs the vectors themselves).
 */
function findStaleEmbeddingDocuments(rows = [], { currentModel = '', fallbackModel = '' } = {}) {
    const current = String(currentModel || '').trim();
    const byDocument = new Map();
    for (const row of Array.isArray(rows) ? rows : []) {
        const model = String(row?.embeddingModel || fallbackModel || '').trim();
        const unknown = model === UNKNOWN_EMBEDDING_MODEL;
        const lexicalOnly = model === LEXICAL_ONLY_EMBEDDING_MODEL;
        const stale = unknown
            || (lexicalOnly && Boolean(current && current !== LEXICAL_ONLY_EMBEDDING_MODEL))
            || Boolean(!lexicalOnly && model && current && model !== current);
        if (!stale) continue;
        const id = String(row?.documentId || '');
        if (!id) continue;
        const entry = byDocument.get(id) || {
            documentId: id,
            documentName: String(row?.documentName || ''),
            staleChunks: 0,
            models: [],
        };
        entry.staleChunks += Number(row?.chunks) || 0;
        if (!unknown && model && !entry.models.includes(model)) entry.models.push(model);
        byDocument.set(id, entry);
    }
    return [...byDocument.values()];
}

/**
 * createEmbeddingStatusService({ runtime, repository, resolveEmbeddingModelId, hasConfiguredEmbeddingService, retryDocument })
 *  - listStaleDocumentIds(kbId) -> Set of document ids
 *  - reprocessStaleDocuments(kbId) -> { count, documentIds }
 */
function createEmbeddingStatusService(deps = {}) {
    const {
        runtime,
        repository,
        resolveEmbeddingModelId,
        hasConfiguredEmbeddingService = null,
        retryDocument,
    } = deps;

    async function listStaleDocuments(kbId) {
        if (!kbId || typeof repository?.listDocumentEmbeddingModels !== 'function') return [];
        const settings = await runtime.readSettings();
        if (typeof hasConfiguredEmbeddingService === 'function' && !hasConfiguredEmbeddingService(settings)) {
            return [];
        }
        const currentModel = resolveEmbeddingModelId(settings);
        // No embedding model set: nothing to compare against, and reprocessing would fail.
        if (!currentModel) return [];
        const kb = await repository.getKnowledgeBaseById(kbId);
        if (!kb) return [];
        const rows = await repository.listDocumentEmbeddingModels(kbId);
        return findStaleEmbeddingDocuments(rows, { currentModel, fallbackModel: kb.embeddingModel || '' });
    }

    async function listStaleDocumentIds(kbId) {
        return new Set((await listStaleDocuments(kbId)).map((item) => item.documentId));
    }

    async function reprocessStaleDocuments(kbId) {
        const stale = await listStaleDocuments(kbId);
        const documentIds = [];
        for (const item of stale) {
            await retryDocument(item.documentId);
            documentIds.push(item.documentId);
        }
        return { count: documentIds.length, documentIds };
    }

    return { listStaleDocuments, listStaleDocumentIds, reprocessStaleDocuments };
}

module.exports = {
    findStaleEmbeddingDocuments,
    createEmbeddingStatusService,
};
