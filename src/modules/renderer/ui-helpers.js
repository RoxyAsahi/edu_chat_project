// modules/ui-helpers.js
(function() {
    'use strict';

    // --- State for helper functions ---
    let croppedAgentAvatarFile = null;
    let croppedUserAvatarFile = null;
    let activeAvatarCropperCleanup = null;

    const uiHelperFunctions = {};
    const filePreviewIconMarkup = `
<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z"></path>
    <path d="M14 2v5a1 1 0 0 0 1 1h5"></path>
</svg>`;
    const audioFilePreviewIconMarkup = `
<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M4 6.835V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.706.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2h-.343"></path>
    <path d="M14 2v5a1 1 0 0 0 1 1h5"></path>
    <path d="M2 19a2 2 0 0 1 4 0v1a2 2 0 0 1-4 0v-4a6 6 0 0 1 12 0v4a2 2 0 0 1-4 0v-1a2 2 0 0 1 4 0"></path>
</svg>`;
    const videoFilePreviewIconMarkup = `
<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <rect width="18" height="18" x="3" y="3" rx="2"></rect>
    <path d="M7 3v18"></path>
    <path d="M3 7.5h4"></path>
    <path d="M3 12h18"></path>
    <path d="M3 16.5h4"></path>
    <path d="M17 3v18"></path>
    <path d="M17 7.5h4"></path>
    <path d="M17 16.5h4"></path>
</svg>`;
    const textFilePreviewIconMarkup = `
<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z"></path>
    <path d="M14 2v5a1 1 0 0 0 1 1h5"></path>
    <path d="M10 9H8"></path>
    <path d="M16 13H8"></path>
    <path d="M16 17H8"></path>
</svg>`;
    const pdfFilePreviewIconMarkup = `
<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z"></path>
    <path d="M14 2v5a1 1 0 0 0 1 1h5"></path>
    <path d="M8 17v-4h2a1.5 1.5 0 0 1 0 3H8"></path>
    <path d="M13 17v-4h1.5a2 2 0 0 1 0 4H13"></path>
    <path d="M18 13h-2v4"></path>
</svg>`;
    const documentFilePreviewIconMarkup = `
<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z"></path>
    <path d="M14 2v5a1 1 0 0 0 1 1h5"></path>
    <path d="M8 11h8"></path>
    <path d="M8 15h8"></path>
    <path d="M8 19h5"></path>
</svg>`;
    const spreadsheetFilePreviewIconMarkup = `
<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z"></path>
    <path d="M14 2v5a1 1 0 0 0 1 1h5"></path>
    <rect x="8" y="11" width="8" height="8" rx="1"></rect>
    <path d="M12 11v8"></path>
    <path d="M8 15h8"></path>
</svg>`;
    const presentationFilePreviewIconMarkup = `
<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z"></path>
    <path d="M14 2v5a1 1 0 0 0 1 1h5"></path>
    <rect x="8" y="11" width="8" height="5" rx="1"></rect>
    <path d="M12 16v3"></path>
    <path d="M10 19h4"></path>
</svg>`;
    const archiveFilePreviewIconMarkup = `
<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z"></path>
    <path d="M14 2v5a1 1 0 0 0 1 1h5"></path>
    <path d="M12 10v2"></path>
    <path d="M12 14v2"></path>
    <path d="M12 18v1"></path>
    <rect x="10" y="9" width="4" height="2" rx="0.5"></rect>
    <rect x="10" y="13" width="4" height="2" rx="0.5"></rect>
    <path d="M10 17h4"></path>
</svg>`;
    const TEXT_FILE_EXTENSIONS = new Set([
        'txt', 'md', 'markdown', 'rtf', 'odt', 'csv', 'log', 'json', 'xml', 'yml', 'yaml',
        'html', 'css', 'js', 'ts', 'py', 'rs', 'java', 'c', 'cpp', 'h', 'hpp', 'go', 'php',
        'sh', 'bat', 'ps1', 'sql', 'vue', 'tsx', 'jsx'
    ]);
    const DOCUMENT_FILE_EXTENSIONS = new Set(['doc', 'docx']);
    const SPREADSHEET_FILE_EXTENSIONS = new Set(['xls', 'xlsx', 'ods']);
    const PRESENTATION_FILE_EXTENSIONS = new Set(['ppt', 'pptx', 'odp']);
    const ARCHIVE_FILE_EXTENSIONS = new Set(['zip', 'rar', '7z', 'tar', 'gz', 'bz2', 'xz']);
    const TEXT_MIME_TYPES = new Set([
        'application/json',
        'application/xml',
        'application/javascript',
        'application/x-javascript',
        'application/sql',
        'application/x-sh',
        'application/x-httpd-php',
        'text/markdown',
        'text/x-python',
        'text/x-java-source',
        'text/x-c',
        'text/x-c++src',
        'text/x-typescript'
    ]);
    const DOCUMENT_MIME_TYPES = new Set([
        'application/msword',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    ]);
    const SPREADSHEET_MIME_TYPES = new Set([
        'application/vnd.ms-excel',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'application/vnd.oasis.opendocument.spreadsheet'
    ]);
    const PRESENTATION_MIME_TYPES = new Set([
        'application/vnd.ms-powerpoint',
        'application/vnd.openxmlformats-officedocument.presentationml.presentation',
        'application/vnd.oasis.opendocument.presentation'
    ]);
    const ARCHIVE_MIME_TYPES = new Set([
        'application/zip',
        'application/x-zip-compressed',
        'application/x-rar-compressed',
        'application/x-7z-compressed',
        'application/gzip',
        'application/x-tar',
        'application/x-bzip2',
        'application/x-xz',
        'application/vnd.rar'
    ]);

    function getFileExtension(fileName) {
        if (!fileName || typeof fileName !== 'string') return '';
        const trimmedName = fileName.trim().toLowerCase();
        const lastDotIndex = trimmedName.lastIndexOf('.');
        if (lastDotIndex === -1 || lastDotIndex === trimmedName.length - 1) return '';
        return trimmedName.substring(lastDotIndex + 1);
    }

    uiHelperFunctions.resolveAttachmentFileVisual = function(fileName = '', fileType = '') {
        const normalizedType = typeof fileType === 'string' ? fileType.toLowerCase() : '';
        const extension = getFileExtension(fileName);

        if (normalizedType.startsWith('audio/')) {
            return { kind: 'audio', iconMarkup: audioFilePreviewIconMarkup };
        }
        if (normalizedType.startsWith('video/')) {
            return { kind: 'video', iconMarkup: videoFilePreviewIconMarkup };
        }
        if (normalizedType.includes('pdf') || extension === 'pdf') {
            return { kind: 'pdf', iconMarkup: pdfFilePreviewIconMarkup };
        }
        if (DOCUMENT_MIME_TYPES.has(normalizedType) || DOCUMENT_FILE_EXTENSIONS.has(extension)) {
            return { kind: 'document', iconMarkup: documentFilePreviewIconMarkup };
        }
        if (SPREADSHEET_MIME_TYPES.has(normalizedType) || SPREADSHEET_FILE_EXTENSIONS.has(extension)) {
            return { kind: 'spreadsheet', iconMarkup: spreadsheetFilePreviewIconMarkup };
        }
        if (PRESENTATION_MIME_TYPES.has(normalizedType) || PRESENTATION_FILE_EXTENSIONS.has(extension)) {
            return { kind: 'presentation', iconMarkup: presentationFilePreviewIconMarkup };
        }
        if (ARCHIVE_MIME_TYPES.has(normalizedType) || ARCHIVE_FILE_EXTENSIONS.has(extension)) {
            return { kind: 'archive', iconMarkup: archiveFilePreviewIconMarkup };
        }
        if (normalizedType.startsWith('text/') || TEXT_MIME_TYPES.has(normalizedType) || normalizedType === 'application/rtf' || normalizedType === 'application/vnd.oasis.opendocument.text' || TEXT_FILE_EXTENSIONS.has(extension)) {
            return { kind: 'text', iconMarkup: textFilePreviewIconMarkup };
        }
        return { kind: 'file', iconMarkup: filePreviewIconMarkup };
    };

    /**
     * 从字符串中解析正则表达式（支持 /pattern/flags 格式）
     * @param {string} input - 正则表达式字符串，如 "/test/gi" 或普通字符串 "test"
     * @returns {RegExp|null} - 返回RegExp对象，如果解析失败则返回null
     */
    uiHelperFunctions.regexFromString = function(input) {
        if (!input || typeof input !== 'string') {
            return null;
        }
        
        // 终极修复：废除使用正则表达式解析正则表达式的脆弱方法。
        // 改为使用明确的、手动字符串分割，这能从根本上避免转义地狱。
        if (input.length < 2 || !input.startsWith('/') || input.lastIndexOf('/') === 0) {
            console.error(`[regexFromString] 无效的格式: "${input}"。规则必须采用 /pattern/flags 的格式。`);
            return null;
        }

        try {
            const lastSlashIndex = input.lastIndexOf('/');
            const pattern = input.substring(1, lastSlashIndex);
            const flags = input.substring(lastSlashIndex + 1);
            
            // 这是最稳定、最可靠的创建方式
            return new RegExp(pattern, flags);
            
        } catch (e) {
            console.error(`[regexFromString] 解析正则表达式 "${input}" 失败:`, e);
            return null;
        }
    };

    /**
     * Scrolls the chat messages div to the bottom.
     */
    uiHelperFunctions.scrollToBottom = function(options = {}) {
        const chatMessagesDiv = document.getElementById('chatMessages');
        const parentContainer = document.querySelector('.chat-messages-container');
        if (!chatMessagesDiv || !parentContainer) return;

        const force = options === true || options?.force === true;

        // 🟢 核心修复：使用真正的滚动容器（parentContainer）进行判断
        // 之前的逻辑错误地使用了 chatMessagesDiv，而它通常没有滚动条，导致判断永远为 true
        const scrollThreshold = 50; // 像素容差
        const isScrolledToBottom = parentContainer.scrollHeight - parentContainer.clientHeight <= parentContainer.scrollTop + scrollThreshold;

        // 只有当用户已经位于底部时，才执行自动滚动。
        if (force || isScrolledToBottom) {
            // 使用 requestAnimationFrame 来确保滚动操作在下一次浏览器重绘前执行。
            requestAnimationFrame(() => {
                if (document.body.contains(parentContainer)) {
                    parentContainer.scrollTop = parentContainer.scrollHeight;
                    // 同时同步内部 div 的位置（如果它也有滚动条的话）
                    chatMessagesDiv.scrollTop = chatMessagesDiv.scrollHeight;
                }
            });
        }
    };

    /**
     * Automatically resizes a textarea to fit its content.
     * @param {HTMLTextAreaElement} textarea The textarea element.
     */
    uiHelperFunctions.autoResizeTextarea = function(textarea) {
        if (!textarea) return;
        textarea.style.height = 'auto';
        textarea.style.height = textarea.scrollHeight + 'px';
    };

    /**
     * Opens a modal dialog by its ID.
     * @param {string} modalId The ID of the modal element.
     */
    uiHelperFunctions.openModal = function(modalId) {
        let modalElement = document.getElementById(modalId);
        
        // 如果元素不存在，尝试从模板加载
        if (!modalElement) {
            const template = document.getElementById(modalId + 'Template');
            if (template) {
                const container = document.getElementById('modal-container');
                if (container) {
                    const clone = template.content.cloneNode(true);
                    container.appendChild(clone);
                    modalElement = document.getElementById(modalId);
                    console.log(`[UI Helper] Modal "${modalId}" instantiated from template.`);
                    
                    // 🟢 关键：触发一个自定义事件，通知其他模块该模态框已就绪
                    // 这样可以延迟绑定事件监听器
                    document.dispatchEvent(new CustomEvent('modal-ready', { detail: { modalId } }));
                }
            }
        }

        if (modalElement) {
            modalElement.classList.add('active');
            // 确保新打开的模态框获得焦点
            modalElement.focus();
        } else {
            console.warn(`[UI Helper] Modal "${modalId}" not found and no template available.`);
        }
    };

    /**
     * Closes a modal dialog by its ID.
     * @param {string} modalId The ID of the modal element.
     */
    uiHelperFunctions.closeModal = function(modalId) {
        const modalElement = document.getElementById(modalId);
        if (modalElement) modalElement.classList.remove('active');
    };

    /**
     * Sanitizes raw error / HTML / Cloudflare dumps before displaying in toast notifications.
     * @param {string} rawMessage
     * @returns {string}
     */
    uiHelperFunctions.sanitizeToastMessage = function(rawMessage) {
        const raw = typeof rawMessage === 'string' ? rawMessage : String(rawMessage ?? '');
        const trimmed = raw.trim();
        if (!trimmed) return '';

        // Detect raw HTML error pages (Cloudflare 530 / 502 / Nginx etc.)
        if (/<(?:!doctype|html|head|body|title|div|style|script)\b/i.test(trimmed)) {
            const statusMatch = trimmed.match(/\bHTTP\s+(\d{3})\b/i);
            const cfCodeMatch = trimmed.match(/Error\s+(\d{3,4})/i);
            const titleMatch = trimmed.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
            const prefixMatch = trimmed.match(/^([^<]{1,48}?)(?:HTTP\s+\d{3}|<)/i);
            const prefix = prefixMatch ? prefixMatch[1].replace(/[:：\s]+$/, '').trim() : '';
            console.warn('[UI Helper] Sanitized HTML error toast:', trimmed.slice(0, 400));

            if (/1033|Argo Tunnel/i.test(trimmed) || statusMatch?.[1] === '530') {
                return `${prefix ? `${prefix}：` : ''}模型中转服务暂时不可达（HTTP 530${cfCodeMatch ? ` · Error ${cfCodeMatch[1]}` : ''}），请在设置中检查接口或切换模型。`;
            }
            const titleText = titleMatch ? titleMatch[1].replace(/\s+/g, ' ').trim() : '';
            if (statusMatch) {
                return `${prefix ? `${prefix}：` : ''}服务请求失败（HTTP ${statusMatch[1]}${titleText ? ` · ${titleText.slice(0, 56)}` : ''}），请稍后重试。`;
            }
            const stripped = trimmed
                .replace(/<style[\s\S]*?<\/style>/gi, ' ')
                .replace(/<script[\s\S]*?<\/script>/gi, ' ')
                .replace(/<[^>]+>/g, ' ')
                .replace(/\s+/g, ' ')
                .trim();
            return stripped.length > 160 ? `${stripped.slice(0, 159)}…` : (stripped || '请求失败，请检查网络连接与模型设置。');
        }

        const collapsed = trimmed.replace(/\s+/g, ' ');
        if (collapsed.length > 180) {
            console.warn('[UI Helper] Truncated long toast notification:', trimmed.slice(0, 400));
            return `${collapsed.slice(0, 179)}…`;
        }
        return collapsed;
    };

    /**
     * Shows a toast notification.
     * @param {string} message The message to display.
     * @param {number} [duration=3000] The duration in milliseconds.
     */
    uiHelperFunctions.showToastNotification = function(message, type = 'info', duration = 3000) {
        const cleanMessage = uiHelperFunctions.sanitizeToastMessage(message);
        if (!cleanMessage) return;
        const container = document.getElementById('floating-toast-notifications-container');
        if (!container) {
            console.warn('Toast notification container not found:', cleanMessage);
            return;
        }

        // Smart deduplication: replace identical or rapid same-category status toasts instead of stacking clutter
        const existingToasts = Array.from(container.querySelectorAll('.floating-toast-notification:not(.exiting)'));
        const prefixKey = cleanMessage.slice(0, 7);
        const dup = existingToasts.find((node) => {
            const text = String(node.textContent || '');
            return text === cleanMessage || (prefixKey.length >= 6 && text.startsWith(prefixKey));
        });
        if (dup) {
            dup.remove();
        } else if (existingToasts.length >= 2) {
            existingToasts[0]?.remove();
        }

        const toast = document.createElement('div');
        toast.className = `floating-toast-notification ${type}`; // e.g., 'info', 'success', 'error', 'warning'
        toast.setAttribute('role', type === 'error' ? 'alert' : 'status');
        toast.textContent = cleanMessage;
        if (cleanMessage.endsWith('…')) {
            toast.title = cleanMessage;
        }

        container.appendChild(toast);

        // Animate in
        requestAnimationFrame(() => {
            toast.classList.add('visible');
        });

        const removeToast = () => {
            if (!toast.parentNode) return; // Already removed
            toast.classList.remove('visible');
            toast.classList.add('exiting');
            
            const onTransitionEnd = (event) => {
                if (event.propertyName === 'transform' && toast.parentNode) {
                    toast.parentNode.removeChild(toast);
                    toast.removeEventListener('transitionend', onTransitionEnd);
                }
            };
            toast.addEventListener('transitionend', onTransitionEnd);

            // Fallback removal
            setTimeout(() => {
                if (toast.parentNode) {
                    toast.parentNode.removeChild(toast);
                }
            }, 500); // Should match animation duration
        };

        // Set timer to animate out and remove
        const removalTimeout = setTimeout(removeToast, duration);

        // Add click listener to remove early
        toast.addEventListener('click', () => {
            clearTimeout(removalTimeout); // Cancel the scheduled removal
            removeToast();
        });
    };

    /**
     * Shows temporary feedback on a button after an action.
     * @param {HTMLButtonElement} buttonElement The button element.
     * @param {boolean} success Whether the action was successful.
     * @param {string} tempText The temporary text to show.
     * @param {string} originalText The original text of the button.
     */
    uiHelperFunctions.showSaveFeedback = function(buttonElement, success, tempText, originalText) {
        if (!buttonElement) return;
        buttonElement.textContent = tempText;
        buttonElement.disabled = true;
        if (!success) buttonElement.classList.add('error-feedback');

        setTimeout(() => {
            buttonElement.textContent = originalText;
            buttonElement.disabled = false;
            if (!success) buttonElement.classList.remove('error-feedback');
        }, success ? 2000 : 3000);
    };

    /**
     * Lite keeps topic actions inline on each topic item, so the old topic context menu is intentionally disabled.
     */
    uiHelperFunctions.showTopicContextMenu = function() {
        console.info('[UI Helper] Topic context menu is disabled in Lite.');
    };

    /**
     * Opens an avatar cropping modal.
     * @param {File} file The image file to crop.
     * @param {function(File): void} onCropConfirmedCallback Callback with the cropped file.
     * @param {string} [cropType='agent'] The type of avatar ('agent', 'group', 'user').
     */
    uiHelperFunctions.openAvatarCropper = async function(file, onCropConfirmedCallback, cropType = 'agent') {
        if (typeof activeAvatarCropperCleanup === 'function') {
            activeAvatarCropperCleanup({ closeModal: false });
        }

        // 🟢 修复：先调用 openModal 确保从模板实例化 DOM 元素
        uiHelperFunctions.openModal('avatarCropperModal');

        const cropperContainer = document.getElementById('avatarCropperContainer');
        const canvas = document.getElementById('avatarCanvas');
        const confirmCropBtn = document.getElementById('confirmCropBtn');
        const cancelCropBtn = document.getElementById('cancelCropBtn');
        const cropCircleSVG = document.getElementById('cropCircle');
        const cropCircleBorderSVG = document.getElementById('cropCircleBorder');

        if (!cropperContainer || !canvas || !confirmCropBtn || !cancelCropBtn || !cropCircleSVG || !cropCircleBorderSVG) {
            console.error("Avatar cropper elements not found even after modal open!");
            return;
        }
        
        const ctx = canvas.getContext('2d');
        canvas.style.display = 'block';
        cropperContainer.style.cursor = 'grab';

        let img = new Image();
        let currentEventListeners = {};
        let objectUrl = null;
        let cleanupDone = false;

        const removeListener = (target, eventName, handler) => {
            if (target && typeof handler === 'function') {
                target.removeEventListener(eventName, handler);
            }
        };

        const revokeObjectUrl = () => {
            if (!objectUrl) return;
            URL.revokeObjectURL(objectUrl);
            objectUrl = null;
        };

        function cleanupAndClose(options = {}) {
            if (cleanupDone) return;
            cleanupDone = true;

            removeListener(cropperContainer, 'mousedown', currentEventListeners.onMouseDown);
            removeListener(document, 'mousemove', currentEventListeners.onMouseMove);
            removeListener(document, 'mouseup', currentEventListeners.onMouseUpOrLeave);
            removeListener(cropperContainer, 'mouseleave', currentEventListeners.onMouseUpOrLeave);
            removeListener(cropperContainer, 'wheel', currentEventListeners.onWheel);
            removeListener(confirmCropBtn, 'click', currentEventListeners.onConfirmCrop);
            removeListener(cancelCropBtn, 'click', currentEventListeners.onCancelCrop);

            img.onload = null;
            img.onerror = null;
            img.src = '';
            revokeObjectUrl();
            currentEventListeners = {};

            if (activeAvatarCropperCleanup === cleanupAndClose) {
                activeAvatarCropperCleanup = null;
            }

            if (options.closeModal !== false) {
                uiHelperFunctions.closeModal('avatarCropperModal');
            }
        }

        activeAvatarCropperCleanup = cleanupAndClose;

        img.onload = () => {
            if (cleanupDone) return;
            canvas.width = 360;
            canvas.height = 360;
            ctx.clearRect(0, 0, canvas.width, canvas.height);
            ctx.fillStyle = 'rgba(255, 255, 255, 0)';
            ctx.fillRect(0, 0, canvas.width, canvas.height);

            let scale = Math.min(canvas.width / img.width, canvas.height / img.height);
            let scaledWidth = img.width * scale;
            let scaledHeight = img.height * scale;
            let offsetX = (canvas.width - scaledWidth) / 2;
            let offsetY = (canvas.height - scaledHeight) / 2;
            ctx.drawImage(img, offsetX, offsetY, scaledWidth, scaledHeight);
            revokeObjectUrl();

            let circle = { x: canvas.width / 2, y: canvas.height / 2, r: Math.min(canvas.width / 2, canvas.height / 2, 100) };
            updateCircleSVG();

            let isDragging = false;
            let dragStartX, dragStartY, circleStartX, circleStartY;

            function updateCircleSVG() {
                cropCircleSVG.setAttribute('cx', circle.x);
                cropCircleSVG.setAttribute('cy', circle.y);
                cropCircleSVG.setAttribute('r', circle.r);
                cropCircleBorderSVG.setAttribute('cx', circle.x);
                cropCircleBorderSVG.setAttribute('cy', circle.y);
                cropCircleBorderSVG.setAttribute('r', circle.r);
            }

            currentEventListeners.onMouseDown = (e) => {
                const rect = cropperContainer.getBoundingClientRect();
                const mouseX = e.clientX - rect.left;
                const mouseY = e.clientY - rect.top;
                if (Math.sqrt((mouseX - circle.x)**2 + (mouseY - circle.y)**2) < circle.r + 10) {
                    isDragging = true;
                    dragStartX = mouseX;
                    dragStartY = mouseY;
                    circleStartX = circle.x;
                    circleStartY = circle.y;
                    cropperContainer.style.cursor = 'grabbing';
                }
            };

            currentEventListeners.onMouseMove = (e) => {
                if (!isDragging) return;
                const rect = cropperContainer.getBoundingClientRect();
                const mouseX = e.clientX - rect.left;
                const mouseY = e.clientY - rect.top;
                circle.x = circleStartX + (mouseX - dragStartX);
                circle.y = circleStartY + (mouseY - dragStartY);
                circle.x = Math.max(circle.r, Math.min(canvas.width - circle.r, circle.x));
                circle.y = Math.max(circle.r, Math.min(canvas.height - circle.r, circle.y));
                updateCircleSVG();
            };

            currentEventListeners.onMouseUpOrLeave = () => {
                isDragging = false;
                cropperContainer.style.cursor = 'grab';
            };

            currentEventListeners.onWheel = (e) => {
                e.preventDefault();
                const zoomFactor = e.deltaY < 0 ? 1.05 : 0.95;
                const newRadius = Math.max(30, Math.min(Math.min(canvas.width, canvas.height) / 2, circle.r * zoomFactor));
                if (newRadius === circle.r) return;
                circle.r = newRadius;
                circle.x = Math.max(circle.r, Math.min(canvas.width - circle.r, circle.x));
                circle.y = Math.max(circle.r, Math.min(canvas.height - circle.r, circle.y));
                updateCircleSVG();
            };

            currentEventListeners.onConfirmCrop = () => {
                const finalCropCanvas = document.createElement('canvas');
                const finalSize = circle.r * 2;
                finalCropCanvas.width = finalSize;
                finalCropCanvas.height = finalSize;
                const finalCtx = finalCropCanvas.getContext('2d');

                finalCtx.drawImage(canvas,
                    circle.x - circle.r, circle.y - circle.r,
                    finalSize, finalSize,
                    0, 0,
                    finalSize, finalSize
                );

                finalCtx.globalCompositeOperation = 'destination-in';
                finalCtx.beginPath();
                finalCtx.arc(circle.r, circle.r, circle.r, 0, Math.PI * 2);
                finalCtx.fill();
                finalCtx.globalCompositeOperation = 'source-over';

                finalCropCanvas.toBlob((blob) => {
                    if (!blob) {
                        console.error("[AvatarCropper] Failed to create blob from final canvas.");
                        uiHelperFunctions.showToastNotification("裁剪失败，无法生成图片数据。", 'error');
                        return;
                    }
                    const croppedFile = new File([blob], `${cropType}_avatar.png`, { type: "image/png" });
                    if (typeof onCropConfirmedCallback === 'function') {
                        onCropConfirmedCallback(croppedFile);
                    }
                    cleanupAndClose();
                }, 'image/png');
            };

            currentEventListeners.onCancelCrop = () => {
                cleanupAndClose();
                const agentAvatarInput = document.getElementById('agentAvatarInput');
                const userAvatarInput = document.getElementById('userAvatarInput');
                if (cropType === 'agent' && agentAvatarInput) agentAvatarInput.value = '';
                else if (cropType === 'user' && userAvatarInput) userAvatarInput.value = '';
            };

            cropperContainer.addEventListener('mousedown', currentEventListeners.onMouseDown);
            document.addEventListener('mousemove', currentEventListeners.onMouseMove);
            document.addEventListener('mouseup', currentEventListeners.onMouseUpOrLeave);
            cropperContainer.addEventListener('mouseleave', currentEventListeners.onMouseUpOrLeave);
            cropperContainer.addEventListener('wheel', currentEventListeners.onWheel);
            confirmCropBtn.addEventListener('click', currentEventListeners.onConfirmCrop);
            cancelCropBtn.addEventListener('click', currentEventListeners.onCancelCrop);
        };

        img.onerror = () => {
            console.error("[AvatarCropper] Image failed to load from blob URL.");
            uiHelperFunctions.showToastNotification("无法加载选择的图片，请尝试其他图片。", 'error');
            cleanupAndClose();
        };
        objectUrl = URL.createObjectURL(file);
        img.src = objectUrl;
    };

    /**
     * Updates the attachment preview area with current attached files.
     * @param {Array} attachedFiles Array of attached file objects.
     * @param {HTMLElement} attachmentPreviewArea The preview area element.
     */
    uiHelperFunctions.updateAttachmentPreview = function(attachedFiles, attachmentPreviewArea) {
        if (!attachmentPreviewArea) {
            console.error('[UI Helper] updateAttachmentPreview: attachmentPreviewArea is null or undefined!');
            return;
        }
    
        attachmentPreviewArea.innerHTML = ''; // Clear previous previews
        if (attachedFiles.length === 0) {
            attachmentPreviewArea.style.display = 'none';
            return;
        }
        attachmentPreviewArea.style.display = 'flex'; // Show the area
    
        attachedFiles.forEach((af, index) => {
            const prevDiv = document.createElement('div');
            prevDiv.className = 'attachment-preview-item';
            const fileName = af.originalName || af.name || af.file?.name || '';
            const fileType = af.file?.type || af.type || 'application/octet-stream';
            const previewSrc = af.localPath || af.src || af.internalPath || '';
            prevDiv.title = fileName;

            const fileVisual = uiHelperFunctions.resolveAttachmentFileVisual(fileName, fileType);

            if (fileType.startsWith('image/') && previewSrc) {
                const thumbnailImg = document.createElement('img');
                thumbnailImg.className = 'attachment-thumbnail-image';
                thumbnailImg.src = previewSrc;
                thumbnailImg.alt = fileName;
                thumbnailImg.onerror = () => { // Fallback to icon if image fails to load
                    thumbnailImg.remove(); // Remove broken image
                    const iconSpanFallback = document.createElement('span');
                    iconSpanFallback.className = 'file-preview-icon';
                    iconSpanFallback.innerHTML = filePreviewIconMarkup;
                    prevDiv.prepend(iconSpanFallback); // Add fallback icon at the beginning
                };
                prevDiv.appendChild(thumbnailImg);
            } else {
                const iconSpan = document.createElement('span');
                iconSpan.className = 'file-preview-icon';
                iconSpan.innerHTML = fileVisual.iconMarkup;
                prevDiv.appendChild(iconSpan);
            }

            const nameSpan = document.createElement('span');
            nameSpan.className = 'file-preview-name';
            const displayName = fileName;
            nameSpan.textContent = displayName.length > 20 ? displayName.substring(0, 17) + '...' : displayName;
            prevDiv.appendChild(nameSpan);
    
            const removeBtn = document.createElement('button');
            removeBtn.className = 'file-preview-remove-btn';
            removeBtn.innerHTML = '×';
            removeBtn.title = '移除此附件';
            removeBtn.onclick = () => {
                attachedFiles.splice(index, 1);
                uiHelperFunctions.updateAttachmentPreview(attachedFiles, attachmentPreviewArea);
            };
            prevDiv.appendChild(removeBtn);
    
            attachmentPreviewArea.appendChild(prevDiv);
        });
    };

    /**
     * Helper to get a centrally stored cropped file.
     * @param {string} type The type of avatar ('agent' or 'user').
     * @returns {File|null} The cropped file or null.
     */
    uiHelperFunctions.getCroppedFile = function(type) {
        if (type === 'agent') return croppedAgentAvatarFile;
        if (type === 'user') return croppedUserAvatarFile;
        return null;
    };

    /**
     * Helper to set a centrally stored cropped file.
     * @param {string} type The type of avatar ('agent' or 'user').
     * @param {File|null} file The cropped file to store.
     */
    uiHelperFunctions.setCroppedFile = function(type, file) {
        if (type === 'agent') croppedAgentAvatarFile = file;
        else if (type === 'user') croppedUserAvatarFile = file;
    };

    /**
     * Function to extract average color from an avatar image.
     * @param {string} imageUrl The URL of the image.
     * @param {function(string): void} callback Callback with the average color.
     */
    uiHelperFunctions.getAverageColorFromAvatar = function(imageUrl, callback) {
        const img = new Image();
        img.crossOrigin = "Anonymous";
        img.onload = function() {
            const canvas = document.createElement('canvas');
            const ctx = canvas.getContext('2d');
            canvas.width = img.width;
            canvas.height = img.height;
            ctx.drawImage(img, 0, 0);

            try {
                const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
                const data = imageData.data;
                let r = 0, g = 0, b = 0, count = 0;

                for (let i = 0; i < data.length; i += 4) {
                    if (data[i + 3] > 0) { // Only count non-transparent pixels
                        r += data[i];
                        g += data[i + 1];
                        b += data[i + 2];
                        count++;
                    }
                }

                if (count > 0) {
                    r = Math.round(r / count);
                    g = Math.round(g / count);
                    b = Math.round(b / count);
                    const avgColor = `rgb(${r}, ${g}, ${b})`;
                    callback(avgColor);
                } else {
                    callback(null);
                }
            } catch (error) {
                console.error('[UI Helper] Error extracting color from avatar:', error);
                callback(null);
            }
        };
        img.onerror = function() {
            console.error('[UI Helper] Failed to load image for color extraction:', imageUrl);
            callback(null);
        };
        img.src = imageUrl;
    };
    uiHelperFunctions.addNetworkPathInput = function(path = '') {
        const container = document.getElementById('networkNotesPathsContainer');
        const inputGroup = document.createElement('div');
        inputGroup.className = 'network-path-input-group';
    
        const input = document.createElement('input');
        input.type = 'text';
        input.name = 'networkNotesPath';
        input.placeholder = '例如 \\\\NAS\\Shared\\Notes';
        input.value = path;
        input.style.flexGrow = '1';
    
        const removeBtn = document.createElement('button');
        removeBtn.type = 'button';
        removeBtn.textContent = '删除';
        removeBtn.className = 'sidebar-button small-button danger-button'; // Re-use existing styles
        removeBtn.style.width = 'auto';
        removeBtn.onclick = () => {
            inputGroup.remove();
        };
    
        inputGroup.appendChild(input);
        inputGroup.appendChild(removeBtn);
        container.appendChild(inputGroup);
    };

    uiHelperFunctions.filterAgentList = function(searchTerm) {
        const lowerCaseSearchTerm = searchTerm.toLowerCase().trim();
        const itemListUl = document.getElementById('agentList'); // Renamed from agentListUl to itemListUl
        if (!itemListUl) return;
        const items = itemListUl.querySelectorAll('li'); // Get all list items
    
        items.forEach(item => {
            const nameElement = item.querySelector('.agent-name');
            if (nameElement) {
                const name = nameElement.textContent.toLowerCase();
                if (name.includes(lowerCaseSearchTerm)) {
                    item.style.display = ''; // Reset to default display style from CSS
                } else {
                    item.style.display = 'none';
                }
            }
        });
    };

    /**
     * Updates the speaking indicator animation on an avatar.
     * @param {string} msgId The ID of the message item.
     * @param {boolean} isSpeaking True to show the indicator, false to hide it.
     */
    uiHelperFunctions.updateSpeakingIndicator = function(msgId, isSpeaking) {
        const messageItem = document.querySelector(`.message-item[data-message-id="${msgId}"]`);
        if (messageItem) {
            const avatarElement = messageItem.querySelector('.chat-avatar');
            if (isSpeaking) {
                messageItem.classList.add('speaking-active');
                if (avatarElement) avatarElement.classList.add('speaking');
            } else {
                messageItem.classList.remove('speaking-active');
                if (avatarElement) avatarElement.classList.remove('speaking');
            }
        }
    };

    /**
     * 显示确认对话框（替代原生 confirm()，避免 Electron 焦点问题）
     * @param {string} message - 确认消息
     * @param {string} [title='确认'] - 对话框标题
     * @param {string} [confirmText='确定'] - 确认按钮文字
     * @param {string} [cancelText='取消'] - 取消按钮文字
     * @param {boolean} [isDanger=false] - 是否为危险操作（红色确认按钮）
     * @returns {Promise<boolean>} - 用户点击确认返回 true，取消返回 false
     */
    uiHelperFunctions.showConfirmDialog = function(message, title = '确认', confirmText = '确定', cancelText = '取消', isDanger = false) {
        return new Promise((resolve) => {
            // 创建模态框容器
            const overlay = document.createElement('div');
            overlay.id = 'confirm-dialog-overlay';
            overlay.className = 'confirm-dialog-overlay';
            
            // 创建对话框
            const dialog = document.createElement('div');
            dialog.className = 'confirm-dialog';
            
            // 标题
            const titleEl = document.createElement('div');
            titleEl.className = 'confirm-dialog-title';
            titleEl.textContent = title;
            dialog.appendChild(titleEl);
            
            // 消息
            const messageEl = document.createElement('div');
            messageEl.className = 'confirm-dialog-message';
            messageEl.textContent = message;
            dialog.appendChild(messageEl);
            
            // 按钮容器
            const buttonsEl = document.createElement('div');
            buttonsEl.className = 'confirm-dialog-buttons';
            
            // 取消按钮
            const cancelBtn = document.createElement('button');
            cancelBtn.className = 'confirm-dialog-btn confirm-dialog-cancel';
            cancelBtn.textContent = cancelText;
            cancelBtn.onclick = () => {
                cleanup();
                resolve(false);
            };
            buttonsEl.appendChild(cancelBtn);
            
            // 确认按钮
            const confirmBtn = document.createElement('button');
            confirmBtn.className = `confirm-dialog-btn confirm-dialog-confirm ${isDanger ? 'danger' : ''}`;
            confirmBtn.textContent = confirmText;
            confirmBtn.onclick = () => {
                cleanup();
                resolve(true);
            };
            buttonsEl.appendChild(confirmBtn);
            
            dialog.appendChild(buttonsEl);
            overlay.appendChild(dialog);
            document.body.appendChild(overlay);
            
            // 显示动画
            requestAnimationFrame(() => {
                overlay.classList.add('visible');
                confirmBtn.focus();
            });
            
            // 键盘事件
            const handleKeydown = (e) => {
                if (e.key === 'Escape') {
                    cleanup();
                    resolve(false);
                } else if (e.key === 'Enter') {
                    cleanup();
                    resolve(true);
                }
            };
            document.addEventListener('keydown', handleKeydown);
            
            // 点击遮罩关闭
            overlay.onclick = (e) => {
                if (e.target === overlay) {
                    cleanup();
                    resolve(false);
                }
            };
            
            // 清理函数
            function cleanup() {
                document.removeEventListener('keydown', handleKeydown);
                overlay.classList.remove('visible');
                setTimeout(() => {
                    if (overlay.parentNode) {
                        overlay.parentNode.removeChild(overlay);
                    }
                }, 200);
            }
        });
    };

    uiHelperFunctions.showPromptDialog = function({
        title = 'Input',
        message = '',
        placeholder = '',
        defaultValue = '',
        confirmText = 'Confirm',
        cancelText = 'Cancel',
        validate = null,
    } = {}) {
        return new Promise((resolve) => {
            const overlay = document.createElement('div');
            overlay.className = 'confirm-dialog-overlay prompt-dialog-overlay';

            const dialog = document.createElement('div');
            dialog.className = 'confirm-dialog prompt-dialog';

            const titleEl = document.createElement('div');
            titleEl.className = 'confirm-dialog-title';
            titleEl.textContent = title;
            dialog.appendChild(titleEl);

            if (message) {
                const messageEl = document.createElement('div');
                messageEl.className = 'confirm-dialog-message prompt-dialog-message';
                messageEl.textContent = message;
                dialog.appendChild(messageEl);
            }

            const input = document.createElement('input');
            input.className = 'prompt-dialog-input';
            input.type = 'text';
            input.placeholder = placeholder;
            input.value = defaultValue;
            dialog.appendChild(input);

            const errorEl = document.createElement('div');
            errorEl.className = 'prompt-dialog-error';
            dialog.appendChild(errorEl);

            const buttonsEl = document.createElement('div');
            buttonsEl.className = 'confirm-dialog-buttons';

            const cancelBtn = document.createElement('button');
            cancelBtn.className = 'confirm-dialog-btn confirm-dialog-cancel';
            cancelBtn.textContent = cancelText;
            buttonsEl.appendChild(cancelBtn);

            const confirmBtn = document.createElement('button');
            confirmBtn.className = 'confirm-dialog-btn confirm-dialog-confirm';
            confirmBtn.textContent = confirmText;
            buttonsEl.appendChild(confirmBtn);

            dialog.appendChild(buttonsEl);
            overlay.appendChild(dialog);
            document.body.appendChild(overlay);

            const cleanup = (value) => {
                document.removeEventListener('keydown', handleKeydown);
                overlay.classList.remove('visible');
                setTimeout(() => {
                    if (overlay.parentNode) {
                        overlay.parentNode.removeChild(overlay);
                    }
                    resolve(value);
                }, 200);
            };

            const submit = () => {
                const value = input.value.trim();
                if (!value) {
                    errorEl.textContent = 'Please enter a value.';
                    input.focus();
                    return;
                }
                if (typeof validate === 'function') {
                    const validationMessage = validate(value);
                    if (validationMessage) {
                        errorEl.textContent = validationMessage;
                        input.focus();
                        return;
                    }
                }
                errorEl.textContent = '';
                cleanup(value);
            };

            const handleKeydown = (event) => {
                if (event.key === 'Escape') {
                    event.preventDefault();
                    cleanup(null);
                } else if (event.key === 'Enter') {
                    event.preventDefault();
                    submit();
                }
            };

            cancelBtn.onclick = () => cleanup(null);
            confirmBtn.onclick = submit;
            overlay.onclick = (event) => {
                if (event.target === overlay) {
                    cleanup(null);
                }
            };

            input.addEventListener('input', () => {
                if (errorEl.textContent) {
                    errorEl.textContent = '';
                }
            });

            document.addEventListener('keydown', handleKeydown);

            requestAnimationFrame(() => {
                overlay.classList.add('visible');
                input.focus();
                input.select();
            });
        });
    };

    window.uiHelperFunctions = uiHelperFunctions;

})();
