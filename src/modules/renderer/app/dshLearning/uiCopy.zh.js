/**
 * The words students see, in one place. Every entry point that names the same
 * thing (command palette, the "/" menu in the composer, the title bar) takes its
 * label from here so one thing has one name.
 *
 * Rules (see the glossary doc "UniStudy 界面术语表与改名对照"):
 *   - say what it does, not what technology it is;
 *   - no internal or product names on screen (BANNED_UI_TERMS);
 *   - labels about six characters at most, hints about twenty.
 */

/** The four top-level groups plus a fifth for rarely used tools. */
export const UI_GROUPS = Object.freeze({
    today: '今天',
    understand: '理解',
    practice: '练习',
    review: '复习',
    more: '更多',
});

/** Titles in the app's top bar. */
export const UI_NAV = Object.freeze({
    overview: '今天',
    workspace: '理解',
    notes: '复习',
    shelf: '我的资料',
});

/**
 * Learning commands, keyed by slash-command name. `group` is one of UI_GROUPS;
 * `advanced` commands stay out of the palette's default list and show up once
 * the student searches for them.
 */
export const UI_COMMANDS = Object.freeze({
    today: { group: 'today', title: '开始今天的学习', hint: '复习到期的、补弱项、学一点新的' },
    goal: { group: 'today', title: '设定学习目标', hint: '目标会一直显示在输入框上方' },
    focus: { group: 'today', title: '专注计时', hint: '专注 25 分钟，结束后看做了多少题' },

    study: { group: 'understand', title: '引导学', hint: '先问你，不直接给答案' },
    plan: { group: 'understand', title: '先列计划', hint: '先列出学习步骤，再一步步做' },
    ask: { group: 'understand', title: '摸底提问', hint: '答几个小问题，定下讲法和重点' },
    skill: { group: 'understand', title: '学科讲法', hint: '按学科专属方法拆题，也可自建讲法' },
    workflow: { group: 'understand', title: '场景工作流', hint: '一键启动精读、刷题订正、作文升格与教学包' },
    team: { group: 'understand', title: '教研会诊', hint: '请多位学科助手分工诊断、验算和出变式' },
    companion: { group: 'understand', title: '分节学', hint: '一节一节讲，每节先试一题' },
    mindmap: { group: 'understand', title: '思维导图', hint: '点任意一个节点就能接着问' },
    audio: { group: 'understand', title: '听讲概览', hint: '两个人聊着讲一遍，随时追问' },

    quest: { group: 'practice', title: '动手实验', hint: '拖一拖、调一调来理解' },
    board: { group: 'practice', title: '草稿白板', hint: '画几何辅助线、受力图并发给 Unico 批改' },
    essay: { group: 'practice', title: '作文批改', hint: '中英文按量表评分与逐句润色' },
    feynman: { group: 'practice', title: '讲给我听', hint: '用自己的话讲一遍，看漏了什么' },
    exam: { group: 'practice', title: '闭卷自测', hint: '限时小卷，答错的明天再练' },
    briefing: { group: 'practice', title: '考前速查', hint: '易错点对比和几道回忆小题' },
    preview: { group: 'understand', title: '课前预习', hint: '下节课先看十分钟，带着问题去听' },
    recap: { group: 'review', title: '课后复盘', hint: '刚上完的课先自己回忆，再查漏补题' },

    fsrs: { group: 'review', title: '开始复习', hint: '复习快忘的卡，看看会了多少' },
    handout: { group: 'review', title: '导出讲义', hint: '把本轮对话整理成干净的复盘讲义或 PDF' },

    compact: { group: 'more', title: '整理对话', hint: '对话太长时帮你压短', advanced: true },
    fork: { group: 'more', title: '从这里另开', hint: '保留前面的对话，另开一支', advanced: true },
    inspector: { group: 'more', title: '运行记录', hint: '给想排查问题的人看的', advanced: true },
    keys: { group: 'more', title: '快捷键', hint: '查看全部快捷指令与键盘快捷键', advanced: true },
    recall: { group: 'more', title: '记忆联想', hint: '看看 Unico 这次想起了哪些旧内容', advanced: true },
    privacy: { group: 'more', title: '无痕模式', hint: '临时暂停记忆读写，不留痕迹', advanced: true },
});

/** Glossary: internal concept → the one name used on screen, plus a hint. */
export const UI_TERMS = Object.freeze([
    { internal: 'Socratic / Study Mode', label: '引导学', hint: 'Unico 先问你、一步步提示，不直接给答案' },
    { internal: 'Quest card', label: '练习卡', hint: '一道小题，答完会记进复习' },
    { internal: 'FSRS', label: '复习排期', hint: '快忘的时候提醒你复习' },
    { internal: 'Due cards', label: '待复习', hint: '今天该复习的卡' },
    { internal: 'Concept mastery', label: '掌握程度', hint: '每个知识点你会了多少' },
    { internal: 'Misconception tag', label: '错因', hint: '你是在哪一步想差了' },
    { internal: 'Pretest', label: '先测一测', hint: '学之前先做几道题，看看哪里会' },
    { internal: 'Variant practice', label: '换一道再练', hint: '同一个知识点换一种问法' },
    { internal: 'Source / 知识库', label: '资料', hint: '你传进来的课本、讲义和错题' },
    { internal: 'Source guide', label: '资料导读', hint: 'Unico 帮你整理的要点' },
    { internal: 'AI memory / diary', label: 'Unico 记得的事', hint: 'Unico 记下的你的习惯和易错点' },
    { internal: 'Interactive lab', label: '动手实验', hint: '拖一拖、调一调来理解' },
    { internal: 'Artifact', label: '学习工具', hint: '思维导图、听讲、速查表等' },
    { internal: 'Compaction', label: '整理对话', hint: '对话太长时帮你压短' },
    { internal: 'Fork', label: '从这里另开', hint: '保留前面的对话，开一个新分支' },
    { internal: 'Plan mode', label: '先列计划', hint: '先列出学习步骤，再一步步做' },
    { internal: 'Topic', label: '课题', hint: '一次学习的主题' },
    { internal: 'Subject', label: '学科', hint: '数学、语文、英语……' },
]);

/**
 * Words that must not appear in text a student reads: internal part names,
 * file formats, other products, and technology names that say "how" instead of
 * "what". Checked by tests/renderer-ui-banned-terms.test.js.
 */
export const BANNED_UI_TERMS = Object.freeze([
    'DSH', 'JSONL', 'VCPChat', 'deepseek', 'Claude', 'Source', 'SessionProjection', 'Subagent',
    'FSRS', 'KaTeX', 'SVG', 'Compaction', 'Plan Mode', 'IDF', 'BM25', '苏格拉底',
]);

export function uiCommand(name) {
    return UI_COMMANDS[name] || null;
}
