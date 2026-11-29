/**
 * Two read-only views over the review record, shown on the review page:
 *
 * - Calibration: how often an answer was right when the student said before
 *   answering that they were sure / half sure / unsure (card.confidenceLog).
 *   A big gap means their sense of "I know this" is off.
 * - Leech cards: cards forgotten again and again (card.lapses). Repeating them
 *   on the same schedule rarely helps; they need to be learned a new way.
 *
 * Pure functions: no I/O, nothing is changed on the cards.
 */

export const LEECH_LAPSE_THRESHOLD = 4;
export const MIN_CALIBRATION_ANSWERS = 5;
const LEVELS = ['high', 'mid', 'low'];

/** Correct means rated 记得 (3) or better. */
function isCorrect(rating) {
    return Number(rating) >= 3;
}

/**
 * @returns {{ total: number, levels: Record<string, { count: number, correct: number, rate: number|null }>, verdict: string, tone: string }}
 * verdict is '' (and tone 'none') until there are MIN_CALIBRATION_ANSWERS answers.
 */
export function summarizeCalibration(cards = [], { minAnswers = MIN_CALIBRATION_ANSWERS } = {}) {
    const levels = Object.fromEntries(LEVELS.map((level) => [level, { count: 0, correct: 0, rate: null }]));
    for (const card of Array.isArray(cards) ? cards : []) {
        for (const entry of Array.isArray(card?.confidenceLog) ? card.confidenceLog : []) {
            const bucket = levels[entry?.confidence];
            if (!bucket || !Number.isFinite(Number(entry?.rating))) continue;
            bucket.count += 1;
            if (isCorrect(entry.rating)) bucket.correct += 1;
        }
    }
    let total = 0;
    for (const bucket of Object.values(levels)) {
        total += bucket.count;
        bucket.rate = bucket.count ? bucket.correct / bucket.count : null;
    }
    const { verdict, tone } = total >= minAnswers ? judge(levels) : { verdict: '', tone: 'none' };
    return { total, levels, verdict, tone };
}

function judge({ high, low }) {
    if (high.count >= 3 && high.rate < 0.7) {
        return { tone: 'over', verdict: '有把握的题错得偏多：觉得会的时候，先在心里把理由说一遍再作答。' };
    }
    if (low.count >= 3 && low.rate >= 0.8) {
        return { tone: 'under', verdict: '没把握的题其实大多答对了，可以更相信自己一点。' };
    }
    if (high.count >= 3 && high.rate >= 0.85) {
        return { tone: 'good', verdict: '你的把握感挺准：觉得会的，基本真会。' };
    }
    return { tone: 'mixed', verdict: '把握感大体靠谱，继续在答题前选一下有没有把握，判断会越来越准。' };
}

/**
 * Cards forgotten at least `threshold` times, most-forgotten first.
 * Example cards are left out because they are not the student's own record.
 */
export function findLeechCards(cards = [], { threshold = LEECH_LAPSE_THRESHOLD, limit = 5, isDemo = () => false } = {}) {
    return (Array.isArray(cards) ? cards : [])
        .filter((card) => Number(card?.lapses || 0) >= threshold && !isDemo(card))
        .sort((a, b) => Number(b.lapses || 0) - Number(a.lapses || 0) || Number(a.dueAt || 0) - Number(b.dueAt || 0))
        .slice(0, Math.max(0, limit))
        .map((card) => {
            const label = String(card.conceptLabel || card.title || '').trim();
            const front = String(card.front || '').trim();
            const lapses = Number(card.lapses || 0);
            const topic = front || label;
            return {
                id: card.id,
                label: label || front.slice(0, 24),
                front,
                subject: card.subject || '',
                lapses,
                prompt: `「${front || label}」这张卡我已经忘了 ${lapses} 次。别再照原样讲：先找出我可能卡在哪一步，`
                    + '换一个生活里的例子重新讲一遍，最后出一道变式题让我试。',
                // 费曼：学生先用自己的话讲，AI 只找漏洞、追问，不直接给标准讲解。
                feynmanPrompt: `我想用自己的话把「${topic}」讲一遍（这张卡我已经忘了 ${lapses} 次）。`
                    + '请你扮演一个没学过的同学：先等我讲完，再指出我讲漏或讲错的地方，用追问帮我补上，先别直接给标准答案。',
                // 变式题：同一个知识点换数字、换情境，一次一道，答完再讲评。
                variantPrompt: `「${topic}」这张卡我已经忘了 ${lapses} 次。请围绕同一个知识点出 3 道变式题，`
                    + '换数字或换情境，从易到难，一次只出一道；等我作答后再讲评并出下一道。',
            };
        });
}
