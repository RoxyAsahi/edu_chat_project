const test = require('node:test');
const assert = require('node:assert/strict');

const {
    DEFAULT_TRANSCRIPTION_MODEL,
    MAX_AUDIO_BYTES,
    buildTranscriptionEndpointFromChat,
    resolveTranscriptionExecution,
    transcribeAudio,
} = require('../src/modules/main/utils/speechTranscription');

const DIRECT_SETTINGS = {
    chatEndpoint: 'https://api.example.com/v1/chat/completions',
    chatApiKey: 'test-key-123',
    defaultModel: 'demo-chat',
};

function fakeFetch(responder) {
    const calls = [];
    const impl = async (url, init) => {
        calls.push({ url, init });
        return responder(url, init);
    };
    impl.calls = calls;
    return impl;
}

function jsonResponse(status, body) {
    return {
        ok: status >= 200 && status < 300,
        status,
        text: async () => (typeof body === 'string' ? body : JSON.stringify(body)),
    };
}

test('buildTranscriptionEndpointFromChat swaps the chat path for audio/transcriptions', () => {
    assert.equal(
        buildTranscriptionEndpointFromChat('https://api.example.com/v1/chat/completions'),
        'https://api.example.com/v1/audio/transcriptions'
    );
    assert.equal(
        buildTranscriptionEndpointFromChat('https://api.example.com/v1'),
        'https://api.example.com/v1/audio/transcriptions'
    );
    assert.equal(
        buildTranscriptionEndpointFromChat('http://127.0.0.1:1234'),
        'http://127.0.0.1:1234/v1/audio/transcriptions'
    );
    assert.equal(buildTranscriptionEndpointFromChat(''), '');
    assert.equal(buildTranscriptionEndpointFromChat('not a url'), '');
});

test('resolveTranscriptionExecution reuses the chat provider and picks a model', () => {
    const execution = resolveTranscriptionExecution(DIRECT_SETTINGS);
    assert.equal(execution.endpoint, 'https://api.example.com/v1/audio/transcriptions');
    assert.equal(execution.apiKey, 'test-key-123');
    assert.equal(execution.model, DEFAULT_TRANSCRIPTION_MODEL);
    assert.equal(resolveTranscriptionExecution({ ...DIRECT_SETTINGS, speechTranscriptionModel: 'sense-voice' }).model, 'sense-voice');
    assert.equal(resolveTranscriptionExecution(DIRECT_SETTINGS, { model: 'override' }).model, 'override');
});

test('transcribeAudio posts multipart audio and returns the text', async () => {
    const fetchImpl = fakeFetch(() => jsonResponse(200, { text: ' 圆锥的体积是三分之一底面积乘高 ' }));
    const result = await transcribeAudio(
        { audio: new Uint8Array([1, 2, 3, 4]), mimeType: 'audio/webm', language: 'zh', prompt: '圆锥、体积' },
        { settings: DIRECT_SETTINGS, fetchImpl }
    );
    assert.deepEqual(result, { success: true, text: '圆锥的体积是三分之一底面积乘高', model: DEFAULT_TRANSCRIPTION_MODEL });
    assert.equal(fetchImpl.calls.length, 1);
    const { url, init } = fetchImpl.calls[0];
    assert.equal(url, 'https://api.example.com/v1/audio/transcriptions');
    assert.equal(init.method, 'POST');
    assert.equal(init.headers.Authorization, 'Bearer test-key-123');
    assert.equal(Object.keys(init.headers).some((key) => key.toLowerCase() === 'content-type'), false);
    const form = init.body;
    assert.ok(form instanceof FormData);
    assert.equal(form.get('model'), DEFAULT_TRANSCRIPTION_MODEL);
    assert.equal(form.get('language'), 'zh');
    assert.equal(form.get('prompt'), '圆锥、体积');
    const file = form.get('file');
    assert.equal(file.size, 4);
    assert.equal(file.name, 'dictation.webm');
});

test('transcribeAudio accepts base64 data URLs', async () => {
    const fetchImpl = fakeFetch(() => jsonResponse(200, { text: 'hello' }));
    const dataUrl = `data:audio/ogg;base64,${Buffer.from([9, 8, 7]).toString('base64')}`;
    const result = await transcribeAudio({ audio: dataUrl, mimeType: 'audio/ogg' }, { settings: DIRECT_SETTINGS, fetchImpl });
    assert.equal(result.success, true);
    const file = fetchImpl.calls[0].init.body.get('file');
    assert.equal(file.size, 3);
    assert.equal(file.name, 'dictation.ogg');
    assert.equal(fetchImpl.calls[0].init.body.get('language'), null);
});

test('transcribeAudio rejects bad input before calling the network', async () => {
    const fetchImpl = fakeFetch(() => jsonResponse(200, { text: 'x' }));
    const deps = { settings: DIRECT_SETTINGS, fetchImpl };
    assert.match((await transcribeAudio({ audio: new Uint8Array([1]), mimeType: 'application/pdf' }, deps)).error, /不支持的音频格式/);
    assert.match((await transcribeAudio({ audio: new Uint8Array([]), mimeType: 'audio/webm' }, deps)).error, /没有收到录音/);
    const huge = { length: MAX_AUDIO_BYTES + 1 };
    assert.match((await transcribeAudio({ audio: Buffer.alloc(huge.length), mimeType: 'audio/webm' }, deps)).error, /录音太长/);
    assert.match((await transcribeAudio({ audio: new Uint8Array([1]), mimeType: 'audio/webm' }, { settings: {}, fetchImpl })).error, /模型服务地址/);
    assert.equal(fetchImpl.calls.length, 0);
});

test('transcribeAudio turns upstream failures into Chinese errors', async () => {
    const notFound = fakeFetch(() => jsonResponse(404, 'Not Found'));
    const r1 = await transcribeAudio({ audio: new Uint8Array([1]), mimeType: 'audio/webm' }, { settings: DIRECT_SETTINGS, fetchImpl: notFound });
    assert.equal(r1.success, false);
    assert.equal(r1.status, 404);
    assert.match(r1.error, /不支持语音接口/);

    const apiError = fakeFetch(() => jsonResponse(400, { error: { message: 'model not found' } }));
    const r2 = await transcribeAudio({ audio: new Uint8Array([1]), mimeType: 'audio/webm' }, { settings: DIRECT_SETTINGS, fetchImpl: apiError });
    assert.equal(r2.error, 'model not found');

    const empty = fakeFetch(() => jsonResponse(200, { text: '  ' }));
    const r3 = await transcribeAudio({ audio: new Uint8Array([1]), mimeType: 'audio/webm' }, { settings: DIRECT_SETTINGS, fetchImpl: empty });
    assert.match(r3.error, /没有识别出文字/);

    const thrown = fakeFetch(() => { throw new Error('ECONNREFUSED'); });
    const r4 = await transcribeAudio({ audio: new Uint8Array([1]), mimeType: 'audio/webm' }, { settings: DIRECT_SETTINGS, fetchImpl: thrown });
    assert.match(r4.error, /语音转写失败：ECONNREFUSED/);

    const slow = (_url, init) => new Promise((_resolve, reject) => {
        init.signal.addEventListener('abort', () => {
            const error = new Error('aborted');
            error.name = 'AbortError';
            reject(error);
        });
    });
    const r5 = await transcribeAudio({ audio: new Uint8Array([1]), mimeType: 'audio/webm' }, { settings: DIRECT_SETTINGS, fetchImpl: slow, timeoutMs: 20 });
    assert.match(r5.error, /超时/);
});
