// Concept-level mastery and "what to learn next", computed deterministically.
// The LLM only tags which concept a card belongs to (conceptLabel); every number
// here comes from the FSRS cards and stored practice counts, never from the model.
import { CARD_STATES, getCardRetrievability } from './fsrsEngine.mjs';

export const MASTERY_PRIOR = 0.4;
export const MASTERY_PRIOR_WEIGHT = 1;
export const MAX_CARD_WEIGHT = 4;
export const SOLID_MASTERY = 0.85;
export const SOLID_STABILITY_DAYS = 7;
export const LEARNING_MASTERY = 0.6;
export const PREREQ_READY_MASTERY = 0.7;

export const CONCEPT_STATUS = Object.freeze({
    DUE: 'due',
    SOLID: 'solid',
    LEARNING: 'learning',
    WEAK: 'weak',
    NEW: 'new',
});

export const NEXT_STEP_KINDS = Object.freeze({
    REVIEW: 'review',
    REPAIR: 'repair',
    ADVANCE: 'advance',
    STRENGTHEN: 'strengthen',
});

const round = (value, digits = 3) => Number(Number(value).toFixed(digits));
const pct = (value) => `${Math.round(Number(value || 0) * 100)}%`;

/** Normalizes a concept tag so "  半径 平方 " and "半径 平方" land on the same concept. */
export function normalizeConceptLabel(label = '') {
    return String(label || '').trim().replace(/\s+/g, ' ').toLowerCase();
}

/** Stable concept id for an LLM-provided tag: tag_<hash of the normalized label>. */
export function conceptIdForLabel(label = '') {
    const normalized = normalizeConceptLabel(label);
    if (!normalized) return '';
    let hash = 0;
    for (const ch of normalized) {
        hash = ((hash * 31) + ch.codePointAt(0)) >>> 0;
    }
    return `tag_${hash.toString(36)}`;
}

function isReviewed(card) {
    return card && card.state !== CARD_STATES.NEW && Number(card.lastReviewAt) > 0 && Number(card.stability) > 0;
}

/**
 * Enriches concept nodes with a mastery derived from their FSRS cards.
 * mastery = (Σ wᵢ·Rᵢ + prior·k) / (Σ wᵢ + k), wᵢ = min(repsᵢ, 4).
 * Concepts without reviewed cards keep their stored practice mastery.
 */
export function computeConceptMastery(concepts = [], cards = [], nowMs = Date.now()) {
    const byConcept = new Map();
    for (const card of Array.isArray(cards) ? cards : []) {
        const id = String(card?.conceptId || '');
        if (!id) continue;
        if (!byConcept.has(id)) byConcept.set(id, []);
        byConcept.get(id).push(card);
    }

    return (Array.isArray(concepts) ? concepts : []).map((node) => {
        const list = byConcept.get(node.id) || [];
        const reviewed = list.filter(isReviewed);
        const dueCount = list.filter((c) => Number(c.dueAt || 0) <= nowMs).length;
        const storedMastery = Number.isFinite(Number(node.mastery)) ? Number(node.mastery) : MASTERY_PRIOR;

        let mastery = storedMastery;
        let masterySource = 'practice';
        let avgStability = 0;
        if (reviewed.length > 0) {
            let weighted = MASTERY_PRIOR * MASTERY_PRIOR_WEIGHT;
            let weightSum = MASTERY_PRIOR_WEIGHT;
            let stabilitySum = 0;
            for (const card of reviewed) {
                const w = Math.min(Math.max(1, Number(card.reps || 1)), MAX_CARD_WEIGHT);
                weighted += w * getCardRetrievability(card, nowMs);
                weightSum += w;
                stabilitySum += Number(card.stability || 0);
            }
            mastery = weighted / weightSum;
            masterySource = 'cards';
            avgStability = stabilitySum / reviewed.length;
        }

        const practiced = Number(node.attempts || 0) > 0 || list.length > 0;
        let status;
        if (!practiced) status = CONCEPT_STATUS.NEW;
        else if (dueCount > 0) status = CONCEPT_STATUS.DUE;
        else if (mastery >= SOLID_MASTERY && (masterySource !== 'cards' || avgStability >= SOLID_STABILITY_DAYS)) status = CONCEPT_STATUS.SOLID;
        else if (mastery >= LEARNING_MASTERY) status = CONCEPT_STATUS.LEARNING;
        else status = CONCEPT_STATUS.WEAK;

        return {
            ...node,
            mastery: round(mastery),
            storedMastery: round(storedMastery),
            masterySource,
            status,
            dueCount,
            cardCount: list.length,
            avgStability: round(avgStability, 2),
        };
    });
}

function buildPrerequisites(concepts) {
    const prereqs = new Map();
    for (const node of concepts) {
        for (const target of Array.isArray(node.edges) ? node.edges : []) {
            if (!prereqs.has(target)) prereqs.set(target, []);
            prereqs.get(target).push(node.id);
        }
    }
    return prereqs;
}

function makeStep(kind, node, score, reason, prompt, extra = {}) {
    return {
        kind,
        conceptId: node.id,
        label: node.label || node.id,
        subject: node.subject || '',
        mastery: node.mastery,
        status: node.status,
        score: round(score, 4),
        reason,
        prompt,
        ...extra,
    };
}

/**
 * Picks up to `limit` next steps from enriched concepts (computeConceptMastery output).
 * Order: due reviews, then weak concepts (repairing a weak prerequisite first),
 * then new concepts whose prerequisites are ready, then concepts still settling.
 * Ties break on concept id, so the same state always gives the same list.
 */
export function recommendNextSteps(concepts = [], options = {}) {
    const limit = Math.max(1, Number(options.limit) || 3);
    const list = Array.isArray(concepts) ? concepts : [];
    const byId = new Map(list.map((c) => [c.id, c]));
    const prereqs = buildPrerequisites(list);
    const prereqNodes = (node) => (prereqs.get(node.id) || []).map((id) => byId.get(id)).filter(Boolean);
    const steps = [];

    for (const node of list) {
        const label = node.label || node.id;
        if (node.status === CONCEPT_STATUS.DUE) {
            steps.push(makeStep(
                NEXT_STEP_KINDS.REVIEW, node, 3 + Math.min(node.dueCount, 5) * 0.1 + (1 - node.mastery),
                `有 ${node.dueCount} 张卡到期了，趁还没忘先复习（现在掌握约 ${pct(node.mastery)}）。`,
                `帮我复习「${label}」：先出一道题考我，等我答完再讲解。`,
            ));
            continue;
        }
        if (node.status === CONCEPT_STATUS.WEAK) {
            const weakPrereq = prereqNodes(node)
                .filter((p) => p.status === CONCEPT_STATUS.WEAK || p.status === CONCEPT_STATUS.DUE || p.mastery < LEARNING_MASTERY)
                .sort((a, b) => a.mastery - b.mastery || String(a.id).localeCompare(String(b.id)))[0];
            if (weakPrereq) {
                const baseLabel = weakPrereq.label || weakPrereq.id;
                steps.push(makeStep(
                    NEXT_STEP_KINDS.REPAIR, weakPrereq, 2.1 + (1 - weakPrereq.mastery),
                    `「${label}」还不稳，它依赖的「${baseLabel}」也偏弱（约 ${pct(weakPrereq.mastery)}），先把基础补上。`,
                    `我对「${baseLabel}」还不太牢，这也影响我学「${label}」。请先用一两个问题看看我卡在哪里，再针对性讲解。`,
                    { forConceptId: node.id, forLabel: label },
                ));
            } else {
                steps.push(makeStep(
                    NEXT_STEP_KINDS.REPAIR, node, 2 + (1 - node.mastery),
                    `掌握约 ${pct(node.mastery)}，还不稳，花几分钟补一补。`,
                    `我对「${label}」还不太牢。请先用一两个问题看看我卡在哪里，再针对性讲解。`,
                ));
            }
            continue;
        }
        if (node.status === CONCEPT_STATUS.NEW) {
            const before = prereqNodes(node);
            if (before.some((p) => p.mastery < PREREQ_READY_MASTERY || p.status === CONCEPT_STATUS.NEW)) continue;
            const readiness = before.length > 0 ? before.reduce((sum, p) => sum + p.mastery, 0) / before.length : 0.7;
            const baseLabel = before[0] ? (before[0].label || before[0].id) : '';
            steps.push(makeStep(
                NEXT_STEP_KINDS.ADVANCE, node, 1 + readiness * 0.5,
                baseLabel ? `前面的「${baseLabel}」已经掌握，可以开始学这个了。` : '还没练过，可以开始学了。',
                baseLabel
                    ? `我想开始学「${label}」，请从我已经会的「${baseLabel}」讲起，先给我一道入门题。`
                    : `我想开始学「${label}」，请先给我一道入门题，看看我的起点。`,
            ));
            continue;
        }
        if (node.status === CONCEPT_STATUS.LEARNING) {
            steps.push(makeStep(
                NEXT_STEP_KINDS.STRENGTHEN, node, 0.5 + (1 - node.mastery),
                `掌握约 ${pct(node.mastery)}，再练一两次就稳了。`,
                `出两道关于「${label}」的练习题考考我，先别给答案。`,
            ));
        }
    }

    const best = new Map();
    for (const step of steps) {
        const prev = best.get(step.conceptId);
        if (!prev || step.score > prev.score) best.set(step.conceptId, step);
    }
    return [...best.values()]
        .sort((a, b) => b.score - a.score || String(a.conceptId).localeCompare(String(b.conceptId)))
        .slice(0, limit);
}

/** One plain-Chinese line for tool summaries, e.g. "建议下一步：复习「A」；补「B」". */
export function formatNextStepsLine(steps = []) {
    const verbs = {
        [NEXT_STEP_KINDS.REVIEW]: '复习',
        [NEXT_STEP_KINDS.REPAIR]: '补基础',
        [NEXT_STEP_KINDS.ADVANCE]: '开始学',
        [NEXT_STEP_KINDS.STRENGTHEN]: '巩固',
    };
    const parts = (Array.isArray(steps) ? steps : []).map((s) => `${verbs[s.kind] || '练习'}「${s.label}」`);
    return parts.length > 0 ? `建议下一步：${parts.join('；')}。` : '';
}
