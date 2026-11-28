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
 * The live run builds the same system prompt the app sends: the study-mode
 * rules plus the inline quest-card protocol. Replies are also saved as JSONL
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
            '完整解析：r = 3，V = 1/3 × π × 9 × 4 = 12π ≈ 37.68 立方米。',
        ],
        chicken_rabbit_strict: ['假设 8 个头全是鸡，一共应该有多少只脚？和 22 比差了多少？'],
        derivative_extrema_gentle: ['求极值第一步要做什么？你先写出 f′(x) 给我看看？'],
        english_negative_gentle: [`改否定句先看时态。bought 是什么时态？${recall('一般过去时否定')}`],
        pretest_optics: [['焦距', '物距与像距', '虚像条件', '成像规律'].map((label) => recall(label, { pretest: true })).join('')],
        variant_practice: [`换个数字：${recall('半径平方缩放')}`],
        level_rewrite_one_section: [`第一节 圆锥的定义：……${recall('圆锥定义')}`],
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
            promptCache.set(key, ['你是 UniStudy 的学习伙伴，用简体中文回答。', INLINE_QUEST_CARD_PROTOCOL, studyPrompt].filter(Boolean).join('\n\n'));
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
