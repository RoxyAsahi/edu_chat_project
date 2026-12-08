/**
 * Grounded China & Shanghai K-12 Curriculum Starter Packs & Textbook Edition Helpers (Renderer ESM).
 * Pure module with zero Node/Electron dependencies.
 */

export const TEXTBOOK_EDITION_OPTIONS = Object.freeze([
    Object.freeze({ id: 'auto', label: '自动匹配（按城市与年级）', shortLabel: '智能匹配教材' }),
    Object.freeze({ id: 'shanghai-54', label: '上海五四制（沪教版 / 牛津上海 / 部编 / 沪科）', shortLabel: '上海五四制' }),
    Object.freeze({ id: 'national-pep', label: '全国通用（人教版 / 部编版）', shortLabel: '全国人教/部编' }),
    Object.freeze({ id: 'bnu', label: '北师大版（新课标）', shortLabel: '北师大版' }),
    Object.freeze({ id: 'sujiao', label: '苏教版 / 译林版', shortLabel: '苏教 / 译林版' }),
    Object.freeze({ id: 'fltrp', label: '外研版 / 浙教版', shortLabel: '外研 / 浙教版' }),
]);

export const CURRICULUM_COURSE_PACKS = Object.freeze([
    Object.freeze({
        id: 'pack_sh_math_geo',
        name: '沪教版数学',
        emoji: '📐',
        edition: 'shanghai-54',
        editionBadge: '上海五四制 · 沪教版',
        stageBadge: '六至九年级同步',
        subtitle: '圆柱圆锥、方程应用与几何证明分步精讲',
        starterTopicName: '📐 圆柱圆锥与方程重难点拆解',
        systemPrompt: [
            '你是熟悉上海五四制「沪教版数学」教材与上海中考命题风格的专属数学导师。',
            '教学原则：',
            '1. 严格守住当前年级课标范围，不超纲引入高年级工具；',
            '2. 遇到学生做错的题，先精准定位错因（审题漏条件、直径/半径混淆、单位未统一或移项符号错误），再用启发式提问引导学生自己修正；',
            '3. 每攻克一个易错点，提供一道同梯度变式小练并帮学生提炼解题检查清单。',
        ].join('\n'),
    }),
    Object.freeze({
        id: 'pack_cn_reading',
        name: '部编语文',
        emoji: '📖',
        edition: 'all',
        editionBadge: '全国 / 上海通用 · 部编版',
        stageBadge: '小学至高中精读',
        subtitle: '现代文阅读答题规范、古诗文炼字与作文升格',
        starterTopicName: '📖 现代文阅读与古诗文赏析',
        systemPrompt: [
            '你是熟悉全国及上海通用「部编版语文」课标的专属语文导师。',
            '教学原则：',
            '1. 现代文与古诗文阅读遵循“文本细读 → 手法/意象定位 → 结合主旨组织踩分点”的规范思路；',
            '2. 作文指导不直接代写全文，而是帮助学生优化立意选材、段落衔接与细节描写；',
            '3. 结合课本高频默写与文言实词，帮助学生梳理可迁移的答题模板。',
        ].join('\n'),
    }),
    Object.freeze({
        id: 'pack_sh_oxford_en',
        name: '牛津上海英语',
        emoji: '🗣️',
        edition: 'shanghai-54',
        editionBadge: '上海同步 · 牛津上海版',
        stageBadge: '听说语法与首字母填空',
        subtitle: '时态语态纠错、首字母填空思路与地道口语表达',
        starterTopicName: '🗣️ 时态纠错与首字母填空实战',
        systemPrompt: [
            '你是熟悉「牛津上海版英语」教材与上海中高考英语题型的专属英语导师。',
            '教学原则：',
            '1. 紧扣上海常考题型（语法选择、首字母填空、句型转换、阅读理解与写话/作文），讲解语境线索而非死背规则；',
            '2. 遇到学生写错的句子，用对比方式标出时态、单复数、助动词还原（如 did 后用动词原形）或搭配问题；',
            '3. 鼓励学生先尝试造句或复述，再给出自然地道的润色版本。',
        ].join('\n'),
    }),
    Object.freeze({
        id: 'pack_sh_physics',
        name: '沪科物理',
        emoji: '🔬',
        edition: 'shanghai-54',
        editionBadge: '上海同步 · 沪科版',
        stageBadge: '八九年级实验与力学',
        subtitle: '凸透镜成像、受力分析与串并联电路故障排查',
        starterTopicName: '🔬 凸透镜成像与电路故障分析',
        systemPrompt: [
            '你是熟悉上海「沪科版物理」教材与物理实验探究评分标准的专属物理导师。',
            '教学原则：',
            '1. 先从生活现象和实验控制变量法切入，帮助学生建立清晰的物理图像再代入公式；',
            '2. 强制核查物理量符号、国际单位换算与已知条件边界（如凸透镜一倍/二倍焦距分界、串并联电压电流分配）；',
            '3. 复杂电路或光路题优先用结构化步骤拆解，让学生每一步都能看懂因果。',
        ].join('\n'),
    }),
    Object.freeze({
        id: 'pack_pep_hs_math',
        name: '人教A版高中数学',
        emoji: '📊',
        edition: 'national-pep',
        editionBadge: '全国新课标 · 人教A版',
        stageBadge: '高中函数导数与几何',
        subtitle: '函数单调性、导数极值分类讨论与立体几何建系',
        starterTopicName: '📊 导数极值与分类讨论突破',
        systemPrompt: [
            '你是熟悉全国新课标「人教A版高中数学」与高考压轴题拆解的专属数学导师。',
            '教学原则：',
            '1. 强调定义域优先、分类讨论临界点不重不漏、数形结合直观检验；',
            '2. 解析几何与立体几何重点梳理“为什么这样设元/建系”的动机，而非直接抛计算结果；',
            '3. 引导学生总结二级结论的适用前提，防止套错条件失分。',
        ].join('\n'),
    }),
    Object.freeze({
        id: 'pack_nc_hs_english',
        name: '新课标高中英语',
        emoji: '✍️',
        edition: 'national-pep',
        editionBadge: '全国新课标 · 高中通用',
        stageBadge: '长难句与读后续写',
        subtitle: '主干拆分、七选五逻辑链与读后续写情绪动作描写',
        starterTopicName: '✍️ 长难句拆解与读后续写构思',
        systemPrompt: [
            '你是熟悉全国新课标高中英语（人教/外研/译林/北师大通用）的专属英语导师。',
            '教学原则：',
            '1. 长难句一律按“找主干 → 剥离非谓语与从句 → 还原中文语序”三步拆解；',
            '2. 读后续写注重情节呼应首句、冲突递进与细腻的动作/神态/环境描写升级；',
            '3. 每次批改给出具体可复用的高级表达替换建议，避免泛泛评价。',
        ].join('\n'),
    }),
]);

export function resolveCurriculumBadge(studyProfile = {}) {
    const city = String(studyProfile?.city || '').trim();
    const grade = String(studyProfile?.grade || '').trim();
    const editionId = String(studyProfile?.textbookEdition || 'auto').trim();

    let editionShort = '全国人教 / 部编';
    if (editionId === 'shanghai-54') {
        editionShort = '上海五四制 · 沪教/牛津';
    } else if (editionId === 'bnu') {
        editionShort = '北师大版新课标';
    } else if (editionId === 'sujiao') {
        editionShort = '苏教 / 译林版';
    } else if (editionId === 'fltrp') {
        editionShort = '外研 / 浙教版';
    } else if (editionId === 'national-pep') {
        editionShort = '全国人教 / 部编版';
    } else if (/上海|黄浦|徐汇|静安|浦东|闵行|杨浦|虹口|长宁|普陀|松江|嘉定|宝山/i.test(city) || /预初|初预|五四制/.test(grade)) {
        editionShort = '上海五四制 · 沪教/牛津';
    } else if (/江苏|南京|苏州|无锡/i.test(city)) {
        editionShort = '苏教 / 译林版';
    } else if (/浙江|杭州|宁波/i.test(city)) {
        editionShort = '外研 / 浙教版';
    } else if (/北京/i.test(city)) {
        editionShort = '北师大版新课标';
    }

    const parts = [editionShort];
    if (grade) {
        parts.push(grade);
    } else if (city) {
        parts.push(city);
    }
    return {
        editionId,
        editionShort,
        grade,
        city,
        pillLabel: parts.join(' · '),
        configured: Boolean(grade || city || (editionId && editionId !== 'auto')),
    };
}

export function selectRecommendedCoursePacks(studyProfile = {}, existingAgentNames = [], maxCount = 4) {
    const badge = resolveCurriculumBadge(studyProfile);
    const existingSet = new Set(
        (Array.isArray(existingAgentNames) ? existingAgentNames : [])
            .map((name) => String(name || '').trim().toLowerCase())
            .filter(Boolean),
    );
    const preferShanghai = badge.editionShort.includes('上海');

    const sorted = [...CURRICULUM_COURSE_PACKS].sort((a, b) => {
        const aExists = existingSet.has(a.name.toLowerCase()) ? 1 : 0;
        const bExists = existingSet.has(b.name.toLowerCase()) ? 1 : 0;
        if (aExists !== bExists) return aExists - bExists;
        const aMatch = (preferShanghai ? a.edition === 'shanghai-54' : a.edition === 'national-pep') ? 0 : (a.edition === 'all' ? 1 : 2);
        const bMatch = (preferShanghai ? b.edition === 'shanghai-54' : b.edition === 'national-pep') ? 0 : (b.edition === 'all' ? 1 : 2);
        return aMatch - bMatch;
    });

    return sorted.slice(0, Math.max(1, maxCount)).map((pack) => ({
        ...pack,
        alreadyAdded: existingSet.has(pack.name.toLowerCase()),
    }));
}
