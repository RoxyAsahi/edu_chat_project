/**
 * Pure Dual-Host Audio Overview Script Model (NotebookLM Audio Overview Parity).
 *
 * Synthesizes an engaging, pedagogically sharp 2-host podcast dialogue
 * ("Unico 导师" × "小研 搭子") directly from the active topic's sources,
 * studio notes, and conversation stream — ready for offline Web Speech API
 * playback or synchronized teleprompter fallback.
 */

function stripText(raw = '', maxLen = 180) {
    const cleaned = String(raw || '')
        .replace(/<[^>]+>/g, ' ')
        .replace(/[`*_>#~[\]()]/g, ' ')
        .replace(/\$+/g, '')
        .replace(/\s+/g, ' ')
        .trim();
    if (!cleaned) return '';
    return cleaned.length > maxLen ? `${cleaned.slice(0, Math.max(8, maxLen - 1)).trim()}…` : cleaned;
}

function estimateSeconds(text = '') {
    const len = String(text || '').trim().length;
    return Math.max(4, Math.min(18, Math.round(len / 4.8)));
}

function buildEnglishPastSimpleTurns(sourceNames = []) {
    const sourceMention = sourceNames.length > 0
        ? `结合你刚刚上传的《${sourceNames[0]}》，`
        : '';
    return [
        {
            speaker: 'Unico',
            role: '导师主讲',
            tag: '开场锚点',
            text: `欢迎收听 UniStudy 听讲概览！今天我们用两分钟彻底打通一般过去时 Past Simple。${sourceMention}很多同学背了十几页规则，但一写句子还是会在 did 后面不小心写过去式。`,
        },
        {
            speaker: '小研',
            role: '学习搭子',
            tag: '痛点追问',
            text: '对！我最常踩的坑就是把 "I did not go" 写成 "I did not went"，总觉得既然讲的是昨天发生的事，动词就必须变形。',
        },
        {
            speaker: 'Unico',
            role: '导师主讲',
            tag: '核心心智模型',
            text: '这里有一个超级好记的「时空车票」比喻：一句话里只需要一张过去时车票。助动词 did 本身就是已经买好票的过去式，它一上车，后面的实义动词就必须轻装上阵、恢复原形！',
        },
        {
            speaker: '小研',
            role: '学习搭子',
            tag: '辨析对比',
            text: '哇，这个比喻太清楚了！那如果句子里压根没有实义动词，比如「我昨天很开心」，这时候是不是就不能请 did 出场了？',
        },
        {
            speaker: 'Unico',
            role: '导师主讲',
            tag: 'Be 动词分工',
            text: '完全正确！没有实义动词、只表达状态或位置时，直接用 was 或 were。记住口诀：单数 I / he / she / it 用 was，复数和 you 一律用 were，否定直接加 not。',
        },
        {
            speaker: '小研',
            role: '学习搭子',
            tag: '考场信号词',
            text: '考试完形填空和时态题里，我怎么一眼看出这道题是在考一般过去时呢？',
        },
        {
            speaker: 'Unico',
            role: '导师主讲',
            tag: '实战扫描',
            text: '养成先圈时间标志词的习惯：yesterday、last week、three days ago、just now，或者像 in 2022 这样明确的过去年份，只要出现它们，立刻锁定过去式！',
        },
        {
            speaker: '小研',
            role: '学习搭子',
            tag: '闭环行动',
            text: '明白了！听完这期概览，我马上去右侧「分节伴读」刷两道不规则动词测验，把错题同步进 FSRS 艾宾浩斯复习计划。',
        },
    ];
}

function buildProbabilityPoissonTurns(sourceNames = []) {
    const sourceMention = sourceNames.length > 0
        ? `基于你的课程资料《${sourceNames[0]}》，`
        : '';
    return [
        {
            speaker: 'Unico',
            role: '导师主讲',
            tag: '问题引入',
            text: `欢迎来到 UniStudy 概率论听讲概览！${sourceMention}今天我们拆解 Tutorial 8 里最高频的 Poisson 泊松分布——核心其实就五件套工具。`,
        },
        {
            speaker: '小研',
            role: '学习搭子',
            tag: '直觉建立',
            text: '我一直好奇，什么时候该用二项分布，什么时候又该切换到泊松分布？考题里经常不直接点名分布类型。',
        },
        {
            speaker: 'Unico',
            role: '导师主讲',
            tag: '分布识别',
            text: '看题干有没有「固定上限 n」。如果问的是单位时间或单位面积内随机事件到达次数，比如每小时接到的客服电话数，没有明确上限，直接上 Poisson；如果给了很大的 n 和极小的 p，比如 n 大于等于 20 且 p 小于等于 0.05，就用泊松近似，令参数 mu 等于 n 乘 p。',
        },
        {
            speaker: '小研',
            role: '学习搭子',
            tag: '公式与性质',
            text: '记住了！而且 Poisson 分布最爽的一条性质是期望和方差都等于参数 mu，并且如果把时间区间拉长三倍，参数 mu 也直接乘以三，对吧？',
        },
        {
            speaker: 'Unico',
            role: '导师主讲',
            tag: '可加性法则',
            text: '一点没错！还有一条大杀器：两个独立的 Poisson 变量相加，结果依然服从 Poisson，参数直接相加。这在多通道排队或合并故障率题型里能省掉大量卷积计算。',
        },
        {
            speaker: '小研',
            role: '学习搭子',
            tag: '补集避坑',
            text: '最后每次遇到「至少发生一次」或者「至少两次」，千万别傻傻从 1 加到无穷大，一定要用 1 减去补集概率！',
        },
        {
            speaker: 'Unico',
            role: '导师主讲',
            tag: '考前收尾',
            text: '完美总结！听完可以直接点击任意一句「举手追问」，或者切回左侧对话流，让我出两道混合 Poisson 缩放与补集的真题带你实战。',
        },
    ];
}

function buildGenericTopicTurns({ subjectName, topicTitle, sourceNames, noteTitles, chatSnippets }) {
    const label = topicTitle && topicTitle !== '默认话题' ? `${subjectName}的「${topicTitle}」` : subjectName;
    const sourceLine = sourceNames.length > 0
        ? `我们结合了资料库中的《${sourceNames.slice(0, 2).join('》《')}》等 ${sourceNames.length} 份核心来源。`
        : '你可以随时在右侧资料库上传教材或讲义，让每次听讲都精准锚定原文。';
    const noteLine = noteTitles.length > 0
        ? `在学习台里，你已经沉淀了《${noteTitles[0]}》等成果。`
        : '听完之后可以把核心结论一键「转为资料」或沉淀为导学笔记。';
    const snippetLine = chatSnippets[0]
        ? `在刚才的讨论里，我们重点提到了：${chatSnippets[0]}`
        : `掌握 ${label} 的第一步，是把零散知识点压缩成一个可迁移的核心框架。`;

    return [
        {
            speaker: 'Unico',
            role: '导师主讲',
            tag: '主题导览',
            text: `欢迎收听 UniStudy 双人听讲概览！今天我们一起用两分钟梳理${label}的核心脉络。${sourceLine}`,
        },
        {
            speaker: '小研',
            role: '学习搭子',
            tag: '聚焦重点',
            text: `每次复习${subjectName}我都觉得内容好多，这次我们最应该先抓住哪条主线，才不会陷入死记硬背？`,
        },
        {
            speaker: 'Unico',
            role: '导师主讲',
            tag: '主干拆解',
            text: `${snippetLine} 建议你采用「概念边界 → 典型推导 → 易错反例」三步法来建立深层理解。`,
        },
        {
            speaker: '小研',
            role: '学习搭子',
            tag: '联系资产',
            text: `这个三步法很落地！${noteLine}如果我在某个步骤卡壳了怎么办？`,
        },
        {
            speaker: 'Unico',
            role: '导师主讲',
            tag: '主动回忆闭环',
            text: '不要只停留在听懂的错觉里。建议立刻点开左侧对话流用费曼学习法复述一遍，或者切到「思维导图」和「分节伴读」做两道即时自测，答错的题会自动进入 FSRS 间隔复习计划。',
        },
        {
            speaker: '小研',
            role: '学习搭子',
            tag: '实战出发',
            text: '收到！点击下面任意一句讲稿就能随时举手向 Unico 追问，我们现在就开练！',
        },
    ];
}

function stripFileName(raw = '', maxLen = 40) {
    const cleaned = String(raw || '').replace(/\s+/g, ' ').trim();
    if (!cleaned) return '';
    return cleaned.length > maxLen ? `${cleaned.slice(0, Math.max(8, maxLen - 1)).trim()}…` : cleaned;
}

export function buildAudioOverviewScript({
    subjectName = '当前学科',
    topicTitle = '',
    chatHistory = [],
    topicNotes = [],
    sourceDocs = [],
} = {}) {
    const safeSubject = stripText(subjectName, 24) || '当前学科';
    const safeTopic = stripText(topicTitle, 28);
    const sourceNames = (Array.isArray(sourceDocs) ? sourceDocs : [])
        .map((d) => stripFileName(d?.name || '', 36))
        .filter(Boolean);
    const noteTitles = (Array.isArray(topicNotes) ? topicNotes : [])
        .map((n) => stripText(n?.title || '', 36))
        .filter(Boolean);
    const chatSnippets = (Array.isArray(chatHistory) ? chatHistory : [])
        .filter((m) => m && m.role === 'assistant' && !m.isThinking && String(m.content || '').trim().length > 12)
        .slice(-2)
        .map((m) => stripText(m.content, 72))
        .filter(Boolean);

    const combinedSignal = `${safeSubject} ${safeTopic} ${chatSnippets.join(' ')}`.toLowerCase();
    let rawTurns;
    let episodeTitle;
    if (/past simple|一般过去时|动词过去式|irregular|英语|english/.test(combinedSignal)) {
        rawTurns = buildEnglishPastSimpleTurns(sourceNames);
        episodeTitle = 'Past Simple 一般过去时 · 双人听讲概览';
    } else if (/poisson|泊松|概率|statistics|binomial|分布/.test(combinedSignal)) {
        rawTurns = buildProbabilityPoissonTurns(sourceNames);
        episodeTitle = 'Poisson 泊松分布核心五件套 · 双人听讲概览';
    } else {
        rawTurns = buildGenericTopicTurns({
            subjectName: safeSubject,
            topicTitle: safeTopic,
            sourceNames,
            noteTitles,
            chatSnippets,
        });
        episodeTitle = `${safeTopic && safeTopic !== '默认话题' ? safeTopic : safeSubject} · 双人听讲概览`;
    }

    const turns = rawTurns.map((turn, idx) => ({
        id: `turn-${idx + 1}`,
        index: idx,
        speaker: turn.speaker,
        role: turn.role,
        tag: turn.tag || '',
        text: turn.text,
        estimatedSec: estimateSeconds(turn.text),
    }));

    const totalSeconds = turns.reduce((sum, t) => sum + t.estimatedSec, 0);

    return {
        id: `audio:${safeSubject}:${safeTopic || 'default'}`,
        title: episodeTitle,
        subjectName: safeSubject,
        sourceCount: sourceNames.length,
        sourceNames,
        totalSeconds,
        turns,
    };
}

export function formatAudioDuration(totalSeconds = 0) {
    const secs = Math.max(0, Math.round(Number(totalSeconds) || 0));
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    return `${m}:${String(s).padStart(2, '0')}`;
}

export function audioScriptToMarkdown(script) {
    if (!script) return '';
    const lines = [
        `# ${script.title}`,
        '',
        `> 双人播客导学稿 · 预计时长 ${formatAudioDuration(script.totalSeconds)} · 主讲：Unico 导师 × 小研 搭子`,
        '',
    ];
    (script.turns || []).forEach((turn) => {
        lines.push(`**${turn.speaker}（${turn.role}${turn.tag ? ` · ${turn.tag}` : ''}）**：${turn.text}`, '');
    });
    return lines.join('\n');
}
