/**
 * UniStudy × DeepSeek Harness Global Command Palette (Ctrl+K) & Keyboard Shortcuts Sheet (Ctrl+/)
 * Lightweight self-contained controller providing instant fuzzy navigation across topics, subjects,
 * DSH slash commands, theme toggle, and system panels.
 */

function escapeHtml(text = '') {
    return String(text ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

const SHORTCUT_ITEMS = Object.freeze([
    { keys: 'Ctrl + K', desc: '打开全局快捷命令面板（搜索话题、学科、伴读工具和学习指令）' },
    { keys: 'Ctrl + F', desc: '在当前对话或本学科全部历史话题中全文搜索消息（支持跨话题跳转）' },
    { keys: 'Ctrl + /', desc: '打开 / 关闭快捷键一览' },
    { keys: 'Ctrl + Shift + D', desc: '打开学习引擎、会话轨迹与记忆监控台' },
    { keys: 'Ctrl + Alt + Shift + P', desc: '全局显示 / 隐藏桌面桌宠' },
    { keys: 'Ctrl + Alt + Shift + M', desc: '全局唤出桌面桌宠并展开脚下提问条' },
    { keys: '/', desc: '在输入框中唤起学习工作流（/study /companion /mindmap /audio /briefing /feynman）' },
    { keys: '@', desc: '在输入框中精准引用学习资料、笔记和知识点' },
    { keys: '1 – 4 / Space', desc: '在「一节一节学」中快捷选答 A–D 或翻转当前记忆闪卡' },
    { keys: '← / →', desc: '在测验、闪卡与「听讲概览」播客中切换上一项 / 下一项' },
    { keys: 'Ctrl + 滚轮', desc: '在交互式思维导图中平滑缩放，双击空白处自动适应整图' },
    { keys: 'Ctrl + Enter', desc: '在「费曼自述检验」中直接提交自述给 Unico 深度点评' },
    { keys: 'Shift + Enter', desc: '在对话输入框中换行' },
    { keys: 'Esc', desc: '关闭右侧伴读画布、命令面板、下拉菜单或当前弹窗' },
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

        // 1. Next-Gen Study Companion & NotebookLM Studio Commands
        items.push(
            {
                group: '伴读画布与资料工具',
                title: '切换苏格拉底引导学（防代写）',
                subtitle: '开启 / 关闭分步启发的引导学模式',
                tag: '/study',
                icon: 'school',
                run: () => onExecuteSlashCommand('study'),
            },
            {
                group: '伴读画布与资料工具',
                title: '打开「一节一节学」分节伴读',
                subtitle: '在右侧 50/50 画布中分节精学，支持真 KaTeX 公式与先试一题',
                tag: '/companion',
                icon: 'menu_book',
                run: () => onExecuteSlashCommand('companion'),
            },
            {
                group: '伴读画布与资料工具',
                title: '生成交互式 SVG 思维导图',
                subtitle: '可缩放、可折叠概念图谱，点击任意节点定向向 Unico 提问',
                tag: '/mindmap',
                icon: 'account_tree',
                run: () => onExecuteSlashCommand('mindmap'),
            },
            {
                group: '伴读画布与资料工具',
                title: '打开双人听讲概览（播客）',
                subtitle: 'Unico 导师 × 小研搭子离线语音播报 + 同步讲稿举手追问',
                tag: '/audio',
                icon: 'podcasts',
                run: () => onExecuteSlashCommand('audio'),
            },
            {
                group: '伴读画布与资料工具',
                title: '生成考前速查指南报告',
                subtitle: '可搜索术语表、高频易错避坑对比清单与主动回忆简答自测',
                tag: '/briefing',
                icon: 'fact_check',
                run: () => onExecuteSlashCommand('briefing'),
            },
            {
                group: '伴读画布与资料工具',
                title: '开启费曼自述检验（教是最好的学）',
                subtitle: '用自己的话复述核心概念，实时追踪要点覆盖并一键存入 FSRS',
                tag: '/feynman',
                icon: 'record_voice_over',
                run: () => onExecuteSlashCommand('feynman'),
            },
        );

        // 2. DSH Workflow Commands
        items.push(
            {
                group: '快捷指令',
                title: '设置当前学习目标',
                subtitle: '写下这次的学习目标，并固定在输入框上方',
                tag: '/goal',
                icon: 'target',
                run: () => onExecuteSlashCommand('goal'),
            },
            {
                group: '快捷指令',
                title: '切换教学计划模式',
                subtitle: '开启 / 关闭计划模式（先出分步计划再执行）',
                tag: '/plan',
                icon: 'checklist',
                run: () => onExecuteSlashCommand('plan'),
            },
            {
                group: '快捷指令',
                title: '压缩当前对话上下文',
                subtitle: '整理长对话：压缩过长的工具输出，并给历史写摘要',
                tag: '/compact',
                icon: 'compress',
                run: () => onExecuteSlashCommand('compact'),
            },
            {
                group: '快捷指令',
                title: '分叉当前会话分支',
                subtitle: '复制当前话题的对话，另开一个分支去探索',
                tag: '/fork',
                icon: 'git_branch',
                run: () => onExecuteSlashCommand('fork'),
            },
            {
                group: '快捷指令',
                title: '打开苏格拉底诊断卡',
                subtitle: '用几张小问卷定制讲解节奏和侧重点',
                tag: '/ask',
                icon: 'quiz',
                run: () => onExecuteSlashCommand('ask'),
            },
            {
                group: '快捷指令',
                title: '打开互动闯关实验台',
                subtitle: '切换到分屏互动实验与对话学习模式',
                tag: '/quest',
                icon: 'sports_esports',
                run: () => onExecuteSlashCommand('quest'),
            },
            {
                group: '快捷指令',
                title: '开始今日学习',
                subtitle: '到期复习按知识点交错排好，再补薄弱点、学一点新的；只填进输入框',
                tag: '/today',
                icon: 'checklist',
                run: () => onExecuteSlashCommand('today'),
            },
            {
                group: '快捷指令',
                title: '闭卷自测',
                subtitle: '用自己的复习卡出一张限时小卷，交卷后看对错，答错的明天再练',
                tag: '/exam',
                icon: 'fact_check',
                run: () => onExecuteSlashCommand('exam'),
            },
            {
                group: '快捷指令',
                title: '专注一轮',
                subtitle: '开始 25 分钟专注计时，结束后看这一轮做了多少题',
                tag: '/focus',
                icon: 'timer',
                run: () => onExecuteSlashCommand('focus'),
            },
            {
                group: '快捷指令',
                title: '打开智能防遗忘复习（FSRS-6）',
                subtitle: '进入 FSRS 复习队列与概念掌握图谱',
                tag: '/fsrs',
                icon: 'neurology',
                run: () => onExecuteSlashCommand('fsrs'),
            },
            {
                group: '快捷指令',
                title: '打开会话轨迹与引擎监控台',
                subtitle: '查看全部插件、内置工具和运行记录',
                tag: 'Ctrl+Shift+D',
                icon: 'bolt',
                run: () => onOpenInspector('trajectory'),
            },
        );

        // 2. Navigation & Appearance
        items.push(
            {
                group: 'VCPChat 桌面桌宠',
                title: '开启 / 隐藏桌面桌宠',
                subtitle: '透明置顶伴学宠（支持按像素穿透、贴边/藏边与实时情绪同步）',
                tag: 'Ctrl+Alt+Shift+P',
                icon: 'pets',
                run: () => onToggleDeskpet(),
            },
            {
                group: 'VCPChat 桌面桌宠',
                title: '和桌面桌宠说话',
                subtitle: '唤出桌宠并立即展开脚下快速提问输入条',
                tag: 'Ctrl+Alt+Shift+M',
                icon: 'chat',
                run: () => onTalkDeskpet(),
            },
            {
                group: 'VCPChat 桌面桌宠',
                title: '打开桌宠换装与设置',
                subtitle: '切换 Nova Q 版、刻晴、乐奈、Unico 伴学或导入自定义形象',
                tag: '桌宠设置',
                icon: 'tune',
                run: () => onOpenDeskpetSettings(),
            },
            {
                group: '导航与外观',
                title: '搜索当前对话 / 历史消息',
                subtitle: '高亮定位当前对话关键词，或跨本学科历史话题一键跳转',
                tag: 'Ctrl+F',
                icon: 'search',
                run: () => onOpenChatSearch(),
            },
            {
                group: '导航与外观',
                title: isDark ? '切换为浅色主题' : '切换为深色主题',
                subtitle: '立即切换全局浅色 / 深色界面并记住偏好',
                tag: '主题',
                icon: isDark ? 'light_mode' : 'dark_mode',
                run: () => onToggleTheme(),
            },
            {
                group: '导航与外观',
                title: '新建学习话题',
                subtitle: '在当前学科下创建一个空白新对话',
                tag: '/new',
                icon: 'add_comment',
                run: () => onCreateNewTopic(),
            },
            {
                group: '导航与外观',
                title: '回到首页工作台',
                subtitle: '查看学习概览、状态趋势与学科空间墙',
                tag: '首页',
                icon: 'home',
                run: () => onGoOverview(),
            },
            {
                group: '导航与外观',
                title: '打开我的笔记与 AI 主动记忆',
                subtitle: '浏览手写笔记、日记记忆墙与 FSRS 复习面板',
                tag: '笔记',
                icon: 'event_note',
                run: () => onOpenNotes(),
            },
            {
                group: '导航与外观',
                title: '打开资料书架',
                subtitle: '管理与阅读已上传的 PDF / DOCX / 文本学习来源',
                tag: '资料',
                icon: 'shelves',
                run: () => onOpenSources(),
            },
            {
                group: '导航与外观',
                title: '打开全局设置',
                subtitle: '配置模型服务、默认模型、检索调优与学习档案',
                tag: '设置',
                icon: 'settings',
                run: () => onOpenSettings(),
            },
            {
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
                group: '当前学科话题',
                title: t.name || t.id,
                subtitle: t.id === currentTopicId ? '当前正在查看' : (t.isBranch ? '探索分支话题' : '点击切换对话'),
                tag: t.isBranch ? '分支' : '话题',
                icon: t.isBranch ? 'git_branch' : 'chat_bubble',
                run: () => onSelectTopic(t.id),
            });
        });

        // 4. All Subjects
        const agents = Array.isArray(getAgents?.()) ? getAgents() : [];
        agents.slice(0, 12).forEach((a) => {
            if (!a?.id) return;
            items.push({
                group: '学习学科空间',
                title: a.name || a.id,
                subtitle: a.id === currentAgentId ? '当前学科空间' : '进入学科工作台',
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

        const q = query.trim().toLowerCase();
        const allItems = buildAllItems();
        filteredItems = q
            ? allItems.filter((item) => `${item.title} ${item.subtitle} ${item.tag} ${item.group}`.toLowerCase().includes(q))
            : allItems;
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
            ? '<div class="dsh-cmdk-empty">没有找到匹配的指令或话题</div>'
            : groups.map((g) => `
                <div class="dsh-cmdk-group">
                    <div class="dsh-cmdk-group__title">${escapeHtml(g.title)}</div>
                    ${g.list.map((item) => `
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
                    `).join('')}
                </div>
            `).join('');

        // Preserve input focus when re-rendering list
        let inputEl = dialog.querySelector('#dshCmdkInput');
        if (!inputEl) {
            dialog.innerHTML = `
                <div class="dsh-cmdk-search">
                    <span class="material-symbols-outlined" aria-hidden="true">search</span>
                    <input id="dshCmdkInput" type="text" placeholder="搜索话题、学科或指令…" autocomplete="off" />
                    <kbd>Esc</kbd>
                </div>
                <div id="dshCmdkResults" class="dsh-cmdk-results" role="listbox"></div>
                <div class="dsh-cmdk-footer">
                    <span><kbd>↑</kbd><kbd>↓</kbd> 选择 · <kbd>Enter</kbd> 执行 · <kbd>Ctrl+/</kbd> 快捷键</span>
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
    }

    async function runItem(item) {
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
