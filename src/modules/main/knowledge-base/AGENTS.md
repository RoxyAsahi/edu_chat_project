# src/modules/main/knowledge-base 模块知识库（资料书架与本地 RAG 引擎）

## 概览

`src/modules/main/knowledge-base/` 是 UniStudy「资料书架」的后端核心（19 个纯 Node CommonJS 文件，内部目录沿用历史命名 `knowledge-base`），负责文档集中存储、PDF/DOCX/PPTX/网课字幕(.srt/.vtt)/文本/图片解析与视觉转写、切片与异步索引队列、libSQL 本地向量存储、Embedding/Rerank 混合检索、阅读器结构投影、缩略图以及 AI 导读生成。

## 快速定位

| 文件 | 职责 | 关键导出 |
|------|------|----------|
| `src/modules/main/knowledge-base/index.js` | 资料书架对外统一门面（组合全部子服务、初始化/关闭、书架分组 CRUD 与受控原始文档二进制读取 `getKnowledgeBaseDocumentBinary`） | `initializeKnowledgeBase`, `shutdownKnowledgeBase`, `listKnowledgeBases`, `getKnowledgeBaseDocumentBinary` 等 |
| `src/modules/main/knowledge-base/runtime.js` | 运行时状态管理（数据根目录、settings/agentConfig 注入、libSQL 连接生命周期） | `createKnowledgeBaseRuntime`, `createInitialState` |
| `src/modules/main/knowledge-base/db.js` | libSQL 数据库初始化、表结构迁移与连接释放（`kb_chunk.embedding_model` 记下每段向量所用的模型；首次加上这一列时，已有向量的旧段标为 `unknown`，提示重新处理一次） | `initializeDatabase`, `getDb`, `getDbPath`, `closeDatabase` |
| `src/modules/main/knowledge-base/repository.js` | SQLite/libSQL 数据访问层（知识库、文档、Chunk、向量、导读、书架链接 CRUD）；`getChunkRowsSignature` 只读索引和文档行算出资料库指纹，供检索判断缓存是否还能用；`listDocumentEmbeddingModels` 按已完成文档汇总各段所用的向量模型 | `createKnowledgeBaseRepository` |
| `src/modules/main/knowledge-base/documentStore.js` | 文档文件落盘到 `<DATA_ROOT>/KnowledgeBase/files/`、去重与入队编排 | `createDocumentStore` |
| `src/modules/main/knowledge-base/processingQueue.js` | 串行/受控异步处理队列、启动时恢复未完成任务与完成后触发导读 | `createProcessingQueue` |
| `src/modules/main/knowledge-base/documentProcessor.js` | 单文档处理管线（解析/图片转写 → 切片 → 渐进增强索引：已配 Embedding 时批量向量化，未配或接口不可用时自动降级为 `local-bm25` 本地词法索引 → 写库与状态更新） | `createDocumentProcessor` |
| `src/modules/main/knowledge-base/parserAdapter.js` | MIME 推断与多格式解析适配（PDF `pdf-parse`、DOCX `mammoth`、PPTX `utils/pptxText.js`、Excel `xlsx`（`.xlsx`/`.xls` 按工作表拆为 Markdown 表格段落）、网课字幕 `subtitleText.js`（`.srt`/`.vtt` 转为带 `[MM:SS - MM:SS]` 时间轴章节段落）、纯文本/Markdown/HTML/代码、图片） | `parseKnowledgeBaseDocument`, `inferMimeType`, `isImageMimeType`, `resolveDocumentContentType` |
| `src/modules/main/knowledge-base/subtitleText.js` | 网课字幕（`.srt` / WebVTT `.vtt`）解析与语义时间轴合并：去重滚动字幕、清理样式标签，生成 `[MM:SS - MM:SS]` 讲义段落供 RAG 检索与原文时间点溯源 | `SRT_MIME_TYPE`, `VTT_MIME_TYPE`, `parseTimestampMs`, `formatTimestamp`, `parseSubtitles`, `subtitleCuesToParagraphs`, `subtitlesToText`；`tests/subtitle-text.test.js` |
| `src/modules/main/knowledge-base/imageDocumentTranscriber.js` | 图片资料调用视觉模型转写为可检索文本 | `createImageDocumentTranscriber`, `buildImageTranscriptionPrompt`, `resolveVisionExecution` |
| `src/modules/main/knowledge-base/chunking.js` | 文档分段与重叠切片、HTML 转结构化章节；PPT 每页一段、段首写「第 N 页：标题」，页码作为引用位置 | `chunkText`, `htmlToSections` |
| `src/modules/main/knowledge-base/embeddings.js` | Embedding 端点归一化、是否已显式配置检测（`hasConfiguredEmbeddingService`）、批量向量请求与余弦相似度计算 | `normalizeEmbeddingEndpoint`, `requestEmbeddings`, `resolveEmbeddingModelId`, `hasConfiguredEmbeddingService`, `cosineSimilarity`, `resolveRetrievalConfig` |
| `src/modules/main/knowledge-base/rerank.js` | 可选 Rerank 端点归一化与重排请求 | `normalizeRerankEndpoint`, `resolveRerankConfig`, `requestRerank` |
| `src/modules/main/knowledge-base/retrievalService.js` | 按 Topic 绑定资料集合渐进增强检索：未配向量时零网络延迟走中英文 BM25 + 标题/页码加权 + 绑定资料概览兜底；已配向量时自动升级混合检索 + 重排融合；逐段比对向量模型和维度、内存段落指纹缓存与查询向量复用 | `createRetrievalService`, `tokenizeKbText`, `scoreChunksWithBm25`, `createEmbeddingCache`, `createChunkRowsCache`, `createQueryEmbeddingCache`, `buildContextText`, `formatRetrievalRef`, `describeEmbeddingMismatch`, `isStaleChunk` |
| `src/modules/main/knowledge-base/guideService.js` | 文档自动导读生成与分段摘要结构化 | `createGuideService`, `buildGuidePrompt`, `buildGuideSegments` |
| `src/modules/main/knowledge-base/readerProjection.js` | 将解析后的 Markdown/HTML/纯文本投影为右侧阅读器段落视图与高亮锚点 | `buildReaderViewFromParsedDocument`, `splitReaderParagraphs` |
| `src/modules/main/knowledge-base/embeddingStatus.js` | 找出用旧向量模型（或未配向量前按 `local-bm25` 入库）的已完成资料，在配置向量模型后支持 `kb:reprocess-stale-documents` 一键升级重处理；未配置向量服务时保持零干扰不报过期 | `findStaleEmbeddingDocuments`, `createEmbeddingStatusService` |
| `src/modules/main/knowledge-base/thumbnailService.js` | PDF 首页与图片缩略图生成（`sharp` / `pdf-poppler`，经 `utils/pdfPoppler.js` 加载；不支持的系统上 PDF 直接返回无预览）及本地缓存 | `createKnowledgeBaseThumbnailService` |
| `src/modules/main/knowledge-base/constants.js` | 检索默认超参、模型默认名与错误码常量 | `DEFAULT_KB_EMBEDDING_MODEL`, `DEFAULT_KB_RERANK_MODEL`, `KB_UNSUPPORTED_OCR_ERROR` 等 |
| `src/modules/main/knowledge-base/helpers.js` | ID 生成、数值归一化、分数取整、片段截断与 `local-bm25`/`unknown` 模型标记常量 | `UNKNOWN_EMBEDDING_MODEL`, `LEXICAL_ONLY_EMBEDDING_MODEL`, `makeId`, `toNumber`, `toOptionalNumber`, `roundScore`, `buildSnippet`, `normalizeWhitespace` |

## 核心契约

- 资料书架在主进程通过 `startDeferredServices()` 延迟初始化；所有 IPC 入口通过 `knowledgeBaseHandlers.js` 的 `withKnowledgeBaseReady()` 等待初始化就绪。
- 检索始终支持按 Topic 级 `selectedKnowledgeBaseDocumentIds` 精准过滤，避免无关学科资料混入当前对话。
- 删除知识库时必须通过 `clearKnowledgeBaseBindings(kbId)` 清理所有 Agent Topic 上的悬空引用。

## 约定与不变量

- 全目录严禁 `require('electron')`。
- 所有数据文件必须写入 `<DATA_ROOT>/KnowledgeBase/`，退出时由 `shutdownKnowledgeBase()` 关闭 libSQL 连接。
- `pdf-poppler` 二进制在打包配置中位于 `asarUnpack`，缩略图生成失败时需优雅降级而不阻塞文档索引。

## 反模式

- 不要跳过 `index.js` 门面直接从 IPC 层操作 `db.js` 或手写 SQL。
- 不要在主线程同步解析大体积 PDF 或阻塞应用启动流程。
- 不要改动 `retrievalService.js` 返回的引用结构（`formatRetrievalRef`）而不同步检查 `src/modules/renderer/messageCitations.js` 与 `tests/kb-retrieval.test.js`。

## 验证

```bash
node --test tests/knowledge-base-facade.test.js tests/knowledge-base-shelf.test.js tests/kb-retrieval.test.js tests/kb-guide.test.js tests/kb-image-import.test.js tests/kb-reader-view.test.js
```
