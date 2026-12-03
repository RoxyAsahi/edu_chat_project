/**
 * Pure model for the 3-Lane Interactive Trajectory Waterfall Viewer.
 * Directly modeled on `@deepseek-ai/dsh-ui-trajectory` (`timeline.ts`) and ZCode
 * `ModelTrajectoryTimeline` — projecting DSH session events into 3 lanes
 * (Control/Goal · Conversation/LLM · Tools/Collaboration) in both `sequence`
 * and idle-compressed `duration` modes with live keyword search.
 */
import { escapeHtml } from './dshLearningConstants.js';
import { formatSessionDurationMs } from './eduSkillsModel.js';
import { formatFeedbackSummaryBadge } from './messageFeedbackModel.js';

export const TRAJECTORY_LANES = Object.freeze([
    { lane: 0, id: 'control', label: '目标与控制' },
    { lane: 1, id: 'dialogue', label: '对话与推理' },
    { lane: 2, id: 'tools', label: '工具与协作' },
]);

export function classifyTrajectoryLane(type = '') {
    const kind = String(type || '').toLowerCase();
    if (kind.startsWith('tool/') || kind.startsWith('subagent/') || kind.startsWith('team/')) {
        return 2;
    }
    if (kind.startsWith('user/') || kind.startsWith('assistant/')) {
        return 1;
    }
    return 0;
}

export function filterTrajectoryEvents(events = [], query = '') {
    const list = Array.isArray(events) ? events : [];
    const needle = String(query || '').trim().toLowerCase();
    if (!needle) return list;
    return list.filter((evt) => {
        if (!evt || typeof evt !== 'object') return false;
        const hay = [
            `#${evt.seq ?? ''}`,
            evt.type || '',
            evt.toolName || '',
            evt.detail || '',
            evt.turn ? `第${evt.turn}轮` : '',
        ].join(' ').toLowerCase();
        return hay.includes(needle);
    });
}

export function deriveTrajectoryWaterfall(events = [], { mode = 'sequence', query = '' } = {}) {
    const cleanMode = mode === 'duration' ? 'duration' : 'sequence';
    const filtered = filterTrajectoryEvents(events, query);
    // Chronological order (oldest -> newest) for left-to-right waterfall
    const ordered = [...filtered].sort((a, b) => (Number(a?.seq) || 0) - (Number(b?.seq) || 0));

    if (ordered.length === 0) {
        return {
            mode: cleanMode,
            spans: [],
            turnBoundaries: [],
            summary: {
                totalEvents: 0,
                toolEvents: 0,
                errorEvents: 0,
                totalToolMs: 0,
                maxDurationMs: 0,
            },
        };
    }

    let toolEvents = 0;
    let errorEvents = 0;
    let totalToolMs = 0;
    let maxDurationMs = 0;

    const weights = ordered.map((evt) => {
        const lane = classifyTrajectoryLane(evt.type);
        const dur = Number.isFinite(Number(evt.durationMs)) && Number(evt.durationMs) > 0
            ? Number(evt.durationMs)
            : 0;
        if (lane === 2) {
            toolEvents += 1;
            totalToolMs += dur;
        }
        if (evt.isError || String(evt.detail || '').startsWith('[ERR]')) {
            errorEvents += 1;
        }
        if (dur > maxDurationMs) maxDurationMs = dur;
        if (cleanMode === 'duration') {
            // Compress idle gaps: give each instant event a small visible minimum slice
            return Math.max(40, dur);
        }
        return 1;
    });

    const totalWeight = Math.max(1, weights.reduce((acc, w) => acc + w, 0));
    const spans = [];
    const turnBoundaries = [];
    let cursor = 0;
    let lastTurn = null;

    for (let i = 0; i < ordered.length; i += 1) {
        const evt = ordered[i];
        const w = weights[i];
        const leftPct = (cursor / totalWeight) * 100;
        const widthPct = Math.max(1.8, (w / totalWeight) * 100);
        const lane = classifyTrajectoryLane(evt.type);
        const isError = Boolean(evt.isError || String(evt.detail || '').startsWith('[ERR]'));
        const turnNum = Number.isFinite(Number(evt.turn)) && Number(evt.turn) > 0 ? Number(evt.turn) : null;
        if (turnNum !== null && turnNum !== lastTurn) {
            turnBoundaries.push({ turn: turnNum, leftPct: Math.min(98, leftPct) });
            lastTurn = turnNum;
        }
        spans.push({
            seq: evt.seq ?? i,
            type: String(evt.type || 'event'),
            lane,
            turn: turnNum,
            durationMs: Number.isFinite(Number(evt.durationMs)) ? Number(evt.durationMs) : null,
            toolName: String(evt.toolName || ''),
            detail: String(evt.detail || ''),
            isError,
            leftPct: Math.round(leftPct * 100) / 100,
            widthPct: Math.round(Math.min(100 - leftPct, widthPct) * 100) / 100,
        });
        cursor += w;
    }

    return {
        mode: cleanMode,
        spans,
        turnBoundaries,
        summary: {
            totalEvents: ordered.length,
            toolEvents,
            errorEvents,
            totalToolMs,
            maxDurationMs,
        },
    };
}

export function buildTrajectoryWaterfallMarkup({
    events = [],
    sessionStats = null,
    feedbackSummary = null,
    mode = 'sequence',
    query = '',
} = {}) {
    const model = deriveTrajectoryWaterfall(events, { mode, query });
    const turns = Number(sessionStats?.turns) || model.turnBoundaries.length || 0;
    const steps = Number(sessionStats?.steps) || 0;
    const avgTtftMs = Number(sessionStats?.ttftSteps) > 0
        ? Math.round((Number(sessionStats.ttftMs) || 0) / Number(sessionStats.ttftSteps))
        : 0;
    const toolMs = Number(sessionStats?.toolMs) || model.summary.totalToolMs || 0;
    const fbLabel = formatFeedbackSummaryBadge(feedbackSummary);

    const kpiItems = [
        { label: '总轮次', value: String(turns) },
        { label: '执行步数', value: String(steps || model.summary.totalEvents) },
        { label: '平均首字', value: avgTtftMs > 0 ? formatSessionDurationMs(avgTtftMs) : '—' },
        { label: '工具总耗时', value: toolMs > 0 ? formatSessionDurationMs(toolMs) : '0s' },
        { label: '异常事件', value: String(model.summary.errorEvents), warn: model.summary.errorEvents > 0 },
    ];
    if (fbLabel) {
        kpiItems.push({ label: '教学反馈', value: fbLabel.replace(/^讲解认可\s*/, '') });
    }

    const lanesHtml = TRAJECTORY_LANES.map((laneDef) => {
        const laneSpans = model.spans.filter((s) => s.lane === laneDef.lane);
        const barsHtml = laneSpans.map((span) => {
            const titleText = [
                `#${span.seq}`,
                span.toolName || span.type,
                span.durationMs !== null ? formatSessionDurationMs(span.durationMs) : '',
                span.detail ? span.detail.slice(0, 60) : '',
            ].filter(Boolean).join(' · ');
            return `<button type="button" class="dsh-wf-span is-lane-${span.lane} ${span.isError ? 'is-error' : ''}" data-wf-seq="${span.seq}" style="left:${span.leftPct}%;width:${span.widthPct}%" title="${escapeHtml(titleText)}" aria-label="${escapeHtml(titleText)}"></button>`;
        }).join('');
        return `
            <div class="dsh-wf-lane">
                <span class="dsh-wf-lane__label">${escapeHtml(laneDef.label)}</span>
                <div class="dsh-wf-lane__track">
                    ${model.turnBoundaries.map((b) => `<span class="dsh-wf-turn-line" style="left:${b.leftPct}%" title="第 ${b.turn} 轮"></span>`).join('')}
                    ${barsHtml}
                </div>
            </div>
        `;
    }).join('');

    return `
        <section class="dsh-wf-card" aria-label="三泳道会话执行瀑布图">
            <div class="dsh-wf-kpis">
                ${kpiItems.map((k) => `
                    <div class="dsh-wf-kpi ${k.warn ? 'is-warn' : ''}">
                        <span>${escapeHtml(k.label)}</span>
                        <strong>${escapeHtml(k.value)}</strong>
                    </div>
                `).join('')}
            </div>
            <div class="dsh-wf-controls">
                <div class="dsh-wf-modes" role="tablist" aria-label="时间轴视图模式">
                    <button type="button" role="tab" class="dsh-wf-mode-btn ${model.mode === 'sequence' ? 'is-active' : ''}" data-wf-mode="sequence" aria-selected="${model.mode === 'sequence'}">等序全景</button>
                    <button type="button" role="tab" class="dsh-wf-mode-btn ${model.mode === 'duration' ? 'is-active' : ''}" data-wf-mode="duration" aria-selected="${model.mode === 'duration'}">耗时瀑布</button>
                </div>
                <input type="search" class="dsh-wf-search" data-wf-search placeholder="检索事件类型、工具名或内容…" value="${escapeHtml(query)}" />
            </div>
            ${model.spans.length > 0
                ? `<div class="dsh-wf-lanes">${lanesHtml}</div>`
                : '<div class="dsh-wf-empty">当前筛选条件下暂无时间轴片段</div>'}
        </section>
    `;
}
