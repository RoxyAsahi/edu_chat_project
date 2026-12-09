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

export const EDU_WORKFLOW_PRESETS = Object.freeze([
    {
        id: 'deep-reading',
        title: '精读导图流',
        badge: '阅读拆解',
        duration: '10 分钟',
        summary: '侧栏展开思维导图，对话按「主旨脉络 → 核心概念 → 3 个查漏追问」带读课文或讲义，自动开启引导学。',
        sideAction: 'mindmap',
        enableStudyMode: true,
        skillSlug: 'chinese-poetry-mastery',
        promptTemplate: '【精读导图流】请围绕我当前的学习资料或以下课文/章节内容，带我完成精读拆解：\n1. 用 3 句话概括核心主旨与论证/叙事脉络；\n2. 列出 4~6 个必须掌握的关键概念或易混点；\n3. 先向我提出 1 个检验理解的追问（一次只问一题，不直接剧透全部答案）。\n\n本次精读内容：{{topic}}',
    },
    {
        id: 'mistake-sprint',
        title: '刷题订正流',
        badge: '错题攻关',
        duration: '15 分钟',
        summary: '按「概念 > 思路 > 计算 > 粗心」四维定位错因，自动出同构变式题防背答案，侧栏同步打开考前速查。',
        sideAction: 'briefing',
        enableStudyMode: true,
        skillSlug: 'exam-paper-autopsy',
        promptTemplate: '【刷题订正流】请调用 `exam-paper-autopsy` 教研方法带我做错题订正：\n1. 按「概念不清 > 思路不清 > 计算失误 > 粗心漏条件」帮我归因；\n2. 每道错题按「知识定位 → 错因 → ≤3步思路 → 规范解 → 母题规律」拆解；\n3. 讲解完后不要重复原题，请改换条件出 1 道同构变式题检验我是否真懂，并收录关键易错点到复习卡。\n\n本次订正题目或薄弱点：{{topic}}',
    },
    {
        id: 'exam-cram',
        title: '考前 15 分冲刺',
        badge: '备考提分',
        duration: '15 分钟',
        summary: '聚焦高频易错点：先扫薄弱项 → 5 分钟同构变式自测 → 沉淀 2 张定理/条件挖空卡，侧栏打开考前速查表。',
        sideAction: 'briefing',
        enableStudyMode: true,
        skillSlug: 'insight-recall-coach',
        promptTemplate: '【考前 15 分钟专题冲刺】请结合我的薄弱记录与当前课题，按三步带我冲刺：\n1. 先列出本专题最容易丢分的 Top 3 考点与临界陷阱；\n2. 出一道 5 分钟内可完成的同构变式检测题（先等我作答，用渐进提示引导）；\n3. 最后帮我提炼 2 张「记结论容易忘前提条件」的挖空复习卡。\n\n冲刺专题：{{topic}}',
    },
    {
        id: 'essay-upgrade',
        title: '作文精批升格',
        badge: '写作提分',
        duration: '12 分钟',
        summary: '侧栏直达中英文作文批改与润色工坊，对话同步加载「立意结构教练（严守防代写）」，边批边改逐轮提分。',
        sideAction: 'essay',
        enableStudyMode: false,
        skillSlug: 'essay-structure-coach',
        promptTemplate: '【作文精批升格】请调用 `essay-structure-coach` 方法配合右侧作文工坊辅导我（严守不代写全文原则）：\n1. 先帮我审题破题，检验中心立意是否跑偏或流于套话；\n2. 指出我作文中最值得优先改写的 2 处平淡表达或逻辑断层，给对比式修改示范，其余留给我自己仿写升格。\n\n作文题目 / 想要攻克的痛点：{{topic}}',
    },
    {
        id: 'lecture-cornell',
        title: '听课笔记共创',
        badge: '课堂沉淀',
        duration: '10 分钟',
        summary: '一键打开康奈尔听课模板记录课堂重点（关键结论自动标粗，切预览即享背诵遮罩），并在对话中生成 3 个课后查漏问题。',
        sideAction: 'note:cornell',
        enableStudyMode: true,
        skillSlug: 'insight-recall-coach',
        promptTemplate: '【听课笔记共创】我刚新建了一份康奈尔听课笔记，请围绕本节主题帮我：\n1. 列出左边「核心线索栏」最值得写下的 4 个自测问题；\n2. 提炼本节必须用 **加粗** 标记以便日后遮罩背诵的 3 条核心结论或公式前提。\n\n本节课主题：{{topic}}',
    },
    {
        id: 'classical-drill',
        title: '文言古诗冲刺',
        badge: '语文必背',
        duration: '10 分钟',
        summary: '加载文言实词四法推断与「留删补换调」翻译规范，逐句开展实词辨析与古诗文易错字默写互动抽测。',
        sideAction: 'companion:chineseClassicalPoetry',
        enableStudyMode: true,
        skillSlug: 'classical-chinese-vocab',
        promptTemplate: '【文言古诗默写冲刺】请调用 `classical-chinese-vocab` 教研方法带我训练：\n1. 先考我 3 个本篇高频文言实词/词类活用（让我先用语境与成语迁移法推断）；\n2. 再抽查 2 句最容易写错字的名句默写，标出形近字陷阱并帮我记入复习卡。\n\n目标篇目或年级范围：{{topic}}',
    },
]);

export const BUILTIN_STUDY_PACKS = Object.freeze([
    {
        id: 'sh-zhonggaokao-cn',
        version: '1.0',
        name: '上海中高考语文思辨与文言包',
        region: '上海同步 · 部编版',
        stage: '初三 / 高三语文',
        summary: '内置上海高考 70 分思辨作文量规、文言实词推断讲法、课文精读笔记模板与 15 分钟考前冲刺流。',
        skillSlugs: ['classical-chinese-vocab', 'chinese-poetry-mastery', 'essay-structure-coach'],
        essayModeId: 'shanghai_gaokao_cn',
        noteTemplateId: 'reading',
        sideAction: 'essay',
        workflowPrompt: '【已启用场景包：上海中高考语文思辨与文言包】请按上海卷重思辨深度、重文本细读与文言实词迁移的标准辅导我。先问我今天是练「思辨作文立意/升格」还是「文言文实词与诗歌鉴赏」，再按对应教研规范一步步推进。',
    },
    {
        id: 'sh-en-summary-pack',
        version: '1.0',
        name: '上海英语概要写作与长难句包',
        region: '上海同步 · 牛津/新课标',
        stage: '高中英语',
        summary: '内置上海高考 10 分概要写作（60词防照抄）量规、概要四步改写法、同义替换定位法与范例演练。',
        skillSlugs: ['shanghai-en-summary', 'english-reading-precision'],
        essayModeId: 'shanghai_en_summary',
        noteTemplateId: 'compare',
        sideAction: 'essay',
        workflowPrompt: '【已启用场景包：上海英语概要写作与长难句包】请调用 `shanghai-en-summary` 规范，严格按照「删修饰留主干 → 同义改写防照抄 → 逻辑衔接 → 控词 60 词内」带我练习概要写作或阅读定位，并配合右侧作文工坊逐句打磨。',
    },
    {
        id: 'math-proof-sprint-pack',
        version: '1.0',
        name: '沪教/人教数学压轴证明变式包',
        region: '上海沪教 / 全国人教',
        stage: '初中几何 / 高中导数',
        summary: '内置几何与证明严密性教练（不跳步、查前提）、四维错题复盘笔记模板、全等辅助线伴读预设与 15 分钟同构变式冲刺。',
        skillSlugs: ['math-proof-rigor', 'math-problem-diagnosis', 'exam-paper-autopsy'],
        noteTemplateId: 'mistake',
        sideAction: 'companion:shanghaiMathGeometry',
        workflowPrompt: '【已启用场景包：沪教/人教数学压轴证明变式包】请调用 `math-proof-rigor` 教研方法：严守当前年级课标不超纲，逐行帮我核查定理条件、辅助线动机与临界边界，先给直觉轻推，攻克后再出 1 道同构变式题巩固。',
    },
]);

export function buildWorkflowLaunchSpec(presetId = 'deep-reading', userTopic = '') {
    const preset = EDU_WORKFLOW_PRESETS.find((p) => p.id === presetId) || EDU_WORKFLOW_PRESETS[0];
    const cleanTopic = String(userTopic || '').trim() || '（请在此补充你的章节、课文或错题内容）';
    const prompt = String(preset.promptTemplate || '').replace(/\{\{topic\}\}/g, cleanTopic);
    return {
        preset,
        prompt,
        sideAction: preset.sideAction || '',
        enableStudyMode: preset.enableStudyMode === true,
        skillSlug: preset.skillSlug || '',
    };
}

export function validateStudyPackJson(rawInput) {
    let parsed = rawInput;
    if (typeof rawInput === 'string') {
        const text = rawInput.trim();
        if (!text) return { ok: false, error: '场景包内容为空。' };
        if (text.length > 64 * 1024) return { ok: false, error: '场景包超过 64 KB 体积上限。' };
        try {
            parsed = JSON.parse(text);
        } catch (_err) {
            return { ok: false, error: 'JSON 格式解析失败，请确认导入的是有效的场景包文件。' };
        }
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return { ok: false, error: '场景包顶层必须是 JSON 对象。' };
    }
    // Zero-code declarative security guard: forbid executable scripts or HTML tags
    const serialized = JSON.stringify(parsed);
    if (/<script\b|javascript:|on\w+\s*=/i.test(serialized)) {
        return { ok: false, error: '安全拦截：零代码场景包仅允许声明式教学配置，禁止包含脚本内容。' };
    }
    const name = String(parsed.name || '').trim().slice(0, 48);
    if (!name) {
        return { ok: false, error: '缺少场景包名称（name）。' };
    }
    const workflowPrompt = String(parsed.workflowPrompt || '').trim().slice(0, 2400);
    if (!workflowPrompt) {
        return { ok: false, error: '缺少场景包启动引导语（workflowPrompt）。' };
    }
    const idRaw = String(parsed.id || name)
        .toLowerCase()
        .replace(/[^a-z0-9\u4e00-\u9fff-]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 48);
    const id = idRaw || `custom-pack-${Date.now().toString(36)}`;
    const skillSlugs = Array.isArray(parsed.skillSlugs)
        ? parsed.skillSlugs.map((s) => String(s || '').trim()).filter(Boolean).slice(0, 8)
        : [];
    const customRubric = parsed.customRubric && typeof parsed.customRubric === 'object' && !Array.isArray(parsed.customRubric)
        ? {
            id: String(parsed.customRubric.id || `pack_${id}`).slice(0, 40),
            label: String(parsed.customRubric.label || `${name}评分量表`).slice(0, 40),
            lang: parsed.customRubric.lang === 'en' ? 'en' : 'zh',
            totalMax: Math.max(5, Math.min(150, Number(parsed.customRubric.totalMax) || 60)),
            minWords: Math.max(20, Math.min(2000, Number(parsed.customRubric.minWords) || 400)),
            unit: parsed.customRubric.lang === 'en' ? '词' : '字',
            ruleHint: String(parsed.customRubric.ruleHint || '').trim().slice(0, 240),
            dimensions: Array.isArray(parsed.customRubric.dimensions)
                ? parsed.customRubric.dimensions
                    .filter((d) => d && String(d.name || '').trim())
                    .slice(0, 6)
                    .map((d) => ({
                        name: String(d.name).trim().slice(0, 24),
                        max: Math.max(1, Math.min(100, Number(d.max) || 20)),
                    }))
                : [],
        }
        : null;

    return {
        ok: true,
        pack: {
            id,
            version: String(parsed.version || '1.0').slice(0, 16),
            name,
            region: String(parsed.region || '自定义分享包').trim().slice(0, 32),
            stage: String(parsed.stage || '通用学段').trim().slice(0, 32),
            summary: String(parsed.summary || '零代码教学场景配置包').trim().slice(0, 180),
            skillSlugs,
            essayModeId: String(parsed.essayModeId || '').trim().slice(0, 48),
            noteTemplateId: String(parsed.noteTemplateId || '').trim().slice(0, 32),
            sideAction: String(parsed.sideAction || '').trim().slice(0, 64),
            workflowPrompt,
            customRubric: customRubric && customRubric.dimensions.length >= 2 ? customRubric : null,
            source: 'imported',
        },
    };
}

export function serializeStudyPackJson(pack = {}) {
    const clean = {
        schema: 'unistudy.study-pack.v1',
        id: String(pack.id || 'custom-pack'),
        version: String(pack.version || '1.0'),
        name: String(pack.name || '教学场景包'),
        region: String(pack.region || '自定义'),
        stage: String(pack.stage || '通用学段'),
        summary: String(pack.summary || ''),
        skillSlugs: Array.isArray(pack.skillSlugs) ? pack.skillSlugs : [],
        essayModeId: pack.essayModeId || undefined,
        noteTemplateId: pack.noteTemplateId || undefined,
        sideAction: pack.sideAction || undefined,
        workflowPrompt: String(pack.workflowPrompt || ''),
        customRubric: pack.customRubric || undefined,
    };
    return JSON.stringify(clean, null, 2);
}

export function buildStudyPackLaunchSpec(pack = {}, userTopic = '') {
    const extra = String(userTopic || '').trim();
    const basePrompt = String(pack?.workflowPrompt || '').trim();
    const prompt = extra ? `${basePrompt}\n\n本次目标/题目：${extra}` : basePrompt;
    return {
        pack,
        prompt,
        sideAction: String(pack?.sideAction || ''),
        essayModeId: String(pack?.essayModeId || ''),
        noteTemplateId: String(pack?.noteTemplateId || ''),
        customRubric: pack?.customRubric || null,
    };
}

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
