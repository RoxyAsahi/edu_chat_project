/**
 * One-shot (non-agent) LLM calls used by the Quest compiler and Dream review.
 *
 * DSH's llm-retry plugin only covers agent turns (it listens on
 * `agent/request-error`), so these standalone calls get the same retry shape
 * here: exponential backoff with jitter, provider Retry-After honoured up to
 * maxDelayMs, retries only on transient failures, plus a per-attempt timeout
 * so a hung endpoint can no longer stall quest compilation forever.
 */

export const COMPILER_LLM_DEFAULTS = Object.freeze({
    timeoutMs: 60000,
    maxRetries: 2,
    initialDelayMs: 800,
    maxDelayMs: 8000,
    jitterRatio: 0.2,
    temperature: 0.35,
});

const RETRYABLE_STATUS = new Set([408, 409, 425, 429, 500, 502, 503, 504]);

export function isRetryableCompilerStatus(status) {
    return RETRYABLE_STATUS.has(Number(status));
}

export function parseRetryAfterMs(value, now = Date.now()) {
    if (value === null || value === undefined || value === '') return undefined;
    const seconds = Number(value);
    if (Number.isFinite(seconds)) return seconds >= 0 ? seconds * 1000 : undefined;
    const at = Date.parse(String(value));
    if (Number.isNaN(at)) return undefined;
    return Math.max(0, at - now);
}

export function computeCompilerBackoffMs(policy, retry, random = Math.random) {
    const exponent = Math.min(retry - 1, 30);
    const exponential = Math.min(policy.initialDelayMs * 2 ** exponent, policy.maxDelayMs);
    const jitter = 1 - policy.jitterRatio + 2 * policy.jitterRatio * random();
    return Math.min(exponential * jitter, policy.maxDelayMs);
}

const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * @returns {(messages: Array, params?: object) => Promise<string|null>}
 *   Resolves to the reply text, or null when not configured / all attempts fail.
 */
export function createCompilerLlmCaller({
    readSettings,
    fetchImpl = globalThis.fetch,
    sleep = defaultSleep,
    random = Math.random,
    logger = null,
    policy: policyOverrides = {},
} = {}) {
    const policy = { ...COMPILER_LLM_DEFAULTS, ...policyOverrides };

    return async function invokeCompilerLlm(messages, params = {}) {
        if (typeof readSettings !== 'function' || typeof fetchImpl !== 'function') return null;
        const settings = await Promise.resolve().then(readSettings).catch(() => ({}));
        const endpoint = String(params.endpoint || settings?.chatEndpoint || '').trim();
        const apiKey = String(params.apiKey || settings?.chatApiKey || '').trim();
        const model = String(params.model || settings?.defaultModel || 'deepseek-chat').trim();
        if (!endpoint || !apiKey) return null;

        const body = JSON.stringify({ model, messages, temperature: policy.temperature, stream: false });
        for (let attempt = 0; attempt <= policy.maxRetries; attempt += 1) {
            let retryAfterMs;
            let reason = '';
            try {
                const res = await fetchImpl(endpoint, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
                    body,
                    signal: AbortSignal.timeout(policy.timeoutMs),
                });
                if (res.ok) {
                    const json = await res.json();
                    return json?.choices?.[0]?.message?.content || null;
                }
                if (!isRetryableCompilerStatus(res.status)) {
                    logger?.warn?.(`[DSH compiler LLM] HTTP ${res.status}, not retrying`);
                    return null;
                }
                reason = `HTTP ${res.status}`;
                retryAfterMs = parseRetryAfterMs(res.headers?.get?.('retry-after'));
            } catch (error) {
                // Network failures and timeouts are transient; anything else is not.
                const name = error?.name || '';
                if (name !== 'TimeoutError' && name !== 'AbortError' && name !== 'TypeError') {
                    logger?.warn?.(`[DSH compiler LLM] ${error?.message || error}, not retrying`);
                    return null;
                }
                reason = name === 'TypeError' ? 'network error' : 'timeout';
            }
            if (attempt === policy.maxRetries) {
                logger?.warn?.(`[DSH compiler LLM] giving up after ${attempt + 1} attempts (${reason})`);
                return null;
            }
            if (retryAfterMs !== undefined && retryAfterMs > policy.maxDelayMs) {
                logger?.warn?.(`[DSH compiler LLM] provider asked to wait ${retryAfterMs}ms, giving up`);
                return null;
            }
            const delayMs = retryAfterMs !== undefined && retryAfterMs > 0
                ? retryAfterMs
                : computeCompilerBackoffMs(policy, attempt + 1, random);
            await sleep(delayMs);
        }
        return null;
    };
}
