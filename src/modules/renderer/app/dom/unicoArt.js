// Unico 插画：空状态、完成提示等场景用的小插图（透明背景 WebP，light/dark 主题通用）。
// 路径相对于 src/renderer/index.html。
const UNICO_ART_BASE = '../assets/illustrations/unico/';

export const UNICO_ART_SCENES = Object.freeze(['diary', 'subject', 'notes', 'source', 'done', 'welcome', 'working', 'cards']);

export function unicoArtSrc(scene) {
    const name = UNICO_ART_SCENES.includes(scene) ? scene : 'notes';
    return `${UNICO_ART_BASE}${name}.webp`;
}

export function unicoArtHtml(scene, size = '') {
    const sizeClass = size ? ` unico-art--${size}` : '';
    return `<img class="unico-art${sizeClass}" src="${unicoArtSrc(scene)}" alt="" aria-hidden="true" draggable="false" loading="lazy" />`;
}
