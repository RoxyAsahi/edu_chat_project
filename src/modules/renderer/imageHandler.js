// modules/renderer/imageHandler.js
import { fixEmoticonUrl, fixEmoticonUrlsInHtml, isLikelyEmoticonUrl } from './emoticonUrlFixer.js';
 

let imageHandlerRefs = {
    electronAPI: null,
    uiHelper: null,
    chatMessagesDiv: null,
};

export function initializeImageHandler(refs) {
    imageHandlerRefs.electronAPI = refs.electronAPI;
    imageHandlerRefs.uiHelper = refs.uiHelper;
    imageHandlerRefs.chatMessagesDiv = refs.chatMessagesDiv;
    console.log("[ImageHandler] Initialized.");
}

/**
 * 将内容设置到DOM元素，并处理其中的图片。
 * 此函数现在管理一个持久化的图片加载状态，以防止在流式渲染中重复加载和闪烁。
 * @param {HTMLElement} contentDiv - 要设置内容的DOM元素。
 * @param {string} rawHtml - 经过marked.parse()处理的原始HTML。
 * @param {string} messageId - 消息ID。
 */
export function setContentAndProcessImages(contentDiv, rawHtml, messageId) {
    // 🟢 入 DOM 前先改写表情包伪路径，避免浏览器立即发出 file:///.../表情包/... 404 请求
    contentDiv.innerHTML = typeof rawHtml === 'string'
        ? fixEmoticonUrlsInHtml(rawHtml)
        : rawHtml;
    
    // 🟢 然后对所有 <img> 添加事件监听
    const images = contentDiv.querySelectorAll('img');
    images.forEach((img, index) => {
        let src = img.src;
        
        // 修复表情包 URL（兼容浏览器对 img.src 的百分号编码）
        if (fixEmoticonUrl && isLikelyEmoticonUrl(src)) {
            const fixedSrc = fixEmoticonUrl(src);
            if (fixedSrc !== src) {
                img.src = fixedSrc;
                src = fixedSrc;
            }
        }
        
        // 添加交互事件
        img.style.cursor = 'pointer';
        img.title = `点击在新窗口预览\n右键可复制图片`;
        
        img.addEventListener('click', (e) => {
            e.stopPropagation();
            const currentTheme = document.body.classList.contains('light-theme') ? 'light' : 'dark';
            imageHandlerRefs.electronAPI.openImageViewer({
                src: src,
                title: img.alt || src.split('/').pop() || 'AI 图片',
                theme: currentTheme
            });
        });

        img.addEventListener('contextmenu', (e) => {
            e.preventDefault();
            e.stopPropagation();
            imageHandlerRefs.electronAPI.showImageContextMenu(src);
        });
    });
}