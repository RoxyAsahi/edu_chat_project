/**
 * UniStudy × DeepSeek Harness Global Command Palette (Ctrl+K) & Keyboard Shortcuts Sheet (Ctrl+/)
 * Learning commands are grouped 今天 / 理解 / 练习 / 复习, with their names taken
 * from uiCopy.zh.js; rarely used tools (更多) appear only when searched for.
 * Lightweight self-contained controller providing instant fuzzy navigation across topics, subjects,
 * DSH slash commands, theme toggle, and system panels.
 */

import { UI_COMMANDS, UI_GROUPS } from './uiCopy.zh.js';
import { unicoArtHtml } from '../dom/unicoArt.js';
import { scoreCommandMatch } from './pinyinSearch.js';

const CMDK_FAVORITES_STORAGE_KEY = 'unistudy.cmdk.favorites.v1';
const CMDK_RECENTS_STORAGE_KEY = 'unistudy.cmdk.recents.v1';
const MAX_QUICK_SECTION_ITEMS = 4;

function escapeHtml(text = '') {
    return String(text ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

const SHORTCUT_ITEMS = Object.freeze([
    { keys: 'Ctrl + K', desc: '打开命令面板，搜课题、学科和学习工具' },
    { keys: 'Ctrl + F', desc: '在当前对话或这个学科的全部课题里搜消息' },
    { keys: 'Ctrl + /', desc: '打开 / 关闭快捷键一览' },
    { keys: 'Ctrl + Shift + D', desc: '打开运行记录（排查问题时用）' },
    { keys: 'Ctrl + Alt + Shift + P', desc: '显示 / 隐藏桌宠' },
    { keys: 'Ctrl + Alt + Shift + M', desc: '唤出桌宠并直接打字提问' },
    { keys: '/', desc: '在输入框里打开学习工具（草稿白板、学科讲法、教研会诊、导出讲义……）' },
    { keys: '@', desc: '在输入框里引用资料、笔记、知识点与历史话题' },
    { keys: '1 – 4 / Space', desc: '在「分节学」里选 A–D，或翻开当前闪卡' },
    { keys: '← / →', desc: '在测验、闪卡和「听讲概览」里切换上一项 / 下一项' },
    { keys: 'Ctrl + 滚轮', desc: '缩放思维导图，双击空白处看整张图' },
    { keys: 'Ctrl + Enter', desc: '在「讲给我听」里提交，让 Unico 点评' },
    { keys: 'Shift + Enter', desc: '在输入框里换行' },
    { keys: 'Esc', desc: '关闭右侧学习工具、命令面板、菜单或弹窗' },
]);

export function createCommandPaletteController(deps = {}) {
    const {
        documentObj = document,
        windowObj = window,
        getAgents = () => [],
        getTopics = () => [],
        getCurrentAgentId = () => '',
        getCurrentTopicId = () => '',
        onSelectAgent = () => {},
        onSelectTopic = () => {},
        onCreateNewTopic = () => {},
        onGoOverview = () => {},
        onOpenNotes = () => {},
        onOpenSources = () => {},
        onOpenSettings = () => {},
        onToggleTheme = () => {},
        onExecuteSlashCommand = () => {},
        onOpenInspector = () => {},
        onOpenChatSearch = () => {},
        onToggleDeskpet = () => {},
        onTalkDeskpet = () => {},
        onOpenDeskpetSettings = () => {},
    } = deps;

    let overlayEl = null;
    let mode = 'palette'; // 'palette' | 'shortcuts'
    let isOpen = false;
    let query = '';
    let activeIndex = 0;
    let filteredItems = [];

    function readJsonStorage(key, fallback) {
        try {
            const raw = windowObj?.localStorage?.getItem?.(key);
            if (!raw) return fallback;
            return JSON.parse(raw);
        } catch (_err) {
            return fallback;
        }
    }

    function writeJsonStorage(key, value) {
        try {
            windowObj?.localStorage?.setItem?.(key, JSON.stringify(value));
        } catch (_err) {
            // Non-blocking storage fallback
        }
    }

    function getFavoriteIds() {
        const list = readJsonStorage(CMDK_FAVORITES_STORAGE_KEY, []);
        return Array.isArray(list) ? list.filter((x) => typeof x === 'string') : [];
    }

    function toggleFavoriteId(itemId) {
        if (!itemId) return;
        const set = new Set(getFavoriteIds());
        if (set.has(itemId)) {
            set.delete(itemId);
        } else {
            set.add(itemId);
        }
        writeJsonStorage(CMDK_FAVORITES_STORAGE_KEY, Array.from(set).slice(0, 24));
    }

    function getRecentRecords() {
        const map = readJsonStorage(CMDK_RECENTS_STORAGE_KEY, {});
        return map && typeof map === 'object' && !Array.isArray(map) ? map : {};
    }

    function recordRecentExecution(itemId) {
        if (!itemId) return;
        const map = getRecentRecords();
        const prev = map[itemId] || { count: 0, lastAt: 0 };
        map[itemId] = {
            count: Number(prev.count || 0) + 1,
            lastAt: Date.now(),
        };
        // Keep top 24 most recent records
        const trimmed = Object.entries(map)
            .sort((a, b) => Number(b[1]?.lastAt || 0) - Number(a[1]?.lastAt || 0))
            .slice(0, 24);
        writeJsonStorage(CMDK_RECENTS_STORAGE_KEY, Object.fromEntries(trimmed));
    }

    function ensureOverlay() {
        if (overlayEl && documentObj.body.contains(overlayEl)) {
            return overlayEl;
        }
        overlayEl = documentObj.createElement('div');
        overlayEl.id = 'globalCommandPaletteOverlay';
        overlayEl.className = 'dsh-cmdk-overlay hidden';
        overlayEl.setAttribute('aria-hidden', 'true');
        overlayEl.innerHTML = `
            <div class="dsh-cmdk-backdrop" data-cmdk-close></div>
            <div class="dsh-cmdk-dialog" role="dialog" aria-modal="true" aria-label="快捷命令面板"></div>
        `;
        documentObj.body.appendChild(overlayEl);

        overlayEl.addEventListener('click', (event) => {
            if (event.target.closest?.('[data-cmdk-close]')) {
                close();
                return;
            }
            const favBtn = event.target.closest?.('[data-cmdk-fav]');
            if (favBtn) {
                event.preventDefault();
                event.stopPropagation();
                toggleFavoriteId(favBtn.dataset.cmdkFav || '');
                renderDialog();
                return;
            }
            const itemBtn = event.target.closest?.('[data-cmdk-idx]');
            if (itemBtn) {
                const idx = Number.parseInt(itemBtn.dataset.cmdkIdx || '-1', 10);
                if (idx >= 0 && filteredItems[idx]) {
                    void runItem(filteredItems[idx]);
                }
            }
        });

        overlayEl.addEventListener('mousemove', (event) => {
            const itemBtn = event.target.closest?.('[data-cmdk-idx]');
            if (!itemBtn) return;
            const idx = Number.parseInt(itemBtn.dataset.cmdkIdx || '-1', 10);
            if (idx >= 0 && idx !== activeIndex) {
                activeIndex = idx;
                syncActiveRow();
            }
        });

        return overlayEl;
    }

    function buildAllItems() {
        const items = [];
        const isDark = documentObj.body.classList.contains('dark-theme');
        const currentTopicId = getCurrentTopicId?.() || '';
        const currentAgentId = getCurrentAgentId?.() || '';

        // 1. Learning commands, grouped 今天 / 理解 / 练习 / 复习 (+ 更多). Titles
        // and hints come from uiCopy.zh.js so every entry point uses one name.
        const icons = {
            today: 'checklist', goal: 'target', focus: 'timer',
            study: 'school', plan: 'checklist', ask: 'quiz', skill: 'auto_stories', workflow: 'route', team: 'groups', companion: 'menu_book', mindmap: 'account_tree', audio: 'podcasts', preview: 'menu_book',
            quest: 'sports_esports', board: 'draw', essay: 'edit_note', feynman: 'record_voice_over', exam: 'fact_check', briefing: 'fact_check',
            fsrs: 'neurology', recap: 'history', handout: 'description',
            compact: 'compress', fork: 'git_branch', keys: 'keyboard', recall: 'psychology', privacy: 'visibility_off',
        };
        for (const name of Object.keys(icons)) {
            const copy = UI_COMMANDS[name];
            if (!copy) continue;
            items.push({
                id: `cmd:${name}`,
                group: UI_GROUPS[copy.group],
                title: copy.title,
                subtitle: copy.hint,
                tag: `/${name}`,
                icon: icons[name],
                advanced: copy.advanced === true,
                run: () => onExecuteSlashCommand(name),
            });
            if (name === 'fsrs') {
                items.push({
                    id: 'nav:notes',
                    group: UI_GROUPS.review,
                    title: '打开我的笔记',
                    subtitle: '笔记、Unico 记得的事和待复习',
                    tag: '笔记',
                    icon: 'event_note',
                    run: () => onOpenNotes(),
                });
            }
        }
        items.push({
            id: 'cmd:inspector',
            group: UI_GROUPS.more,
            title: UI_COMMANDS.inspector.title,
            subtitle: UI_COMMANDS.inspector.hint,
            tag: 'Ctrl+Shift+D',
            icon: 'bolt',
            advanced: true,
            run: () => onOpenInspector('trajectory'),
        });

        // 2. Navigation & Appearance
        items.push(
            {
                id: 'deskpet:toggle',
                group: '桌宠',
                title: '开启 / 隐藏桌宠',
                subtitle: '置顶陪你学，可以贴边藏起来',
                tag: 'Ctrl+Alt+Shift+P',
                icon: 'pets',
                run: () => onToggleDeskpet(),
            },
            {
                id: 'deskpet:talk',
                group: '桌宠',
                title: '和桌宠说话',
                subtitle: '唤出桌宠，直接打字提问',
                tag: 'Ctrl+Alt+Shift+M',
                icon: 'chat',
                run: () => onTalkDeskpet(),
            },
            {
                id: 'deskpet:settings',
                group: '桌宠',
                title: '桌宠换装与设置',
                subtitle: '换个形象，或导入你自己的',
                tag: '桌宠设置',
                icon: 'tune',
                run: () => onOpenDeskpetSettings(),
            },
            {
                id: 'nav:chat-search',
                group: '导航与外观',
                title: '搜索当前对话 / 历史消息',
                subtitle: '高亮定位当前对话关键词，或跨本学科历史话题一键跳转',
                tag: 'Ctrl+F',
                icon: 'search',
                run: () => onOpenChatSearch(),
            },
            {
                id: 'nav:theme',
                group: '导航与外观',
                title: isDark ? '切换为浅色主题' : '切换为深色主题',
                subtitle: '立即切换全局浅色 / 深色界面并记住偏好',
                tag: '主题',
                icon: isDark ? 'light_mode' : 'dark_mode',
                run: () => onToggleTheme(),
            },
            {
                id: 'nav:new-topic',
                group: '导航与外观',
                title: '新课题',
                subtitle: '在当前学科下开一个新课题',
                tag: '/new',
                icon: 'add_comment',
                run: () => onCreateNewTopic(),
            },
            {
                id: 'nav:overview',
                group: '导航与外观',
                title: '回到「今天」',
                subtitle: '看今天要做的事和各学科进度',
                tag: '首页',
                icon: 'home',
                run: () => onGoOverview(),
            },
            {
                id: 'nav:sources',
                group: '导航与外观',
                title: '打开我的资料',
                subtitle: '看看和管理你传进来的课本、讲义',
                tag: '资料',
                icon: 'shelves',
                run: () => onOpenSources(),
            },
            {
                id: 'nav:settings',
                group: '导航与外观',
                title: '打开全局设置',
                subtitle: 'AI 模型、学习档案和外观',
                tag: '设置',
                icon: 'settings',
                run: () => onOpenSettings(),
            },
            {
                id: 'nav:shortcuts',
                group: '导航与外观',
                title: '查看全部键盘快捷键',
                subtitle: '显示 UniStudy 常用快捷键速查',
                tag: 'Ctrl+/',
                icon: 'keyboard',
                run: () => {
                    openShortcuts();
                    return 'keep-open';
                },
            },
        );

        // 3. Current Subject Topics
        const topics = Array.isArray(getTopics?.()) ? getTopics() : [];
        topics.slice(0, 12).forEach((t) => {
            if (!t?.id) return;
            items.push({
                id: `topic:${t.id}`,
                group: '这个学科的课题',
                title: t.name || t.id,
                subtitle: t.id === currentTopicId ? '当前正在查看' : (t.isBranch ? '另开的一支' : '点击切换'),
                tag: t.isBranch ? '另开' : '课题',
                icon: t.isBranch ? 'git_branch' : 'chat_bubble',
                run: () => onSelectTopic(t.id),
            });
        });

        // 4. All Subjects
        const agents = Array.isArray(getAgents?.()) ? getAgents() : [];
        agents.slice(0, 12).forEach((a) => {
            if (!a?.id) return;
            items.push({
                id: `agent:${a.id}`,
                group: '学科',
                title: a.name || a.id,
                subtitle: a.id === currentAgentId ? '当前学科' : '进入这个学科',
                tag: '学科',
                icon: 'school',
                run: () => onSelectAgent(a.id),
            });
        });

        return items;
    }

    function syncActiveRow() {
        if (!overlayEl) return;
        overlayEl.querySelectorAll('[data-cmdk-idx]').forEach((el) => {
            const idx = Number.parseInt(el.dataset.cmdkIdx || '-1', 10);
            const isAct = idx === activeIndex;
            el.classList.toggle('is-active', isAct);
            el.setAttribute('aria-selected', isAct ? 'true' : 'false');
            el.closest?.('.dsh-cmdk-row')?.classList.toggle('is-active', isAct);
            if (isAct && typeof el.scrollIntoView === 'function') {
                el.scrollIntoView({ block: 'nearest' });
            }
        });
    }

    function renderDialog() {
        const root = ensureOverlay();
        const dialog = root.querySelector('.dsh-cmdk-dialog');
        if (!dialog) return;

        if (mode === 'shortcuts') {
            dialog.innerHTML = `
                <div class="dsh-cmdk-shortcuts">
                    <div class="dsh-cmdk-shortcuts__head">
                        <strong>键盘快捷键一览</strong>
                        <button type="button" class="dsh-cmdk-close-btn" data-cmdk-close aria-label="关闭">
                            <span class="material-symbols-outlined">close</span>
                        </button>
                    </div>
                    <div class="dsh-cmdk-shortcuts__list">
                        ${SHORTCUT_ITEMS.map((item) => `
                            <div class="dsh-cmdk-shortcut-row">
                                <span>${escapeHtml(item.desc)}</span>
                                <kbd>${escapeHtml(item.keys)}</kbd>
                            </div>
                        `).join('')}
                    </div>
                </div>
            `;
            windowObj?.UniStudyIcons?.sync?.(dialog);
            return;
        }

        const q = query.trim();
        const allItems = buildAllItems();
        const favSet = new Set(getFavoriteIds());
        const recentMap = getRecentRecords();

        if (q) {
            filteredItems = allItems
                .map((item) => {
                    const score = scoreCommandMatch(q, [item.title, item.tag], [item.subtitle, item.group]);
                    if (score <= 0) return null;
                    const favBonus = favSet.has(item.id) ? 3 : 0;
                    const recentBonus = recentMap[item.id] ? 1 : 0;
                    return { ...item, _score: score + favBonus + recentBonus };
                })
                .filter(Boolean)
                .sort((a, b) => b._score - a._score);
        } else {
            // Surface Favorites + MRU Recents at the top (max 4 items) when query is empty
            const defaultVisible = allItems.filter((item) => !item.advanced);
            const quickCandidates = [];
            const seenQuick = new Set();
            for (const favId of favSet) {
                const match = allItems.find((it) => it.id === favId);
                if (match && !seenQuick.has(match.id)) {
                    seenQuick.add(match.id);
                    quickCandidates.push({ ...match, group: '收藏与常用', _quickBadge: '收藏' });
                }
            }
            const recentOrdered = Object.entries(recentMap)
                .sort((a, b) => Number(b[1]?.lastAt || 0) - Number(a[1]?.lastAt || 0))
                .map(([id]) => id);
            for (const recId of recentOrdered) {
                if (quickCandidates.length >= MAX_QUICK_SECTION_ITEMS) break;
                const match = defaultVisible.find((it) => it.id === recId);
                if (match && !seenQuick.has(match.id)) {
                    seenQuick.add(match.id);
                    quickCandidates.push({ ...match, group: '收藏与常用', _quickBadge: '常用' });
                }
            }
            filteredItems = [...quickCandidates.slice(0, MAX_QUICK_SECTION_ITEMS), ...defaultVisible];
        }

        if (activeIndex >= filteredItems.length) {
            activeIndex = Math.max(0, filteredItems.length - 1);
        }

        const groups = [];
        const groupMap = new Map();
        filteredItems.forEach((item, flatIdx) => {
            if (!groupMap.has(item.group)) {
                const list = [];
                groupMap.set(item.group, list);
                groups.push({ title: item.group, list });
            }
            groupMap.get(item.group).push({ ...item, flatIdx });
        });

        const bodyHtml = filteredItems.length === 0
            ? `<div class="dsh-cmdk-empty">${unicoArtHtml('search', 'xs')}<span>没有找到匹配的指令或话题，换个关键词或拼音首字母试试</span></div>`
            : groups.map((g) => `
                <div class="dsh-cmdk-group">
                    <div class="dsh-cmdk-group__title">${escapeHtml(g.title)}</div>
                    ${g.list.map((item) => {
                        const isFav = Boolean(item.id && favSet.has(item.id));
                        return `
                        <div class="dsh-cmdk-row ${item.flatIdx === activeIndex ? 'is-active' : ''}" data-cmdk-row-idx="${item.flatIdx}">
                            <button type="button"
                                class="dsh-cmdk-item ${item.flatIdx === activeIndex ? 'is-active' : ''}"
                                role="option"
                                aria-selected="${item.flatIdx === activeIndex ? 'true' : 'false'}"
                                data-cmdk-idx="${item.flatIdx}">
                                <span class="material-symbols-outlined dsh-cmdk-item__icon" aria-hidden="true">${escapeHtml(item.icon)}</span>
                                <span class="dsh-cmdk-item__copy">
                                    <strong>${escapeHtml(item.title)}</strong>
                                    <small>${escapeHtml(item.subtitle)}</small>
                                </span>
                                ${item.tag ? `<span class="dsh-cmdk-item__tag">${escapeHtml(item.tag)}</span>` : ''}
                            </button>
                            ${item.id ? `
                                <button type="button"
                                    class="dsh-cmdk-fav-btn ${isFav ? 'is-fav' : ''}"
                                    data-cmdk-fav="${escapeHtml(item.id)}"
                                    title="${isFav ? '取消收藏' : '收藏到置顶'}"
                                    aria-label="${isFav ? '取消收藏' : '收藏到置顶'}">
                                    <span class="material-symbols-outlined" aria-hidden="true">star</span>
                                </button>
                            ` : ''}
                        </div>
                    `;
                    }).join('')}
                </div>
            `).join('');

        // Preserve input focus when re-rendering list
        let inputEl = dialog.querySelector('#dshCmdkInput');
        if (!inputEl) {
            dialog.innerHTML = `
                <div class="dsh-cmdk-search">
                    <span class="material-symbols-outlined" aria-hidden="true">search</span>
                    <input id="dshCmdkInput" type="text" placeholder="搜索话题、学科、指令或拼音首字母（如 swdt / zwpg）…" autocomplete="off" />
                    <kbd>Esc</kbd>
                </div>
                <div id="dshCmdkResults" class="dsh-cmdk-results" role="listbox"></div>
                <div class="dsh-cmdk-footer">
                    <span><kbd>↑</kbd><kbd>↓</kbd> 选择 · <kbd>Enter</kbd> 执行 · 支持拼音首字母与星标收藏 · <kbd>Ctrl+/</kbd> 快捷键</span>
                </div>
            `;
            inputEl = dialog.querySelector('#dshCmdkInput');
            inputEl.value = query;
            inputEl.addEventListener('input', () => {
                query = inputEl.value;
                activeIndex = 0;
                renderDialog();
            });
            inputEl.addEventListener('keydown', (event) => {
                if (event.isComposing) return;
                if (event.key === 'ArrowDown') {
                    event.preventDefault();
                    if (filteredItems.length > 0) {
                        activeIndex = (activeIndex + 1) % filteredItems.length;
                        syncActiveRow();
                    }
                } else if (event.key === 'ArrowUp') {
                    event.preventDefault();
                    if (filteredItems.length > 0) {
                        activeIndex = (activeIndex - 1 + filteredItems.length) % filteredItems.length;
                        syncActiveRow();
                    }
                } else if (event.key === 'Enter') {
                    event.preventDefault();
                    if (filteredItems[activeIndex]) {
                        void runItem(filteredItems[activeIndex]);
                    }
                } else if (event.key === 'Escape') {
                    event.preventDefault();
                    close();
                }
            });
        }
        const resultsEl = dialog.querySelector('#dshCmdkResults');
        if (resultsEl) {
            resultsEl.innerHTML = bodyHtml;
        }
        windowObj?.UniStudyIcons?.sync?.(dialog);
        windowObj?.unistudyLucideIcons?.render?.(dialog);
    }

    async function runItem(item) {
        if (item?.id) {
            recordRecentExecution(item.id);
        }
        const res = await item.run?.();
        if (res !== 'keep-open') {
            close();
        }
    }

    function openPalette() {
        mode = 'palette';
        query = '';
        activeIndex = 0;
        isOpen = true;
        const root = ensureOverlay();
        const dialog = root.querySelector('.dsh-cmdk-dialog');
        if (dialog) dialog.innerHTML = '';
        root.classList.remove('hidden');
        root.setAttribute('aria-hidden', 'false');
        renderDialog();
        setTimeout(() => {
            root.querySelector('#dshCmdkInput')?.focus?.();
        }, 20);
    }

    function openShortcuts() {
        mode = 'shortcuts';
        isOpen = true;
        const root = ensureOverlay();
        const dialog = root.querySelector('.dsh-cmdk-dialog');
        if (dialog) dialog.innerHTML = '';
        root.classList.remove('hidden');
        root.setAttribute('aria-hidden', 'false');
        renderDialog();
    }

    function close() {
        isOpen = false;
        if (overlayEl) {
            overlayEl.classList.add('hidden');
            overlayEl.setAttribute('aria-hidden', 'true');
        }
    }

    function bindEvents() {
        documentObj.getElementById('globalCommandPaletteBtn')?.addEventListener('click', () => {
            openPalette();
        });

        documentObj.addEventListener('unistudy:open-shortcuts', () => {
            openShortcuts();
        });

        documentObj.addEventListener('keydown', (event) => {
            const mod = event.ctrlKey || event.metaKey;
            if (mod && !event.shiftKey && !event.altKey && event.key.toLowerCase() === 'k') {
                event.preventDefault();
                if (isOpen && mode === 'palette') {
                    close();
                } else {
                    openPalette();
                }
                return;
            }
            if (mod && !event.shiftKey && !event.altKey && event.key === '/') {
                event.preventDefault();
                if (isOpen && mode === 'shortcuts') {
                    close();
                } else {
                    openShortcuts();
                }
                return;
            }
            if (event.key === 'Escape' && isOpen) {
                event.preventDefault();
                close();
            }
        });
    }

    return {
        bindEvents,
        openPalette,
        openShortcuts,
        close,
        isOpen: () => isOpen,
    };
}
