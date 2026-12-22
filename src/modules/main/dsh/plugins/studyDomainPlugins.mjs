import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import {
    CARD_STATES,
    createFSRSCard,
    getCardRetrievability,
    scheduleReview,
    previewAllRatings,
    rankCognitiveMemories,
    DEFAULT_FSRS_CONFIG,
    FSRS_VERSION,
} from '../fsrsEngine.mjs';
import {
    countFitReviews,
    describeFsrsFit,
    runFsrsFit,
    sanitizeFittedWeights,
    shouldRunFsrsFit,
} from '../fsrsFitting.mjs';
import {
    buildSelfTestPaper,
    stripPaperForRenderer,
    gradeAnswer,
    ratingFor,
    clampFocusMinutes,
    focusedMinutes,
    focusCountsAsStudyDay,
} from '../selfTest.mjs';
import {
    CARD_TYPES,
    parseAndValidateQuest,
    buildQuestCompilerPrompt,
    pickBuiltinQuestForTopic,
    buildSeededFSRSCards,
    BUILTIN_TOPIC_QUESTS,
    INLINE_QUEST_CARD_PROTOCOL,
    INLINE_LAB_TELEMETRY_PROTOCOL,
    formatInlineLabTelemetry,
    labStateForContext,
    quoteLabTelemetryForContext,
    sanitizeLabCardId,
    sanitizeLabTelemetryState,
} from '../questSchema.mjs';
import {
    buildBm25Index,
    evaluateIdfContentGate,
    scoreBm25,
    buildTagCooccurrenceGraph,
    propagateTagMemoWave,
    computeItemWaveEnergy,
} from '../tagMemoWave.mjs';
import { buildTagsForFsrsCard } from './vcpEcosystemPlugins.mjs';
import { findLeechCards, summarizeCalibration } from '../reviewInsights.mjs';
import { buildWeeklyReport } from '../weeklyReport.mjs';
import { verifyMath } from '../mathVerifier.mjs';
import { buildStudyBriefData, buildStudyBriefMarkdown, buildStudyBriefHtml, studyBriefFileName } from '../studyBriefExport.mjs';
import { parseFlashcardDeck } from '../deckImport.mjs';
import { buildLearningBackupEntries, parseLearningBackup, summarizeLearningState } from '../learningBackup.mjs';
import {
    buildMistakeBook,
    buildMistakeBookHtml,
    describeQuestAnswer,
    describeSelfTestAnswer,
    mistakeBookFileName,
    noteWrongAnswer,
} from '../mistakeBook.mjs';
import {
    computeConceptMastery,
    conceptIdForLabel,
    formatNextStepsLine,
    normalizeConceptLabel,
    recommendNextSteps,
} from '../conceptMastery.mjs';
import {
    LEARNING_STATE_VERSION,
    STATE_BACKUP_INTERVAL_MS,
    latestBackupTime,
    migrateLearningState,
    preserveCorruptFile,
    readLearningStateFile,
    restoreFromBackups,
    rotateStateBackup,
    listReviewLogBackups,
    rotateReviewLogBackup,
} from '../learningStateStore.mjs';
import {
    appendReviewLog,
    backfillReviewLog,
    buildReviewLogEntry,
    markReviewLogDeleted,
    normalizeReviewSource,
    parseReviewLogJsonl,
    REVIEW_LOG_FILE,
    reviewLogDeleteLine,
    reviewLogToJsonl,
    selectReviewLog,
} from '../reviewLog.mjs';

const UNICO_EMOTION_STICKERS = {
    cheer: '你真棒.jpg',
    celebrate: '眼睛一亮_懂了.jpg',
    think: '我在想.jpg',
    encourage: '差一点_可惜.jpg',
    surprised: '这题有坑.jpg',
    proud: '完成啦.jpg',
    calm: '开始吧.jpg',
};

function makeTopicKey(agentId = 'default', topicId = 'default') {
    return `${String(agentId || 'default').trim()}::${String(topicId || 'default').trim()}`;
}

function defaultConceptNodes() {
    return [
        { id: 'c_cone_ratio', label: '等底等高 1/3 关系', subject: '数学', mastery: 0.78, attempts: 3, correct: 3, edges: ['c_cone_radius_sq', 'c_cone_formula'] },
        { id: 'c_cone_radius_sq', label: '半径平方缩放律 (r²)', subject: '数学', mastery: 0.54, attempts: 4, correct: 2, edges: ['c_cone_diameter_trap'] },
        { id: 'c_cone_diameter_trap', label: '直径与半径转换防坑', subject: '数学', mastery: 0.42, attempts: 3, correct: 1, edges: [] },
        { id: 'c_cone_formula', label: '圆锥体积公式逆推', subject: '数学', mastery: 0.66, attempts: 2, correct: 1, edges: [] },
        { id: 'c_cn_luo', label: '“落”字化虚为实赏析', subject: '语文', mastery: 0.62, attempts: 2, correct: 1, edges: ['c_cn_redup'] },
        { id: 'c_cn_redup', label: '《迢迢牵牛星》叠词炼字', subject: '语文', mastery: 0.76, attempts: 3, correct: 2, edges: [] },
        { id: 'c_en_did_base', label: 'did + 动词原形规则', subject: '英语', mastery: 0.55, attempts: 3, correct: 2, edges: ['c_en_irreg'] },
        { id: 'c_en_irreg', label: '不规则动词过去式', subject: '英语', mastery: 0.68, attempts: 3, correct: 2, edges: [] },
        { id: 'c_phy_lens_real', label: '凸透镜实像缩放规律', subject: '物理', mastery: 0.61, attempts: 2, correct: 1, edges: ['c_phy_lens_virtual'] },
        { id: 'c_phy_lens_virtual', label: '虚实像分界与光屏判据', subject: '物理', mastery: 0.48, attempts: 2, correct: 1, edges: [] },
        { id: 'c_elem_chicken_rabbit', label: '鸡兔同笼假设法模型', subject: '小学数学', mastery: 0.64, attempts: 2, correct: 1, edges: [] },
        { id: 'c_high_deriv_extremum', label: '导数变号与极值判定', subject: '高中数学', mastery: 0.45, attempts: 2, correct: 1, edges: [] },
    ].map((node) => ({ ...node, demo: true }));
}

const DEMO_CONCEPT_IDS = new Set(defaultConceptNodes().map((node) => node.id));

/** Built-in example concept, not the learner's own practice. */

// Two concept labels name the same thing when they are equal once spaces and
// punctuation are gone. One may extend the other ("圆锥体积" / "圆锥体积公式")
// only when the shorter has at least 4 characters, so a short label such as
// "函数" does not match "反函数" or "函数单调性".
const LABEL_NOISE_RE = /[\s\p{P}\p{S}]+/gu;
export function sameConceptLabel(a = '', b = '') {
    const x = String(a || '').toLowerCase().replace(LABEL_NOISE_RE, '');
    const y = String(b || '').toLowerCase().replace(LABEL_NOISE_RE, '');
    if (!x || !y) return false;
    if (x === y) return true;
    const [shorter, longer] = x.length <= y.length ? [x, y] : [y, x];
    return [...shorter].length >= 4 && longer.includes(shorter);
}

export function isDemoConcept(node) {
    return node?.demo === true;
}

/**
 * Loose subject match: cards and concepts store the agent name as their subject
 * ("演示案例 - 数学"), older ones a short name ("数学"). No filter matches all.
 */
export function subjectMatches(subject, filter) {
    const want = String(filter || '').trim();
    if (!want) return true;
    const have = String(subject || '').trim();
    if (!have) return false;
    return have.includes(want) || want.includes(have);
}

const LEARNING_EVENT_TYPES = new Set(['pretest.answer', 'variant.requested', 'classmate.reviewed', 'study.unlock']);

// Short stable id for a question, so asking for the same solution twice reuses one redo card.
function shortTextHash(value) {
    let h = 5381;
    for (const ch of String(value || '')) h = ((h * 33) ^ ch.codePointAt(0)) >>> 0;
    return h.toString(36);
}
const MISCONCEPTION_TAG_MAX = 60;

const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_STUDY_DAYS_KEPT = 400;

/** Local calendar day key (YYYY-MM-DD) for a timestamp. */
export function localStudyDayKey(ts = Date.now()) {
    const d = new Date(ts);
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${d.getFullYear()}-${m}-${day}`;
}

/**
 * Consecutive study days ending today, or ending yesterday when today has no
 * study yet (the streak is still alive until the day is over).
 */
const MAX_CONFIDENCE_LOG = 20;
const CONFIDENCE_LEVELS = new Set(['low', 'mid', 'high']);

function normalizeConfidence(value) {
    const level = String(value || '').trim().toLowerCase();
    return CONFIDENCE_LEVELS.has(level) ? level : '';
}

export function computeStudyStreak(studyDays, now = Date.now()) {
    const days = new Set(Array.isArray(studyDays) ? studyDays : []);
    if (!days.size) return 0;
    let cursor = now;
    if (!days.has(localStudyDayKey(cursor))) {
        cursor -= DAY_MS;
        if (!days.has(localStudyDayKey(cursor))) return 0;
    }
    let streak = 0;
    // Step back by calendar day; noon anchoring avoids DST off-by-one.
    const anchor = new Date(cursor);
    anchor.setHours(12, 0, 0, 0);
    while (days.has(localStudyDayKey(anchor.getTime()))) {
        streak += 1;
        anchor.setDate(anchor.getDate() - 1);
    }
    return streak;
}

function markStudyDay(s, now = Date.now()) {
    const key = localStudyDayKey(now);
    if (!Array.isArray(s.studyDays)) s.studyDays = [];
    if (!s.studyDays.includes(key)) {
        s.studyDays.push(key);
        s.studyDays.sort();
        if (s.studyDays.length > MAX_STUDY_DAYS_KEPT) {
            s.studyDays = s.studyDays.slice(-MAX_STUDY_DAYS_KEPT);
        }
    }
    s.streakDays = computeStudyStreak(s.studyDays, now);
}

function isTruthyFlag(value) {
    return /^(1|true|yes|on)$/i.test(String(value ?? '').trim());
}

function addMisconceptionTag(card, tag) {
    const clean = String(tag || '').replace(/\s+/g, ' ').trim().slice(0, MISCONCEPTION_TAG_MAX);
    if (!card || !clean) return false;
    const tags = Array.isArray(card.misconceptionTags) ? card.misconceptionTags : [];
    if (tags.includes(clean)) return false;
    card.misconceptionTags = [...tags, clean];
    return true;
}

function isDemoCard(card) {
    return card?.demo === true || String(card?.id || '').startsWith('seed_fsrs_');
}

function buildDemoSeedCards(now) {
    return buildSeededFSRSCards(now).map((card) => ({ ...card, demo: true }));
}

function buildDefaultLearningState({ skipSeed = false } = {}) {
    const now = Date.now();
    const cards = skipSeed ? [] : buildDemoSeedCards(now);
    const concepts = skipSeed ? [] : defaultConceptNodes();
    return {
        version: LEARNING_STATE_VERSION,
        updatedAt: now,
        streakDays: 0,
        studyDays: [],
        xp: 0,
        combo: 0,
        cards,
        concepts,
        // Seed ids ever offered to this learner: a seed is merged at most once,
        // so a deleted demo card never comes back on the next load.
        seededCardIds: cards.map((c) => c.id),
        seededConceptIds: concepts.map((c) => c.id),
        questProgress: {},
        selfTests: [],
        focusSessions: [],
        // Every rating, never trimmed; saved to review-log.jsonl (see reviewLog.mjs).
        reviewLog: [],
        telemetryLog: [
            {
                id: 'evt-seed-1',
                ts: now - 3600000,
                type: 'runtime.boot',
                summary: 'UniStudy 学习引擎已启动',
                payload: { runtime: 'dsh-cordis', fsrsVersion: FSRS_VERSION },
            },
        ],
    };
}

function computeSemanticSimilarity(query = '', text = '') {
    const q = String(query || '').toLowerCase().trim();
    const target = String(text || '').toLowerCase();
    if (!q || !target) return 0.25;
    const tokens = q.split(/[\s,，。！？、;；]+/).filter(Boolean);
    if (tokens.length === 0) return 0.25;
    let hits = 0;
    for (const tok of tokens) {
        if (target.includes(tok)) {
            hits += 1;
        } else {
            // Partial CJK bigram overlap for natural Chinese queries
            const chars = [...tok].filter((ch) => /[\u4e00-\u9fa5a-z0-9]/i.test(ch));
            if (chars.length >= 2) {
                let charMatches = 0;
                for (const ch of chars) {
                    if (target.includes(ch)) charMatches += 1;
                }
                hits += (charMatches / chars.length) * 0.65;
            }
        }
    }
    return Math.min(1, Number((0.12 + (hits / tokens.length) * 0.88).toFixed(4)));
}

function summarizeDeck(cards = [], nowMs = Date.now()) {
    const list = Array.isArray(cards) ? cards : [];
    const totalCards = list.length;
    if (totalCards === 0) {
        return { totalCards: 0, dueCount: 0, avgRetrievability: 1, avgStability: 0, masteredCount: 0 };
    }
    let dueCount = 0;
    let retSum = 0;
    let stabSum = 0;
    let masteredCount = 0;
    for (const c of list) {
        if (Number(c.dueAt || 0) <= nowMs) dueCount += 1;
        const r = c.state === CARD_STATES.NEW ? 0.5 : getCardRetrievability(c, nowMs);
        retSum += r;
        stabSum += Number(c.stability || 0);
        if (Number(c.stability || 0) >= 5 && r >= 0.85) masteredCount += 1;
    }
    return {
        totalCards,
        dueCount,
        avgRetrievability: Number((retSum / totalCards).toFixed(3)),
        avgStability: Number((stabSum / totalCards).toFixed(2)),
        masteredCount,
    };
}

async function readJsonSafe(filePath, fallback) {
    const useFallback = () => (typeof fallback === 'function' ? fallback() : fallback);
    let raw;
    try {
        raw = await fs.readFile(filePath, 'utf8');
    } catch (error) {
        // Only a missing file means "no data yet"; a locked file must not be replaced.
        if (error?.code === 'ENOENT') return useFallback();
        throw error;
    }
    try {
        return JSON.parse(raw.replace(/^\uFEFF/, ''));
    } catch (_error) {
        // Keep the damaged file before the next save writes over it.
        await preserveCorruptFile(filePath).catch(() => {});
        return useFallback();
    }
}

const atomicWriteChains = new Map();
let atomicWriteNonce = 0;
// Bumped by writeJsonAtomicSync: an async write that started earlier holds older
// data and must not rename over the file afterwards.
const atomicWriteGenerations = new Map();

/** Quit-time write: blocks, then makes any async write still running drop its result. */
function writeJsonAtomicSync(filePath, data) {
    atomicWriteGenerations.set(filePath, (atomicWriteGenerations.get(filePath) || 0) + 1);
    fsSync.mkdirSync(path.dirname(filePath), { recursive: true });
    const payload = JSON.stringify(data, null, 2);
    atomicWriteNonce += 1;
    const tempPath = `${filePath}.${process.pid}.${Date.now()}.${atomicWriteNonce}.tmp`;
    fsSync.writeFileSync(tempPath, payload, 'utf8');
    try {
        fsSync.renameSync(tempPath, filePath);
    } catch (_error) {
        fsSync.writeFileSync(filePath, payload, 'utf8');
        try { fsSync.unlinkSync(tempPath); } catch (_e) { /* left for cleanup */ }
    }
}

async function writeJsonAtomic(filePath, data) {
    const prevChain = atomicWriteChains.get(filePath) || Promise.resolve();
    const nextWrite = prevChain
        .catch(() => {})
        .then(async () => {
            const generation = atomicWriteGenerations.get(filePath) || 0;
            await fs.mkdir(path.dirname(filePath), { recursive: true });
            const payload = JSON.stringify(data, null, 2);
            atomicWriteNonce += 1;
            const tempPath = `${filePath}.${process.pid}.${Date.now()}.${atomicWriteNonce}.tmp`;
            await fs.writeFile(tempPath, payload, 'utf8');
            for (let attempt = 0; attempt < 5; attempt++) {
                if ((atomicWriteGenerations.get(filePath) || 0) !== generation) {
                    await fs.unlink(tempPath).catch(() => {});
                    return;
                }
                try {
                    await fs.rename(tempPath, filePath);
                    return;
                } catch (error) {
                    if ((error?.code === 'EPERM' || error?.code === 'EBUSY') && attempt < 4) {
                        await new Promise((resolve) => setTimeout(resolve, 15 * (attempt + 1)));
                        continue;
                    }
                    try {
                        await fs.writeFile(filePath, payload, 'utf8');
                        await fs.unlink(tempPath).catch(() => {});
                        return;
                    } catch (_fallbackError) {
                        await fs.unlink(tempPath).catch(() => {});
                        throw error;
                    }
                }
            }
        });
    atomicWriteChains.set(filePath, nextWrite);
    try {
        await nextWrite;
    } finally {
        if (atomicWriteChains.get(filePath) === nextWrite) {
            atomicWriteChains.delete(filePath);
        }
    }
}

function formatSourceCitation(sourceRef) {
    if (!sourceRef) return '当前学习资料';
    if (typeof sourceRef === 'string') return sourceRef;
    const name = sourceRef.docName || sourceRef.documentName || '学习资料';
    const loc = sourceRef.location ? ` · ${sourceRef.location}` : '';
    return `${name}${loc}`;
}

/**
 * Cordis Plugin 1: UniStudy Knowledge Base Grounding Plugin (NotebookLM-style)
 */
export function unistudyKnowledgeBasePlugin(ctx, config = {}) {
    const { dsh, knowledgeBase, getActiveTopicContext } = config;
    const { defineTool } = dsh;

    ctx.tools.register(defineTool({
        name: 'unistudy_kb_search',
        description: '检索当前学习话题绑定的课本/PDF/笔记知识库，返回带页码与来源标题的原始片段用于循证讲解。',
        parameters: {
            query: { type: 'string', required: true, description: '要检索的知识点或问题关键词' },
            topK: { type: 'integer', description: '返回片段数量，默认 4' },
        },
        output: {
            schema: {
                type: 'object',
                properties: {
                    hits: { type: 'array' },
                    sourceCount: { type: 'integer', required: true },
                },
                additionalProperties: true,
            },
            render: (_args, value) => {
                if (!value.hits || value.hits.length === 0) {
                    return [{ type: 'text', text: value.note || '当前知识库未检索到直接匹配的原文片段。' }];
                }
                const lines = value.hits.map((hit, idx) => (
                    `[来源${idx + 1}] 《${hit.documentName || '学习资料'}》${hit.page ? ` 第${hit.page}页` : ''}：${hit.snippet}`
                ));
                return [{ type: 'text', text: lines.join('\n') }];
            },
        },
        isConcurrencySafe: () => true,
        async execute(args) {
            const topicCtx = typeof getActiveTopicContext === 'function' ? getActiveTopicContext() : {};
            const kbId = topicCtx?.knowledgeBaseId || '';
            const selectedDocumentIds = Array.isArray(topicCtx?.selectedKnowledgeBaseDocumentIds)
                ? topicCtx.selectedKnowledgeBaseDocumentIds
                : undefined;

            if (!knowledgeBase || !kbId) {
                return { hits: [], sourceCount: 0, note: '当前话题尚未绑定外部知识库资料。' };
            }

            try {
                const result = await knowledgeBase.retrieveKnowledgeBaseContext({
                    kbId,
                    query: args.query,
                    topK: Math.min(8, Math.max(1, Number(args.topK || 4))),
                    ...(selectedDocumentIds && selectedDocumentIds.length ? { documentIds: selectedDocumentIds } : {}),
                });
                const rawChunks = Array.isArray(result?.chunks)
                    ? result.chunks
                    : (Array.isArray(result?.results) ? result.results : []);
                const hits = rawChunks.slice(0, 6).map((item) => ({
                    documentId: item.documentId || item.docId || '',
                    documentName: item.documentName || item.sourceTitle || item.title || '学习资料',
                    page: item.pageNumber || item.page || null,
                    score: Number(item.score || 0),
                    snippet: String(item.content || item.text || '').slice(0, 420),
                }));
                const notice = result?.embeddingMismatch?.notice;
                return notice ? { hits, sourceCount: hits.length, note: notice } : { hits, sourceCount: hits.length };
            } catch (error) {
                return { hits: [], sourceCount: 0, error: error.message };
            }
        },
    }));

    // 1b) Deterministic zero-eval math & formula verifier (`unistudy_math_verify`)
    ctx.tools.register(defineTool({
        name: 'unistudy_math_verify',
        description: '本地确定性数理验算工具（零 eval 沙箱解析）：用于计算数学/物理表达式、代入变量求值、检验等式左右是否相等或核对学生答案与标准答案是否一致，消除大模型算术幻觉。',
        parameters: {
            expression: { type: 'string', required: true, description: '待计算或检验的数学表达式或等式（支持 + - * / ^ ! % pi e sqrt sin cos tan ln log 等，以及 LHS = RHS 等式）' },
            expected: { type: 'string', description: '可选：待比对的目标答案表达式或数值（例如 15*pi 或 47.1239）' },
            variables: { type: 'object', additionalProperties: true, description: '可选：变量赋值对象，例如 { "r": 3, "h": 5 }' },
            tolerance: { type: 'number', description: '可选：数值比对相对容差，默认 1e-6' },
        },
        output: {
            schema: {
                type: 'object',
                properties: {
                    ok: { type: 'boolean', required: true },
                    verified: { type: 'boolean', required: true },
                },
                additionalProperties: true,
            },
            render: (_args, value) => [{ type: 'text', text: value.summary || value.error || '已完成数理验算。' }],
        },
        isConcurrencySafe: () => true,
        async execute(args) {
            return verifyMath({
                expression: args.expression,
                expected: args.expected,
                variables: args.variables,
                tolerance: args.tolerance,
            });
        },
    }));

    ctx.systemPrompt.section({
        name: 'unistudy:grounding-policy',
        order: 2100,
        interpolate: false,
        text: [
            '【UniStudy 循证伴学规则】',
            '1. 当回答涉及教材定义、公式推导或诗词赏析时，可优先调用 unistudy_kb_search 获取原始资料并标注 [来源]。',
            '2. 辅导处于闯关/练习模式的学生时，遵循三阶苏格拉底脚手架：先启发思路，再给结构提示，绝不直接替学生一键交卷。',
            '3. 当需要核对数学/物理数值计算、公式代入或出变式题标准答案时，优先调用 unistudy_math_verify 做确定性验算，杜绝心算失误。',
            '4. 当学生明确要求记住某个薄弱点/错因，或暴露出典型错因、完成关键概念突破时，务必调用 unistudy_daily_note 写入 AI 主动记忆（正文带 [@核心概念] 锚点），以便跨话题自动召回。',
            INLINE_QUEST_CARD_PROTOCOL,
            INLINE_LAB_TELEMETRY_PROTOCOL,
        ].join('\n'),
    });
}
unistudyKnowledgeBasePlugin.inject = ['tools', 'systemPrompt'];

/**
 * Cordis Plugin 2: UniStudy Memory, FSRS-6 & Session Projection Plugin
 */
export function unistudyMemoryPlugin(ctx, config = {}) {
    const { dsh, dataRoot, studyServices, getActiveTopicContext = null } = config;
    const { defineTool, zod } = dsh;

    const stateDir = path.join(dataRoot, 'DshLearningState');
    const stateFile = path.join(stateDir, 'learning-state.json');
    const DEFERRED_SAVE_MS = Number(config.deferredSaveMs ?? 1500);
    const DEFERRED_SAVE_MAX_MS = Number(config.deferredSaveMaxMs ?? 5000);
    const backupDir = path.join(stateDir, 'backups');
    const reviewLogFile = path.join(stateDir, REVIEW_LOG_FILE);
    // How many state.reviewLog entries are already in the file, and delete
    // marks not yet written (each with the log length when it was made).
    let persistedReviewCount = 0;
    let pendingReviewDeletes = [];
    let lastBackupAt = 0;
    const skipSeed = config.skipDefaultSeed ?? isTruthyFlag(process.env.UNISTUDY_SKIP_DEFAULT_SEED);
    const buildInitialState = () => buildDefaultLearningState({ skipSeed });

    let state = null;
    let loadPromise = null;

    async function readReviewLogFile() {
        let text;
        try {
            text = await fs.readFile(reviewLogFile, 'utf8');
        } catch (error) {
            if (error?.code !== 'ENOENT') throw error;
            // The log file is gone but a backup of it is not: bring that back.
            const [backup] = await listReviewLogBackups(backupDir).catch(() => []);
            if (!backup) return null;
            await fs.mkdir(stateDir, { recursive: true });
            await fs.copyFile(backup, reviewLogFile);
            text = await fs.readFile(reviewLogFile, 'utf8');
        }
        // A line cut short by a crash: end it, so the next append starts clean.
        if (text && !text.endsWith('\n')) await fs.appendFile(reviewLogFile, '\n', 'utf8');
        return parseReviewLogJsonl(text);
    }

    // The log lives in its own file. A state from before that file carries the
    // log inline (or none: then it is rebuilt from telemetry) and is moved over.
    async function attachReviewLog(s) {
        const fromFile = await readReviewLogFile();
        const inline = Array.isArray(s.reviewLog) ? s.reviewLog : null;
        if (fromFile) {
            s.reviewLog = fromFile;
            persistedReviewCount = fromFile.length;
            return Boolean(inline && inline.length);
        }
        s.reviewLog = inline || backfillReviewLog(s);
        await fs.mkdir(stateDir, { recursive: true });
        await fs.writeFile(reviewLogFile, reviewLogToJsonl(s.reviewLog), 'utf8');
        persistedReviewCount = s.reviewLog.length;
        return true;
    }

    // The log lines not yet in the file; marks them written. Undo with the
    // returned restore() if the write fails.
    function takeUnwrittenLogLines(target) {
        const log = Array.isArray(target.reviewLog) ? target.reviewLog : [];
        // Entries added while the append runs wait for the next save.
        const end = log.length;
        if (end <= persistedReviewCount && !pendingReviewDeletes.length) return null;
        let text = '';
        const deletes = pendingReviewDeletes.filter((item) => item.index <= end);
        let d = 0;
        for (let i = persistedReviewCount; i <= end; i += 1) {
            while (d < deletes.length && deletes[d].index <= i) text += deletes[d++].line;
            if (i < end) text += reviewLogToJsonl([log[i]]);
        }
        const before = persistedReviewCount;
        persistedReviewCount = end;
        pendingReviewDeletes = pendingReviewDeletes.filter((item) => !deletes.includes(item));
        return {
            text,
            restore() {
                persistedReviewCount = before;
                pendingReviewDeletes = [...deletes, ...pendingReviewDeletes];
            },
        };
    }

    // Appends run one after another so lines (and delete marks) keep their order.
    let logAppendChain = Promise.resolve();
    function appendReviewLogLines(target = state) {
        const pending = takeUnwrittenLogLines(target);
        if (!pending) return logAppendChain.catch(() => {});
        const run = logAppendChain.catch(() => {}).then(async () => {
            try {
                await fs.mkdir(stateDir, { recursive: true });
                await fs.appendFile(reviewLogFile, pending.text, 'utf8');
            } catch (error) {
                // Not written: try these lines again on the next save.
                pending.restore();
                throw error;
            }
        });
        logAppendChain = run;
        return run;
    }

    // Appends new log lines, then writes the state without the log.
    async function persistState(target = state) {
        await appendReviewLogLines(target);
        await writeJsonAtomic(stateFile, { ...target, reviewLog: undefined });
    }

    async function ensureLoaded() {
        if (state) return state;
        if (!loadPromise) {
            loadPromise = (async () => {
                const read = await readLearningStateFile(stateFile);
                let recovery = null;
                // Built here and published only when complete, so no caller sees
                // a state whose review log is not attached yet.
                let s;
                let loaded = read.status === 'ok' ? read.data : null;
                if (read.status === 'corrupt') {
                    // Never write over a damaged file: copy it aside, then try the backups.
                    const corruptFile = await preserveCorruptFile(stateFile);
                    const restored = await restoreFromBackups(backupDir);
                    loaded = restored?.data || null;
                    recovery = {
                        at: Date.now(),
                        reason: read.reason,
                        corruptFile: path.basename(corruptFile),
                        restoredFrom: restored ? path.basename(restored.file) : null,
                    };
                }
                lastBackupAt = await latestBackupTime(backupDir);
                if (!loaded) {
                    s = buildInitialState();
                    if (recovery) s.lastRecovery = recovery;
                    await attachReviewLog(s);
                    await persistState(s);
                } else {
                    s = loaded;
                    let dirty = Boolean(recovery);
                    if (recovery) s.lastRecovery = recovery;
                    if (migrateLearningState(s)) dirty = true;
                    if (!Array.isArray(s.concepts)) s.concepts = [];
                    if (await attachReviewLog(s)) dirty = true;
                    const seedCards = buildDemoSeedCards(Date.now());
                    const seedConcepts = defaultConceptNodes();
                    // States written before seed tracking had every seed merged on
                    // each load; treat those seeds as already offered.
                    if (!Array.isArray(s.seededCardIds)) {
                        s.seededCardIds = seedCards.map((c) => c.id);
                        dirty = true;
                    }
                    if (!Array.isArray(s.seededConceptIds)) {
                        s.seededConceptIds = seedConcepts.map((c) => c.id);
                        dirty = true;
                    }
                    if (!skipSeed) {
                        // Merge only seeds introduced after this learner's state was made.
                        for (const sc of seedCards) {
                            if (s.seededCardIds.includes(sc.id)) continue;
                            s.seededCardIds.push(sc.id);
                            if (!s.cards.some((c) => c.id === sc.id)) s.cards.push(sc);
                            dirty = true;
                        }
                        for (const node of seedConcepts) {
                            if (s.seededConceptIds.includes(node.id)) continue;
                            s.seededConceptIds.push(node.id);
                            if (!s.concepts.some((c) => c.id === node.id)) s.concepts.push(node);
                            dirty = true;
                        }
                    }
                    // States from before demo tagging: a seed concept that was never
                    // practised for real is still the example, so mark it.
                    for (const node of s.concepts) {
                        if (DEMO_CONCEPT_IDS.has(node?.id) && node.demo === undefined && !node.lastPracticedAt) {
                            node.demo = true;
                            dirty = true;
                        }
                    }
                    if (dirty) {
                        await persistState(s);
                    }
                }
                if (recovery) {
                    const summary = recovery.restoredFrom
                        ? `学习记录文件损坏，已从备份 ${recovery.restoredFrom} 恢复；损坏的文件另存为 ${recovery.corruptFile}`
                        : `学习记录文件损坏且没有可用备份，已重新开始；损坏的文件另存为 ${recovery.corruptFile}`;
                    s.telemetryLog = Array.isArray(s.telemetryLog) ? s.telemetryLog : [];
                    s.telemetryLog.push({ id: `evt-${Date.now()}-recovered`, ts: Date.now(), type: 'state.recovered', summary, payload: recovery });
                    await persistState(s);
                }
                state = s;
                return state;
            })().catch((error) => {
                // Let a later call retry instead of caching the failure.
                loadPromise = null;
                throw error;
            });
        }
        return loadPromise;
    }

    // Saves are coalesced: while one write is running, later calls share a single
    // follow-up write, which picks up every change made in between. Each caller
    // still waits for a write that includes its own changes, and two atomic
    // writes of the same file never run at once.
    let saveInFlight = null;
    let saveQueued = null;
    function saveState() {
        if (!state) return Promise.resolve();
        if (!saveInFlight) {
            saveInFlight = writeStateNow().finally(() => { saveInFlight = null; });
            return saveInFlight;
        }
        if (!saveQueued) {
            saveQueued = saveInFlight.catch(() => {}).then(() => {
                saveQueued = null;
                return saveState();
            });
        }
        return saveQueued;
    }

    // Answering a question changes a few fields of a big file. The review log
    // line is appended at once (that is the record that must not be lost); the
    // full learning-state.json is written after DEFERRED_SAVE_MS without new
    // changes, and at most DEFERRED_SAVE_MAX_MS after the first one, so a run of
    // quick answers rewrites it once. flushSync() writes it before the app quits.
    let deferredTimer = null;
    let deferredSince = 0;
    function cancelDeferredSave() {
        if (deferredTimer) clearTimeout(deferredTimer);
        deferredTimer = null;
        deferredSince = 0;
    }
    async function saveStateSoon() {
        if (!state) return;
        // deferredSaveMs: 0 turns this off (every change written at once).
        if (!(DEFERRED_SAVE_MS > 0)) return saveState();
        await appendReviewLogLines(state);
        const now = Date.now();
        if (!deferredSince) deferredSince = now;
        if (deferredTimer) clearTimeout(deferredTimer);
        const wait = Math.max(0, Math.min(DEFERRED_SAVE_MS, deferredSince + DEFERRED_SAVE_MAX_MS - now));
        deferredTimer = setTimeout(() => {
            deferredTimer = null;
            deferredSince = 0;
            saveState().catch((error) => {
                console.warn('[unistudyMemory] saving the learning record failed, will retry on the next change:', error?.message || error);
            });
        }, wait);
        deferredTimer.unref?.();
    }

    /** Writes a waiting deferred save now. */
    async function flush() {
        if (deferredTimer) await saveState();
        else await (saveQueued || saveInFlight || Promise.resolve());
    }

    /** Writes a waiting deferred save right now, synchronously (app quit). */
    function flushSync() {
        if (!state || !deferredTimer) return false;
        cancelDeferredSave();
        const pending = takeUnwrittenLogLines(state);
        try {
            if (pending) {
                fsSync.mkdirSync(stateDir, { recursive: true });
                fsSync.appendFileSync(reviewLogFile, pending.text, 'utf8');
            }
            state.updatedAt = Date.now();
            writeJsonAtomicSync(stateFile, { ...state, reviewLog: undefined });
            return true;
        } catch (error) {
            pending?.restore();
            console.warn('[unistudyMemory] saving the learning record on quit failed:', error?.message || error);
            return false;
        }
    }

    // -------------------------------------------------------------------------
    // Backup file: export the whole record, or replace it with one from a backup.
    // -------------------------------------------------------------------------
    async function exportBackupEntries(options = {}) {
        const s = await ensureLoaded();
        await flush();
        return buildLearningBackupEntries({
            state: s,
            reviewLog: s.reviewLog,
            settings: options.settings || {},
            appVersion: options.appVersion || '',
        });
    }

    /** What a backup holds next to what is here now, for the confirm step. */
    async function inspectBackup(files) {
        const parsed = parseLearningBackup(files);
        const s = await ensureLoaded();
        return {
            backup: parsed.summary,
            exportedAt: String(parsed.manifest.exportedAt || ''),
            current: summarizeLearningState(s, s.reviewLog),
        };
    }

    /**
     * Replaces the learning record with the backup's. The current files are
     * copied to backups/before-restore-<time>.* first (kept out of the rolling
     * backups, so they are never pruned or picked up as a recovery source).
     */
    async function restoreBackup(files) {
        const parsed = parseLearningBackup(files);
        await ensureLoaded();
        cancelDeferredSave();
        await (saveQueued || saveInFlight || Promise.resolve()).catch(() => {});
        await logAppendChain.catch(() => {});
        // Whatever this session still had in memory goes into the safety copy too.
        await persistState(state).catch(() => {});

        const now = Date.now();
        const tag = new Date(now).toISOString().replace(/[-:]/g, '').replace(/\..+$/, '').replace('T', '-');
        await fs.mkdir(backupDir, { recursive: true });
        const keptAs = [];
        for (const [from, name] of [[stateFile, `before-restore-${tag}.json`], [reviewLogFile, `before-restore-${tag}.jsonl`]]) {
            try {
                await fs.copyFile(from, path.join(backupDir, name));
                keptAs.push(name);
            } catch (error) {
                if (error?.code !== 'ENOENT') throw error;
            }
        }

        const { reviewLog: _inline, ...incoming } = parsed.state;
        const s = { ...incoming };
        migrateLearningState(s);
        if (!Array.isArray(s.concepts)) s.concepts = [];
        if (!Array.isArray(s.seededCardIds)) s.seededCardIds = buildDemoSeedCards(now).map((c) => c.id);
        if (!Array.isArray(s.seededConceptIds)) s.seededConceptIds = defaultConceptNodes().map((c) => c.id);
        s.reviewLog = parsed.reviewLog;
        s.telemetryLog = Array.isArray(s.telemetryLog) ? s.telemetryLog : [];
        s.telemetryLog.push({
            id: `evt-${now}-restored`,
            ts: now,
            type: 'state.restored',
            summary: `从备份恢复了学习记录（备份时间 ${parsed.manifest.exportedAt || '未知'}）`,
            payload: { exportedAt: parsed.manifest.exportedAt || '', keptAs },
        });

        await fs.mkdir(stateDir, { recursive: true });
        await fs.writeFile(reviewLogFile, reviewLogToJsonl(s.reviewLog), 'utf8');
        persistedReviewCount = s.reviewLog.length;
        pendingReviewDeletes = [];
        s.updatedAt = now;
        await writeJsonAtomic(stateFile, { ...s, reviewLog: undefined });
        state = s;
        loadPromise = Promise.resolve(s);
        lastBackupAt = now;
        return { summary: parsed.summary, settings: parsed.settings, keptAs };
    }

    async function writeStateNow() {
        if (!state) return;
        // This write includes whatever a deferred save was waiting to write.
        cancelDeferredSave();
        const now = Date.now();
        state.updatedAt = now;
        if (now - lastBackupAt >= STATE_BACKUP_INTERVAL_MS) {
            // Back up the last good file before replacing it.
            lastBackupAt = now;
            await rotateStateBackup(stateFile, backupDir, { now }).catch(() => {});
            await rotateReviewLogBackup(reviewLogFile, backupDir, { now }).catch(() => {});
        }
        await persistState();
    }

    // In-memory parts of the writes below, so a self-test can grade several
    // answers and save the file once.
    function pushTelemetry(s, type, summary, payload = {}) {
        const entry = {
            id: `evt-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            ts: Date.now(),
            type,
            summary,
            payload,
        };
        if (!Array.isArray(s.telemetryLog)) s.telemetryLog = [];
        s.telemetryLog.push(entry);
        if (s.telemetryLog.length > 500) {
            s.telemetryLog = s.telemetryLog.slice(-500);
        }
        return entry;
    }

    async function appendTelemetry(type, summary, payload = {}) {
        const s = await ensureLoaded();
        const entry = pushTelemetry(s, type, summary, payload);
        await saveStateSoon();
        return entry;
    }

    async function recordConceptOutcome(conceptId, isCorrect, meta = {}) {
        const s = await ensureLoaded();
        const node = applyConceptOutcome(s, conceptId, isCorrect, meta);
        await saveStateSoon();
        return node;
    }

    function applyConceptOutcome(s, conceptId, isCorrect, meta = {}) {
        let node = s.concepts.find((c) => c.id === conceptId);
        if (!node) {
            node = {
                id: conceptId,
                label: meta.label || conceptId,
                subject: meta.subject || '综合',
                mastery: 0.45,
                attempts: 0,
                correct: 0,
                edges: [],
            };
            s.concepts.push(node);
        }
        if (isDemoConcept(node)) {
            delete node.demo;
            node.mastery = 0.45;
            node.attempts = 0;
            node.correct = 0;
        }
        node.attempts += 1;
        if (isCorrect) {
            node.correct += 1;
            node.mastery = Number(Math.min(0.99, node.mastery + (1 - node.mastery) * 0.28).toFixed(3));
        } else {
            node.mastery = Number(Math.max(0.12, node.mastery * 0.76).toFixed(3));
        }
        node.lastPracticedAt = Date.now();
        return node;
    }

    let cardIdSeq = 0;

    async function ensureCardForConcept(spec = {}) {
        const s = await ensureLoaded();
        const now = Date.now();
        // exactFront: several different cards can share one tagged concept, so only
        // the same question counts as the same card.
        const existing = s.cards.find((c) => c.conceptId === spec.conceptId && c.front === spec.front)
            || (spec.exactFront ? null : s.cards.find((c) => c.conceptId === spec.conceptId));
        if (existing) {
            if (spec.forceDue) {
                existing.dueAt = now;
                existing.lapses = Number(existing.lapses || 0) + 1;
                existing.state = CARD_STATES.RELEARNING;
                existing.stability = Math.max(0.6, Number(((existing.stability || 1.5) * 0.55).toFixed(2)));
                if (spec.misconceptionTag && !existing.misconceptionTags?.includes(spec.misconceptionTag)) {
                    existing.misconceptionTags = [...(existing.misconceptionTags || []), spec.misconceptionTag];
                }
                if (!spec.deferSave) await saveState();
            }
            return existing;
        }

        cardIdSeq += 1;
        const newCard = createFSRSCard({
            id: `fsrs_${spec.conceptId || 'concept'}_${now.toString(36)}_${cardIdSeq.toString(36)}`,
            conceptId: spec.conceptId || 'general_concept',
            conceptLabel: spec.conceptLabel || spec.front?.slice(0, 20) || '核心知识点',
            subject: spec.subject || '综合',
            front: spec.front || '概念回溯',
            back: spec.back || '',
            variant: spec.variant || (spec.variantPrompt ? {
                front: spec.variantPrompt,
                back: spec.variantAnswer || spec.back || '',
                transferNote: '同考点动态变式检验',
            } : null),
            sourceRef: spec.sourceRef || (spec.sourceCitation ? { docName: spec.sourceCitation } : null),
            misconceptionTags: spec.misconceptionTag ? [spec.misconceptionTag] : [],
        }, now);

        if (spec.forceDue) {
            newCard.dueAt = now;
        }
        s.cards.unshift(newCard);
        if (!spec.deferSave) await saveState();
        return newCard;
    }

    // Keeps what the student answered on a wrong attempt, for the mistake notebook.
    async function recordWrongAnswer(cardId, info = {}) {
        const s = await ensureLoaded();
        const card = s.cards.find((c) => c.id === cardId);
        if (!card) return null;
        card.lastWrongAnswer = noteWrongAnswer(card, info);
        await saveStateSoon();
        return card.lastWrongAnswer;
    }

    async function reviewCard(cardId, rating, meta = {}) {
        const s = await ensureLoaded();
        const reviewed = applyReview(s, cardId, rating, meta);
        await saveStateSoon();
        return reviewed;
    }

    // The scheduler settings with this learner's fitted weights, if a fit was
    // adopted (fsrsFitting.mjs). Kept as one object per weights array so the
    // engine's per-config scheduler cache keeps hitting.
    let fittedConfig = null;
    let fittedConfigFor = null;
    function schedulerConfig(s) {
        const stored = s?.fsrsFit?.weights;
        if (!stored) return DEFAULT_FSRS_CONFIG;
        if (fittedConfigFor !== stored) {
            const weights = sanitizeFittedWeights(stored);
            fittedConfigFor = stored;
            fittedConfig = weights ? Object.freeze({ ...DEFAULT_FSRS_CONFIG, weights: Object.freeze(weights) }) : DEFAULT_FSRS_CONFIG;
        }
        return fittedConfig;
    }

    // A fit runs in the background once enough new recall attempts are logged;
    // it yields between evaluations and saves the outcome when done.
    let fsrsFitJob = null;
    const yieldToLoop = () => new Promise((resolve) => setImmediate(resolve));
    function maybeScheduleFsrsFit(s) {
        if (fsrsFitJob || !s) return null;
        if (!shouldRunFsrsFit(s.fsrsFit, countFitReviews(s.reviewLog))) return null;
        const log = s.reviewLog.slice();
        fsrsFitJob = (async () => {
            await yieldToLoop();
            const result = await runFsrsFit(log, { previous: s.fsrsFit || null, now: Date.now(), yieldFn: yieldToLoop });
            if (state !== s) return;
            s.fsrsFit = result;
            if (result.lastResult === 'adopted') {
                pushTelemetry(s, 'fsrs.fit', `复习间隔已按 ${result.fittedReviewCount} 次复习记录调整`, {
                    stage: result.stage,
                    reviewCount: result.fittedReviewCount,
                    validation: result.validation,
                });
            }
            await saveState();
        })().catch(() => {}).finally(() => { fsrsFitJob = null; });
        return fsrsFitJob;
    }

    function applyReview(s, cardId, rating, meta = {}) {
        const idx = s.cards.findIndex((c) => c.id === cardId);
        if (idx === -1) {
            throw new Error(`FSRS card not found: ${cardId}`);
        }
        const now = Date.now();
        const confidence = normalizeConfidence(meta.confidence);
        const before = s.cards[idx];
        const scheduled = scheduleReview(before, Number(rating), now, schedulerConfig(s));
        appendReviewLog(s, buildReviewLogEntry(before, Number(rating), now, { source: meta.source, confidence }));
        maybeScheduleFsrsFit(s);
        if (confidence) {
            // Pre-answer confidence next to the outcome, for calibration views.
            const log = Array.isArray(scheduled.card.confidenceLog) ? scheduled.card.confidenceLog : [];
            scheduled.card.confidenceLog = [...log, { at: now, confidence, rating: Number(rating) }]
                .slice(-MAX_CONFIDENCE_LOG);
        }
        s.cards[idx] = scheduled.card;
        s.xp = (s.xp || 0) + (Number(rating) >= 3 ? 15 : 5);
        markStudyDay(s, now);
        applyConceptOutcome(s, scheduled.card.conceptId, Number(rating) >= 3, {
            label: scheduled.card.conceptLabel,
            subject: scheduled.card.subject,
        });
        pushTelemetry(s, 'fsrs.review', `FSRS 复习评分 ${rating} · ${scheduled.card.conceptLabel} (${scheduled.intervalLabel})`, {
            cardId: scheduled.card.id,
            conceptId: scheduled.card.conceptId,
            rating: Number(rating),
            nextIntervalDays: scheduled.nextIntervalDays,
            intervalLabel: scheduled.intervalLabel,
            stability: scheduled.card.stability,
            difficulty: scheduled.card.difficulty,
            usedVariant: Boolean(meta.usedVariant),
            ...(confidence ? { confidence } : {}),
            ...(meta.source ? { source: String(meta.source).slice(0, 40) } : {}),
        });
        return {
            ...scheduled.card,
            nextIntervalDays: scheduled.nextIntervalDays,
            intervalLabel: scheduled.intervalLabel,
        };
    }

    // Learner-initiated flashcards (selection bar, artifact flashcards, inline chat
    // recall cards): reuse ensureCardForConcept + reviewCard so they share the same
    // FSRS queue, telemetry and concept mastery as Quest-generated cards.
    async function recordStandaloneCard(params = {}) {
        const rating = Math.min(4, Math.max(1, Math.round(Number(params.rating) || 1)));
        // No source given: rating a known card is a review; a new card is only saved.
        const givenSource = normalizeReviewSource(params.source, '');
        const meta = { usedVariant: false, confidence: params.confidence, source: givenSource || 'review' };
        // The wrong option the learner picked in an inline chat card, if any.
        const misconceptionTag = String(params.misconceptionTag || '').trim();
        const subjectParam = String(params.subject || '').trim();
        // A known card id wins: the model may reword a /today question, and the
        // rating still belongs to the card it came from.
        const requestedId = String(params.cardId || '').trim();
        if (requestedId) {
            const s = await ensureLoaded();
            const known = s.cards.find((c) => c.id === requestedId);
            // The id comes from model output: if the card it names is about a
            // different concept, do not let this answer move that card.
            const claimed = normalizeConceptLabel(String(params.conceptLabel || '').slice(0, 40));
            const knownLabel = known ? normalizeConceptLabel(known.conceptLabel || '') : '';
            const conceptConflict = Boolean(known && claimed && knownLabel && !sameConceptLabel(claimed, knownLabel));
            if (conceptConflict) {
                await appendTelemetry('fsrs.card_id_mismatch', `卡号和知识点对不上，按新题记录 · ${claimed}`, {
                    cardId: requestedId, claimedConcept: claimed, cardConcept: knownLabel,
                });
            }
            if (known && !conceptConflict) {
                if (subjectParam && (!known.subject || known.subject === '综合')) known.subject = subjectParam;
                addMisconceptionTag(known, misconceptionTag);
                return reviewCard(known.id, rating, meta);
            }
        }
        const front = String(params.front || '').trim();
        if (!front) {
            throw new Error('FSRS card requires front text.');
        }
        const back = String(params.back || '').trim();
        const title = String(params.title || '').trim();
        let hash = 0;
        for (const ch of front) {
            hash = ((hash * 31) + ch.codePointAt(0)) >>> 0;
        }
        // conceptLabel is the LLM's concept tag: cards with the same tag share one
        // concept node (an existing node with that label is reused).
        const tag = String(params.conceptLabel || '').trim().slice(0, 40);
        let conceptId = String(params.conceptId || '').trim();
        if (!conceptId && tag) {
            const s = await ensureLoaded();
            const wanted = normalizeConceptLabel(tag);
            const known = (s.concepts || []).find((c) => normalizeConceptLabel(c.label) === wanted);
            conceptId = known ? known.id : conceptIdForLabel(tag);
        }
        if (!conceptId) conceptId = `adhoc_${hash.toString(36)}`;
        const card = await ensureCardForConcept({
            conceptId,
            exactFront: Boolean(tag),
            conceptLabel: tag || title || front.slice(0, 20),
            subject: subjectParam || undefined,
            front,
            back,
            sourceCitation: String(params.sourceCitation || '').trim() || undefined,
        });
        if (subjectParam && (!card.subject || card.subject === '综合')) card.subject = subjectParam;
        addMisconceptionTag(card, misconceptionTag);
        return reviewCard(card.id, rating, { ...meta, source: givenSource || 'capture' });
    }

    /**
     * Remove cards from the deck. `{ cardIds }` deletes those cards;
     * `{ demoOnly: true }` deletes every built-in demo card.
     */
    async function deleteCards(params = {}) {
        const s = await ensureLoaded();
        const ids = new Set((Array.isArray(params.cardIds) ? params.cardIds : [])
            .map((id) => String(id || '').trim())
            .filter(Boolean));
        const demoOnly = params.demoOnly === true;
        if (!ids.size && !demoOnly) return { removed: 0, removedConcepts: 0 };
        const before = s.cards.length;
        const removedIds = new Set();
        s.cards = s.cards.filter((c) => {
            const drop = ids.has(c.id) || (demoOnly && isDemoCard(c));
            if (drop) removedIds.add(c.id);
            return !drop;
        });
        const removed = before - s.cards.length;
        // The cards go; their review history stays, marked as deleted.
        if (markReviewLogDeleted(s, removedIds) > 0) {
            pendingReviewDeletes.push({ index: s.reviewLog.length, line: reviewLogDeleteLine(removedIds) });
        }
        let removedConcepts = 0;
        if (demoOnly && Array.isArray(s.concepts)) {
            const conceptsBefore = s.concepts.length;
            s.concepts = s.concepts.filter((c) => !isDemoConcept(c));
            removedConcepts = conceptsBefore - s.concepts.length;
        }
        if (removed > 0 || removedConcepts > 0) {
            await saveState();
            await appendTelemetry('fsrs.delete', `删除 ${removed} 张复习卡${removedConcepts ? `和 ${removedConcepts} 个示例知识点` : ''}`, { removed, removedConcepts, demoOnly });
        }
        return { removed, removedConcepts };
    }

    /**
     * Structured record of results that otherwise only reach the composer:
     * pretest answers, variant requests, AI-classmate corrections, and
     * "show the full solution" unlocks in guided learning.
     * Only known types and short scalar fields are kept.
     */
    async function recordLearningEvent(params = {}) {
        const type = String(params.type || '').trim();
        if (!LEARNING_EVENT_TYPES.has(type)) throw new Error(`Unknown learning event: ${type}`);
        const text = (value, max = 120) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
        const count = (value) => Math.max(0, Math.min(99, Math.round(Number(value) || 0)));
        const payload = {
            agentId: text(params.agentId, 120),
            topicId: text(params.topicId, 120),
            subject: text(params.subject, 40),
            conceptLabel: text(params.conceptLabel, 40),
        };
        let summary;
        const s = await ensureLoaded();
        if (type === 'pretest.answer') {
            payload.title = text(params.title, 80);
            payload.isCorrect = params.isCorrect === true;
            const rating = Number(params.rating);
            if ([1, 2, 3, 4].includes(rating)) payload.rating = rating;
            const confidence = normalizeConfidence(params.confidence);
            if (confidence) payload.confidence = confidence;
            summary = `前测 · ${payload.conceptLabel || payload.title || '一道题'}：${payload.isCorrect ? '答对' : '没答对'}`;
            markStudyDay(s);
        } else if (type === 'variant.requested') {
            payload.sourceCardId = text(params.sourceCardId, 120);
            payload.question = text(params.question, 120);
            const source = payload.sourceCardId ? s.cards.find((c) => c.id === payload.sourceCardId) : null;
            if (source) {
                source.variantRequests = Number(source.variantRequests || 0) + 1;
                source.lastVariantRequestAt = Date.now();
            }
            summary = `请求变式题 · ${payload.conceptLabel || payload.question || '当前题'}`;
        } else if (type === 'study.unlock') {
            // Seeing the full solution has a visible cost: the same question comes
            // back tomorrow as a card to redo without help.
            payload.question = text(params.question, 120);
            // Two long questions can share their first 120 characters; hash all of it.
            const fullQuestion = text(params.question, 2000);
            let card = null;
            if (payload.question) {
                card = await ensureCardForConcept({
                    conceptId: `unlock_${shortTextHash(fullQuestion)}`,
                    exactFront: true,
                    conceptLabel: payload.conceptLabel || payload.question.slice(0, 20),
                    subject: payload.subject || '综合',
                    front: `【自己重做】${payload.question}`,
                    back: '对照上次的完整解析，看自己能不能独立做出来。',
                });
                card.dueAt = Date.now() + DAY_MS;
                payload.cardId = card.id;
                await saveState();
            }
            summary = `看了完整解析 · ${payload.conceptLabel || payload.question || '当前题'} · 明天自己重做一遍`;
            // Reading a solution is not practice, so it does not count as a study day.
            const entry = await appendTelemetry(type, summary, payload);
            return card ? { ...(entry && typeof entry === 'object' ? entry : {}), cardId: card.id } : entry;
        } else {
            payload.foundCount = count(params.foundCount);
            payload.totalCount = count(params.totalCount);
            summary = `AI 同学纠错 · 找出 ${payload.foundCount}/${payload.totalCount} 处错误`;
            markStudyDay(s);
        }
        return appendTelemetry(type, summary, payload);
    }

    // Example cards never count; with a subject chosen, only that subject's cards
    // do (history of deleted cards has no subject left, so it counts only overall).
    function weeklyEntryFilter(allCards, filteredCards, subjectFilter) {
        const demoIds = new Set((allCards || []).filter(isDemoCard).map((c) => c.id));
        const keepIds = subjectFilter ? new Set(filteredCards.map((c) => c.id)) : null;
        return (entry) => {
            const id = String(entry.cardId || '');
            if (demoIds.has(id) || id.startsWith('seed_fsrs_')) return false;
            return keepIds ? keepIds.has(id) : true;
        };
    }

    async function getFsrsDashboard(options = {}) {
        const s = await ensureLoaded();
        const now = Date.now();
        const subjectFilter = String(options.subject || '').trim();
        const excludeDemo = options.excludeDemo === true;
        // The renderer passes the full subject-agent name while cards often carry a
        // short subject ("数学" vs "数学老师"); unsorted cards belong to every subject.
        const inSubject = (subject) => {
            if (!subjectFilter) return true;
            const value = String(subject || '').trim();
            return !value || value === '综合' || subjectMatches(value, subjectFilter);
        };
        const filteredCards = s.cards.filter((c) => (
            inSubject(c.subject)
            && !(excludeDemo && isDemoCard(c))
        ));

        const enrich = (card) => ({
            ...card,
            retrievability: card.state === CARD_STATES.NEW ? 0.5 : getCardRetrievability(card, now),
            isDue: Number(card.dueAt || 0) <= now,
            sourceCitation: formatSourceCitation(card.sourceRef),
            demo: isDemoCard(card),
            ratingPreviews: previewAllRatings(card, now, schedulerConfig(s)),
        });

        const allCards = filteredCards.map(enrich);
        const dueCards = allCards.filter((c) => c.isDue).sort((a, b) => a.dueAt - b.dueAt);
        // Example cards and concepts are for looking around, not the learner's own record.
        const concepts = computeConceptMastery(s.concepts || [], (s.cards || []).filter((c) => !isDemoCard(c)), now)
            .filter((c) => !(excludeDemo && isDemoConcept(c)));
        const stepPool = concepts.filter((c) => !isDemoConcept(c)
            && inSubject(c.subject));

        return {
            summary: summarizeDeck(filteredCards, now),
            streakDays: computeStudyStreak(s.studyDays, now),
            xp: s.xp || 0,
            dueCards,
            allCards,
            concepts,
            nextSteps: recommendNextSteps(stepPool, { limit: 3 }),
            calibration: summarizeCalibration(filteredCards),
            leechCards: findLeechCards(filteredCards, { isDemo: isDemoCard }),
            weeklyReport: buildWeeklyReport({
                reviewLog: s.reviewLog,
                cards: filteredCards,
                keepEntry: weeklyEntryFilter(s.cards, filteredCards, subjectFilter),
                // Focus rounds have no subject: they show on every subject's page.
                focusSessions: focusList(s),
                now,
            }),
            mistakeBook: buildMistakeBook({
                reviewLog: s.reviewLog,
                cards: filteredCards,
                keepEntry: weeklyEntryFilter(s.cards, filteredCards, subjectFilter),
                now,
            }),
            recentTelemetry: (s.telemetryLog || []).slice(-18).reverse(),
            lastRecovery: s.lastRecovery || null,
            fsrsFit: describeFsrsFit(s.fsrsFit, countFitReviews(s.reviewLog)),
        };
    }

    // The printable mistake notebook; main turns it into a PDF.
    async function getMistakeBookHtml(options = {}) {
        const dashboard = await getFsrsDashboard({ subject: options.subject, excludeDemo: true });
        const book = dashboard.mistakeBook;
        return {
            html: buildMistakeBookHtml(book, { generatedAt: Date.now(), richText: options.richText || null }),
            count: book.shown,
            fileName: mistakeBookFileName(new Date()),
        };
    }

    // Privacy-preserving Parent & Teacher Study Brief (no raw chat logs).
    // Strictly excludes demo cards once any real learning record exists; only falls
    // back to a clearly badged demo preview when the workspace has zero real records yet.
    async function getStudyBrief(options = {}) {
        const s = await ensureLoaded();
        const hasRealRecords = (s.cards || []).some((c) => !isDemoCard(c))
            || (s.reviewLog || []).some((e) => !String(e?.cardId || '').startsWith('seed_fsrs_'))
            || focusList(s).length > 0;
        const isDemoPreview = options.excludeDemo !== true && !hasRealRecords;
        const dashboard = await getFsrsDashboard({
            subject: options.subject,
            excludeDemo: !isDemoPreview,
        });
        const now = Date.now();
        const brief = buildStudyBriefData({
            dashboard,
            telemetryLog: s.telemetryLog || [],
            studentName: options.studentName || '',
            subject: options.subject || '',
            isDemoPreview,
            now,
        });
        return {
            brief,
            isDemoPreview,
            markdown: buildStudyBriefMarkdown(brief),
            html: buildStudyBriefHtml(brief),
            pdfFileName: studyBriefFileName(new Date(now), 'pdf'),
            mdFileName: studyBriefFileName(new Date(now), 'md'),
        };
    }

    // Import an Anki TSV / CSV / Markdown flashcard deck directly into the unified FSRS-6 queue.
    async function importFlashcardDeck(options = {}) {
        const s = await ensureLoaded();
        const parsed = parseFlashcardDeck(options.rawText || '', {
            fileName: options.fileName || '',
            defaultSubject: options.defaultSubject || '综合',
            maxCards: Number(options.maxCards || 500),
        });
        if (!parsed.cards.length) {
            return { format: parsed.format, imported: 0, skipped: parsed.skippedRows, total: 0 };
        }
        const existingFronts = new Set(
            (s.cards || [])
                .filter((c) => !isDemoCard(c))
                .map((c) => String(c.front || '').trim().toLowerCase())
                .filter(Boolean)
        );
        if (!Array.isArray(s.concepts)) s.concepts = [];
        const conceptByNorm = new Map(
            s.concepts.map((c) => [normalizeConceptLabel(c.label), c])
        );
        let imported = 0;
        let addedConcepts = 0;
        let skipped = parsed.skippedRows;
        for (const item of parsed.cards) {
            const key = item.front.toLowerCase();
            if (existingFronts.has(key)) {
                skipped += 1;
                continue;
            }
            existingFronts.add(key);
            const label = String(item.conceptLabel || item.front.slice(0, 28)).trim().slice(0, 40);
            const wanted = normalizeConceptLabel(label);
            let knownConcept = conceptByNorm.get(wanted);
            const conceptId = knownConcept ? knownConcept.id : conceptIdForLabel(label);
            const cardSubject = item.subject || options.defaultSubject || '综合';
            if (!knownConcept && addedConcepts < 40) {
                knownConcept = {
                    id: conceptId,
                    label,
                    subject: cardSubject,
                    mastery: 0.5,
                    attempts: 0,
                    correct: 0,
                    edges: [],
                };
                s.concepts.push(knownConcept);
                conceptByNorm.set(wanted, knownConcept);
                addedConcepts += 1;
            }
            const card = await ensureCardForConcept({
                conceptId,
                exactFront: true,
                deferSave: true,
                conceptLabel: label,
                subject: cardSubject,
                front: item.front,
                back: item.back,
                sourceCitation: options.fileName ? `导入卡包：${options.fileName}` : '外部导入卡包',
            });
            if (Array.isArray(item.tags) && item.tags.length > 0) {
                card.misconceptionTags = [...new Set([...(card.misconceptionTags || []), ...item.tags.slice(0, 4)])];
            }
            imported += 1;
        }
        if (imported > 0) {
            await saveState();
            await appendTelemetry('fsrs.deck_import', `导入外部闪卡包（${parsed.format}）：新增 ${imported} 张，跳过 ${skipped} 张`, {
                format: parsed.format,
                imported,
                skipped,
                fileName: options.fileName || '',
            });
        }
        const dashboard = await getFsrsDashboard();
        return {
            format: parsed.format,
            imported,
            skipped,
            total: parsed.cards.length,
            dashboard,
        };
    }

    async function rankMemories(query = '', weights = {}) {
        const s = await ensureLoaded();
        const now = Date.now();
        const conceptMap = new Map(computeConceptMastery(s.concepts || [], s.cards || [], Date.now()).map((c) => [c.id, c]));
        const cards = s.cards || [];

        // Build real TagMemo V9.1 co-occurrence graph + dsh-vcprag BM25 index over FSRS cards
        const corpusDocs = cards.map((card) => ({
            id: card.id,
            title: card.conceptLabel || '',
            front: card.front || '',
            back: card.back || '',
            content: `${card.subject || ''} ${card.variant?.front || ''} ${card.variant?.back || ''}`,
            tags: buildTagsForFsrsCard(card),
        }));
        const bm25Index = buildBm25Index(corpusDocs);
        const bm25Scores = scoreBm25(query, bm25Index);
        const idfGate = evaluateIdfContentGate(query, bm25Index);
        const tagGraph = buildTagCooccurrenceGraph(corpusDocs);
        const wave = propagateTagMemoWave(query, tagGraph);
        const emergentTags = wave.emergentTags.slice(0, 6);

        const candidates = cards.map((card, idx) => {
            const concept = conceptMap.get(card.conceptId);
            const retrievability = card.state === CARD_STATES.NEW ? 0.45 : getCardRetrievability(card, now);
            const fullText = `${card.front} ${card.back} ${card.conceptLabel || ''} ${card.subject || ''} ${card.variant?.front || ''}`;
            const lexicalFallback = computeSemanticSimilarity(query, fullText);
            const bm25Score = bm25Scores[idx] || 0;
            const semanticSim = query.trim()
                ? Math.min(1, Number((bm25Score * 0.65 + lexicalFallback * 0.35).toFixed(4)))
                : lexicalFallback;

            const staticGraphBase = concept
                ? Math.min(1, Number((0.45 + (concept.edges?.length || 0) * 0.22).toFixed(3)))
                : 0.4;
            const { waveEnergy, activatedTags } = computeItemWaveEnergy(corpusDocs[idx].tags, wave.energyField);
            const graphRel = waveEnergy > 0
                ? Math.min(1, Number((waveEnergy * 0.78 + staticGraphBase * 0.22).toFixed(4)))
                : Number((staticGraphBase * 0.45).toFixed(4));

            return {
                id: card.id,
                conceptId: card.conceptId,
                subject: card.subject,
                title: card.front,
                conceptLabel: card.conceptLabel,
                sourceCitation: formatSourceCitation(card.sourceRef),
                semanticSim,
                bm25Score,
                graphRel,
                waveEnergy,
                activatedTags: activatedTags.slice(0, 4),
                idfGatePassed: idfGate.passed,
                emergentTags,
                retrievability,
                errorWeight: Math.min(1, Number((((card.lapses || 0) * 0.3) + (1 - (concept?.mastery ?? 0.5)) * 0.65).toFixed(3))),
            };
        });
        return rankCognitiveMemories(candidates, {
            alpha: weights.alpha ?? 0.45,
            beta: weights.beta ?? 0.20,
            gamma: weights.gamma ?? 0.20,
            delta: weights.delta ?? 0.15,
            nowMs: now,
        });
    }

    // 1) Register REAL DeepSeek Harness SessionProjectionDefinition!
    const telemetryViewSchema = zod.object({
        turnCount: zod.number().int().nonnegative(),
        toolCallCount: zod.number().int().nonnegative(),
        kbLookupCount: zod.number().int().nonnegative(),
        dailyNoteWrites: zod.number().int().nonnegative(),
        fsrsToolOps: zod.number().int().nonnegative(),
        labTelemetryOps: zod.number().int().nonnegative(),
        vcpMemoOps: zod.number().int().nonnegative(),
        vcpBridgeOps: zod.number().int().nonnegative(),
        lastEventType: zod.string(),
    });

    ctx.sessionProjections.register({
        key: 'unistudyTelemetry',
        stateVersion: 1,
        schema: telemetryViewSchema,
        stateSchema: telemetryViewSchema,
        init: () => ({
            turnCount: 0,
            toolCallCount: 0,
            kbLookupCount: 0,
            dailyNoteWrites: 0,
            fsrsToolOps: 0,
            labTelemetryOps: 0,
            vcpMemoOps: 0,
            vcpBridgeOps: 0,
            lastEventType: 'session/init',
        }),
        apply: (prev, event) => {
            if (!event || !event.type) return prev;
            if (event.type === 'turn/end') {
                return { ...prev, turnCount: prev.turnCount + 1, lastEventType: event.type };
            }
            if (event.type === 'tool/call') {
                const name = String(event.data?.name || event.data?.call?.name || '');
                return {
                    ...prev,
                    toolCallCount: prev.toolCallCount + 1,
                    kbLookupCount: prev.kbLookupCount + (name === 'unistudy_kb_search' ? 1 : 0),
                    dailyNoteWrites: prev.dailyNoteWrites + (name === 'unistudy_daily_note' ? 1 : 0),
                    fsrsToolOps: prev.fsrsToolOps + (name === 'unistudy_fsrs_schedule' ? 1 : 0),
                    labTelemetryOps: prev.labTelemetryOps + (name === 'unistudy_record_lab_telemetry' ? 1 : 0),
                    vcpMemoOps: (prev.vcpMemoOps || 0) + (name.startsWith('vcp_memo_') ? 1 : 0),
                    vcpBridgeOps: (prev.vcpBridgeOps || 0) + (name.startsWith('vcp_toolbox_') ? 1 : 0),
                    lastEventType: `${event.type}:${name || 'tool'}`,
                };
            }
            return prev;
        },
        view: (s) => s,
        wire: {
            viewSchema: telemetryViewSchema,
            view: (s) => s,
        },
    });

    // 2) Native `unistudy_daily_note` tool wired to unified StudyLogs + Bi-Temporal lifecycle
    ctx.tools.register(defineTool({
        name: 'unistudy_daily_note',
        description: '向 UniStudy 统一认知记忆底座写入、更新学习日记（支持 [@概念] / [@!核心概念] 锚点），或将已掌握的历史易错点标记为已攻克 (resolve) / 替代旧认知 (supersede)。',
        parameters: {
            operation: { type: 'string', enum: ['create', 'update', 'resolve', 'supersede'], description: 'create 新建、update 更新、resolve 标记易错点已攻克、supersede 替代旧认知，默认 create' },
            subject: { type: 'string', required: true, description: '学科名称，例如 数学、语文、英语，跨学科可填 公共' },
            title: { type: 'string', required: true, description: '简短笔记标题或易错点关键词' },
            content: { type: 'string', required: true, description: '记录的学习进展、关键错因、[@!核心概念]锚点或掌握依据' },
            kind: { type: 'string', enum: ['episode', 'misconception', 'concept', 'insight', 'preference'], description: '可选记忆类型（自动推断或显式指定）' },
            tags: { type: 'array', items: { type: 'string' }, description: '可选语义标签链' },
            entryId: { type: 'string', description: 'resolve / supersede 时可选目标记忆 ID' },
        },
        output: {
            schema: {
                type: 'object',
                properties: {
                    saved: { type: 'boolean', required: true },
                    entryId: { type: 'string' },
                    message: { type: 'string', required: true },
                },
                additionalProperties: true,
            },
            render: (_args, value) => [{ type: 'text', text: value.message }],
        },
        async execute(args) {
            const activeCtx = typeof getActiveTopicContext === 'function' ? getActiveTopicContext() : {};
            if (activeCtx?.privacyMode === true) {
                return {
                    saved: false,
                    entryId: '',
                    privacyBlocked: true,
                    message: '无痕模式已开启，本轮暂停写入或修改学习日记记忆。',
                };
            }
            const validOps = new Set(['create', 'update', 'resolve', 'supersede']);
            const op = validOps.has(args.operation) ? args.operation : 'create';
            const now = new Date();
            const dateKey = now.toISOString().slice(0, 10);
            const timePrefix = `[${now.toTimeString().slice(0, 5)}]`;
            const rawContent = String(args.content || '').trim();
            const formattedContent = rawContent.startsWith('[')
                ? rawContent
                : `${timePrefix} ${args.title ? `${args.title}\n` : ''}${rawContent}`;
            const tagStr = Array.isArray(args.tags) ? args.tags.join(', ') : '';

            let entryId = '';
            let runtimeMsg = '';
            if (studyServices?.studyToolRuntime?.executeToolRequest) {
                const res = await studyServices.studyToolRuntime.executeToolRequest({
                    toolName: 'DailyNote',
                    command: op,
                    args: {
                        subject: args.subject,
                        Date: dateKey,
                        Content: formattedContent,
                        Tag: tagStr,
                        kind: args.kind || '',
                        entryId: args.entryId || '',
                        target: args.title || rawContent,
                        replace: rawContent,
                        evidence: rawContent,
                    },
                    parameters: {
                        tool_name: 'DailyNote',
                        command: op,
                        subject: args.subject,
                        title: args.title,
                        content: args.content,
                    },
                }, {
                    agentId: activeCtx?.agentId || 'default',
                    topicId: activeCtx?.topicId || 'default',
                    topicName: args.title || '',
                    agentName: args.subject,
                    dateKey,
                    currentDate: dateKey,
                });
                entryId = String(res?.entry?.id || res?.entryId || res?.id || '');
                runtimeMsg = String(res?.message || '');
            }
            await appendTelemetry('memory.daily_note', `AI 主动记忆(${op})：${args.title}`, {
                subject: args.subject,
                title: args.title,
                operation: op,
                entryId,
            });
            return {
                saved: true,
                entryId,
                message: runtimeMsg || `已执行 AI 主动记忆 (${op})：《${args.title}》（学科：${args.subject}）`,
            };
        },
    }));

    // 2b) Native `study_topic_memo` tool (VCPChat TopicMemo 4-stage progressive recall)
    ctx.tools.register(defineTool({
        name: 'study_topic_memo',
        description: '无向量四阶渐进式翻阅历史学习话题对话：先 list 查看话题列表，再 outline 看轻量楼层大纲，search 精准搜索楼层，最后 slice 切片精读原对话，避免把无关历史塞爆上下文。',
        parameters: {
            action: { type: 'string', enum: ['list', 'outline', 'search', 'slice'], required: true, description: '渐进动作：list / outline / search / slice' },
            agentId: { type: 'string', description: '可选学科/导师 ID，默认当前学科' },
            topicId: { type: 'string', description: 'outline / search / slice 时必需的目标话题 ID' },
            query: { type: 'string', description: 'list 过滤词或 search 关键词/正则' },
            startSeq: { type: 'integer', description: '起始楼层号（从 1 开始）' },
            endSeq: { type: 'integer', description: '结束楼层号' },
            tail: { type: 'integer', description: 'slice 默认读取尾部楼层数（默认 12）' },
        },
        output: {
            schema: { type: 'object', additionalProperties: true },
            render: (_args, value) => [{ type: 'text', text: value.summaryText || JSON.stringify(value).slice(0, 1200) }],
        },
        isConcurrencySafe: () => true,
        async execute(args) {
            const activeCtx = typeof getActiveTopicContext === 'function' ? getActiveTopicContext() : {};
            if (activeCtx?.privacyMode === true) {
                return { ok: false, privacyBlocked: true, summaryText: '无痕模式已开启，已暂停翻阅历史学习话题。' };
            }
            const reader = studyServices?.topicMemoReader;
            if (!reader) {
                return { ok: false, summaryText: '历史话题点读器尚未就绪。' };
            }
            const agentId = args.agentId || activeCtx?.agentId || '';
            const topicId = args.topicId || activeCtx?.topicId || '';

            if (args.action === 'list') {
                const res = await reader.listTopics({ agentId, query: args.query, limit: 15 });
                const lines = res.topics.map((t, idx) => `${idx + 1}. [${t.agentName}] ${t.topicName} (topicId=${t.topicId}, 共${t.messageCount}楼) — ${t.preview}`);
                return { ...res, ok: true, summaryText: lines.length > 0 ? `共找到 ${res.total} 个话题：\n${lines.join('\n')}` : '暂无匹配的历史学习话题。' };
            }
            if (args.action === 'outline') {
                const res = await reader.outlineTopic({ agentId, topicId, startSeq: args.startSeq, endSeq: args.endSeq, limit: 30 });
                const lines = res.outline.map((f) => `#${f.seq} [${f.role}] (${f.chars}字): ${f.firstLine}`);
                return { ...res, ok: true, summaryText: lines.length > 0 ? `话题 ${topicId} 楼层大纲（总 ${res.totalFloors} 楼）：\n${lines.join('\n')}` : '该话题暂无可见对话楼层。' };
            }
            if (args.action === 'search') {
                const res = await reader.searchTopic({ agentId, topicId, query: args.query, maxResults: 10 });
                const lines = res.matches.map((m) => `#${m.seq} [${m.role}]: ${m.snippet}`);
                return { ...res, ok: true, summaryText: lines.length > 0 ? `在话题 ${topicId} 中找到 ${lines.length} 处匹配：\n${lines.join('\n')}` : '该话题中未检索到匹配内容。' };
            }
            const res = await reader.getTopicSlice({ agentId, topicId, startSeq: args.startSeq, endSeq: args.endSeq, tail: args.tail || 12 });
            const lines = res.messages.map((m) => `#${m.seq} [${m.role}]: ${m.content}`);
            return { ...res, ok: true, summaryText: lines.length > 0 ? `话题 ${topicId} 第 ${res.range[0]}-${res.range[1]} 楼切片：\n${lines.join('\n\n')}` : '未读取到对应楼层切片。' };
        },
    }));

    // 2c) Native `study_profile_patch` tool (OneRingMemo + Letta CoreLearnerProfile incremental updater)
    ctx.tools.register(defineTool({
        name: 'study_profile_patch',
        description: '增量更新常驻「学习者核心画像」（互动规则、学习风格、学习目标、活跃易错点、或将已攻克易错点晋升为里程碑），自动遵守用户手动锁定的条目。',
        parameters: {
            scope: { type: 'string', enum: ['global', 'subject'], description: 'global 跨学科偏好 或 subject 当前学科画像，默认 subject' },
            section: { type: 'string', enum: ['interactionRules', 'learningStyle', 'currentGoals', 'activeWeaknesses', 'conqueredMilestones'], description: '目标分区' },
            op: { type: 'string', enum: ['add', 'promote_milestone', 'remove'], description: '操作类型：add 新增、promote_milestone 将薄弱点晋升为已攻克里程碑、remove 移除' },
            text: { type: 'string', required: true, description: '简明画像条目正文' },
            evidence: { type: 'string', description: '可选依据（晋升里程碑时填写掌握证据）' },
        },
        output: {
            schema: { type: 'object', additionalProperties: true },
            render: (_args, value) => [{ type: 'text', text: value.message }],
        },
        async execute(args) {
            const activeCtx = typeof getActiveTopicContext === 'function' ? getActiveTopicContext() : {};
            if (activeCtx?.privacyMode === true) {
                return { applied: false, privacyBlocked: true, message: '无痕模式已开启，已暂停更新学生学情档案。' };
            }
            const store = studyServices?.learnerProfileStore;
            if (!store) {
                return { applied: false, message: '学习者核心画像存储尚未就绪。' };
            }
            const res = await store.patchProfile({
                scope: args.scope || (activeCtx?.agentId ? 'subject' : 'global'),
                agentId: activeCtx?.agentId || '',
                agentName: activeCtx?.agentName || '',
                section: args.section || 'activeWeaknesses',
                op: args.op || 'add',
                text: args.text,
                evidence: args.evidence || '',
                source: 'ai',
            });
            return {
                ...res,
                message: res.blockedByLock
                    ? `无法修改：该画像条目已被学生手动锁定（${res.reason}）。`
                    : (res.applied ? `已增量更新学习者核心画像（${args.op || 'add'}）：${args.text}` : `未应用更新：${res.reason || '参数不完整'}`),
            };
        },
    }));

    // 3) Native `unistudy_fsrs_schedule` tool
    ctx.tools.register(defineTool({
        name: 'unistudy_fsrs_schedule',
        description: '查询当前 FSRS-6 待复习记忆卡片，或将学生刚暴露的薄弱知识点加入间隔重复复习队列。',
        parameters: {
            action: { type: 'string', enum: ['summary', 'enqueue'], required: true, description: 'summary 查询队列，enqueue 新增复习卡' },
            conceptId: { type: 'string', description: 'enqueue 时的知识点 ID' },
            subject: { type: 'string', description: '学科名' },
            front: { type: 'string', description: '卡片正面提问' },
            back: { type: 'string', description: '卡片背面核心解析' },
        },
        output: {
            schema: {
                type: 'object',
                properties: {
                    ok: { type: 'boolean', required: true },
                    summaryText: { type: 'string', required: true },
                },
                additionalProperties: true,
            },
            render: (_args, value) => [{ type: 'text', text: value.summaryText }],
        },
        async execute(args) {
            if (args.action === 'enqueue' && args.front) {
                const card = await ensureCardForConcept({
                    conceptId: args.conceptId || `concept_${Date.now().toString(36)}`,
                    subject: args.subject || '综合',
                    front: args.front,
                    back: args.back || '请结合课本来源复习该核心概念。',
                    forceDue: true,
                });
                return {
                    ok: true,
                    cardId: card.id,
                    summaryText: `已将「${card.front}」加入 FSRS-6 复习队列（下次复习：立即）。`,
                };
            }
            const dashboard = await getFsrsDashboard({ subject: args.subject });
            return {
                ok: true,
                dueCount: dashboard.summary.dueCount,
                avgRetrievability: dashboard.summary.avgRetrievability,
                nextSteps: dashboard.nextSteps,
                summaryText: [
                    `当前 FSRS-6 队列：共 ${dashboard.summary.totalCards} 张卡片，到期需复习 ${dashboard.summary.dueCount} 张，平均记忆保持率 ${Math.round(dashboard.summary.avgRetrievability * 100)}%。`,
                    formatNextStepsLine(dashboard.nextSteps),
                ].filter(Boolean).join('\n'),
            };
        },
    }));

    // ---- Closed-book self-test (/exam) ----------------------------------------
    // The paper with its answers stays here; the renderer only sees the
    // questions until the paper is handed in. Grading writes each question's
    // own card once, and the whole result is saved in one write.

    const MAX_SELF_TESTS_KEPT = 50;
    // Answers that arrive this long after the deadline are not accepted.
    const SELF_TEST_GRACE_MS = 15 * 1000;
    const MAX_FOCUS_SESSIONS_KEPT = 100;

    function selfTestList(s) {
        if (!Array.isArray(s.selfTests)) s.selfTests = [];
        return s.selfTests;
    }

    function focusList(s) {
        if (!Array.isArray(s.focusSessions)) s.focusSessions = [];
        return s.focusSessions;
    }

    function findPaper(s, examId) {
        const id = String(examId || '');
        return id ? selfTestList(s).find((p) => p.id === id) || null : null;
    }

    function subjectFilterFor(subject) {
        const filter = String(subject || '').trim();
        return (value) => {
            if (!filter) return true;
            const v = String(value || '').trim();
            return !v || v === '综合' || subjectMatches(v, filter);
        };
    }

    // Saves once; on failure the result stays in memory and goes out with the next save.
    async function saveOrDefer() {
        try {
            await saveState();
            return false;
        } catch (error) {
            console.warn('[unistudyMemory] saving the self-test result failed, keeping it in memory:', error?.message || error);
            return true;
        }
    }

    // A recall answer left unchecked counts as wrong once the next paper starts.
    function finalizeUncheckedItems(s) {
        for (const paper of selfTestList(s)) {
            if (paper.status !== 'submitted' || !paper.result) continue;
            for (const row of paper.result.items) {
                if (row.status !== 'unsure' || row.applied) continue;
                row.status = 'wrong';
                row.selfChecked = false;
                applySelfTestRow(s, paper, row);
            }
            recountResult(paper.result);
        }
    }

    // A card gets at most one self-test grade per day, so re-testing the same
    // few cards does not stretch their intervals again and again.
    function gradedTodayBySelfTest(s, cardId, now = Date.now()) {
        if (!cardId) return false;
        const today = localStudyDayKey(now);
        return selfTestList(s).some((p) => p.status === 'submitted' && p.result
            && p.result.items.some((r) => r.cardId === cardId && Number.isInteger(r.rating)
                && localStudyDayKey(r.gradedAt || p.submittedAt) === today));
    }

    function applySelfTestRow(s, paper, row) {
        if (row.applied) return;
        if (row.status === 'blank') {
            // Not answered: marked as such, no review is written.
            row.applied = true;
            return;
        }
        if (gradedTodayBySelfTest(s, row.cardId)) {
            row.applied = true;
            row.gradeSkipped = 'graded-today';
            return;
        }
        const correct = row.status === 'correct';
        const rating = ratingFor(correct, row.confidence);
        let cardId = row.cardId;
        if (!s.cards.some((c) => c.id === cardId)) {
            if (correct) {
                row.applied = true;
                return;
            }
            // The card was deleted during the test: a wrong answer still comes back tomorrow.
            const conceptId = row.conceptId || `selftest_${shortTextHash(row.prompt)}`;
            const existing = s.cards.find((c) => c.conceptId === conceptId && c.front === row.prompt);
            const card = existing || createFSRSCard({
                id: `fsrs_${conceptId}_${Date.now().toString(36)}`,
                conceptId,
                conceptLabel: row.conceptLabel || row.prompt.slice(0, 20),
                subject: row.subject || paper.subject || '综合',
                front: row.prompt,
                back: row.answer,
            }, Date.now());
            if (!existing) s.cards.unshift(card);
            cardId = card.id;
            row.cardId = cardId;
        }
        applyReview(s, cardId, rating, { confidence: row.confidence, source: 'selftest' });
        if (row.status === 'wrong') {
            const card = s.cards.find((c) => c.id === cardId);
            if (card) card.lastWrongAnswer = noteWrongAnswer(card, { text: describeSelfTestAnswer(row), source: 'selftest' });
        }
        row.rating = rating;
        row.gradedAt = Date.now();
        row.applied = true;
    }

    function recountResult(result) {
        const rows = result.items;
        result.correctCount = rows.filter((r) => r.status === 'correct').length;
        result.wrongCount = rows.filter((r) => r.status === 'wrong').length;
        result.unsureCount = rows.filter((r) => r.status === 'unsure').length;
        result.blankCount = rows.filter((r) => r.status === 'blank').length;
        result.total = rows.length;
        return result;
    }

    function cleanAnswers(paper, answers) {
        const out = {};
        const warnings = [];
        const itemIds = new Set(paper.items.map((i) => i.itemId));
        for (const [itemId, raw] of Object.entries(answers && typeof answers === 'object' ? answers : {})) {
            if (!itemIds.has(itemId)) {
                warnings.push(itemId);
                continue;
            }
            const value = raw && typeof raw === 'object' ? raw : {};
            const entry = {};
            if (Number.isInteger(Number(value.selectedIndex)) && value.selectedIndex !== null && value.selectedIndex !== '') {
                entry.selectedIndex = Number(value.selectedIndex);
            }
            if (value.text !== undefined) entry.text = String(value.text ?? '').slice(0, 500);
            const confidence = normalizeConfidence(value.confidence);
            if (confidence) entry.confidence = confidence;
            out[itemId] = entry;
        }
        return { answers: out, warnings };
    }

    function publicPaper(paper) {
        const view = stripPaperForRenderer(paper);
        if (paper.status === 'submitted' && paper.result) view.result = paper.result;
        return view;
    }

    async function gradePaper(s, paper, { reason = 'submit' } = {}) {
        const now = Date.now();
        const rows = paper.items.map((item) => {
            const response = paper.answers?.[item.itemId] || {};
            const blank = item.type === 'choice'
                ? !Number.isInteger(response.selectedIndex)
                : !String(response.text || '').trim();
            const status = blank ? 'blank' : gradeAnswer(item, response);
            return {
                itemId: item.itemId,
                cardId: item.cardId,
                conceptId: item.conceptId,
                conceptLabel: item.conceptLabel,
                subject: item.subject,
                prompt: item.prompt,
                answer: item.answer,
                type: item.type,
                ...(item.type === 'choice' ? { options: item.options, correctIndex: item.correctIndex } : {}),
                response,
                confidence: normalizeConfidence(response.confidence),
                blank,
                status,
                applied: false,
            };
        });
        const result = recountResult({ items: rows, submittedAt: now, reason });
        for (const row of rows) {
            if (row.status !== 'unsure') applySelfTestRow(s, paper, row);
        }
        paper.status = 'submitted';
        paper.submittedAt = now;
        paper.result = result;
        // A paper with nothing answered (walked away, or the app was closed) is not a study day.
        if (result.blankCount < result.total) markStudyDay(s, now);
        pushTelemetry(s, 'exam.finished', `闭卷自测 · ${result.correctCount}/${result.total} 题答对`, {
            examId: paper.id,
            subject: paper.subject || '',
            scope: paper.scope || '',
            total: result.total,
            correct: result.correctCount,
            unsure: result.unsureCount,
            blank: result.blankCount,
            reason,
        });
        return result;
    }

    // Only a paper marked untimed never runs out. A timed paper that lost its
    // endsAt ends `minutes` after it was made; with neither it counts as over,
    // so it cannot stay active forever and block the next test.
    function paperEndsAt(paper) {
        if (paper?.endsAt !== null && paper?.endsAt !== undefined && Number.isFinite(Number(paper.endsAt))) return Number(paper.endsAt);
        const start = Number(paper?.createdAt);
        const minutes = Number(paper?.minutes);
        return Number.isFinite(start) && minutes > 0 ? start + minutes * 60 * 1000 : -Infinity;
    }

    function isPaperOverdue(paper, now = Date.now(), grace = SELF_TEST_GRACE_MS) {
        if (paper?.untimed === true) return false;
        const endsAt = paperEndsAt(paper);
        return now > endsAt + grace || (grace === 0 && endsAt <= now);
    }

    // An active paper whose time is up is handed in with the answers saved so far.
    async function settleExpiredPaper(s, now = Date.now()) {
        const active = selfTestList(s).find((p) => p.status === 'active');
        if (!active || !isPaperOverdue(active, now, 0)) return null;
        await gradePaper(s, active, { reason: 'timeout' });
        const saveDeferred = await saveOrDefer();
        return { paper: publicPaper(active), saveDeferred };
    }

    async function createSelfTest(params = {}) {
        const s = await ensureLoaded();
        const now = Date.now();
        const expired = await settleExpiredPaper(s, now);
        const active = selfTestList(s).find((p) => p.status === 'active');
        if (active) return { resumed: true, paper: publicPaper(active) };

        finalizeUncheckedItems(s);
        const today = localStudyDayKey(now);
        const avoidCardIds = selfTestList(s)
            .filter((p) => localStudyDayKey(p.createdAt) === today)
            .flatMap((p) => p.items.map((i) => i.cardId));
        const subject = String(params.subject || '').trim().slice(0, 60);
        const built = buildSelfTestPaper(s.cards, {
            id: `exam_${now.toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
            now,
            subject,
            inSubject: params.allSubjects ? () => true : subjectFilterFor(subject),
            scope: String(params.scope || '').slice(0, 40),
            count: params.count,
            minutes: params.minutes,
            untimed: params.untimed === true,
            excludeDemo: true,
            avoidCardIds,
        });
        if (built.isEmpty) return { ...built, ...(expired ? { expired } : {}) };
        const paper = { ...built, subject, status: 'active', answers: {} };
        selfTestList(s).push(paper);
        if (s.selfTests.length > MAX_SELF_TESTS_KEPT) s.selfTests = s.selfTests.slice(-MAX_SELF_TESTS_KEPT);
        pushTelemetry(s, 'exam.started', `开始闭卷自测 · ${paper.items.length} 题 · ${paper.untimed ? '不计时' : `${paper.minutes} 分钟`}`, {
            examId: paper.id,
            subject,
            scope: paper.scope,
            total: paper.items.length,
            minutes: paper.minutes,
            untimed: paper.untimed === true,
        });
        await saveState();
        return { resumed: false, paper: publicPaper(paper), ...(expired ? { expired } : {}) };
    }

    async function getActiveSelfTest() {
        const s = await ensureLoaded();
        const expired = await settleExpiredPaper(s);
        if (expired) return { paper: null, expired };
        const active = selfTestList(s).find((p) => p.status === 'active');
        return { paper: active ? publicPaper(active) : null };
    }

    async function saveSelfTest(params = {}) {
        const s = await ensureLoaded();
        const paper = findPaper(s, params.examId);
        if (!paper) throw new Error('没有找到这份自测。');
        if (paper.status !== 'active') return { saved: false, status: paper.status };
        if (isPaperOverdue(paper, Date.now())) {
            // Time is up: the paper is handed in with what was saved before the deadline.
            await gradePaper(s, paper, { reason: 'timeout' });
            const saveDeferred = await saveOrDefer();
            return { saved: false, status: paper.status, paper: publicPaper(paper), saveDeferred };
        }
        const { answers, warnings } = cleanAnswers(paper, params.answers);
        paper.answers = { ...(paper.answers || {}), ...answers };
        paper.savedAt = Date.now();
        await saveState();
        return { saved: true, warnings };
    }

    async function submitSelfTest(params = {}) {
        const s = await ensureLoaded();
        const paper = findPaper(s, params.examId);
        if (!paper) throw new Error('没有找到这份自测。');
        if (paper.status === 'submitted') return { alreadySubmitted: true, paper: publicPaper(paper), saveDeferred: false };
        if (paper.status === 'abandoned') return { abandoned: true, paper: publicPaper(paper) };
        const late = isPaperOverdue(paper, Date.now());
        const { answers, warnings } = late ? { answers: {}, warnings: [] } : cleanAnswers(paper, params.answers);
        paper.answers = { ...(paper.answers || {}), ...answers };
        if (warnings.length) {
            pushTelemetry(s, 'exam.warning', '交卷时收到不属于这份卷子的题目，已忽略', { examId: paper.id, itemIds: warnings.slice(0, 20) });
        }
        await gradePaper(s, paper, { reason: late || params.reason === 'timeout' ? 'timeout' : 'submit' });
        const saveDeferred = await saveOrDefer();
        return { alreadySubmitted: false, paper: publicPaper(paper), warnings, saveDeferred, ...(late ? { late: true } : {}) };
    }

    // The student marks an unchecked recall answer right or wrong; each question once.
    async function overrideSelfTest(params = {}) {
        const s = await ensureLoaded();
        const paper = findPaper(s, params.examId);
        if (!paper || paper.status !== 'submitted' || !paper.result) throw new Error('这份自测还没有交卷。');
        const row = paper.result.items.find((r) => r.itemId === params.itemId);
        if (!row) throw new Error('这道题不在这份卷子里。');
        if (row.applied) return { changed: false, paper: publicPaper(paper) };
        row.status = params.correct === true ? 'correct' : 'wrong';
        row.selfChecked = true;
        applySelfTestRow(s, paper, row);
        recountResult(paper.result);
        const saveDeferred = await saveOrDefer();
        return { changed: true, paper: publicPaper(paper), saveDeferred };
    }

    async function abandonSelfTest(params = {}) {
        const s = await ensureLoaded();
        const paper = findPaper(s, params.examId);
        if (!paper) throw new Error('没有找到这份自测。');
        if (paper.status !== 'active') return { abandoned: false, status: paper.status };
        paper.status = 'abandoned';
        paper.abandonedAt = Date.now();
        // Leaving a test is not graded and writes no review.
        pushTelemetry(s, 'exam.abandoned', '中途退出闭卷自测，不计分', { examId: paper.id });
        await saveState();
        return { abandoned: true };
    }

    async function listSelfTests(params = {}) {
        const s = await ensureLoaded();
        const limit = Math.max(1, Math.min(20, Number(params.limit) || 10));
        return {
            items: selfTestList(s).slice(-limit).reverse().map((p) => ({
                id: p.id,
                createdAt: p.createdAt,
                status: p.status,
                subject: p.subject || '',
                scope: p.scope || '',
                total: p.items.length,
                correct: p.result?.correctCount ?? null,
            })),
        };
    }

    // ---- Focus session (/focus) -------------------------------------------------

    function publicFocus(session) {
        if (!session) return null;
        const { id, startedAt, plannedMinutes, goal, endsAt, status, pausedAt, remainingMs, endedAt, result } = session;
        return { id, startedAt, plannedMinutes, goal, endsAt, status, pausedAt, remainingMs, endedAt, result: result || null };
    }

    // Questions answered during the focus, from the learner's own events.
    function countFocusQuestions(s, from, to) {
        let questions = 0;
        let correct = 0;
        for (const event of s.telemetryLog || []) {
            const ts = Number(event?.ts);
            if (!(ts >= from && ts <= to)) continue;
            if (event.type === 'fsrs.review') {
                questions += 1;
                if (Number(event.payload?.rating) >= 3) correct += 1;
            } else if (event.type === 'pretest.answer' || event.type === 'quest.answer') {
                questions += 1;
                if (event.payload?.isCorrect === true) correct += 1;
            }
        }
        return { questions, correct };
    }

    function cleanFocusNote(value) {
        return String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, 80);
    }

    function finishFocus(s, session, { reason = 'done', selfRating = '', note = '', now = Date.now() } = {}) {
        const endAt = reason === 'timeout' ? Math.min(now, Number(session.endsAt) || now) : now;
        const minutes = focusedMinutes(session, endAt);
        const { questions, correct } = countFocusQuestions(s, Number(session.startedAt), endAt);
        session.status = 'finished';
        session.endedAt = endAt;
        session.result = {
            minutes,
            questions,
            correct,
            accuracy: questions ? Math.round((correct / questions) * 100) : null,
            reason,
            selfRating: ['done', 'partial', 'none'].includes(selfRating) ? selfRating : '',
            note: cleanFocusNote(note),
            studyDay: focusCountsAsStudyDay(minutes),
        };
        // A focus that crosses midnight counts for the day it started.
        if (session.result.studyDay) markStudyDay(s, Number(session.startedAt));
        pushTelemetry(s, 'focus.finished', `专注 ${minutes} 分钟${session.goal ? ` · ${session.goal}` : ''}`, {
            focusId: session.id,
            minutes,
            plannedMinutes: session.plannedMinutes,
            goal: session.goal,
            questions,
            correct,
            reason,
        });
        return session.result;
    }

    function settleOverdueFocus(s, now = Date.now()) {
        const session = focusList(s).find((f) => f.status === 'running');
        if (!session || Number(session.endsAt) > now) return null;
        finishFocus(s, session, { reason: 'timeout', now });
        return session;
    }

    async function startFocus(params = {}) {
        const s = await ensureLoaded();
        const now = Date.now();
        settleOverdueFocus(s, now);
        const current = focusList(s).find((f) => f.status === 'running' || f.status === 'paused');
        if (current && params.restart !== true) {
            await saveState();
            return { conflict: true, session: publicFocus(current) };
        }
        if (current) {
            current.status = 'replaced';
            current.endedAt = now;
        }
        const plannedMinutes = clampFocusMinutes(params.minutes);
        const session = {
            id: `focus_${now.toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
            startedAt: now,
            plannedMinutes,
            goal: String(params.goal || '').replace(/\s+/g, ' ').trim().slice(0, 60),
            endsAt: now + plannedMinutes * 60 * 1000,
            status: 'running',
            pausedMs: 0,
            pausedAt: null,
            summarySeen: false,
        };
        focusList(s).push(session);
        if (s.focusSessions.length > MAX_FOCUS_SESSIONS_KEPT) s.focusSessions = s.focusSessions.slice(-MAX_FOCUS_SESSIONS_KEPT);
        await saveState();
        return { conflict: false, session: publicFocus(session) };
    }

    async function updateFocus(params = {}) {
        const s = await ensureLoaded();
        const session = focusList(s).find((f) => f.id === params.focusId);
        if (!session) throw new Error('没有找到这次专注。');
        if (session.status !== 'running' && session.status !== 'paused') return { session: publicFocus(session) };
        const now = Date.now();
        if (params.status === 'paused' && session.status === 'running') {
            session.status = 'paused';
            session.pausedAt = now;
            session.remainingMs = Math.max(0, Number(session.endsAt) - now);
        } else if (params.status === 'running' && session.status === 'paused') {
            session.pausedMs = Number(session.pausedMs || 0) + Math.max(0, now - Number(session.pausedAt || now));
            session.endsAt = now + Math.max(0, Number(session.remainingMs || 0));
            session.status = 'running';
            session.pausedAt = null;
        }
        await saveState();
        return { session: publicFocus(session) };
    }

    async function endFocus(params = {}) {
        const s = await ensureLoaded();
        const session = focusList(s).find((f) => f.id === params.focusId);
        if (!session) throw new Error('没有找到这次专注。');
        if (session.status === 'finished') {
            // Rating after the fact only fills in the self-rating.
            let changed = false;
            if (params.selfRating && session.result && !session.result.selfRating) {
                session.result.selfRating = ['done', 'partial', 'none'].includes(params.selfRating) ? params.selfRating : '';
                changed = true;
            }
            // The one-line note can be written or rewritten after the round.
            if (typeof params.note === 'string' && session.result) {
                session.result.note = cleanFocusNote(params.note);
                changed = true;
            }
            if (changed) await saveState();
            session.summarySeen = true;
            return { alreadyEnded: true, session: publicFocus(session) };
        }
        if (session.status === 'replaced') return { alreadyEnded: true, session: publicFocus(session) };
        const reason = params.reason === 'timeout' ? 'timeout' : (params.reason === 'reset' ? 'reset' : 'done');
        finishFocus(s, session, { reason, selfRating: params.selfRating, note: params.note });
        session.summarySeen = true;
        await saveState();
        return { alreadyEnded: false, session: publicFocus(session) };
    }

    // The running focus, or the summary of one that ended while the app was closed (shown once).
    async function getActiveFocus() {
        const s = await ensureLoaded();
        const overdue = settleOverdueFocus(s);
        const current = focusList(s).find((f) => f.status === 'running' || f.status === 'paused');
        const unseen = focusList(s).find((f) => f.status === 'finished' && f.summarySeen === false);
        if (unseen) unseen.summarySeen = true;
        if (overdue || unseen) await saveState();
        return { session: publicFocus(current), pendingSummary: publicFocus(unseen) };
    }

    ctx.provide('unistudyMemory');
    ctx.unistudyMemory = {
        flush,
        flushSync,
        ensureLoaded,
        getFsrsDashboard,
        getMistakeBookHtml,
        getStudyBrief,
        importFlashcardDeck,
        exportBackupEntries,
        inspectBackup,
        restoreBackup,
        reviewCard,
        recordWrongAnswer,
        recordStandaloneCard,
        recordLearningEvent,
        deleteCards,
        ensureCardForConcept,
        recordConceptOutcome,
        rankMemories,
        appendTelemetry,
        createSelfTest,
        getActiveSelfTest,
        saveSelfTest,
        submitSelfTest,
        overrideSelfTest,
        abandonSelfTest,
        listSelfTests,
        startFocus,
        updateFocus,
        endFocus,
        getActiveFocus,
        /** Review history for analysis or a later FSRS fit; example cards left out by default. */
        async getReviewLog(options = {}) {
            const s = await ensureLoaded();
            return selectReviewLog(s.reviewLog, options).map((entry) => ({ ...entry }));
        },
        async getRawState() {
            return ensureLoaded();
        },
        /** Waits for a background FSRS fit, if one is running (tests, shutdown). */
        async waitForFsrsFit() {
            await fsrsFitJob;
        },
        async addXp(delta, comboUpdate = null) {
            const s = await ensureLoaded();
            s.xp = Math.max(0, (s.xp || 0) + Number(delta || 0));
            if (comboUpdate !== null) {
                s.combo = comboUpdate;
            }
            if (Number(delta) > 0) markStudyDay(s);
            await saveState();
            return { xp: s.xp, combo: s.combo, streakDays: computeStudyStreak(s.studyDays) };
        },
    };
}
unistudyMemoryPlugin.inject = ['tools', 'sessionProjections'];

/**
 * Cordis Plugin 3: UniStudy Quest, Interactive 3D Lab & Socratic Guardrail Plugin
 */
export function unistudyQuestPlugin(ctx, config = {}) {
    const { dsh, dataRoot, studyServices, knowledgeBase, getActiveTopicContext, getTopicAgent, invokeCompilerLlm } = config;
    const { defineTool, createUserMessage } = dsh;

    const questsFile = path.join(dataRoot, 'DshLearningState', 'quests.json');
    let customQuests = null;

    async function ensureQuestsLoaded() {
        if (customQuests) return customQuests;
        customQuests = await readJsonSafe(questsFile, () => ({}));
        return customQuests;
    }

    async function saveQuests() {
        if (!customQuests) return;
        await writeJsonAtomic(questsFile, customQuests);
    }

    function ensureProgressBucket(learningState, topicKey, quest) {
        if (!learningState.questProgress) {
            learningState.questProgress = {};
        }
        if (!learningState.questProgress[topicKey] || learningState.questProgress[topicKey].questId !== quest.id) {
            learningState.questProgress[topicKey] = {
                questId: quest.id,
                unlockedNodeIds: quest.nodes.length > 0 ? [quest.nodes[0].id] : [],
                completedNodeIds: [],
                completedCardIds: [],
                cardAttempts: {},
                hintLevels: {},
                labStates: {},
                hearts: 5,
                combo: 0,
                activeNodeId: quest.nodes[0]?.id || null,
                activeCardIndex: 0,
            };
        }
        return learningState.questProgress[topicKey];
    }

    async function getTopicQuest(params = {}) {
        const topicKey = makeTopicKey(params.agentId, params.topicId);
        const stored = await ensureQuestsLoaded();
        let quest = stored[topicKey];
        if (!quest) {
            quest = pickBuiltinQuestForTopic({
                topicName: params.topicName || '',
                agentName: params.agentName || '',
            });
        }

        const learningState = await ctx.unistudyMemory.getRawState();
        const progress = ensureProgressBucket(learningState, topicKey, quest);
        return {
            topicKey,
            quest,
            progress,
            availableSeedQuests: Object.entries(BUILTIN_TOPIC_QUESTS).map(([key, q]) => ({
                presetKey: key,
                id: q.id,
                subject: q.subject,
                title: q.title,
            })),
        };
    }

    function buildDeterministicCompiledQuest({ topicName, agentName, sourceText, sourceChunks = [] }) {
        const cleanTitle = String(topicName || agentName || '自主探索专题').trim();
        const subject = String(agentName || '综合').replace(/导师|助手|老师/g, '').trim() || '综合';
        const excerpt = String(sourceText || '').replace(/\s+/g, ' ').trim();
        const normalizedSources = Array.isArray(sourceChunks) && sourceChunks.length > 0
            ? sourceChunks.map((c, idx) => ({
                docId: c.documentId || `src_kb_${idx + 1}`,
                docName: c.documentName || c.docName || `${cleanTitle}学习资料`,
                location: c.location || '资料切片',
                excerpt: String(c.content || c.excerpt || '').slice(0, 180),
            }))
            : [{ docId: 'src_topic', docName: `${cleanTitle}学习资料`, location: '核心摘录', excerpt: excerpt ? excerpt.slice(0, 140) : `围绕「${cleanTitle}」建立概念理解、错因诊断与迁移应用闭环。` }];
        const primarySourceRef = {
            docName: normalizedSources[0].docName,
            location: normalizedSources[0].location,
            excerpt: normalizedSources[0].excerpt,
        };
        const snippet = primarySourceRef.excerpt;
        const conceptBase = `compiled_${Date.now().toString(36)}`;

        return {
            id: `quest_${Date.now().toString(36)}`,
            subject,
            grade: '中学',
            title: `${cleanTitle} · 循证闯关路径`,
            description: sourceChunks.length > 0
                ? `已绑定 ${normalizedSources.length} 份真实学习来源编译`
                : (excerpt ? `基于当前话题资料编译（${excerpt.length} 字）` : `基于话题「${cleanTitle}」智能生成`),
            sources: normalizedSources,
            concepts: [{ id: `${conceptBase}_core`, label: `${cleanTitle}核心规律`, subject }],
            nodes: [
                {
                    id: 'node_1',
                    order: 1,
                    title: '第 1 关：核心直觉诊断与思维拼装',
                    subtitle: '先查直觉盲区，再组装规范解题闭环',
                    kind: 'lesson',
                    icon: '🧭',
                    estimatedMinutes: 3,
                    conceptIds: [`${conceptBase}_core`],
                    cards: [
                        {
                            id: 'c_diag_1',
                            type: CARD_TYPES.CHOICE_SCAFFOLD,
                            stageLabel: '直觉诊断卡',
                            title: `关于「${cleanTitle}」的循证理解辨析`,
                            prompt: `针对「${cleanTitle}」，以下哪项最符合循证迁移学习而非机械背诵？`,
                            conceptId: `${conceptBase}_core`,
                            conceptLabel: `${cleanTitle}核心规律`,
                            sourceRef: primarySourceRef,
                            options: [
                                { id: 'A', label: 'A', text: '只背诵最终结论，忽略推导条件与反例边界', misconceptionTag: '机械背诵陷阱', feedback: '一旦考试更换条件，只背结论极易踩坑哦！' },
                                { id: 'B', label: 'B', text: '锚定来源依据，梳理前提条件、易错反例与同构变式' },
                                { id: 'C', label: 'C', text: '遇到错题直接抄写答案，跳过错因定位', misconceptionTag: '回避错因分析', feedback: '不定位错因，下次碰到变式题还是会重复丢分。' },
                            ],
                            correctOptionId: 'B',
                            socraticHints: [
                                '想想看：为什么同类型题目换个数字或问法就容易丢分？',
                                '对比三个选项，哪一项同时涵盖「依据 + 边界 + 变式」？',
                                '选择强调锚定来源与同构变式的那一项！',
                            ],
                            explanation: `循证学习闭环：${snippet}`,
                            xpReward: 25,
                        },
                        {
                            id: 'c_asm_1',
                            type: CARD_TYPES.ASSEMBLE,
                            stageLabel: '思维脚手架拼装卡',
                            title: `拼装攻克「${cleanTitle}」的四步闭环`,
                            prompt: '按顺序点击下方模块完成拼装（小心排除干扰块）：',
                            conceptId: `${conceptBase}_core`,
                            conceptLabel: `${cleanTitle}核心规律`,
                            assembleMode: 'sentence',
                            sourceRef: { docName: `${cleanTitle}学习资料`, location: '方法闭环', excerpt: snippet },
                            tokens: [
                                { id: 's1', text: '① 锚定原文依据' },
                                { id: 's2', text: '② 拆解前提边界' },
                                { id: 's3', text: '③ 排雷典型错因' },
                                { id: 's4', text: '④ 变式迁移复检' },
                                { id: 's_trap', text: '跳过推导直接猜' },
                            ],
                            answerOrder: ['s1', 's2', 's3', 's4'],
                            distractorDiagnostics: {
                                s_trap: { misconceptionTag: '跳过验证直觉猜测', feedback: '排除干扰块「跳过推导直接猜」，先找依据再做验证！' },
                            },
                            socraticHints: ['从来源依据出发，最后落到变式迁移。', '注意剔除干扰项「跳过推导直接猜」。', '顺序：① → ② → ③ → ④。'],
                            explanation: '完美闭环！资料溯源 → 探究拆解 → 排雷诊断 → FSRS 变式巩固！',
                            xpReward: 25,
                        },
                    ],
                },
                {
                    id: 'node_boss',
                    order: 2,
                    title: 'Boss 关：主动回忆与变式迁移',
                    subtitle: '写入 FSRS-6 长期遗忘曲线调度',
                    kind: 'boss',
                    icon: '🏆',
                    estimatedMinutes: 2,
                    conceptIds: [`${conceptBase}_core`],
                    cards: [
                        {
                            id: 'c_recall_boss',
                            type: CARD_TYPES.ACTIVE_RECALL,
                            stageLabel: 'Anki FSRS 动态变式卡',
                            title: `用自己的话讲透「${cleanTitle}」`,
                            prompt: '合上笔记主动回忆核心结论与易错点，再按真实掌握程度打分：',
                            conceptId: `${conceptBase}_core`,
                            conceptLabel: `${cleanTitle}核心规律`,
                            sourceRef: { docName: `${cleanTitle}学习资料`, location: '核心摘录', excerpt: snippet },
                            front: `请复述「${cleanTitle}」的 1 个核心依据与 1 个高频易错点。`,
                            back: `参考要点：${snippet}`,
                            variant: {
                                front: `【动态变式】如何用 30 秒举一个反例帮同桌避开「${cleanTitle}」的经典坑？`,
                                back: '高质量反例结构：给出反常条件 → 指出直觉误区 → 用课本依据纠正。',
                                transferNote: '用费曼输出法检验迁移理解！',
                            },
                            socraticHints: ['按「依据 → 陷阱 → 检验」三段回忆。', '翻开解析核对关键术语。', '诚实打分让 FSRS-6 为你排期。'],
                            explanation: '已更新 FSRS-6 遗忘曲线！',
                            xpReward: 30,
                        },
                    ],
                },
            ],
        };
    }

    async function compileTopicQuest(params = {}) {
        const topicKey = makeTopicKey(params.agentId, params.topicId);
        const stored = await ensureQuestsLoaded();

        const presetAlias = {
            math_cone: 'math_cone',
            chinese_poetry: 'chinese_poetry',
            english_past: 'english_past',
            english_tense: 'english_past',
            physics_optics: 'physics_optics',
            elem_chicken_rabbit: 'elem_chicken_rabbit',
            high_calculus: 'high_calculus',
            uni_paper_reading: 'uni_paper_reading',
        };
        const presetKey = presetAlias[params.seedPresetId];
        if (presetKey && BUILTIN_TOPIC_QUESTS[presetKey]) {
            const preset = structuredClone(BUILTIN_TOPIC_QUESTS[presetKey]);
            stored[topicKey] = preset;
            await saveQuests();
            await ctx.unistudyMemory.appendTelemetry('quest.preset_loaded', `切换专题闯关包：${preset.title}`, {
                topicKey,
                questId: preset.id,
            });
            return getTopicQuest(params);
        }

        // NotebookLM Source-to-Quest Grounding: pull real KB slices from active topic + weak concepts from memory
        let sourceChunks = [];
        const topicCtx = typeof getActiveTopicContext === 'function' ? getActiveTopicContext() : {};
        const kbId = params.knowledgeBaseId || topicCtx?.knowledgeBaseId || '';
        const retrieveFn = knowledgeBase && (
            typeof knowledgeBase.retrieveKnowledgeBaseContext === 'function'
                ? knowledgeBase.retrieveKnowledgeBaseContext.bind(knowledgeBase)
                : (typeof knowledgeBase.retrieveContext === 'function' ? knowledgeBase.retrieveContext.bind(knowledgeBase) : null)
        );
        if (retrieveFn && kbId) {
            try {
                const kbRes = await retrieveFn({
                    kbId,
                    query: String(params.topicName || params.agentName || '核心知识点 总结 易错点'),
                    topK: 4,
                    selectedDocumentIds: params.selectedKnowledgeBaseDocumentIds || topicCtx?.selectedKnowledgeBaseDocumentIds,
                });
                const rawChunks = Array.isArray(kbRes?.chunks)
                    ? kbRes.chunks
                    : (Array.isArray(kbRes?.results) ? kbRes.results : []);
                sourceChunks = rawChunks.slice(0, 4).map((item) => ({
                    documentId: item.documentId || item.id || '',
                    documentName: item.documentName || item.sourceTitle || item.title || '绑定资料',
                    location: item.location || (item.pageNumber ? `P.${item.pageNumber}` : '资料切片'),
                    content: String(item.content || item.text || '').slice(0, 500),
                })).filter((c) => c.content);
            } catch (_kbErr) {
                // Non-fatal fallback to provided sourceText.
            }
        }
        const effectiveSourceText = sourceChunks.length > 0
            ? sourceChunks.map((c) => `《${c.documentName}》${c.location}：${c.content}`).join('\n')
            : String(params.sourceText || '');

        const memState = await ctx.unistudyMemory.getRawState();
        const weakConcepts = computeConceptMastery(
            (memState.concepts || []).filter((c) => !isDemoConcept(c) && subjectMatches(c.subject, params.agentName)),
            (memState.cards || []).filter((c) => !isDemoCard(c)),
            Date.now(),
        )
            .filter((c) => Number(c.attempts || 0) > 0 || Number(c.cardCount || 0) > 0)
            .filter((c) => Number(c.mastery ?? 1) < 0.65)
            .slice(0, 3)
            .map((c) => c.label);

        let compiled = null;
        if (typeof invokeCompilerLlm === 'function' && effectiveSourceText.trim().length > 20) {
            try {
                const prompt = buildQuestCompilerPrompt({
                    subject: params.agentName || '综合',
                    topicName: params.topicName || '当前专题',
                    sourceChunks: sourceChunks.length > 0
                        ? sourceChunks
                        : [{ documentName: params.topicName || '当前话题资料', content: effectiveSourceText }],
                    weakConcepts,
                });
                const rawJson = await invokeCompilerLlm([{ role: 'user', content: prompt }], params);
                const check = parseAndValidateQuest(rawJson);
                if (check.valid && check.quest) {
                    compiled = check.quest;
                }
            } catch (_llmErr) {
                // Fall back cleanly to deterministic compiler.
            }
        }

        if (!compiled) {
            compiled = buildDeterministicCompiledQuest({
                topicName: params.topicName,
                agentName: params.agentName,
                sourceText: effectiveSourceText,
                sourceChunks,
            });
        }

        stored[topicKey] = compiled;
        await saveQuests();

        const learningState = await ctx.unistudyMemory.getRawState();
        delete learningState.questProgress[topicKey];
        ensureProgressBucket(learningState, topicKey, compiled);

        await ctx.unistudyMemory.appendTelemetry('quest.compiled', `编译生成闯关地图：${compiled.title}`, {
            topicKey,
            questId: compiled.id,
            nodeCount: compiled.nodes.length,
        });
        return getTopicQuest(params);
    }

    function findCardInQuest(quest, nodeId, cardId) {
        const node = quest.nodes.find((n) => n.id === nodeId) || quest.nodes[0];
        if (!node) return { node: null, card: null, cardIndex: -1 };
        const cardIndex = node.cards.findIndex((c) => c.id === cardId);
        return { node, card: cardIndex >= 0 ? node.cards[cardIndex] : null, cardIndex };
    }

    function evaluateCardAnswer(card, answer = {}, telemetry = {}) {
        if (card.type === CARD_TYPES.CHOICE_SCAFFOLD) {
            const chosen = String(answer.optionId || answer.value || '').trim();
            const isCorrect = chosen === String(card.correctOptionId);
            const chosenOpt = (card.options || []).find((o) => o.id === chosen);
            return {
                isCorrect,
                misconceptionTag: isCorrect ? '' : (chosenOpt?.misconceptionTag || ''),
                feedback: isCorrect
                    ? `答对了！${card.explanation}`
                    : (chosenOpt?.feedback || '再结合「来源依据」辨析一下，先点击苏格拉底提示启发思路吧！'),
            };
        }

        if (card.type === CARD_TYPES.SPOT_BUG) {
            const chosenStep = String(answer.stepId || '').trim();
            const chosenFix = String(answer.fixId || '').trim();
            const stepOk = chosenStep === String(card.bugStepId);
            const fixRequired = Array.isArray(card.fixOptions) && card.fixOptions.length > 0 && card.correctFixId;
            const fixOk = !fixRequired || chosenFix === String(card.correctFixId);
            const isCorrect = stepOk && fixOk;

            const clickedStepObj = (card.steps || []).find((s) => s.id === chosenStep);
            const clickedFixObj = (card.fixOptions || []).find((f) => f.id === chosenFix);

            let feedback = card.explanation;
            if (!stepOk) {
                feedback = clickedStepObj?.feedbackIfClicked || '这一步本身不是源头错误哦，再核对一下题干条件和代入数值！';
            } else if (!fixOk) {
                feedback = chosenFix
                    ? `源头步骤找对啦！但修正方案还有小坑（${clickedFixObj?.misconceptionTag || '再核对公式'}），再挑一次正确修正！`
                    : '精准定位到了出错步骤！现在请从下方选出正确的修正方案～';
            }
            return {
                isCorrect,
                stepOk,
                misconceptionTag: isCorrect ? '' : (clickedFixObj?.misconceptionTag || card.bugMisconceptionTag || ''),
                feedback,
            };
        }

        if (card.type === CARD_TYPES.ASSEMBLE) {
            const submitted = Array.isArray(answer.order) ? answer.order.map(String) : [];
            const expected = Array.isArray(card.answerOrder) ? card.answerOrder.map(String) : [];
            const isCorrect = submitted.length === expected.length
                && submitted.every((val, i) => val === expected[i]);

            let trapFeedback = '';
            let trapTag = '';
            if (!isCorrect && card.distractorDiagnostics) {
                for (const id of submitted) {
                    if (card.distractorDiagnostics[id]) {
                        trapFeedback = card.distractorDiagnostics[id].feedback;
                        trapTag = card.distractorDiagnostics[id].misconceptionTag || '';
                        break;
                    }
                }
            }
            return {
                isCorrect,
                misconceptionTag: trapTag,
                feedback: isCorrect
                    ? `拼装满分！${card.explanation}`
                    : (trapFeedback || `顺序或模块选择还有一点偏差（已放 ${submitted.length}/${expected.length} 块），检查是否混入干扰块！`),
            };
        }

        if (card.type === CARD_TYPES.INTERACTIVE_LAB) {
            const lab = { ...(telemetry || {}), ...(answer.labState || {}) };
            const chosenOption = String(answer.optionId || '').trim();
            const optionOk = chosenOption === String(card.checkQuestion?.correctOptionId);
            const chosenOpt = (card.checkQuestion?.options || []).find((o) => o.id === chosenOption);

            if (card.labKind === 'optics_lens') {
                const visitedProjector = Boolean(lab.goalProjector) || (Number(lab.objectDist) > 10.5 && Number(lab.objectDist) < 19.5);
                const visitedMagnifier = Boolean(lab.goalMagnifier) || (Number(lab.objectDist) > 0 && Number(lab.objectDist) < 9.6);
                const explorationDone = !card.requireExplorationBeforeCheck || (visitedProjector && visitedMagnifier);
                const isCorrect = explorationDone && optionOk;
                let feedback = card.explanation;
                if (!explorationDone) {
                    feedback = !visitedProjector
                        ? '先把蜡烛拖到 10~20 cm（一倍到二倍焦距之间），亲眼观察右侧倒立放大实像！'
                        : '再把蜡烛拖到 10 cm 以内（一倍焦距以内），亲眼观察正立放大虚像后再提交！';
                } else if (!optionOk) {
                    feedback = chosenOpt?.feedback || '你已完成光具座探索，再核对一下 u = 15 cm 时的像距与倒正！';
                }
                return {
                    isCorrect,
                    misconceptionTag: isCorrect ? '' : (chosenOpt?.misconceptionTag || ''),
                    feedback,
                    labState: lab,
                };
            }

            if (card.labKind === 'chicken_rabbit') {
                const sawAllChicken = Boolean(lab.goalAllChicken) || Number(lab.rabbits) === 0;
                const matchedTarget = Boolean(lab.goalMatched) || Number(lab.totalLegs) === Number(card.labConfig?.targetLegs ?? 28);
                const explorationDone = !card.requireExplorationBeforeCheck || (sawAllChicken && matchedTarget);
                const isCorrect = explorationDone && optionOk;
                let feedback = card.explanation;
                if (!explorationDone) {
                    feedback = !matchedTarget
                        ? '先拖动兔子数量滑块，凑出恰好 28 只脚的鸡兔组合，亲眼看看少了的那 8 只脚是怎么补上的！'
                        : '先点一下「假设全是鸡（0只兔）」感受脚数差，再检验你的结论！';
                } else if (!optionOk) {
                    feedback = chosenOpt?.feedback || '你已找到 6 鸡 4 兔！再想想每换 1 只兔脚数多几只？';
                }
                return {
                    isCorrect,
                    misconceptionTag: isCorrect ? '' : (chosenOpt?.misconceptionTag || ''),
                    feedback,
                    labState: lab,
                };
            }

            if (card.labKind === 'calculus_tangent') {
                const sawStationary = Boolean(lab.goalStationary) || Math.abs(Math.abs(Number(lab.x0 ?? 99)) - 1) <= 0.12;
                const sawDecreasing = Boolean(lab.goalDecreasing) || (Number(lab.x0 ?? 99) > -0.95 && Number(lab.x0 ?? 99) < 0.95);
                const explorationDone = !card.requireExplorationBeforeCheck || (sawStationary && sawDecreasing);
                const isCorrect = explorationDone && optionOk;
                let feedback = card.explanation;
                if (!explorationDone) {
                    feedback = !sawStationary
                        ? '先把切点 x₀ 拖到驻点 x₀ = -1 或 x₀ = 1（让金色切线变水平，f\'(x₀)=0）再提交！'
                        : '再把切点拖进 (-1, 1) 区间观察红色负斜率切线（递减段）后再提交！';
                } else if (!optionOk) {
                    feedback = chosenOpt?.feedback || '你已完成切线斜率探索，再对照 x=1 左右两侧的斜率正负翻转！';
                }
                return {
                    isCorrect,
                    misconceptionTag: isCorrect ? '' : (chosenOpt?.misconceptionTag || ''),
                    feedback,
                    labState: lab,
                };
            }

            const doubledRadius = Boolean(lab.goalDoubleRadius) || Number(lab.radius || 0) >= 2.95;
            const comparedCylinder = Boolean(lab.goalCompareCylinder) || Boolean(lab.showCylinder);
            const explorationDone = !card.requireExplorationBeforeCheck || (doubledRadius && comparedCylinder);
            const isCorrect = explorationDone && optionOk;

            let feedback = card.explanation;
            if (!explorationDone) {
                feedback = !doubledRadius
                    ? '先拖动 3D 实验室的「半径 r」滑块到 3.0（翻倍），亲眼看看圆锥体积扩大了几倍再提交！'
                    : '别忘了打开「同底等高圆柱幽灵框」，亲眼验证 1/3 体积比例后再检验结论！';
            } else if (!optionOk) {
                feedback = chosenOpt?.feedback || '你已完成 3D 实验，再对比一下实验面板显示的体积倍数！';
            }
            return {
                isCorrect,
                misconceptionTag: isCorrect ? '' : (chosenOpt?.misconceptionTag || ''),
                feedback,
                labState: lab,
            };
        }

        if (card.type === CARD_TYPES.ACTIVE_RECALL) {
            const rating = Number(answer.rating || 3);
            const isCorrect = rating >= 3;
            return {
                isCorrect,
                rating,
                feedback: isCorrect
                    ? `FSRS-6 已记录你对「${card.conceptLabel || card.title}」的记忆稳固度并计算最优间隔！`
                    : `已将「${card.conceptLabel || card.title}」排入高优先级 FSRS 复习队列，稍后用动态变式复检。`,
            };
        }

        return { isCorrect: false, feedback: '不支持的卡片类型。' };
    }

    async function injectAgentContext(agentId, topicId, text) {
        if (typeof getTopicAgent !== 'function') return;
        try {
            const agent = getTopicAgent(agentId, topicId);
            if (agent && typeof agent.inject === 'function') {
                agent.inject(createUserMessage({
                    source: { kind: 'user' },
                    content: [{ type: 'text', text }],
                }));
            }
        } catch (_err) {
            // Non-fatal if no live agent is active yet.
        }
    }

    async function syncDshGoal(agentId, topicId, objective, complete = false) {
        if (typeof getTopicAgent !== 'function' || !ctx.goals) return null;
        try {
            const agent = getTopicAgent(agentId, topicId);
            if (!agent) return null;
            const existing = ctx.goals.get(agent);
            if (complete && existing && existing.phase !== 'complete') {
                return ctx.goals.complete(agent, { id: existing.id, revision: existing.revision });
            }
            if (!existing || existing.phase === 'complete') {
                return ctx.goals.create(agent, { objective, maxGoalRounds: 24 });
            }
            if (existing.objective !== objective) {
                return ctx.goals.edit(agent, { id: existing.id, revision: existing.revision }, { objective });
            }
            return existing;
        } catch (_err) {
            return null;
        }
    }

    async function startQuestNode(params = {}) {
        const bundle = await getTopicQuest(params);
        const { quest, progress } = bundle;
        const targetNode = quest.nodes.find((n) => n.id === params.nodeId) || quest.nodes[0];
        if (!targetNode) throw new Error('Quest node not found.');

        progress.activeNodeId = targetNode.id;
        progress.activeCardIndex = 0;
        if (!progress.unlockedNodeIds.includes(targetNode.id)) {
            progress.unlockedNodeIds.push(targetNode.id);
        }
        await ctx.unistudyMemory.appendTelemetry('quest.node_start', `进入闯关节点：${targetNode.title}`, {
            topicKey: bundle.topicKey,
            nodeId: targetNode.id,
        });
        await syncDshGoal(params.agentId, params.topicId, `完成学习关卡：${quest.title} / ${targetNode.title}`, false);
        await injectAgentContext(
            params.agentId,
            params.topicId,
            `[UniStudy 闯关同步] 学生进入关卡「${targetNode.title}」（${targetNode.subtitle}）。请坚持三阶苏格拉底启发，禁止直接泄露答案。`,
        );
        return getTopicQuest(params);
    }

    async function recordLabTelemetry(params = {}) {
        // The state comes from a page the model wrote: keep only small scalars,
        // and quote only numbers and short enums back to the model.
        const cardId = sanitizeLabCardId(params.cardId);
        if (!cardId) throw new Error('Invalid lab card id.');
        const bundle = await getTopicQuest(params);
        const { progress, topicKey } = bundle;
        const storedState = sanitizeLabTelemetryState(params.state);
        const labState = labStateForContext(storedState);
        progress.labStates[cardId] = {
            ...storedState,
            updatedAt: Date.now(),
        };
        const isOptics = labState.labKind === 'optics_lens' || labState.objectDist !== undefined;
        const isChickenRabbit = labState.labKind === 'chicken_rabbit' || labState.rabbits !== undefined;
        const isCalculus = labState.labKind === 'calculus_tangent' || labState.x0 !== undefined;
        let summaryLine = `3D 实验室遥测：r=${labState.radius ?? '-'}, h=${labState.height ?? '-'}, V=${labState.coneVolume ?? '-'}, 圆柱对比=${labState.showCylinder ? '开' : '关'}`;
        let injectLine = `[UniStudy 3D 实验台实时遥测] 学生正在操作圆锥 3D 沙盒：半径 r=${labState.radius}，高 h=${labState.height}，圆锥体积 V=${labState.coneVolume}，同底等高圆柱对比框=${labState.showCylinder ? '已开启' : '未开启'}，相对初始体积倍数=${labState.volumeRatio}x。请结合实时实验数据启发学生！`;
        const inlineLab = formatInlineLabTelemetry(cardId, labState);
        if (inlineLab) {
            ({ summaryLine, injectLine } = inlineLab);
        } else if (isOptics) {
            summaryLine = `物理光路沙盒遥测：f=${labState.focalLength ?? 10}cm, u=${labState.objectDist ?? '-'}cm, v=${labState.imageDist ?? '-'}cm, 性质=${labState.imageNature || '-'}`;
            injectLine = `[UniStudy 物理光具座实时遥测] 学生正在操作凸透镜光路沙盒：焦距 f=${labState.focalLength ?? 10}cm，物距 u=${labState.objectDist}cm，像距 v=${labState.imageDist ?? '∞'}cm，当前成像=${labState.imageNature || '待观察'}。请结合实时光路启发学生！`;
        } else if (isChickenRabbit) {
            summaryLine = `小学鸡兔同笼沙盒遥测：鸡=${labState.chickens}只, 兔=${labState.rabbits}只, 总脚=${labState.totalLegs}/${labState.targetLegs}`;
            injectLine = `[UniStudy 小学假设法沙盒实时遥测] 学生正在摆弄鸡兔同笼：当前 ${labState.chickens} 只鸡、${labState.rabbits} 只兔，共 ${labState.totalLegs} 只脚（目标 ${labState.targetLegs} 只脚）。请用小学生能秒懂的趣味提问引导！`;
        } else if (isCalculus) {
            summaryLine = `高中导数切线沙盒遥测：x₀=${labState.x0}, f(x₀)=${labState.fx}, f'(x₀)=${labState.slope}, 单调性=${labState.trend}`;
            injectLine = `[UniStudy 高中导数沙盒实时遥测] 学生正在拖动曲线 f(x)=⅓x³-x 的切点：x₀=${labState.x0}，切线斜率 f'(x₀)=${labState.slope}（${labState.trend}）。请结合高考极值变号判定启发学生！`;
        }
        await ctx.unistudyMemory.appendTelemetry('lab.telemetry', summaryLine, { topicKey, cardId, labState });
        await injectAgentContext(params.agentId, params.topicId, quoteLabTelemetryForContext(injectLine));
        return { ok: true, labState: progress.labStates[cardId] };
    }

    async function submitQuestAnswer(params = {}) {
        const bundle = await getTopicQuest(params);
        const { quest, progress, topicKey } = bundle;
        const { node, card } = findCardInQuest(quest, params.nodeId, params.cardId);
        if (!node || !card) throw new Error('Quest card not found.');

        const attempts = (progress.cardAttempts[card.id] || 0) + 1;
        progress.cardAttempts[card.id] = attempts;

        const evaluation = evaluateCardAnswer(card, params.answer, params.telemetry || progress.labStates[card.id]);
        let unicoEmotion = evaluation.isCorrect ? 'cheer' : 'think';
        let xpDelta = 0;
        let nodeJustCompleted = false;
        let newlyUnlockedNodeId = null;

        if (evaluation.isCorrect) {
            progress.combo = (progress.combo || 0) + 1;
            xpDelta = attempts === 1 ? (card.xpReward || 25) : Math.max(10, Math.round((card.xpReward || 25) * 0.6));
            if (!progress.completedCardIds.includes(card.id)) {
                progress.completedCardIds.push(card.id);
            }
            if (progress.combo >= 3) unicoEmotion = 'celebrate';

            const allCardsDone = node.cards.every((c) => progress.completedCardIds.includes(c.id));
            if (allCardsDone && !progress.completedNodeIds.includes(node.id)) {
                progress.completedNodeIds.push(node.id);
                nodeJustCompleted = true;
                xpDelta += 40;
                unicoEmotion = 'proud';
                const nodeIdx = quest.nodes.findIndex((n) => n.id === node.id);
                if (nodeIdx >= 0 && nodeIdx + 1 < quest.nodes.length) {
                    const nextNodeId = quest.nodes[nodeIdx + 1].id;
                    if (!progress.unlockedNodeIds.includes(nextNodeId)) {
                        progress.unlockedNodeIds.push(nextNodeId);
                        newlyUnlockedNodeId = nextNodeId;
                    }
                }
                await syncDshGoal(params.agentId, params.topicId, `完成学习关卡：${quest.title} / ${node.title}`, true);
                if (studyServices?.studyToolRuntime?.executeToolRequest) {
                    try {
                        await studyServices.studyToolRuntime.executeToolRequest({
                            toolName: 'DailyNote',
                            command: 'create',
                            parameters: {
                                tool_name: 'DailyNote',
                                command: 'create',
                                subject: quest.subject,
                                title: `通关记录：${node.title}`,
                                content: `完成了《${quest.title}》的「${node.title}」（共 ${node.cards.length} 张活卡片，连击 ${progress.combo}）。`,
                                maidName: `UniStudy · ${quest.subject}`,
                            },
                        }, {
                            agentName: quest.subject,
                            currentDate: new Date().toISOString().slice(0, 10),
                        });
                    } catch (_noteErr) {
                        // Ignore optional diary write error.
                    }
                }
            }
        } else {
            progress.combo = 0;
            progress.hearts = Math.max(1, (progress.hearts ?? 5) - 1);
            unicoEmotion = attempts >= 2 ? 'encourage' : 'surprised';
        }

        await ctx.unistudyMemory.addXp(xpDelta, progress.combo);
        await ctx.unistudyMemory.recordConceptOutcome(card.conceptId, evaluation.isCorrect, {
            label: card.conceptLabel || card.title,
            subject: quest.subject,
        });

        let fsrsCard = null;
        if (card.type === CARD_TYPES.ACTIVE_RECALL) {
            const ensured = await ctx.unistudyMemory.ensureCardForConcept({
                conceptId: card.conceptId,
                conceptLabel: card.conceptLabel || card.title,
                subject: quest.subject,
                front: card.front,
                back: card.back,
                variant: card.variant,
                sourceRef: card.sourceRef,
            });
            fsrsCard = await ctx.unistudyMemory.reviewCard(ensured.id, evaluation.rating || 3, {
                usedVariant: Boolean(params.answer?.usedVariant),
                source: 'quest',
            });
        } else if (!evaluation.isCorrect) {
            fsrsCard = await ctx.unistudyMemory.ensureCardForConcept({
                conceptId: card.conceptId,
                conceptLabel: card.conceptLabel || card.title,
                subject: quest.subject,
                front: card.prompt || card.title,
                back: card.explanation,
                variantPrompt: `【错因复检变式】请指出「${card.conceptLabel || card.title}」最容易踩的坑并举例验证：`,
                variantAnswer: card.explanation,
                sourceRef: card.sourceRef,
                misconceptionTag: evaluation.misconceptionTag,
                forceDue: true,
            });
            await injectAgentContext(
                params.agentId,
                params.topicId,
                `[UniStudy 错因事件] 学生在「${card.title}」（知识点：${card.conceptLabel}）第 ${attempts} 次作答暴露错因「${evaluation.misconceptionTag || '待诊断'}」。请勿直接剧透标准答案，用苏格拉底提问引导。`,
            );
        }

        if (!evaluation.isCorrect && fsrsCard?.id && ctx.unistudyMemory.recordWrongAnswer) {
            await ctx.unistudyMemory.recordWrongAnswer(fsrsCard.id, {
                text: describeQuestAnswer(card, params.answer),
                source: 'quest',
                tag: evaluation.misconceptionTag || '',
            });
        }

        await ctx.unistudyMemory.appendTelemetry('quest.answer', `${evaluation.isCorrect ? '通关' : '待纠错'} · ${card.title}`, {
            topicKey,
            nodeId: node.id,
            cardId: card.id,
            cardType: card.type,
            conceptId: card.conceptId,
            isCorrect: evaluation.isCorrect,
            misconceptionTag: evaluation.misconceptionTag || '',
            attempts,
            combo: progress.combo,
            xpDelta,
        });

        const updatedBundle = await getTopicQuest(params);
        return {
            ...updatedBundle,
            evaluation: {
                ...evaluation,
                attempts,
                xpDelta,
                combo: progress.combo,
                nodeJustCompleted,
                newlyUnlockedNodeId,
                fsrsCard,
                unico: {
                    emotion: unicoEmotion,
                    sticker: UNICO_EMOTION_STICKERS[unicoEmotion] || UNICO_EMOTION_STICKERS.calm,
                    message: evaluation.isCorrect
                        ? (nodeJustCompleted ? '太棒啦！本关全部拿下，已经自动同步到你的 AI 主动记忆墙！' : '思路超清晰，继续挑战下一张活卡片！')
                        : (evaluation.misconceptionTag
                            ? `捕获到典型误区【${evaluation.misconceptionTag}】！已自动记入 FSRS 复习队列，点「苏格拉底提示」一起拆解吧～`
                            : '差一点就想通了！试试点「苏格拉底提示」或观察来源依据再试一次～'),
                },
            },
        };
    }

    async function requestSocraticHint(params = {}) {
        const bundle = await getTopicQuest(params);
        const { quest, progress, topicKey } = bundle;
        const { node, card } = findCardInQuest(quest, params.nodeId, params.cardId);
        if (!node || !card) throw new Error('Quest card not found.');

        const currentLevel = Number(progress.hintLevels[card.id] || 0);
        const requestedLevel = Math.min(3, Math.max(1, Number(params.hintLevel || (currentLevel + 1))));
        progress.hintLevels[card.id] = requestedLevel;

        const tierNames = {
            1: '一阶启发 · 概念追问（不泄露答案）',
            2: '二阶支架 · 来源定位（锁定关键条件）',
            3: '三阶类比 · 关键步点拨（仍需亲自作答）',
        };
        const hints = Array.isArray(card.socraticHints) && card.socraticHints.length > 0
            ? card.socraticHints
            : [
                '先圈出题干里的已知条件和关键限定词，看看它们和哪个公式或规则有关。',
                '回看上方「来源依据」里的原文摘录，逐条对照条件。',
                '先排除最明显违背概念定义的选项，再代入具体数值验证。',
            ];
        const hintText = hints[Math.min(hints.length - 1, requestedLevel - 1)];

        await ctx.unistudyMemory.appendTelemetry('socratic.hint', `请求 ${tierNames[requestedLevel]} · ${card.title}`, {
            topicKey,
            cardId: card.id,
            level: requestedLevel,
            guardrailActive: true,
        });
        await injectAgentContext(
            params.agentId,
            params.topicId,
            `[苏格拉底护栏 · 第 ${requestedLevel} 阶] 学生在卡片「${card.title}」请求提示。严禁直接给出答案，请顺着本阶启发继续追问：「${hintText}」`,
        );

        return {
            level: requestedLevel,
            maxLevel: 3,
            tierName: tierNames[requestedLevel],
            hintText,
            sourceCitation: formatSourceCitation(card.sourceRef),
            guardrailStatus: 'anti-answer-dumping-active',
            unico: {
                emotion: 'think',
                sticker: UNICO_EMOTION_STICKERS.think,
            },
        };
    }

    ctx.tools.register(defineTool({
        name: 'unistudy_record_lab_telemetry',
        description: '读取或记录学生在 3D 圆锥体积交互沙盒中的实时几何参数，用于诊断空间直观理解。',
        parameters: {
            cardId: { type: 'string', description: '实验卡片 ID，默认 card_math_lab_1' },
            radius: { type: 'number', description: '底面半径 r' },
            height: { type: 'number', description: '圆锥高 h' },
            showCylinder: { type: 'boolean', description: '是否开启同底等高圆柱幽灵对比框' },
        },
        output: {
            schema: {
                type: 'object',
                properties: {
                    recorded: { type: 'boolean', required: true },
                    coneVolume: { type: 'number', required: true },
                    cylinderVolume: { type: 'number', required: true },
                    summary: { type: 'string', required: true },
                },
                additionalProperties: true,
            },
            render: (_args, value) => [{ type: 'text', text: value.summary }],
        },
        async execute(args) {
            const r = Number(args.radius ?? 1.5);
            const h = Number(args.height ?? 3.0);
            const cylinderVolume = Number((Math.PI * r * r * h).toFixed(2));
            const coneVolume = Number((cylinderVolume / 3).toFixed(2));
            await ctx.unistudyMemory.appendTelemetry('lab.tool_telemetry', `Agent 记录实验参数 r=${r}, h=${h}, V=${coneVolume}`, {
                r, h, coneVolume, cylinderVolume, showCylinder: Boolean(args.showCylinder),
            });
            return {
                recorded: true,
                coneVolume,
                cylinderVolume,
                summary: `3D 圆锥实验室参数已记录：r=${r}, h=${h}, 圆锥体积 V=${coneVolume}, 等底等高圆柱体积=${cylinderVolume}（精确 1/3 关系）。`,
            };
        },
    }));

    ctx.provide('unistudyQuest');
    ctx.unistudyQuest = {
        getTopicQuest,
        compileTopicQuest,
        startQuestNode,
        submitQuestAnswer,
        recordLabTelemetry,
        requestSocraticHint,
    };
}
unistudyQuestPlugin.inject = ['tools', 'sessionProjections', 'unistudyMemory', 'goals'];
