/**
 * DeepSeek Harness (dsh) Message Block Renderers:
 *  - Native Reasoning Disclosure Bubble (with safe code-preserving Markdown)
 *  - Tool Call Timeline Rows (IN / OUT collapsible cards)
 *  - Assistant Message Icon Actions Bar (Copy / Note / Fork / Regenerate)
 */
import * as contentProcessor from './contentProcessor.js';
import { formatMessageTimestamp } from './domBuilder.js';
import {
    PEDAGOGICAL_FEEDBACK_PRESETS,
    buildFeedbackPayload,
    buildFeedbackRepairPrompt,
} from './app/dshLearning/messageFeedbackModel.js';

const topicMessageFeedbackCache = new Map();

export function hydrateTopicMessageFeedback(agentId, topicId, byMessageId = {}) {
    if (!agentId || !topicId) return;
    const key = `${agentId}::${topicId}`;
    const map = byMessageId && typeof byMessageId === 'object' ? { ...byMessageId } : {};
    topicMessageFeedbackCache.set(key, map);
}

export function getCachedMessageFeedback(agentId, topicId, messageId) {
    if (!agentId || !topicId || !messageId) return null;
    const topicMap = topicMessageFeedbackCache.get(`${agentId}::${topicId}`);
    return topicMap?.[messageId] || null;
}

function escapeHtml(text) {
    return contentProcessor.escapeHtml(text);
}

export const DSH_THINK_ICON_SVG = '<svg class="dsh-disclosure-icon-idle" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5a3 3 0 1 0-5.997.125 4 4 0 0 0-2.526 5.77 4 4 0 0 0 .556 6.588A4 4 0 1 0 12 18Z" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/><path d="M12 5a3 3 0 1 1 5.997.125 4 4 0 0 1 2.526 5.77 4 4 0 0 1-.556 6.588A4 4 0 1 1 12 18Z" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg>';

export const DSH_TOOL_META_MAP = {
    unistudy_kb_search: { label: '检索课本来源', svg: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>' },
    unistudy_math_verify: { label: '数理确定性验算', svg: '<rect width="16" height="20" x="4" y="2" rx="2"/><line x1="8" x2="16" y1="6" y2="6"/><line x1="8" x2="16" y1="10" y2="10"/><path d="M8 14h2"/><path d="M14 14h2"/><path d="M8 18h2"/><path d="M14 18h2"/>' },
    vcp_memo_recall: { label: '记忆联想', svg: '<path d="M2 6c.6.5 1.2 1 2.5 1C7 7 7 5 9.5 5c2.6 0 2.4 2 5 2 2.5 0 2.5-2 5-2 1.3 0 1.9.5 2.5 1"/><path d="M2 12c.6.5 1.2 1 2.5 1 2.5 0 2.5-2 5-2 2.6 0 2.4 2 5 2 2.5 0 2.5-2 5-2 1.3 0 1.9.5 2.5 1"/><path d="M2 18c.6.5 1.2 1 2.5 1 2.5 0 2.5-2 5-2 2.6 0 2.4 2 5 2 2.5 0 2.5-2 5-2 1.3 0 1.9.5 2.5 1"/>' },
    vcp_memo_save: { label: '写入主动记忆', svg: '<path d="M12 20h9"/><path d="M16.376 3.622a1 1 0 0 1 3.002 3.002L7.368 18.635a2 2 0 0 1-.855.506l-2.872.838a.5.5 0 0 1-.62-.62l.838-2.872a2 2 0 0 1 .506-.854z"/>' },
    unistudy_daily_note: { label: '记录学习日记', svg: '<path d="M12 20h9"/><path d="M16.376 3.622a1 1 0 0 1 3.002 3.002L7.368 18.635a2 2 0 0 1-.855.506l-2.872.838a.5.5 0 0 1-.62-.62l.838-2.872a2 2 0 0 1 .506-.854z"/>' },
    unistudy_fsrs_schedule: { label: '更新复习计划', svg: '<path d="M12 5a3 3 0 1 0-5.997.125 4 4 0 0 0-2.526 5.77 4 4 0 0 0 .556 6.588A4 4 0 1 0 12 18Z"/><path d="M9 13a4.5 4.5 0 0 0 3-4"/><path d="M12 13h4"/><path d="M12 18h6a2 2 0 0 1 2 2v1"/>' },
    unistudy_record_lab_telemetry: { label: '同步实验遥测参数', svg: '<path d="M10 2v7.527a2 2 0 0 1-.211.896L4.72 20.55a1 1 0 0 0 .9 1.45h12.76a1 1 0 0 0 .9-1.45l-5.069-10.127A2 2 0 0 1 14 9.527V2"/><path d="M8.5 2h7"/><path d="M7 16h10"/>' },
    todo_write: { label: '更新学习步骤清单', svg: '<path d="M9 6h11"/><path d="M9 12h11"/><path d="M9 18h11"/><path d="M4 6h.01"/><path d="M4 12h.01"/><path d="M4 18h.01"/>' },
    exit_plan_mode: { label: '提交教学计划方案', svg: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/><path d="m9 15 2 2 4-4"/>' },
    ask_user_question: { label: '向学习者发起交互确认', svg: '<circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><path d="M12 17h.01"/>' },
    study_subagent: { label: '委派教研助手', svg: '<path d="M12 8V4H8"/><rect width="16" height="12" x="4" y="8" rx="2"/><path d="M2 14h2"/><path d="M20 14h2"/><path d="M15 13v2"/><path d="M9 13v2"/>' },
    skill: { label: '加载学科讲法', svg: '<path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20"/><path d="m9 10 2 2 4-4"/>' },
    get_goal: { label: '读取学习目标', svg: '<circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/>' },
    create_goal: { label: '建立学习目标', svg: '<circle cx="12" cy="12" r="10"/><path d="M12 8v8"/><path d="M8 12h8"/>' },
    update_goal: { label: '更新目标进度', svg: '<circle cx="12" cy="12" r="10"/><path d="m9 12 2 2 4-4"/>' },
    spawn_teammate: { label: '召集教研专家', svg: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><line x1="19" x2="19" y1="8" y2="14"/><line x1="22" x2="16" y1="11" y2="11"/>' },
    list_agents: { label: '查看教研团队', svg: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>' },
    send_message: { label: '团队协作传信', svg: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>' },
    wait_agent: { label: '等待专家汇报', svg: '<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>' },
    interrupt_agent: { label: '暂停专家任务', svg: '<circle cx="12" cy="12" r="10"/><rect width="6" height="6" x="9" y="9"/>' },
    team_task_create: { label: '拆分共享任务', svg: '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M12 8v8"/><path d="M8 12h8"/>' },
    team_task_list: { label: '读取共享任务板', svg: '<path d="M9 6h11"/><path d="M9 12h11"/><path d="M9 18h11"/><path d="M4 6h.01"/><path d="M4 12h.01"/><path d="M4 18h.01"/>' },
    team_task_get: { label: '查看任务详情', svg: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>' },
    team_task_update: { label: '更新协作任务', svg: '<path d="m9 11 3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/>' },
    study_topic_memo: { label: '渐进翻阅历史话题', svg: '<path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20"/><path d="M8 7h6"/><path d="M8 11h8"/>' },
    study_profile_patch: { label: '更新学习者核心画像', svg: '<path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>' },
};

export function extractReasoningSummaryLine(text = '') {
    const firstNonEmpty = String(text || '')
        .split(/\r?\n/)
        .map((line) => line.replace(/\*\*/g, '').replace(/^#+\s*/, '').trim())
        .find(Boolean) || '';
    return firstNonEmpty.length > 100 ? `${firstNonEmpty.slice(0, 100)}…` : firstNonEmpty;
}

export function formatDshToolDuration(durationMs) {
    const ms = Number(durationMs || 0);
    if (!Number.isFinite(ms) || ms <= 0) return '';
    return ms < 1000 ? `${Math.round(ms)}ms` : `${(ms / 1000).toFixed(1)}s`;
}

export function escapeReasoningMarkdownOutsideCode(text) {
    const raw = String(text || '');
    if (!raw) return '';
    const codeSegmentRegex = /(```[\s\S]*?```|`[^`\n]+`)/g;
    let out = '';
    let lastIndex = 0;
    let match;
    while ((match = codeSegmentRegex.exec(raw)) !== null) {
        if (match.index > lastIndex) {
            out += escapeHtml(raw.slice(lastIndex, match.index));
        }
        out += match[0];
        lastIndex = match.index + match[0].length;
    }
    if (lastIndex < raw.length) {
        out += escapeHtml(raw.slice(lastIndex));
    }
    return out;
}

export function humanizeDshToolSummary(rawSummary = '', rawArgs = null) {
    let candidate = String(rawSummary || '').trim();
    const parseJsonCandidate = (val) => {
        if (!val) return null;
        if (typeof val === 'object') return val;
        const s = String(val).trim();
        if (!s.startsWith('{') && !s.startsWith('[')) return null;
        try {
            return JSON.parse(s);
        } catch (_err) {
            const kv = s.match(/"(?:expression|query|title|topic|name|content|prompt|concept|question)"\s*:\s*"([^"]+)"/i);
            return kv ? { extracted: kv[1] } : null;
        }
    };

    const parsed = parseJsonCandidate(candidate) || (!candidate ? parseJsonCandidate(rawArgs) : null);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        const preferredKeys = ['extracted', 'expression', 'query', 'title', 'topic', 'concept', 'question', 'name', 'content', 'front', 'rule', 'subject', 'prompt'];
        let picked = '';
        for (const key of preferredKeys) {
            const val = parsed[key];
            if (typeof val === 'string' && val.trim()) {
                picked = val.trim();
                break;
            }
            if (Array.isArray(val) && val.length > 0) {
                const first = val[0];
                if (typeof first === 'string' && first.trim()) {
                    picked = first.trim();
                    break;
                }
                if (first && typeof first === 'object') {
                    const sub = first.front || first.title || first.concept || first.question || '';
                    if (typeof sub === 'string' && sub.trim()) {
                        picked = sub.trim();
                        break;
                    }
                }
            }
        }
        if (!picked) {
            const firstStr = Object.values(parsed).find((v) => typeof v === 'string' && v.trim());
            if (firstStr) picked = firstStr.trim();
        }
        candidate = picked;
    } else if (/^\s*\{/.test(candidate)) {
        // Handle truncated JSON strings (e.g. 120-char sliced '{"content":"[@泊松分布] ...')
        const kvMatch = candidate.match(/^\s*\{\s*"[^"]+"\s*:\s*(?:\[\s*)?"([^"]*)/);
        candidate = kvMatch ? kvMatch[1] : '';
    }

    const cleaned = String(candidate || '')
        .replace(/\[@([^\]]+)\]/g, '$1')
        .replace(/^\s*\{[\s\S]*\}\s*$/, '')
        .replace(/\s+/g, ' ')
        .trim();
    return cleaned.length > 56 ? `${cleaned.slice(0, 56)}…` : cleaned;
}

export function buildDshToolTimelineHtml(dshToolEvents = []) {
    if (!Array.isArray(dshToolEvents) || dshToolEvents.length === 0) {
        return '';
    }

    const rows = dshToolEvents.map((evt, idx) => {
        if (!evt || typeof evt !== 'object') return '';
        const name = evt.name || evt.toolName || 'tool';
        const meta = DSH_TOOL_META_MAP[name] || {
            label: name,
            svg: '<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/>',
        };
        const state = evt.isError || evt.status === 'error'
            ? 'error'
            : (evt.status === 'stopped' ? 'stopped' : 'done');
        const durationLabel = formatDshToolDuration(evt.durationMs);
        let inputText = '';
        if (evt.arguments && (typeof evt.arguments !== 'object' || Object.keys(evt.arguments).length > 0)) {
            try {
                inputText = typeof evt.arguments === 'string' ? evt.arguments : JSON.stringify(evt.arguments, null, 2);
            } catch (_err) {
                inputText = String(evt.arguments);
            }
        }
        const outputText = typeof evt.summary === 'string' ? evt.summary.trim() : '';
        const hasBody = Boolean(inputText || outputText);
        const cleanArgSummary = humanizeDshToolSummary(evt.argsSummary || '', evt.arguments);
        const cleanOutLine = humanizeDshToolSummary(outputText.split('\n')[0] || '');
        const summaryDisplay = state === 'error'
            ? (cleanOutLine || cleanArgSummary || '执行失败')
            : (cleanArgSummary || cleanOutLine || '');
        const callId = evt.callId || `tool_row_${idx}`;

        return `
            <div class="dsh-tool-row" data-state="${state}" data-call-id="${escapeHtml(callId)}">
                <button type="button" class="dsh-tool-row__header" ${hasBody ? '' : 'data-non-expandable="true"'} aria-expanded="false">
                    <span class="dsh-tool-row__leading" aria-hidden="true">
                        <svg class="dsh-tool-row__icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${meta.svg}</svg>
                        <svg class="dsh-tool-row__chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="m9 6 6 6-6 6"/></svg>
                    </span>
                    <span class="dsh-tool-row__title">${escapeHtml(meta.label)}</span>
                    ${summaryDisplay ? `<span class="dsh-tool-row__sep" aria-hidden="true"></span><span class="dsh-tool-row__summary">${escapeHtml(summaryDisplay)}</span>` : ''}
                    ${durationLabel ? `<span class="dsh-tool-row__duration">${escapeHtml(durationLabel)}</span>` : ''}
                    <span class="dsh-tool-row__state-dot" aria-hidden="true"></span>
                </button>
                ${hasBody ? `
                    <div class="dsh-tool-row__body">
                        <div class="dsh-tool-io-card">
                            ${inputText ? `<div class="dsh-tool-io-section"><span class="dsh-tool-io-label">输入</span><pre class="dsh-tool-io-text">${escapeHtml(inputText)}</pre></div>` : ''}
                            ${inputText && outputText ? '<div class="dsh-tool-io-divider"></div>' : ''}
                            ${outputText ? `<div class="dsh-tool-io-section"><span class="dsh-tool-io-label">结果</span><pre class="dsh-tool-io-text ${state === 'error' ? 'is-error' : ''}">${escapeHtml(outputText)}</pre></div>` : ''}
                        </div>
                    </div>
                ` : ''}
            </div>
        `;
    }).filter(Boolean).join('');

    if (!rows) {
        return '';
    }

    // ZCode-inspired smart tool grouping: collapse 3+ completed tool rows behind one calm summary bar
    // so long multi-tool turns stay crisp while still expandable to full IN/OUT inspection.
    const validEvents = dshToolEvents.filter((evt) => evt && typeof evt === 'object');
    const hasError = validEvents.some((evt) => Boolean(evt.isError || evt.status === 'error'));
    if (validEvents.length >= 3 && !hasError) {
        const totalDurationMs = validEvents.reduce((sum, evt) => sum + Math.max(0, Number(evt.durationMs) || 0), 0);
        const totalDurationLabel = formatDshToolDuration(totalDurationMs);
        const uniqueLabels = [];
        for (const evt of validEvents) {
            const label = DSH_TOOL_META_MAP[evt.name || evt.toolName]?.label || evt.name || evt.toolName || '工具';
            if (!uniqueLabels.includes(label)) uniqueLabels.push(label);
        }
        const summaryNames = uniqueLabels.slice(0, 3).join(' · ') + (uniqueLabels.length > 3 ? ` 等 ${uniqueLabels.length} 项` : '');
        return `
            <div class="dsh-tool-timeline dsh-tool-timeline--grouped">
                <details class="dsh-tool-group">
                    <summary class="dsh-tool-group__summary">
                        <span class="dsh-tool-group__chevron" aria-hidden="true">▸</span>
                        <span class="dsh-tool-group__title">已完成 ${validEvents.length} 步教研协作</span>
                        <span class="dsh-tool-row__sep" aria-hidden="true"></span>
                        <span class="dsh-tool-group__names">${escapeHtml(summaryNames)}</span>
                        ${totalDurationLabel ? `<span class="dsh-tool-row__duration">${escapeHtml(totalDurationLabel)}</span>` : ''}
                    </summary>
                    <div class="dsh-tool-group__rows">${rows}</div>
                </details>
            </div>
        `;
    }

    return `<div class="dsh-tool-timeline">${rows}</div>`;
}

export function buildMemoryRecallCapsuleHtml(studyMemoryRefs = [], studyMemoryTrace = null) {
    const refs = Array.isArray(studyMemoryRefs) ? studyMemoryRefs.filter((r) => r && (r.snippet || r.entryId || r.diaryId)) : [];
    if (refs.length === 0) {
        return '';
    }

    // 演示时一眼能看懂：只说“为什么想起这些”，不露内部打分。
    const firstBd = refs[0]?.breakdown || {};
    let summaryText = '和这次的问题有关';
    if (firstBd.matchedAnchors?.length > 0) {
        summaryText = `围绕「${firstBd.matchedAnchors[0].label}」`;
    } else if (firstBd.hopTraces?.length > 0) {
        summaryText = `顺着 ${firstBd.hopTraces[0]} 想到`;
    } else if (firstBd.bm25 > 0) {
        summaryText = '关键词相近';
    }

    const itemsHtml = refs.map((ref) => {
        const bd = ref.breakdown || {};
        const kindLabel = ref.memoryKind === 'misconception'
            ? (ref.lifecycleStatus === 'resolved' ? '已掌握误区' : '活跃易错点')
            : ref.memoryKind === 'insight'
                ? '规律总结'
                : ref.memoryKind === 'concept'
                    ? '核心知识点'
                    : '学习记录';
        const chips = [];
        if (bd.bm25 > 0) chips.push('关键词相近');
        if (bd.tagWave > 0) chips.push('概念相连');
        if (bd.anchorPull > 0) chips.push('核心知识点');
        if (bd.fsrsUrgency > 0 && Number.isFinite(Number(bd.retrievability))) {
            chips.push(`记忆保持率 ${Math.round(bd.retrievability * 100)}%`);
        }
        if (Array.isArray(bd.hopTraces) && bd.hopTraces[0]) {
            chips.push(`联想：${bd.hopTraces[0]}`);
        }

        return `
            <div class="cog-recall-item">
                <div class="cog-recall-item__head">
                    <span class="cog-recall-item__kind ${ref.lifecycleStatus === 'resolved' ? 'is-success' : (ref.memoryKind === 'misconception' ? 'is-warn' : '')}">${escapeHtml(kindLabel)}</span>
                    <span class="cog-recall-item__meta">${escapeHtml(ref.notebookName || '默认')} · ${escapeHtml(ref.dateKey || '')}</span>
                    ${ref.entryId ? `<button type="button" class="cog-recall-item__jump" data-memory-recall-open="${escapeHtml(ref.entryId)}">在图谱查看</button>` : ''}
                </div>
                <p class="cog-recall-item__snippet">${escapeHtml(String(ref.snippet || '').slice(0, 180))}</p>
                ${chips.length > 0 ? `<div class="cog-recall-item__signals">${chips.map((c) => `<span>${escapeHtml(c)}</span>`).join('')}</div>` : ''}
            </div>
        `;
    }).join('');

    const inlineChipsHtml = refs.slice(0, 3).map((ref, idx) => {
        const shortKind = ref.memoryKind === 'misconception'
            ? (ref.lifecycleStatus === 'resolved' ? '已掌握' : '易错点')
            : (ref.memoryKind === 'insight' ? '规律' : (ref.memoryKind === 'concept' ? '知识点' : '记录'));
        return `<span class="cog-recall-chip" title="${escapeHtml(String(ref.snippet || '').slice(0, 80))}">忆${idx + 1} · ${escapeHtml(shortKind)}</span>`;
    }).join('');

    return `
        <div class="dsh-tool-timeline cog-recall-capsule">
            <div class="dsh-tool-row" data-state="done" data-recall-capsule="true">
                <button type="button" class="dsh-tool-row__header" aria-expanded="false">
                    <span class="dsh-tool-row__leading" aria-hidden="true">
                        <svg class="dsh-tool-row__icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5a3 3 0 1 0-5.997.125 4 4 0 0 0-2.526 5.77 4 4 0 0 0 .556 6.588A4 4 0 1 0 12 18Z"/><path d="M12 5a3 3 0 1 1 5.997.125 4 4 0 0 1 2.526 5.77 4 4 0 0 1-.556 6.588A4 4 0 1 1 12 18Z"/></svg>
                        <svg class="dsh-tool-row__chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="m9 6 6 6-6 6"/></svg>
                    </span>
                    <span class="dsh-tool-row__title">本轮参考了 ${refs.length} 条学习记忆</span>
                    <span class="cog-recall-chips" aria-hidden="true">${inlineChipsHtml}</span>
                    <span class="dsh-tool-row__sep" aria-hidden="true"></span>
                    <span class="dsh-tool-row__summary">${escapeHtml(summaryText)}</span>
                    <span class="dsh-tool-row__state-dot" aria-hidden="true"></span>
                </button>
                <div class="dsh-tool-row__body">
                    <div class="cog-recall-list">${itemsHtml}</div>
                </div>
            </div>
        </div>
    `;
}

export function buildNativeReasoningBubbleHtml(reasoningContent, reasoningElapsedText = '', markedInstance = null) {
    if (typeof reasoningContent !== 'string' || !reasoningContent.trim()) {
        return '';
    }

    const content = reasoningContent.trim();
    const safeMarkdown = escapeReasoningMarkdownOutsideCode(content);

    let processedContent;
    if (markedInstance) {
        try {
            processedContent = markedInstance.parse(safeMarkdown);
        } catch (_error) {
            processedContent = `<pre>${escapeHtml(content)}</pre>`;
        }
    } else {
        processedContent = `<pre>${escapeHtml(content)}</pre>`;
    }

    const elapsedSuffix = typeof reasoningElapsedText === 'string' && reasoningElapsedText.trim()
        ? `（用时 ${escapeHtml(reasoningElapsedText.trim())}）`
        : '';
    const summaryLine = extractReasoningSummaryLine(content);

    let html = '<div class="native-reasoning-bubble reasoning-bubble collapsible unistudy-live-reasoning-bubble is-complete" data-thought-title="原生思维链">';
    html += '<div class="unistudy-thought-chain-header unistudy-live-reasoning-header" role="button" tabindex="0" aria-expanded="false">';
    html += `<span class="unistudy-thought-chain-icon unistudy-live-reasoning-icon">${DSH_THINK_ICON_SVG}</span>`;
    html += '<span class="unistudy-live-reasoning-text-wrap">';
    html += '<span class="unistudy-live-reasoning-title-row">';
    html += `<span class="unistudy-thought-chain-label unistudy-live-reasoning-label">已深度思考${elapsedSuffix}</span>`;
    if (summaryLine) {
        html += '<span class="dsh-reasoning-sep" aria-hidden="true"></span>';
        html += `<span class="dsh-reasoning-summary">${escapeHtml(summaryLine)}</span>`;
    }
    html += '</span>';
    html += '</span>';
    html += '<span class="unistudy-live-reasoning-toggle"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg></span>';
    html += '</div>';
    html += '<div class="unistudy-thought-chain-collapsible-content">';
    html += `<div class="unistudy-thought-chain-body unistudy-live-reasoning-body">${processedContent}</div>`;
    html += '</div>';
    html += '</div>';

    return html;
}

export function isInterruptedAssistantMessage(message = null) {
    if (!message || message.role !== 'assistant' || message.isThinking) return false;
    const text = String(message.content || '').trim();
    if (!text) return false;
    const reason = String(message.finishReason || '').trim().toLowerCase();
    return reason === 'cancelled_by_user'
        || reason === 'length'
        || reason === 'timed_out'
        || reason === 'interrupted'
        || reason === 'error';
}

export function renderAssistantMessageActionsBar(messageItem, message, {
    mainRendererReferences,
    onRegenerate,
}) {
    if (!messageItem || !message || message.role !== 'assistant' || message.isThinking) {
        return;
    }

    const wrapper = messageItem.querySelector('.details-and-bubble-wrapper');
    if (!wrapper) return;

    wrapper.querySelector('.dsh-message-actions')?.remove();
    wrapper.querySelector('.dsh-feedback-drawer')?.remove();

    const bar = document.createElement('div');
    bar.className = 'dsh-message-actions';
    bar.setAttribute('role', 'toolbar');
    bar.setAttribute('aria-label', '消息快捷操作');

    const copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'dsh-message-action-btn';
    copyBtn.title = '复制正文';
    copyBtn.setAttribute('aria-label', '复制正文');
    const copySvg = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/></svg>';
    const checkSvg = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>';
    copyBtn.innerHTML = copySvg;
    let copyTimer = null;
    copyBtn.addEventListener('click', async (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        const contentDiv = messageItem.querySelector('.md-content');
        let textToCopy = typeof message.content === 'string' ? message.content : '';
        if (contentDiv) {
            const clone = contentDiv.cloneNode(true);
            clone.querySelectorAll('.tool-request-bubble, .unistudy-tool-result-bubble, .reasoning-bubble, .dsh-tool-timeline, .dsh-code-block__banner, style, script').forEach((el) => el.remove());
            textToCopy = (clone.innerText || clone.textContent || textToCopy).replace(/\n{3,}/g, '\n\n').trim();
        }
        try {
            await navigator.clipboard?.writeText?.(textToCopy);
            copyBtn.innerHTML = checkSvg;
            copyBtn.classList.add('is-copied');
            clearTimeout(copyTimer);
            copyTimer = setTimeout(() => {
                copyBtn.innerHTML = copySvg;
                copyBtn.classList.remove('is-copied');
            }, 1200);
        } catch (_err) {
            mainRendererReferences.uiHelper?.showToastNotification?.('复制失败，请检查剪贴板权限', 'error');
        }
    });
    bar.appendChild(copyBtn);

    const readAloudEnabled = document.body?.dataset?.enableReadAloud === 'true';
    if (readAloudEnabled && typeof window !== 'undefined' && window.speechSynthesis && typeof window.SpeechSynthesisUtterance === 'function') {
        const speakBtn = document.createElement('button');
        speakBtn.type = 'button';
        speakBtn.className = 'dsh-message-action-btn dsh-message-action-btn--speak';
        speakBtn.dataset.action = 'speak';
        speakBtn.title = '离线朗读正文（再次点击停止）';
        speakBtn.setAttribute('aria-label', '朗读正文');
        const speakSvg = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/></svg>';
        const stopSvg = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="6" y="6" width="12" height="12" rx="2"/></svg>';
        speakBtn.innerHTML = speakSvg;
        speakBtn.addEventListener('click', (ev) => {
            ev.preventDefault();
            ev.stopPropagation();
            if (speakBtn.classList.contains('is-speaking')) {
                window.speechSynthesis.cancel();
                speakBtn.classList.remove('is-speaking');
                speakBtn.innerHTML = speakSvg;
                return;
            }
            const contentDiv = messageItem.querySelector('.md-content');
            const textToSpeak = window.messageRenderer?.extractSpeakableTextFromContentElement
                ? window.messageRenderer.extractSpeakableTextFromContentElement(contentDiv)
                : (contentDiv?.innerText || '').trim();
            if (!textToSpeak) {
                mainRendererReferences.uiHelper?.showToastNotification?.('此消息暂无可朗读的正文。', 'info');
                return;
            }
            window.speechSynthesis.cancel();
            document.querySelectorAll('.dsh-message-action-btn.is-speaking').forEach((btn) => {
                btn.classList.remove('is-speaking');
                btn.innerHTML = speakSvg;
            });
            const utter = new window.SpeechSynthesisUtterance(textToSpeak.slice(0, 4000));
            const cjk = (textToSpeak.match(/[\u4e00-\u9fff]/g) || []).length;
            const latin = (textToSpeak.match(/[A-Za-z]/g) || []).length;
            utter.lang = latin > cjk * 2 && latin >= 12 ? 'en-US' : 'zh-CN';
            utter.rate = 1.02;
            utter.onend = () => {
                speakBtn.classList.remove('is-speaking');
                speakBtn.innerHTML = speakSvg;
            };
            utter.onerror = () => {
                speakBtn.classList.remove('is-speaking');
                speakBtn.innerHTML = speakSvg;
            };
            speakBtn.classList.add('is-speaking');
            speakBtn.innerHTML = stopSvg;
            window.speechSynthesis.speak(utter);
        });
        bar.appendChild(speakBtn);
    }

    if (typeof mainRendererReferences.createNoteFromMessage === 'function') {
        const noteBtn = document.createElement('button');
        noteBtn.type = 'button';
        noteBtn.className = 'dsh-message-action-btn';
        noteBtn.title = '记入笔记';
        noteBtn.setAttribute('aria-label', '记入笔记');
        noteBtn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M9 15h6"/><path d="M12 18v-6"/></svg>';
        noteBtn.addEventListener('click', (ev) => {
            ev.preventDefault();
            ev.stopPropagation();
            void mainRendererReferences.createNoteFromMessage(message.id);
        });
        bar.appendChild(noteBtn);
    }

    if (typeof mainRendererReferences.electronAPI?.dshForkTopicSession === 'function') {
        const branchBtn = document.createElement('button');
        branchBtn.type = 'button';
        branchBtn.className = 'dsh-message-action-btn';
        branchBtn.title = '从此处分叉探索分支';
        branchBtn.setAttribute('aria-label', '分叉对话分支');
        branchBtn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><line x1="6" x2="6" y1="3" y2="15"/><circle cx="18" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M18 9a9 9 0 0 1-9 9"/></svg>';
        branchBtn.addEventListener('click', async (ev) => {
            ev.preventDefault();
            ev.stopPropagation();
            const forkEvent = new CustomEvent('unistudy:fork-session', {
                cancelable: true,
                detail: { messageId: message.id || '' },
            });
            const notHandled = document.dispatchEvent(forkEvent);
            if (!notHandled) return;
            const currentItem = mainRendererReferences.currentSelectedItemRef?.get?.();
            const currentTopicId = mainRendererReferences.currentTopicIdRef?.get?.();
            if (!currentItem?.id || !currentTopicId) return;
            const res = await mainRendererReferences.electronAPI.dshForkTopicSession({
                agentId: currentItem.id,
                topicId: currentTopicId,
            });
            const data = res?.data || res;
            if (data?.childSessionId) {
                mainRendererReferences.uiHelper?.showToastNotification?.('已从此处开出一条新对话分支', 'success');
            } else {
                mainRendererReferences.uiHelper?.showToastNotification?.(res?.error || '分叉失败', 'error');
            }
        });
        bar.appendChild(branchBtn);
    }

    const regenBtn = document.createElement('button');
    regenBtn.type = 'button';
    regenBtn.className = 'dsh-message-action-btn';
    regenBtn.title = '重新生成';
    regenBtn.setAttribute('aria-label', '重新生成');
    regenBtn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/></svg>';
    regenBtn.addEventListener('click', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        void onRegenerate?.(message);
    });
    bar.appendChild(regenBtn);

    if (isInterruptedAssistantMessage(message) && message.id) {
        const contBtn = document.createElement('button');
        contBtn.type = 'button';
        contBtn.className = 'dsh-message-action-btn dsh-message-action-btn--continue';
        contBtn.dataset.continueMsgId = String(message.id);
        contBtn.title = '原地无缝续写未完成的回答（不产生多余提问气泡）';
        contBtn.setAttribute('aria-label', '原地继续生成');
        contBtn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><polygon points="6 3 20 12 6 21 6 3"/></svg><span>继续生成</span>';
        contBtn.addEventListener('click', (ev) => {
            ev.preventDefault();
            ev.stopPropagation();
            document.dispatchEvent(new CustomEvent('unistudy:continue-interrupted-message', {
                detail: { messageId: String(message.id) },
            }));
        });
        bar.appendChild(contBtn);
    }

    if (typeof mainRendererReferences.electronAPI?.dshPutMessageFeedback === 'function' && message.id) {
        const currentItem = mainRendererReferences.currentSelectedItemRef?.get?.();
        const currentTopicId = mainRendererReferences.currentTopicIdRef?.get?.();
        const cacheKey = currentItem?.id && currentTopicId ? `${currentItem.id}::${currentTopicId}` : '';
        let savedFeedback = cacheKey ? (topicMessageFeedbackCache.get(cacheKey)?.[message.id] || null) : null;

        const thumbUpBtn = document.createElement('button');
        thumbUpBtn.type = 'button';
        thumbUpBtn.className = 'dsh-message-action-btn dsh-message-action-btn--feedback';
        thumbUpBtn.dataset.feedbackRating = 'positive';
        thumbUpBtn.title = '讲透了（记录正向反馈）';
        thumbUpBtn.setAttribute('aria-label', '讲透了');
        thumbUpBtn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M7 10v12"/><path d="M15 5.88 14 10h5.83a2 2 0 0 1 1.92 2.56l-2.33 8A2 2 0 0 1 17.5 22H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h2.76a2 2 0 0 0 1.79-1.11L12 2a3.13 3.13 0 0 1 3 3.88Z"/></svg>';

        const thumbDownBtn = document.createElement('button');
        thumbDownBtn.type = 'button';
        thumbDownBtn.className = 'dsh-message-action-btn dsh-message-action-btn--feedback';
        thumbDownBtn.dataset.feedbackRating = 'negative';
        thumbDownBtn.title = '没听懂 / 待改进';
        thumbDownBtn.setAttribute('aria-label', '没听懂或待改进');
        thumbDownBtn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M17 14V2"/><path d="M9 18.12 10 14H4.17a2 2 0 0 1-1.92-2.56l2.33-8A2 2 0 0 1 6.5 2H20a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-2.76a2 2 0 0 0-1.79 1.11L12 22a3.13 3.13 0 0 1-3-3.88Z"/></svg>';

        let feedbackDrawer = null;

        const syncFeedbackVisual = () => {
            const rating = savedFeedback?.rating || '';
            thumbUpBtn.classList.toggle('is-active-positive', rating === 'positive');
            thumbDownBtn.classList.toggle('is-active-negative', rating === 'negative');
            thumbUpBtn.setAttribute('aria-pressed', rating === 'positive' ? 'true' : 'false');
            thumbDownBtn.setAttribute('aria-pressed', rating === 'negative' ? 'true' : 'false');
        };

        const updateLocalCache = (itemOrNull) => {
            savedFeedback = itemOrNull;
            if (!cacheKey) return;
            const prevMap = topicMessageFeedbackCache.get(cacheKey) || {};
            if (itemOrNull) {
                prevMap[message.id] = itemOrNull;
            } else {
                delete prevMap[message.id];
            }
            topicMessageFeedbackCache.set(cacheKey, prevMap);
        };

        const closeFeedbackDrawer = () => {
            if (feedbackDrawer) {
                feedbackDrawer.remove();
                feedbackDrawer = null;
            }
        };

        const submitFeedback = async ({ rating, presetId = '' }) => {
            const agent = mainRendererReferences.currentSelectedItemRef?.get?.();
            const topicId = mainRendererReferences.currentTopicIdRef?.get?.();
            if (!agent?.id || !topicId) return;
            const payload = buildFeedbackPayload({
                agentId: agent.id,
                topicId,
                messageId: message.id,
                dshMessageId: message.dshMessageId || '',
                rating,
                presetId,
            });
            try {
                const res = await mainRendererReferences.electronAPI.dshPutMessageFeedback(payload);
                const data = res?.data || res;
                updateLocalCache(data?.item || { messageId: message.id, rating, note: payload.note });
                syncFeedbackVisual();
                if (rating === 'positive') {
                    closeFeedbackDrawer();
                    mainRendererReferences.uiHelper?.showToastNotification?.('已记录「讲透了」，会继续保持这种讲解节奏', 'success');
                } else {
                    const repairPrompt = buildFeedbackRepairPrompt(presetId);
                    if (repairPrompt) {
                        document.dispatchEvent(new CustomEvent('unistudy:fill-composer-draft', {
                            detail: { text: repairPrompt },
                        }));
                    }
                    closeFeedbackDrawer();
                    mainRendererReferences.uiHelper?.showToastNotification?.(
                        repairPrompt ? '已记录反馈，并为你填好重讲请求（确认后发送）' : '已记录教学改进反馈',
                        'info',
                    );
                }
            } catch (err) {
                mainRendererReferences.uiHelper?.showToastNotification?.(`记录反馈失败：${err?.message || ''}`, 'error');
            }
        };

        thumbUpBtn.addEventListener('click', async (ev) => {
            ev.preventDefault();
            ev.stopPropagation();
            const agent = mainRendererReferences.currentSelectedItemRef?.get?.();
            const topicId = mainRendererReferences.currentTopicIdRef?.get?.();
            if (savedFeedback?.rating === 'positive' && agent?.id && topicId && typeof mainRendererReferences.electronAPI?.dshDeleteMessageFeedback === 'function') {
                await mainRendererReferences.electronAPI.dshDeleteMessageFeedback({
                    agentId: agent.id,
                    topicId,
                    messageId: message.id,
                }).catch(() => {});
                updateLocalCache(null);
                syncFeedbackVisual();
                return;
            }
            await submitFeedback({ rating: 'positive' });
        });

        thumbDownBtn.addEventListener('click', (ev) => {
            ev.preventDefault();
            ev.stopPropagation();
            if (feedbackDrawer) {
                closeFeedbackDrawer();
                return;
            }
            feedbackDrawer = document.createElement('div');
            feedbackDrawer.className = 'dsh-feedback-drawer';
            feedbackDrawer.setAttribute('role', 'region');
            feedbackDrawer.setAttribute('aria-label', '选择未听懂的原因');
            feedbackDrawer.innerHTML = `
                <span class="dsh-feedback-drawer__label">哪里可以讲得更好？点选后可自动填入重讲请求：</span>
                <div class="dsh-feedback-drawer__chips">
                    ${PEDAGOGICAL_FEEDBACK_PRESETS.map((p) => `
                        <button type="button" class="dsh-feedback-chip" data-fb-preset="${p.id}">${p.label}</button>
                    `).join('')}
                </div>
            `;
            feedbackDrawer.addEventListener('click', (e) => {
                const chip = e.target?.closest?.('[data-fb-preset]');
                if (!chip) return;
                e.preventDefault();
                e.stopPropagation();
                void submitFeedback({ rating: 'negative', presetId: chip.dataset.fbPreset });
            });
            bar.insertAdjacentElement('afterend', feedbackDrawer);
        });

        syncFeedbackVisual();
        bar.appendChild(thumbUpBtn);
        bar.appendChild(thumbDownBtn);
    }

    const endMeta = document.createElement('span');
    endMeta.className = 'dsh-message-actions__meta';
    const metaParts = [];
    if (Array.isArray(message.dshToolEvents) && message.dshToolEvents.length > 0) {
        metaParts.push(`${message.dshToolEvents.length} 次工具调用`);
    }
    if (message.timestamp) {
        const formatted = formatMessageTimestamp(message.timestamp);
        if (formatted) metaParts.push(formatted);
    }
    if (metaParts.length > 0) {
        endMeta.textContent = metaParts.join(' · ');
        bar.appendChild(endMeta);
    }

    const followUps = wrapper.querySelector('.message-follow-ups');
    if (followUps) {
        wrapper.insertBefore(bar, followUps);
    } else {
        wrapper.appendChild(bar);
    }
}
