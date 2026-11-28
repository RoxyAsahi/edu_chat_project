/**
 * 语音口述：在渲染层用 MediaRecorder 录一段话，经 preload 桥 `chatAPI.transcribeAudio`
 * 交给主进程转写成文字。不引入 Node / Electron，所有依赖都可注入，便于 JSDOM 测试。
 */

export const DICTATION_MAX_MS = 120000;

const PREFERRED_MIME_TYPES = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/ogg;codecs=opus',
    'audio/mp4',
];

export function isDictationSupported(windowObj = globalThis.window) {
    return Boolean(
        windowObj?.navigator?.mediaDevices?.getUserMedia
        && typeof windowObj?.MediaRecorder === 'function'
        && typeof windowObj?.chatAPI?.transcribeAudio === 'function'
    );
}

function pickMimeType(MediaRecorderCtor) {
    if (typeof MediaRecorderCtor?.isTypeSupported !== 'function') {
        return '';
    }
    return PREFERRED_MIME_TYPES.find((type) => {
        try {
            return MediaRecorderCtor.isTypeSupported(type);
        } catch (_err) {
            return false;
        }
    }) || '';
}

/**
 * 把转写结果并入已有草稿：在末尾追加，必要时补一个空格或换行。
 */
export function appendDictatedText(draft = '', spoken = '') {
    const addition = String(spoken || '').trim();
    if (!addition) return String(draft || '');
    const base = String(draft || '');
    if (!base.trim()) return addition;
    const sep = /[\s\n]$/.test(base) ? '' : (/[。！？.!?]$/.test(base) ? '\n' : ' ');
    return `${base}${sep}${addition}`;
}

/**
 * @param {object} options
 * @param {Window} [options.windowObj]
 * @param {(text: string) => void} options.onText  转写成功后回调
 * @param {(state: 'idle'|'recording'|'transcribing', info?: object) => void} [options.onState]
 * @param {(message: string) => void} [options.onError]
 * @param {string} [options.language] 例如 'zh'
 * @param {() => string} [options.getPromptHint] 给转写模型的术语提示
 * @param {number} [options.maxMs]
 */
export function createVoiceDictation({
    windowObj = globalThis.window,
    onText,
    onState,
    onError,
    language = 'zh',
    getPromptHint,
    maxMs = DICTATION_MAX_MS,
} = {}) {
    let state = 'idle';
    let recorder = null;
    let stream = null;
    let chunks = [];
    let stopTimer = null;
    let disposed = false;

    function setState(next, info) {
        state = next;
        onState?.(next, info);
    }

    function fail(message) {
        onError?.(message);
        setState('idle');
    }

    function releaseStream() {
        try {
            stream?.getTracks?.().forEach((track) => track.stop());
        } catch (_err) {
            // ignore
        }
        stream = null;
    }

    async function transcribe(blob, mimeType) {
        setState('transcribing');
        try {
            const buffer = await blob.arrayBuffer();
            const result = await windowObj.chatAPI.transcribeAudio({
                audio: new Uint8Array(buffer),
                mimeType: (mimeType || blob.type || 'audio/webm').split(';')[0],
                language,
                prompt: typeof getPromptHint === 'function' ? getPromptHint() : '',
            });
            if (result?.success && result.text) {
                onText?.(result.text);
                setState('idle');
            } else {
                fail(result?.error || '语音转写失败，请改用键盘输入。');
            }
        } catch (error) {
            fail(`语音转写失败：${error?.message || error}`);
        }
    }

    async function start() {
        if (state !== 'idle') return;
        if (!isDictationSupported(windowObj)) {
            fail('当前环境不支持录音口述。');
            return;
        }
        try {
            stream = await windowObj.navigator.mediaDevices.getUserMedia({ audio: true });
        } catch (_error) {
            fail('没有拿到麦克风权限，请在系统设置里允许 UniStudy 使用麦克风。');
            return;
        }
        const MediaRecorderCtor = windowObj.MediaRecorder;
        const mimeType = pickMimeType(MediaRecorderCtor);
        try {
            recorder = mimeType ? new MediaRecorderCtor(stream, { mimeType }) : new MediaRecorderCtor(stream);
        } catch (_error) {
            releaseStream();
            fail('录音初始化失败。');
            return;
        }
        chunks = [];
        recorder.addEventListener('dataavailable', (event) => {
            if (event?.data && event.data.size > 0) {
                chunks.push(event.data);
            }
        });
        recorder.addEventListener('stop', () => {
            clearTimeout(stopTimer);
            stopTimer = null;
            releaseStream();
            const type = recorder?.mimeType || mimeType || 'audio/webm';
            const BlobCtor = windowObj.Blob || globalThis.Blob;
            const blob = new BlobCtor(chunks, { type });
            chunks = [];
            recorder = null;
            if (disposed) {
                state = 'idle';
                return;
            }
            if (!blob.size) {
                fail('没有录到声音，请再试一次。');
                return;
            }
            transcribe(blob, type);
        });
        recorder.start();
        setState('recording', { maxMs });
        stopTimer = setTimeout(() => stop(), maxMs);
    }

    function stop() {
        if (state !== 'recording' || !recorder) return;
        try {
            recorder.stop();
        } catch (_error) {
            releaseStream();
            fail('停止录音失败。');
        }
    }

    function toggle() {
        if (state === 'idle') {
            return start();
        }
        if (state === 'recording') {
            stop();
        }
        return undefined;
    }

    function dispose() {
        disposed = true;
        clearTimeout(stopTimer);
        if (recorder && state === 'recording') {
            try {
                recorder.stop();
            } catch (_err) {
                // ignore
            }
        }
        releaseStream();
    }

    return {
        start,
        stop,
        toggle,
        dispose,
        getState: () => state,
    };
}
