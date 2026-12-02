/**
 * Online course subtitle parser (.srt / .vtt) for UniStudy's Knowledge Base.
 *
 * Turns Bilibili / MOOC / Coursera / MIT OCW / recorded lecture captions into
 * timestamped semantic lecture paragraphs (`[MM:SS - MM:SS] ...`) so students can
 * ask questions, cite exact lecture timestamps, and generate flashcards/quizzes.
 */

const SRT_MIME_TYPE = 'application/x-subrip';
const VTT_MIME_TYPE = 'text/vtt';

/**
 * Decode raw subtitle file bytes safely across UTF-8, UTF-16LE/BE (BOM),
 * and GB18030/GBK (common in Chinese Bilibili / MOOC subtitle exports).
 */
function decodeSubtitleBuffer(buffer) {
    if (!Buffer.isBuffer(buffer)) return String(buffer || '');
    if (buffer.length >= 2) {
        if (buffer[0] === 0xFF && buffer[1] === 0xFE) {
            return new TextDecoder('utf-16le').decode(buffer.subarray(2));
        }
        if (buffer[0] === 0xFE && buffer[1] === 0xFF) {
            return new TextDecoder('utf-16be').decode(buffer.subarray(2));
        }
    }
    try {
        return new TextDecoder('utf-8', { fatal: true }).decode(buffer);
    } catch (_err) {
        try {
            return new TextDecoder('gb18030').decode(buffer);
        } catch (_fallbackErr) {
            return buffer.toString('utf8');
        }
    }
}

function parseTimestampMs(raw = '') {
    const clean = String(raw || '').trim().replace(',', '.');
    const match = clean.match(/^(?:(\d{1,2}):)?(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?$/);
    if (!match) return null;
    const hours = match[1] ? Number(match[1]) : 0;
    const minutes = Number(match[2]);
    const seconds = Number(match[3]);
    const msStr = (match[4] || '0').padEnd(3, '0').slice(0, 3);
    const ms = Number(msStr);
    if (![hours, minutes, seconds, ms].every(Number.isFinite)) return null;
    return (((hours * 60 + minutes) * 60) + seconds) * 1000 + ms;
}

function formatTimestamp(ms = 0) {
    const totalSec = Math.max(0, Math.floor(Number(ms || 0) / 1000));
    const h = Math.floor(totalSec / 3600);
    const m = Math.floor((totalSec % 3600) / 60);
    const s = totalSec % 60;
    const pad = (n) => String(n).padStart(2, '0');
    return h > 0 ? `${pad(h)}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

function cleanCueText(rawLines = []) {
    return rawLines
        .join(' ')
        .replace(/<\d{1,2}:\d{2}(?::\d{2})?(?:\.\d{1,3})?>/g, ' ')
        .replace(/<\/?(?:c(?:\.[^>]+)?|v(?:\s+[^>]+)?|b|i|u|ruby|rt|lang|font)[^>]*>/gi, '')
        .replace(/\{\\[^}]+\}/g, '') // Strip ASS/SSA style overrides like {\an8}
        .replace(/&nbsp;/gi, ' ')
        .replace(/&amp;/gi, '&')
        .replace(/&lt;/gi, '<')
        .replace(/&gt;/gi, '>')
        .replace(/&quot;/gi, '"')
        .replace(/&#39;/gi, "'")
        .replace(/\s+/g, ' ')
        .trim();
}

/**
 * Parse raw .srt or .vtt text into normalized cues `{ startMs, endMs, text }`.
 */
function parseSubtitles(rawText = '') {
    const source = String(rawText || '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
    const blocks = source.split(/\n{2,}/);
    const cues = [];

    for (const rawBlock of blocks) {
        const lines = rawBlock.split('\n').map((l) => l.trim()).filter((l) => l.length > 0);
        if (!lines.length) continue;
        const first = lines[0];
        if (/^(?:WEBVTT|NOTE\b|STYLE\b|REGION\b)/i.test(first)) continue;

        let timingIdx = -1;
        for (let i = 0; i < Math.min(2, lines.length); i += 1) {
            if (lines[i].includes('-->')) {
                timingIdx = i;
                break;
            }
        }
        if (timingIdx === -1) continue;

        const timingLine = lines[timingIdx];
        const parts = timingLine.split('-->');
        if (parts.length < 2) continue;
        const startToken = parts[0].trim().split(/\s+/)[0];
        const endToken = parts[1].trim().split(/\s+/)[0];
        const startMs = parseTimestampMs(startToken);
        const endMs = parseTimestampMs(endToken);
        if (startMs === null || endMs === null) continue;

        const text = cleanCueText(lines.slice(timingIdx + 1));
        if (!text) continue;

        // Deduplicate rolling auto-caption lines that repeat the immediately previous caption
        const prev = cues[cues.length - 1];
        if (prev && prev.text === text && startMs - prev.endMs <= 3000) {
            prev.endMs = Math.max(prev.endMs, endMs);
            continue;
        }
        cues.push({ startMs, endMs: Math.max(startMs, endMs), text });
    }

    const durationMs = cues.length > 0 ? cues[cues.length - 1].endMs : 0;
    return {
        cues,
        cueCount: cues.length,
        durationMs,
        durationLabel: formatTimestamp(durationMs),
    };
}

/**
 * Group consecutive subtitle cues into readable timestamped lecture paragraphs
 * suitable for RAG chunking and `[MM:SS - MM:SS]` citation back to the video.
 */
function subtitleCuesToParagraphs(cues = [], { maxSegmentChars = 280, maxSegmentMs = 60000, maxGapMs = 6000 } = {}) {
    if (!Array.isArray(cues) || cues.length === 0) return [];

    const segments = [];
    let current = null;

    const flush = () => {
        if (!current) return;
        const label = `[${formatTimestamp(current.startMs)} - ${formatTimestamp(current.endMs)}]`;
        const joined = current.texts.join(' ').replace(/\s+/g, ' ').trim();
        if (joined) {
            segments.push({
                index: segments.length + 1,
                sectionTitle: `网课时间轴 ${label}`,
                startMs: current.startMs,
                endMs: current.endMs,
                timestampLabel: label,
                text: `${label} ${joined}`,
            });
        }
        current = null;
    };

    for (const cue of cues) {
        if (!cue || !cue.text) continue;
        if (!current) {
            current = {
                startMs: cue.startMs,
                endMs: cue.endMs,
                chars: cue.text.length,
                texts: [cue.text],
            };
            continue;
        }
        const gap = cue.startMs - current.endMs;
        const span = cue.endMs - current.startMs;
        const nextChars = current.chars + 1 + cue.text.length;
        if (gap > maxGapMs || span > maxSegmentMs || nextChars > maxSegmentChars) {
            flush();
            current = {
                startMs: cue.startMs,
                endMs: cue.endMs,
                chars: cue.text.length,
                texts: [cue.text],
            };
        } else {
            current.endMs = Math.max(current.endMs, cue.endMs);
            current.chars = nextChars;
            current.texts.push(cue.text);
        }
    }
    flush();

    return segments;
}

function subtitlesToText(rawText = '', options = {}) {
    const { cues } = parseSubtitles(rawText);
    const paragraphs = subtitleCuesToParagraphs(cues, options);
    return paragraphs.map((p) => p.text).join('\n\n').trim();
}

module.exports = {
    SRT_MIME_TYPE,
    VTT_MIME_TYPE,
    decodeSubtitleBuffer,
    parseTimestampMs,
    formatTimestamp,
    parseSubtitles,
    subtitleCuesToParagraphs,
    subtitlesToText,
};
