/**
 * DeepSeek Harness (dsh) Pure Trigger, Mention Grammar, Menu Reducer & Token Formatters
 * Ported directly from:
 *  - @deepseek-ai/dsh-file-reference/src/grammar.ts
 *  - @deepseek-ai/dsh-client-ui-input-trigger/src/core/detect.ts
 *  - @deepseek-ai/dsh-client-ui-input-trigger/src/core/menu.ts
 *  - @deepseek-ai/dsh-client-ui-user-questions/src/client/QuestionComposer.tsx
 *  - @deepseek-ai/dsh-client-ui-conversation/src/client/skeleton/ContextMeter.tsx
 *
 * Zero framework / DOM / Cordis dependencies — 100% unit-testable in Node & Browser.
 */

const WORD_CHAR = /[\p{L}\p{N}_]/u;
const WHITESPACE = /\s/u;

/**
 * Extract an active `@token` or `@"quoted token` ending at the caret.
 * Mirrors `@deepseek-ai/dsh-file-reference/grammar#activeAtToken`.
 */
export function activeAtToken(text, caret) {
    const safeText = String(text || '');
    const safeCaret = Math.max(0, Math.min(Number(caret) || 0, safeText.length));
    const beforeCursor = safeText.slice(0, safeCaret);

    const quoted = /(?:^|\s)(@"([^"]*))$/u.exec(beforeCursor);
    if (quoted?.[1] !== undefined && quoted[2] !== undefined) {
        return { prefix: quoted[1], query: quoted[2], quoted: true };
    }

    const plain = /(?:^|\s)(@([^\s]*))$/u.exec(beforeCursor);
    if (plain?.[1] === undefined || plain[2] === undefined) {
        return undefined;
    }
    return { prefix: plain[1], query: plain[2], quoted: false };
}

/**
 * Format a selected mention label back into the composer using DSH quoted grammar when needed.
 */
export function formatMentionToken(label, preserveQuote = false) {
    const clean = String(label || '').replace(/[\u0000-\u001f\u007f-\u009f"]/g, '').trim();
    if (!clean) return '';
    const needsQuotes = Boolean(preserveQuote) || /\s/u.test(clean);
    return needsQuotes ? `@"${clean}"` : `@${clean}`;
}

/**
 * Word-boundary check with URL scheme carve-outs (`https://`, `//`).
 * Mirrors `@deepseek-ai/dsh-client-ui-input-trigger/core/detect#boundaryOk`.
 */
function boundaryOk(draft, index, char) {
    if (index === 0) return true;
    const prev = draft.charAt(index - 1);
    if (WHITESPACE.test(prev)) return true;
    if (WORD_CHAR.test(prev)) return false;
    if (char === '/') {
        if (prev === '/') return false;
        if (prev === ':' && index >= 2 && !WHITESPACE.test(draft.charAt(index - 2))) return false;
    }
    return true;
}

/**
 * Detect a live `/` or `@` input trigger at the caret.
 * Mirrors `@deepseek-ai/dsh-client-ui-input-trigger/core/detect#detectTrigger`.
 */
export function detectTrigger(draft, caret, guard = { tier: 'plain' }) {
    if (guard?.tier === 'frozen') return null;
    const safeDraft = String(draft || '');
    const safeCaret = Math.max(0, Math.min(Number(caret) || 0, safeDraft.length));

    const at = activeAtToken(safeDraft, safeCaret);
    if (at !== undefined) {
        const start = safeCaret - at.prefix.length;
        return {
            trigger: '@',
            query: at.query,
            quoted: at.quoted,
            position: safeDraft.search(/\S/) === start ? 'leading' : 'inline',
            span: { start, end: safeCaret },
        };
    }

    for (let i = safeCaret - 1; i >= 0; i -= 1) {
        const ch = safeDraft.charAt(i);
        if (WHITESPACE.test(ch)) return null;
        if (ch !== '/') continue;
        if (guard?.tier === 'claimed') continue;
        if (!boundaryOk(safeDraft, i, ch)) continue;
        return {
            trigger: '/',
            query: safeDraft.slice(i + 1, safeCaret),
            quoted: false,
            position: safeDraft.search(/\S/) === i ? 'leading' : 'inline',
            span: { start: i, end: safeCaret },
        };
    }

    return null;
}

/** Closed menu rest state (mirrors DSH `MENU_CLOSED`). */
export const MENU_CLOSED = Object.freeze({
    open: false,
    hit: null,
    generation: 0,
    groups: [],
    highlight: null,
});

export function seedGroups(state, sources) {
    return {
        ...state,
        groups: (Array.isArray(sources) ? sources : []).map((source) => ({
            source: source.name,
            title: source.title || source.name,
            showGroupTitle: source.showGroupTitle !== false,
            status: 'pending',
            items: [],
        })),
        highlight: null,
    };
}

function closedState(state) {
    return state.open || state.hit !== null || state.groups.length > 0 || state.highlight !== null
        ? { open: false, hit: null, generation: state.generation, groups: [], highlight: null }
        : state;
}

function firstHighlight(groups) {
    for (const g of groups) {
        if (g.status === 'ready' && g.items.length > 0) {
            return { source: g.source, index: 0 };
        }
    }
    return null;
}

function validHighlight(highlight, groups) {
    if (!highlight) return null;
    const g = groups.find((x) => x.source === highlight.source);
    return g && g.status === 'ready' && highlight.index >= 0 && highlight.index < g.items.length
        ? highlight
        : null;
}

function flattenPositions(groups) {
    const out = [];
    for (const g of groups) {
        if (g.status !== 'ready') continue;
        for (let i = 0; i < g.items.length; i += 1) {
            out.push({ source: g.source, index: i });
        }
    }
    return out;
}

function allReadyEmpty(groups) {
    return groups.every((g) => g.status === 'ready' && g.items.length === 0);
}

/**
 * Pure generation-gated menu state reducer.
 * Mirrors `@deepseek-ai/dsh-client-ui-input-trigger/core/menu#menuReduce`.
 */
export function menuReduce(state, ev) {
    switch (ev?.type) {
    case 'hit': {
        if (ev.hit === null) return closedState(state);
        return {
            open: true,
            hit: ev.hit,
            generation: state.generation + 1,
            groups: state.groups.map((g) => ({ ...g, status: 'pending' })),
            highlight: state.highlight,
        };
    }
    case 'source-settled': {
        if (!state.open || ev.generation !== state.generation) return state;
        const idx = state.groups.findIndex((g) => g.source === ev.source);
        if (idx < 0) return state;
        const items = Array.isArray(ev.items) ? ev.items : [];
        const groups = state.groups.map((g, i) => (i === idx ? { ...g, status: 'ready', items } : g));
        if (allReadyEmpty(groups)) return closedState(state);
        const highlight = validHighlight(state.highlight, groups) ?? firstHighlight(groups);
        return { ...state, groups, highlight };
    }
    case 'source-failed': {
        if (!state.open || ev.generation !== state.generation) return state;
        if (!state.groups.some((g) => g.source === ev.source)) return state;
        const groups = state.groups.filter((g) => g.source !== ev.source);
        if (groups.length === 0 || allReadyEmpty(groups)) return closedState(state);
        const highlight = validHighlight(state.highlight, groups) ?? firstHighlight(groups);
        return { ...state, groups, highlight };
    }
    case 'move': {
        if (!state.open) return state;
        const pos = flattenPositions(state.groups);
        if (pos.length === 0) return state;
        const hl = state.highlight;
        const at = hl ? pos.findIndex((p) => p.source === hl.source && p.index === hl.index) : -1;
        const next = pos[at < 0
            ? (ev.dir === 1 ? 0 : pos.length - 1)
            : (at + ev.dir + pos.length) % pos.length];
        if (!next) return state;
        if (hl && next.source === hl.source && next.index === hl.index) return state;
        return { ...state, highlight: next };
    }
    case 'hover': {
        if (!state.open) return state;
        const target = validHighlight({ source: ev.source, index: ev.index }, state.groups);
        if (!target) return state;
        const hl = state.highlight;
        if (hl && hl.source === target.source && hl.index === target.index) return state;
        return { ...state, highlight: target };
    }
    case 'close':
        return closedState(state);
    default:
        return state;
    }
}

/**
 * Split conventional `(Recommended)` / `（推荐）` suffix from question option labels.
 * Mirrors `@deepseek-ai/dsh-client-ui-user-questions#parseRecommendedLabel`.
 */
export function parseRecommendedLabel(label) {
    const raw = String(label || '');
    const suffix = /\s*(?:\((?:recommended|推荐)\)|（(?:recommended|推荐)）)\s*$/i;
    return suffix.test(raw)
        ? { label: raw.replace(suffix, '').trim(), recommended: true }
        : { label: raw, recommended: false };
}

/**
 * Compact token count formatter matching DSH ContextMeter (`450`, `12.4K`, `1.2M`).
 */
export function formatCompactTokens(value) {
    const num = Math.max(0, Number(value) || 0);
    const scaled = (candidate) => (candidate >= 100
        ? String(Math.round(candidate))
        : String(Math.round(candidate * 10) / 10));
    if (num < 1000) return String(Math.round(num));
    if (num < 1_000_000) return `${scaled(num / 1000)}K`;
    return `${scaled(num / 1_000_000)}M`;
}
