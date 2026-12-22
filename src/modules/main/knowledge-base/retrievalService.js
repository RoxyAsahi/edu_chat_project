const {
    buildSnippet,
    LEXICAL_ONLY_EMBEDDING_MODEL,
    roundScore,
    toNumber,
    toOptionalNumber,
    UNKNOWN_EMBEDDING_MODEL,
} = require('./helpers');

const KB_STOPWORDS = new Set([
    '的', '了', '和', '是', '在', '有', '我', '你', '他', '她', '它', '这', '那', '就', '也', '都', '而', '及', '与', '或',
    '吗', '呢', '吧', '啊', '呀', '哦', '嗯', '个', '些', '很', '会', '要', '把', '被', '让', '给', '对', '从', '到', '说',
    '请问', '一下', '帮我', '帮忙', '可以', '能不能', '什么', '怎么', '如何', '为什么', '哪里', '哪些', '多少', '意思',
    '这份', '这个', '那个', '资料', '文档', '内容', '问题', '老师', '同学',
    'the', 'and', 'for', 'that', 'this', 'with', 'from', 'what', 'how', 'why', 'are', 'was', 'were', 'have', 'has', 'can', 'about',
]);

const OVERVIEW_QUERY_RE = /(总结|概括|梳理|大纲|框架|提纲|核心|重点|讲了什么|说了什么|主要内容|主要讲|概览|导读|复习要点|考点|summary|summarize|overview|outline|key\s*points)/i;

function tokenizeKbText(text = '') {
    const normalized = String(text || '').toLowerCase();
    if (!normalized.trim()) return [];
    const tokens = [];
    // English words, apostrophe contractions (e.g. didn't), numbers & formula tokens
    const latinMatches = normalized.match(/[a-z][a-z0-9'_+-]{1,}|[0-9]+(?:\.[0-9]+)?/g) || [];
    for (const token of latinMatches) {
        if (!KB_STOPWORDS.has(token)) tokens.push(token);
    }
    // Chinese runs: emit bigrams (primary) + unigrams for short/rare characters
    const cjkRuns = normalized.match(/[\u4e00-\u9fff]+/g) || [];
    for (const run of cjkRuns) {
        if (run.length === 1) {
            if (!KB_STOPWORDS.has(run)) tokens.push(run);
            continue;
        }
        if (run.length <= 4 && !KB_STOPWORDS.has(run)) {
            tokens.push(run);
        }
        for (let i = 0; i < run.length - 1; i += 1) {
            const bi = run.slice(i, i + 2);
            if (!KB_STOPWORDS.has(bi)) tokens.push(bi);
        }
        if (run.length <= 6) {
            for (const ch of run) {
                if (!KB_STOPWORDS.has(ch)) tokens.push(ch);
            }
        }
    }
    return tokens;
}

function extractRequestedPageNumbers(query = '') {
    const pages = new Set();
    const text = String(query || '');
    for (const m of text.matchAll(/(?:第\s*(\d{1,4})\s*[页张节]|(?:page|slide|p\.?)\s*(\d{1,4})\b)/gi)) {
        const num = Number(m[1] || m[2]);
        if (Number.isFinite(num) && num > 0) pages.add(num);
    }
    return pages;
}

function isOverviewQuery(query = '') {
    return OVERVIEW_QUERY_RE.test(String(query || ''));
}

/**
 * Local Chinese/English BM25 + Title/Section boost + exact page-number scorer.
 * Returns a Map<chunkId, normalizedScore in (0, 0.96]> for every chunk with >0 match.
 */
function scoreChunksWithBm25(query, chunkRows = []) {
    const scoreMap = new Map();
    if (!Array.isArray(chunkRows) || chunkRows.length === 0) return scoreMap;

    const queryTokens = [...new Set(tokenizeKbText(query))];
    const requestedPages = extractRequestedPageNumbers(query);
    if (queryTokens.length === 0 && requestedPages.size === 0) return scoreMap;

    const N = chunkRows.length;
    const docs = chunkRows.map((row) => {
        const bodyTokens = tokenizeKbText(row.content || '');
        const metaTokens = tokenizeKbText(`${row.document_name || ''} ${row.section_title || ''}`);
        const tf = new Map();
        for (const t of bodyTokens) tf.set(t, (tf.get(t) || 0) + 1);
        for (const t of metaTokens) tf.set(t, (tf.get(t) || 0) + 2.2);
        return {
            row,
            tf,
            len: Math.max(1, bodyTokens.length + metaTokens.length * 1.5),
        };
    });

    const avgdl = docs.reduce((sum, d) => sum + d.len, 0) / Math.max(1, N);
    const df = new Map();
    for (const token of queryTokens) {
        let count = 0;
        for (const doc of docs) {
            if (doc.tf.has(token)) count += 1;
        }
        if (count > 0) df.set(token, count);
    }

    const k1 = 1.2;
    const b = 0.65;
    let maxRaw = 0;
    const rawScores = [];

    for (const doc of docs) {
        let bm25 = 0;
        let matchedTerms = 0;
        for (const token of queryTokens) {
            const freq = doc.tf.get(token) || 0;
            if (freq <= 0) continue;
            matchedTerms += 1;
            const docFreq = df.get(token) || 1;
            const idf = Math.log(1 + (N - docFreq + 0.5) / (docFreq + 0.5));
            bm25 += idf * ((freq * (k1 + 1)) / (freq + k1 * (1 - b + b * (doc.len / avgdl))));
        }
        const pageNum = toOptionalNumber(doc.row.page_number, null);
        if (pageNum !== null && requestedPages.has(pageNum)) {
            bm25 += 4.5;
            matchedTerms += 1;
        }
        if (bm25 > 0 && matchedTerms > 0) {
            const coverage = queryTokens.length > 0 ? matchedTerms / queryTokens.length : 1;
            const combined = bm25 * (0.75 + 0.25 * Math.min(1, coverage));
            if (combined > maxRaw) maxRaw = combined;
            rawScores.push({ id: doc.row.id, raw: combined, coverage });
        }
    }

    if (maxRaw <= 0) return scoreMap;
    for (const entry of rawScores) {
        const rel = entry.raw / maxRaw;
        // Map smoothly into [0.28, 0.96] preserving relative BM25 ranking & coverage.
        const norm = roundScore(Math.min(0.96, 0.28 + rel * 0.56 + Math.min(1, entry.coverage) * 0.12));
        scoreMap.set(entry.id, norm);
    }
    return scoreMap;
}

function selectOverviewFallbackChunks(chunkRows = [], topK = 5) {
    if (!Array.isArray(chunkRows) || chunkRows.length === 0) return [];
    const byDoc = new Map();
    for (const row of chunkRows) {
        const docId = String(row.document_id || '');
        if (!byDoc.has(docId)) byDoc.set(docId, []);
        byDoc.get(docId).push(row);
    }
    for (const list of byDoc.values()) {
        list.sort((a, b) => toNumber(a.chunk_index, 0) - toNumber(b.chunk_index, 0));
    }
    const picked = [];
    const docLists = [...byDoc.values()];
    const limit = Math.max(1, Number(topK) || 5);
    let round = 0;
    while (picked.length < limit) {
        let addedInRound = false;
        for (const list of docLists) {
            if (round < list.length) {
                picked.push(list[round]);
                addedInRound = true;
                if (picked.length >= limit) break;
            }
        }
        if (!addedInRound) break;
        round += 1;
    }
    return picked;
}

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
    const hasConfiguredEmbeddingService = typeof deps.hasConfiguredEmbeddingService === 'function'
        ? deps.hasConfiguredEmbeddingService
        : null;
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

        const hasStoredVectors = chunkRows.some((row) => parseChunkEmbedding(row, embeddingCache).length > 0);
        const embeddingConfigured = hasConfiguredEmbeddingService ? hasConfiguredEmbeddingService(settings) : true;
        const currentModel = resolveEmbeddingModelId(settings);
        let queryEmbedding = null;
        let embeddingFallbackReason = null;
        if (hasStoredVectors && embeddingConfigured && typeof requestEmbeddings === 'function') {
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
        const bm25Scores = scoreChunksWithBm25(query, chunkRows);
        let retrievalMode = queryDim > 0 ? 'hybrid' : 'local-bm25';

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
                const lexicalScore = bm25Scores.get(row.id) || 0;
                if (vector.length > 0) {
                    const vectorScore = cosineSimilarity(queryEmbedding, vector);
                    if (vectorScore >= scoreThreshold) {
                        scored.push({ row, vectorScore });
                    } else if (lexicalScore >= Math.max(0.55, scoreThreshold)) {
                        scored.push({ row, vectorScore: lexicalScore });
                    }
                } else if (lexicalScore > 0) {
                    // Mixed library: local-bm25 chunks still participate smoothly alongside vectorized docs.
                    scored.push({ row, vectorScore: lexicalScore });
                }
            }
        } else {
            for (const row of chunkRows) {
                const lexicalScore = bm25Scores.get(row.id) || 0;
                if (lexicalScore > 0) {
                    scored.push({ row, vectorScore: lexicalScore });
                }
            }
        }

        if (scored.length === 0 && chunkRows.length > 0 && (hasDocumentFilter || isOverviewQuery(query))) {
            retrievalMode = queryDim > 0 ? 'hybrid-overview' : 'local-overview';
            for (const row of selectOverviewFallbackChunks(chunkRows, topK)) {
                scored.push({ row, vectorScore: 0.42 });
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

        if (!embeddingFallbackReason && queryDim > 0 && useRerank && rerankModel && rerankCandidates.length >= 2) {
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
            retrievalMode,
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
            retrievalMode: result.retrievalMode || 'local-bm25',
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
            retrievalMode: result.retrievalMode || 'local-bm25',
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
            retrievalMode: result.retrievalMode || 'local-bm25',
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
    tokenizeKbText,
    scoreChunksWithBm25,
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
