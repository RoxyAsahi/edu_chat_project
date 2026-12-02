/**
 * Pure logic models for UniStudy Education Pedagogy Skills, Multi-Agent Teaching Teams,
 * and DeepSeek Harness whole-session telemetry formatting (zero DOM).
 */

export const EDU_TEAM_PRESETS = Object.freeze([
    {
        id: 'problem-clinic',
        title: '难题三师会诊',
        badge: '数理压轴',
        summary: '三位学科助手协同攻关：拆解错因 → 逐步推导与验算 → 生成同考点防坑变式题。',
        roles: [
            { name: 'diagnostician', label: '错因诊断师', duty: '定位审题遗漏与前置概念卡点' },
            { name: 'verifier', label: '推导与验算师', duty: '列出严密推导并用数理工具核验每一步数值' },
            { name: 'setter', label: '变式命题师', duty: '编制 2 道由易到难的同类变式题用于自测' },
        ],
    },
    {
        id: 'exam-sprint',
        title: '考前专题冲刺团',
        badge: '考前冲刺',
        summary: '结合课题资料与历史错题：梳理高频考点 → 排查易错陷阱 → 编排限时通关小卷。',
        roles: [
            { name: 'outline-analyst', label: '考点梳理师', duty: '对照资料提炼必考知识框架与公式脉络' },
            { name: 'trap-hunter', label: '易错雷达师', duty: '汇总高频失分陷阱与边界反例' },
            { name: 'quiz-designer', label: '通关出题师', duty: '设计 3 道阶梯检测题并给出评分要点' },
        ],
    },
    {
        id: 'essay-review',
        title: '作文多维评阅团',
        badge: '严守防代写',
        summary: '严格只评不代写：结构立意诊断 → 论据表达润色 → 对照评分标准给迭代清单。',
        roles: [
            { name: 'structure-reviewer', label: '立意结构评阅', duty: '审视中心论点、段落衔接与论证递进' },
            { name: 'expression-coach', label: '表达升格教练', duty: '挑出 2 处关键句给出对比式润色示范' },
            { name: 'rubric-grader', label: '评分对照师', duty: '按中高考/四六级评分维度给出提分建议' },
        ],
    },
]);

export function filterEduSkills(skills = [], { query = '', subjectTag = '全部' } = {}) {
    const list = Array.isArray(skills) ? skills : [];
    const needle = String(query || '').trim().toLowerCase();
    const tag = String(subjectTag || '全部').trim();

    return list.filter((item) => {
        if (!item || typeof item !== 'object') return false;
        if (tag && tag !== '全部') {
            if (tag === '自定义') {
                if (item.source !== 'custom') return false;
            } else if (String(item.subjectTag || '') !== tag) {
                return false;
            }
        }
        if (!needle) return true;
        const haystack = [
            item.name,
            item.title,
            item.subjectTag,
            item.description,
            item.whenToUse,
        ].join(' ').toLowerCase();
        return haystack.includes(needle);
    });
}

export function collectSkillSubjectTags(skills = []) {
    const tags = new Set(['全部']);
    let hasCustom = false;
    for (const item of Array.isArray(skills) ? skills : []) {
        if (item?.subjectTag) tags.add(String(item.subjectTag));
        if (item?.source === 'custom') hasCustom = true;
    }
    if (hasCustom) tags.add('自定义');
    return Array.from(tags);
}

export function buildSkillActivationPrompt(skill = {}, userTopic = '') {
    const slug = String(skill?.name || '').trim();
    const title = String(skill?.title || slug || '学科讲法').trim();
    const extra = String(userTopic || '').trim();
    const header = slug
        ? `请先调用 skill 工具加载「${slug}」（${title}），并严格按这套教研方法辅导我：`
        : `请按「${title}」这套教研方法辅导我：`;
    return extra ? `${header}\n${extra}` : `${header}\n`;
}

export function buildEduTeamPrompt(presetId = 'problem-clinic', userTopic = '') {
    const preset = EDU_TEAM_PRESETS.find((p) => p.id === presetId) || EDU_TEAM_PRESETS[0];
    const extra = String(userTopic || '').trim();
    const rosterLines = preset.roles.map((r, i) => `${i + 1}. \`${r.name}\`（${r.label}）：${r.duty}`).join('\n');
    const lines = [
        `【教研会诊 · ${preset.title}】`,
        '请组建教研协作团队（使用 Agent Teams 工具：`spawn_teammate`、`team_task_create`、`send_message`、`wait_agent`），按以下分工协同完成并汇总给我：',
        rosterLines,
        '要求：先拆分共享任务板，再并行委派各位专家执行（遇到数理计算必须先验算），最后由主导师汇总成清晰易懂的学习方案；如果我需要先自己思考，请留出互动检验题。',
    ];
    if (extra) {
        lines.push('', `本次会诊题目 / 专题：${extra}`);
    } else {
        lines.push('', '本次会诊题目 / 专题：');
    }
    return lines.join('\n');
}

export function formatSessionDurationMs(ms) {
    const value = Number(ms || 0);
    if (!Number.isFinite(value) || value <= 0) return '0s';
    if (value < 1000) return `${Math.round(value)}ms`;
    if (value < 60_000) return `${(value / 1000).toFixed(1)}s`;
    const mins = Math.floor(value / 60_000);
    const secs = Math.round((value % 60_000) / 1000);
    return `${mins}m${secs}s`;
}

export function formatSessionTelemetrySummary(sessionStats = null) {
    if (!sessionStats || typeof sessionStats !== 'object') {
        return null;
    }
    const turns = Math.max(0, Number(sessionStats.turns) || 0);
    const steps = Math.max(0, Number(sessionStats.steps) || 0);
    const llmMs = Math.max(0, Number(sessionStats.llmMs) || 0);
    const toolMs = Math.max(0, Number(sessionStats.toolMs) || 0);
    const ttftMs = Math.max(0, Number(sessionStats.ttftMs) || 0);
    const ttftSteps = Math.max(0, Number(sessionStats.ttftSteps) || 0);
    const avgTtftMs = ttftSteps > 0 ? Math.round(ttftMs / ttftSteps) : 0;

    if (turns === 0 && steps === 0) {
        return null;
    }

    const parts = [`${turns} 轮`, `${steps} 步`];
    if (avgTtftMs > 0) parts.push(`首字 ${formatSessionDurationMs(avgTtftMs)}`);
    if (llmMs > 0) parts.push(`推理 ${formatSessionDurationMs(llmMs)}`);
    if (toolMs > 0) parts.push(`工具 ${formatSessionDurationMs(toolMs)}`);

    return {
        turns,
        steps,
        llmMs,
        toolMs,
        avgTtftMs,
        text: parts.join(' · '),
    };
}

export function summarizeAgentTeamProjection(agentTeam = null) {
    if (!agentTeam || typeof agentTeam !== 'object') {
        return null;
    }
    const members = Array.isArray(agentTeam.members) ? agentTeam.members : [];
    const tasks = Array.isArray(agentTeam.tasks) ? agentTeam.tasks : [];
    if (members.length === 0 && tasks.length === 0) {
        return null;
    }
    const activeTasks = tasks.filter((t) => t && t.status !== 'deleted');
    const completedTasks = activeTasks.filter((t) => t.status === 'completed').length;
    const runningMembers = members.filter((m) => m && (m.status === 'running' || m.status === 'provisioning')).length;
    return {
        memberCount: members.length,
        runningMembers,
        totalTasks: activeTasks.length,
        completedTasks,
        members: members.map((m) => ({
            name: String(m.name || m.target || ''),
            role: m.role === 'lead' ? '主导师' : '教研助手',
            status: String(m.status || 'inactive'),
            description: String(m.description || ''),
        })),
        tasks: activeTasks.map((t) => ({
            id: String(t.id || ''),
            subject: String(t.subject || ''),
            status: String(t.status || 'pending'),
            ownerName: String(t.ownerName || ''),
            blockedBy: Array.isArray(t.blockedBy) ? t.blockedBy : [],
        })),
    };
}
