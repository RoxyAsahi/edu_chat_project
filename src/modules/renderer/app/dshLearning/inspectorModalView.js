/**
 * DeepSeek Harness (dsh) Inspector Modal View:
 *  - Runtime Status & Cordis Plugin Architecture (Core / UniStudy / VCP)
 *  - Session Trajectory Timeline (JSONL events + Subagent/Workflow telemetry)
 *  - VCP TagMemo V9.1 Wave Recall & Bridge Hub
 */
import {
    escapeHtml,
    iconHtml,
    renderInlineRichText,
    unwrapIpc,
} from './dshLearningConstants.js';
import { unicoArtHtml } from '../dom/unicoArt.js';
import {
    buildTrajectoryWaterfallMarkup,
    filterTrajectoryEvents,
} from './trajectoryWaterfallModel.js';
import { formatSessionDurationMs } from './eduSkillsModel.js';

function formatPct(value) {
    return value == null ? '—' : `${Math.round(value * 100)}%`;
}

/**
 * "互动实验效果": per lab, time and interactions, and review accuracy in the
 * 20 minutes after use vs. answers with no lab before them. Correlation only.
 */
export function buildLabEffectivenessMarkup(summary) {
    const labs = Array.isArray(summary?.labs) ? summary.labs : [];
    const baseline = summary?.baseline || {};
    const rowsHtml = labs.length > 0
        ? labs.map((lab) => `
            <div class="dsh-traj-row" data-lab-effect="${escapeHtml(lab.labKey)}">
                <span class="dsh-traj-badge is-tool">${escapeHtml(lab.inline ? '对话实验' : '内置实验')}</span>
                <span class="dsh-traj-detail"><strong>${escapeHtml(lab.label)}</strong> · 操作 ${Number(lab.interactions) || 0} 次 · 约 ${Number(lab.activeMinutes) || 0} 分钟 · 之后答题 ${Number(lab.followupCorrect) || 0}/${Number(lab.followupCount) || 0}（${formatPct(lab.followupAccuracy)}）· ${escapeHtml(lab.verdict || '')}</span>
            </div>
        `).join('')
        : `<div class="dsh-empty-card dsh-empty-card--art">${unicoArtHtml('lab', 'sm')}<span>还没有实验操作记录。在对话里让 AI 做一个可拖动的小实验，用完后做几道题，这里就会显示效果。</span></div>`;
    const baselineLine = Number(baseline.count) > 0
        ? `没用实验时的答题正确率：${formatPct(baseline.accuracy)}（${Number(baseline.correct) || 0}/${Number(baseline.count) || 0}）。`
        : '还没有不用实验时的答题记录可作对比。';
    return `
        <div class="dsh-inspector-section" data-lab-effectiveness="true">
            <h4 class="ui-inline-heading">${iconHtml('analytics')}<span>互动实验效果（实验后 20 分钟内的答题）</span></h4>
            <div class="dsh-traj-list dsh-traj-list--compact">${rowsHtml}</div>
            <p class="dsh-lab-effect-note">${escapeHtml(baselineLine)}只是相关性参考，样本少时别当结论。</p>
        </div>
    `;
}

export function buildWaveRecallResultMarkup(res) {
    if (!res) {
        return '<div class="vcp-wave-placeholder">点击上方快捷测试或输入查询词，实测本机学习记忆的「闲聊过滤」与「关键词 + 知识点关联」检索效果。</div>';
    }
    const gate = res.idfGate || {};
    const gateBadge = gate.passed
        ? `<span class="vcp-gate-badge vcp-gate-badge--pass">${iconHtml('check_circle')}<span>学习问题已放行 · 关键词区分度 ${gate.maxIdf ?? 0}</span></span>`
        : `<span class="vcp-gate-badge vcp-gate-badge--block">${iconHtml('shield_check')}<span>已过滤日常寒暄 · 不触发无关旧记忆</span></span>`;
    const seedHtml = (res.wave?.seedTags || []).length > 0
        ? (res.wave.seedTags || []).map((t) => `<span class="vcp-tag-pill vcp-tag-pill--seed">${iconHtml('sprout')}<span>${escapeHtml(t.tag)}</span> <em>${t.energy}</em></span>`).join('')
        : '<span class="dsh-muted">无直接命中标签</span>';
    const emergentHtml = (res.wave?.emergentTags || []).length > 0
        ? (res.wave.emergentTags || []).map((t) => `<span class="vcp-tag-pill vcp-tag-pill--emergent" title="${escapeHtml(t.fromTag ? `${t.fromTag} → ${t.tag}` : t.tag)}">${iconHtml('waves')}<span>${t.fromTag ? `${escapeHtml(t.fromTag)}→` : ''}${escapeHtml(t.tag)}</span> <em>${t.energy}</em></span>`).join('')
        : '<span class="dsh-muted">无关联扩展标签</span>';
    const hitsHtml = (res.hits || []).length > 0
        ? (res.hits || []).slice(0, 4).map((h, i) => `
            <div class="vcp-wave-hit">
                <div class="vcp-wave-hit__head">
                    <span class="fsrs-recall-rank">#${i + 1}</span>
                    <strong>[${escapeHtml(h.subject)}] ${escapeHtml(h.title)}</strong>
                    <span class="fsrs-recall-score">综合分 ${(h.fusedScore * 100).toFixed(1)}</span>
                </div>
                <div class="vcp-wave-mini-bars">
                    <span>关键词 ${(h.bm25Score * 100).toFixed(0)}%</span>
                    <div class="vcp-mini-track"><i class="vcp-mini-fill--bm25" style="width:${Math.round(h.bm25Score * 100)}%"></i></div>
                    <span>关联度 ${(h.waveEnergy * 100).toFixed(0)}%</span>
                    <div class="vcp-mini-track"><i class="vcp-mini-fill--wave" style="width:${Math.round(h.waveEnergy * 100)}%"></i></div>
                </div>
                <p>${renderInlineRichText(h.content)}</p>
            </div>
        `).join('')
        : `<div class="vcp-wave-empty">${gate.passed ? '当前学习记录里还没有与这句话直接相关的旧记忆。' : '这句话是日常寒暄，已自动跳过旧记忆检索。'}</div>`;

    return `
        <div class="vcp-wave-result">
            <div class="vcp-wave-gate-row">${gateBadge}</div>
            <div class="vcp-wave-tags-grid">
                <div><small>直接命中知识点</small><div class="dsh-chip-wrap">${seedHtml}</div></div>
                <div><small>关联带出知识点</small><div class="dsh-chip-wrap">${emergentHtml}</div></div>
            </div>
            <div class="vcp-wave-hits">${hitsHtml}</div>
        </div>
    `;
}

export function createInspectorModalController({
    chatAPI,
    documentObj,
    getEl,
    getActiveContextParams,
    syncIcons,
    showToast,
    handleExportJsonl,
}) {
    let inspectorTab = 'runtime';
    let vcpWaveQuery = '圆锥 直径';
    let vcpWaveResult = null;
    let trajectoryWaterfallMode = 'sequence';
    let trajectorySearchQuery = '';

    function closeInspectorModal() {
        const modal = getEl('dshInspectorModal');
        modal?.classList.add('hidden');
        modal?.setAttribute('aria-hidden', 'true');
    }

    async function openInspectorModal(initialTab = null) {
        if (initialTab === 'runtime' || initialTab === 'trajectory' || initialTab === 'vcp') {
            inspectorTab = initialTab;
        }
        const modal = getEl('dshInspectorModal');
        const body = getEl('dshInspectorBody');
        if (!modal || !body) return;
        modal.classList.remove('hidden');
        modal.setAttribute('aria-hidden', 'false');
        body.innerHTML = `<div class="dsh-empty-card dsh-empty-card--art">${unicoArtHtml('working', 'sm')}<span>正在读取学习状态和插件…</span></div>`;

        const [statusRes, pluginsRes] = await Promise.all([
            chatAPI?.dshGetStatus?.(getActiveContextParams()),
            chatAPI?.dshListPlugins?.(),
        ]);
        const status = unwrapIpc(statusRes);
        const pluginCatalog = unwrapIpc(pluginsRes) || status?.vcpPlugins || null;
        if (!status) {
            body.innerHTML = `<div class="dsh-empty-card dsh-empty-card--art">${unicoArtHtml('oops', 'sm')}<span>暂时没读到学习状态，稍等片刻再打开试试。</span></div>`;
            if (statusRes?.error) console.warn('[inspector] status unavailable:', statusRes.error);
            return;
        }

        if (inspectorTab === 'vcp' && !vcpWaveResult && chatAPI?.dshWaveRecall) {
            vcpWaveResult = unwrapIpc(await chatAPI.dshWaveRecall({ query: vcpWaveQuery }));
        }

        const trajectoryData = inspectorTab === 'trajectory' && chatAPI?.dshGetSessionTrajectory
            ? unwrapIpc(await chatAPI.dshGetSessionTrajectory(getActiveContextParams()))
            : null;

        const tabsHeaderHtml = `
            <div class="dsh-inspector-tabs" role="tablist">
                <button type="button" class="dsh-inspector-tab ${inspectorTab === 'runtime' ? 'dsh-inspector-tab--active' : ''}" data-inspector-tab="runtime" role="tab" aria-selected="${inspectorTab === 'runtime'}">
                    ${iconHtml('bolt')}<span>引擎状态 (${status.mountedPlugins?.length || 42} 插件)</span>
                </button>
                <button type="button" class="dsh-inspector-tab ${inspectorTab === 'trajectory' ? 'dsh-inspector-tab--active' : ''}" data-inspector-tab="trajectory" role="tab" aria-selected="${inspectorTab === 'trajectory'}">
                    ${iconHtml('timeline')}<span>会话轨迹瀑布</span>
                </button>
                <button type="button" class="dsh-inspector-tab ${inspectorTab === 'vcp' ? 'dsh-inspector-tab--active' : ''}" data-inspector-tab="vcp" role="tab" aria-selected="${inspectorTab === 'vcp'}">
                    ${iconHtml('search')}<span>记忆检索实测</span>
                </button>
            </div>
        `;

        if (inspectorTab === 'trajectory') {
            const rawEvents = Array.isArray(trajectoryData?.events) ? trajectoryData.events : [];
            const filteredEvents = filterTrajectoryEvents(rawEvents, trajectorySearchQuery);
            const telemetryEvents = Array.isArray(trajectoryData?.telemetryEvents) ? trajectoryData.telemetryEvents : [];
            const renderTrajRows = (list) => (list.length > 0
                ? list.map((evt) => {
                    const kind = String(evt.type || 'event');
                    const badgeCls = evt.isError
                        ? 'is-error'
                        : kind.startsWith('tool/')
                            ? 'is-tool'
                            : (kind.startsWith('compaction/') || kind.startsWith('plan/') || kind.startsWith('todo/') || kind.startsWith('subagent/') || kind.startsWith('goal/') || kind.startsWith('feedback/'))
                                ? 'is-workflow'
                                : kind.startsWith('user/')
                                    ? 'is-user'
                                    : 'is-assistant';
                    const durBadge = Number.isFinite(Number(evt.durationMs)) && Number(evt.durationMs) > 0
                        ? `<span class="dsh-traj-dur">${escapeHtml(formatSessionDurationMs(evt.durationMs))}</span>`
                        : '';
                    return `
                        <div class="dsh-traj-row" data-traj-seq="${evt.seq ?? 0}">
                            <span class="dsh-traj-seq">#${evt.seq ?? 0}</span>
                            <span class="dsh-traj-badge ${badgeCls}">${escapeHtml(evt.toolName ? `${kind} · ${evt.toolName}` : kind)}</span>
                            <span class="dsh-traj-detail">${escapeHtml(evt.detail || '—')}</span>
                            ${durBadge}
                        </div>
                    `;
                }).join('')
                : `<div class="dsh-empty-card dsh-empty-card--art">${unicoArtHtml('timeline', 'sm')}<span>${rawEvents.length > 0 ? '没有找到匹配的事件，试试换个关键词。' : '这个话题还没有学习记录。发一条消息、让助手用工具或开启计划模式后，这里会按时间显示每一步。'}</span></div>`);

            const waterfallHtml = buildTrajectoryWaterfallMarkup({
                events: rawEvents,
                sessionStats: trajectoryData?.sessionStats || null,
                feedbackSummary: trajectoryData?.feedbackSummary || null,
                mode: trajectoryWaterfallMode,
                query: trajectorySearchQuery,
            });

            const telemetryHtml = telemetryEvents.length > 0
                ? telemetryEvents.slice(0, 12).map((item) => `
                    <div class="dsh-traj-row">
                        <span class="dsh-traj-badge is-workflow">${escapeHtml(item.type || item.eventType || 'telemetry')}</span>
                        <span class="dsh-traj-detail">${escapeHtml(item.summary || item.message || '')}</span>
                    </div>
                `).join('')
                : `<div class="dsh-empty-card dsh-empty-card--art">${unicoArtHtml('stats', 'sm')}<span>还没有学习统计。多聊几次、做几道题，这里就会记下你每次学了什么。</span></div>`;

            const labEffectHtml = buildLabEffectivenessMarkup(trajectoryData?.labEffectiveness);

            body.innerHTML = `
                ${tabsHeaderHtml}
                <div data-wf-host>${waterfallHtml}</div>
                ${labEffectHtml}
                <div class="dsh-inspector-section">
                    <h4 class="ui-inline-heading">${iconHtml('timeline')}<span>当前话题 DSH JSONL 事件流（Session: ${escapeHtml(trajectoryData?.sessionId || '未建立')} · seq=${trajectoryData?.seq ?? 0} · 活跃节点=${trajectoryData?.surfaceCount ?? 0}）</span></h4>
                    <div class="dsh-traj-list" data-traj-list>${renderTrajRows(filteredEvents)}</div>
                </div>
                <div class="dsh-inspector-section">
                    <h4 class="ui-inline-heading">${iconHtml('analytics')}<span>近期教学、子智能体与记忆遥测事件</span></h4>
                    <div class="dsh-traj-list dsh-traj-list--compact">${telemetryHtml}</div>
                </div>
                <div class="dsh-inspector-actions">
                    <button type="button" class="ghost-button" id="dshTrajRefreshBtn">${iconHtml('refresh')}<span>刷新轨迹</span></button>
                    <button type="button" class="accent-button" id="dshInspectorExportBtn">${iconHtml('download')}<span>导出实证评估日志 (.jsonl)</span></button>
                </div>
            `;
            syncIcons(body);
            const bindWaterfallEvents = () => {
                const wfHost = body.querySelector('[data-wf-host]');
                const listEl = body.querySelector('[data-traj-list]');
                wfHost?.querySelectorAll('[data-wf-mode]').forEach((btn) => {
                    btn.addEventListener('click', () => {
                        trajectoryWaterfallMode = btn.dataset.wfMode === 'duration' ? 'duration' : 'sequence';
                        wfHost.innerHTML = buildTrajectoryWaterfallMarkup({
                            events: rawEvents,
                            sessionStats: trajectoryData?.sessionStats || null,
                            feedbackSummary: trajectoryData?.feedbackSummary || null,
                            mode: trajectoryWaterfallMode,
                            query: trajectorySearchQuery,
                        });
                        bindWaterfallEvents();
                    });
                });
                const searchEl = wfHost?.querySelector('[data-wf-search]');
                searchEl?.addEventListener('input', () => {
                    trajectorySearchQuery = searchEl.value;
                    if (listEl) {
                        listEl.innerHTML = renderTrajRows(filterTrajectoryEvents(rawEvents, trajectorySearchQuery));
                    }
                });
                wfHost?.querySelectorAll('[data-wf-seq]').forEach((bar) => {
                    bar.addEventListener('click', () => {
                        const seq = bar.dataset.wfSeq;
                        const row = listEl?.querySelector(`[data-traj-seq="${seq}"]`);
                        if (!row) return;
                        listEl.querySelectorAll('.dsh-traj-row.is-focused').forEach((r) => r.classList.remove('is-focused'));
                        row.classList.add('is-focused');
                        row.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
                    });
                });
            };
            bindWaterfallEvents();
            getEl('dshTrajRefreshBtn')?.addEventListener('click', () => { void openInspectorModal('trajectory'); });
            getEl('dshInspectorExportBtn')?.addEventListener('click', handleExportJsonl);
        } else if (inspectorTab === 'runtime') {
            const allPlugins = status.mountedPlugins || [];
            const corePlugins = allPlugins.filter((p) => p.startsWith('@deepseek-ai/'));
            const eduPlugins = allPlugins.filter((p) => !p.startsWith('@deepseek-ai/'));
            const renderChips = (arr, cls) => arr.map((p) => `<span class="${cls}">${escapeHtml(p)}</span>`).join('');
            const toolsHtml = (status.registeredTools || []).map((t) => `<span class="dsh-tool-chip">${escapeHtml(t)}</span>`).join('');
            const projJson = status.activeSession?.projection
                ? JSON.stringify(status.activeSession.projection, null, 2)
                : '当前话题尚未发起 dsh 对话（首次发送消息后自动建立 JSONL 会话与 SessionProjection 折叠）。';

            const runtimeSourceLabel = status.dshSource === 'bundled'
                ? `内置自包含运行时 (${status.dshBundledCommit || 'bundled'})`
                : '外部开发覆盖 (external)';

            body.innerHTML = `
                ${tabsHeaderHtml}
                <div class="dsh-inspector-grid">
                    <div class="dsh-inspector-card">
                        <h4 class="ui-inline-heading">${iconHtml('bolt')}<span>运行时引擎</span></h4>
                        <p><strong>${escapeHtml(status.engine)}</strong></p>
                        <p class="dsh-mono">mode: ${escapeHtml(runtimeSourceLabel)}</p>
                        <p class="dsh-mono">dshRoot: ${escapeHtml(status.dshRoot)}</p>
                        <p class="dsh-mono">sessionsRoot: ${escapeHtml(status.sessionsRoot)}</p>
                        <p>活跃 Agent：<strong>${status.liveAgentCount}</strong> · 持久化 JSONL 会话：<strong>${status.persistedSessionCount}</strong></p>
                    </div>
                    <div class="dsh-inspector-card">
                        <h4 class="ui-inline-heading">${iconHtml('analytics')}<span>当前话题 SessionProjection 实时快照</span></h4>
                        <p class="dsh-mono">SessionId: ${escapeHtml(status.activeSession?.sessionId || '未选择话题')} (seq=${status.activeSession?.seq ?? 0})</p>
                        <pre class="dsh-inspector-pre">${escapeHtml(projJson)}</pre>
                    </div>
                </div>
                <div class="dsh-inspector-section">
                    <h4 class="ui-inline-heading">${iconHtml('plug')}<span>已挂载的插件分层 (${allPlugins.length})</span></h4>
                    <div class="dsh-plugin-tiers">
                        <div class="dsh-plugin-tier">
                            <small>核心插件 (${corePlugins.length})</small>
                            <div class="dsh-chip-wrap">${renderChips(corePlugins, 'dsh-plugin-chip')}</div>
                        </div>
                        <div class="dsh-plugin-tier">
                            <small>UniStudy 学习插件 (${eduPlugins.length})</small>
                            <div class="dsh-chip-wrap">${renderChips(eduPlugins, 'dsh-plugin-chip dsh-plugin-chip--edu')}</div>
                        </div>
                    </div>
                </div>
                <div class="dsh-inspector-section">
                    <h4 class="ui-inline-heading">${iconHtml('wrench')}<span>已注册学习工具 (${status.registeredTools?.length || 0})</span></h4>
                    <div class="dsh-chip-wrap">${toolsHtml}</div>
                </div>
                <div class="dsh-inspector-actions">
                    <button type="button" class="ghost-button" id="dshForkSessionBtn">${iconHtml('git_branch')}<span>分叉当前话题探索会话 (ctx.sessions.fork)</span></button>
                    <button type="button" class="accent-button" id="dshInspectorExportBtn">${iconHtml('download')}<span>导出实证评估日志 (.jsonl)</span></button>
                </div>
            `;
            syncIcons(body);

            getEl('dshInspectorExportBtn')?.addEventListener('click', handleExportJsonl);
            getEl('dshForkSessionBtn')?.addEventListener('click', async () => {
                const forkEvent = new CustomEvent('unistudy:fork-session', {
                    cancelable: true,
                    detail: { messageId: '' },
                });
                const notHandled = documentObj.dispatchEvent(forkEvent);
                if (!notHandled) {
                    closeInspectorModal();
                    return;
                }
                const params = getActiveContextParams();
                const forkRes = await chatAPI?.dshForkTopicSession?.(params);
                const forkData = unwrapIpc(forkRes);
                if (forkData?.childSessionId) {
                    showToast(`已成功分叉 dsh 会话分支：${forkData.childSessionId} (继承 seq=${forkData.seq})`, 'success');
                    await openInspectorModal('runtime');
                } else {
                    showToast(forkRes?.error || '分叉失败', 'error');
                }
            });
        } else {
            const vcpList = pluginCatalog?.plugins || [];
            const graphStats = pluginCatalog?.graphStats || { nodeCount: 0, edgeCount: 0, recordCount: 0, diaryCount: 0, topTags: [] };

            const pluginCardsHtml = vcpList.map((p) => `
                <div class="vcp-plugin-card ${p.enabled ? 'vcp-plugin-card--on' : ''}">
                    <div class="vcp-plugin-card__head">
                        <div>
                            <strong>${escapeHtml(p.name)}</strong>
                        </div>
                        <label class="vcp-toggle-switch" title="实时开关插件">
                            <input type="checkbox" data-vcp-toggle-id="${escapeHtml(p.id)}" ${p.enabled ? 'checked' : ''} />
                            <span class="vcp-toggle-track"><span class="vcp-toggle-thumb"></span></span>
                            <span class="vcp-toggle-label">${p.enabled ? '已启用' : '已停用'}</span>
                        </label>
                    </div>
                    <p class="vcp-plugin-card__desc">${escapeHtml(p.description)}</p>
                    <div class="dsh-chip-wrap">
                        ${(p.tools || []).map((t) => `<span class="dsh-tool-chip">${escapeHtml(t)}</span>`).join('')}
                    </div>
                </div>
            `).join('');

            const topTagsHtml = (graphStats.topTags || []).slice(0, 10)
                .map((t) => `<span class="vcp-tag-pill">${escapeHtml(t.tag)} <em>×${t.occurrences}</em></span>`)
                .join('');

            body.innerHTML = `
                ${tabsHeaderHtml}
                <div class="vcp-hub-shell">
                    <div class="vcp-kpi-bar">
                        <span class="ui-inline-meta">${iconHtml('waypoints')}<span>知识点节点：<strong>${graphStats.nodeCount}</strong></span></span>
                        <span class="ui-inline-meta">${iconHtml('shuffle')}<span>共现关联边：<strong>${graphStats.edgeCount}</strong></span></span>
                        <span class="ui-inline-meta">${iconHtml('library')}<span>真实记忆条目：<strong>${graphStats.recordCount}</strong> 条</span></span>
                        <span class="ui-inline-meta">${iconHtml('notebook')}<span>学习日记：<strong>${graphStats.diaryCount ?? 0}</strong> 篇</span></span>
                    </div>

                    <div class="vcp-plugin-grid">${pluginCardsHtml}</div>

                    <section class="vcp-panel-box">
                        <div class="vcp-panel-box__head">
                            <div>
                                <h4 class="ui-inline-heading">${iconHtml('waves')}<span>本地记忆检索与「防闲聊干扰」实测</span></h4>
                                <small>输入任意一句话测试：日常寒暄自动拦截，学习问题会结合关键词和知识点关联找出历史记录</small>
                            </div>
                            <div class="vcp-preset-btns">
                                <button type="button" class="ghost-button vcp-preset-btn" data-wave-preset="好的，谢谢，继续吧">${iconHtml('ban')}<span>测闲聊不打扰</span></button>
                                <button type="button" class="ghost-button vcp-preset-btn" data-wave-preset="圆锥 直径">${iconHtml('cone_3d')}<span>测数学检索</span></button>
                                <button type="button" class="ghost-button vcp-preset-btn" data-wave-preset="一般过去时 did">${iconHtml('history_edu')}<span>测英语检索</span></button>
                            </div>
                        </div>
                        <div class="vcp-wave-form">
                            <input id="vcpWaveQueryInput" class="fsrs-recall-input vcp-wave-input" type="text" value="${escapeHtml(vcpWaveQuery)}" placeholder="输入学习问题或日常寒暄…" />
                            <button type="button" class="accent-button" id="vcpWaveRunBtn">立即测试</button>
                        </div>
                        <div id="vcpWaveResultHost">${buildWaveRecallResultMarkup(vcpWaveResult)}</div>
                        ${topTagsHtml ? `<div class="vcp-top-tags"><span>高频知识点：</span>${topTagsHtml}</div>` : ''}
                    </section>
                </div>
            `;
            syncIcons(body);

            body.querySelectorAll('[data-vcp-toggle-id]').forEach((chk) => {
                chk.addEventListener('change', async () => {
                    const pluginId = chk.getAttribute('data-vcp-toggle-id');
                    const enabled = chk.checked;
                    const toggleRes = await chatAPI?.dshTogglePlugin?.({ pluginId, enabled });
                    if (unwrapIpc(toggleRes)?.updated) {
                        showToast(`已${enabled ? '启用' : '停用'}插件 ${pluginId}`, 'success');
                        await openInspectorModal('vcp');
                    } else {
                        showToast(toggleRes?.error || '插件切换失败', 'error');
                    }
                });
            });

            const runWaveTest = async (queryText) => {
                vcpWaveQuery = String(queryText ?? getEl('vcpWaveQueryInput')?.value ?? '');
                const input = getEl('vcpWaveQueryInput');
                if (input) input.value = vcpWaveQuery;
                const host = getEl('vcpWaveResultHost');
                if (host) host.innerHTML = '<div class="vcp-wave-placeholder">正在检索本地学习记忆与知识点关联…</div>';
                const waveRes = await chatAPI?.dshWaveRecall?.({ query: vcpWaveQuery });
                vcpWaveResult = unwrapIpc(waveRes);
                if (host) {
                    host.innerHTML = buildWaveRecallResultMarkup(vcpWaveResult);
                    syncIcons(host);
                }
            };

            getEl('vcpWaveRunBtn')?.addEventListener('click', () => void runWaveTest());
            getEl('vcpWaveQueryInput')?.addEventListener('keydown', (e) => {
                if (e.key === 'Enter') void runWaveTest();
            });
            body.querySelectorAll('[data-wave-preset]').forEach((btn) => {
                btn.addEventListener('click', () => void runWaveTest(btn.getAttribute('data-wave-preset') || ''));
            });
        }

        body.querySelectorAll('[data-inspector-tab]').forEach((tabBtn) => {
            tabBtn.addEventListener('click', () => {
                const nextTab = tabBtn.getAttribute('data-inspector-tab');
                if (nextTab && nextTab !== inspectorTab) {
                    void openInspectorModal(nextTab);
                }
            });
        });
    }

    return {
        openInspectorModal,
        closeInspectorModal,
    };
}
