import {
    normalizeFlashcardDeck,
    normalizeFlashcardProgress,
} from '../flashcards/flashcardUtils.js';
import {
    parseQuizSetFromMarkdown,
} from '../quiz/quizUtils.js';

const NOTE_RENDER_SNAPSHOT_SCHEMA_VERSION = 1;
const NOTE_RENDER_SNAPSHOT_RENDERER = 'unistudy-message-renderer';
const SNAPSHOT_ALLOWED_ROLES = new Set(['assistant', 'user', 'system']);
const THOUGHT_CHAIN_REGEX = /\[--- 模型思考过程(?::\s*"([^"]*)")?\s*---\][\s\S]*?\[--- 模型思考过程结束 ---\]/gs;
const CONVENTIONAL_THOUGHT_REGEX = /<think(?:ing)?>[\s\S]*?<\/think(?:ing)?>/gi;

function normalizeHistory(history) {
    return Array.isArray(history)
        ? history.map((message) => ({
            ...message,
            attachments: Array.isArray(message.attachments) ? message.attachments : [],
            favorited: message.favorited === true,
            favoriteAt: message.favoriteAt || null,
            noteRefs: Array.isArray(message.noteRefs) ? message.noteRefs : [],
            selectionContextRefs: Array.isArray(message.selectionContextRefs) ? message.selectionContextRefs : [],
        }))
        : [];
}

function normalizeRenderSnapshot(snapshot) {
    if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot)) {
        return null;
    }
    if (Number(snapshot.schemaVersion) !== NOTE_RENDER_SNAPSHOT_SCHEMA_VERSION) {
        return null;
    }
    if (snapshot.renderer !== NOTE_RENDER_SNAPSHOT_RENDERER) {
        return null;
    }

    const contentHtml = String(snapshot.contentHtml || '');
    if (!contentHtml.trim()) {
        return null;
    }

    const role = String(snapshot.role || '').trim().toLowerCase();
    const capturedAt = Number(snapshot.capturedAt);

    return {
        schemaVersion: NOTE_RENDER_SNAPSHOT_SCHEMA_VERSION,
        renderer: NOTE_RENDER_SNAPSHOT_RENDERER,
        sourceMessageId: String(snapshot.sourceMessageId || '').trim(),
        role: SNAPSHOT_ALLOWED_ROLES.has(role) ? role : 'assistant',
        contentHtml,
        styleText: String(snapshot.styleText || ''),
        scopeId: String(snapshot.scopeId || '').trim(),
        plainText: String(snapshot.plainText || '').replace(/\s+/g, ' ').trim().slice(0, 50000),
        capturedAt: Number.isFinite(capturedAt) && capturedAt > 0 ? capturedAt : Date.now(),
    };
}

function removeDeletedNoteReferencesFromHistory(history, noteId) {
    let changed = false;
    const nextHistory = normalizeHistory(history).map((message) => {
        const existingNoteRefs = Array.isArray(message.noteRefs) ? message.noteRefs : [];
        if (!existingNoteRefs.includes(noteId)) {
            return message;
        }

        changed = true;
        const nextNoteRefs = existingNoteRefs.filter((id) => id !== noteId);
        return {
            ...message,
            noteRefs: nextNoteRefs,
            favorited: nextNoteRefs.length > 0 ? message.favorited === true : false,
            favoriteAt: nextNoteRefs.length > 0 ? (message.favoriteAt || null) : null,
        };
    });

    return {
        changed,
        nextHistory,
    };
}

function normalizeNote(note = {}, options = {}) {
    const sourceDocumentRefs = Array.isArray(note.sourceDocumentRefs) ? note.sourceDocumentRefs : [];
    const flashcardDeck = normalizeFlashcardDeck(note.flashcardDeck, sourceDocumentRefs);
    const kind = String(note.kind || 'note');
    const quizSet = kind === 'quiz'
        ? (note.quizSet || parseQuizSetFromMarkdown(note.contentMarkdown, note.title || '选择题练习'))
        : null;

    return {
        ...note,
        id: String(note.id || ''),
        agentId: String(note.agentId || options.defaultAgentId || ''),
        topicId: String(note.topicId || options.defaultTopicId || ''),
        title: String(note.title || '未命名笔记').trim() || '未命名笔记',
        contentMarkdown: String(note.contentMarkdown || ''),
        sourceMessageIds: Array.isArray(note.sourceMessageIds) ? note.sourceMessageIds : [],
        sourceDocumentRefs,
        kind,
        quizSet,
        flashcardDeck,
        flashcardProgress: normalizeFlashcardProgress(note.flashcardProgress, flashcardDeck),
        renderSnapshot: normalizeRenderSnapshot(note.renderSnapshot),
        createdAt: Number(note.createdAt || Date.now()),
        updatedAt: Number(note.updatedAt || note.createdAt || Date.now()),
    };
}

function getNormalizedNoteKind(note) {
    if (note?.kind === 'flashcards' && note?.flashcardDeck && Array.isArray(note.flashcardDeck.cards) && note.flashcardDeck.cards.length > 0) {
        return 'flashcards';
    }

    const kind = String(note?.kind || 'note');
    if (kind === 'analysis' || kind === 'quiz' || kind === 'flashcards') {
        return kind;
    }

    return 'note';
}

function isManualNote(note) {
    return getNormalizedNoteKind(note) === 'note';
}

function isGeneratedNote(note) {
    const kind = getNormalizedNoteKind(note);
    return kind === 'analysis' || kind === 'quiz' || kind === 'flashcards';
}

function filterManualNotes(notes = []) {
    return Array.isArray(notes) ? notes.filter((note) => isManualNote(note)) : [];
}

function filterGeneratedNotes(notes = []) {
    return Array.isArray(notes) ? notes.filter((note) => isGeneratedNote(note)) : [];
}

function buildNotesSelectionSummary({
    notesScope = 'topic',
    selectedCount = 0,
    visibleCount = 0,
} = {}) {
    if (selectedCount > 0) {
        return `已选 ${selectedCount} 条笔记 · 生成时优先使用这些内容`;
    }

    const scopeLabel = notesScope === 'agent' ? '学科汇总' : '当前话题';

    if (visibleCount > 0) {
        return `${scopeLabel} · ${visibleCount} 条笔记，未选择时回退到当前 Source`;
    }

    return `${scopeLabel} · 暂无笔记，可直接从当前来源开始生成`;
}

function formatRelativeTime(timestamp) {
    if (!timestamp) {
        return '';
    }

    try {
        return new Date(timestamp).toLocaleString();
    } catch {
        return '';
    }
}

function buildBlankNoteTitle({ currentTopicName = '', hasCurrentTopic = false } = {}) {
    return hasCurrentTopic
        ? `${String(currentTopicName || '').trim()} 学习笔记`.trim()
        : '';
}

function buildNoteSaveRequest({
    currentNote = null,
    currentTopicId = '',
    title = '',
    contentMarkdown = '',
} = {}) {
    const resolvedTitle = String(title || '').trim();
    const resolvedContent = String(contentMarkdown || '');
    if (!resolvedTitle && !resolvedContent.trim()) {
        return null;
    }

    const kind = currentNote?.kind || 'note';
    const quizSet = kind === 'quiz'
        ? parseQuizSetFromMarkdown(
            resolvedContent,
            resolvedTitle || currentNote?.title || '选择题练习',
        )
        : null;
    const currentContent = String(currentNote?.contentMarkdown || '');
    const bodyUnchanged = Boolean(currentNote?.id) && resolvedContent === currentContent;
    const renderSnapshot = bodyUnchanged
        ? normalizeRenderSnapshot(currentNote?.renderSnapshot)
        : null;

    return {
        targetTopicId: currentNote?.topicId || currentTopicId || '',
        payload: {
            id: currentNote?.id,
            title: resolvedTitle || currentNote?.title || '未命名笔记',
            contentMarkdown: resolvedContent,
            sourceMessageIds: Array.isArray(currentNote?.sourceMessageIds) ? currentNote.sourceMessageIds : [],
            sourceDocumentRefs: Array.isArray(currentNote?.sourceDocumentRefs) ? currentNote.sourceDocumentRefs : [],
            kind,
            quizSet,
            renderSnapshot,
            createdAt: currentNote?.createdAt,
        },
    };
}

function stripReasoningBlocksFromNoteContent(content) {
    if (typeof content !== 'string' || !content.trim()) {
        return content;
    }
    return content
        .replace(THOUGHT_CHAIN_REGEX, '')
        .replace(CONVENTIONAL_THOUGHT_REGEX, '')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
}

function deriveDeletedNoteState({
    selectedNoteIds = [],
    activeNoteId = null,
    activeFlashcardNoteId = null,
} = {}, noteId) {
    return {
        selectedNoteIds: Array.isArray(selectedNoteIds)
            ? selectedNoteIds.filter((id) => id !== noteId)
            : [],
        activeNoteId: activeNoteId === noteId ? null : activeNoteId,
        activeFlashcardNoteId: activeFlashcardNoteId === noteId ? null : activeFlashcardNoteId,
    };
}

function buildMessageNoteContent(message = {}) {
    const titleMap = {
        user: '我的提问摘录',
        assistant: 'AI 回答摘录',
    };
    const textContent = typeof message.content === 'string'
        ? message.content
        : (message.content?.text || JSON.stringify(message.content || '', null, 2));
    const cleanTextContent = stripReasoningBlocksFromNoteContent(textContent);
    const attachmentSection = Array.isArray(message.attachments) && message.attachments.length > 0
        ? `\n\n## 附件\n\n${message.attachments.map((item) => `- ${item.name}`).join('\n')}`
        : '';

    return {
        title: titleMap[message.role] || '聊天摘录',
        contentMarkdown: `${cleanTextContent}${attachmentSection}`.trim(),
    };
}

function sanitizeExportFilename(name = '', fallback = 'UniStudy_Note') {
    const cleaned = String(name || '')
        .replace(/[\\/:*?"<>|\r\n]+/g, '_')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 72);
    return cleaned || fallback;
}

function filterAndSortManualNotes(notes = [], { query = '', sort = 'updated' } = {}) {
    const list = Array.isArray(notes) ? [...notes] : [];
    const tokens = String(query || '')
        .trim()
        .toLowerCase()
        .split(/\s+/)
        .filter(Boolean);

    const filtered = tokens.length === 0
        ? list
        : list.filter((note) => {
            const haystack = [
                note?.title || '',
                note?.contentMarkdown || '',
                note?.renderSnapshot?.plainText || '',
            ].join('\n').toLowerCase();
            return tokens.every((token) => haystack.includes(token));
        });

    if (sort === 'title') {
        filtered.sort((a, b) => String(a?.title || '').localeCompare(String(b?.title || ''), 'zh-CN'));
    } else if (sort === 'oldest') {
        filtered.sort((a, b) => Number(a?.updatedAt || a?.createdAt || 0) - Number(b?.updatedAt || b?.createdAt || 0));
    } else {
        filtered.sort((a, b) => Number(b?.updatedAt || b?.createdAt || 0) - Number(a?.updatedAt || a?.createdAt || 0));
    }

    return filtered;
}

function buildSingleNoteMarkdown(note = {}, { agentName = '', topicName = '' } = {}) {
    const title = String(note?.title || '未命名笔记').trim() || '未命名笔记';
    const meta = [];
    if (agentName) meta.push(`学科：${agentName}`);
    if (topicName) meta.push(`话题：${topicName}`);
    const updatedTs = Number(note?.updatedAt || note?.createdAt || 0);
    if (updatedTs > 0) {
        meta.push(`更新：${new Date(updatedTs).toISOString().slice(0, 16).replace('T', ' ')}`);
    }
    const body = stripReasoningBlocksFromNoteContent(String(note?.contentMarkdown || '').trim());
    return [
        `# ${title}`,
        meta.length > 0 ? `> ${meta.join(' · ')}` : '',
        '',
        body || '_（暂无正文内容）_',
        '',
    ].filter((line, idx, arr) => !(line === '' && arr[idx - 1] === '')).join('\n');
}

function buildNotesCollectionMarkdown(
    notes = [],
    {
        heading = 'UniStudy 学习笔记汇总',
        resolveAgentName = () => '',
        resolveTopicName = () => '',
        exportedAt = Date.now(),
    } = {},
) {
    const list = Array.isArray(notes) ? notes.filter(Boolean) : [];
    const exportStamp = new Date(exportedAt).toISOString().slice(0, 16).replace('T', ' ');
    const lines = [
        `# ${heading}`,
        `> 导出自 UniStudy · 共 ${list.length} 篇笔记 · ${exportStamp}`,
        '',
    ];

    if (list.length > 1) {
        lines.push('## 目录', '');
        list.forEach((note, index) => {
            lines.push(`${index + 1}. ${String(note?.title || '未命名笔记').trim() || '未命名笔记'}`);
        });
        lines.push('', '---', '');
    }

    list.forEach((note, index) => {
        const agentName = resolveAgentName(note?.agentId) || '';
        const topicName = resolveTopicName(note?.topicId) || '';
        const title = String(note?.title || '未命名笔记').trim() || '未命名笔记';
        const meta = [];
        if (agentName) meta.push(`学科：${agentName}`);
        if (topicName) meta.push(`话题：${topicName}`);
        const updatedTs = Number(note?.updatedAt || note?.createdAt || 0);
        if (updatedTs > 0) {
            meta.push(`更新：${new Date(updatedTs).toISOString().slice(0, 16).replace('T', ' ')}`);
        }
        const body = stripReasoningBlocksFromNoteContent(String(note?.contentMarkdown || '').trim());
        lines.push(`## ${index + 1}. ${title}`);
        if (meta.length > 0) {
            lines.push(`> ${meta.join(' · ')}`);
        }
        lines.push('', body || '_（暂无正文内容）_', '');
        if (index < list.length - 1) {
            lines.push('---', '');
        }
    });

    return lines.join('\n').trimEnd() + '\n';
}

export {
    buildBlankNoteTitle,
    buildMessageNoteContent,
    buildNotesCollectionMarkdown,
    buildNotesSelectionSummary,
    buildNoteSaveRequest,
    buildSingleNoteMarkdown,
    deriveDeletedNoteState,
    filterAndSortManualNotes,
    filterGeneratedNotes,
    filterManualNotes,
    formatRelativeTime,
    getNormalizedNoteKind,
    isGeneratedNote,
    isManualNote,
    normalizeNote,
    normalizeRenderSnapshot,
    removeDeletedNoteReferencesFromHistory,
    sanitizeExportFilename,
    stripReasoningBlocksFromNoteContent,
};
