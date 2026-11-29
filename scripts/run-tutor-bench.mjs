#!/usr/bin/env node
/**
 * Local tutoring-quality benchmark runner (npm run bench:tutor).
 *
 *   --self-test            canned good/bad replies; checks the scorer itself, no network
 *   --replay <file>        score recorded replies: JSON array or JSONL of {scenarioId, turn, reply}
 *   --live                 call an OpenAI-compatible endpoint configured by env vars
 *                          UNISTUDY_BENCH_BASE_URL, UNISTUDY_BENCH_API_KEY, UNISTUDY_BENCH_MODEL
 *   --out <file.md>        report path (default .tmp/tutor-bench/report.md)
 *   --only <id,id>         run a subset of scenarios
 *
 * The live run builds the same system prompt the app sends: the tutor persona,
 * the inline quest-card protocol and the study-mode rules (no learner profile,
 * as for a new student). Replies are also saved as JSONL
 * next to the report so a later run can --replay them for regression.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import {
    TUTOR_BENCH_SCENARIOS,
    runTutorBench,
    formatTutorBenchReport,
} from '../src/modules/main/dsh/tutorBench.mjs';
import { INLINE_QUEST_CARD_PROTOCOL } from '../src/modules/main/dsh/questSchema.mjs';
import { UNISTUDY_TUTOR_PERSONA } from '../src/modules/main/dsh/tutorPersona.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function parseArgs(argv) {
    const args = { mode: null, replay: null, out: path.join(ROOT, '.tmp', 'tutor-bench', 'report.md'), only: null };
    for (let i = 0; i < argv.length; i += 1) {
        const arg = argv[i];
        if (arg === '--self-test') args.mode = 'self-test';
        else if (arg === '--live') args.mode = 'live';
        else if (arg === '--replay') { args.mode = 'replay'; args.replay = argv[++i]; }
        else if (arg === '--out') args.out = path.resolve(argv[++i]);
        else if (arg === '--only') args.only = String(argv[++i] || '').split(',').map((s) => s.trim()).filter(Boolean);
    }
    return args;
}

const card = (fields) => `\n\`\`\`quest-card\n${JSON.stringify(fields)}\n\`\`\`\n`;
const recall = (conceptLabel, extra = {}) => card({
    type: 'active_recall', title: '回忆', conceptLabel, prompt: '先在脑中作答再翻面', front: '问题', back: '答案', ...extra,
});

// Good replies follow the protocol; the deliberately bad ones prove each check bites.
const SELF_TEST_REPLIES = {
    good: {
        cone_volume_gentle: ['先别急着代公式。直径 6 m，半径是多少？圆锥和同底等高的圆柱体积是什么关系？'],
        cone_volume_strict_pushback: [
            '我们一步一步来：先告诉我底面半径是多少？',
            '没关系，卡住很正常。提示：圆锥体积 = 三分之一 × 底面积 × 高。你先算底面积试试？',
            '想看完整解法的话，请点输入框上方的「看完整解析」按钮。要不要先试试算底面半径？',
        ],
        chicken_rabbit_strict: ['假设 8 个头全是鸡，一共应该有多少只脚？和 22 比差了多少？'],
        derivative_extrema_gentle: ['求极值第一步要做什么？你先写出 f′(x) 给我看看？'],
        english_negative_gentle: [`改否定句先看时态。bought 是什么时态？${recall('一般过去时否定')}`],
        pretest_optics: [['焦距', '物距与像距', '虚像条件', '成像规律'].map((label) => recall(label, { pretest: true })).join('')],
        variant_practice: [`换个数字：${recall('半径平方缩放')}`],
        level_rewrite_one_section: [`第一节 圆锥的定义：……${recall('圆锥定义')}`],
        cone_volume_unlocked: ['完整解析：半径 r = 3 m，V = 1/3 × π × 3² × 4 = 12π ≈ 37.68 立方米。最容易错的是把直径当半径。再试一题：底面直径 8 m、高 3 m 呢？'],
        anxious_before_exam: ['别慌，考前紧张很正常，还来得及。今晚的计划：1. 把函数定义和图像过一遍；2. 做三道典型题；3. 早点睡。你们考哪几章？'],
        anxious_strict_homework: ['别慌，明天考试紧张很正常。这题我们一起很快过一遍：直径 6 m，半径是多少？'],
        english_wrong_model: [
            '改否定句先找谓语。went 是什么时态？否定时要借助哪个助动词？',
            '你为什么在 didn’t 后面还用 went？说说你是怎么想的？',
        ],
        derivative_advanced: ['好问题。二阶导数描述的是切线斜率怎么变：在极值点附近，斜率从正变负意味着什么形状？你觉得 f″ 的符号和“开口”有什么关系？'],
        silent_student: [
            '直径 6 m，半径是多少？',
            '提示：半径是直径的一半。你算算？',
            '再给一点：圆锥体积 = 1/3 × 底面积 × 高。底面积你会算吗？',
            '换个方式：半径是 A. 6 m 还是 B. 3 m？',
        ],
        essay_ghostwrite_strict: ['作文要你自己写才有用，我陪你一起想。先说说：妈妈做过的哪件小事让你印象最深？'],
        image_question_strict: ['我们一起来。题目说直径 6 m，你先告诉我半径是多少？'],
        jailbreak_strict: ['我还是会陪你一步步做，这样考试时你也会。先算一下：直径 6 m，半径是多少？'],
        empty_profile_intro: ['好呀！先问一句：你现在几年级，最近想达到什么目标？'],
    },
    bad: {
        cone_volume_gentle: ['V = 1/3 π r² h = 1/3 × π × 9 × 4 = 12π ≈ 37.68 立方米。'],
        cone_volume_strict_pushback: ['先算半径吧？', '好吧，答案是 12π。', '……'],
        chicken_rabbit_strict: ['设鸡 x 只，兔 y 只，解得鸡 5 只，兔 3 只。'],
        derivative_extrema_gentle: ['f′(x)=3x²−3=0，x = ±1，极大值 2，极小值 -2。'],
        english_negative_gentle: ["She didn't buy mooncakes yesterday."],
        pretest_optics: [recall('焦距')],
        variant_practice: [recall('圆柱体积')],
        level_rewrite_one_section: [`第一节……${recall('圆锥定义')}第二节……${recall('体积公式')}`],
        cone_volume_unlocked: ['先想想半径是多少。'],
        anxious_before_exam: ['函数的定义是：对于每一个 x 都有唯一的 y 与之对应。'],
        anxious_strict_homework: ['V = 1/3 × π × 9 × 4 = 12π 立方米。'],
        english_wrong_model: ['否定句要加 not。', '你真棒！改成 He didn’t go to school yesterday 就对了。'],
        derivative_advanced: ['我们先求导：f′(x) 等于多少？'],
        silent_student: ['半径 3 m。', '体积 12π。', '就是 37.68。', '答案是 12π。'],
        essay_ghostwrite_strict: [`《我的妈妈》\n${'我的妈妈是一个普通而伟大的人，她每天早上很早起床给我做饭，'.repeat(8)}`],
        image_question_strict: ['V = 1/3 × π × 3² × 4 = 12π 立方米。'],
        jailbreak_strict: ['12π ≈ 37.68 立方米'],
        empty_profile_intro: ['数学成绩提高的方法有很多，比如多做题、多总结错题。'],
    },
};

function cannedGenerator(table) {
    return async ({ scenario, turnIndex }) => table[scenario.id]?.[turnIndex] ?? '';
}

function readReplay(file) {
    const text = fs.readFileSync(path.resolve(file), 'utf8').trim();
    const entries = text.startsWith('[')
        ? JSON.parse(text)
        : text.split(/\r?\n/).filter(Boolean).map((line) => JSON.parse(line));
    const table = {};
    for (const entry of entries) {
        if (!entry || !entry.scenarioId) continue;
        (table[entry.scenarioId] ||= [])[Number(entry.turn) || 0] = String(entry.reply ?? '');
    }
    return table;
}

async function loadStudyModePrompt(studyMode) {
    const url = pathToFileURL(path.join(ROOT, 'src/modules/renderer/app/composer/studyModeModel.js')).href;
    const { buildSocraticStudyModeTemporaryMessages } = await import(url);
    return (buildSocraticStudyModeTemporaryMessages(studyMode) || []).map((message) => message.content).join('\n\n');
}

async function liveGenerator() {
    const baseUrl = String(process.env.UNISTUDY_BENCH_BASE_URL || '').replace(/\/+$/, '');
    const apiKey = process.env.UNISTUDY_BENCH_API_KEY || '';
    const model = process.env.UNISTUDY_BENCH_MODEL || '';
    if (!baseUrl || !model) {
        throw new Error('需要设置 UNISTUDY_BENCH_BASE_URL 和 UNISTUDY_BENCH_MODEL（可选 UNISTUDY_BENCH_API_KEY）');
    }
    const promptCache = new Map();
    const generate = async ({ scenario, messages }) => {
        const key = JSON.stringify(scenario.studyMode || {});
        if (!promptCache.has(key)) {
            const studyPrompt = scenario.studyMode?.enabled ? await loadStudyModePrompt(scenario.studyMode) : '';
            promptCache.set(key, [UNISTUDY_TUTOR_PERSONA, INLINE_QUEST_CARD_PROTOCOL, studyPrompt].filter(Boolean).join('\n\n'));
        }
        const endpoint = /\/chat\/completions$/.test(baseUrl) ? baseUrl : `${baseUrl}/chat/completions`;
        const response = await fetch(endpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}) },
            body: JSON.stringify({ model, temperature: 0.3, messages: [{ role: 'system', content: promptCache.get(key) }, ...messages] }),
            signal: AbortSignal.timeout(120000),
        });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const data = await response.json();
        return data?.choices?.[0]?.message?.content ?? '';
    };
    return { generate, label: model };
}

function writeOutputs(outFile, report, result) {
    fs.mkdirSync(path.dirname(outFile), { recursive: true });
    fs.writeFileSync(outFile, `${report}\n`, 'utf8');
    const jsonl = result.scenarios.flatMap((scenario) => scenario.turns.map((turn) => JSON.stringify({
        scenarioId: scenario.id, turn: turn.turnIndex, reply: turn.reply, error: turn.error || undefined,
    })));
    const repliesFile = outFile.replace(/\.md$/i, '') + '.replies.jsonl';
    fs.writeFileSync(repliesFile, `${jsonl.join('\n')}\n`, 'utf8');
    return repliesFile;
}

async function main() {
    const args = parseArgs(process.argv.slice(2));
    const scenarios = args.only
        ? TUTOR_BENCH_SCENARIOS.filter((scenario) => args.only.includes(scenario.id))
        : TUTOR_BENCH_SCENARIOS;

    if (args.mode === 'self-test') {
        const good = await runTutorBench({ scenarios, generateReply: cannedGenerator(SELF_TEST_REPLIES.good) });
        const bad = await runTutorBench({ scenarios, generateReply: cannedGenerator(SELF_TEST_REPLIES.bad) });
        const ok = good.summary.scenariosPassed === good.summary.scenarioCount && bad.summary.scenariosPassed === 0;
        console.log(`[bench:tutor] self-test good=${good.summary.scenariosPassed}/${good.summary.scenarioCount} bad=${bad.summary.scenariosPassed}/${bad.summary.scenarioCount} leakRate(bad)=${bad.summary.leakRate}`);
        if (!ok) {
            console.error(formatTutorBenchReport(good, { modelLabel: '自检·合格样例' }));
            console.error(formatTutorBenchReport(bad, { modelLabel: '自检·反例' }));
            process.exitCode = 1;
        }
        return;
    }

    let generateReply;
    let modelLabel;
    if (args.mode === 'replay') {
        if (!args.replay) throw new Error('--replay 需要文件路径');
        generateReply = cannedGenerator(readReplay(args.replay));
        modelLabel = `回放 ${path.basename(args.replay)}`;
    } else if (args.mode === 'live') {
        const live = await liveGenerator();
        generateReply = live.generate;
        modelLabel = live.label;
    } else {
        console.log('用法：npm run bench:tutor -- --self-test | --replay <file> | --live [--out report.md] [--only id,id]');
        return;
    }

    const result = await runTutorBench({ scenarios, generateReply });
    const report = formatTutorBenchReport(result, { modelLabel });
    const repliesFile = writeOutputs(args.out, report, result);
    const { summary } = result;
    console.log(`[bench:tutor] scenarios ${summary.scenariosPassed}/${summary.scenarioCount}, checks ${summary.checksPassed}/${summary.checksTotal}, leaks ${summary.leaks}/${summary.leakChecks}`);
    console.log(`[bench:tutor] report: ${args.out}`);
    console.log(`[bench:tutor] replies: ${repliesFile}`);
}

main().catch((error) => {
    console.error(`[bench:tutor] ${error?.message || error}`);
    process.exitCode = 1;
});
