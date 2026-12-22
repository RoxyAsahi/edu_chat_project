const crypto = require('crypto');

function makeId(prefix) {
    return `${prefix}_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
}

function toNumber(value, fallback = null) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : fallback;
}

function toOptionalNumber(value, fallback = null) {
    if (value === null || value === undefined || value === '') {
        return fallback;
    }
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : fallback;
}

function roundScore(value) {
    if (!Number.isFinite(value)) {
        return null;
    }
    return Number(value.toFixed(4));
}

function buildSnippet(text, maxLength = 180) {
    const normalized = String(text || '').replace(/\s+/g, ' ').trim();
    if (!normalized) {
        return '';
    }
    if (normalized.length <= maxLength) {
        return normalized;
    }
    return `${normalized.slice(0, maxLength).trim()}...`;
}

function normalizeWhitespace(text) {
    return String(text || '').replace(/\s+/g, ' ').trim();
}

function truncateText(text, maxLength = 1200) {
    const normalized = normalizeWhitespace(text);
    if (!normalized) {
        return '';
    }
    if (normalized.length <= maxLength) {
        return normalized;
    }
    return `${normalized.slice(0, maxLength).trim()}...`;
}

function pickFirstNonEmptyString(...values) {
    for (const value of values) {
        const normalized = String(value || '').trim();
        if (normalized) {
            return normalized;
        }
    }
    return '';
}

// Set on chunks whose embedding model was never recorded (saved before it was).
const UNKNOWN_EMBEDDING_MODEL = 'unknown';
// Set on chunks indexed locally without an external Embedding API (upgradeable later).
const LEXICAL_ONLY_EMBEDDING_MODEL = 'local-bm25';

module.exports = {
    UNKNOWN_EMBEDDING_MODEL,
    LEXICAL_ONLY_EMBEDDING_MODEL,
    makeId,
    toNumber,
    toOptionalNumber,
    roundScore,
    buildSnippet,
    normalizeWhitespace,
    truncateText,
    pickFirstNonEmptyString,
};
