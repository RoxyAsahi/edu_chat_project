/**
 * UniStudy AI Active Memory Center v2 Controller:
 *   1) Editable Core Learner Profile Bar (OneRingMemo + Letta Core Memory, with lock protection)
 *   2) View Switcher: Memory Card Wall <-> Interactive Canvas Neural Association Graph
 *   3) Bi-Temporal Kind Filter Stream (Active Misconception / Resolved / Cross-Topic Insight)
 *   4) StudyDream Consolidation & Pending-Review Approval Drawer
 */

import { createNeuralMemoryGraph } from './neuralMemoryGraph.js';
import { unicoArtHtml } from '../dom/unicoArt.js';

function escapeHtml(text) {
    return String(text || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

const KIND_META = Object.freeze({
    misconception: { label: '易错点', tone: 'warn' },
    concept: { label: '核心知识点', tone: 'info' },
    insight: { label: '规律总结', tone: 'accent' },
    preference: { label: '学习偏好', tone: 'teal' },
    episode: { label: '学习记录', tone: 'neutral' },
});

const PROPOSAL_TYPE_META = Object.freeze({
    merge: { label: '合并重复记录', icon: 'call_merge', tone: 'info' },
    resolve_misconception: { label: '易错点标记已掌握', icon: 'verified', tone: 'success' },
    profile_patch: { label: '更新学生学情档案', icon: 'badge', tone: 'warn' },
    dream_insight: { label: '跨话题规律总结', icon: 'auto_awesome', tone: 'accent' },
});

export function createCognitiveMemoryCenter(deps = {}) {
    const el = deps.el || {};
    const chatAPI = deps.chatAPI || {};
    const ui = deps.ui || { showToastNotification: () => {} };
    const documentObj = deps.documentObj || document;
    const windowObj = deps.windowObj || window;
    const getCurrentSelectedItem = deps.getCurrentSelectedItem || (() => ({ id: '', name: '' }));
    const getActiveAgentFilter = deps.getActiveAgentFilter || (() => 'all');
    const onRefreshDiaryWall = deps.onRefreshDiaryWall || (() => {});

    const state = {
        viewMode: 'cards', // 'cards' | 'graph'
        kindFilter: 'all', // 'all' | 'active_misconception' | 'resolved' | 'insight'
        profileScope: 'subject', // 'subject' | 'global'
        profileEditorOpen: false,
        profilePreviewOpen: false,
        profileHistoryOpen: false,
        lastRemovedItem: null, // { scope, agentId, agentName, section, item, timerId }
        profiles: null,
        entries: [],
        graphData: null,
        selectedGraphNode: null,
        selectedGraphNeighbors: [],
        dreamData: { pendingCount: 0, proposals: [], latestDream: null },
        dreamModalOpen: false,
        dreamRunning: false,
        neuralGraph: null,
    };

    function getActiveAgent() {
        const selected = getCurrentSelectedItem() || {};
        return {
            agentId: String(selected.id || '').trim(),
            agentName: String(selected.name || selected.id || '当前学科').trim(),
        };
    }

    function getCurrentProfileSection() {
        if (!state.profiles) return null;
        const { agentId } = getActiveAgent();
        if (state.profileScope === 'subject' && agentId) {
            return state.profiles.subject || state.profiles.subjects?.[agentId] || {
                label: getActiveAgent().agentName,
                interactionRules: [],
                learningStyle: [],
                currentGoals: [],
                activeWeaknesses: [],
                conqueredMilestones: [],
                customNotes: '',
            };
        }
        return state.profiles.global || {
            label: '跨学科总览',
            interactionRules: [],
            learningStyle: [],
            currentGoals: [],
            activeWeaknesses: [],
            conqueredMilestones: [],
            customNotes: '',
        };
    }

    function countProfileSectionItems(sec) {
        if (!sec || typeof sec !== 'object') return 0;
        return (sec.interactionRules?.length || 0)
            + (sec.learningStyle?.length || 0)
            + (sec.currentGoals?.length || 0)
            + (sec.activeWeaknesses?.length || 0)
            + (sec.conqueredMilestones?.length || 0);
    }

    async function loadProfiles() {
        if (typeof chatAPI.getStudyLearnerProfile !== 'function') return;
        const { agentId, agentName } = getActiveAgent();
        const res = await chatAPI.getStudyLearnerProfile({ agentId, agentName }).catch(() => null);
        if (res?.success) {
            state.profiles = res;
            if (!agentId) {
                state.profileScope = 'global';
            } else if (!state.userPickedProfileScope && state.profileScope === 'subject') {
                const subjectSec = res.subject || res.subjects?.[agentId] || null;
                if (countProfileSectionItems(subjectSec) === 0 && countProfileSectionItems(res.global) > 0) {
                    state.profileScope = 'global';
                }
            }
        }
        renderProfileBanner();
    }

    function filterEntriesBySidebarSubject(entries = []) {
        const filterLabel = String(getActiveAgentFilter() || 'all').trim();
        if (!filterLabel || filterLabel === 'all') return entries;
        return entries.filter((e) => {
            const label = String(e.agentNameSnapshot || e.notebookName || e.subjectSignature || '').trim();
            return label === filterLabel || e.agentId === filterLabel;
        });
    }

    async function loadEntries() {
        if (typeof chatAPI.listStudyLogEntries !== 'function') return;
        const res = await chatAPI.listStudyLogEntries({ scope: 'global', limit: 240 }).catch(() => null);
        const allItems = Array.isArray(res?.items) ? res.items : [];
        state.entries = filterEntriesBySidebarSubject(allItems);
        renderControlStrip();
        renderEntryStream();
    }

    async function loadNeuralGraph() {
        if (typeof chatAPI.getStudyNeuralGraph !== 'function') return;
        const filterLabel = String(getActiveAgentFilter() || 'all').trim();
        const isFiltered = Boolean(filterLabel && filterLabel !== 'all');
        const matchingEntry = isFiltered
            ? state.entries.find((e) => e.agentId)
            : null;
        if (isFiltered && !matchingEntry) {
            state.graphData = {
                nodes: [],
                edges: [],
                stats: { memoryCount: 0, conceptCount: 0, edgeCount: 0 },
            };
        } else {
            const res = await chatAPI.getStudyNeuralGraph({
                agentId: matchingEntry?.agentId || '',
                maxMemories: 75,
                maxConcepts: 36,
            }).catch(() => null);
            if (res?.success) {
                state.graphData = res;
            }
        }
        renderControlStrip();
        if (state.viewMode === 'graph') {
            ensureNeuralGraphInstance();
            state.neuralGraph?.setData(state.graphData || { nodes: [], edges: [] });
            renderGraphInspector();
        }
    }

    async function loadDreamProposals() {
        if (typeof chatAPI.listStudyDreamProposals !== 'function') return;
        const res = await chatAPI.listStudyDreamProposals({}).catch(() => null);
        if (res?.success) {
            state.dreamData = res;
        }
        renderControlStrip();
        if (state.dreamModalOpen) {
            renderDreamModal();
        }
    }

    async function refresh() {
        await Promise.all([
            loadProfiles(),
            loadEntries().then(() => loadNeuralGraph()),
            loadDreamProposals(),
        ]);
    }

    function ensureNeuralGraphInstance() {
        if (state.neuralGraph || !el.cognitiveNeuralCanvas) return;
        state.neuralGraph = createNeuralMemoryGraph({
            canvas: el.cognitiveNeuralCanvas,
            documentObj,
            windowObj,
            onSelectNode: (node, neighbors) => {
                state.selectedGraphNode = node;
                state.selectedGraphNeighbors = neighbors || [];
                renderGraphInspector();
            },
        });
    }

    function renderProfileChipList(items = [], sectionKey = '', emptyText = '还没有记录') {
        if (!Array.isArray(items) || items.length === 0) {
            return `<span class="cog-profile-empty">${escapeHtml(emptyText)}</span>`;
        }
        return items.map((item) => {
            const isWeak = sectionKey === 'activeWeaknesses';
            const isMilestone = sectionKey === 'conqueredMilestones';
            const toneClass = isWeak ? 'is-warn' : (isMilestone ? 'is-success' : 'is-neutral');
            return `
                <span class="cog-profile-pill ${toneClass} ${item.locked ? 'is-locked' : ''}" data-profile-item-id="${escapeHtml(item.id)}">
                    <span class="cog-profile-pill__text">${escapeHtml(item.text)}</span>
                    <button type="button" class="cog-profile-pill__btn" data-profile-lock="${escapeHtml(sectionKey)}::${escapeHtml(item.id)}" title="${item.locked ? '已锁定（AI不可覆盖，点击解锁）' : '点击锁定此条'}">
                        <span class="material-symbols-outlined">${item.locked ? 'lock' : 'lock_open'}</span>
                    </button>
                    ${isWeak ? `
                        <button type="button" class="cog-profile-pill__btn is-promote" data-profile-promote="${escapeHtml(item.id)}" title="标记已攻克并晋升里程碑">
                            <span class="material-symbols-outlined">check_circle</span>
                        </button>
                    ` : ''}
                    <button type="button" class="cog-profile-pill__btn is-remove" data-profile-remove="${escapeHtml(sectionKey)}::${escapeHtml(item.id)}" title="移除">
                        <span class="material-symbols-outlined">close</span>
                    </button>
                </span>
            `;
        }).join('');
    }

    function renderProfileBanner() {
        const host = el.cognitiveProfileBanner;
        if (!host) return;
        const { agentId, agentName } = getActiveAgent();
        const section = getCurrentProfileSection() || {
            interactionRules: [],
            learningStyle: [],
            currentGoals: [],
            activeWeaknesses: [],
            conqueredMilestones: [],
            customNotes: '',
        };
        const totalItems = (section.interactionRules?.length || 0)
            + (section.learningStyle?.length || 0)
            + (section.currentGoals?.length || 0)
            + (section.activeWeaknesses?.length || 0)
            + (section.conqueredMilestones?.length || 0);
        const budget = state.profiles?.ruleCharBudget || { used: 0, max: 1500 };
        const historyList = Array.isArray(state.profiles?.history) ? state.profiles.history : [];
        const promptPreview = String(state.profiles?.promptPreview || '').trim();
        const isPrivacy = windowObj?.__unistudyPrivacyMode === true;

        host.innerHTML = `
            <div class="cog-profile-card">
                <div class="cog-profile-card__head">
                    <div class="cog-profile-card__title-group">
                        <span class="material-symbols-outlined cog-profile-card__icon" aria-hidden="true">psychology</span>
                        <div>
                            <strong>我的学情与讲法偏好</strong>
                            <span class="cog-profile-card__sub">${isPrivacy ? '无痕模式已暂停记忆读写' : '告诉 AI 你习惯的讲法，随时可改可撤回'}</span>
                        </div>
                    </div>
                    <div class="cog-profile-card__controls">
                        <div class="cog-seg" role="tablist" aria-label="档案范围">
                            ${agentId ? `<button type="button" class="cog-seg__btn ${state.profileScope === 'subject' ? 'is-active' : ''}" data-profile-scope="subject">${escapeHtml(agentName)}</button>` : ''}
                            <button type="button" class="cog-seg__btn ${state.profileScope === 'global' || !agentId ? 'is-active' : ''}" data-profile-scope="global">跨学科总览</button>
                        </div>
                        <button type="button" class="cog-btn-subtle ${state.profilePreviewOpen ? 'is-active' : ''}" data-profile-toggle-preview title="查看每次对话首轮实际注入给 AI 的完整记忆原文">
                            <span class="material-symbols-outlined">visibility</span>
                            <span>预览注入</span>
                        </button>
                        <button type="button" class="cog-btn-subtle ${state.profileHistoryOpen ? 'is-active' : ''}" data-profile-toggle-history title="查看最近 10 次档案快照并支持一键回滚">
                            <span class="material-symbols-outlined">timeline</span>
                            <span>历史 (${historyList.length})</span>
                        </button>
                        <button type="button" class="cog-btn-subtle" data-profile-toggle-editor>
                            <span class="material-symbols-outlined">${state.profileEditorOpen ? 'expand_less' : 'add'}</span>
                            <span>${state.profileEditorOpen ? '收起添加' : '添加规则 / 档案'}</span>
                        </button>
                    </div>
                </div>
                <div class="cog-profile-card__rows">
                    <div class="cog-profile-row">
                        <span class="cog-profile-row__label">互动硬规则</span>
                        <div class="cog-profile-row__pills">${renderProfileChipList(section.interactionRules, 'interactionRules', '添加一条首轮 100% 必遵习惯（如：先讲生活例子再推公式）')}</div>
                    </div>
                    <div class="cog-profile-row">
                        <span class="cog-profile-row__label">当前薄弱</span>
                        <div class="cog-profile-row__pills">${renderProfileChipList(section.activeWeaknesses, 'activeWeaknesses', '目前没有需要攻克的薄弱点')}</div>
                    </div>
                    <div class="cog-profile-row">
                        <span class="cog-profile-row__label">已掌握</span>
                        <div class="cog-profile-row__pills">${renderProfileChipList(section.conqueredMilestones, 'conqueredMilestones', '易错点掌握后自动沉淀为成长记录')}</div>
                    </div>
                    ${section.currentGoals?.length ? `
                        <div class="cog-profile-row">
                            <span class="cog-profile-row__label">近期目标</span>
                            <div class="cog-profile-row__pills">${renderProfileChipList(section.currentGoals, 'currentGoals', '还没有设定近期学习目标')}</div>
                        </div>
                    ` : ''}
                    ${(section.learningStyle?.length || totalItems === 0) ? `
                        <div class="cog-profile-row">
                            <span class="cog-profile-row__label">学习偏好</span>
                            <div class="cog-profile-row__pills">${renderProfileChipList(section.learningStyle, 'learningStyle', '点击右侧「添加规则 / 档案」告诉 AI 你喜欢的讲解方式')}</div>
                        </div>
                    ` : ''}
                </div>
                ${state.lastRemovedItem ? `
                    <div class="cog-profile-undo-bar" role="status">
                        <span>已移除「${escapeHtml(state.lastRemovedItem.item?.text || '')}」</span>
                        <button type="button" class="cog-profile-undo-btn" data-profile-undo-remove="true">5 秒内撤销</button>
                    </div>
                ` : ''}
                ${state.profilePreviewOpen ? `
                    <div class="cog-profile-transparent-box" data-profile-preview-box="true">
                        <div class="cog-profile-transparent-box__head">
                            <strong>首轮注入原文预览（AI 实际看到的内容）</strong>
                            <small>${promptPreview.length} 字</small>
                        </div>
                        <pre class="cog-profile-preview-pre">${escapeHtml(promptPreview || '当前还没有可注入的规则或画像条目；添加后首轮对话会自动带入。')}</pre>
                    </div>
                ` : ''}
                ${state.profileHistoryOpen ? `
                    <div class="cog-profile-transparent-box" data-profile-history-box="true">
                        <div class="cog-profile-transparent-box__head">
                            <strong>档案历史快照（保留最近 10 版，可无损回滚）</strong>
                            <small>当前 v${Number(state.profiles?.version || 1)}</small>
                        </div>
                        ${historyList.length === 0 ? '<p class="cog-profile-empty">暂无历史变更快照，首次修改后将自动记录。</p>' : `
                            <ul class="cog-profile-history-list">
                                ${historyList.map((h) => {
                                    const d = h.savedAt ? new Date(h.savedAt) : null;
                                    const ts = d && !Number.isNaN(d.getTime())
                                        ? `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
                                        : '';
                                    return `
                                        <li class="cog-profile-history-row">
                                            <div>
                                                <strong>v${h.version} · ${escapeHtml(h.summary)}</strong>
                                                <small>${escapeHtml(ts)} · 规则 ${h.ruleCount} · 薄弱 ${h.weakCount} · 目标 ${h.goalCount}</small>
                                            </div>
                                            <button type="button" class="cog-btn-subtle" data-profile-rollback="${h.version}">回滚到此版</button>
                                        </li>
                                    `;
                                }).join('')}
                            </ul>
                        `}
                    </div>
                ` : ''}
                ${state.profileEditorOpen ? `
                    <form class="cog-profile-editor" data-profile-add-form>
                        <select name="section" class="cog-profile-editor__select" aria-label="档案分区">
                            <option value="interactionRules">互动硬规则（首轮 100% 必遵）</option>
                            <option value="learningStyle">学习偏好 / 讲解风格</option>
                            <option value="activeWeaknesses">当前待攻关易错点</option>
                            <option value="currentGoals">近期学习目标</option>
                            <option value="conqueredMilestones">已掌握记录</option>
                        </select>
                        <input name="text" class="cog-profile-editor__input" type="text" placeholder="例如：先用生活例子讲直觉，再写推导，最后留 1 道变式题不直接给答案…" required />
                        <label class="cog-profile-editor__lock">
                            <input name="locked" type="checkbox" checked />
                            <span>必遵 / 锁定</span>
                        </label>
                        <button type="submit" class="cog-btn-primary">添加</button>
                    </form>
                ` : ''}
            </div>
        `;
        windowObj?.unistudyLucideIcons?.render?.(host);
    }

    function renderControlStrip() {
        const host = el.cognitiveMemoryBar;
        if (!host) return;
        const activeMisCount = state.entries.filter((e) => e.memoryKind === 'misconception' && (e.lifecycle?.status || 'active') === 'active').length;
        const resolvedCount = state.entries.filter((e) => (e.lifecycle?.status || 'active') === 'resolved').length;
        const insightCount = state.entries.filter((e) => e.memoryKind === 'insight').length;
        const nodeCount = state.graphData?.nodes?.length || 0;
        const pendingCount = Number(state.dreamData?.pendingCount || 0);

        host.innerHTML = `
            <div class="cog-bar">
                <div class="cog-seg" role="tablist" aria-label="记忆视图切换">
                    <button type="button" class="cog-seg__btn ${state.viewMode === 'cards' ? 'is-active' : ''}" data-cog-view="cards">
                        <span class="material-symbols-outlined">view_agenda</span>
                        <span>记忆卡片</span>
                    </button>
                    <button type="button" class="cog-seg__btn ${state.viewMode === 'graph' ? 'is-active' : ''}" data-cog-view="graph">
                        <span class="material-symbols-outlined">hub</span>
                        <span>知识关联图谱${nodeCount > 0 ? ` (${nodeCount})` : ''}</span>
                    </button>
                </div>

                ${state.viewMode === 'cards' ? `
                    <div class="cog-filter-pills" role="group" aria-label="错题与状态筛选">
                        <button type="button" class="cog-pill ${state.kindFilter === 'all' ? 'is-active' : ''}" data-cog-filter="all">全部记录</button>
                        <button type="button" class="cog-pill ${state.kindFilter === 'active_misconception' ? 'is-active' : ''}" data-cog-filter="active_misconception">活跃易错 ${activeMisCount > 0 ? `(${activeMisCount})` : ''}</button>
                        <button type="button" class="cog-pill ${state.kindFilter === 'resolved' ? 'is-active' : ''}" data-cog-filter="resolved">已掌握 ${resolvedCount > 0 ? `(${resolvedCount})` : ''}</button>
                        <button type="button" class="cog-pill ${state.kindFilter === 'insight' ? 'is-active' : ''}" data-cog-filter="insight">规律总结 ${insightCount > 0 ? `(${insightCount})` : ''}</button>
                    </div>
                ` : `
                    <div class="cog-graph-legend">
                        <span class="cog-legend-dot is-anchor">核心知识点</span>
                        <span class="cog-legend-dot is-warn">活跃易错</span>
                        <span class="cog-legend-dot is-success">已掌握</span>
                        <span class="cog-legend-dot is-info">学习记录</span>
                    </div>
                `}

                <button type="button" class="cog-dream-btn ${pendingCount > 0 ? 'has-pending' : ''}" data-cog-open-dream>
                    <span class="material-symbols-outlined">auto_fix_high</span>
                    <span>整理记忆</span>
                    ${pendingCount > 0 ? `<span class="cog-dream-badge">${pendingCount}</span>` : ''}
                </button>
            </div>
        `;
    }

    function renderEntryStream() {
        const streamEl = el.cognitiveEntryStream;
        const wallCardsEl = el.diaryWallCards;
        const graphStageEl = el.cognitiveNeuralGraphStage;
        if (!streamEl || !wallCardsEl || !graphStageEl) return;

        if (state.viewMode === 'graph') {
            wallCardsEl.classList.add('hidden');
            streamEl.classList.add('hidden');
            graphStageEl.classList.remove('hidden');
            ensureNeuralGraphInstance();
            state.neuralGraph?.resize();
            state.neuralGraph?.setData(state.graphData || { nodes: [], edges: [] });
            renderGraphInspector();
            return;
        }

        graphStageEl.classList.add('hidden');
        if (state.kindFilter === 'all') {
            streamEl.classList.add('hidden');
            wallCardsEl.classList.remove('hidden');
            return;
        }

        wallCardsEl.classList.add('hidden');
        streamEl.classList.remove('hidden');

        const filtered = state.entries.filter((entry) => {
            const status = entry.lifecycle?.status || 'active';
            if (state.kindFilter === 'active_misconception') {
                return entry.memoryKind === 'misconception' && status === 'active';
            }
            if (state.kindFilter === 'resolved') {
                return status === 'resolved';
            }
            if (state.kindFilter === 'insight') {
                return entry.memoryKind === 'insight' && status !== 'superseded';
            }
            return true;
        });

        if (filtered.length === 0) {
            streamEl.innerHTML = `
                <div class="empty-list-state empty-list-state--art">
                    ${unicoArtHtml('memory', 'sm')}
                    <strong>这一类还没有记忆</strong>
                    <span>多聊几次，或做完一次「伴学复盘整理」，记下的要点就会出现在这里。</span>
                </div>
            `;
            return;
        }

        streamEl.innerHTML = filtered.map((entry) => {
            const kindInfo = KIND_META[entry.memoryKind] || KIND_META.episode;
            const status = entry.lifecycle?.status || 'active';
            const anchors = Array.isArray(entry.anchors) ? entry.anchors : [];
            const preview = String(entry.contentMarkdown || '')
                .replace(/^\[?\d{2}:\d{2}\]?\s*/m, '')
                .replace(/\[@!?[^\]]+\]\s*/g, '')
                .replace(/(?:^|\n)Tags?:\s*.+$/im, '')
                .trim();

            return `
                <article class="cog-entry-card ${status === 'resolved' ? 'is-resolved' : ''}" data-cog-entry-id="${escapeHtml(entry.id)}">
                    <div class="cog-entry-card__head">
                        <div class="cog-entry-card__badges">
                            <span class="cog-badge is-${kindInfo.tone}">${escapeHtml(kindInfo.label)}</span>
                            <span class="cog-badge ${status === 'resolved' ? 'is-success' : 'is-neutral'}">${status === 'resolved' ? '已攻克' : '活跃中'}</span>
                            <span class="cog-entry-card__meta">${escapeHtml(entry.notebookName || '默认')} · ${escapeHtml(entry.dateKey || '')}</span>
                        </div>
                        <span class="cog-entry-card__recall">唤醒 ${Number(entry.recallCount || 0)} 次</span>
                    </div>
                    <p class="cog-entry-card__body">${escapeHtml(preview.slice(0, 260))}${preview.length > 260 ? '…' : ''}</p>
                    ${entry.lifecycle?.resolutionEvidence ? `<div class="cog-entry-card__evidence">掌握依据：${escapeHtml(entry.lifecycle.resolutionEvidence)}</div>` : ''}
                    <div class="cog-entry-card__foot">
                        <div class="cog-entry-card__tags">
                            ${anchors.map((a) => `<span class="cog-anchor-chip ${a.strong ? 'is-strong' : ''}">${a.strong ? '@!' : '@'}${escapeHtml(a.label)}</span>`).join('')}
                            ${(entry.tags || []).slice(0, 5).map((t) => `<span class="cog-tag-chip">#${escapeHtml(t)}</span>`).join('')}
                        </div>
                        <div class="cog-entry-card__actions">
                            ${status === 'active' ? `
                                <button type="button" class="cog-btn-subtle is-success" data-cog-resolve-entry="${escapeHtml(entry.id)}" data-cog-entry-agent="${escapeHtml(entry.agentId || '')}" data-cog-entry-topic="${escapeHtml(entry.topicId || '')}">
                                    <span class="material-symbols-outlined">check_circle</span>
                                    <span>标记已攻克</span>
                                </button>
                            ` : `
                                <button type="button" class="cog-btn-subtle" data-cog-reopen-entry="${escapeHtml(entry.id)}" data-cog-entry-agent="${escapeHtml(entry.agentId || '')}" data-cog-entry-topic="${escapeHtml(entry.topicId || '')}">
                                    <span>恢复活跃</span>
                                </button>
                            `}
                            <button type="button" class="cog-btn-subtle" data-cog-locate-graph="mem:${escapeHtml(entry.id)}">
                                <span class="material-symbols-outlined">hub</span>
                                <span>云图定位</span>
                            </button>
                        </div>
                    </div>
                </article>
            `;
        }).join('');
    }

    function renderGraphInspector() {
        const panel = el.cognitiveGraphInspector;
        if (!panel) return;
        const node = state.selectedGraphNode;
        const stats = state.graphData?.stats || {};

        if (!node) {
            panel.innerHTML = `
                <div class="cog-graph-inspector__empty">
                    <strong>点击任意节点查看关联脉络</strong>
                    <p>当前图谱包含 <b>${Number(stats.memoryCount || 0)}</b> 条学习记忆、<b>${Number(stats.conceptCount || 0)}</b> 个知识点、<b>${Number(stats.edgeCount || 0)}</b> 条共现关联边。</p>
                    <p class="cog-graph-inspector__hint">滚轮缩放 · 拖动画布平移 · 拖动节点重排</p>
                </div>
            `;
            return;
        }

        const isMemory = node.nodeType === 'memory';
        const status = node.lifecycleStatus || 'active';
        const neighborsHtml = state.selectedGraphNeighbors.slice(0, 8).map(({ node: nb, hop }) => `
            <button type="button" class="cog-neighbor-chip" data-cog-select-node="${escapeHtml(nb.id)}">
                <span class="cog-neighbor-chip__hop">${hop}跳</span>
                <span>${escapeHtml(nb.label)}</span>
            </button>
        `).join('');

        panel.innerHTML = `
            <div class="cog-graph-inspector__card">
                <div class="cog-graph-inspector__head">
                    <span class="cog-badge ${isMemory ? (status === 'resolved' ? 'is-success' : 'is-warn') : 'is-accent'}">
                        ${isMemory ? (status === 'resolved' ? '已掌握记忆' : (KIND_META[node.memoryKind]?.label || '学习记忆')) : (node.strongAnchor ? '核心知识点' : '关联知识点')}
                    </span>
                    <button type="button" class="cog-profile-pill__btn" data-cog-clear-node aria-label="关闭节点详情">
                        <span class="material-symbols-outlined">close</span>
                    </button>
                </div>
                <h4>${escapeHtml(node.label)}</h4>
                ${isMemory ? `
                    <div class="cog-graph-inspector__meta">${escapeHtml(node.notebookName || '默认')} · ${escapeHtml(node.dateKey || '')} · 引用 ${Number(node.recallCount || 0)} 次${node.retrievability !== null && node.retrievability !== undefined && Number.isFinite(Number(node.retrievability)) ? ` · 记忆保持率 ${Math.round(Number(node.retrievability) * 100)}%` : ''}</div>
                    <p class="cog-graph-inspector__snippet">${escapeHtml(node.snippet || '')}</p>
                    ${status === 'active' ? `
                        <button type="button" class="cog-btn-primary cog-btn-full" data-cog-resolve-entry="${escapeHtml(node.entryId)}" data-cog-entry-agent="${escapeHtml(node.agentId || '')}" data-cog-entry-topic="${escapeHtml(node.topicId || '')}">
                            标记为「已掌握」
                        </button>
                    ` : ''}
                ` : `
                    <div class="cog-graph-inspector__meta">出现 ${Number(node.occurrences || 0)} 次 · 关联 ${Number(node.degree || 0)} 项</div>
                `}
                ${neighborsHtml ? `
                    <div class="cog-graph-inspector__neighbors">
                        <span class="cog-profile-row__label">关联知识点</span>
                        <div class="cog-neighbor-list">${neighborsHtml}</div>
                    </div>
                ` : ''}
            </div>
        `;
    }

    function renderDreamModal() {
        const body = el.cognitiveDreamContent;
        if (!body) return;
        const proposals = Array.isArray(state.dreamData?.proposals) ? state.dreamData.proposals : [];
        const pending = proposals.filter((p) => p.status === 'pending_review');
        const history = proposals.filter((p) => p.status !== 'pending_review').slice(0, 8);
        const latestDream = state.dreamData?.latestDream || null;

        const cleanPreview = (raw, maxLen) => {
            const text = String(raw || '').trim();
            if (text.length <= maxLen) return text;
            let cut = text.slice(0, maxLen);
            // Avoid slicing in the middle of an ASCII word (e.g. "wat" from "watch")
            if (/[A-Za-z0-9]$/.test(cut) && /^[A-Za-z0-9]/.test(text.slice(maxLen))) {
                cut = cut.replace(/[A-Za-z0-9]+$/, '').trimEnd();
            }
            return `${cut.replace(/[,，、;；:\s]+$/, '')}…`;
        };

        const renderProposalCard = (prop) => {
            const meta = PROPOSAL_TYPE_META[prop.type] || { label: prop.type, icon: 'auto_awesome', tone: 'neutral' };
            const isPending = prop.status === 'pending_review';
            let diffHtml = '';
            if (prop.type === 'merge' && Array.isArray(prop.sourceEntries)) {
                diffHtml = `
                    <div class="cog-dream-diff">
                        <div class="cog-dream-diff__col">
                            <span>待合并源记忆 (${prop.sourceEntries.length})</span>
                            ${prop.sourceEntries.map((s) => `<pre>${escapeHtml(cleanPreview(s.contentMarkdown, 160))}</pre>`).join('')}
                        </div>
                        <div class="cog-dream-diff__col is-next">
                            <span>合并后建议</span>
                            <pre>${escapeHtml(cleanPreview(prop.proposedContent, 260))}</pre>
                        </div>
                    </div>
                `;
            } else if (prop.type === 'resolve_misconception') {
                diffHtml = `
                    <div class="cog-dream-diff">
                        <div class="cog-dream-diff__col is-next">
                            <span>毕业依据与晋升里程碑</span>
                            <pre>${escapeHtml(prop.resolutionEvidence || '')}\n→ 晋升里程碑：${escapeHtml(prop.milestoneText || '')}</pre>
                        </div>
                    </div>
                `;
            } else if (prop.type === 'profile_patch' && prop.patch) {
                diffHtml = `
                    <div class="cog-dream-diff">
                        <div class="cog-dream-diff__col is-next">
                            <span>拟写入学习者核心画像</span>
                            <pre>${escapeHtml(prop.patch.text || '')}</pre>
                        </div>
                    </div>
                `;
            } else if (prop.type === 'dream_insight') {
                diffHtml = `
                    <div class="cog-dream-diff">
                        <div class="cog-dream-diff__col is-next">
                            <span>跨话题洞察内容</span>
                            <pre>${escapeHtml(prop.proposedContent || '')}</pre>
                        </div>
                    </div>
                `;
            }

            return `
                <article class="cog-dream-card ${isPending ? 'is-pending' : 'is-reviewed'}">
                    <div class="cog-dream-card__head">
                        <span class="cog-badge is-${meta.tone}">
                            <span class="material-symbols-outlined">${meta.icon}</span>
                            ${escapeHtml(meta.label)}
                        </span>
                        <span class="cog-dream-card__status">${isPending ? '待你审批' : (prop.status === 'approved' ? '✅ 已生效' : '已忽略')}</span>
                    </div>
                    <h4>${escapeHtml(prop.title || '整理建议')}</h4>
                    <p class="cog-dream-card__rationale">${escapeHtml(prop.rationale || '')}</p>
                    ${diffHtml}
                    ${isPending ? `
                        <div class="cog-dream-card__actions">
                            <button type="button" class="cog-btn-primary" data-dream-approve="${escapeHtml(prop.id)}">批准并生效</button>
                            <button type="button" class="cog-btn-subtle" data-dream-reject="${escapeHtml(prop.id)}">忽略</button>
                        </div>
                    ` : ''}
                </article>
            `;
        };

        body.innerHTML = `
            <div class="cog-dream-toolbar">
                <div>
                    <strong>课后记忆整理 · 人工确认防误改</strong>
                    <p>自动扫描重复记录、核对已复习达标的旧错题与高频薄弱项；需你点击批准后才会正式生效。</p>
                </div>
                <button type="button" class="cog-btn-primary" data-dream-run-now ${state.dreamRunning ? 'disabled' : ''}>
                    <span class="material-symbols-outlined">auto_fix_high</span>
                    <span>${state.dreamRunning ? '正在扫描整理…' : '立即扫描整理'}</span>
                </button>
            </div>
            ${latestDream?.narrative ? `
                <div class="cog-dream-narrative">
                    <span class="material-symbols-outlined">summarize</span>
                    <div>
                        <strong>最近一次整理摘要</strong>
                        <p>${escapeHtml(latestDream.narrative)}</p>
                    </div>
                </div>
            ` : ''}
            <div class="cog-dream-section">
                <h5>待确认建议 (${pending.length})</h5>
                ${pending.length > 0
                    ? pending.map(renderProposalCard).join('')
                    : '<div class="empty-list-state"><strong>现在没有需要你确认的整理建议</strong><span>点右上角「立即扫描整理」，会帮你找出重复的记录、已经掌握的易错点和可以补充的学习档案。</span></div>'}
            </div>
            ${history.length > 0 ? `
                <div class="cog-dream-section">
                    <h5>最近处理记录</h5>
                    ${history.map(renderProposalCard).join('')}
                </div>
            ` : ''}
        `;
    }

    function openDreamDrawer() {
        state.dreamModalOpen = true;
        el.cognitiveDreamModal?.classList.remove('hidden');
        el.cognitiveDreamModal?.setAttribute('aria-hidden', 'false');
        renderDreamModal();
        void loadDreamProposals();
    }

    function closeDreamDrawer() {
        state.dreamModalOpen = false;
        el.cognitiveDreamModal?.classList.add('hidden');
        el.cognitiveDreamModal?.setAttribute('aria-hidden', 'true');
    }

    function setViewMode(mode = 'cards') {
        state.viewMode = mode === 'graph' ? 'graph' : 'cards';
        renderControlStrip();
        renderEntryStream();
    }

    function focusNodeByEntryId(entryId = '') {
        if (!entryId) return;
        setViewMode('graph');
        setTimeout(() => {
            state.neuralGraph?.selectNodeById(`mem:${entryId}`);
        }, 80);
    }

    async function handleSetLifecycle(entryId, agentId, topicId, status) {
        if (!entryId || typeof chatAPI.setStudyMemoryLifecycle !== 'function') return;
        const res = await chatAPI.setStudyMemoryLifecycle({
            entryId,
            agentId,
            topicId,
            status,
            resolutionEvidence: status === 'resolved' ? '学习者在主动记忆中心确认已攻克' : '',
            promoteMilestone: status === 'resolved',
        });
        if (!res?.success) {
            ui.showToastNotification(`状态更新失败：${res?.error || '未知错误'}`, 'error');
            return;
        }
        ui.showToastNotification(status === 'resolved' ? '已标记为「已攻克」并同步至核心画像里程碑。' : '已恢复为活跃攻关状态。', 'success');
        await refresh();
        onRefreshDiaryWall();
    }

    function bindEvents() {
        // Profile banner delegated actions
        el.cognitiveProfileBanner?.addEventListener('click', async (event) => {
            const target = event.target instanceof Element ? event.target : null;
            if (!target) return;

            const scopeBtn = target.closest('[data-profile-scope]');
            if (scopeBtn) {
                state.profileScope = scopeBtn.getAttribute('data-profile-scope') || 'global';
                state.userPickedProfileScope = true;
                renderProfileBanner();
                return;
            }
            if (target.closest('[data-profile-toggle-editor]')) {
                state.profileEditorOpen = !state.profileEditorOpen;
                renderProfileBanner();
                return;
            }
            if (target.closest('[data-profile-toggle-preview]')) {
                state.profilePreviewOpen = !state.profilePreviewOpen;
                if (state.profilePreviewOpen) state.profileHistoryOpen = false;
                renderProfileBanner();
                return;
            }
            if (target.closest('[data-profile-toggle-history]')) {
                state.profileHistoryOpen = !state.profileHistoryOpen;
                if (state.profileHistoryOpen) state.profilePreviewOpen = false;
                renderProfileBanner();
                return;
            }
            const rollbackBtn = target.closest('[data-profile-rollback]');
            if (rollbackBtn) {
                const version = Number(rollbackBtn.getAttribute('data-profile-rollback') || 0);
                if (version > 0) {
                    const res = await chatAPI.patchStudyLearnerProfile?.({
                        op: 'rollback_snapshot',
                        version,
                        source: 'manual',
                    });
                    if (res?.success || res?.applied) {
                        ui.showToastNotification(`已回滚档案至 v${version} 快照（原状态已自动备份）。`, 'success');
                        await loadProfiles();
                    }
                }
                return;
            }
            if (target.closest('[data-profile-undo-remove]')) {
                const pending = state.lastRemovedItem;
                if (pending) {
                    clearTimeout(pending.timerId);
                    state.lastRemovedItem = null;
                    await chatAPI.patchStudyLearnerProfile?.({
                        scope: pending.scope,
                        agentId: pending.agentId,
                        agentName: pending.agentName,
                        section: pending.section,
                        op: 'add',
                        text: pending.item?.text || '',
                        locked: Boolean(pending.item?.locked),
                        source: 'manual',
                    });
                    ui.showToastNotification('已撤销删除，恢复该条目。', 'success');
                    await loadProfiles();
                }
                return;
            }
            const lockBtn = target.closest('[data-profile-lock]');
            if (lockBtn) {
                const [section, itemId] = String(lockBtn.getAttribute('data-profile-lock') || '').split('::');
                const { agentId, agentName } = getActiveAgent();
                await chatAPI.patchStudyLearnerProfile?.({
                    scope: state.profileScope,
                    agentId,
                    agentName,
                    section,
                    op: 'toggle_lock',
                    itemId,
                    source: 'manual',
                });
                await loadProfiles();
                return;
            }
            const promoteBtn = target.closest('[data-profile-promote]');
            if (promoteBtn) {
                const itemId = promoteBtn.getAttribute('data-profile-promote') || '';
                const { agentId, agentName } = getActiveAgent();
                await chatAPI.patchStudyLearnerProfile?.({
                    scope: state.profileScope,
                    agentId,
                    agentName,
                    op: 'promote_milestone',
                    itemId,
                    evidence: '学习者手动确认攻克',
                    source: 'manual',
                });
                ui.showToastNotification('已晋升为「已攻克里程碑」！', 'success');
                await loadProfiles();
                return;
            }
            const removeBtn = target.closest('[data-profile-remove]');
            if (removeBtn) {
                const [section, itemId] = String(removeBtn.getAttribute('data-profile-remove') || '').split('::');
                const { agentId, agentName } = getActiveAgent();
                const currentSec = getCurrentProfileSection();
                const foundItem = (currentSec?.[section] || []).find((it) => it?.id === itemId);
                await chatAPI.patchStudyLearnerProfile?.({
                    scope: state.profileScope,
                    agentId,
                    agentName,
                    section,
                    op: 'remove',
                    itemId,
                    source: 'manual',
                });
                if (foundItem) {
                    if (state.lastRemovedItem?.timerId) clearTimeout(state.lastRemovedItem.timerId);
                    const timerId = setTimeout(() => {
                        state.lastRemovedItem = null;
                        renderProfileBanner();
                    }, 5200);
                    state.lastRemovedItem = {
                        scope: state.profileScope,
                        agentId,
                        agentName,
                        section,
                        item: foundItem,
                        timerId,
                    };
                }
                await loadProfiles();
            }
        });

        el.cognitiveProfileBanner?.addEventListener('submit', async (event) => {
            const form = event.target instanceof Element ? event.target.closest('[data-profile-add-form]') : null;
            if (!form) return;
            event.preventDefault();
            const fd = new FormData(form);
            const section = String(fd.get('section') || 'learningStyle');
            const text = String(fd.get('text') || '').trim();
            const locked = fd.get('locked') !== null;
            if (!text) return;
            const { agentId, agentName } = getActiveAgent();
            const res = await chatAPI.patchStudyLearnerProfile?.({
                scope: state.profileScope,
                agentId,
                agentName,
                section,
                op: 'add',
                text,
                locked,
                source: 'manual',
            });
            if (res?.success) {
                state.profileEditorOpen = false;
                ui.showToastNotification('已更新学习者核心画像。', 'success');
                await loadProfiles();
            }
        });

        // Control strip delegated actions
        el.cognitiveMemoryBar?.addEventListener('click', (event) => {
            const target = event.target instanceof Element ? event.target : null;
            if (!target) return;
            const viewBtn = target.closest('[data-cog-view]');
            if (viewBtn) {
                setViewMode(viewBtn.getAttribute('data-cog-view') || 'cards');
                return;
            }
            const filterBtn = target.closest('[data-cog-filter]');
            if (filterBtn) {
                state.kindFilter = filterBtn.getAttribute('data-cog-filter') || 'all';
                renderControlStrip();
                renderEntryStream();
                return;
            }
            if (target.closest('[data-cog-open-dream]')) {
                openDreamDrawer();
            }
        });

        // Entry stream actions
        el.cognitiveEntryStream?.addEventListener('click', (event) => {
            const target = event.target instanceof Element ? event.target : null;
            if (!target) return;
            const resolveBtn = target.closest('[data-cog-resolve-entry]');
            if (resolveBtn) {
                void handleSetLifecycle(
                    resolveBtn.getAttribute('data-cog-resolve-entry'),
                    resolveBtn.getAttribute('data-cog-entry-agent'),
                    resolveBtn.getAttribute('data-cog-entry-topic'),
                    'resolved',
                );
                return;
            }
            const reopenBtn = target.closest('[data-cog-reopen-entry]');
            if (reopenBtn) {
                void handleSetLifecycle(
                    reopenBtn.getAttribute('data-cog-reopen-entry'),
                    reopenBtn.getAttribute('data-cog-entry-agent'),
                    reopenBtn.getAttribute('data-cog-entry-topic'),
                    'active',
                );
                return;
            }
            const locateBtn = target.closest('[data-cog-locate-graph]');
            if (locateBtn) {
                const nodeId = locateBtn.getAttribute('data-cog-locate-graph') || '';
                setViewMode('graph');
                setTimeout(() => state.neuralGraph?.selectNodeById(nodeId), 80);
            }
        });

        // Graph toolbar & inspector actions
        el.cognitiveGraphResetBtn?.addEventListener('click', () => {
            state.neuralGraph?.resetView();
        });
        el.cognitiveGraphInspector?.addEventListener('click', (event) => {
            const target = event.target instanceof Element ? event.target : null;
            if (!target) return;
            if (target.closest('[data-cog-clear-node]')) {
                state.neuralGraph?.selectNodeById('');
                return;
            }
            const selectBtn = target.closest('[data-cog-select-node]');
            if (selectBtn) {
                state.neuralGraph?.selectNodeById(selectBtn.getAttribute('data-cog-select-node') || '');
                return;
            }
            const resolveBtn = target.closest('[data-cog-resolve-entry]');
            if (resolveBtn) {
                void handleSetLifecycle(
                    resolveBtn.getAttribute('data-cog-resolve-entry'),
                    resolveBtn.getAttribute('data-cog-entry-agent'),
                    resolveBtn.getAttribute('data-cog-entry-topic'),
                    'resolved',
                );
            }
        });

        // StudyDream drawer actions
        el.cognitiveDreamCloseBtn?.addEventListener('click', closeDreamDrawer);
        el.cognitiveDreamModalBackdrop?.addEventListener('click', closeDreamDrawer);
        el.cognitiveDreamContent?.addEventListener('click', async (event) => {
            const target = event.target instanceof Element ? event.target : null;
            if (!target) return;
            if (target.closest('[data-dream-run-now]') && !state.dreamRunning) {
                state.dreamRunning = true;
                renderDreamModal();
                try {
                    const res = await chatAPI.runStudyDreamConsolidation?.({});
                    if (res?.success) {
                        ui.showToastNotification(`复盘整理完成，生成 ${res.createdProposals?.length || 0} 条待审批建议。`, 'success');
                    } else {
                        ui.showToastNotification(`复盘整理失败：${res?.error || '未知错误'}`, 'error');
                    }
                } finally {
                    state.dreamRunning = false;
                    await loadDreamProposals();
                }
                return;
            }
            const approveBtn = target.closest('[data-dream-approve]');
            if (approveBtn) {
                const id = approveBtn.getAttribute('data-dream-approve');
                const res = await chatAPI.approveStudyDreamProposal?.({ proposalId: id });
                if (res?.success) {
                    ui.showToastNotification('提案已批准生效，记忆库已更新。', 'success');
                    await refresh();
                    onRefreshDiaryWall();
                }
                return;
            }
            const rejectBtn = target.closest('[data-dream-reject]');
            if (rejectBtn) {
                const id = rejectBtn.getAttribute('data-dream-reject');
                await chatAPI.rejectStudyDreamProposal?.({ proposalId: id });
                ui.showToastNotification('已忽略该提案，原记忆保持不变。', 'info');
                await loadDreamProposals();
            }
        });
    }

    return {
        bindEvents,
        refresh,
        setViewMode,
        focusNodeByEntryId,
        openDreamDrawer,
        closeDreamDrawer,
        redrawGraph: () => state.neuralGraph?.redraw(),
        destroy: () => state.neuralGraph?.destroy(),
    };
}
