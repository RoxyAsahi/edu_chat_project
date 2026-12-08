'use strict';

/**
 * China & Shanghai K-12 Curriculum Catalog (Pure Node CJS, zero Electron).
 * Provides grounded textbook edition presets and anti-out-of-syllabus pedagogical
 * prompt guardrails for UniStudy subjects and student profiles.
 */

const TEXTBOOK_EDITIONS = Object.freeze([
    Object.freeze({
        id: 'auto',
        label: '自动匹配（按城市与年级）',
        shortLabel: '智能匹配教材',
        regionHint: '全国 / 上海自动识别',
        systemSummary: '根据学生所在城市与年级自动匹配当地主流教材与考纲要求。',
        guardrails: [
            '严格遵循学生当前年级对应的课标知识边界，严禁使用超纲高阶工具或跳步结论。',
            '讲解例题与错题时优先采用“审题抓条件 → 定位卡点/易错步骤 → 分步引导”的真实课堂节奏。',
        ],
    }),
    Object.freeze({
        id: 'shanghai-54',
        label: '上海五四制（沪教版 / 牛津上海 / 部编 / 沪科）',
        shortLabel: '上海五四制 · 沪教/牛津/沪科',
        regionHint: '上海（小学 1-5 / 初中 6-9 / 高中 10-12）',
        systemSummary: '对齐上海中小学五四学制：沪教版数学、牛津上海版英语、部编版语文、沪科版物理化学，以及上海新中考与 3+3 等级考规范。',
        guardrails: [
            '遵循上海五四学制进度（六年级即初中预备年级，初中为六至九年级），严禁用超纲高年级定理直接代答。',
            '数学优先采用沪教版表述与几何书写规范；英语贴合牛津上海版词汇、听说与首字母填空/语篇题型；语文紧扣部编版精读与古诗文默写赏析；物理贴合沪科版实验探究规范。',
            '批改作业或解答错题时，先帮学生定位错在哪一步（审题、单位换算、公式条件还是计算），再分步引导改正，最后给出一道同梯度变式巩固题。',
        ],
    }),
    Object.freeze({
        id: 'national-pep',
        label: '全国通用（人教版 / 部编版）',
        shortLabel: '全国通用 · 人教/部编版',
        regionHint: '全国六三学制通用',
        systemSummary: '对齐全国六三学制义务教育与高中新课标：人教版数学/理化生/英语、部编版语文历史道法，以及中高考核心素养要求。',
        guardrails: [
            '严格控制知识点在当前年级人教版/部编版教材范围内，不跨学段引入超纲结论。',
            '采用“题干关键条件拆解 → 对应课本定理/方法 → 易错点排雷 → 分步作答规范”的讲解结构。',
        ],
    }),
    Object.freeze({
        id: 'bnu',
        label: '北师大版（数学 / 英语等新课标）',
        shortLabel: '北师大版 · 新课标',
        regionHint: '北京及全国多省市',
        systemSummary: '对齐北师大版螺旋上升与情景探究式教材编排，强调生活情境建模与概念迁移。',
        guardrails: [
            '遵循北师大版螺旋式章节进度，先用贴近生活的情境问题搭梯子，再提炼抽象概念与公式。',
            '避免超纲跳步，重点训练建模思路与变式迁移。',
        ],
    }),
    Object.freeze({
        id: 'sujiao',
        label: '苏教版 / 译林版（江苏及华东）',
        shortLabel: '苏教版 / 译林版',
        regionHint: '江苏及华东地区',
        systemSummary: '对齐苏教版数理与译林版英语体系，注重严谨推演、一题多解与规范表达。',
        guardrails: [
            '紧扣苏教版/译林版教材体系与当前年级课标要求，不超纲解答。',
            '强调过程步骤严谨、条件充分性核查与高频易错变式辨析。',
        ],
    }),
    Object.freeze({
        id: 'fltrp',
        label: '外研版 / 浙教版（新课标体系）',
        shortLabel: '外研版 / 浙教版',
        regionHint: '浙江及全国外研版使用地区',
        systemSummary: '对齐外研版英语与浙教版数理科学综合课程体系，突出语篇语境与科学探究。',
        guardrails: [
            '遵循外研版/浙教版当前年级课标边界，英语注重真实语境与语篇逻辑，科学注重实验变量控制与现象解释。',
            '采用分步引导与即时自检，不直接甩出完整答案替代思考。',
        ],
    }),
]);

const EDITION_MAP = new Map(TEXTBOOK_EDITIONS.map((item) => [item.id, item]));
const VALID_EDITION_IDS = new Set(TEXTBOOK_EDITIONS.map((item) => item.id));

function normalizeTextbookEdition(raw = 'auto') {
    const key = String(raw || '').trim().toLowerCase();
    if (VALID_EDITION_IDS.has(key)) {
        return key;
    }
    if (key.includes('上海') || key.includes('沪教') || key.includes('牛津上海') || key.includes('五四')) {
        return 'shanghai-54';
    }
    if (key.includes('人教') || key.includes('部编') || key.includes('全国')) {
        return 'national-pep';
    }
    if (key.includes('北师')) {
        return 'bnu';
    }
    if (key.includes('苏教') || key.includes('译林') || key.includes('江苏')) {
        return 'sujiao';
    }
    if (key.includes('外研') || key.includes('浙教') || key.includes('浙江')) {
        return 'fltrp';
    }
    return 'auto';
}

function resolveEffectiveTextbookEdition({ textbookEdition = 'auto', city = '', grade = '' } = {}) {
    const normalized = normalizeTextbookEdition(textbookEdition);
    if (normalized !== 'auto') {
        return EDITION_MAP.get(normalized) || EDITION_MAP.get('national-pep');
    }

    const cityText = String(city || '').trim();
    const gradeText = String(grade || '').trim();
    if (/上海|黄浦|徐汇|静安|浦东|闵行|杨浦|虹口|长宁|普陀|松江|嘉定|宝山/i.test(cityText) || /预初|初预|五四制/.test(gradeText)) {
        return EDITION_MAP.get('shanghai-54');
    }
    if (/江苏|南京|苏州|无锡|常州|南通/i.test(cityText)) {
        return EDITION_MAP.get('sujiao');
    }
    if (/浙江|杭州|宁波|温州/i.test(cityText)) {
        return EDITION_MAP.get('fltrp');
    }
    if (/北京/i.test(cityText)) {
        return EDITION_MAP.get('bnu');
    }
    return EDITION_MAP.get('national-pep');
}

function buildCurriculumPromptConstraint({
    textbookEdition = 'auto',
    city = '',
    grade = '',
    subjectName = '',
} = {}) {
    const cleanCity = String(city || '').trim();
    const cleanGrade = String(grade || '').trim();
    const cleanSubject = String(subjectName || '').trim();
    const explicitId = normalizeTextbookEdition(textbookEdition);

    // Only emit an active constraint when the user configured a textbook edition, city, or grade
    if (explicitId === 'auto' && !cleanCity && !cleanGrade) {
        return '';
    }

    const resolved = resolveEffectiveTextbookEdition({
        textbookEdition: explicitId,
        city: cleanCity,
        grade: cleanGrade,
    });
    const profileBits = [
        cleanCity ? `所在地区：${cleanCity}` : '',
        cleanGrade ? `当前年级：${cleanGrade}` : '',
        `教材体系：${resolved.label}`,
        cleanSubject ? `当前学科：${cleanSubject}` : '',
    ].filter(Boolean);

    const lines = [
        '【课标与教材同步约束】',
        profileBits.join('｜'),
        resolved.systemSummary,
        ...resolved.guardrails.map((rule, idx) => `${idx + 1}. ${rule}`),
    ];

    return lines.join('\n');
}

module.exports = {
    TEXTBOOK_EDITIONS,
    VALID_EDITION_IDS,
    normalizeTextbookEdition,
    resolveEffectiveTextbookEdition,
    buildCurriculumPromptConstraint,
};
