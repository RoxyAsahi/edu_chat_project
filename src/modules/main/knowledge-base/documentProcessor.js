const {
    LEXICAL_ONLY_EMBEDDING_MODEL,
    toNumber,
    toOptionalNumber,
} = require('./helpers');

function createDocumentProcessor(deps = {}) {
    const runtime = deps.runtime;
    const repository = deps.repository;
    const parseKnowledgeBaseDocument = deps.parseKnowledgeBaseDocument;
    const transcribeImageDocument = deps.transcribeImageDocument || (async () => {
        throw new Error('当前 KB 无法处理该来源文件');
    });
    const inferMimeType = deps.inferMimeType || ((document) => document?.mimeType || '');
    const chunkText = deps.chunkText;
    const requestEmbeddings = deps.requestEmbeddings;
    const resolveEmbeddingModelId = deps.resolveEmbeddingModelId || (() => '');
    const hasConfiguredEmbeddingService = typeof deps.hasConfiguredEmbeddingService === 'function'
        ? deps.hasConfiguredEmbeddingService
        : null;
    const KB_UNSUPPORTED_OCR_ERROR = deps.KB_UNSUPPORTED_OCR_ERROR;
    const isImageMimeType = deps.isImageMimeType || (() => false);

    async function processDocument(documentId) {
        const document = await repository.getDocumentById(documentId);
        if (!document) {
            return;
        }

        await repository.updateDocumentState(documentId, {
            status: 'processing',
            error: null,
            lastError: null,
            chunkCount: 0,
            processedAt: null,
            processingStartedAt: Date.now(),
            failedAt: null,
            completedAt: null,
            attemptCount: (document.attemptCount || 0) + 1,
            contentType: document.contentType || null,
        });
        await repository.updateDocumentGuideState(documentId, {
            guideStatus: 'idle',
            guideMarkdown: '',
            guideGeneratedAt: null,
            guideError: null,
        });

        try {
            const resolvedMimeType = inferMimeType(document);
            let parsed;
            if (isImageMimeType(resolvedMimeType)) {
                try {
                    parsed = await transcribeImageDocument({
                        ...document,
                        mimeType: resolvedMimeType,
                    });
                } catch (_visionError) {
                    const cleanName = String(document.name || '图片资料').replace(/\.[^.]+$/, '');
                    parsed = {
                        mimeType: resolvedMimeType,
                        contentType: 'markdown',
                        text: `# ${cleanName}\n\n已导入图片资料，可直接在阅读器中查看原图。如需自动识别图中文字与公式参与检索，请在设置中配置支持识图的模型后点击重试。`,
                        structure: null,
                    };
                }
            } else {
                parsed = await parseKnowledgeBaseDocument(document);
            }
            const {
                text,
                mimeType,
                contentType,
                structure,
            } = parsed;
            const imageDocument = isImageMimeType(mimeType) || isImageMimeType(resolvedMimeType);

            if (imageDocument) {
                await repository.updateDocumentDerivedContent(documentId, {
                    extractedText: text,
                    extractedContentType: contentType || 'markdown',
                });
                await repository.updateDocumentState(documentId, {
                    contentType: contentType || 'markdown',
                });
            }

            const chunks = chunkText(text, { contentType, structure });
            if (chunks.length === 0) {
                throw new Error(KB_UNSUPPORTED_OCR_ERROR);
            }

            const settings = await runtime.readSettings();
            const chunkInputs = chunks.map((chunk) => `${document.name}\n${chunk.content}`);
            const shouldAttemptEmbedding = typeof requestEmbeddings === 'function'
                && (hasConfiguredEmbeddingService ? hasConfiguredEmbeddingService(settings) : true);
            let embeddings = null;
            let usedLocalLexicalIndex = false;
            if (shouldAttemptEmbedding) {
                try {
                    const vectors = await requestEmbeddings(settings, chunkInputs);
                    if (Array.isArray(vectors) && vectors.length === chunks.length && vectors.some((v) => v && v.length > 0)) {
                        embeddings = vectors;
                    } else {
                        usedLocalLexicalIndex = true;
                    }
                } catch (embedError) {
                    usedLocalLexicalIndex = true;
                    const reason = embedError instanceof Error ? embedError.message : String(embedError);
                    console.warn(`[KnowledgeBase] Embedding unavailable for "${document.name}", using local BM25 index:`, reason);
                }
            } else {
                usedLocalLexicalIndex = true;
            }

            await repository.deleteDocumentChunks(documentId);
            // The model is recorded on each chunk; the library-wide value is only
            // the latest one, kept as a fallback for chunks saved before that.
            const embeddingModel = usedLocalLexicalIndex
                ? LEXICAL_ONLY_EMBEDDING_MODEL
                : resolveEmbeddingModelId(settings);
            if (!usedLocalLexicalIndex && typeof repository.setKnowledgeBaseEmbedding === 'function') {
                const dim = (Array.isArray(embeddings) ? embeddings : []).find((v) => v && v.length)?.length || 0;
                await repository.setKnowledgeBaseEmbedding(document.kbId, { model: embeddingModel, dim });
            }

            const createdAt = Date.now();
            const chunkRecords = chunks.map((chunk, index) => ({
                kbId: document.kbId,
                documentId,
                chunkIndex: index,
                content: chunk.content,
                embedding: usedLocalLexicalIndex ? [] : embeddings[index],
                embeddingModel,
                createdAt,
                contentType: chunk.contentType || contentType,
                charLength: toNumber(chunk.charLength, chunk.content.length),
                sectionTitle: chunk.sectionTitle,
                pageNumber: toOptionalNumber(chunk.pageNumber, null),
                paragraphIndex: toOptionalNumber(chunk.paragraphIndex, null),
            }));

            if (typeof repository.insertDocumentChunks === 'function') {
                await repository.insertDocumentChunks(chunkRecords);
            } else {
                for (const chunkRecord of chunkRecords) {
                    await repository.insertDocumentChunk(chunkRecord);
                }
            }

            const completedAt = Date.now();
            await repository.updateDocumentState(documentId, {
                status: 'done',
                error: null,
                lastError: null,
                chunkCount: chunks.length,
                processedAt: completedAt,
                processingStartedAt: null,
                failedAt: null,
                completedAt,
                contentType,
            });
            await repository.updateDocumentGuideState(documentId, imageDocument
                ? {
                    guideStatus: 'done',
                    guideMarkdown: text || '',
                    guideGeneratedAt: completedAt,
                    guideError: null,
                }
                : {
                    guideStatus: 'idle',
                    guideMarkdown: '',
                    guideGeneratedAt: null,
                    guideError: null,
                });
            await repository.updateDocumentMimeType(documentId, mimeType);
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            await repository.deleteDocumentChunks(documentId).catch(() => {});
            await repository.updateDocumentState(documentId, {
                status: 'failed',
                error: message || KB_UNSUPPORTED_OCR_ERROR,
                lastError: message || KB_UNSUPPORTED_OCR_ERROR,
                chunkCount: 0,
                processedAt: null,
                processingStartedAt: null,
                failedAt: Date.now(),
                completedAt: null,
            });
        }
    }

    return {
        processDocument,
    };
}

module.exports = {
    createDocumentProcessor,
};
