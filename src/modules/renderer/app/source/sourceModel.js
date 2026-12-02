const TOPIC_SOURCE_FILE_LIMIT = 50;
const IMAGE_FILE_EXTENSIONS = ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp'];

function escapeHtml(text) {
    return String(text || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function buildTopicSourceName({ topic = null, agentName = '' } = {}) {
    const topicLabel = String(topic?.name || topic?.id || '未命名话题').trim();
    const agentLabel = String(agentName || '当前学科').trim();
    return `${agentLabel} · ${topicLabel}`;
}

function formatDocumentStatus(documentItem = {}) {
    const statusLabels = {
        pending: '排队中',
        processing: '处理中',
        paused: '已暂停',
        done: '已完成',
        failed: '失败',
    };
    const contentTypeLabels = {
        plain: 'plain',
        markdown: 'markdown',
        html: 'html',
        'pdf-text': 'pdf-text',
        'docx-text': 'docx-text',
    };

    const detailParts = [`${statusLabels[documentItem.status] || documentItem.status}`];
    detailParts.push(`${documentItem.chunkCount || 0} chunks`);

    if (documentItem.contentType) {
        detailParts.push(contentTypeLabels[documentItem.contentType] || documentItem.contentType);
    }

    if (documentItem.attemptCount) {
        detailParts.push(`尝试 ${documentItem.attemptCount}`);
    }

    if (documentItem.embeddingStale) {
        detailParts.push('需重新处理');
    }

    return detailParts.join(' · ');
}

/** Documents made with an earlier embedding model (marked by the main process). */
function listStaleEmbeddingDocuments(documents = []) {
    return (Array.isArray(documents) ? documents : [])
        .filter((item) => item?.embeddingStale === true && item.status === 'done');
}

/** The line above the file list when some documents need processing again. */
function buildStaleEmbeddingNotice(documents = []) {
    const stale = listStaleEmbeddingDocuments(documents);
    if (!stale.length) return '';
    return `有 ${stale.length} 份资料是用之前的向量模型整理的，现在检索不到或不准。重新处理一次即可，会再调用一次向量模型。`;
}

function isImageDocument(documentItem = {}) {
    const name = String(documentItem.name || '').toLowerCase();
    const mimeType = String(documentItem.mimeType || '').toLowerCase();
    return mimeType.startsWith('image/')
        || IMAGE_FILE_EXTENSIONS.some((extension) => name.endsWith(extension));
}

function getKnowledgeBaseDocumentVisual(documentItem = {}) {
    const name = String(documentItem.name || '').toLowerCase();
    const contentType = String(documentItem.contentType || '').toLowerCase();
    const mimeType = String(documentItem.mimeType || '').toLowerCase();
    const status = String(documentItem.status || '').toLowerCase();

    if (status === 'pending' || status === 'processing') {
        return { icon: 'progress_activity', tone: 'loading', spinning: true };
    }

    if (contentType === 'pdf-text' || mimeType === 'application/pdf' || name.endsWith('.pdf')) {
        return { icon: 'picture_as_pdf', tone: 'pdf', spinning: false };
    }

    if (isImageDocument(documentItem)) {
        return { icon: 'image', tone: 'image', spinning: false };
    }

    if (
        mimeType === 'text/vtt'
        || mimeType === 'application/x-subrip'
        || name.endsWith('.srt')
        || name.endsWith('.vtt')
    ) {
        return { icon: 'subtitles', tone: 'doc', spinning: false };
    }

    if (
        mimeType === 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
        || name.endsWith('.pptx')
    ) {
        return { icon: 'slideshow', tone: 'doc', spinning: false };
    }

    if (
        mimeType === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        || mimeType === 'application/vnd.ms-excel'
        || name.endsWith('.xlsx')
        || name.endsWith('.xls')
    ) {
        return { icon: 'table_chart', tone: 'doc', spinning: false };
    }

    if (
        contentType === 'docx-text'
        || mimeType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
        || name.endsWith('.docx')
        || name.endsWith('.doc')
    ) {
        return { icon: 'description', tone: 'doc', spinning: false };
    }

    if (contentType === 'markdown' || name.endsWith('.md')) {
        return { icon: 'article', tone: 'text', spinning: false };
    }

    if (
        contentType === 'plain'
        || contentType === 'html'
        || mimeType.startsWith('text/')
        || name.endsWith('.txt')
        || name.endsWith('.html')
        || name.endsWith('.htm')
    ) {
        return { icon: 'article', tone: 'text', spinning: false };
    }

    return { icon: 'draft', tone: 'neutral', spinning: false };
}

function canReuseSelectedKnowledgeBaseDocuments({
    topicKnowledgeBaseId = null,
    selectedKnowledgeBaseId = null,
    reuseSelected = true,
} = {}) {
    return reuseSelected !== false
        && Boolean(topicKnowledgeBaseId)
        && topicKnowledgeBaseId === selectedKnowledgeBaseId;
}

function shouldPollKnowledgeBaseItems({
    knowledgeBaseDocuments = [],
    topicKnowledgeBaseDocuments = [],
} = {}) {
    return [...knowledgeBaseDocuments, ...topicKnowledgeBaseDocuments]
        .some((item) => (
            item.status === 'pending'
            || item.status === 'processing'
            || item.guideStatus === 'pending'
            || item.guideStatus === 'processing'
        ));
}

export {
    TOPIC_SOURCE_FILE_LIMIT,
    buildStaleEmbeddingNotice,
    buildTopicSourceName,
    canReuseSelectedKnowledgeBaseDocuments,
    escapeHtml,
    formatDocumentStatus,
    getKnowledgeBaseDocumentVisual,
    isImageDocument,
    listStaleEmbeddingDocuments,
    shouldPollKnowledgeBaseItems,
};
