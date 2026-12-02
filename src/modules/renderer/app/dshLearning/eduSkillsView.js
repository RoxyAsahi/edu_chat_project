/**
 * UniStudy Education Pedagogy Skills & Multi-Agent Teaching Team UI Controller.
 * - Clean ZCode-calibrated modal with two tabs:
 *   1) 学科讲法（built-in + user/teacher custom SKILL.md skills powered by ctx.skills）
 *   2) 教研会诊（multi-agent teaching team presets + live roster & shared task board）
 * - Live collapsible TeamDock strip rendered above the composer when a team is active.
 */

import {
    EDU_TEAM_PRESETS,
    buildEduTeamPrompt,
    buildSkillActivationPrompt,
    collectSkillSubjectTags,
    filterEduSkills,
    summarizeAgentTeamProjection,
} from './eduSkillsModel.js';
import { escapeHtml, unwrapIpc } from './dshLearningConstants.js';

function statusBadgeMeta(status = '') {
    switch (status) {
        case 'running': return { label: '工作中', cls: 'is-running' };
        case 'provisioning': return { label: '筹备中', cls: 'is-running' };
        case 'completed': return { label: '已完成', cls: 'is-done' };
        case 'in_progress': return { label: '进行中', cls: 'is-running' };
        case 'failed': return { label: '失败', cls: 'is-error' };
        case 'pending': return { label: '待认领', cls: 'is-idle' };
        default: return { label: '待命', cls: 'is-idle' };
    }
}

export function createEduSkillsController({
    chatAPI,
    ui,
    documentObj = document,
    onFillComposer = () => {},
    getActiveContext = () => ({}),
} = {}) {
    let modalEl = null;
    let activeTab = 'skills'; // 'skills' | 'team'
    let skillsCache = [];
    let skillsRootPath = '';
    let activeSubjectTag = '全部';
    let searchQuery = '';
    let expandedSkillName = '';
    let expandedSkillBody = '';
    let showCreateForm = false;
    let editingSkill = null;
    let teamTopicDraft = '';
    let activeTeamSnapshot = null;
    let teamDockEl = null;
    let teamDockExpanded = true;

    async function fetchSkills() {
        if (typeof chatAPI?.dshListSkills !== 'function') {
            return [];
        }
        try {
            const res = unwrapIpc(await chatAPI.dshListSkills());
            skillsCache = Array.isArray(res?.skills) ? res.skills : [];
            skillsRootPath = String(res?.skillsRoot || '');
        } catch (_err) {
            // Keep existing cache on transient error
        }
        return skillsCache;
    }

    async function fetchSkillBody(name) {
        if (typeof chatAPI?.dshGetSkill !== 'function' || !name) return '';
        try {
            const res = unwrapIpc(await chatAPI.dshGetSkill({ name }));
            return String(res?.skill?.content || '');
        } catch (_err) {
            return '';
        }
    }

    function ensureModal() {
        if (modalEl && documentObj.body.contains(modalEl)) {
            return modalEl;
        }
        modalEl = documentObj.createElement('div');
        modalEl.id = 'eduSkillsModal';
        modalEl.className = 'edu-skills-modal hidden';
        modalEl.setAttribute('role', 'dialog');
        modalEl.setAttribute('aria-modal', 'true');
        modalEl.setAttribute('aria-label', '学科讲法与教研会诊');
        modalEl.innerHTML = `
            <div class="edu-skills-modal__backdrop" data-edu-close></div>
            <div class="edu-skills-modal__dialog">
                <header class="edu-skills-modal__header">
                    <div class="edu-skills-modal__title-wrap">
                        <h3>学科讲法与教研会诊</h3>
                        <span class="edu-skills-modal__sub">按需加载学科教研方法，或召集多位学科助手协同解题</span>
                    </div>
                    <div class="edu-skills-modal__tabs" role="tablist">
                        <button type="button" role="tab" class="edu-skills-modal__tab is-active" data-edu-tab="skills" aria-selected="true">学科讲法</button>
                        <button type="button" role="tab" class="edu-skills-modal__tab" data-edu-tab="team" aria-selected="false">教研会诊</button>
                    </div>
                    <button type="button" class="edu-skills-modal__close" data-edu-close aria-label="关闭">×</button>
                </header>
                <div class="edu-skills-modal__body" data-edu-body></div>
            </div>
        `;
        documentObj.body.appendChild(modalEl);

        modalEl.addEventListener('click', (event) => {
            if (event.target?.closest?.('[data-edu-close]')) {
                close();
                return;
            }
            const tabBtn = event.target?.closest?.('[data-edu-tab]');
            if (tabBtn) {
                activeTab = tabBtn.dataset.eduTab === 'team' ? 'team' : 'skills';
                syncHeaderTabs();
                renderBody();
            }
        });

        documentObj.addEventListener('keydown', (event) => {
            if (event.key === 'Escape' && modalEl && !modalEl.classList.contains('hidden')) {
                close();
            }
        });

        return modalEl;
    }

    function syncHeaderTabs() {
        if (!modalEl) return;
        modalEl.querySelectorAll('[data-edu-tab]').forEach((btn) => {
            const active = btn.dataset.eduTab === activeTab;
            btn.classList.toggle('is-active', active);
            btn.setAttribute('aria-selected', active ? 'true' : 'false');
        });
    }

    function renderSkillsTab(bodyEl) {
        const tags = collectSkillSubjectTags(skillsCache);
        const filtered = filterEduSkills(skillsCache, { query: searchQuery, subjectTag: activeSubjectTag });

        const formHtml = showCreateForm
            ? `
                <form class="edu-skill-form" data-edu-skill-form>
                    <div class="edu-skill-form__head">
                        <strong>${editingSkill ? `编辑讲法：${escapeHtml(editingSkill.title)}` : '新建自定义学科讲法'}</strong>
                        <button type="button" class="edu-btn-ghost" data-edu-cancel-form>取消</button>
                    </div>
                    <div class="edu-skill-form__grid">
                        <label>
                            <span>讲法名称</span>
                            <input type="text" name="title" required placeholder="例如：圆锥曲线设而不求五步法" value="${escapeHtml(editingSkill?.title || '')}" />
                        </label>
                        <label>
                            <span>英文标识（唯一）</span>
                            <input type="text" name="name" required placeholder="例如：conic-section-steps" value="${escapeHtml(editingSkill?.name || '')}" ${editingSkill ? 'readonly' : ''} />
                        </label>
                        <label>
                            <span>适用学科</span>
                            <input type="text" name="subjectTag" placeholder="数学 / 物理 / 英语…" value="${escapeHtml(editingSkill?.subjectTag || '自定义')}" />
                        </label>
                        <label>
                            <span>适用时机</span>
                            <input type="text" name="whenToUse" placeholder="遇到什么题型时自动启用" value="${escapeHtml(editingSkill?.whenToUse || '')}" />
                        </label>
                    </div>
                    <label class="edu-skill-form__full">
                        <span>一句话简介</span>
                        <input type="text" name="description" required placeholder="概括这套方法的核心拆题步骤" value="${escapeHtml(editingSkill?.description || '')}" />
                    </label>
                    <label class="edu-skill-form__full">
                        <span>详细教研规范（支持分段与步骤列表）</span>
                        <textarea name="content" rows="5" required placeholder="# 拆题流程&#10;1. 先提取关键条件...&#10;2. 引导我列出第一步转化...">${escapeHtml(editingSkill?.content || '')}</textarea>
                    </label>
                    <div class="edu-skill-form__foot">
                        <span class="edu-skill-form__hint">保存后将立即生效，并自动同步到本地教研目录</span>
                        <button type="submit" class="edu-btn-primary">保存讲法</button>
                    </div>
                </form>
            `
            : '';

        const cardsHtml = filtered.length === 0
            ? '<div class="edu-skills-empty">没有找到匹配的学科讲法，试试清空筛选或新建一套自定义讲法。</div>'
            : filtered.map((skill) => {
                const isExpanded = expandedSkillName === skill.name;
                return `
                    <article class="edu-skill-card ${isExpanded ? 'is-expanded' : ''}" data-edu-skill-card="${escapeHtml(skill.name)}">
                        <div class="edu-skill-card__top">
                            <div class="edu-skill-card__badges">
                                <span class="edu-pill edu-pill--subject">${escapeHtml(skill.subjectTag || '教研')}</span>
                                <span class="edu-pill ${skill.source === 'custom' ? 'edu-pill--custom' : 'edu-pill--builtin'}">${skill.source === 'custom' ? '自定义' : '内置教研'}</span>
                            </div>
                            <code class="edu-skill-card__slug">${escapeHtml(skill.name)}</code>
                        </div>
                        <h4 class="edu-skill-card__title">${escapeHtml(skill.title || skill.name)}</h4>
                        <p class="edu-skill-card__desc">${escapeHtml(skill.description || '')}</p>
                        ${skill.whenToUse ? `<div class="edu-skill-card__when">适用：${escapeHtml(skill.whenToUse)}</div>` : ''}
                        ${isExpanded ? `<pre class="edu-skill-card__body">${escapeHtml(expandedSkillBody || '加载中…')}</pre>` : ''}
                        <div class="edu-skill-card__foot">
                            <div class="edu-skill-card__actions">
                                <button type="button" class="edu-btn-ghost" data-edu-preview="${escapeHtml(skill.name)}">${isExpanded ? '收起细则' : '查看细则'}</button>
                                ${skill.editable ? `<button type="button" class="edu-btn-ghost" data-edu-edit="${escapeHtml(skill.name)}">编辑</button>` : ''}
                                ${skill.editable ? `<button type="button" class="edu-btn-ghost edu-btn-danger" data-edu-delete="${escapeHtml(skill.name)}">删除</button>` : ''}
                            </div>
                            <button type="button" class="edu-btn-primary" data-edu-use="${escapeHtml(skill.name)}">立即使用</button>
                        </div>
                    </article>
                `;
            }).join('');

        bodyEl.innerHTML = `
            <div class="edu-skills-toolbar">
                <div class="edu-skills-tags" role="tablist" aria-label="按学科筛选">
                    ${tags.map((tag) => `
                        <button type="button" class="edu-tag-chip ${tag === activeSubjectTag ? 'is-active' : ''}" data-edu-tag="${escapeHtml(tag)}">${escapeHtml(tag)}</button>
                    `).join('')}
                </div>
                <div class="edu-skills-tools-right">
                    <input type="search" class="edu-skills-search" data-edu-search placeholder="搜索讲法或题型…" value="${escapeHtml(searchQuery)}" />
                    <button type="button" class="edu-btn-primary" data-edu-new-skill>＋ 新建讲法</button>
                </div>
            </div>
            ${formHtml}
            <div class="edu-skills-grid">${cardsHtml}</div>
            ${skillsRootPath ? `<div class="edu-skills-foot">自定义讲法存放目录：<code>${escapeHtml(skillsRootPath)}</code>（支持教师直接放入讲法文件共享给全班）</div>` : ''}
        `;

        const searchEl = bodyEl.querySelector('[data-edu-search]');
        searchEl?.addEventListener('input', () => {
            searchQuery = searchEl.value;
            const grid = bodyEl.querySelector('.edu-skills-grid');
            if (!grid) return;
            const nextList = filterEduSkills(skillsCache, { query: searchQuery, subjectTag: activeSubjectTag });
            grid.innerHTML = nextList.length === 0
                ? '<div class="edu-skills-empty">没有找到匹配的学科讲法。</div>'
                : nextList.map((skill) => `
                    <article class="edu-skill-card" data-edu-skill-card="${escapeHtml(skill.name)}">
                        <div class="edu-skill-card__top">
                            <div class="edu-skill-card__badges">
                                <span class="edu-pill edu-pill--subject">${escapeHtml(skill.subjectTag || '教研')}</span>
                                <span class="edu-pill ${skill.source === 'custom' ? 'edu-pill--custom' : 'edu-pill--builtin'}">${skill.source === 'custom' ? '自定义' : '内置教研'}</span>
                            </div>
                            <code class="edu-skill-card__slug">${escapeHtml(skill.name)}</code>
                        </div>
                        <h4 class="edu-skill-card__title">${escapeHtml(skill.title || skill.name)}</h4>
                        <p class="edu-skill-card__desc">${escapeHtml(skill.description || '')}</p>
                        ${skill.whenToUse ? `<div class="edu-skill-card__when">适用：${escapeHtml(skill.whenToUse)}</div>` : ''}
                        <div class="edu-skill-card__foot">
                            <div class="edu-skill-card__actions">
                                <button type="button" class="edu-btn-ghost" data-edu-preview="${escapeHtml(skill.name)}">查看细则</button>
                                ${skill.editable ? `<button type="button" class="edu-btn-ghost" data-edu-edit="${escapeHtml(skill.name)}">编辑</button>` : ''}
                                ${skill.editable ? `<button type="button" class="edu-btn-ghost edu-btn-danger" data-edu-delete="${escapeHtml(skill.name)}">删除</button>` : ''}
                            </div>
                            <button type="button" class="edu-btn-primary" data-edu-use="${escapeHtml(skill.name)}">立即使用</button>
                        </div>
                    </article>
                `).join('');
            bindSkillCardActions(bodyEl);
        });

        bodyEl.querySelectorAll('[data-edu-tag]').forEach((btn) => {
            btn.addEventListener('click', () => {
                activeSubjectTag = btn.dataset.eduTag || '全部';
                renderBody();
            });
        });

        bodyEl.querySelector('[data-edu-new-skill]')?.addEventListener('click', () => {
            editingSkill = null;
            showCreateForm = !showCreateForm;
            renderBody();
        });

        bodyEl.querySelector('[data-edu-cancel-form]')?.addEventListener('click', () => {
            editingSkill = null;
            showCreateForm = false;
            renderBody();
        });

        bodyEl.querySelector('[data-edu-skill-form]')?.addEventListener('submit', async (event) => {
            event.preventDefault();
            const fd = new FormData(event.currentTarget);
            const payload = {
                name: String(fd.get('name') || '').trim(),
                title: String(fd.get('title') || '').trim(),
                subjectTag: String(fd.get('subjectTag') || '自定义').trim(),
                whenToUse: String(fd.get('whenToUse') || '').trim(),
                description: String(fd.get('description') || '').trim(),
                content: String(fd.get('content') || '').trim(),
            };
            try {
                const raw = await chatAPI.dshSaveCustomSkill(payload);
                if (raw?.ok === false || raw?.success === false) {
                    throw new Error(raw.error || '保存失败');
                }
                const data = unwrapIpc(raw);
                if (Array.isArray(data?.skills)) {
                    skillsCache = data.skills;
                } else {
                    await fetchSkills();
                }
                showCreateForm = false;
                editingSkill = null;
                expandedSkillName = payload.name;
                expandedSkillBody = payload.content;
                ui?.showToastNotification?.(`已保存学科讲法「${payload.title || payload.name}」`, 'success');
                renderBody();
            } catch (err) {
                ui?.showToastNotification?.(`保存失败：${err?.message || '请检查输入'}`, 'error');
            }
        });

        bindSkillCardActions(bodyEl);
    }

    function bindSkillCardActions(bodyEl) {
        bodyEl.querySelectorAll('[data-edu-preview]').forEach((btn) => {
            btn.addEventListener('click', async () => {
                const name = btn.dataset.eduPreview || '';
                if (!name) return;
                if (expandedSkillName === name) {
                    expandedSkillName = '';
                    expandedSkillBody = '';
                    renderBody();
                    return;
                }
                expandedSkillName = name;
                expandedSkillBody = '正在读取完整教研细则…';
                renderBody();
                expandedSkillBody = await fetchSkillBody(name) || '暂无正文内容。';
                renderBody();
            });
        });

        bodyEl.querySelectorAll('[data-edu-use]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const name = btn.dataset.eduUse || '';
                const skill = skillsCache.find((s) => s.name === name);
                if (!skill) return;
                onFillComposer(buildSkillActivationPrompt(skill));
                close();
                ui?.showToastNotification?.(`已填入「${skill.title}」，补上题目发送即可启用`, 'success');
            });
        });

        bodyEl.querySelectorAll('[data-edu-edit]').forEach((btn) => {
            btn.addEventListener('click', async () => {
                const name = btn.dataset.eduEdit || '';
                const skill = skillsCache.find((s) => s.name === name);
                if (!skill) return;
                const content = await fetchSkillBody(name);
                editingSkill = { ...skill, content };
                showCreateForm = true;
                renderBody();
            });
        });

        bodyEl.querySelectorAll('[data-edu-delete]').forEach((btn) => {
            btn.addEventListener('click', async () => {
                const name = btn.dataset.eduDelete || '';
                if (!name) return;
                try {
                    const raw = await chatAPI.dshDeleteCustomSkill({ name });
                    const data = unwrapIpc(raw);
                    if (Array.isArray(data?.skills)) {
                        skillsCache = data.skills;
                    } else {
                        await fetchSkills();
                    }
                    if (expandedSkillName === name) {
                        expandedSkillName = '';
                        expandedSkillBody = '';
                    }
                    ui?.showToastNotification?.(`已删除自定义讲法「${name}」`, 'success');
                    renderBody();
                } catch (err) {
                    ui?.showToastNotification?.(`删除失败：${err?.message || '未知错误'}`, 'error');
                }
            });
        });
    }

    function renderTeamTab(bodyEl) {
        const liveTeam = summarizeAgentTeamProjection(activeTeamSnapshot);
        const liveHtml = liveTeam
            ? `
                <section class="edu-team-live">
                    <div class="edu-team-live__head">
                        <strong>当前话题协作团实时进度</strong>
                        <span>${liveTeam.memberCount} 位成员 · 已完成 ${liveTeam.completedTasks}/${liveTeam.totalTasks} 项任务</span>
                    </div>
                    <div class="edu-team-live__roster">
                        ${liveTeam.members.map((m) => {
                            const st = statusBadgeMeta(m.status);
                            return `
                                <div class="edu-team-member">
                                    <span class="edu-team-member__dot ${st.cls}"></span>
                                    <strong>${escapeHtml(m.name)}</strong>
                                    <span class="edu-team-member__role">${escapeHtml(m.role)}</span>
                                    <span class="edu-team-member__status ${st.cls}">${st.label}</span>
                                </div>
                            `;
                        }).join('')}
                    </div>
                    ${liveTeam.tasks.length > 0 ? `
                        <div class="edu-team-live__tasks">
                            ${liveTeam.tasks.map((t) => {
                                const st = statusBadgeMeta(t.status);
                                return `
                                    <div class="edu-team-task">
                                        <span class="edu-team-task__status ${st.cls}">${st.label}</span>
                                        <span class="edu-team-task__title">${escapeHtml(t.subject)}</span>
                                        ${t.ownerName ? `<span class="edu-team-task__owner">@${escapeHtml(t.ownerName)}</span>` : ''}
                                    </div>
                                `;
                            }).join('')}
                        </div>
                    ` : ''}
                </section>
            `
            : '';

        bodyEl.innerHTML = `
            ${liveHtml}
            <div class="edu-team-input-bar">
                <label>
                    <span>本次要会诊的难题、章节或作文题目（可选）</span>
                    <input type="text" class="edu-team-topic-input" data-edu-team-topic placeholder="例如：高二物理电磁感应双杆切割问题 / 期中数学导数压轴题" value="${escapeHtml(teamTopicDraft)}" />
                </label>
            </div>
            <div class="edu-team-grid">
                ${EDU_TEAM_PRESETS.map((preset) => `
                    <article class="edu-team-card">
                        <div class="edu-team-card__top">
                            <h4>${escapeHtml(preset.title)}</h4>
                            <span class="edu-pill edu-pill--subject">${escapeHtml(preset.badge)}</span>
                        </div>
                        <p class="edu-team-card__summary">${escapeHtml(preset.summary)}</p>
                        <ul class="edu-team-card__roles">
                            ${preset.roles.map((r) => `
                                <li><strong>${escapeHtml(r.label)}</strong><span>${escapeHtml(r.duty)}</span></li>
                            `).join('')}
                        </ul>
                        <button type="button" class="edu-btn-primary edu-team-card__cta" data-edu-launch-team="${escapeHtml(preset.id)}">发起此教研会诊</button>
                    </article>
                `).join('')}
            </div>
        `;

        const topicInput = bodyEl.querySelector('[data-edu-team-topic]');
        topicInput?.addEventListener('input', () => {
            teamTopicDraft = topicInput.value;
        });

        bodyEl.querySelectorAll('[data-edu-launch-team]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const presetId = btn.dataset.eduLaunchTeam || 'problem-clinic';
                const prompt = buildEduTeamPrompt(presetId, teamTopicDraft);
                onFillComposer(prompt);
                close();
                ui?.showToastNotification?.('已生成教研会诊分工指令，确认题目后发送即可启动协作团', 'success');
            });
        });
    }

    function renderBody() {
        if (!modalEl) return;
        const bodyEl = modalEl.querySelector('[data-edu-body]');
        if (!bodyEl) return;
        if (activeTab === 'team') {
            renderTeamTab(bodyEl);
        } else {
            renderSkillsTab(bodyEl);
        }
    }

    function updateTeamDock(agentTeam) {
        activeTeamSnapshot = agentTeam || null;
        const summary = summarizeAgentTeamProjection(activeTeamSnapshot);
        const goalDock = documentObj.getElementById('dshGoalDock');
        const host = goalDock?.parentElement
            || documentObj.querySelector('.v3-composer-area')
            || documentObj.querySelector('.chat-input-area');
        if (!host) return;

        if (!summary) {
            if (teamDockEl) {
                teamDockEl.remove();
                teamDockEl = null;
            }
            return;
        }

        if (!teamDockEl || !host.contains(teamDockEl)) {
            teamDockEl = documentObj.createElement('div');
            teamDockEl.id = 'eduTeamDock';
            teamDockEl.className = 'edu-team-dock';
            if (goalDock && goalDock.parentElement === host) {
                host.insertBefore(teamDockEl, goalDock);
            } else {
                host.prepend(teamDockEl);
            }
        }

        teamDockEl.innerHTML = `
            <div class="edu-team-dock__head">
                <button type="button" class="edu-team-dock__toggle" data-team-dock-toggle aria-expanded="${teamDockExpanded ? 'true' : 'false'}">
                    <span class="edu-team-dock__pulse ${summary.runningMembers > 0 ? 'is-active' : ''}"></span>
                    <strong>教研会诊协作团</strong>
                    <span class="edu-team-dock__meta">${summary.memberCount} 位成员 · 任务 ${summary.completedTasks}/${summary.totalTasks}</span>
                </button>
                <button type="button" class="edu-btn-ghost" data-team-dock-open>详情</button>
            </div>
            ${teamDockExpanded ? `
                <div class="edu-team-dock__body">
                    <div class="edu-team-dock__pills">
                        ${summary.members.map((m) => {
                            const st = statusBadgeMeta(m.status);
                            return `<span class="edu-team-dock__pill ${st.cls}">${escapeHtml(m.name)} · ${st.label}</span>`;
                        }).join('')}
                    </div>
                    ${summary.tasks.length > 0 ? `
                        <div class="edu-team-dock__tasks">
                            ${summary.tasks.slice(0, 4).map((t) => {
                                const st = statusBadgeMeta(t.status);
                                return `<div class="edu-team-dock__task"><span class="${st.cls}">${st.label}</span><span>${escapeHtml(t.subject)}</span></div>`;
                            }).join('')}
                        </div>
                    ` : ''}
                </div>
            ` : ''}
        `;

        teamDockEl.querySelector('[data-team-dock-toggle]')?.addEventListener('click', () => {
            teamDockExpanded = !teamDockExpanded;
            updateTeamDock(activeTeamSnapshot);
        });
        teamDockEl.querySelector('[data-team-dock-open]')?.addEventListener('click', () => {
            void open('team');
        });
    }

    async function open(tab = 'skills') {
        activeTab = tab === 'team' ? 'team' : 'skills';
        const el = ensureModal();
        syncHeaderTabs();
        el.classList.remove('hidden');
        await fetchSkills();
        const ctxInfo = getActiveContext() || {};
        if (ctxInfo.agentId && ctxInfo.topicId && typeof chatAPI?.dshGetSessionInsights === 'function') {
            try {
                const insights = unwrapIpc(await chatAPI.dshGetSessionInsights(ctxInfo));
                if (insights?.agentTeam) {
                    activeTeamSnapshot = insights.agentTeam;
                }
            } catch (_err) {
                // ignore
            }
        }
        renderBody();
    }

    function close() {
        if (modalEl) {
            modalEl.classList.add('hidden');
        }
    }

    return {
        open,
        close,
        fetchSkills,
        updateTeamDock,
    };
}
