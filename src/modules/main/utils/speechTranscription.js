'use strict';

// 语音口述转文字：把渲染层录下的一段音频发给 OpenAI 兼容的 /audio/transcriptions 接口。
// 端点与密钥沿用模型服务里当前的聊天 Provider，不引入 electron，便于单测注入 fetch。

const { resolveExecutionConfig } = require('./modelService');

const DEFAULT_TRANSCRIPTION_MODEL = 'whisper-1';
const MAX_AUDIO_BYTES = 25 * 1024 * 1024;
const DEFAULT_TIMEOUT_MS = 60000;
const ALLOWED_MIME_PREFIXES = ['audio/', 'video/webm'];

function normalizeText(value, fallback = '') {
    const text = typeof value === 'string' ? value.trim() : '';
    return text || fallback;
}

function buildTranscriptionEndpointFromChat(chatEndpoint = '') {
    const raw = normalizeText(chatEndpoint);
    if (!raw) {
        return '';
    }
    try {
        const url = new URL(raw);
        const pathname = url.pathname.replace(/\/+$/, '');
        if (/\/chat\/completions$/i.test(pathname)) {
            url.pathname = pathname.replace(/\/chat\/completions$/i, '/audio/transcriptions');
        } else if (/\/v1$/i.test(pathname)) {
            url.pathname = `${pathname}/audio/transcriptions`;
        } else {
            url.pathname = `${pathname}/v1/audio/transcriptions`;
        }
        url.search = '';
        url.hash = '';
        return url.toString();
    } catch (_error) {
        return '';
    }
}

function resolveTranscriptionExecution(settings = {}, options = {}) {
    const chatExecution = resolveExecutionConfig(settings, { purpose: 'chat' }) || {};
    return {
        endpoint: buildTranscriptionEndpointFromChat(chatExecution.endpoint),
        apiKey: normalizeText(chatExecution.apiKey),
        extraHeaders: chatExecution.extraHeaders || {},
        model: normalizeText(options.model)
            || normalizeText(settings?.speechTranscriptionModel)
            || DEFAULT_TRANSCRIPTION_MODEL,
    };
}

function toAudioBuffer(audio) {
    if (!audio) {
        return null;
    }
    if (Buffer.isBuffer(audio)) {
        return audio;
    }
    if (audio instanceof ArrayBuffer) {
        return Buffer.from(audio);
    }
    if (ArrayBuffer.isView(audio)) {
        return Buffer.from(audio.buffer, audio.byteOffset, audio.byteLength);
    }
    if (typeof audio === 'string') {
        const base64 = audio.includes(',') ? audio.slice(audio.indexOf(',') + 1) : audio;
        return Buffer.from(base64, 'base64');
    }
    return null;
}

function normalizeMimeType(mimeType = '') {
    const value = normalizeText(mimeType, 'audio/webm').toLowerCase();
    return ALLOWED_MIME_PREFIXES.some((prefix) => value.startsWith(prefix)) ? value : '';
}

function extensionForMime(mimeType = '') {
    if (mimeType.includes('ogg')) return 'ogg';
    if (mimeType.includes('wav')) return 'wav';
    if (mimeType.includes('mpeg') || mimeType.includes('mp3')) return 'mp3';
    if (mimeType.includes('mp4') || mimeType.includes('m4a')) return 'm4a';
    return 'webm';
}

async function transcribeAudio(payload = {}, deps = {}) {
    const mimeType = normalizeMimeType(payload.mimeType);
    if (!mimeType) {
        return { success: false, error: '不支持的音频格式。' };
    }
    const buffer = toAudioBuffer(payload.audio);
    if (!buffer || buffer.length === 0) {
        return { success: false, error: '没有收到录音内容。' };
    }
    if (buffer.length > MAX_AUDIO_BYTES) {
        return { success: false, error: '录音太长了，请分段口述（单段不超过 25MB）。' };
    }

    const execution = resolveTranscriptionExecution(deps.settings || {}, payload);
    if (!execution.endpoint) {
        return { success: false, error: '还没有配置模型服务地址，无法转写语音。' };
    }

    const fetchImpl = deps.fetchImpl || globalThis.fetch;
    const form = new FormData();
    form.append('file', new Blob([buffer], { type: mimeType }), `dictation.${extensionForMime(mimeType)}`);
    form.append('model', execution.model);
    form.append('response_format', 'json');
    const language = normalizeText(payload.language);
    if (/^[a-z]{2}$/i.test(language)) {
        form.append('language', language.toLowerCase());
    }
    const hint = normalizeText(payload.prompt).slice(0, 400);
    if (hint) {
        form.append('prompt', hint);
    }

    const headers = {};
    const extra = execution.extraHeaders;
    if (extra && typeof extra === 'object' && !Array.isArray(extra)) {
        for (const [key, value] of Object.entries(extra)) {
            // FormData 需要由 fetch 自己生成 multipart 边界。
            if (key.toLowerCase() !== 'content-type' && typeof value === 'string') {
                headers[key] = value;
            }
        }
    }
    if (execution.apiKey) {
        headers.Authorization = `Bearer ${execution.apiKey}`;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), Number(deps.timeoutMs) > 0 ? Number(deps.timeoutMs) : DEFAULT_TIMEOUT_MS);
    try {
        const response = await fetchImpl(execution.endpoint, {
            method: 'POST',
            headers,
            body: form,
            signal: controller.signal,
        });
        const text = await response.text().catch(() => '');
        let data = null;
        try {
            data = text ? JSON.parse(text) : null;
        } catch (_error) {
            data = null;
        }
        if (!response.ok) {
            return {
                success: false,
                status: response.status,
                error: data?.error?.message || data?.message || `语音转写失败（${response.status}），当前服务可能不支持语音接口。`,
            };
        }
        const transcript = normalizeText(typeof data?.text === 'string' ? data.text : (data ? '' : text));
        if (!transcript) {
            return { success: false, error: '没有识别出文字，请靠近麦克风再试一次。' };
        }
        return { success: true, text: transcript, model: execution.model };
    } catch (error) {
        const aborted = error?.name === 'AbortError';
        return {
            success: false,
            error: aborted ? '语音转写超时，请稍后再试。' : `语音转写失败：${error?.message || error}`,
        };
    } finally {
        clearTimeout(timer);
    }
}

module.exports = {
    DEFAULT_TRANSCRIPTION_MODEL,
    MAX_AUDIO_BYTES,
    buildTranscriptionEndpointFromChat,
    resolveTranscriptionExecution,
    transcribeAudio,
};
