// Emotion visuals, VCPChat `<!--emo:key intensity-->` tag extraction, and text sentiment inference.

export const EMOTION_LABEL = Object.freeze({
    neutral: '平静',
    calm: '放松',
    happy: '开心',
    excited: '兴奋',
    shy: '害羞',
    affectionate: '温柔',
    curious: '好奇',
    surprised: '惊讶',
    concerned: '担心',
    sad: '难过',
    tired: '疲惫',
    angry: '生气',
});

export const EMOTION_EMOJI = Object.freeze({
    neutral: '🙂',
    calm: '😌',
    happy: '😊',
    excited: '🤩',
    shy: '😳',
    affectionate: '🥰',
    curious: '🤔',
    surprised: '😮',
    concerned: '😟',
    sad: '😢',
    tired: '😪',
    angry: '😠',
});

export const EMOTION_RING = Object.freeze({
    neutral: '#9aa4b2',
    calm: '#8fc7b8',
    happy: '#ffb648',
    excited: '#ff9f1c',
    shy: '#ff8fb1',
    affectionate: '#ff7eb6',
    curious: '#6b8cff',
    surprised: '#59d0ff',
    concerned: '#b39ddb',
    sad: '#6c8fb3',
    tired: '#a58cff',
    angry: '#ff5f57',
});

const EMOTION_FALLBACKS = Object.freeze({
    calm: ['neutral'],
    excited: ['happy', 'neutral'],
    affectionate: ['happy', 'shy', 'neutral'],
    curious: ['thinking', 'neutral'],
    surprised: ['excited', 'neutral'],
    concerned: ['sad', 'neutral'],
    thinking: ['curious', 'neutral'],
    tool: ['thinking', 'curious', 'neutral'],
    error: ['concerned', 'sad', 'neutral'],
});

const EMO_TAG_RE = /<!--\s*emo:([a-z]+)(?:\s+([0-9.]+))?\s*-->/gi;

export function extractEmotionTag(rawText = '') {
    let found = null;
    const text = String(rawText || '');
    let match;
    EMO_TAG_RE.lastIndex = 0;
    while ((match = EMO_TAG_RE.exec(text)) !== null) {
        const key = String(match[1] || '').toLowerCase();
        if (EMOTION_LABEL[key]) {
            const parsedIntensity = Number.parseFloat(match[2]);
            found = {
                emotion: key,
                intensity: Number.isFinite(parsedIntensity) ? Math.max(0.3, Math.min(1, parsedIntensity)) : 0.75,
                inferred: false,
            };
        }
    }
    return found;
}

const HEURISTIC_RULES = [
    { emotion: 'excited', re: /太棒了|恭喜|满分|全对|完美|突破|成功了|🎉|✨|🥳/i },
    { emotion: 'happy', re: /很好|不错|答对了|开心|棒棒|加油|一起学|顺利|😊|😄|👍/i },
    { emotion: 'surprised', re: /竟然|居然|没想到|原来如此|哇|😮|🤯/i },
    { emotion: 'curious', re: /为什么|思考|推导|假设|我们来分析|怎么理解|🤔|\?$|？$/i },
    { emotion: 'concerned', re: /注意|易错|小心|警告|有坑|容易混淆|先别急|⚠️/i },
    { emotion: 'tired', re: /休息|别熬夜|早点睡|辛苦了|喝口水|😪/i },
    { emotion: 'sad', re: /遗憾|可惜|抱歉|难过|😢/i },
    { emotion: 'shy', re: /不好意思|害羞|谢谢夸奖|😳/i },
];

export function inferEmotionFromText(rawText = '') {
    const tagged = extractEmotionTag(rawText);
    if (tagged) return tagged;
    const text = String(rawText || '').trim();
    if (!text) return { emotion: 'neutral', intensity: 0.6, inferred: true };
    for (const rule of HEURISTIC_RULES) {
        if (rule.re.test(text)) {
            return { emotion: rule.emotion, intensity: 0.7, inferred: true };
        }
    }
    return { emotion: 'calm', intensity: 0.6, inferred: true };
}

export function resolvePortraitUrl(portraits, { state = '', emotion = 'neutral' } = {}) {
    if (!portraits || typeof portraits !== 'object') return null;
    if (state && portraits[state]) return portraits[state];
    if (state && EMOTION_FALLBACKS[state]) {
        for (const candidate of EMOTION_FALLBACKS[state]) {
            if (portraits[candidate]) return portraits[candidate];
        }
    }
    if (emotion && portraits[emotion]) return portraits[emotion];
    if (emotion && EMOTION_FALLBACKS[emotion]) {
        for (const candidate of EMOTION_FALLBACKS[emotion]) {
            if (portraits[candidate]) return portraits[candidate];
        }
    }
    return portraits.neutral || Object.values(portraits)[0] || null;
}
