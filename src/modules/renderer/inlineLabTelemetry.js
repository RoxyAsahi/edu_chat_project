/**
 * Bridges AI-generated HTML labs (chat "播放" previews) to DSH lab telemetry.
 *
 * Inside the preview iframe the lab calls `window.UniStudyLab.report({...})`.
 * The bridge script posts `{ type: 'unistudy-lab-telemetry', frameId, state }`
 * to the parent; contentProcessor checks frameId + source, sanitizes the state
 * here, and dispatches INLINE_LAB_TELEMETRY_EVENT on the document. renderer.js
 * throttles that into chatAPI.dshRecordLabTelemetry (existing DSH path).
 */

export const INLINE_LAB_TELEMETRY_MESSAGE = 'unistudy-lab-telemetry';
export const INLINE_LAB_TELEMETRY_EVENT = 'unistudy:inline-lab-telemetry';

const MAX_KEYS = 16;
const MAX_STRING = 80;
const KEY_PATTERN = /^[A-Za-z_][A-Za-z0-9_]{0,39}$/;

function cleanLabKind(value) {
    const s = typeof value === 'string' ? value.trim().toLowerCase() : '';
    const safe = s.replace(/[^a-z0-9_-]/g, '_').slice(0, 40);
    return safe || 'inline_lab';
}

/**
 * Keeps a flat, small snapshot of primitives so a lab cannot flood the
 * learner record or the agent context.
 * @returns {{ labKind: string, [key: string]: string|number|boolean } | null}
 */
export function sanitizeLabTelemetryState(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const out = { labKind: cleanLabKind(raw.labKind) };
    let kept = 0;
    for (const [key, value] of Object.entries(raw)) {
        if (key === 'labKind' || !KEY_PATTERN.test(key)) continue;
        if (kept >= MAX_KEYS) break;
        if (typeof value === 'number') {
            if (!Number.isFinite(value)) continue;
            out[key] = Math.round(value * 10000) / 10000;
        } else if (typeof value === 'boolean') {
            out[key] = value;
        } else if (typeof value === 'string') {
            const s = value.trim().slice(0, MAX_STRING);
            if (!s) continue;
            out[key] = s;
        } else {
            continue;
        }
        kept += 1;
    }
    return kept > 0 ? out : null;
}

/** Script snippet injected into the HTML preview document. */
export function buildLabBridgeScript() {
    return `
                window.UniStudyLab = Object.freeze({
                    report(state) {
                        if (!state || typeof state !== 'object') return;
                        try {
                            window.parent.postMessage({
                                type: ${JSON.stringify(INLINE_LAB_TELEMETRY_MESSAGE)},
                                frameId,
                                state: JSON.parse(JSON.stringify(state))
                            }, '*');
                        } catch (_err) { /* non-serializable state is ignored */ }
                    }
                });`;
}

/**
 * Trailing-edge throttle with de-duplication: rapid slider drags collapse to
 * the latest snapshot, and identical snapshots are sent once.
 */
export function createLabTelemetryThrottle({ send, delayMs = 1500, setTimer = setTimeout, clearTimer = clearTimeout } = {}) {
    let timer = null;
    let pending = null;
    const lastSent = new Map();

    const flush = () => {
        timer = null;
        if (!pending) return;
        const { key, payload, signature } = pending;
        pending = null;
        if (lastSent.get(key) === signature) return;
        lastSent.set(key, signature);
        send(payload);
    };

    return {
        push(key, payload) {
            pending = { key, payload, signature: JSON.stringify(payload?.state ?? payload) };
            if (timer) clearTimer(timer);
            timer = setTimer(flush, delayMs);
        },
        flush() {
            if (timer) clearTimer(timer);
            flush();
        },
    };
}
