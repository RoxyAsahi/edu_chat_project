/**
 * UniStudy Education-Specialized Pedagogy Skills Engine
 *
 * Bridges UniStudy's domain pedagogy into DeepSeek Harness's real `@deepseek-ai/dsh-skill`
 * progressive-disclosure registry (`ctx.skills`) and `tool-skill` loader:
 * - 8 built-in subject pedagogy skills registered at bundled precedence (rank 600)
 * - Teacher/student custom skills stored as standard `SKILL.md` under `<DATA_ROOT>/Skills/<slug>/SKILL.md`
 *   and registered at higher precedence (rank 250) so custom overrides win cleanly.
 */

import fs from 'node:fs/promises';
import path from 'node:path';

export const SKILL_SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const BUNDLED_EDU_SKILL_RANK = 600;
export const CUSTOM_EDU_SKILL_RANK = 250;

export const BUILTIN_EDU_SKILLS = Object.freeze([
    {
        name: 'math-problem-diagnosis',
        title: '数学压轴题审题与思路拆解',
        subjectTag: '数学',
        description: '将函数导数、圆锥曲线、立体几何与数列综合题按「条件翻译→目标倒推→关键转化→确定性验算」四步拆解，避免直接抛答案。',
        whenToUse: '当学生询问数学综合题、证明题、压轴题、导数/圆锥曲线/解析几何/立体几何或卡在辅助线与构造思路时加载。',
        content: [
            '# 数学压轴题审题与思路拆解规范',
            '',
            '## 核心教学流程',
            '1. **条件翻译（把文字变成数学语言）**：先让学生或你一起列出题目中每个已知条件的等价代数/几何表达，特别标注隐含定义域、参数范围与边界等号条件。',
            '2. **目标倒推（从结论反推缺口）**：把待求/待证目标向已知靠拢，只抛出最关键的「第一步转化」作为提问，先听学生想法。',
            '3. **确定性数理验算（必须执行）**：任何涉及数值计算、求导代入、方程求根、极值比较、面积体积换算的步骤，**必须先调用 `unistudy_math_verify` 验算**，再向学生展示结果，严禁口算拍脑袋。',
            '4. **易错点收尾与变式巩固**：讲完核心思路后，点明 1 个最易丢分的临界条件（如分类讨论漏项、直径当半径、端点是否可取），并给出 1 道改变参数的同考点小变式（可用内联题卡检验）。',
        ].join('\n'),
    },
    {
        name: 'physics-model-builder',
        title: '物理受力与过程建模五步法',
        subjectTag: '物理',
        description: '针对力学、电磁感应、能量动量与光学问题，严格按研究对象、受力与运动过程、守恒判定、量纲与极限检验五步引导建模。',
        whenToUse: '当学生学习物理受力分析、牛顿定律、动量能量、电场磁场、电磁感应或连接体临界问题时加载。',
        content: [
            '# 物理受力与过程建模五步法',
            '',
            '## 教学步骤',
            '1. **选定研究对象与参考系**：明确先用「整体法」还是「隔离法」，让模型边界清晰。',
            '2. **画出过程分段与受力清单**：按时间/空间拆分运动阶段（加速、匀速、临界脱离、碰撞瞬间），区分「轻绳（张力可突变）」与「弹簧（弹力不可突变）」。',
            '3. **判断守恒定律适用条件**：引导学生在「牛顿定律 / 动能定理 / 机械能守恒 / 动量守恒」间做选择，说明为什么选这一条。',
            '4. **符号求解与量纲/极限检验**：先推导字母表达式，再带入数值并调用 `unistudy_math_verify` 核对；最后做一次量纲检查或极端情形验证（如倾角 θ→0° 或 θ→90°）。',
            '5. **可视化直觉**：若涉及光路、受力分解、波动或简谐运动，可主动提出生成轻量互动图示帮助建立物理直觉。',
        ].join('\n'),
    },
    {
        name: 'english-reading-precision',
        title: '英语阅读定位与同义替换精讲',
        subjectTag: '英语',
        description: '训练阅读理解与完形填空的题干定位、长难句抓主干、同义替换识别与干扰项四大陷阱排除法。',
        whenToUse: '当学生分析英语阅读理解、七选五、完形填空、长难句语法结构或问“为什么不选 B”时加载。',
        content: [
            '# 英语阅读定位与同义替换精讲',
            '',
            '## 讲解方法',
            '1. **题干回原文定位**：先标出题干中的专有名词、数字、态度词或核心动词，回原文锁定唯一证据句（如有导入资料，优先调用 `unistudy_kb_search` 锚定原文）。',
            '2. **长难句剥壳**：用「主谓宾主干 + 从句/非谓语修饰」两层拆解，让学生自己翻译核心意思。',
            '3. **对照同义替换**：清晰列出「原文表达 ↔ 正确选项表达」的精准对应。',
            '4. **拆穿干扰项类型**：逐项指出学生误选项属于哪类常见陷阱——偷换主语/范围、无中生有、以偏概全、因果倒置或过度推断。',
            '5. **沉淀高频考点**：将本句核心词组或语法陷阱用 `unistudy_fsrs_schedule` 收录为轻量复习卡。',
        ].join('\n'),
    },
    {
        name: 'chinese-poetry-mastery',
        title: '古诗词意象与情感鉴赏框架',
        subjectTag: '语文',
        description: '以「意象解码→手法定位→炼字效果→情感主旨」四步框架拆解古诗词与文言文阅读，附规范采分点表达。',
        whenToUse: '当学生赏析古诗词、文言文实词虚词、现代文阅读作用题或规范答题模板时加载。',
        content: [
            '# 古诗词与阅读规范鉴赏框架',
            '',
            '## 引导四步',
            '1. **知人论世与意象解码**：先问学生诗句中出现了哪些典型意象（如孤舟、梧桐、秋风、边塞），以及它们通常承载的基调。',
            '2. **手法与结构定位**：辨析修辞（比喻/拟人/借代）、表现手法（借景抒情/动静结合/虚实相生/用典反衬）及在全篇中的承转作用。',
            '3. **炼字三步法**：释义（本义+语境义）→ 描摹画面 → 烘托情感/主旨。',
            '4. **先试答再对照采分点**：请学生先用 2 句话组织自己的答案，再从「手法准不准、分析落没落到原句、情感全不全」三方面帮他升格。',
        ].join('\n'),
    },
    {
        name: 'chemistry-conservation-solve',
        title: '化学守恒计算与实验推断法',
        subjectTag: '化学',
        description: '系统运用电子守恒、电荷守恒、原子/物料守恒与实验装置除杂顺序，攻克氧化还原、电化学与工业流程题。',
        whenToUse: '当学生解化学配平、氧化还原计算、溶液离子浓度比较、工业流程或气体制备实验题时加载。',
        content: [
            '# 化学守恒计算与实验推断法',
            '',
            '## 教研步骤',
            '1. **抓核心反应与化合价变化**：先标出变价元素与升降总数，用得失电子守恒完成配平，避免死记硬背。',
            '2. **三大守恒列式**：在水溶液或电化学问题中，引导学生依次检查电荷守恒、物料守恒与质子守恒。',
            '3. **实验装置四段论**：按「发生装置 → 除杂干燥 → 主反应/检验 → 尾气防倒吸」逐段审查，指出为什么先除杂后干燥。',
            '4. **定量计算必验算**：涉及摩尔质量、产率、Ksp、平衡常数 K 的计算，务必调用 `unistudy_math_verify` 确认数值与有效数字。',
        ].join('\n'),
    },
    {
        name: 'essay-structure-coach',
        title: '作文立意与分段精修教练',
        subjectTag: '写作',
        description: '恪守防代写教学边界：不代写完整成品作文，而是通过审题立意、提纲搭建、论据诊断与局部句式升格帮助学生自己写好。',
        whenToUse: '当学生请求指导中英文作文、议论文审题、段落改写、升格润色或结构诊断时加载。',
        content: [
            '# 作文立意与分段精修规范（严格防代写）',
            '',
            '## 不可逾越的边界',
            '- **绝不直接输出可直接抄交的整篇成品作文**。即使学生催促，也先帮他定立意与提纲，或只对学生自己写出的 1~2 句做对比式修改示范。',
            '',
            '## 辅导四步',
            '1. **审题破题**：提炼材料关键词与思辨关系，给出 2 个差异化的立意方向让学生二选一。',
            '2. **搭建骨架**：用「中心论点 + 3 个递进分论点（是什么/为什么/怎么办或正反对照）」搭好提纲。',
            '3. **段落显微镜**：针对学生提交的草稿段落，从「观点句是否清晰、论据是否紧扣、衔接是否自然」逐条给修改建议。',
            '4. **局部示范升格**：最多改写 1~2 个关键过渡句或结尾句作为示范，留出主体段落请学生仿写迭代。',
        ].join('\n'),
    },
    {
        name: 'exam-paper-autopsy',
        title: '考卷失分归因与提分处方',
        subjectTag: '备考',
        description: '将考试错题拆解为概念漏洞、审题误读、计算失误、时间分配四大维度，生成可执行的一周补救处方并同步复习队列。',
        whenToUse: '当学生分析期中/期末/模考卷子、总结失分原因或制定考前一周冲刺计划时加载。',
        content: [
            '# 考卷失分归因与提分处方',
            '',
            '## 四维诊断表',
            '1. **A 类·概念与方法漏洞（最高优先）**：知识点本身理解偏差，需要重讲直觉 + 2 道同类变式 + 加入复习卡。',
            '2. **B 类·审题与条件遗漏**：会做但看漏关键词（如“不正确”“至少”“忽略摩擦”），提炼成专属审题检查项。',
            '3. **C 类·运算与书写失误**：代数变形或单位换算出错，强化关键一步的代入复查习惯。',
            '4. **D 类·时间与取舍策略**：在难题上超时导致后面基础题丢分，制定下一场考试的分段计时红线。',
            '',
            '## 闭环动作',
            '- 调用 `study_profile_patch` 记录高频薄弱项；',
            '- 对最关键的 2~3 个 A 类错题，调用 `unistudy_fsrs_schedule` 建立错题回忆卡，形成「诊断→练习→防遗忘」闭环。',
        ].join('\n'),
    },
    {
        name: 'stem-interactive-lab',
        title: '互动数理实验构建师',
        subjectTag: '实验',
        description: '为抽象的数学函数、几何、物理力学/光路、概率统计生成可实时拖动参数的轻量 HTML/SVG 互动实验，并把操作回传辅导上下文。',
        whenToUse: '当学生希望“直观看看图像怎么变”“做一个可拖动滑块的演示实验”或难以理解抽象函数/几何/物理变化规律时加载。',
        content: [
            '# 互动数理实验构建规范',
            '',
            '## 构建原则',
            '1. **自包含与零外部依赖**：使用单个 `html` 代码块（内联 SVG/Canvas 与原生 JS），绝不引用外网 CDN 脚本或字体，确保完全离线运行。',
            '2. **直观参数控制**：提供 2~4 个有明确物理/数学意义的滑块或开关，实时刷新图形与关键数值读数（等宽数字对齐）。',
            '3. **亮暗清晰与教学引导**：留出简洁的观察任务提示（「试着把参数调到临界点，观察曲线/图像发生了什么变化？」），引导学生从实验现象归纳规律。',
            '4. **接入遥测回传**：在用户调节关键参数时，如宿主注入了 `window.unistudyLabBridge?.report(payload)`，可上报关键状态以便下一轮精准提问。',
        ].join('\n'),
    },
]);

export function validateSkillSlug(raw = '') {
    const slug = String(raw || '')
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9-]+/g, '-')
        .replace(/-+/g, '-')
        .replace(/^-|-$/g, '');
    if (!slug || !SKILL_SLUG_RE.test(slug) || slug.length > 64) {
        return '';
    }
    return slug;
}

export function formatSkillMarkdown({
    name,
    title = '',
    subjectTag = '通用',
    description = '',
    whenToUse = '',
    content = '',
}) {
    const slug = validateSkillSlug(name);
    if (!slug) {
        throw new Error('技能标识仅支持小写字母、数字与连字符（例如 geometry-aux-line）。');
    }
    const cleanDesc = String(description || title || slug).replace(/\r?\n/g, ' ').trim();
    const cleanWhen = String(whenToUse || '').replace(/\r?\n/g, ' ').trim();
    const cleanTitle = String(title || slug).replace(/\r?\n/g, ' ').trim();
    const cleanSubject = String(subjectTag || '通用').replace(/\r?\n/g, ' ').trim();
    const cleanBody = String(content || '').trim();
    if (!cleanBody) {
        throw new Error('技能正文内容不能为空。');
    }

    const escapeYaml = (v) => JSON.stringify(String(v || ''));
    const fmLines = [
        '---',
        `name: ${escapeYaml(slug)}`,
        `description: ${escapeYaml(cleanDesc)}`,
    ];
    if (cleanWhen) {
        fmLines.push(`when-to-use: ${escapeYaml(cleanWhen)}`);
    }
    fmLines.push(
        'metadata:',
        `  title: ${escapeYaml(cleanTitle)}`,
        `  subjectTag: ${escapeYaml(cleanSubject)}`,
        '---',
        '',
        cleanBody,
        '',
    );
    return fmLines.join('\n');
}

export function parseCustomSkillMarkdown(raw = '', fallbackSlug = '') {
    const text = String(raw || '').replace(/^\uFEFF/, '');
    let name = fallbackSlug;
    let description = '';
    let whenToUse = '';
    let title = '';
    let subjectTag = '自定义';
    let body = text.trim();

    const fmMatch = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
    if (fmMatch) {
        const fm = fmMatch[1];
        body = fmMatch[2].trim();
        const readKey = (key) => {
            const re = new RegExp(`^\\s*${key}\\s*:\\s*(.+)$`, 'm');
            const m = fm.match(re);
            if (!m) return '';
            const val = m[1].trim();
            if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
                try {
                    return JSON.parse(val.replace(/^'|'$/g, '"'));
                } catch (_err) {
                    return val.slice(1, -1);
                }
            }
            return val;
        };
        name = validateSkillSlug(readKey('name')) || fallbackSlug;
        description = readKey('description') || '';
        whenToUse = readKey('when-to-use') || readKey('whenToUse') || '';
        title = readKey('title') || '';
        subjectTag = readKey('subjectTag') || '自定义';
    }

    const firstHeading = body.match(/^#\s+(.+)$/m)?.[1]?.trim() || '';
    return {
        name: validateSkillSlug(name),
        title: title || firstHeading || name,
        subjectTag: subjectTag || '自定义',
        description: description || firstHeading || name,
        whenToUse,
        content: body,
    };
}

export async function loadCustomSkillFiles(skillsRoot) {
    const items = [];
    if (!skillsRoot) return items;
    let entries = [];
    try {
        entries = await fs.readdir(skillsRoot, { withFileTypes: true });
    } catch (_err) {
        return items;
    }

    for (const entry of entries) {
        if (entry.isDirectory()) {
            const slug = validateSkillSlug(entry.name);
            if (!slug) continue;
            const skillPath = path.join(skillsRoot, entry.name, 'SKILL.md');
            try {
                const raw = await fs.readFile(skillPath, 'utf8');
                const parsed = parseCustomSkillMarkdown(raw, slug);
                if (parsed.name && parsed.content) {
                    items.push({ ...parsed, path: skillPath, source: 'custom' });
                }
            } catch (_err) {
                // Skip folders without valid SKILL.md
            }
        } else if (entry.isFile() && /\.md$/i.test(entry.name)) {
            const slug = validateSkillSlug(entry.name.replace(/\.md$/i, ''));
            if (!slug) continue;
            const skillPath = path.join(skillsRoot, entry.name);
            try {
                const raw = await fs.readFile(skillPath, 'utf8');
                const parsed = parseCustomSkillMarkdown(raw, slug);
                if (parsed.name && parsed.content) {
                    items.push({ ...parsed, path: skillPath, source: 'custom' });
                }
            } catch (_err) {
                // Ignore unreadable files
            }
        }
    }
    return items.sort((a, b) => a.name.localeCompare(b.name));
}

export async function saveCustomSkillFile(skillsRoot, payload = {}) {
    const slug = validateSkillSlug(payload.name);
    if (!slug) {
        throw new Error('请填写合法的英文技能标识（小写字母、数字和连字符，例如 physics-optics）。');
    }
    const markdown = formatSkillMarkdown({ ...payload, name: slug });
    const skillDir = path.join(skillsRoot, slug);
    const skillPath = path.join(skillDir, 'SKILL.md');
    await fs.mkdir(skillDir, { recursive: true });
    await fs.writeFile(skillPath, markdown, 'utf8');
    return {
        ...parseCustomSkillMarkdown(markdown, slug),
        path: skillPath,
        source: 'custom',
    };
}

export async function deleteCustomSkillFile(skillsRoot, rawName = '') {
    const slug = validateSkillSlug(rawName);
    if (!slug) {
        throw new Error('技能标识格式无效。');
    }
    const dirPath = path.join(skillsRoot, slug);
    const flatPath = path.join(skillsRoot, `${slug}.md`);
    let removed = false;
    for (const target of [dirPath, flatPath]) {
        try {
            await fs.rm(target, { recursive: true, force: true });
            removed = true;
        } catch (_err) {
            // ignore
        }
    }
    return { removed, name: slug };
}

/**
 * Mounts both built-in pedagogy skills (rank 600) and live custom `<DATA_ROOT>/Skills/`
 * skills (rank 250) onto DeepSeek Harness's `ctx.skills` registry with explicit invalidation.
 */
export function mountEduSkillsProvider(skillRegistry, skillsRoot) {
    let invalidateBuiltin = () => {};
    let invalidateCustom = () => {};

    const builtinMap = new Map(BUILTIN_EDU_SKILLS.map((s) => [s.name, s]));

    const disposeBuiltin = skillRegistry.registerProvider((control) => {
        invalidateBuiltin = () => control.invalidate();
        return {
            name: 'unistudy-edu-builtin',
            async list() {
                return BUILTIN_EDU_SKILLS.map((s) => ({
                    name: s.name,
                    description: `${s.title}：${s.description}`,
                    whenToUse: s.whenToUse,
                    invocation: { modelInvocable: true, userInvocable: true },
                    source: 'bundled',
                    provider: 'unistudy-edu-builtin',
                    rank: BUNDLED_EDU_SKILL_RANK,
                    locator: s.name,
                    metadata: { title: s.title, subjectTag: s.subjectTag },
                }));
            },
            async get(candidate) {
                const found = builtinMap.get(String(candidate?.locator || candidate?.name || ''));
                if (!found) return undefined;
                return {
                    name: found.name,
                    description: `${found.title}：${found.description}`,
                    whenToUse: found.whenToUse,
                    invocation: { modelInvocable: true, userInvocable: true },
                    source: 'bundled',
                    provider: 'unistudy-edu-builtin',
                    content: found.content,
                    metadata: { title: found.title, subjectTag: found.subjectTag },
                };
            },
        };
    });

    const disposeCustom = skillRegistry.registerProvider((control) => {
        invalidateCustom = () => control.invalidate();
        return {
            name: 'unistudy-edu-custom',
            async list() {
                const customList = await loadCustomSkillFiles(skillsRoot);
                return customList.map((s) => ({
                    name: s.name,
                    path: s.path,
                    description: s.title && !s.description.startsWith(s.title)
                        ? `${s.title}：${s.description}`
                        : s.description,
                    whenToUse: s.whenToUse || undefined,
                    invocation: { modelInvocable: true, userInvocable: true },
                    source: 'custom',
                    provider: 'unistudy-edu-custom',
                    rank: CUSTOM_EDU_SKILL_RANK,
                    locator: s.path,
                    metadata: { title: s.title, subjectTag: s.subjectTag },
                }));
            },
            async get(candidate) {
                const filePath = String(candidate?.locator || candidate?.path || '');
                if (!filePath) return undefined;
                try {
                    const raw = await fs.readFile(filePath, 'utf8');
                    const parsed = parseCustomSkillMarkdown(raw, candidate?.name || '');
                    if (!parsed.name || !parsed.content) return undefined;
                    return {
                        name: parsed.name,
                        path: filePath,
                        description: parsed.description,
                        whenToUse: parsed.whenToUse || undefined,
                        invocation: { modelInvocable: true, userInvocable: true },
                        source: 'custom',
                        provider: 'unistudy-edu-custom',
                        content: parsed.content,
                        metadata: { title: parsed.title, subjectTag: parsed.subjectTag },
                    };
                } catch (_err) {
                    return undefined;
                }
            },
        };
    });

    return {
        invalidate() {
            invalidateBuiltin();
            invalidateCustom();
        },
        dispose() {
            disposeCustom();
            disposeBuiltin();
        },
    };
}

export async function buildEnrichedSkillList(skillRegistry, skillsRoot) {
    const builtinMap = new Map(BUILTIN_EDU_SKILLS.map((s) => [s.name, s]));
    const customFiles = await loadCustomSkillFiles(skillsRoot);
    const customMap = new Map(customFiles.map((s) => [s.name, s]));
    const summaries = await skillRegistry.list();
    return summaries.map((summary) => {
        const custom = customMap.get(summary.name);
        const builtin = builtinMap.get(summary.name);
        const isCustom = Boolean(custom) || summary.source === 'custom';
        return {
            name: summary.name,
            title: custom?.title || builtin?.title || summary.name,
            subjectTag: custom?.subjectTag || builtin?.subjectTag || (isCustom ? '自定义' : '教研'),
            description: custom?.description || builtin?.description || summary.description,
            whenToUse: custom?.whenToUse || builtin?.whenToUse || summary.whenToUse || '',
            source: isCustom ? 'custom' : 'builtin',
            overridesBuiltin: Boolean(custom && builtin),
            editable: isCustom,
            provider: summary.provider,
            path: custom?.path || summary.path || null,
        };
    });
}
