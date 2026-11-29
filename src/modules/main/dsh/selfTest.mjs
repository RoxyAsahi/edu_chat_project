// Closed-book self-test (/exam) and focus session (/focus) rules, kept free of
// file and runtime access so they can be tested on their own.
//
// A paper is built from the learner's own review cards: due cards first, at
// least one weak point when there is one, never two questions on the same
// concept. Short answers become a four-option choice when other cards give
// enough distractors; the rest are answered from memory and graded by a
// normalized match. An answer the match cannot decide is left for the student
// to check against the correct answer.

export const SELF_TEST_DEFAULT_COUNT = 5;
export const SELF_TEST_MAX_COUNT = 10;
export const SELF_TEST_DEFAULT_MINUTES = 10;
// Time when the student gives none: per question type, never under the floor.
export const SELF_TEST_MINUTES_PER_CHOICE = 1;
export const SELF_TEST_MINUTES_PER_RECALL = 2;
export const SELF_TEST_MIN_AUTO_MINUTES = 5;
export const SELF_TEST_MAX_MINUTES = 60;
export const FOCUS_DEFAULT_MINUTES = 25;
export const FOCUS_MAX_MINUTES = 180;
export const FOCUS_STUDY_DAY_MINUTES = 10;

const CHOICE_ANSWER_MAX = 40;
const NUMERIC_TOLERANCE = 0.01;

function clampInt(value, fallback, min, max) {
    const n = Math.round(Number(value));
    if (!Number.isFinite(n) || n <= 0) return { value: fallback, capped: false };
    if (n > max) return { value: max, capped: true };
    return { value: Math.max(min, n), capped: false };
}

export function clampSelfTestCount(value) {
    return clampInt(value, SELF_TEST_DEFAULT_COUNT, 1, SELF_TEST_MAX_COUNT);
}

export function clampSelfTestMinutes(value) {
    return clampInt(value, SELF_TEST_DEFAULT_MINUTES, 1, SELF_TEST_MAX_MINUTES);
}

/** Default time for a paper: 1 minute per choice question, 2 per recall question, at least 5. */
export function suggestSelfTestMinutes(items = []) {
    const list = Array.isArray(items) ? items : [];
    const raw = list.reduce((sum, item) => sum + (item?.type === 'choice' ? SELF_TEST_MINUTES_PER_CHOICE : SELF_TEST_MINUTES_PER_RECALL), 0);
    return Math.min(SELF_TEST_MAX_MINUTES, Math.max(SELF_TEST_MIN_AUTO_MINUTES, raw));
}

export function isUntimedRequest(options = {}) {
    if (options.untimed === true) return true;
    const m = String(options.minutes ?? '').trim().toLowerCase();
    return m === 'none' || m === '不计时' || m === '不限时';
}

export function clampFocusMinutes(value) {
    return clampInt(value, FOCUS_DEFAULT_MINUTES, 1, FOCUS_MAX_MINUTES).value;
}

export function isDemoCardLike(card) {
    return card?.demo === true || String(card?.id || '').startsWith('seed_fsrs_');
}

function isWeakCard(card) {
    return Number(card?.lapses || 0) > 0
        || (Array.isArray(card?.misconceptionTags) && card.misconceptionTags.length > 0)
        || card?.state === 'relearning';
}

function cardMatchesScope(card, scope) {
    const want = String(scope || '').trim().toLowerCase();
    if (!want) return true;
    return [card.conceptLabel, card.front, card.back, card.subject, card.conceptId]
        .some((field) => String(field || '').toLowerCase().includes(want));
}

// Small seeded generator so the same paper id always gives the same options.
function seededRandom(seed) {
    let h = 2166136261;
    for (const ch of String(seed)) h = Math.imul(h ^ ch.codePointAt(0), 16777619) >>> 0;
    return () => {
        h = Math.imul(h ^ (h >>> 15), 2246822507) >>> 0;
        h = Math.imul(h ^ (h >>> 13), 3266489909) >>> 0;
        h ^= h >>> 16;
        return (h >>> 0) / 4294967296;
    };
}

function shuffled(list, random) {
    const out = [...list];
    for (let i = out.length - 1; i > 0; i -= 1) {
        const j = Math.floor(random() * (i + 1));
        [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
}

function conceptKey(card) {
    return String(card.conceptId || card.front || card.id);
}

/**
 * Picks cards for a paper. `avoidCardIds` (questions already used today) are
 * used only when there are not enough other cards.
 */
export function pickSelfTestCards(cards, { count = SELF_TEST_DEFAULT_COUNT, avoidCardIds = [], now = Date.now() } = {}) {
    const avoid = new Set(avoidCardIds);
    const byPriority = (a, b) => {
        const dueA = Number(a.dueAt || 0) <= now;
        const dueB = Number(b.dueAt || 0) <= now;
        if (dueA !== dueB) return dueA ? -1 : 1;
        if (dueA) return Number(a.dueAt || 0) - Number(b.dueAt || 0);
        const weakA = isWeakCard(a);
        const weakB = isWeakCard(b);
        if (weakA !== weakB) return weakA ? -1 : 1;
        return Number(a.dueAt || 0) - Number(b.dueAt || 0);
    };
    const fresh = cards.filter((c) => !avoid.has(c.id)).sort(byPriority);
    const reused = cards.filter((c) => avoid.has(c.id)).sort(byPriority);
    const picked = [];
    const concepts = new Set();
    const take = (card) => {
        const key = conceptKey(card);
        if (concepts.has(key) || picked.length >= count) return;
        concepts.add(key);
        picked.push(card);
    };
    // One weak point first, so a paper of due cards still checks a known gap.
    const weak = [...fresh, ...reused].find(isWeakCard);
    if (weak) take(weak);
    for (const card of fresh) take(card);
    for (const card of reused) take(card);
    // Keep the weak point in its priority place rather than always first.
    return picked.sort(byPriority);
}

function buildItem(card, index, pool, random) {
    const prompt = String(card.front || '').trim();
    const answer = String(card.back || '').trim();
    const item = {
        itemId: `q${index + 1}`,
        cardId: card.id,
        conceptId: card.conceptId || '',
        conceptLabel: card.conceptLabel || '',
        subject: card.subject || '',
        prompt,
        answer,
        type: 'recall',
    };
    if (answer && answer.length <= CHOICE_ANSWER_MAX) {
        const seen = new Set([normalizeRecallAnswer(answer)]);
        const distractors = [];
        for (const other of shuffled(pool, random)) {
            const back = String(other.back || '').trim();
            const key = normalizeRecallAnswer(back);
            if (!back || back.length > CHOICE_ANSWER_MAX || seen.has(key) || conceptKey(other) === conceptKey(card)) continue;
            seen.add(key);
            distractors.push(back);
            if (distractors.length === 3) break;
        }
        if (distractors.length === 3) {
            const options = shuffled([answer, ...distractors], random);
            item.type = 'choice';
            item.options = options;
            item.correctIndex = options.indexOf(answer);
        }
    }
    return item;
}

/**
 * Builds a paper from review cards. Returns `{ isEmpty, reason }` when there is
 * nothing to test: 'no-cards' (start with a pretest) or 'scope-miss' (offer all
 * subjects).
 */
export function buildSelfTestPaper(cards, options = {}) {
    const now = Number(options.now) || Date.now();
    const inSubject = typeof options.inSubject === 'function' ? options.inSubject : () => true;
    const countLimit = clampSelfTestCount(options.count);
    const untimed = isUntimedRequest(options);
    const minutesGiven = !untimed && Number(options.minutes) > 0;
    const minuteLimit = clampSelfTestMinutes(minutesGiven ? options.minutes : undefined);
    const usable = (Array.isArray(cards) ? cards : []).filter((card) => (
        card && card.id && String(card.front || '').trim() && String(card.back || '').trim()
        && !(options.excludeDemo !== false && isDemoCardLike(card))
        && inSubject(card.subject)
    ));
    if (!usable.length) return { isEmpty: true, reason: 'no-cards' };
    const scope = String(options.scope || '').trim();
    const scoped = usable.filter((card) => cardMatchesScope(card, scope));
    if (!scoped.length) return { isEmpty: true, reason: 'scope-miss', scope };

    const id = options.id || `exam_${now.toString(36)}`;
    const random = seededRandom(id);
    const picked = pickSelfTestCards(scoped, { count: countLimit.value, avoidCardIds: options.avoidCardIds, now });
    const items = picked.map((card, index) => buildItem(card, index, usable, random));
    const notices = [];
    if (countLimit.capped) notices.push(`一次最多 ${SELF_TEST_MAX_COUNT} 道题，已按 ${SELF_TEST_MAX_COUNT} 道出卷。`);
    const minutes = untimed ? null : (minutesGiven ? minuteLimit.value : suggestSelfTestMinutes(items));
    if (minutesGiven && minuteLimit.capped) notices.push(`一次最多 ${SELF_TEST_MAX_MINUTES} 分钟，已按 ${SELF_TEST_MAX_MINUTES} 分钟计时。`);
    if (items.length < countLimit.value) notices.push(`可用的题只有 ${items.length} 道，这次就考这些。`);
    return {
        isEmpty: false,
        id,
        createdAt: now,
        scope,
        minutes,
        untimed,
        endsAt: untimed ? null : now + minutes * 60 * 1000,
        items,
        notices,
    };
}

/** The paper as the renderer may see it during the test: no answers. */
export function stripPaperForRenderer(paper) {
    if (!paper) return null;
    return {
        id: paper.id,
        createdAt: paper.createdAt,
        scope: paper.scope || '',
        subject: paper.subject || '',
        minutes: paper.minutes,
        untimed: paper.untimed === true,
        endsAt: paper.endsAt,
        status: paper.status || 'active',
        notices: paper.notices || [],
        answers: paper.answers || {},
        items: (paper.items || []).map((item) => ({
            itemId: item.itemId,
            conceptLabel: item.conceptLabel,
            subject: item.subject,
            prompt: item.prompt,
            type: item.type,
            ...(item.type === 'choice' ? { options: [...item.options] } : {}),
        })),
    };
}

/** Lower-case, full-width folded, π spelled one way, spacing and punctuation dropped. */
export function normalizeRecallAnswer(text) {
    return String(text ?? '')
        .normalize('NFKC')
        .toLowerCase()
        .replace(/\\pi(?![a-z])|(?<![a-z])pi(?![a-z])|圆周率/g, 'π')
        .replace(/^(?:答案?[:：]|约|大约|≈)/, '')
        // Decimal points stay; a trailing full stop is dropped below.
        .replace(/[\s。,，、;；:：!！?？"'“”‘’()（）[\]【】{}$]/g, '')
        .replace(/\.$/, '')
        .replace(/^(?:约|大约|≈)/, '');
}

const PI = Math.PI;

/** Numeric value of answers like "37.7", "12π", "12*π", "3/4", "-2"; NaN otherwise. */
export function numericValue(text) {
    const s = normalizeRecallAnswer(text).replace(/[×*·]/g, '');
    const frac = s.match(/^(-?\d+(?:\.\d+)?)\/(\d+(?:\.\d+)?)$/);
    if (frac) return Number(frac[2]) ? Number(frac[1]) / Number(frac[2]) : Number.NaN;
    const piForm = s.match(/^(-?\d+(?:\.\d+)?)?π$/);
    if (piForm) return (piForm[1] === undefined ? 1 : Number(piForm[1])) * PI;
    const plain = s.match(/^-?\d+(?:\.\d+)?$/);
    return plain ? Number(s) : Number.NaN;
}

/**
 * Grades one answer. Returns 'correct', 'wrong', or 'unsure' (a recall answer
 * the match cannot decide, for the student to check).
 */
export function gradeAnswer(item, response = {}) {
    if (!item) return 'wrong';
    if (item.type === 'choice') {
        const picked = Number(response.selectedIndex);
        if (!Number.isInteger(picked) || picked < 0) return 'wrong';
        return picked === item.correctIndex ? 'correct' : 'wrong';
    }
    const given = normalizeRecallAnswer(response.text);
    if (!given) return 'wrong';
    const want = normalizeRecallAnswer(item.answer);
    if (!want) return 'unsure';
    if (given === want) return 'correct';
    const a = numericValue(response.text);
    const b = numericValue(item.answer);
    if (Number.isFinite(a) && Number.isFinite(b)) {
        const scale = Math.max(Math.abs(b), 1e-9);
        return Math.abs(a - b) / scale <= NUMERIC_TOLERANCE ? 'correct' : 'wrong';
    }
    // A short answer contained in a longer written one ("体积是 12π") counts
    // only when it is the one clear answer given; anything else is left to the student.
    if (want.length >= 2 && isSingleClearContainment(given, want)) return 'correct';
    return 'unsure';
}

const NEGATION_RE = /不是|不对|不等于|不为|并非|而非|错误|不可能|没有|≠|!=/;
const ALTERNATIVE_RE = /或|还是|\//;
const NUMBER_TOKEN_RE = /\d|π/;

/**
 * True when `want` appears exactly once in `given` and nothing around it
 * negates it ("不是12π"), offers alternatives ("12π或24π") or gives other
 * numbers ("6π 12π 24π").
 */
export function isSingleClearContainment(given, want) {
    const first = given.indexOf(want);
    if (first < 0 || given.indexOf(want, first + 1) >= 0) return false;
    const rest = given.slice(0, first) + ' ' + given.slice(first + want.length);
    if (NEGATION_RE.test(given)) return false;
    if (ALTERNATIVE_RE.test(rest)) return false;
    if (NUMBER_TOKEN_RE.test(want) && NUMBER_TOKEN_RE.test(rest)) return false;
    return true;
}

/** FSRS rating for a graded answer: wrong is Again, a low-confidence right is Hard. */
export function ratingFor(correct, confidence) {
    if (!correct) return 1;
    return confidence === 'low' ? 2 : 3;
}

/** Minutes actually focused, never more than planned. */
export function focusedMinutes(session, endAt) {
    if (!session) return 0;
    const planned = clampFocusMinutes(session.plannedMinutes) * 60 * 1000;
    // While paused the clock stopped at pausedAt; endsAt is moved forward on resume.
    const end = session.status === 'paused' && session.pausedAt
        ? Number(session.pausedAt)
        : Math.min(Number(endAt) || Date.now(), Number(session.endsAt) || Infinity);
    const paused = Number(session.pausedMs || 0);
    const spent = Math.max(0, end - Number(session.startedAt || end) - paused);
    return Math.round(Math.min(planned, spent) / 60000);
}

export function focusCountsAsStudyDay(minutes) {
    return Number(minutes) >= FOCUS_STUDY_DAY_MINUTES;
}
