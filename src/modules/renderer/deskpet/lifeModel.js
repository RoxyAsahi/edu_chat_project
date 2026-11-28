// Pure life-cycle, idle-to-sleep progression, rapid-tap/head-pat gesture recognition,
// and damped pendulum drag-swing / hop physics for UniStudy DeskPet (ported from VCPChat).

export const ACTION_MS = Object.freeze({
    lookAround: 2200,
    tilt: 1600,
    stretch: 2100,
    hum: 2400,
    yawn: 2400,
    nod: 1900,
    wake: 1400,
    startle: 950,
    poke: 900,
    headTap: 1100,
    pat: 1400,
    sleepPat: 1400,
    annoyed: 1200,
    dizzy: 1800,
    landed: 650,
    cheer: 1300,
});

export const LIFE_FX_SYMBOL = Object.freeze({
    pat: '💕',
    sleepPat: '💕',
    headTap: '✨',
    hum: '♪',
    annoyed: '💢',
    dizzy: '💫',
    startle: '❗',
    cheer: '✨',
});

const HOPS = Object.freeze({
    startle: [0.0, 0.45, 24],
    poke: [0.0, 0.6, 14],
    headTap: [0.0, 0.4, 6],
    landed: [0.0, 1.0, -10],
    annoyed: [0.0, 0.3, 8],
    cheer: [0.05, 0.6, 20],
});

const IDLE_ACTIONS = ['lookAround', 'tilt', 'stretch', 'hum'];
const DROWSY_ACTIONS = ['yawn', 'nod'];
const DROWSY_AFTER_MS = 3 * 60 * 1000;
const ASLEEP_AFTER_MS = 4 * 60 * 1000;

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

function bump(p, a, b) {
    if (p <= a || p >= b) return 0;
    return Math.sin(((p - a) / (b - a)) * Math.PI);
}

export function createLifeMotion({ random = Math.random } = {}) {
    let phase = 'awake';
    let action = null;
    let held = false;
    let swing = 0;
    let swingV = 0;
    let dragVx = 0;

    return {
        setPhase(next) {
            phase = next;
        },
        play(name, ms = ACTION_MS[name] || 1000) {
            action = { name, t: 0, ms, side: random() < 0.5 ? -1 : 1 };
        },
        setHeld(on) {
            held = Boolean(on);
            if (!held) dragVx = 0;
        },
        dragVelocity(vx) {
            dragVx = Number.isFinite(vx) ? vx : 0;
        },
        get settled() {
            return !action && !held && Math.abs(swing) < 0.05 && Math.abs(swingV) < 0.05;
        },
        step(dt) {
            const safeDt = clamp(dt, 0, 0.1);
            let hop = 0;
            if (action) {
                action.t += safeDt;
                const p = action.t / (action.ms / 1000);
                if (p >= 1) {
                    action = null;
                } else {
                    const h = HOPS[action.name];
                    if (h) hop = h[2] * bump(p, h[0], h[1]);
                }
            }
            const push = held ? clamp(-dragVx / 60, -18, 18) : 0;
            swingV += ((push - swing) * 40 - swingV * 6) * safeDt;
            swing += swingV * safeDt;
            return { swing, hop, phase };
        },
    };
}

export function createPetLife({
    onPhase = () => {},
    onAction = () => {},
    onFx = () => {},
    onSleepZzz = () => {},
    now = () => Date.now(),
    random = Math.random,
} = {}) {
    let phase = 'awake';
    let lastInteractionAt = now();
    let dnd = false;
    let tapStreak = [];
    let headRubs = [];
    let lastPatAt = 0;

    function setPhase(next) {
        if (phase === next) return;
        phase = next;
        onPhase(phase);
        onSleepZzz(phase === 'asleep');
    }

    function triggerAction(name) {
        const ms = ACTION_MS[name] || 1000;
        onAction(name, ms);
        if (LIFE_FX_SYMBOL[name]) {
            onFx(LIFE_FX_SYMBOL[name]);
        }
    }

    function wake(startled = false) {
        lastInteractionAt = now();
        if (phase === 'asleep' || phase === 'drowsy') {
            const wasAsleep = phase === 'asleep';
            setPhase('awake');
            if (wasAsleep) {
                triggerAction(startled ? 'startle' : 'wake');
            }
        }
    }

    return {
        get phase() {
            return phase;
        },
        setDnd(value) {
            dnd = Boolean(value);
        },
        noteActivity({ gentle = false } = {}) {
            if (phase === 'asleep' && gentle) {
                wake(false);
                return;
            }
            lastInteractionAt = now();
            if (phase !== 'awake') setPhase('awake');
        },
        recordTap({ isHead = false } = {}) {
            const t = now();
            tapStreak = [...tapStreak.filter((ts) => t - ts < 1800), t];
            if (phase === 'asleep') {
                wake(true);
                return 'startle';
            }
            lastInteractionAt = t;
            if (tapStreak.length >= 6) {
                tapStreak = [];
                triggerAction('dizzy');
                return 'dizzy';
            }
            if (tapStreak.length === 3) {
                triggerAction('annoyed');
                return 'annoyed';
            }
            const act = isHead ? 'headTap' : 'poke';
            triggerAction(act);
            return act;
        },
        recordHeadMove(x) {
            const t = now();
            if (t - lastPatAt < 1800) return false;
            headRubs = [...headRubs.filter((item) => t - item.t < 900), { t, x }];
            if (headRubs.length < 5) return false;
            let reversals = 0;
            let prevDir = 0;
            let travel = 0;
            for (let i = 1; i < headRubs.length; i += 1) {
                const dx = headRubs[i].x - headRubs[i - 1].x;
                travel += Math.abs(dx);
                const dir = dx > 4 ? 1 : dx < -4 ? -1 : 0;
                if (dir && prevDir && dir !== prevDir) reversals += 1;
                if (dir) prevDir = dir;
            }
            if (reversals >= 2 && travel >= 42) {
                headRubs = [];
                lastPatAt = t;
                if (phase === 'asleep') {
                    // Patting while asleep makes the pet smile in its dream without waking up!
                    triggerAction('sleepPat');
                    return 'sleepPat';
                }
                lastInteractionAt = t;
                triggerAction('pat');
                return 'pat';
            }
            return false;
        },
        tickIdle() {
            const elapsed = now() - lastInteractionAt;
            if (elapsed >= ASLEEP_AFTER_MS) {
                setPhase('asleep');
                return 'asleep';
            }
            if (elapsed >= DROWSY_AFTER_MS) {
                setPhase('drowsy');
                if (!dnd && random() < 0.45) {
                    const pick = DROWSY_ACTIONS[Math.floor(random() * DROWSY_ACTIONS.length)];
                    triggerAction(pick);
                    return pick;
                }
                return 'drowsy';
            }
            if (!dnd && elapsed > 12000 && random() < 0.45) {
                const pick = IDLE_ACTIONS[Math.floor(random() * IDLE_ACTIONS.length)];
                triggerAction(pick);
                return pick;
            }
            return 'idle';
        },
        triggerAction,
        wake,
    };
}
