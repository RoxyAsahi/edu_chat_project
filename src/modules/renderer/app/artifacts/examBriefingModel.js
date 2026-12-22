/**
 * "考前速查" exam briefing pure model.
 *
 * The content comes from the model, generated from the student's own records
 * (see artifactGeneration.js). Without it, a generic template is returned
 * with isExample: true so the view labels it 「示例」.
 *
 * Synthesizes an active-recall briefing document containing:
 *  - Core Takeaways (with KaTeX support)
 *  - Searchable Key Terms Glossary
 *  - High-Frequency Exam Traps (Wrong vs Right comparison)
 *  - Revealable Short-Answer Active Recall Prompts
 */

function cleanText(raw = '', maxLen = 140) {
    const cleaned = String(raw || '')
        .replace(/<[^>]+>/g, ' ')
        .replace(/[`*_>#~[\]()]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    if (!cleaned) return '';
    return cleaned.length > maxLen ? `${cleaned.slice(0, Math.max(8, maxLen - 1)).trim()}…` : cleaned;
}

function buildGenericBriefing({ subjectName, topicTitle, sourceNames, topicNotes, chatHistory }) {
    const label = topicTitle && topicTitle !== '默认话题' ? topicTitle : subjectName;
    const noteGlossary = (Array.isArray(topicNotes) ? topicNotes : []).slice(0, 4).map((n, i) => ({
        term: cleanText(n.title || `核心笔记 ${i + 1}`, 34),
        def: cleanText(n.content || '本话题下沉淀的结构化学习要点。', 110),
        tag: '笔记',
    }));
    const chatTakeaways = (Array.isArray(chatHistory) ? chatHistory : [])
        .filter((m) => m && m.role === 'assistant' && !m.isThinking && String(m.content || '').trim().length > 20)
        .slice(-3)
        .map((m) => cleanText(m.content, 110));

    return {
        title: `${label} · 考前速查指南`,
        subtitle: sourceNames.length > 0 ? `锚定 ${sourceNames.length} 份学科资料` : `${subjectName} 主动回忆与易错避坑清单`,
        takeaways: chatTakeaways.length > 0 ? chatTakeaways : [
            `先把 **${label}** 压缩成 3 条不可再简化的核心定义或公理。`,
            '用自己的话复述每条结论的成立前提与边界反例（费曼检验）。',
            '将高频混淆点与错题加入复习计划，考前只攻克薄弱项。',
        ],
        glossary: noteGlossary.length >= 2 ? noteGlossary : [
            { term: `${label} 核心定义`, def: '概念成立的充要条件与最直观的典型例子。', tag: '定义' },
            { term: '关键推导主线', def: '从已知前提推导出核心结论的 2~3 步桥梁。', tag: '方法' },
            { term: '边界与反例', def: '条件失效时的典型反例，常用于考场辨析题。', tag: '辨析' },
        ],
        traps: [
            {
                id: 'trap-gen-1',
                title: '只记结论不核对适用前提',
                wrong: '见题直接套用模板公式，忽略题干隐含限定条件',
                right: '动笔前先列出题干给的 2 个前提条件并逐一核对适用范围',
                why: '中高频压轴题通常在前提条件或单位换算处设下陷阱。',
            },
            {
                id: 'trap-gen-2',
                title: '把“看懂解析”误当成“独立会做”',
                wrong: '只浏览一遍答案就跳过，未做遮挡复述或变式检验',
                right: '合上解析完整默写关键步骤，并让 Unico 出 1 道同型变式题',
                why: '主动提取（Active Recall）比被动重读的长期留存率高出数倍。',
            },
        ],
        shortAnswers: [
            {
                id: 'qa-gen-1',
                question: `如果只用 30 秒向零基础同学讲清「${label}」，你会先讲哪一个核心直觉？`,
                answer: '尝试先给一个生活中的具象类比，再过渡到正式术语或公式，确保听者能说出它解决了什么问题。',
            },
            {
                id: 'qa-gen-2',
                question: `在「${label}」中最容易混淆的一组概念是什么？它们最核心的分界线在哪里？`,
                answer: '写出两者的适用条件对比表，并各自配一个正例与一个反例；不确定时可直接点击下方「问 Unico 点评」。',
            },
        ],
    };
}

export function buildExamBriefingData({
    subjectName = '当前学科',
    topicTitle = '',
    chatHistory = [],
    topicNotes = [],
    sourceDocs = [],
    generated = null,
} = {}) {
    const safeSubject = cleanText(subjectName, 24) || '当前学科';
    const safeTopic = cleanText(topicTitle, 28);
    const sourceNames = (Array.isArray(sourceDocs) ? sourceDocs : [])
        .map((d) => String(d?.name || '').trim())
        .filter(Boolean);
    const label = safeTopic && safeTopic !== '默认话题' ? safeTopic : safeSubject;

    if (generated && Array.isArray(generated.takeaways) && generated.takeaways.length > 0) {
        const rawTitle = cleanText(generated.title, 40) || label;
        const finalTitle = /考前速查/.test(rawTitle) ? rawTitle : `${rawTitle} · 考前速查`;
        return {
            title: finalTitle,
            subtitle: '根据你的错题、记忆情况和最近的对话生成',
            takeaways: generated.takeaways,
            glossary: Array.isArray(generated.glossary) ? generated.glossary : [],
            traps: Array.isArray(generated.traps) ? generated.traps : [],
            shortAnswers: Array.isArray(generated.shortAnswers) ? generated.shortAnswers : [],
            isExample: false,
        };
    }
    return {
        ...buildGenericBriefing({
            subjectName: safeSubject,
            topicTitle: safeTopic,
            sourceNames,
            topicNotes,
            chatHistory,
        }),
        isExample: true,
    };
}

export function filterGlossaryTerms(glossary = [], query = '') {
    const list = Array.isArray(glossary) ? glossary : [];
    const needle = String(query || '').trim().toLowerCase();
    if (!needle) return list;
    return list.filter((item) => {
        const hay = `${item?.term || ''} ${item?.def || ''} ${item?.tag || ''}`.toLowerCase();
        return hay.includes(needle);
    });
}

export function examBriefingToMarkdown(briefing) {
    if (!briefing) return '';
    const lines = [
        `# ${briefing.title}`,
        '',
        briefing.subtitle ? `> ${briefing.subtitle}` : '',
        '',
        '## 核心速记',
        ...(briefing.takeaways || []).map((t) => `- ${t}`),
        '',
        '## 术语与公式速查',
        ...(briefing.glossary || []).map((g) => `- **${g.term}**（${g.tag || '要点'}）：${g.def}`),
        '',
        '## 高频易错避坑',
        ...(briefing.traps || []).map((tr) => `- **${tr.title}**\n  - 易错：${tr.wrong}\n  - 正解：${tr.right}\n  - 原理：${tr.why}`),
        '',
        '## 主动回忆简答题',
        ...(briefing.shortAnswers || []).map((qa, idx) => `${idx + 1}. **问**：${qa.question}\n   - **答**：${qa.answer}`),
    ];
    return lines.filter((line) => line !== undefined).join('\n');
}
