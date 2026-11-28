import assert from 'node:assert/strict';
import test from 'node:test';

import {
    appendDictatedText,
    createVoiceDictation,
    isDictationSupported,
} from '../src/modules/renderer/app/artifacts/voiceDictation.js';

function createFakeEnv({ transcribeResult = { success: true, text: '圆锥体积是等底等高圆柱的三分之一' }, denyMic = false } = {}) {
    const calls = { transcribe: [], tracksStopped: 0, recorders: [] };
    class FakeRecorder {
        static isTypeSupported(type) {
            return type === 'audio/webm';
        }

        constructor(stream, options = {}) {
            this.stream = stream;
            this.mimeType = options.mimeType || 'audio/webm';
            this.listeners = {};
            calls.recorders.push(this);
        }

        addEventListener(name, fn) {
            this.listeners[name] = fn;
        }

        start() {
            this.started = true;
        }

        stop() {
            this.listeners.dataavailable?.({ data: new Blob([new Uint8Array([1, 2, 3])], { type: 'audio/webm' }) });
            this.listeners.stop?.();
        }
    }
    const windowObj = {
        Blob,
        MediaRecorder: FakeRecorder,
        navigator: {
            mediaDevices: {
                getUserMedia: async () => {
                    if (denyMic) throw new Error('NotAllowedError');
                    return { getTracks: () => [{ stop: () => { calls.tracksStopped += 1; } }] };
                },
            },
        },
        chatAPI: {
            transcribeAudio: async (payload) => {
                calls.transcribe.push(payload);
                return transcribeResult;
            },
        },
    };
    return { windowObj, calls };
}

async function flush() {
    for (let i = 0; i < 5; i += 1) {
        await new Promise((resolve) => setImmediate(resolve));
    }
}

test('appendDictatedText merges spoken text into a draft', () => {
    assert.equal(appendDictatedText('', '  你好 '), '你好');
    assert.equal(appendDictatedText('第一句。', '第二句'), '第一句。\n第二句');
    assert.equal(appendDictatedText('abc', 'def'), 'abc def');
    assert.equal(appendDictatedText('abc\n', 'def'), 'abc\ndef');
    assert.equal(appendDictatedText('原文', '   '), '原文');
});

test('isDictationSupported needs mic, MediaRecorder and the preload bridge', () => {
    const { windowObj } = createFakeEnv();
    assert.equal(isDictationSupported(windowObj), true);
    assert.equal(isDictationSupported({ ...windowObj, chatAPI: {} }), false);
    assert.equal(isDictationSupported({ ...windowObj, MediaRecorder: undefined }), false);
    assert.equal(isDictationSupported({}), false);
});

test('createVoiceDictation records, transcribes and reports text', async () => {
    const { windowObj, calls } = createFakeEnv();
    const states = [];
    const texts = [];
    const dictation = createVoiceDictation({
        windowObj,
        onText: (text) => texts.push(text),
        onState: (state) => states.push(state),
        getPromptHint: () => '圆锥、体积',
    });
    await dictation.toggle();
    assert.equal(dictation.getState(), 'recording');
    dictation.toggle();
    await flush();
    assert.deepEqual(states, ['recording', 'transcribing', 'idle']);
    assert.deepEqual(texts, ['圆锥体积是等底等高圆柱的三分之一']);
    assert.equal(calls.transcribe.length, 1);
    assert.ok(calls.transcribe[0].audio instanceof Uint8Array);
    assert.equal(calls.transcribe[0].audio.length, 3);
    assert.equal(calls.transcribe[0].mimeType, 'audio/webm');
    assert.equal(calls.transcribe[0].language, 'zh');
    assert.equal(calls.transcribe[0].prompt, '圆锥、体积');
    assert.equal(calls.tracksStopped, 1);
});

test('createVoiceDictation surfaces mic and transcription errors in Chinese', async () => {
    const denied = createFakeEnv({ denyMic: true });
    const errors = [];
    const d1 = createVoiceDictation({ windowObj: denied.windowObj, onError: (m) => errors.push(m) });
    await d1.start();
    assert.equal(d1.getState(), 'idle');
    assert.match(errors[0], /麦克风权限/);

    const failing = createFakeEnv({ transcribeResult: { success: false, error: '语音转写失败（404），当前服务可能不支持语音接口。' } });
    const d2 = createVoiceDictation({ windowObj: failing.windowObj, onError: (m) => errors.push(m) });
    await d2.start();
    d2.stop();
    await flush();
    assert.equal(d2.getState(), 'idle');
    assert.match(errors[1], /不支持语音接口/);

    const unsupported = createVoiceDictation({ windowObj: {}, onError: (m) => errors.push(m) });
    await unsupported.start();
    assert.match(errors[2], /不支持录音/);
});

test('dispose while recording drops the clip instead of transcribing it', async () => {
    const { windowObj, calls } = createFakeEnv();
    const dictation = createVoiceDictation({ windowObj });
    await dictation.start();
    dictation.dispose();
    await flush();
    assert.equal(calls.transcribe.length, 0);
    assert.equal(calls.tracksStopped >= 1, true);
});

test('Feynman coach shows 语音口述 only when dictation is available and appends the transcript', async () => {
    const { JSDOM } = await import('jsdom');
    const { createFeynmanCoachArtifact } = await import('../src/modules/renderer/app/artifacts/feynmanCoachView.js');
    const dom = new JSDOM('<div id="a"></div><div id="b"></div>');
    const store = new Map();
    const localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) };

    const plainBody = dom.window.document.getElementById('a');
    createFeynmanCoachArtifact({ subjectName: '英语', topicTitle: '一般过去时', windowObj: { localStorage } }).render(plainBody, {});
    assert.equal(plainBody.querySelector('[data-feynman-dictate]'), null);
    assert.ok(plainBody.querySelector('#dshFeynmanDraftInput'));

    const { windowObj, calls } = createFakeEnv({ transcribeResult: { success: true, text: 'Past Simple 用来讲过去发生的事' } });
    windowObj.localStorage = localStorage;
    const body = dom.window.document.getElementById('b');
    createFeynmanCoachArtifact({ subjectName: '英语', topicTitle: '一般过去时', windowObj }).render(body, {});
    const btn = body.querySelector('[data-feynman-dictate]');
    const textarea = body.querySelector('#dshFeynmanDraftInput');
    assert.ok(btn);
    assert.equal(btn.textContent, '语音口述');
    btn.click();
    await flush();
    assert.equal(btn.textContent, '停止并转写');
    assert.equal(btn.getAttribute('aria-pressed'), 'true');
    btn.click();
    await flush();
    assert.equal(calls.transcribe.length, 1);
    assert.equal(btn.textContent, '语音口述');
    assert.equal(textarea.value, 'Past Simple 用来讲过去发生的事');
    assert.equal(body.querySelector('#dshFeynmanDraftInput'), textarea);
    assert.match(body.querySelector('[data-feynman-dictate-status]').textContent, /追加到草稿/);
    assert.ok([...store.values()].includes(textarea.value));
    assert.notEqual(body.querySelector('[data-feynman-charcount]').textContent, '0 字');
});
