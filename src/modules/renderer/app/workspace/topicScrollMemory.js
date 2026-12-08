/**
 * Cross-Topic Scroll Position Memory (VCPChat parity for UniStudy-dsh).
 * Maintains an LRU cache of scroll positions (scrollTop + atBottom) keyed by agentId::topicId
 * so students switching between topics return to the exact paragraph they were reading.
 */

export const DEFAULT_TOPIC_SCROLL_CAPACITY = 50;
export const DEFAULT_BOTTOM_THRESHOLD_PX = 48;

export function makeTopicScrollKey(agentId = '', topicId = '') {
    const a = String(agentId || '').trim();
    const t = String(topicId || '').trim();
    if (!a || !t) return '';
    return `${a}::${t}`;
}

export function createTopicScrollMemory({
    maxEntries = DEFAULT_TOPIC_SCROLL_CAPACITY,
    bottomThresholdPx = DEFAULT_BOTTOM_THRESHOLD_PX,
} = {}) {
    const capacity = Math.max(1, Number(maxEntries) || DEFAULT_TOPIC_SCROLL_CAPACITY);
    const threshold = Math.max(0, Number(bottomThresholdPx) || DEFAULT_BOTTOM_THRESHOLD_PX);
    const cache = new Map();

    function capture(agentId, topicId, containerEl) {
        const key = makeTopicScrollKey(agentId, topicId);
        if (!key || !containerEl) return null;

        const scrollTop = Math.max(0, Number(containerEl.scrollTop || 0));
        const scrollHeight = Math.max(0, Number(containerEl.scrollHeight || 0));
        const clientHeight = Math.max(0, Number(containerEl.clientHeight || 0));
        const distanceFromBottom = Math.max(0, scrollHeight - (scrollTop + clientHeight));
        const atBottom = scrollHeight <= clientHeight + threshold || distanceFromBottom <= threshold;

        const snapshot = {
            scrollTop,
            atBottom,
            updatedAt: Date.now(),
        };

        if (cache.has(key)) {
            cache.delete(key);
        }
        cache.set(key, snapshot);

        while (cache.size > capacity) {
            const oldestKey = cache.keys().next().value;
            if (oldestKey === undefined) break;
            cache.delete(oldestKey);
        }

        return snapshot;
    }

    function get(agentId, topicId) {
        const key = makeTopicScrollKey(agentId, topicId);
        if (!key || !cache.has(key)) return null;
        const snapshot = cache.get(key);
        // Refresh LRU recency
        cache.delete(key);
        cache.set(key, snapshot);
        return { ...snapshot };
    }

    function restore(agentId, topicId, containerEl) {
        if (!containerEl) return false;
        const snapshot = get(agentId, topicId);
        if (!snapshot) return false;

        const scrollHeight = Math.max(0, Number(containerEl.scrollHeight || 0));
        const clientHeight = Math.max(0, Number(containerEl.clientHeight || 0));
        const maxTop = Math.max(0, scrollHeight - clientHeight);

        if (snapshot.atBottom) {
            containerEl.scrollTop = maxTop;
        } else {
            containerEl.scrollTop = Math.min(snapshot.scrollTop, maxTop);
        }
        return true;
    }

    function remove(agentId, topicId) {
        const key = makeTopicScrollKey(agentId, topicId);
        if (!key) return false;
        return cache.delete(key);
    }

    function clear() {
        cache.clear();
    }

    function size() {
        return cache.size;
    }

    return {
        capture,
        get,
        restore,
        remove,
        clear,
        size,
    };
}
