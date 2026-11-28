/**
 * Shared constants, preset catalogs, and safe formatting helpers for
 * UniStudy 2.0 DeepSeek Harness (dsh) Learning views.
 */

export const UNICO_STICKER_BASE = '../assets/emoticons/表情包/';

export function escapeHtml(value = '') {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

/**
 * Safely format inline Markdown (**bold**, `code`) and Chinese key-term brackets (【...】)
 * AFTER full HTML escaping to guarantee zero XSS while eliminating raw asterisks in UI.
 */
export function renderInlineRichText(value = '') {
    return escapeHtml(value)
        .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
        .replace(/`([^`]+)`/g, '<code class="dsh-inline-code">$1</code>')
        .replace(/【([^】]+)】/g, '<mark class="dsh-inline-mark">$1</mark>');
}

export function unwrapIpc(response) {
    if (!response) return null;
    if (response.ok === true && 'data' in response) return response.data;
    if (response.success === true && 'data' in response) return response.data;
    return response;
}

export function stickerUrl(filename = '开始吧.jpg') {
    return `${UNICO_STICKER_BASE}${encodeURIComponent(filename)}`;
}

export function formatSourceBadge(sourceRef) {
    if (!sourceRef) return '当前学习资料';
    if (typeof sourceRef === 'string') return sourceRef;
    return `${sourceRef.docName || '学习资料'}${sourceRef.location ? ` · ${sourceRef.location}` : ''}`;
}

export function getCardHowToTip(card) {
    switch (card?.type) {
    case 'interactive_lab':
        if (card?.labKind === 'optics_lens') {
            return '① 拖动右侧物距滑块（或直接左右拖动光具座上的蜡烛）观察实像/虚像光路 → ② 选出你的结论 → ③ 点右下角「检查答案」';
        }
        if (card?.labKind === 'chicken_rabbit') {
            return '① 先点「假设全是鸡」看少了多少只脚 → ② 拖动兔子数量滑块凑出 28 只脚 → ③ 选出结论点「检查答案」';
        }
        if (card?.labKind === 'calculus_tangent') {
            return '① 左右拖动切点 x₀（或点下方关键点按钮）观察切线斜率 f\'(x₀) 变色与翻号 → ② 选出结论点「检查答案」';
        }
        return '① 拖动右侧滑块（或直接鼠标旋转 3D 图形）观察数字变化 → ② 选出你的结论 → ③ 点右下角「检查答案」';
    case 'spot_bug':
        return '① 点出下面解题过程中最先算错的那一行 → ② 选一个正确改法 → ③ 点右下角「检查答案」';
    case 'assemble':
        return '① 按顺序点击下方积木块拼出完整思路（小心混入的干扰块）→ ② 点右下角「检查答案」';
    case 'active_recall':
        return '① 先在心里回忆答案 → ② 核对解析 → ③ 按真实记住程度点 1~4 打分，系统自动安排下次复习';
    default:
        return '① 先看上方课本依据，再选出最准确的一项 → ② 拿不准可以点左下角「提示」，Unico 会一步步启发你';
    }
}

export function iconHtml(name, extraClass = '') {
    const cls = extraClass ? `material-symbols-outlined ui-icon ${extraClass}` : 'material-symbols-outlined ui-icon';
    return `<span class="${cls}" aria-hidden="true">${escapeHtml(name)}</span>`;
}

export function goalMarkup(done, labelHtml) {
    return `${iconHtml(done ? 'check_circle' : 'radio_button_unchecked', 'ui-icon--goal')}<span>${labelHtml}</span>`;
}

export const QUEST_PRESET_GROUPS = [
    {
        label: '小学高年级',
        items: [
            { id: 'elem_chicken_rabbit', questId: 'quest_elem_chicken_rabbit', icon: 'bird', title: '鸡兔同笼假设法', tag: '沙盒' },
            { id: 'chinese_poetry', questId: 'quest_chinese_poetry', icon: 'history_edu', title: '《十五夜望月》炼字', tag: '古诗' },
        ],
    },
    {
        label: '初中',
        items: [
            { id: 'math_cone', questId: 'quest_math_cone', icon: 'cone_3d', title: '圆锥体积 3D', tag: '3D' },
            { id: 'physics_optics', questId: 'quest_physics_optics', icon: 'telescope', title: '凸透镜光路', tag: '光路' },
            { id: 'english_past', questId: 'quest_english_past', icon: 'languages', title: '一般过去时', tag: '语法' },
        ],
    },
    {
        label: '高中',
        items: [
            { id: 'high_calculus', questId: 'quest_high_calculus', icon: 'chart_line', title: '导数极值切线', tag: '切线' },
        ],
    },
    {
        label: '大学 / 科创竞赛',
        items: [
            { id: 'uni_paper_reading', questId: 'quest_uni_paper_reading', icon: 'flask', title: '论文精读与排雷', tag: '科研' },
        ],
    },
    {
        label: '自定义',
        items: [
            { id: '__compile__', questId: '', icon: 'sparkles', title: '围绕当前话题出题', tag: 'AI' },
        ],
    },
];

export const GUIDE_GRADE_TABS = [
    { id: 'all', icon: 'layers', label: '全部学段' },
    { id: 'elem', icon: 'sprout', label: '小学' },
    { id: 'middle', icon: 'book_open', label: '初中' },
    { id: 'high', icon: 'graduation_cap', label: '高中' },
    { id: 'uni', icon: 'microscope', label: '大学/竞赛' },
];

export const GUIDED_DEMO_CASES = [
    {
        id: 'case_elem_chicken_rabbit',
        grades: ['elem'],
        gradeLabel: '小学 5–6 年级',
        scenario: '课前启蒙',
        badgeIcon: 'bird',
        badge: '小学数学',
        accent: 'amber',
        title: '鸡兔同笼假设法沙盒',
        desc: '拖滑块看脚数差，一眼看懂“假鸡得兔”',
        cta: '体验',
    },
    {
        id: 'case_chinese_poetry',
        grades: ['elem'],
        gradeLabel: '小学 6 年级',
        scenario: '课文精读',
        badgeIcon: 'history_edu',
        badge: '小学语文',
        accent: 'amber',
        title: '《十五夜望月》炼字',
        desc: '辨析“落”字化虚为实，拼出满分赏析思路',
        cta: '体验',
    },
    {
        id: 'case_math_cone',
        grades: ['middle'],
        gradeLabel: '初中七年级',
        scenario: '考前急救',
        badgeIcon: 'cone_3d',
        badge: '初中数学',
        accent: 'blue',
        title: '圆锥体积 3D 实验',
        desc: '拖滑块看体积 4 倍变化，揪出“直径陷阱”',
        cta: '体验',
    },
    {
        id: 'case_physics_optics',
        grades: ['middle'],
        gradeLabel: '初中八年级',
        scenario: '实验探究',
        badgeIcon: 'telescope',
        badge: '初中物理',
        accent: 'cyan',
        title: '凸透镜光路实验',
        desc: '拖蜡烛看实像虚像切换，破除光屏承接误区',
        cta: '体验',
    },
    {
        id: 'case_english_past',
        grades: ['middle'],
        gradeLabel: '初中七–八年级',
        scenario: '作业排雷',
        badgeIcon: 'languages',
        badge: '初中英语',
        accent: 'green',
        title: '一般过去时排雷',
        desc: '治好 Did you went 双重过去式丢分',
        cta: '体验',
    },
    {
        id: 'case_high_calculus',
        grades: ['high'],
        gradeLabel: '高二–高三',
        scenario: '高考压轴',
        badgeIcon: 'chart_line',
        badge: '高中数学',
        accent: 'indigo',
        title: '导数极值与切线斜率',
        desc: '拖切点看 f\'(x) 变号，破除驻点伪极值坑',
        cta: '体验',
    },
    {
        id: 'case_uni_paper_reading',
        grades: ['uni'],
        gradeLabel: '大学 / 科创竞赛',
        scenario: '论文科研',
        badgeIcon: 'flask',
        badge: '科研实证',
        accent: 'violet',
        title: 'AI 论文精读与排雷',
        desc: '揪出数据泄露，掌握消融实验与答辩闭环',
        cta: '体验',
    },
    {
        id: 'case_fsrs_review',
        grades: ['elem', 'middle', 'high', 'uni'],
        gradeLabel: '全学段通用',
        scenario: '考前复习',
        badgeIcon: 'neurology',
        badge: '智能复习',
        accent: 'violet',
        title: '防遗忘卡与 12 节点图',
        desc: '换变式题测真懂，点击任意节点定位薄弱点',
        cta: '打开',
    },
];
