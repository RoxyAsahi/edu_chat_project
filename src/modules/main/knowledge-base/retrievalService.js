const {
    buildSnippet,
    roundScore,
    toNumber,
    toOptionalNumber,
    UNKNOWN_EMBEDDING_MODEL,
} = require('./helpers');

const DEFAULT_EMBEDDING_CACHE_MAX = 8000;

function createEmbeddingCache(maxEntries = DEFAULT_EMBEDDING_CACHE_MAX) {
    const limit = Math.max(16, Number(maxEntries) || DEFAULT_EMBEDDING_CACHE_MAX);
    const store = new Map();
    let hits = 0;
    let misses = 0;

    function getOrParse(cacheKey, rawEmbedding) {
        if (Array.isArray(rawEmbedding) || ArrayBuffer.isView(rawEmbedding)) {
            return rawEmbedding;
        }
        if (typeof rawEmbedding !== 'string' || !rawEmbedding) {
            return [];
        }

        const key = cacheKey ? String(cacheKey) : '';
        if (key && store.has(key)) {
            const entry = store.get(key);
            if (entry.raw === rawEmbedding) {
                hits += 1;
                // Refresh recency for bounded LRU eviction.
                store.delete(key);
                store.set(key, entry);
                return entry.vector;
            }
            store.delete(key);
        }

        misses += 1;
        let vector = [];
        try {
            const parsed = JSON.parse(rawEmbedding);
            if (Array.isArray(parsed) && parsed.length > 0) {
                const typed = new Float64Array(parsed.length);
                for (let i = 0; i < parsed.length; i += 1) {
                    const numeric = Number(parsed[i]);
                    typed[i] = Number.isFinite(numeric) ? numeric : 0;
                }
                vector = typed;
            }
        } catch (_error) {
            vector = [];
        }

        if (key) {
            if (store.size >= limit) {
                const oldestKey = store.keys().next().value;
                if (oldestKey !== undefined) {
                    store.delete(oldestKey);
                }
            }
            store.set(key, { raw: rawEmbedding, vector });
        }

        return vector;
    }

    return {
        getOrParse,
        clear: () => store.clear(),
        size: () => store.size,
        stats: () => ({ hits, misses, size: store.size, maxEntries: limit }),
    };
}

const DEFAULT_CHUNK_ROWS_CACHE_LIBRARIES = 4;
const DEFAULT_QUERY_EMBEDDING_CACHE_MAX = 64;

/**
 * Keeps each library's chunk rows in memory between questions. Before use, a
 * cheap signature query (repository.getChunkRowsSignature) checks the library
 * has not changed; only then are the rows (text and vectors) read again. A
 * repository without that method is read every time, as before.
 */
function createChunkRowsCache(repository, maxLibraries = DEFAULT_CHUNK_ROWS_CACHE_LIBRARIES, maxRows = DEFAULT_EMBEDDING_CACHE_MAX) {
    const limit = Math.max(1, Number(maxLibraries) || DEFAULT_CHUNK_ROWS_CACHE_LIBRARIES);
    // The vectors are the same strings the embedding cache keeps, so holding up
    // to its size adds little; a bigger library is read each time as before.
    const rowLimit = Math.max(1, Number(maxRows) || DEFAULT_EMBEDDING_CACHE_MAX);
    const store = new Map();
    let cachedRows = 0;
    function drop(key) {
        const old = store.get(key);
        if (!old) return;
        cachedRows -= old.rows.length;
        store.delete(key);
    }
    let hits = 0;
    let misses = 0;

    async function list(kbId, documentIds = null) {
        if (typeof repository?.getChunkRowsSignature !== 'function') {
            return repository.listChunkRowsByKnowledgeBase(kbId, documentIds);
        }
        const key = String(kbId);
        const signature = await repository.getChunkRowsSignature(kbId);
        let entry = store.get(key);
        if (entry && entry.signature === signature) {
            hits += 1;
            store.delete(key);
            store.set(key, entry);
        } else {
            misses += 1;
            drop(key);
            const rows = await repository.listChunkRowsByKnowledgeBase(kbId, null);
            entry = { signature, rows };
            if (rows.length <= rowLimit) {
                while (store.size && (store.size >= limit || cachedRows + rows.length > rowLimit)) {
                    drop(store.keys().next().value);
                }
                store.set(key, entry);
                cachedRows += rows.length;
            }
        }
        if (!Array.isArray(documentIds)) return entry.rows;
        const wanted = new Set(documentIds.map((id) => String(id)));
        return entry.rows.filter((row) => wanted.has(String(row.document_id)));
    }

    return {
        list,
        clear: () => {
            store.clear();
            cachedRows = 0;
        },
        stats: () => ({ hits, misses, libraries: store.size, rows: cachedRows, maxLibraries: limit, maxRows: rowLimit }),
    };
}

/** The same question asked again (or by another feature) reuses its vector. */
function createQueryEmbeddingCache(maxEntries = DEFAULT_QUERY_EMBEDDING_CACHE_MAX) {
    const limit = Math.max(1, Number(maxEntries) || DEFAULT_QUERY_EMBEDDING_CACHE_MAX);
    const store = new Map();
    return {
        async get(model, query, compute) {
            const key = JSON.stringify([model, query]);
            if (store.has(key)) {
                const value = store.get(key);
                store.delete(key);
                store.set(key, value);
                return value;
            }
            const value = await compute();
            // Only a real vector is kept; a failed or empty answer is asked again next time.
            if (value && value.length) {
                if (store.size >= limit) store.delete(store.keys().next().value);
                store.set(key, value);
            }
            return value;
        },
        clear: () => store.clear(),
        size: () => store.size,
    };
}

function parseChunkEmbedding(row, embeddingCache = null) {
    if (!row) return [];
    if (embeddingCache && typeof embeddingCache.getOrParse === 'function') {
        return embeddingCache.getOrParse(row.id, row.embedding);
    }
    if (Array.isArray(row.embedding) || ArrayBuffer.isView(row.embedding)) {
        return row.embedding;
    }
    try {
        const parsed = JSON.parse(row.embedding);
        return Array.isArray(parsed) ? parsed : [];
    } catch (_error) {
        return [];
    }
}

function mapChunkRowToCandidate(row, vectorScore) {
    return {
        chunkId: row.id,
        documentId: row.document_id,
        chunkIndex: toNumber(row.chunk_index, 0),
        content: row.content,
        documentName: row.document_name,
        contentType: row.content_type || 'plain',
        charLength: toNumber(row.char_length, String(row.content || '').length),
        sectionTitle: row.section_title || null,
        pageNumber: toOptionalNumber(row.page_number, null),
        paragraphIndex: toOptionalNumber(row.paragraph_index, null),
        vectorScore,
    };
}

function formatRetrievalRef(kbId, item) {
    return {
        kbId,
        documentId: item.documentId,
        chunkId: item.chunkId,
        documentName: item.documentName,
        chunkIndex: item.chunkIndex,
        contentType: item.contentType,
        sectionTitle: item.sectionTitle || null,
        pageNumber: toOptionalNumber(item.pageNumber, null),
        paragraphIndex: toOptionalNumber(item.paragraphIndex, null),
        snippet: buildSnippet(item.content),
        vectorScore: roundScore(item.vectorScore),
        ...(Number.isFinite(item.rerankScore) ? { rerankScore: roundScore(item.rerankScore) } : {}),
        score: roundScore(item.score),
    };
}

function buildContextText(finalItems) {
    if (finalItems.length === 0) {
        return '';
    }

    return [
        'Knowledge base context:',
        ...finalItems.map((item, index) => {
            const headerParts = [`[${index + 1}] ${item.documentName}`];
            if (Number.isFinite(item.pageNumber)) {
                headerParts.push(`Page: ${item.pageNumber}`);
            }
            if (Number.isFinite(item.paragraphIndex)) {
                headerParts.push(`Paragraph: ${item.paragraphIndex}`);
            }
            if (item.sectionTitle) {
                headerParts.push(`Section: ${item.sectionTitle}`);
            }
            return `${headerParts.join(' | ')}\n${item.content}`;
        }),
        'Use the retrieved context when it is relevant. If it is not relevant, answer normally.',
    ].join('\n\n');
}

/**
 * Chunks made with another embedding model cannot be compared with the query
 * (a different vector size scores 0; the same size gives meaningless scores).
 * Returns null when all is well, else what is wrong and a notice in Chinese.
 */
function describeEmbeddingMismatch({
    kb = null, currentModel = '', queryDim = 0, staleChunks = 0, totalChunks = 0, staleDocuments = [], staleModel = '', unknownChunks = 0,
} = {}) {
    const storedModel = String(staleModel || kb?.embeddingModel || '');
    const storedDim = Number(kb?.embeddingDim) || 0;
    // With chunks counted one by one, the library-wide value (only the latest
    // document's model) must not flag the whole library.
    const counted = totalChunks > 0;
    const modelChanged = !counted && Boolean(storedModel && currentModel && storedModel !== currentModel);
    const dimChanged = !counted && Boolean(storedDim && queryDim && storedDim !== queryDim);
    if (!modelChanged && !dimChanged && staleChunks === 0) return null;
    const share = counted && staleChunks > 0 ? `其中 ${staleChunks}/${totalChunks} 段` : '';
    const docs = (Array.isArray(staleDocuments) ? staleDocuments : []).filter(Boolean);
    const shown = docs.slice(0, 3).map((name) => `《${name}》`).join('');
    const which = docs.length === 0
        ? '这些资料'
        : `${shown}${docs.length > 3 ? ` 等 ${docs.length} 篇` : ''}`;
    return {
        storedModel,
        currentModel: String(currentModel || ''),
        storedDim,
        queryDim: Number(queryDim) || 0,
        staleChunks,
        totalChunks,
        staleDocuments: docs,
        unknownChunks,
        notice: unknownChunks > 0 && unknownChunks >= staleChunks
            ? `这个资料库有资料整理时没有记下用的是哪个向量模型${share ? `（${share}）` : ''}，检索可能不准。请在资料库里把${which}重新处理一次。`
            : `这个资料库有资料是用另一个向量模型整理的${share ? `（${share}对不上）` : ''}，换模型后检索会不准。请在资料库里重新处理${which}。`,
    };
}

/** A chunk is stale when its vector size differs from the query, or the model it was made with is not the current one. */
function isStaleChunk(row, vector, { queryDim = 0, currentModel = '', fallbackModel = '' } = {}) {
    if (queryDim && vector?.length && vector.length !== queryDim) return true;
    // Saved before the model was recorded per chunk: reprocess once to be sure.
    if (row?.embedding_model === UNKNOWN_EMBEDDING_MODEL) return true;
    const model = String(row?.embedding_model || fallbackModel || '');
    return Boolean(model && currentModel && model !== currentModel);
}

function createRetrievalService(deps = {}) {
    const runtime = deps.runtime;
    const repository = deps.repository;
    const requestEmbeddings = deps.requestEmbeddings;
    const requestRerank = deps.requestRerank;
    const resolveRetrievalConfig = deps.resolveRetrievalConfig;
    const resolveRerankConfig = deps.resolveRerankConfig;
    const cosineSimilarity = deps.cosineSimilarity;
    const resolveEmbeddingModelId = deps.resolveEmbeddingModelId || (() => '');
    const embeddingCache = deps.embeddingCache || createEmbeddingCache(deps.embeddingCacheMaxEntries);
    const chunkRowsCache = deps.chunkRowsCache || createChunkRowsCache(repository, deps.chunkRowsCacheLibraries, deps.embeddingCacheMaxEntries);
    const queryEmbeddingCache = deps.queryEmbeddingCache || createQueryEmbeddingCache(deps.queryEmbeddingCacheMaxEntries);

    async function rankKnowledgeBaseChunks(payload = {}) {
        const kbId = payload.kbId;
        const query = String(payload.query || '').trim();
        if (!kbId || !query) {
            return {
                kbId,
                query,
                refs: [],
                contextText: '',
                itemCount: 0,
                vectorCandidates: [],
                finalItems: [],
                rerankApplied: false,
                rerankFallbackReason: null,
                threshold: 0,
                topK: 0,
                candidateTopK: 0,
            };
        }

        const kb = await repository.getKnowledgeBaseById(kbId);
        if (!kb) {
            throw new Error('Knowledge base not found.');
        }

        const documentIds = Array.isArray(payload.documentIds)
            ? [...new Set(payload.documentIds.map((id) => String(id || '').trim()).filter(Boolean))]
            : null;
        const hasDocumentFilter = Array.isArray(payload.documentIds);
        const settings = await runtime.readSettings();
        const { topK, scoreThreshold } = resolveRetrievalConfig(settings, payload);
        const { useRerank, rerankModel, candidateTopK } = resolveRerankConfig(settings, payload);

        if (hasDocumentFilter && documentIds.length === 0) {
            return {
                kbId,
                kbName: kb.name,
                query,
                refs: [],
                contextText: '',
                itemCount: 0,
                topK,
                candidateTopK,
                threshold: scoreThreshold,
                useRerank,
                rerankModel,
                rerankApplied: false,
                rerankFallbackReason: null,
                vectorCandidates: [],
                finalItems: [],
            };
        }

        const chunkRows = await chunkRowsCache.list(kbId, documentIds);
        if (!Array.isArray(chunkRows) || chunkRows.length === 0) {
            return {
                kbId,
                kbName: kb.name,
                query,
                refs: [],
                contextText: '',
                itemCount: 0,
                topK,
                candidateTopK,
                threshold: scoreThreshold,
                useRerank,
                rerankModel,
                rerankApplied: false,
                rerankFallbackReason: null,
                vectorCandidates: [],
                finalItems: [],
            };
        }

        const currentModel = resolveEmbeddingModelId(settings);
        let queryEmbedding = null;
        let embeddingFallbackReason = null;
        try {
            queryEmbedding = await queryEmbeddingCache.get(
                currentModel,
                query,
                async () => (await requestEmbeddings(settings, [query]))?.[0],
            );
        } catch (error) {
            embeddingFallbackReason = error?.message || 'Embedding provider unavailable';
            queryEmbedding = null;
        }

        // Score every row first and build the full candidate only for rows that
        // pass the threshold, so a large library does not allocate an object per chunk.
        const scored = [];
        const queryDim = queryEmbedding?.length || 0;
        // Old chunks carry no model of their own; the library's value stands in.
        const fallbackModel = String(kb?.embeddingModel || '');
        let staleChunks = 0;
        let unknownChunks = 0;
        const staleDocuments = new Map();
        const staleModels = new Map();

        if (queryDim > 0) {
            for (const row of chunkRows) {
                const vector = parseChunkEmbedding(row, embeddingCache);
                if (isStaleChunk(row, vector, { queryDim, currentModel, fallbackModel })) {
                    staleChunks += 1;
                    const docKey = String(row.document_id || row.document_name || '');
                    if (!staleDocuments.has(docKey)) staleDocuments.set(docKey, String(row.document_name || ''));
                    const model = String(row.embedding_model || fallbackModel || '');
                    if (model === UNKNOWN_EMBEDDING_MODEL) unknownChunks += 1;
                    else if (model) staleModels.set(model, (staleModels.get(model) || 0) + 1);
                }
                const vectorScore = cosineSimilarity(queryEmbedding, vector);
                if (vectorScore >= scoreThreshold) scored.push({ row, vectorScore });
            }
        } else {
            const rawTokens = String(query || '')
                .toLowerCase()
                .match(/[\u4e00-\u9fff]{2,}|[a-z0-9_]{2,}/g) || [];
            const queryTerms = new Set(rawTokens);
            if (queryTerms.size === 0) {
                for (const ch of String(query || '').toLowerCase()) {
                    if (/[\u4e00-\u9fff]/.test(ch)) queryTerms.add(ch);
                }
            }
            for (const row of chunkRows) {
                const haystack = `${row.document_name || ''}\n${row.section_title || ''}\n${row.content || ''}`.toLowerCase();
                if (!haystack.trim()) continue;
                let hits = 0;
                for (const term of queryTerms) {
                    if (haystack.includes(term)) hits += 1;
                }
                const lexicalScore = queryTerms.size > 0 ? hits / queryTerms.size : 0;
                if (lexicalScore > 0) {
                    scored.push({ row, vectorScore: roundScore(Math.min(0.95, 0.25 + lexicalScore * 0.7)) });
                }
            }
        }
        const embeddingMismatch = queryDim > 0
            ? describeEmbeddingMismatch({
                kb,
                currentModel,
                queryDim,
                staleChunks,
                totalChunks: chunkRows.length,
                staleDocuments: [...staleDocuments.values()],
                unknownChunks,
                staleModel: [...staleModels.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || '',
            })
            : null;
        scored.sort((a, b) => b.vectorScore - a.vectorScore);
        const vectorCandidates = scored.map(({ row, vectorScore }) => mapChunkRowToCandidate(row, vectorScore));

        const candidateLimit = Math.max(topK, candidateTopK);
        const rerankCandidates = vectorCandidates.slice(0, candidateLimit);
        let finalItems = rerankCandidates.slice(0, topK).map((item) => ({
            ...item,
            score: item.vectorScore,
        }));
        let rerankApplied = false;
        let rerankFallbackReason = null;

        if (!embeddingFallbackReason && useRerank && rerankModel && rerankCandidates.length >= 2) {
            try {
                const rerankResults = await requestRerank(
                    {
                        ...settings,
                        kbRerankModel: rerankModel,
                    },
                    query,
                    rerankCandidates.map((item) => `${item.documentName}\n${item.content}`),
                );

                const rerankScoreByIndex = new Map(
                    rerankResults.map((item) => [item.index, item.relevanceScore]),
                );

                finalItems = rerankCandidates
                    .map((item, index) => {
                        const rerankScore = rerankScoreByIndex.get(index);
                        return {
                            ...item,
                            rerankScore: Number.isFinite(rerankScore) ? rerankScore : null,
                            score: Number.isFinite(rerankScore) ? rerankScore : item.vectorScore,
                        };
                    })
                    .sort((a, b) => {
                        const leftRerank = Number.isFinite(a.rerankScore) ? a.rerankScore : -Infinity;
                        const rightRerank = Number.isFinite(b.rerankScore) ? b.rerankScore : -Infinity;
                        if (rightRerank !== leftRerank) {
                            return rightRerank - leftRerank;
                        }
                        return b.vectorScore - a.vectorScore;
                    })
                    .slice(0, topK);

                rerankApplied = true;
            } catch (error) {
                rerankFallbackReason = error?.message || String(error);
                console.warn('[KnowledgeBase] Rerank failed, falling back to vector order:', rerankFallbackReason);
            }
        } else if (embeddingFallbackReason && useRerank) {
            rerankFallbackReason = embeddingFallbackReason;
        } else if (useRerank && rerankCandidates.length < 2) {
            rerankFallbackReason = 'Not enough candidates for rerank.';
        }

        const refs = finalItems.map((item) => formatRetrievalRef(kbId, item));
        const contextText = buildContextText(finalItems);

        return {
            kbId,
            kbName: kb.name,
            query,
            refs,
            contextText,
            itemCount: refs.length,
            topK,
            candidateTopK,
            threshold: scoreThreshold,
            useRerank,
            rerankModel,
            rerankApplied,
            rerankFallbackReason,
            embeddingFallbackReason,
            embeddingMismatch,
            vectorCandidates: vectorCandidates.map((item) => ({
                ...formatRetrievalRef(kbId, {
                    ...item,
                    score: item.vectorScore,
                }),
                charLength: item.charLength,
                content: item.content,
            })),
            finalItems: finalItems.map((item) => ({
                ...formatRetrievalRef(kbId, item),
                charLength: item.charLength,
                content: item.content,
            })),
        };
    }

    async function retrieveKnowledgeBaseContext(payload = {}) {
        const result = await rankKnowledgeBaseChunks(payload);
        return {
            kbId: result.kbId,
            refs: result.refs,
            contextText: result.contextText,
            itemCount: result.itemCount,
            chunks: result.finalItems || [],
            ...(result.embeddingFallbackReason ? { embeddingFallbackReason: result.embeddingFallbackReason } : {}),
            ...(result.embeddingMismatch ? { embeddingMismatch: result.embeddingMismatch } : {}),
        };
    }

    async function searchKnowledgeBase(payload = {}) {
        const result = await rankKnowledgeBaseChunks(payload);
        return {
            kbId: result.kbId,
            kbName: result.kbName,
            query: result.query,
            items: result.finalItems,
            itemCount: result.finalItems.length,
            useRerank: result.useRerank,
            rerankApplied: result.rerankApplied,
            rerankFallbackReason: result.rerankFallbackReason,
            ...(result.embeddingFallbackReason ? { embeddingFallbackReason: result.embeddingFallbackReason } : {}),
            ...(result.embeddingMismatch ? { embeddingMismatch: result.embeddingMismatch } : {}),
        };
    }

    async function getKnowledgeBaseRetrievalDebug(payload = {}) {
        const result = await rankKnowledgeBaseChunks(payload);
        return {
            kbId: result.kbId,
            kbName: result.kbName,
            query: result.query,
            topK: result.topK,
            candidateTopK: result.candidateTopK,
            threshold: result.threshold,
            useRerank: result.useRerank,
            rerankModel: result.rerankModel,
            rerankApplied: result.rerankApplied,
            rerankFallbackReason: result.rerankFallbackReason,
            contextText: result.contextText,
            vectorCandidates: result.vectorCandidates,
            finalItems: result.finalItems,
            itemCount: result.itemCount,
        };
    }

    return {
        rankKnowledgeBaseChunks,
        retrieveKnowledgeBaseContext,
        searchKnowledgeBase,
        getKnowledgeBaseRetrievalDebug,
        clearEmbeddingCache: () => {
            embeddingCache.clear();
            chunkRowsCache.clear();
            queryEmbeddingCache.clear();
        },
        getChunkRowsCacheStats: () => chunkRowsCache.stats(),
        getEmbeddingCacheStats: () => embeddingCache.stats(),
    };
}

module.exports = {
    DEFAULT_EMBEDDING_CACHE_MAX,
    createEmbeddingCache,
    createChunkRowsCache,
    createQueryEmbeddingCache,
    parseChunkEmbedding,
    mapChunkRowToCandidate,
    formatRetrievalRef,
    buildContextText,
    describeEmbeddingMismatch,
    isStaleChunk,
    createRetrievalService,
};
