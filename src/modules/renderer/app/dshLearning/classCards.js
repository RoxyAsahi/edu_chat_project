/**
 * 课前预习卡 / 课后复盘卡（/preview、/recap）：把“下节课要学的”或“刚上完的”
 * 课排成一张十分钟左右的小卡，填进输入框，学生确认后再发。
 *
 * 预习：三句话说清这节讲什么 → 两道旧知识检查（一次一张 quest-card）→
 * 上课要带着听的三个问题 → 对照用的关键词。
 * 复盘：先合上笔记自己写三件记得的事（提取练习）→ 对照资料指出漏的和说错的 →
 * 针对漏洞出题（答过的题会进复习队列）→ 写下还没懂的，下次先讲。
 *
 * 纯函数，不碰 DOM / IPC；资料名、薄弱点和考试由调用方传入。
 */

import { examPlanLine } from './examCountdown.js';

export const PREVIEW_HEADER = '【课前预习】';
export const RECAP_HEADER = '【课后复盘】';

function clean(value, max = 60) {
    return String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
}

function uniqueList(values = [], { max = 3, len = 30 } = {}) {
    const out = [];
    for (const value of Array.isArray(values) ? values : []) {
        const v = clean(value, len);
        if (v && !out.includes(v)) out.push(v);
        if (out.length >= max) break;
    }
    return out;
}

/** “/preview 二次函数”里的课名；没写就用当前课题名。 */
export function resolveClassTopic(args = '', topicName = '') {
    return clean(args) || clean(topicName);
}

function sourcesLine(sources) {
    const names = uniqueList(sources, { max: 3, len: 40 });
    return names.length ? `可以参考我放的资料：${names.map((n) => `《${n}》`).join('、')}。` : '';
}

/**
 * @param {object} input { topic, sources?: string[], weakConcepts?: string[], exam? }
 */
export function buildPreviewRequest({ topic = '', sources = [], weakConcepts = [], exam = null } = {}) {
    const name = clean(topic);
    const lines = [];
    lines.push(name
        ? `${PREVIEW_HEADER}下节课要学「${name}」，帮我做一张 10 分钟的课前预习卡。`
        : `${PREVIEW_HEADER}帮我做一张 10 分钟的课前预习卡。先问我下节课学什么，再按下面来。`);
    const extra = [sourcesLine(sources), exam ? examPlanLine(exam) : ''].filter(Boolean).join('');
    if (extra) lines.push(extra);
    const weak = uniqueList(weakConcepts);
    lines.push('1. 用三句话告诉我这节大概讲什么、和之前学的哪里连得上，先不展开。');
    lines.push(`2. 出 2 道小题检查我要用到的旧知识${weak.length ? `（我之前在${weak.map((w) => `「${w}」`).join('、')}上不太稳，优先查这些）` : ''}，每次只出一张 quest-card，等我答完再出下一张。`);
    lines.push('3. 根据我答的情况，列 3 个我上课要特别留意听的问题。');
    lines.push('4. 最后给 3 到 5 个关键词，我上课时对照着听。');
    lines.push('规则：不要把整节课提前讲完，留给课上；全程控制在 10 分钟左右。');
    return lines.join('\n');
}

/**
 * @param {object} input { topic, sources?: string[], exam? }
 */
export function buildRecapRequest({ topic = '', sources = [], exam = null } = {}) {
    const name = clean(topic);
    const lines = [];
    lines.push(name
        ? `${RECAP_HEADER}刚上完「${name}」，帮我做一次 10 分钟的课后复盘。`
        : `${RECAP_HEADER}帮我做一次 10 分钟的课后复盘。先问我刚上的是哪节课，再按下面来。`);
    const extra = [sourcesLine(sources), exam ? examPlanLine(exam) : ''].filter(Boolean).join('');
    if (extra) lines.push(extra);
    lines.push('1. 先别讲。让我合上笔记，用自己的话写下这节课记得的 3 件事，等我写完。');
    lines.push('2. 对照这节的内容，指出我漏掉的要点和说得不对的地方，每条一两句。');
    lines.push('3. 针对漏掉或说错的，出 2 到 3 道题，每次只出一张 quest-card，等我答完再出下一张。');
    lines.push('4. 最后让我用一句话写下这节还没弄懂的地方，你帮我记成下次先讲的内容。');
    lines.push('规则：先让我回忆再给答案；quest-card 里写上 "conceptLabel"（这道题考的知识点），方便进复习队列。');
    return lines.join('\n');
}

/** 薄弱知识点：复习面板“下一步”里要补或要巩固的概念名（和“开始今天的学习”同一来源）。 */
export function weakConceptLabels(dashboard = {}, max = 3) {
    const steps = Array.isArray(dashboard?.nextSteps) ? dashboard.nextSteps : [];
    return uniqueList(
        steps.filter((s) => s?.kind === 'repair' || s?.kind === 'strengthen').map((s) => s.label),
        { max },
    );
}
