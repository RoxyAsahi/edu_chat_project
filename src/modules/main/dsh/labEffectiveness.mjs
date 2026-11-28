/**
 * Did the interactive lab help? A deterministic summary over the existing
 * telemetry log (no new storage): for each lab, how long and how much the
 * learner used it, and how they did on review answers that came right after
 * (`fsrs.review` rating >= 3, or `quest.answer` isCorrect). Answers with no lab
 * use just before them form the baseline.
 *
 * This is a correlation shown to the learner and teacher as a hint, not proof
 * that a lab caused better answers; small samples are labelled as such.
 */

export const LAB_EFFECTIVENESS_DEFAULTS = Object.freeze({
    followupWindowMs: 20 * 60 * 1000,
    sessionGapMs: 5 * 60 * 1000,
    // One telemetry burst still counts as some time on the lab.
    minSessionMs: 15 * 1000,
    minSampleForVerdict: 3,
    maxLabs: 8,
});

const BUILTIN_LAB_LABELS = Object.freeze({
    cone_3d: '3D 圆锥体积',
    optics: '凸透镜成像',
    chicken_rabbit: '鸡兔同笼',
    calculus_tangent: '导数切线',
});

function labKeyOf(entry) {
    const payload = entry?.payload || {};
    const kind = String(payload.labState?.labKind || '').trim();
    const cardId = String(payload.cardId || '').trim();
    if (cardId.startsWith('inline_lab:')) return { key: cardId, kind: kind || cardId.slice('inline_lab:'.length), inline: true };
    if (kind) return { key: `lab:${kind}`, kind, inline: false };
    if (cardId) return { key: cardId, kind: cardId, inline: false };
    return null;
}

function outcomeOf(entry) {
    if (entry?.type === 'fsrs.review') {
        const rating = Number(entry.payload?.rating);
        if (!Number.isFinite(rating)) return null;
        return rating >= 3;
    }
    if (entry?.type === 'quest.answer') {
        if (typeof entry.payload?.isCorrect !== 'boolean') return null;
        return entry.payload.isCorrect;
    }
    return null;
}

function rate(correct, count) {
    return count > 0 ? Math.round((correct / count) * 1000) / 1000 : null;
}

function verdictFor(lab, baseline, cfg) {
    if (lab.followupCount < cfg.minSampleForVerdict) return '样本太少，先别下结论';
    if (baseline.accuracy == null || baseline.count < cfg.minSampleForVerdict) {
        return lab.followupAccuracy >= 0.7 ? '用完后答题不错' : '用完后答题仍吃力，可能要换个讲法';
    }
    const diff = lab.followupAccuracy - baseline.accuracy;
    if (diff >= 0.1) return '用完后正确率高于平时';
    if (diff <= -0.1) return '用完后正确率低于平时，可能要换个讲法';
    return '和平时差不多';
}

/**
 * @param {Array<{ts:number,type:string,payload?:object}>} telemetryLog
 * @returns {{ labs: object[], baseline: {count:number, correct:number, accuracy:number|null}, totalLabEvents: number }}
 */
export function summarizeLabEffectiveness(telemetryLog = [], options = {}) {
    const cfg = { ...LAB_EFFECTIVENESS_DEFAULTS, ...options };
    const events = (Array.isArray(telemetryLog) ? telemetryLog : [])
        .filter((e) => e && Number.isFinite(Number(e.ts)))
        .slice()
        .sort((a, b) => Number(a.ts) - Number(b.ts));

    const labs = new Map();
    const baseline = { count: 0, correct: 0, accuracy: null };
    let lastLab = null; // { key, ts }
    let totalLabEvents = 0;

    for (const entry of events) {
        const ts = Number(entry.ts);
        if (entry.type === 'lab.telemetry') {
            const id = labKeyOf(entry);
            if (!id) continue;
            totalLabEvents += 1;
            let lab = labs.get(id.key);
            if (!lab) {
                lab = {
                    labKey: id.key,
                    labKind: id.kind,
                    label: BUILTIN_LAB_LABELS[id.kind] || id.kind,
                    inline: id.inline,
                    interactions: 0,
                    sessions: 0,
                    activeMs: 0,
                    firstAt: ts,
                    lastAt: ts,
                    followupCount: 0,
                    followupCorrect: 0,
                    _sessionStart: ts,
                };
                labs.set(id.key, lab);
                lab.sessions = 1;
            } else if (ts - lab.lastAt > cfg.sessionGapMs) {
                lab.activeMs += Math.max(cfg.minSessionMs, lab.lastAt - lab._sessionStart);
                lab.sessions += 1;
                lab._sessionStart = ts;
            }
            lab.interactions += 1;
            lab.lastAt = ts;
            lastLab = { key: id.key, ts };
            continue;
        }
        const ok = outcomeOf(entry);
        if (ok == null) continue;
        if (lastLab && ts - lastLab.ts <= cfg.followupWindowMs) {
            const lab = labs.get(lastLab.key);
            lab.followupCount += 1;
            if (ok) lab.followupCorrect += 1;
        } else {
            baseline.count += 1;
            if (ok) baseline.correct += 1;
        }
    }
    baseline.accuracy = rate(baseline.correct, baseline.count);

    const out = [...labs.values()].map((lab) => {
        const activeMs = lab.activeMs + Math.max(cfg.minSessionMs, lab.lastAt - lab._sessionStart);
        const summary = {
            labKey: lab.labKey,
            labKind: lab.labKind,
            label: lab.label,
            inline: lab.inline,
            interactions: lab.interactions,
            sessions: lab.sessions,
            activeMinutes: Math.round((activeMs / 60000) * 10) / 10,
            firstAt: lab.firstAt,
            lastAt: lab.lastAt,
            followupCount: lab.followupCount,
            followupCorrect: lab.followupCorrect,
            followupAccuracy: rate(lab.followupCorrect, lab.followupCount),
        };
        summary.verdict = verdictFor(summary, baseline, cfg);
        return summary;
    }).sort((a, b) => b.lastAt - a.lastAt).slice(0, cfg.maxLabs);

    return { labs: out, baseline, totalLabEvents };
}
