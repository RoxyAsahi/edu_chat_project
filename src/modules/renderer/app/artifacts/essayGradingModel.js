/**
 * Pure Chinese & English Essay Grading Model (inspired by DeepStudent's single-pass
 * XML annotation protocol, deterministic text statistics, and multi-rubric engine).
 *
 * Zero DOM dependencies — 100% unit-testable. Supports Shanghai & National K-12
 * (Zhongkao / Gaokao CN & EN) as well as CET / IELTS / daily practice rubrics.
 */

export const ESSAY_GRADING_MODES = Object.freeze([
    {
        id: 'shanghai_zhongkao_cn',
        label: '上海中考语文 (60分)',
        lang: 'zh',
        totalMax: 60,
        minWords: 600,
        unit: '字',
        dimensions: [
            { name: '立意与内容', max: 24 },
            { name: '结构与思路', max: 18 },
            { name: '语言与表达', max: 18 },
        ],
        ruleHint: '紧扣题眼与材料立意，叙事具体有细节，结构清晰过渡自然，字数不少于 600 字。',
    },
    {
        id: 'shanghai_gaokao_cn',
        label: '上海高考语文 (70分)',
        lang: 'zh',
        totalMax: 70,
        minWords: 800,
        unit: '字',
        dimensions: [
            { name: '思辨深度', max: 25 },
            { name: '论证逻辑', max: 25 },
            { name: '语言文采', max: 20 },
        ],
        ruleHint: '上海卷重思辨与概念界定：辨析核心概念的内在张力，层层推进而非单向喊口号，严查套作空话，字数不少于 800 字。',
    },
    {
        id: 'gaokao_cn',
        label: '全国高考语文 (60分)',
        lang: 'zh',
        totalMax: 60,
        minWords: 800,
        unit: '字',
        dimensions: [
            { name: '内容等级', max: 20 },
            { name: '表达等级', max: 20 },
            { name: '发展等级', max: 20 },
        ],
        ruleHint: '思辨立意鲜明，论证层次递进，善用典型论据与修辞，字数达到 800 字；不足 800 字按每 50 字扣 1 分提示。',
    },
    {
        id: 'primary_cn',
        label: '小学高年级习作 (30分)',
        lang: 'zh',
        totalMax: 30,
        minWords: 350,
        unit: '字',
        dimensions: [
            { name: '审题与中心', max: 10 },
            { name: '细节描写', max: 10 },
            { name: '语句与标点', max: 10 },
        ],
        ruleHint: '语气温暖鼓励为主：夸出至少 2 处具体细节亮点，帮助把“流水账”改成有动作、有对话的生动画面，字数不少于 350 字。',
    },
    {
        id: 'zhongkao_en',
        label: '中考英语作文 (20分)',
        lang: 'en',
        totalMax: 20,
        minWords: 70,
        unit: '词',
        dimensions: [
            { name: '内容要点', max: 8 },
            { name: '语言准确', max: 8 },
            { name: '篇章连贯', max: 4 },
        ],
        ruleHint: '覆盖全部要点、时态人称准确、适当使用从句与连接词，词数不少于 70 词。',
    },
    {
        id: 'shanghai_en_summary',
        label: '上海高考英语概要 (10分)',
        lang: 'en',
        totalMax: 10,
        minWords: 45,
        maxWords: 65,
        unit: '词',
        dimensions: [
            { name: '要点覆盖', max: 5 },
            { name: '同义改写', max: 3 },
            { name: '衔接与控词', max: 2 },
        ],
        ruleHint: '上海高考概要写作（Summary Writing）硬规矩：覆盖原文全部核心要点，用自己的话同义改写严禁大段照抄，客观中立不加个人评论，严格控制在 60 词以内（超 65 词扣分）。',
    },
    {
        id: 'gaokao_en_short',
        label: '高考英语应用文 (15分)',
        lang: 'en',
        totalMax: 15,
        minWords: 80,
        unit: '词',
        dimensions: [
            { name: '要点覆盖', max: 5 },
            { name: '语言质量', max: 5 },
            { name: '格式得体', max: 5 },
        ],
        ruleHint: '书信/通知格式规范，语域得体，句式丰富自然，词数约 80-100 词。',
    },
    {
        id: 'gaokao_en_long',
        label: '高考英语读后续写 (25分)',
        lang: 'en',
        totalMax: 25,
        minWords: 150,
        unit: '词',
        dimensions: [
            { name: '情节衔接', max: 10 },
            { name: '语言丰富', max: 10 },
            { name: '结构连贯', max: 5 },
        ],
        ruleHint: '与所给两段首句自然衔接，有动作、神态、心理与环境细节描写，主题积极升华。',
    },
    {
        id: 'kaoyan_en',
        label: '考研英语大作文 (20分)',
        lang: 'en',
        totalMax: 20,
        minWords: 160,
        unit: '词',
        dimensions: [
            { name: 'Content 内容完整', max: 8 },
            { name: 'Organization 逻辑结构', max: 5 },
            { name: 'Language 语言表达', max: 7 },
        ],
        ruleHint: '图画/图表描述精准，阐释象征意义与原因层层递进，警惕生硬万能模板句，词数 160-200 词。',
    },
    {
        id: 'cet',
        label: '四六级英语 (15分)',
        lang: 'en',
        totalMax: 15,
        minWords: 120,
        unit: '词',
        dimensions: [
            { name: 'Content', max: 5 },
            { name: 'Organization', max: 5 },
            { name: 'Language', max: 5 },
        ],
        ruleHint: '观点清晰、逻辑衔接紧密、避免套话模板句（反模板化检查）。',
    },
    {
        id: 'ielts',
        label: '雅思 Task 2 (9分)',
        lang: 'en',
        totalMax: 9,
        minWords: 250,
        unit: '词',
        dimensions: [
            { name: 'TR 任务回应', max: 9 },
            { name: 'CC 连贯衔接', max: 9 },
            { name: 'LR 词汇资源', max: 9 },
            { name: 'GRA 语法多样', max: 9 },
        ],
        ruleHint: '立场贯穿全文，论证充分且具备学术词汇与复杂句准确度，总分按四项均分四舍五入至 0.5 分。',
    },
    {
        id: 'practice_cn',
        label: '日常习作练笔 (100分)',
        lang: 'zh',
        totalMax: 100,
        minWords: 300,
        unit: '字',
        dimensions: [
            { name: '立意与创意', max: 40 },
            { name: '内容与细节', max: 30 },
            { name: '语言与规范', max: 30 },
        ],
        ruleHint: '鼓励真实感受与画面细节，逐步升级用词准确度与段落节奏。',
    },
]);

export const ESSAY_SAMPLE_DRAFTS = Object.freeze({
    shanghai_zhongkao_cn: {
        topic: '以「那一刻，我读懂了坚持」为题，写一篇不少于 600 字的记叙文。',
        essay: [
            '初三的晚风总是带着一点凉意。那次长跑测试前，我觉得自己肯定跑不完八百米，心里非常紧张，然后就想干脆放弃算了。',
            '发令枪响起，大家像箭一样冲了出去。前两百米我还跟得上，但到了第二圈，双腿像灌了铅一样沉重，喉咙干得发紧。我看着前面越拉越远的背影，脚步慢慢变慢了。',
            '就在我几乎要停下来的时候，跑道边传来了班主任沉稳的声音：“别看终点有多远，盯住前面三米的白线，一步一步踩过去。”我深吸一口气，不再抬头张望，而是把注意力全部收回到脚下的节奏里。',
            '一呼一吸之间，风声擦过耳畔，原本灼痛的胸口竟然渐渐平缓下来。最后一百米，我咬紧牙关摆动双臂，冲过终点线的那一刻，夕阳正好落在操场的红塑胶跑道上。原来坚持并不是咬牙硬扛的口号，而是把遥不可及的距离，拆成眼下这一步。',
        ].join('\n\n'),
    },
    shanghai_gaokao_cn: {
        topic: '生活中，人们常借助「认可度」来判断事物的价值。请就此写一篇不少于 800 字的思辨议论文。',
        essay: [
            '自古以来，人们总习惯用他人的眼光衡量自己的选择。如今在信息洪流中，点赞数与排行榜成了最直观的“认可度”，我觉得如果完全追着认可度跑，人很容易迷失方向。',
            '不可否认，适度的外部认可确有价值。它像一面镜子，能帮助我们校验一件事是否回应了真实的社会需求；科学论文经过同行评议，正是借助理性认可过滤谬误。然而，认可度反映的往往是“当下的共识”，而非事物全部的长远价值。',
            '当认可度从参考坐标异化为唯一标尺，创造力便会悄然萎缩。历史上许多突破性的思想，在诞生之初并不迎合大众习惯，却因创作者守住内在判断而历久弥新。因此，真正成熟的价值判断，应当在倾听外部反馈与坚守独立思考之间建立张力。',
            '总而言之，认可度可以照亮前路的盲区，却不该替我们决定终点。唯有以清醒的自我尺度驾驭认可度，我们才能既不孤芳自赏，也不随波逐流。',
        ].join('\n\n'),
    },
    primary_cn: {
        topic: '以「一次难忘的科学小实验」为题，写一篇不少于 350 字的习作。',
        essay: [
            '星期五下午的科学课上，老师拿出一个玻璃杯和一张硬纸板，笑着问我们：“杯子装满水倒过来，纸片会掉吗？”我觉得肯定会掉，心里非常紧张，生怕水洒满桌子。',
            '轮到我动手了。我把杯子接满清水，小心翼翼盖上硬纸板，再按住纸板一口气把杯子倒扣过来。手刚准备松开，我的指尖有点发抖，然后就想干脆让同桌替我松手吧。',
            '在大家的倒数声里，我鼓起勇气松开了手。神奇的事情发生了：水一滴也没有漏出来，硬纸板稳稳地贴在杯口，像被一只看不见的手托住一样！老师告诉我们，这是因为杯外的大气压托住了纸片。那堂课让我发现，原来书本里的道理亲手做一遍才最有趣。',
        ].join('\n\n'),
    },
    zhongkao_en: {
        topic: 'Write a short passage on "My Favorite Season" (at least 70 words).',
        essay: [
            'Among the four seasons, autumn is my favorite season. There are many reasons why I like it very much.',
            'First, the weather in autumn is very good. It is not too hot like summer and not too cold like winter. I often walk in the park and see yellow leaves falling down slowly.',
            'Another reason is that autumn is a harvest season. Farmers are very happy because they get lots of fruits and rice. Also, my family always gets together to enjoy mooncakes during the Mid-Autumn Festival.',
            'In a word, autumn brings me both nice views and warm memories. I think it is the best season of the year.',
        ].join('\n\n'),
    },
    shanghai_en_summary: {
        topic: 'Summarize the passage on why urban micro-parks boost residents\' well-being and biodiversity (within 60 words).',
        essay: [
            'With the development of society, urban micro-parks are becoming very good for city people. They turn small unused corners into green spaces where residents can relax and relieve stress. Moreover, native plants in these pocket parks attract birds and insects, improving local biodiversity. In a word, I think micro-parks greatly benefit both human health and city ecosystems.',
        ].join('\n\n'),
    },
    gaokao_en_long: {
        topic: '读后续写：Paragraph 1: Taking a deep breath, Lin stepped onto the stage with the broken violin string still on his mind...',
        essay: [
            'Taking a deep breath, Lin stepped onto the stage with the broken violin string still on his mind. His palms were sweating, and he felt very nervous under the bright spotlight. Glancing at the front row, he spotted his music teacher nodding gently, reminding him of every rehearsal they had shared.',
            'Slowly raising his bow, Lin focused solely on the melody rather than the anxious crowd. Each note flowed out cleanly and steadily, filling the quiet auditorium with warmth. When the final chord faded, thunderous applause erupted, and Lin realized that courage meant playing on despite imperfect moments.',
        ].join('\n\n'),
    },
    kaoyan_en: {
        topic: 'Write an essay of 160-200 words based on the chart showing rising youth participation in community volunteering.',
        essay: [
            'With the development of society, the chart clearly illustrates a remarkable surge in young adults participating in community volunteering over the past five years. Every coin has two sides, yet this trend is unmistakably encouraging.',
            'Several factors account for this shift. First, universities and employers increasingly value civic responsibility alongside academic grades. Second, digital platforms have made matching volunteers with local needs far more convenient. In a word, youth volunteering strengthens neighborhood bonds while nurturing empathy and practical leadership.',
        ].join('\n\n'),
    },
});

export const CUSTOM_ESSAY_MODES_STORAGE_KEY = 'unistudy.essay.customModes.v1';

export function loadCustomEssayModes(storage = globalThis.localStorage) {
    if (!storage?.getItem) return [];
    try {
        const raw = storage.getItem(CUSTOM_ESSAY_MODES_STORAGE_KEY);
        if (!raw) return [];
        const list = JSON.parse(raw);
        if (!Array.isArray(list)) return [];
        return list.filter((m) => m && m.id && m.label && Array.isArray(m.dimensions) && m.dimensions.length >= 2);
    } catch (_err) {
        return [];
    }
}

export function saveCustomEssayMode(rawMode = {}, storage = globalThis.localStorage) {
    const label = String(rawMode.label || '').trim().slice(0, 40);
    if (!label) throw new Error('请填写自定义评分量表名称。');
    const lang = rawMode.lang === 'en' ? 'en' : 'zh';
    const dims = (Array.isArray(rawMode.dimensions) ? rawMode.dimensions : [])
        .filter((d) => d && String(d.name || '').trim())
        .slice(0, 6)
        .map((d) => ({
            name: String(d.name).trim().slice(0, 24),
            max: Math.max(1, Math.min(100, Number(d.max) || 20)),
        }));
    if (dims.length < 2) {
        throw new Error('自定义量表至少需要 2 个评分维度。');
    }
    const dimSum = dims.reduce((acc, d) => acc + d.max, 0);
    const totalMax = Math.max(5, Math.min(150, Number(rawMode.totalMax) || dimSum));
    const minWords = Math.max(20, Math.min(2000, Number(rawMode.minWords) || (lang === 'en' ? 80 : 400)));
    const id = String(rawMode.id || `custom_${Date.now().toString(36)}`).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48)
        || `custom_${Date.now().toString(36)}`;

    const normalized = {
        id,
        label,
        lang,
        totalMax,
        minWords,
        maxWords: Number(rawMode.maxWords) > minWords ? Number(rawMode.maxWords) : undefined,
        unit: lang === 'en' ? '词' : '字',
        dimensions: dims,
        ruleHint: String(rawMode.ruleHint || '按设定的分项维度逐条核验立意、结构与语言规范。').trim().slice(0, 240),
        custom: true,
    };

    const existing = loadCustomEssayModes(storage).filter((m) => m.id !== normalized.id);
    const next = [normalized, ...existing].slice(0, 16);
    if (storage?.setItem) {
        try {
            storage.setItem(CUSTOM_ESSAY_MODES_STORAGE_KEY, JSON.stringify(next));
        } catch (_err) {
            // Non-blocking storage persistence
        }
    }
    return normalized;
}

export function deleteCustomEssayMode(modeId = '', storage = globalThis.localStorage) {
    const next = loadCustomEssayModes(storage).filter((m) => m.id !== modeId);
    if (storage?.setItem) {
        try {
            storage.setItem(CUSTOM_ESSAY_MODES_STORAGE_KEY, JSON.stringify(next));
        } catch (_err) {
            // ignore
        }
    }
    return next;
}

export function getAllEssayGradingModes(storage = globalThis.localStorage) {
    return [...ESSAY_GRADING_MODES, ...loadCustomEssayModes(storage)];
}

export function getEssayGradingMode(modeId = '', storage = globalThis.localStorage) {
    const all = getAllEssayGradingModes(storage);
    return all.find((m) => m.id === modeId) || ESSAY_GRADING_MODES[0];
}

export function getEssaySampleDraft(modeId = '', storage = globalThis.localStorage) {
    if (ESSAY_SAMPLE_DRAFTS[modeId]) return ESSAY_SAMPLE_DRAFTS[modeId];
    const mode = getEssayGradingMode(modeId, storage);
    return mode.lang === 'en' ? ESSAY_SAMPLE_DRAFTS.zhongkao_en : ESSAY_SAMPLE_DRAFTS.shanghai_zhongkao_cn;
}

/**
 * Anti-Template / Cliché detector (inspired by DeepStudent CET/Gaokao anti-template checks).
 */
export function detectEssayCliches(text = '', lang = 'zh') {
    const raw = String(text || '');
    if (!raw.trim()) return [];
    const rules = lang === 'en'
        ? [
            {
                pattern: /With the development of society,?/i,
                replacement: 'In recent years,',
                reason: '「With the development of society」属高频万能模板句，阅卷容易触发反套作降档，建议直接切入具体语境。',
            },
            {
                pattern: /Every coin has two sides\.?/i,
                replacement: 'This trend brings both clear benefits and subtle trade-offs.',
                reason: '「Every coin has two sides」过于陈旧套路，建议具体点出正反两面的核心张力。',
            },
            {
                pattern: /In a word,/i,
                replacement: 'All in all,',
                reason: '避免中式高频套话 In a word，改用更自然地道的总结连接词。',
            },
        ]
        : [
            {
                pattern: /自古以来[，,]?/,
                replacement: '回望历史与当下，',
                reason: '「自古以来」属于高频套作起手式，建议换成紧扣材料语境的具体切入句。',
            },
            {
                pattern: /总而言之[，,]?/,
                replacement: '归根结底，',
                reason: '「总而言之」略显模板化，改用更具思辨递进感的收束表达。',
            },
            {
                pattern: /综上所述[，,]?/,
                replacement: '由此可见，',
                reason: '减少机械套话「综上所述」，让结尾过渡更自然有力。',
            },
        ];

    const hits = [];
    for (const rule of rules) {
        const m = raw.match(rule.pattern);
        if (m) {
            hits.push({
                matched: m[0],
                replacement: rule.replacement,
                reason: rule.reason,
            });
        }
    }
    return hits;
}

/**
 * Deterministic text statistics computed locally before LLM grading so AI never
 * hallucinates Chinese character counts or English word counts from token lengths.
 */
export function computeEssayTextStats(text = '') {
    const raw = String(text || '').trim();
    if (!raw) {
        return {
            hanChars: 0,
            englishWords: 0,
            totalChars: 0,
            paragraphCount: 0,
            sentenceCount: 0,
            languageHint: 'zh',
        };
    }
    const hanMatches = raw.match(/[\u4e00-\u9fff]/g) || [];
    const enMatches = raw.match(/[A-Za-z]+(?:['’-][A-Za-z]+)*/g) || [];
    const paragraphs = raw.split(/\r?\n\s*\r?\n|\r?\n/).map((p) => p.trim()).filter(Boolean);
    const sentences = raw.split(/[。！？!?]+(?:\s|$)|\.\s+/).map((s) => s.trim()).filter((s) => s.length >= 2);
    const hanChars = hanMatches.length;
    const englishWords = enMatches.length;
    const languageHint = englishWords > hanChars ? 'en' : (hanChars > 0 ? 'zh' : 'en');
    return {
        hanChars,
        englishWords,
        totalChars: raw.replace(/\s+/g, '').length,
        paragraphCount: paragraphs.length,
        sentenceCount: Math.max(sentences.length, paragraphs.length > 0 ? 1 : 0),
        languageHint,
    };
}

export function detectDominantEssayLanguage(essayText = '') {
    const { hanChars, englishWords } = computeEssayTextStats(essayText);
    if (englishWords >= 8 && hanChars <= Math.max(4, Math.floor(englishWords * 0.15))) {
        return 'en';
    }
    if (hanChars >= 15 && hanChars >= englishWords * 2) {
        return 'zh';
    }
    return null;
}

export function inferPreferredEssayModeByLanguage(lang = 'zh', { subjectName = '', wordCount = 0 } = {}) {
    const subj = String(subjectName || '');
    if (lang === 'en') {
        if (/雅思|ielts/i.test(subj)) return 'ielts';
        if (/考研/i.test(subj)) return 'kaoyan_en';
        if (/四级|六级|四六级|大学|cet/i.test(subj)) return 'cet';
        if (/高一|高二|高三|高考|高中/.test(subj)) {
            return wordCount >= 130 ? 'gaokao_en_long' : 'gaokao_en_short';
        }
        if (/初一|初二|初三|中考|初中|小学/.test(subj)) return 'zhongkao_en';
        if (wordCount >= 220) return 'ielts';
        if (wordCount >= 135) return 'gaokao_en_long';
        return 'zhongkao_en';
    }
    if (/小学|三年级|四年级|五年级|六年级/.test(subj)) return 'primary_cn';
    if (/上海.*高|高.*上海/.test(subj)) return 'shanghai_gaokao_cn';
    if (/高一|高二|高三|高考|高中|大学/.test(subj)) return 'gaokao_cn';
    return 'shanghai_zhongkao_cn';
}

/**
 * Resolves effective grading rubric & topic right before grading:
 * 1. Clears stale pre-filled sample topic if the student replaced the sample essay
 *    without editing the collapsed `<details>` topic input.
 * 2. Auto-switches Chinese <-> English rubric when essay language clearly differs
 *    and the student has not manually chosen a rubric (`!userPickedMode`).
 */
export function resolveAutoMatchedEssayContext({
    modeId = 'shanghai_zhongkao_cn',
    topic = '',
    essayText = '',
    subjectName = '',
    userPickedMode = false,
    userEditedTopic = false,
    sampleTopic = '',
    sampleEssay = '',
    storage = globalThis.localStorage,
} = {}) {
    const currentMode = getEssayGradingMode(modeId, storage);
    const stats = computeEssayTextStats(essayText);
    const trimmedEssay = String(essayText || '').trim();
    const trimmedTopic = String(topic || '').trim();
    const trimmedSampleTopic = String(sampleTopic || '').trim();
    const trimmedSampleEssay = String(sampleEssay || '').trim();

    let nextModeId = currentMode.id;
    let nextTopic = trimmedTopic;
    let topicCleared = false;
    let modeAutoSwitched = false;
    const notices = [];

    const knownSampleTopics = new Set(
        Object.values(ESSAY_SAMPLE_DRAFTS).map((d) => String(d.topic || '').trim()).filter(Boolean),
    );
    if (trimmedSampleTopic) knownSampleTopics.add(trimmedSampleTopic);

    if (
        !userEditedTopic
        && nextTopic
        && knownSampleTopics.has(nextTopic)
        && trimmedEssay
        && trimmedEssay !== trimmedSampleEssay
    ) {
        nextTopic = '';
        topicCleared = true;
    }

    const detectedLang = detectDominantEssayLanguage(trimmedEssay);
    if (detectedLang && detectedLang !== currentMode.lang) {
        const targetId = inferPreferredEssayModeByLanguage(detectedLang, {
            subjectName,
            wordCount: detectedLang === 'en' ? stats.englishWords : stats.hanChars,
        });
        const targetMode = getEssayGradingMode(targetId, storage);
        if (!userPickedMode && targetMode && targetMode.id !== currentMode.id) {
            nextModeId = targetMode.id;
            modeAutoSwitched = true;
            if (!userEditedTopic && nextTopic && knownSampleTopics.has(nextTopic)) {
                nextTopic = '';
                topicCleared = true;
            }
            notices.push(`检测到${detectedLang === 'en' ? '英文' : '中文'}作文，已自动切换为「${targetMode.label}」量表${topicCleared ? '并清空旧示例题目' : ''}。`);
        } else if (userPickedMode) {
            notices.push(`提示：当前正文为${detectedLang === 'en' ? '英文' : '中文'}，但当前量表为「${currentMode.label}」；如需匹配语种可切换顶部量表。`);
        }
    } else if (topicCleared) {
        notices.push('已自动清空默认示例题目，避免按旧题目误判跑题（如需指定题目可展开「题目与写作要求」填写）。');
    }

    return {
        modeId: nextModeId,
        topic: nextTopic,
        detectedLang,
        modeAutoSwitched,
        topicCleared,
        notice: notices.join(' '),
    };
}

function escapeXmlAttr(value = '') {
    return String(value || '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function unescapeXml(value = '') {
    return String(value || '')
        .replace(/&quot;/g, '"')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&amp;/g, '&');
}

/**
 * Quote-tolerant attribute extractor handling inner quotes or single quotes gracefully.
 */
function extractXmlAttr(attrText = '', attrName = '') {
    const src = String(attrText || '');
    const rx = new RegExp(`\\b${attrName}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i');
    const m = src.match(rx);
    if (!m) return '';
    return unescapeXml(m[1] ?? m[2] ?? '').trim();
}

function clampScore(val, max) {
    const n = Number(val);
    const upper = Math.max(1, Number(max) || 100);
    if (!Number.isFinite(n)) return 0;
    const clamped = Math.max(0, Math.min(upper, n));
    return Math.round(clamped * 10) / 10;
}

export function resolveScoreTier(total, max) {
    const ratio = max > 0 ? Number(total) / Number(max) : 0;
    if (ratio >= 0.88) return { label: '优秀', tone: 'excellent' };
    if (ratio >= 0.75) return { label: '良好', tone: 'good' };
    if (ratio >= 0.6) return { label: '合格', tone: 'fair' };
    return { label: '待提升', tone: 'needs-work' };
}

/**
 * Build single-pass XML prompt for LLM essay grading + sentence polish.
 */
export function buildEssayGradingPrompt({
    modeId = 'shanghai_zhongkao_cn',
    topic = '',
    essayText = '',
    previousRound = null,
} = {}) {
    const mode = getEssayGradingMode(modeId);
    const stats = computeEssayTextStats(essayText);
    const countNum = mode.lang === 'en' ? stats.englishWords : stats.hanChars;
    const dimSpec = mode.dimensions.map((d) => `${d.name}(满分${d.max})`).join('、');
    const prevBlock = previousRound
        ? `\n【上一轮修改参考】\n上一轮得分：${previousRound.score?.total ?? '-'}/${mode.totalMax}。请对比本次修改是否真正解决了上轮指出的问题。\n`
        : '';
    const cliches = detectEssayCliches(essayText, mode.lang);
    const clicheBlock = cliches.length > 0
        ? `【反模板提醒】正文疑似出现套路化套话：${cliches.map((c) => `「${c.matched}」`).join('、')}，请用 <replace> 标出并给出紧扣题意的自然改写。`
        : '';
    const maxWordsRule = mode.maxWords
        ? `；上限不超过 ${mode.maxWords}${mode.unit}${countNum > mode.maxWords ? '（当前已超词，必须标出扣分提醒！）' : ''}`
        : '';

    return [
        `你是一位资深${mode.label}阅卷教师与写作教练。请严格按以下评分标准和单通道 XML 格式输出批改结果（不要输出多余开场白或 Markdown 代码围栏）：`,
        `【评分量表】${mode.label}，满分 ${mode.totalMax} 分，分项维度：${dimSpec}。`,
        `【评阅规则】${mode.ruleHint}`,
        `【写作统计（系统自动计算，请直接信任，不要自行估算字数）】汉字 ${stats.hanChars} 字，英文词 ${stats.englishWords} 词，共 ${stats.paragraphCount} 段（本量表要求不少于 ${mode.minWords}${mode.unit}${maxWordsRule}，当前 ${countNum}${mode.unit}）。`,
        clicheBlock,
        topic ? `【题目与要求】${topic}` : '',
        prevBlock,
        '【输出格式（严格三段式）】',
        '1. 原文逐段批注：保留原文全部段落，仅在需要之处嵌入内联标签：',
        '   - 亮点好句：<good>原句</good>',
        '   - 替换升级：<replace old="原表达" new="推荐改写" reason="原因"/>',
        '   - 错误标红：<err type="grammar|word_choice|logic|collocation" explanation="错因说明">错误片段</err>',
        '   - 旁批建议：<note text="批注建议">片段</note>',
        '2. 逐句润色区（3-5条）：',
        '   <section-polish><polish-item><before>原句</before><after>润色升级句</after><why>提升点说明</why></polish-item></section-polish>',
        '3. 参考升格范文（简练高分示范）：',
        '   <section-model-essay>范文正文</section-model-essay>',
        '4. 结尾分数卡：',
        `   <score total="总分" max="${mode.totalMax}">${mode.dimensions.map((d) => `<dim name="${d.name}" score="得分" max="${d.max}">一句评语</dim>`).join('')}</score>`,
        '',
        '【待批改作文原文】',
        String(essayText || '').trim(),
    ].filter(Boolean).join('\n');
}

/**
 * Fault-tolerant parser for DeepStudent-style single-pass XML essay grading responses.
 */
export function parseEssayGradingXml(rawOutput = '', modeId = 'shanghai_zhongkao_cn') {
    const mode = getEssayGradingMode(modeId);
    let text = String(rawOutput || '').replace(/^```(?:xml|html|markdown)?\s*/i, '').replace(/```\s*$/i, '').trim();

    // 1. Extract <score>...</score>
    const scoreMatch = text.match(/<score\b([^>]*)>([\s\S]*?)<\/score>/i);
    const dimensions = [];
    let totalScore = 0;
    let totalMax = mode.totalMax;

    if (scoreMatch) {
        const scoreAttrs = scoreMatch[1] || '';
        const scoreBody = scoreMatch[2] || '';
        const parsedMax = Number(extractXmlAttr(scoreAttrs, 'max'));
        if (Number.isFinite(parsedMax) && parsedMax > 0) totalMax = mode.totalMax;

        const dimRx = /<dim\b([^>]*)>([\s\S]*?)<\/dim>/gi;
        let dm;
        while ((dm = dimRx.exec(scoreBody)) !== null) {
            const name = extractXmlAttr(dm[1], 'name') || `维度 ${dimensions.length + 1}`;
            const spec = mode.dimensions.find((d) => d.name === name) || mode.dimensions[dimensions.length];
            const dMax = spec ? spec.max : (Number(extractXmlAttr(dm[1], 'max')) || 10);
            const dScore = clampScore(extractXmlAttr(dm[1], 'score'), dMax);
            dimensions.push({
                name,
                score: dScore,
                max: dMax,
                comment: unescapeXml(dm[2] || '').trim(),
            });
        }

        const rawTotal = extractXmlAttr(scoreAttrs, 'total');
        if (rawTotal !== '' && Number.isFinite(Number(rawTotal))) {
            totalScore = clampScore(rawTotal, totalMax);
        } else if (dimensions.length > 0) {
            if (mode.id === 'ielts') {
                const avg = dimensions.reduce((s, d) => s + d.score, 0) / dimensions.length;
                totalScore = Math.round(avg * 2) / 2;
            } else {
                totalScore = clampScore(dimensions.reduce((s, d) => s + d.score, 0), totalMax);
            }
        }
        text = text.replace(scoreMatch[0], '');
    }

    // 2. Extract <section-polish>
    const polishItems = [];
    const polishMatch = text.match(/<section-polish\b[^>]*>([\s\S]*?)<\/section-polish>/i);
    if (polishMatch) {
        const itemRx = /<polish-item\b[^>]*>([\s\S]*?)<\/polish-item>/gi;
        let pm;
        while ((pm = itemRx.exec(polishMatch[1])) !== null) {
            const block = pm[1] || '';
            const before = unescapeXml((block.match(/<before>([\s\S]*?)<\/before>/i)?.[1] || '')).trim();
            const after = unescapeXml((block.match(/<after>([\s\S]*?)<\/after>/i)?.[1] || '')).trim();
            const why = unescapeXml((block.match(/<why>([\s\S]*?)<\/why>/i)?.[1] || '')).trim();
            if (before && after) {
                polishItems.push({ before, after, why });
            }
        }
        text = text.replace(polishMatch[0], '');
    }

    // 3. Extract <section-model-essay>
    let modelEssay = '';
    const modelMatch = text.match(/<section-model-essay\b[^>]*>([\s\S]*?)<\/section-model-essay>/i);
    if (modelMatch) {
        modelEssay = unescapeXml(modelMatch[1] || '').trim();
        text = text.replace(modelMatch[0], '');
    }

    // 4. Parse inline body XML annotations safely (strip outer structural/Chinese wrapper tags emitted by LLMs)
    const bodyText = text
        .replace(/<\/?(?:paragraph|p)\b[^>]*>/gi, '\n')
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<\/?(?!(?:replace|del|ins|note|good|err)(?=[\s/>]))[A-Za-z\u4e00-\u9fff][\w\u4e00-\u9fff-]*(?:\s[^<>]*)?\/?>/gi, '')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
    const annotatedTokens = [];
    const annotations = [];
    const tagRx = /<replace\b([^>]*?)\/>|<(del|ins|note|good|err)\b([^>]*)>([\s\S]*?)<\/\2>/gi;
    let cursor = 0;
    let m;
    while ((m = tagRx.exec(bodyText)) !== null) {
        if (m.index > cursor) {
            annotatedTokens.push({ kind: 'text', text: unescapeXml(bodyText.slice(cursor, m.index)) });
        }
        if (m[1] !== undefined) {
            const oldText = extractXmlAttr(m[1], 'old');
            const newText = extractXmlAttr(m[1], 'new');
            const reason = extractXmlAttr(m[1], 'reason') || '更精准地道的表达替换';
            const token = { kind: 'replace', oldText, newText, reason, category: 'suggestion' };
            annotatedTokens.push(token);
            annotations.push({ ...token, index: annotations.length + 1 });
        } else {
            const tag = String(m[2] || '').toLowerCase();
            const attrs = m[3] || '';
            const inner = unescapeXml(m[4] || '');
            if (tag === 'good') {
                const token = { kind: 'good', text: inner, reason: '表达生动亮眼，属于加分句', category: 'highlight' };
                annotatedTokens.push(token);
                annotations.push({ ...token, index: annotations.length + 1 });
            } else if (tag === 'err') {
                const errType = extractXmlAttr(attrs, 'type') || 'expression';
                const reason = extractXmlAttr(attrs, 'explanation') || extractXmlAttr(attrs, 'reason') || '存在语法或用词偏差';
                const token = { kind: 'err', text: inner, errType, reason, category: 'error' };
                annotatedTokens.push(token);
                annotations.push({ ...token, index: annotations.length + 1 });
            } else if (tag === 'del') {
                const reason = extractXmlAttr(attrs, 'reason') || '建议精简冗余表达';
                const token = { kind: 'del', text: inner, reason, category: 'error' };
                annotatedTokens.push(token);
                annotations.push({ ...token, index: annotations.length + 1 });
            } else if (tag === 'ins') {
                const token = { kind: 'ins', text: inner, reason: '建议补充衔接或细节', category: 'suggestion' };
                annotatedTokens.push(token);
                annotations.push({ ...token, index: annotations.length + 1 });
            } else if (tag === 'note') {
                const reason = extractXmlAttr(attrs, 'text') || '写作思路提示';
                const token = { kind: 'note', text: inner, reason, category: 'suggestion' };
                annotatedTokens.push(token);
                annotations.push({ ...token, index: annotations.length + 1 });
            }
        }
        cursor = m.index + m[0].length;
    }
    if (cursor < bodyText.length) {
        annotatedTokens.push({ kind: 'text', text: unescapeXml(bodyText.slice(cursor)) });
    }

    const tier = resolveScoreTier(totalScore, totalMax);
    return {
        modeId: mode.id,
        modeLabel: mode.label,
        annotatedTokens,
        annotations,
        polishItems,
        modelEssay,
        score: {
            total: totalScore,
            max: totalMax,
            tierLabel: tier.label,
            tierTone: tier.tone,
            dimensions: dimensions.length > 0
                ? dimensions
                : mode.dimensions.map((d) => ({ name: d.name, score: 0, max: d.max, comment: '' })),
        },
    };
}

/**
 * Deterministic instant local diagnostic grader (generates single-pass XML matching
 * the exact same protocol as LLM output so offline/demo workflows work immediately).
 */
export function buildLocalHeuristicGrading({
    modeId = 'shanghai_zhongkao_cn',
    topic = '',
    essayText = '',
} = {}) {
    const mode = getEssayGradingMode(modeId);
    const raw = String(essayText || '').trim();
    const stats = computeEssayTextStats(raw);
    const actualCount = mode.lang === 'en' ? stats.englishWords : stats.hanChars;
    const lengthRatio = Math.min(1, actualCount / Math.max(1, mode.minWords));

    let annotatedBody = raw;
    const polishItems = [];
    const cliches = detectEssayCliches(raw, mode.lang);

    // Apply anti-template cliché checks first so students see cliché upgrades immediately
    for (const c of cliches) {
        const idx = annotatedBody.indexOf(c.matched);
        if (idx >= 0) {
            annotatedBody = `${annotatedBody.slice(0, idx)}<replace old="${escapeXmlAttr(c.matched)}" new="${escapeXmlAttr(c.replacement)}" reason="${escapeXmlAttr(c.reason)}"/>${annotatedBody.slice(idx + c.matched.length)}`;
            const sent = raw.split(mode.lang === 'en' ? /(?<=[.!?])\s+/ : /(?<=[。！？\n])/).map((s) => s.trim()).find((s) => s.includes(c.matched));
            if (sent && polishItems.length < 4 && !polishItems.some((p) => p.before === sent)) {
                polishItems.push({
                    before: sent,
                    after: sent.replace(c.matched, c.replacement),
                    why: c.reason,
                });
            }
        }
    }

    if (mode.lang === 'en') {
        const replacements = [
            {
                find: 'very good',
                rep: 'remarkably pleasant',
                why: '把高频平淡形容词 very good 升级为更具画面感的精确表达。',
            },
            {
                find: 'very happy',
                rep: 'overjoyed',
                why: '用单一精准情感词替代 very + 简单形容词，立显词汇层级。',
            },
            {
                find: 'very nervous',
                rep: 'overwhelmed by quiet anxiety',
                why: '读后续写中用更细腻的心理动作描写替代平淡的 very nervous。',
            },
            {
                find: 'lots of',
                rep: 'an abundance of',
                why: '书面语中用 an abundance of / a rich variety of 替代口语化 lots of。',
            },
            {
                find: 'I think',
                rep: mode.id === 'shanghai_en_summary' ? 'Overall,' : 'From my perspective',
                why: mode.id === 'shanghai_en_summary'
                    ? '概要写作严禁夹带主观评论「I think」，须保持纯客观转述原文。'
                    : '结尾观点升华用正式观点引导语替代高频口语 I think。',
            },
        ];
        for (const r of replacements) {
            const idx = annotatedBody.indexOf(r.find);
            if (idx >= 0) {
                const escapedFind = escapeXmlAttr(r.find);
                const escapedRep = escapeXmlAttr(r.rep);
                annotatedBody = `${annotatedBody.slice(0, idx)}<replace old="${escapedFind}" new="${escapedRep}" reason="${escapeXmlAttr(r.why)}"/>${annotatedBody.slice(idx + r.find.length)}`;
                const sent = raw.split(/(?<=[.!?])\s+/).find((s) => s.includes(r.find));
                if (sent && polishItems.length < 4) {
                    polishItems.push({
                        before: sent.trim(),
                        after: sent.trim().replace(r.find, r.rep),
                        why: r.why,
                    });
                }
            }
        }
        if (annotatedBody === raw) {
            const firstSentence = raw.split(/(?<=[.!?])\s+/)[0] || raw.slice(0, 80);
            annotatedBody = `<note text="开头点题清晰，可进一步加入具体细节与过渡词增强连贯性">${firstSentence}</note>${raw.slice(firstSentence.length)}`;
        }
        if (mode.maxWords && actualCount > mode.maxWords) {
            annotatedBody += `\n<err type="word_choice" explanation="当前 ${actualCount} 词，已超过 ${mode.label} 词数上限（${mode.maxWords} 词），建议合并修饰从句并删去例子细节。">【超词扣分提醒：超出 ${actualCount - mode.maxWords} 词】</err>`;
        }
        const strongMatch = raw.match(/[^.!?\n]*(?:Mid-Autumn|harvest|memories|favorite|autumn|biodiversity|applause|volunteering)[^.!?\n]*[.!?]/i);
        if (strongMatch && annotatedBody.includes(strongMatch[0]) && !annotatedBody.includes(`<good>${strongMatch[0]}</good>`)) {
            annotatedBody = annotatedBody.replace(strongMatch[0], `<good>${strongMatch[0]}</good>`);
        }
    } else {
        const replacements = [
            {
                find: '心里非常紧张',
                rep: '手心微微渗出细汗，心口像敲着一面紧鼓',
                why: '用“动作+身体感受”的细节描写替代抽象情绪标签「心里非常紧张」，画面感瞬间拉满。',
            },
            {
                find: '然后就想',
                rep: '心里不禁打起了退堂鼓，险些想要',
                why: '去掉口语连接词「然后」，改用心理细节推进叙事节奏。',
            },
            {
                find: '我觉得',
                rep: '我暗自思忖',
                why: '书面记叙文减少高频口语「我觉得」，增强文学叙事质感。',
            },
            {
                find: '慢慢变慢了',
                rep: '渐渐沉重迟缓下来',
                why: '避免同字重复（「慢…慢」），动词与形容词搭配更凝练。',
            },
        ];
        for (const r of replacements) {
            const idx = annotatedBody.indexOf(r.find);
            if (idx >= 0) {
                annotatedBody = `${annotatedBody.slice(0, idx)}<replace old="${escapeXmlAttr(r.find)}" new="${escapeXmlAttr(r.rep)}" reason="${escapeXmlAttr(r.why)}"/>${annotatedBody.slice(idx + r.find.length)}`;
                const clause = raw.split(/(?<=[。！？，；\n])/).map((s) => s.trim()).find((s) => s.includes(r.find));
                if (clause && polishItems.length < 4 && !polishItems.some((p) => p.before === clause)) {
                    polishItems.push({
                        before: clause,
                        after: clause.replace(r.find, r.rep),
                        why: r.why,
                    });
                }
            }
        }
        const highlightMatch = raw.match(/[^。！？\n]*(?:夕阳|原来坚持|一呼一吸|白线)[^。！？\n]*[。！？]/);
        if (highlightMatch && annotatedBody.includes(highlightMatch[0])) {
            annotatedBody = annotatedBody.replace(highlightMatch[0], `<good>${highlightMatch[0]}</good>`);
        }
        if (actualCount < mode.minWords) {
            const tail = raw.slice(Math.max(0, raw.length - 28));
            annotatedBody += `\n<err type="word_choice" explanation="当前 ${actualCount} 字，距离 ${mode.label} 建议字数（${mode.minWords} 字）还差 ${mode.minWords - actualCount} 字，建议在转折段补充 1-2 处动作或环境细节。">【篇幅提示：需补充 ${mode.minWords - actualCount} 字】</err>`;
            if (!tail) annotatedBody = '';
        }
    }

    if (polishItems.length === 0 && raw.length > 16) {
        const firstSent = raw.split(/[。！？.!?\n]/).find((s) => s.trim().length >= 8)?.trim() || raw.slice(0, 60);
        polishItems.push({
            before: firstSent,
            after: mode.lang === 'en'
                ? `${firstSent} — a moment that vividly shaped my perspective.`
                : `${firstSent}，那一刻的细微触动至今仍清晰地印在心底。`,
            why: mode.lang === 'en'
                ? '通过同位语或定语从句收束开篇句，提升句式层次与得分点。'
                : '补足情绪余韵与画面落点，让开篇更具代入感。',
        });
    }

    const baseFactor = Math.min(0.92, Math.max(0.62, 0.72 + lengthRatio * 0.14 + (stats.paragraphCount >= 3 ? 0.04 : 0)));
    const dimXml = mode.dimensions.map((d, idx) => {
        const factor = Math.max(0.55, Math.min(0.95, baseFactor + (idx === 0 ? 0.03 : idx === 1 ? 0.0 : -0.02)));
        const sc = mode.id === 'ielts'
            ? Math.round(d.max * factor * 2) / 2
            : Math.round(d.max * factor);
        const comment = idx === 0
            ? (actualCount >= mode.minWords ? '切题清晰，立意与要点覆盖较完整，可再深挖一处典型细节。' : `立意明确，但当前 ${actualCount}${mode.unit} 略低于 ${mode.minWords}${mode.unit} 要求，需扩充论证/叙事细节。`)
            : idx === 1
                ? (stats.paragraphCount >= 3 ? `全篇分 ${stats.paragraphCount} 段，起承转合较清楚，段间过渡可更紧凑。` : '建议拆分为「点题—展开细节—转折升华」3-4 段，增强层次感。')
                : '整体通顺自然，替换文内标出的几处口语化/平淡表达后可稳定冲刺高分档。';
        return `<dim name="${escapeXmlAttr(d.name)}" score="${sc}" max="${d.max}">${escapeXmlAttr(comment)}</dim>`;
    }).join('');

    const dimScores = mode.dimensions.map((d, idx) => {
        const factor = Math.max(0.55, Math.min(0.95, baseFactor + (idx === 0 ? 0.03 : idx === 1 ? 0.0 : -0.02)));
        return mode.id === 'ielts' ? Math.round(d.max * factor * 2) / 2 : Math.round(d.max * factor);
    });
    const total = mode.id === 'ielts'
        ? Math.round((dimScores.reduce((a, b) => a + b, 0) / dimScores.length) * 2) / 2
        : Math.min(mode.totalMax, dimScores.reduce((a, b) => a + b, 0));

    const polishXml = polishItems.map((item) => (
        `<polish-item><before>${escapeXmlAttr(item.before)}</before><after>${escapeXmlAttr(item.after)}</after><why>${escapeXmlAttr(item.why)}</why></polish-item>`
    )).join('');

    const modelEssay = mode.lang === 'en'
        ? 'Among the four seasons, autumn holds a special place in my heart. First and foremost, the crisp breeze and mild sunshine make outdoor walks remarkably pleasant, with golden leaves drifting softly across the park paths. Furthermore, autumn symbolizes abundance and reunion: farmers celebrate a rich harvest while families gather under the bright moon to share mooncakes and laughter. All in all, autumn blends breathtaking scenery with warm family memories, making it the most unforgettable chapter of the year.'
        : '深秋的晚风微凉，塑胶跑道在夕阳下泛着暖红。发令枪响后，第二圈的疲惫很快涌上双腿，呼吸变得急促而灼热。正当我几乎要停下脚步时，跑道边传来老师沉稳的提醒：“别急着看终点，只盯住眼前三米的白线。”我收回焦躁的目光，把心神落回每一次摆臂与落脚的节奏里。风声拂过耳畔，原本沉重的步伐竟渐渐轻盈起来。冲过终点线的那一刻，我忽然明白：所谓坚持，从不是硬扛到底的口号，而是把看似遥不可及的距离，温柔而坚定地拆解成眼下这一步。';

    const xml = [
        annotatedBody,
        `<section-polish>${polishXml}</section-polish>`,
        `<section-model-essay>${escapeXmlAttr(modelEssay)}</section-model-essay>`,
        `<score total="${total}" max="${mode.totalMax}">${dimXml}</score>`,
    ].join('\n\n');

    return parseEssayGradingXml(xml, mode.id);
}

/**
 * Convert grading result into crisp Markdown for saving to My Notes or downloading.
 */
export function essayResultToMarkdown({ mode, topic = '', essayText = '', stats = {}, parsed = null, roundNumber = 1 } = {}) {
    const m = mode || getEssayGradingMode(parsed?.modeId);
    const lines = [
        `# 作文批改报告 · ${m.label}（第 ${roundNumber} 轮）`,
        '',
        topic ? `> **题目**：${topic}` : '',
        `- **总分**：${parsed?.score?.total ?? '-'} / ${parsed?.score?.max ?? m.totalMax}（${parsed?.score?.tierLabel || ''}）`,
        `- **字数统计**：${stats.hanChars || 0} 汉字 · ${stats.englishWords || 0} 英文词 · ${stats.paragraphCount || 0} 段`,
        '',
        '## 分项评分',
        ...(parsed?.score?.dimensions || []).map((d) => `- **${d.name}**：${d.score} / ${d.max} — ${d.comment}`),
    ].filter((line) => line !== undefined);

    if (parsed?.polishItems?.length) {
        lines.push('', '## 逐句润色建议');
        parsed.polishItems.forEach((p, idx) => {
            lines.push(`${idx + 1}. **原句**：${p.before}`, `   - **润色后**：${p.after}`, p.why ? `   - **理由**：${p.why}` : '');
        });
    }
    if (parsed?.modelEssay) {
        lines.push('', '## 参考范文', parsed.modelEssay);
    }
    if (essayText) {
        lines.push('', '## 提交原文', essayText.trim());
    }
    return lines.filter((line) => line !== null).join('\n');
}

/**
 * Pure zero-dependency radar chart builder for essay scoring dimensions (3-6 axes).
 */
export function buildEssayRadarSvg(dimensions = []) {
    const dims = (Array.isArray(dimensions) ? dimensions : []).filter((d) => d && d.name && Number(d.max) > 0);
    if (dims.length < 3) return '';
    const cx = 130;
    const cy = 96;
    const r = 52;
    const n = dims.length;
    const angleFor = (i) => (-Math.PI / 2) + (i * 2 * Math.PI) / n;
    const pt = (i, ratio) => {
        const a = angleFor(i);
        return `${(cx + r * ratio * Math.cos(a)).toFixed(1)},${(cy + r * ratio * Math.sin(a)).toFixed(1)}`;
    };

    const rings = [0.33, 0.66, 1].map((lv) => {
        const poly = dims.map((_d, i) => pt(i, lv)).join(' ');
        return `<polygon class="dsh-essay-radar__grid" points="${poly}" />`;
    }).join('');

    const spokes = dims.map((_d, i) => {
        const [x2, y2] = pt(i, 1).split(',');
        return `<line class="dsh-essay-radar__spoke" x1="${cx}" y1="${cy}" x2="${x2}" y2="${y2}" />`;
    }).join('');

    const dataPoints = dims.map((d, i) => {
        const ratio = Math.max(0.08, Math.min(1, Number(d.score || 0) / Number(d.max || 1)));
        return pt(i, ratio);
    }).join(' ');

    const labels = dims.map((d, i) => {
        const a = angleFor(i);
        const lx = cx + (r + 14) * Math.cos(a);
        const ly = cy + (r + 14) * Math.sin(a);
        const anchor = Math.abs(Math.cos(a)) < 0.2 ? 'middle' : (Math.cos(a) > 0 ? 'start' : 'end');
        const safeName = String(d.name).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
        return `<text class="dsh-essay-radar__label" x="${lx.toFixed(1)}" y="${ly.toFixed(1)}" text-anchor="${anchor}" dominant-baseline="middle">${safeName}</text>`;
    }).join('');

    return `
        <svg class="dsh-essay-radar" viewBox="0 0 260 184" role="img" aria-label="作文分项得分雷达图">
            ${rings}
            ${spokes}
            <polygon class="dsh-essay-radar__area" points="${dataPoints}" />
            ${labels}
        </svg>
    `;
}

/**
 * Convert essay grading errors & polish upgrades into spaced-repetition review cards
 * so essay feedback feeds directly back into the student's review queue.
 */
export function buildEssayFlashcardPayloads(parsed = null, { mode = null, topic = '', maxCards = 6 } = {}) {
    if (!parsed) return [];
    const m = mode || getEssayGradingMode(parsed.modeId);
    const subject = m.lang === 'en' ? '英语 · 作文批改' : '语文 · 作文批改';
    const cards = [];
    const seen = new Set();

    for (const ann of (parsed.annotations || [])) {
        if (cards.length >= maxCards) break;
        if (ann.category === 'highlight') continue;
        if (ann.kind === 'replace' && ann.oldText && ann.newText) {
            const key = `${ann.oldText}=>${ann.newText}`;
            if (seen.has(key)) continue;
            seen.add(key);
            cards.push({
                title: `作文升级：${ann.oldText.slice(0, 18)}`,
                conceptLabel: m.lang === 'en' ? '英语写作表达升级' : '作文语言升级',
                subject,
                front: `【${m.label}】如何把平淡/口语表达「${ann.oldText}」升级为更地道的高分表达？`,
                back: `推荐改写：${ann.newText}${ann.reason ? `\n提升要点：${ann.reason}` : ''}`,
                rating: 1,
            });
        } else if (ann.kind === 'err' && ann.text) {
            const key = `err:${ann.text}`;
            if (seen.has(key)) continue;
            seen.add(key);
            cards.push({
                title: `作文纠错：${ann.text.slice(0, 18)}`,
                conceptLabel: m.lang === 'en' ? '英语语法与搭配纠错' : '作文常见扣分点',
                subject,
                front: `【${m.label}${topic ? ` · ${topic.slice(0, 14)}` : ''}】下面这处表达存在什么写作问题，如何改进？\n「${ann.text}」`,
                back: ann.reason || '注意检查语法、搭配或篇幅结构完整性。',
                rating: 1,
            });
        }
    }

    for (const p of (parsed.polishItems || [])) {
        if (cards.length >= maxCards) break;
        if (!p.before || !p.after) continue;
        const key = `pol:${p.before}`;
        if (seen.has(key)) continue;
        seen.add(key);
        cards.push({
            title: `润色句式：${p.before.slice(0, 18)}`,
            conceptLabel: m.lang === 'en' ? '英语写作句式升格' : '记叙/议论文润色',
            subject,
            front: `【润色练习】请将以下句子改写得更具画面感或论证力度：\n「${p.before}」`,
            back: `参考润色：${p.after}${p.why ? `\n升格思路：${p.why}` : ''}`,
            rating: 2,
        });
    }

    return cards;
}
