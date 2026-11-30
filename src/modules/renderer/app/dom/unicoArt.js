// Unico 插画：空状态、完成提示等场景用的小插图（透明背景 WebP，light/dark 主题通用）。
// 路径相对于 src/renderer/index.html。
const UNICO_ART_BASE = '../assets/illustrations/unico/';

export const UNICO_ART_SCENES = Object.freeze(['diary', 'subject', 'notes', 'source', 'done', 'welcome', 'working', 'cards', 'trophy', 'streak', 'search', 'point', 'chat', 'settings', 'right', 'oops', 'mastered', 'lab', 'timeline', 'week', 'map', 'easel', 'newtopic', 'fixed', 'memory', 'collect', 'exam', 'focus', 'offline', 'restore', 'classmate', 'listen', 'stats', 'chest', 'sticker', 'report', 'spaces', 'celebrate', 'hello', 'think', 'today']);

export function unicoArtSrc(scene) {
    const name = UNICO_ART_SCENES.includes(scene) ? scene : 'notes';
    return `${UNICO_ART_BASE}${name}.webp`;
}

export function unicoArtHtml(scene, size = '') {
    const sizeClass = size ? ` unico-art--${size}` : '';
    return `<img class="unico-art${sizeClass}" src="${unicoArtSrc(scene)}" alt="" aria-hidden="true" draggable="false" loading="lazy" />`;
}

// 连续学习里程碑：达到其中一档时首页显示 Unico 庆祝条。
export const STREAK_MILESTONES = Object.freeze([3, 7, 14, 30, 60, 100, 200, 365]);

export function pickStreakMilestone(days) {
    const n = Math.max(0, Math.floor(Number(days) || 0));
    let reached = 0;
    for (const step of STREAK_MILESTONES) {
        if (n >= step) reached = step;
    }
    return reached;
}
