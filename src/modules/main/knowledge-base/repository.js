const { getDb } = require('./db');
const {
    makeId,
    toNumber,
} = require('./helpers');

const KNOWLEDGE_BASE_KINDS = new Set(['source', 'shelf']);

function createKnowledgeBaseRepository(deps = {}) {
    const getDbImpl = deps.getDb || getDb;

    function normalizeKnowledgeBaseKind(kind = 'source') {
        const normalized = String(kind || 'source').trim().toLowerCase();
        return KNOWLEDGE_BASE_KINDS.has(normalized) ? normalized : 'source';
    }

    function normalizeDocumentName(name) {
        const normalized = String(name || '').trim();
        if (!normalized) {
            throw new Error('Document name is required.');
        }
        if (/[\\/]/.test(normalized)) {
            throw new Error('Document name cannot contain path separators.');
        }
        return normalized;
    }

    function mapKnowledgeBaseRow(row) {
        return {
            id: row.id,
            name: row.name,
            kind: normalizeKnowledgeBaseKind(row.kind),
            createdAt: toNumber(row.created_at, 0),
            updatedAt: toNumber(row.updated_at, 0),
            documentCount: toNumber(row.document_count, 0),
            doneCount: toNumber(row.done_count, 0),
            failedCount: toNumber(row.failed_count, 0),
            pendingCount: toNumber(row.pending_count, 0),
            processingCount: toNumber(row.processing_count, 0),
        };
    }

    function mapDocumentRow(row) {
        const lastError = row.last_error || row.error || null;
        return {
            id: row.id,
            kbId: row.kb_id,
            name: row.name,
            storedPath: row.stored_path,
            mimeType: row.mime_type,
            fileSize: toNumber(row.file_size, 0),
            fileHash: row.file_hash,
            status: row.status,
            error: lastError,
            lastError,
            chunkCount: toNumber(row.chunk_count, 0),
            createdAt: toNumber(row.created_at, 0),
            updatedAt: toNumber(row.updated_at, 0),
            processedAt: toNumber(row.processed_at, null),
            attemptCount: toNumber(row.attempt_count, 0),
            processingStartedAt: toNumber(row.processing_started_at, null),
            failedAt: toNumber(row.failed_at, null),
            completedAt: toNumber(row.completed_at, null),
            contentType: row.content_type || null,
            guideStatus: row.guide_status || 'idle',
            guideMarkdown: row.guide_markdown || '',
            guideGeneratedAt: toNumber(row.guide_generated_at, null),
            guideError: row.guide_error || null,
            extractedText: row.extracted_text || '',
            extractedContentType: row.extracted_content_type || null,
        };
    }

    async function listKnowledgeBases(options = {}) {
        const db = getDbImpl();
        const requestedKind = String(options?.kind || 'source').trim().toLowerCase();
        const filterKind = requestedKind === 'all' ? null : normalizeKnowledgeBaseKind(requestedKind);
        const result = await db.execute({
            sql: `
            SELECT
                kb.id,
                kb.name,
                kb.kind,
                kb.created_at,
                kb.updated_at,
                COUNT(doc.id) AS document_count,
                SUM(CASE WHEN doc.status = 'done' THEN 1 ELSE 0 END) AS done_count,
                SUM(CASE WHEN doc.status = 'failed' THEN 1 ELSE 0 END) AS failed_count,
                SUM(CASE WHEN doc.status = 'pending' THEN 1 ELSE 0 END) AS pending_count,
                SUM(CASE WHEN doc.status = 'processing' THEN 1 ELSE 0 END) AS processing_count
            FROM knowledge_base kb
            LEFT JOIN kb_document doc ON doc.kb_id = kb.id
            ${filterKind ? 'WHERE kb.kind = ?' : ''}
            GROUP BY kb.id, kb.kind
            ORDER BY kb.updated_at DESC
        `,
            args: filterKind ? [filterKind] : [],
        });

        return (result.rows || []).map(mapKnowledgeBaseRow);
    }

    async function getKnowledgeBaseById(kbId) {
        const db = getDbImpl();
        const result = await db.execute({
            sql: 'SELECT id, name, kind, created_at, updated_at, embedding_model, embedding_dim FROM knowledge_base WHERE id = ? LIMIT 1',
            args: [kbId],
        });

        const row = result.rows[0];
        if (!row) {
            return null;
        }

        return {
            id: row.id,
            name: row.name,
            kind: normalizeKnowledgeBaseKind(row.kind),
            createdAt: toNumber(row.created_at, 0),
            updatedAt: toNumber(row.updated_at, 0),
            embeddingModel: row.embedding_model ? String(row.embedding_model) : '',
            embeddingDim: toNumber(row.embedding_dim, 0),
        };
    }

    async function createKnowledgeBase(payload = {}) {
        const name = String(payload.name || '').trim();
        if (!name) {
            throw new Error('Knowledge base name is required.');
        }

        const now = Date.now();
        const kb = {
            id: makeId('kb'),
            name,
            kind: normalizeKnowledgeBaseKind(payload.kind),
            createdAt: now,
            updatedAt: now,
        };

        const db = getDbImpl();
        await db.execute({
            sql: 'INSERT INTO knowledge_base (id, name, kind, created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
            args: [kb.id, kb.name, kb.kind, kb.createdAt, kb.updatedAt],
        });

        return kb;
    }

    async function updateKnowledgeBase(kbId, payload = {}) {
        const existing = await getKnowledgeBaseById(kbId);
        if (!existing) {
            throw new Error('Knowledge base not found.');
        }

        const name = String(payload.name || existing.name).trim();
        if (!name) {
            throw new Error('Knowledge base name is required.');
        }

        const updatedAt = Date.now();
        const db = getDbImpl();
        await db.execute({
            sql: 'UPDATE knowledge_base SET name = ?, updated_at = ? WHERE id = ?',
            args: [name, updatedAt, kbId],
        });

        return {
            ...existing,
            name,
            updatedAt,
        };
    }

    async function setKnowledgeBaseEmbedding(kbId, { model = '', dim = 0 } = {}) {
        const db = getDbImpl();
        await db.execute({
            sql: 'UPDATE knowledge_base SET embedding_model = ?, embedding_dim = ? WHERE id = ?',
            args: [String(model || '') || null, Number(dim) > 0 ? Math.floor(Number(dim)) : null, kbId],
        });
    }

    async function touchKnowledgeBase(kbId, timestamp = Date.now()) {
        const db = getDbImpl();
        await db.execute({
            sql: 'UPDATE knowledge_base SET updated_at = ? WHERE id = ?',
            args: [timestamp, kbId],
        });
    }

    async function renameKnowledgeBaseDocument(documentId, payload = {}) {
        const existing = await getDocumentById(documentId);
        if (!existing) {
            throw new Error('Knowledge base document not found.');
        }

        const name = normalizeDocumentName(payload.name);
        const updatedAt = Date.now();
        const fileHash = String(existing.fileHash || '').trim();
        const db = getDbImpl();
        if (fileHash) {
            const linkedKnowledgeBases = await db.execute({
                sql: 'SELECT DISTINCT kb_id FROM kb_document WHERE file_hash = ?',
                args: [fileHash],
            });
            const touchedKbIds = [...new Set([
                existing.kbId,
                ...((linkedKnowledgeBases.rows || []).map((row) => row.kb_id || row.kbId).filter(Boolean)),
            ])];
            await db.execute({
                sql: 'UPDATE kb_document SET name = ?, updated_at = ? WHERE file_hash = ?',
                args: [name, updatedAt, fileHash],
            });
            for (const kbId of touchedKbIds) {
                await touchKnowledgeBase(kbId, updatedAt);
            }
        } else {
            await db.execute({
                sql: 'UPDATE kb_document SET name = ?, updated_at = ? WHERE id = ?',
                args: [name, updatedAt, documentId],
            });
            await touchKnowledgeBase(existing.kbId, updatedAt);
        }

        return {
            ...existing,
            name,
            updatedAt,
        };
    }

    async function listKnowledgeBaseDocuments(kbId) {
        const db = getDbImpl();
        const result = await db.execute({
            sql: `SELECT id, kb_id, name, stored_path, mime_type, file_size, file_hash, status, error, chunk_count, created_at, updated_at, processed_at,
                attempt_count, processing_started_at, failed_at, completed_at, last_error, content_type, guide_status, guide_markdown, guide_generated_at, guide_error,
                extracted_text, extracted_content_type
                FROM kb_document
                WHERE kb_id = ?
                ORDER BY created_at DESC`,
            args: [kbId],
        });

        return (result.rows || []).map(mapDocumentRow);
    }

    async function getDocumentById(documentId) {
        const db = getDbImpl();
        const result = await db.execute({
            sql: `SELECT id, kb_id, name, stored_path, mime_type, file_size, file_hash, status, error, chunk_count, created_at, updated_at, processed_at,
                attempt_count, processing_started_at, failed_at, completed_at, last_error, content_type, guide_status, guide_markdown, guide_generated_at, guide_error,
                extracted_text, extracted_content_type
                FROM kb_document
                WHERE id = ?
                LIMIT 1`,
            args: [documentId],
        });

        const row = result.rows[0];
        return row ? mapDocumentRow(row) : null;
    }

    async function findDocumentIdByHash(kbId, fileHash) {
        const db = getDbImpl();
        const result = await db.execute({
            sql: 'SELECT id FROM kb_document WHERE kb_id = ? AND file_hash = ? LIMIT 1',
            args: [kbId, fileHash],
        });

        return result.rows[0]?.id || null;
    }

    async function findShelfDocumentByHash(fileHash) {
        const normalizedHash = String(fileHash || '').trim();
        if (!normalizedHash) {
            return null;
        }

        const db = getDbImpl();
        const result = await db.execute({
            sql: `SELECT
                    doc.id,
                    doc.kb_id,
                    doc.name,
                    doc.stored_path,
                    doc.mime_type,
                    doc.file_size,
                    doc.file_hash,
                    doc.status,
                    doc.error,
                    doc.chunk_count,
                    doc.created_at,
                    doc.updated_at,
                    doc.processed_at,
                    doc.attempt_count,
                    doc.processing_started_at,
                    doc.failed_at,
                    doc.completed_at,
                    doc.last_error,
                    doc.content_type,
                    doc.guide_status,
                    doc.guide_markdown,
                    doc.guide_generated_at,
                    doc.guide_error,
                    doc.extracted_text,
                    doc.extracted_content_type,
                    kb.name AS shelf_kb_name
                FROM kb_document doc
                JOIN knowledge_base kb ON kb.id = doc.kb_id
                WHERE kb.kind = 'shelf' AND doc.file_hash = ?
                ORDER BY doc.created_at ASC
                LIMIT 1`,
            args: [normalizedHash],
        });

        const row = result.rows[0];
        if (!row) {
            return null;
        }

        return {
            document: mapDocumentRow(row),
            shelfKbId: row.kb_id,
            shelfKbName: row.shelf_kb_name || '',
        };
    }

    async function getShelfLinksForDocuments(documentIds = []) {
        const normalizedDocumentIds = [...new Set((Array.isArray(documentIds) ? documentIds : [])
            .map((id) => String(id || '').trim())
            .filter(Boolean))];
        if (normalizedDocumentIds.length === 0) {
            return [];
        }

        const links = [];
        for (const documentId of normalizedDocumentIds) {
            const sourceDocument = await getDocumentById(documentId);
            if (!sourceDocument?.fileHash) {
                continue;
            }

            const shelfLink = await findShelfDocumentByHash(sourceDocument.fileHash);
            if (!shelfLink?.document) {
                continue;
            }

            links.push({
                sourceDocumentId: sourceDocument.id,
                fileHash: sourceDocument.fileHash,
                shelfDocumentId: shelfLink.document.id,
                shelfDocumentName: shelfLink.document.name,
                shelfKbId: shelfLink.shelfKbId,
                shelfKbName: shelfLink.shelfKbName,
            });
        }

        return links;
    }

    async function createDocument(payload = {}) {
        const now = Date.now();
        const documentId = makeId('kbdoc');
        const db = getDbImpl();
        await db.execute({
            sql: `INSERT INTO kb_document
                (id, kb_id, name, stored_path, mime_type, file_size, file_hash, status, error, chunk_count, created_at, updated_at, processed_at, attempt_count, processing_started_at, failed_at, completed_at, last_error, content_type, guide_status, guide_markdown, guide_generated_at, guide_error)
                VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', NULL, 0, ?, ?, NULL, 0, NULL, NULL, NULL, NULL, NULL, 'idle', '', NULL, NULL)`,
            args: [
                documentId,
                payload.kbId,
                payload.name,
                payload.storedPath,
                payload.mimeType || '',
                toNumber(payload.fileSize, 0),
                payload.fileHash,
                now,
                now,
            ],
        });

        return getDocumentById(documentId);
    }

    async function listChunkRowsByDocument(documentId) {
        const db = getDbImpl();
        const result = await db.execute({
            sql: `SELECT chunk_index, content, embedding, created_at, content_type, char_length, section_title, page_number, paragraph_index
                FROM kb_chunk
                WHERE document_id = ?
                ORDER BY chunk_index ASC`,
            args: [documentId],
        });

        return result.rows || [];
    }

    function buildCloneDocumentChunkStatement(row, targetKbId, targetDocumentId) {
        return {
            sql: `INSERT INTO kb_chunk
                (id, kb_id, document_id, chunk_index, content, embedding, created_at, content_type, char_length, section_title, page_number, paragraph_index, embedding_model)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            args: [
                makeId('kbchunk'),
                targetKbId,
                targetDocumentId,
                toNumber(row.chunk_index, 0),
                row.content,
                row.embedding,
                toNumber(row.created_at, Date.now()),
                row.content_type || null,
                toNumber(row.char_length, String(row.content || '').length),
                row.section_title || null,
                row.page_number ?? null,
                row.paragraph_index ?? null,
                row.embedding_model || null,
            ],
        };
    }

    async function cloneDocumentToKnowledgeBase(documentId, targetKbId) {
        const sourceDocument = await getDocumentById(documentId);
        if (!sourceDocument) {
            throw new Error('Knowledge base document not found.');
        }

        if (sourceDocument.status !== 'done') {
            throw new Error('Only indexed documents can be reused from the shelf.');
        }

        const targetKnowledgeBase = await getKnowledgeBaseById(targetKbId);
        if (!targetKnowledgeBase) {
            throw new Error('Knowledge base not found.');
        }

        const duplicateId = await findDocumentIdByHash(targetKbId, sourceDocument.fileHash);
        if (duplicateId) {
            return getDocumentById(duplicateId);
        }

        const now = Date.now();
        const clonedDocumentId = makeId('kbdoc');
        const db = getDbImpl();
        await db.execute({
            sql: `INSERT INTO kb_document
                (id, kb_id, name, stored_path, mime_type, file_size, file_hash, status, error, chunk_count, created_at, updated_at, processed_at,
                    extracted_text, extracted_content_type, attempt_count, processing_started_at, failed_at, completed_at, last_error, content_type,
                    guide_status, guide_markdown, guide_generated_at, guide_error)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            args: [
                clonedDocumentId,
                targetKbId,
                sourceDocument.name,
                sourceDocument.storedPath,
                sourceDocument.mimeType || '',
                toNumber(sourceDocument.fileSize, 0),
                sourceDocument.fileHash,
                sourceDocument.status,
                sourceDocument.error || null,
                toNumber(sourceDocument.chunkCount, 0),
                now,
                now,
                sourceDocument.processedAt,
                sourceDocument.extractedText || '',
                sourceDocument.extractedContentType || null,
                toNumber(sourceDocument.attemptCount, 0),
                sourceDocument.processingStartedAt,
                sourceDocument.failedAt,
                sourceDocument.completedAt,
                sourceDocument.lastError || null,
                sourceDocument.contentType || null,
                sourceDocument.guideStatus || 'idle',
                sourceDocument.guideMarkdown || '',
                sourceDocument.guideGeneratedAt,
                sourceDocument.guideError || null,
            ],
        });

        const chunkRows = await listChunkRowsByDocument(documentId);
        const statements = chunkRows.map((row) => buildCloneDocumentChunkStatement(row, targetKbId, clonedDocumentId));
        if (statements.length > 0) {
            if (typeof db.batch === 'function') {
                const batchSize = 250;
                for (let start = 0; start < statements.length; start += batchSize) {
                    await db.batch(statements.slice(start, start + batchSize), 'write');
                }
            } else {
                for (const statement of statements) {
                    await db.execute(statement);
                }
            }
        }

        await touchKnowledgeBase(targetKbId);
        return getDocumentById(clonedDocumentId);
    }

    async function updateDocumentState(documentId, patch = {}) {
        const document = await getDocumentById(documentId);
        if (!document) {
            return null;
        }

        const nextDocument = {
            ...document,
            ...patch,
            updatedAt: Date.now(),
        };
        const resolvedError = patch.lastError !== undefined
            ? patch.lastError
            : (patch.error !== undefined ? patch.error : nextDocument.lastError);
        nextDocument.lastError = resolvedError || null;
        nextDocument.error = nextDocument.lastError;

        const db = getDbImpl();
        await db.execute({
            sql: `UPDATE kb_document
                SET status = ?, error = ?, chunk_count = ?, updated_at = ?, processed_at = ?, attempt_count = ?, processing_started_at = ?, failed_at = ?, completed_at = ?, last_error = ?, content_type = ?
                WHERE id = ?`,
            args: [
                nextDocument.status,
                nextDocument.error,
                toNumber(nextDocument.chunkCount, 0),
                nextDocument.updatedAt,
                nextDocument.processedAt,
                toNumber(nextDocument.attemptCount, 0),
                nextDocument.processingStartedAt,
                nextDocument.failedAt,
                nextDocument.completedAt,
                nextDocument.lastError,
                nextDocument.contentType,
                documentId,
            ],
        });

        await touchKnowledgeBase(document.kbId);
        return nextDocument;
    }

    async function updateDocumentGuideState(documentId, patch = {}) {
        const document = await getDocumentById(documentId);
        if (!document) {
            return null;
        }

        const nextDocument = {
            ...document,
            ...patch,
            guideStatus: patch.guideStatus ?? document.guideStatus ?? 'idle',
            guideMarkdown: patch.guideMarkdown ?? document.guideMarkdown ?? '',
            guideGeneratedAt: patch.guideGeneratedAt ?? document.guideGeneratedAt ?? null,
            guideError: patch.guideError ?? document.guideError ?? null,
            updatedAt: Date.now(),
        };

        const db = getDbImpl();
        await db.execute({
            sql: `UPDATE kb_document
                SET guide_status = ?, guide_markdown = ?, guide_generated_at = ?, guide_error = ?, updated_at = ?
                WHERE id = ?`,
            args: [
                nextDocument.guideStatus || 'idle',
                nextDocument.guideMarkdown || '',
                nextDocument.guideGeneratedAt,
                nextDocument.guideError,
                nextDocument.updatedAt,
                documentId,
            ],
        });

        await touchKnowledgeBase(document.kbId);
        return nextDocument;
    }

    async function updateDocumentDerivedContent(documentId, patch = {}) {
        const document = await getDocumentById(documentId);
        if (!document) {
            return null;
        }

        const nextDocument = {
            ...document,
            extractedText: typeof patch.extractedText === 'string' ? patch.extractedText : (document.extractedText || ''),
            extractedContentType: patch.extractedContentType ?? document.extractedContentType ?? null,
            updatedAt: Date.now(),
        };

        const db = getDbImpl();
        await db.execute({
            sql: `UPDATE kb_document
                SET extracted_text = ?, extracted_content_type = ?, updated_at = ?
                WHERE id = ?`,
            args: [
                nextDocument.extractedText || '',
                nextDocument.extractedContentType,
                nextDocument.updatedAt,
                documentId,
            ],
        });

        await touchKnowledgeBase(document.kbId);
        return nextDocument;
    }

    async function updateDocumentMimeType(documentId, mimeType) {
        const db = getDbImpl();
        await db.execute({
            sql: 'UPDATE kb_document SET mime_type = ? WHERE id = ?',
            args: [mimeType, documentId],
        });
    }

    async function moveDocumentToKnowledgeBase(documentId, targetKbId) {
        const document = await getDocumentById(documentId);
        if (!document) {
            throw new Error('Knowledge base document not found.');
        }

        const targetKnowledgeBase = await getKnowledgeBaseById(targetKbId);
        if (!targetKnowledgeBase) {
            throw new Error('Knowledge base not found.');
        }

        if (document.kbId === targetKbId) {
            return document;
        }

        const duplicateId = await findDocumentIdByHash(targetKbId, document.fileHash);
        if (duplicateId && duplicateId !== document.id) {
            throw new Error('A document with the same file already exists in the target group.');
        }

        const updatedAt = Date.now();
        const db = getDbImpl();
        await db.execute({
            sql: 'UPDATE kb_document SET kb_id = ?, updated_at = ? WHERE id = ?',
            args: [targetKbId, updatedAt, documentId],
        });
        await db.execute({
            sql: 'UPDATE kb_chunk SET kb_id = ? WHERE document_id = ?',
            args: [targetKbId, documentId],
        });

        await touchKnowledgeBase(document.kbId);
        await touchKnowledgeBase(targetKbId);
        return getDocumentById(documentId);
    }

    async function deleteDocumentChunks(documentId) {
        const db = getDbImpl();
        await db.execute({
            sql: 'DELETE FROM kb_chunk WHERE document_id = ?',
            args: [documentId],
        });
    }

    async function deleteKnowledgeBaseDocumentData(documentId) {
        const document = await getDocumentById(documentId);
        if (!document) {
            throw new Error('Knowledge base document not found.');
        }

        const db = getDbImpl();
        await deleteDocumentChunks(documentId);
        await db.execute({
            sql: 'DELETE FROM kb_document WHERE id = ?',
            args: [documentId],
        });
        await touchKnowledgeBase(document.kbId);
        return document;
    }

    function buildInsertDocumentChunkStatement(payload = {}) {
        return {
            sql: `INSERT INTO kb_chunk
                (id, kb_id, document_id, chunk_index, content, embedding, created_at, content_type, char_length, section_title, page_number, paragraph_index, embedding_model)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            args: [
                makeId('kbchunk'),
                payload.kbId,
                payload.documentId,
                payload.chunkIndex,
                payload.content,
                JSON.stringify(payload.embedding),
                payload.createdAt,
                payload.contentType,
                toNumber(payload.charLength, String(payload.content || '').length),
                payload.sectionTitle || null,
                payload.pageNumber ?? null,
                payload.paragraphIndex ?? null,
                payload.embeddingModel || null,
            ],
        };
    }

    async function insertDocumentChunk(payload = {}) {
        const db = getDbImpl();
        await db.execute(buildInsertDocumentChunkStatement(payload));
    }

    async function insertDocumentChunks(payloads = []) {
        const chunks = Array.isArray(payloads) ? payloads.filter(Boolean) : [];
        if (chunks.length === 0) {
            return;
        }

        const db = getDbImpl();
        const statements = chunks.map(buildInsertDocumentChunkStatement);
        if (typeof db.batch === 'function') {
            const batchSize = 250;
            for (let start = 0; start < statements.length; start += batchSize) {
                await db.batch(statements.slice(start, start + batchSize), 'write');
            }
            return;
        }

        for (const statement of statements) {
            await db.execute(statement);
        }
    }

    async function listRecoverableDocuments() {
        const db = getDbImpl();
        const result = await db.execute(`
            SELECT id, status
            FROM kb_document
            WHERE status IN ('pending', 'processing')
            ORDER BY created_at ASC
        `);

        return result.rows || [];
    }

    async function markDocumentPendingAfterRecovery(documentId, updatedAt = Date.now()) {
        const db = getDbImpl();
        await db.execute({
            sql: `UPDATE kb_document
                SET status = 'pending', updated_at = ?, processing_started_at = NULL
                WHERE id = ?`,
            args: [updatedAt, documentId],
        });
    }

    async function listChunkRowsByKnowledgeBase(kbId, documentIds = null) {
        const db = getDbImpl();
        const filteredDocumentIds = Array.isArray(documentIds)
            ? [...new Set(documentIds.map((id) => String(id || '').trim()).filter(Boolean))]
            : null;

        if (Array.isArray(filteredDocumentIds) && filteredDocumentIds.length === 0) {
            return [];
        }

        const documentFilter = Array.isArray(filteredDocumentIds)
            ? ` AND c.document_id IN (${filteredDocumentIds.map(() => '?').join(', ')})`
            : '';
        const result = await db.execute({
            sql: `SELECT c.id, c.document_id, c.chunk_index, c.content, c.embedding, c.content_type, c.char_length, c.section_title, c.page_number, c.paragraph_index, c.embedding_model, d.name AS document_name
                FROM kb_chunk c
                JOIN kb_document d ON d.id = c.document_id
                WHERE c.kb_id = ? AND d.status = 'done'${documentFilter}`,
            args: [kbId, ...(filteredDocumentIds || [])],
        });

        return result.rows || [];
    }

    /**
     * Cheap fingerprint of what listChunkRowsByKnowledgeBase(kbId) returns:
     * reads only the index and document rows, not the chunk text or vectors.
     * Chunks are never edited in place (re-processing deletes and inserts),
     * and document renames, moves and status changes all touch updated_at.
     */
    async function getChunkRowsSignature(kbId) {
        const db = getDbImpl();
        const result = await db.execute({
            sql: `SELECT COUNT(*) AS n, COALESCE(SUM(c.rowid), 0) AS s, COALESCE(MAX(c.rowid), 0) AS m,
                    COALESCE(MAX(d.updated_at), 0) AS u, COUNT(DISTINCT d.id) AS docs
                FROM kb_chunk c
                JOIN kb_document d ON d.id = c.document_id
                WHERE c.kb_id = ? AND d.status = 'done'`,
            args: [kbId],
        });
        const row = result.rows?.[0] || {};
        return [row.n, row.s, row.m, row.u, row.docs].map((value) => String(value ?? 0)).join(':');
    }

    /**
     * Which embedding models each finished document's chunks were made with,
     * without reading chunk text or vectors. Rows: { documentId, documentName,
     * embeddingModel ('' when not recorded), chunks }.
     */
    async function listDocumentEmbeddingModels(kbId) {
        const db = getDbImpl();
        const result = await db.execute({
            sql: `SELECT c.document_id AS document_id, d.name AS document_name, COALESCE(c.embedding_model, '') AS embedding_model, COUNT(*) AS chunks
                FROM kb_chunk c
                JOIN kb_document d ON d.id = c.document_id
                WHERE c.kb_id = ? AND d.status = 'done'
                GROUP BY c.document_id, d.name, COALESCE(c.embedding_model, '')`,
            args: [kbId],
        });
        return (result.rows || []).map((row) => ({
            documentId: String(row.document_id || ''),
            documentName: String(row.document_name || ''),
            embeddingModel: String(row.embedding_model || ''),
            chunks: Number(row.chunks) || 0,
        }));
    }

    async function listStoredPathsByKnowledgeBase(kbId) {
        const db = getDbImpl();
        const result = await db.execute({
            sql: 'SELECT stored_path FROM kb_document WHERE kb_id = ?',
            args: [kbId],
        });

        return (result.rows || []).map((row) => row.stored_path).filter(Boolean);
    }

    async function countDocumentsByStoredPath(storedPath) {
        const db = getDbImpl();
        const result = await db.execute({
            sql: 'SELECT COUNT(1) AS ref_count FROM kb_document WHERE stored_path = ?',
            args: [storedPath],
        });

        return toNumber(result.rows?.[0]?.ref_count, 0);
    }

    async function deleteKnowledgeBaseData(kbId) {
        const db = getDbImpl();
        await db.execute({ sql: 'DELETE FROM kb_chunk WHERE kb_id = ?', args: [kbId] });
        await db.execute({ sql: 'DELETE FROM kb_document WHERE kb_id = ?', args: [kbId] });
        await db.execute({ sql: 'DELETE FROM knowledge_base WHERE id = ?', args: [kbId] });
    }

    return {
        mapDocumentRow,
        listKnowledgeBases,
        getKnowledgeBaseById,
        setKnowledgeBaseEmbedding,
        createKnowledgeBase,
        updateKnowledgeBase,
        touchKnowledgeBase,
        renameKnowledgeBaseDocument,
        listKnowledgeBaseDocuments,
        getDocumentById,
        findDocumentIdByHash,
        findShelfDocumentByHash,
        getShelfLinksForDocuments,
        createDocument,
        cloneDocumentToKnowledgeBase,
        updateDocumentState,
        updateDocumentGuideState,
        updateDocumentDerivedContent,
        updateDocumentMimeType,
        moveDocumentToKnowledgeBase,
        deleteDocumentChunks,
        deleteKnowledgeBaseDocumentData,
        insertDocumentChunk,
        insertDocumentChunks,
        listRecoverableDocuments,
        markDocumentPendingAfterRecovery,
        listChunkRowsByKnowledgeBase,
        getChunkRowsSignature,
        listDocumentEmbeddingModels,
        listStoredPathsByKnowledgeBase,
        countDocumentsByStoredPath,
        deleteKnowledgeBaseData,
    };
}

module.exports = {
    createKnowledgeBaseRepository,
};
