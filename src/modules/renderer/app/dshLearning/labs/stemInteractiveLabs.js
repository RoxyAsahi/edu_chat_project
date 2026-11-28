/**
 * SVG Interactive STEM Sandboxes:
 *  - Physics Convex Lens Ray-Tracing Optical Bench
 *  - Elementary Chicken-Rabbit Assumption Sandbox
 *  - High School Calculus Tangent Slope & Extremum Sandbox
 */
import { escapeHtml, iconHtml } from '../dshLearningConstants.js';

export function buildOpticsLabSvg(st) {
    const axisY = 124;
    const lensX = 220;
    const pxPerCm = 5.4;
    const f = st.focalLength || 10;
    const u = st.objectDist || 28;
    const objX = Number((lensX - u * pxPerCm).toFixed(1));
    const objH = 34;
    const tipY = axisY - objH;
    const fLeftX = lensX - f * pxPerCm;
    const twoFLeftX = lensX - 2 * f * pxPerCm;
    const fRightX = lensX + f * pxPerCm;
    const twoFRightX = lensX + 2 * f * pxPerCm;

    const yAtX = (x0, y0, x1, y1, targetX) => {
        if (Math.abs(x1 - x0) < 0.001) return y1;
        return y0 + ((y1 - y0) * (targetX - x0)) / (x1 - x0);
    };

    let raysMarkup = '';
    let imageMarkup = '';

    if (st.imageDist === null) {
        const r1EndY = yAtX(lensX, tipY, fRightX, axisY, 426);
        const r2EndY = yAtX(objX, tipY, lensX, axisY, 426);
        raysMarkup = `
            <line x1="${objX}" y1="${tipY}" x2="${lensX}" y2="${tipY}" stroke="#f59e0b" stroke-width="2" />
            <line x1="${lensX}" y1="${tipY}" x2="426" y2="${r1EndY.toFixed(1)}" stroke="#f59e0b" stroke-width="2" />
            <line x1="${objX}" y1="${tipY}" x2="426" y2="${r2EndY.toFixed(1)}" stroke="#2563eb" stroke-width="2" />
        `;
        imageMarkup = `
            <rect x="278" y="42" width="144" height="24" rx="12" fill="rgba(245,158,11,0.16)" stroke="#f59e0b" stroke-width="1" />
            <text x="350" y="58" text-anchor="middle" font-size="11" font-weight="700" class="stem-svg-text--amber">平行光射出 · 无法成像</text>
        `;
    } else if (st.imageDist > 0) {
        const rawImgX = lensX + st.imageDist * pxPerCm;
        const rawImgH = objH * (st.imageDist / u);
        const rawImgTipY = axisY + rawImgH;
        const inBounds = rawImgX <= 414 && rawImgTipY <= 202;

        if (inBounds) {
            const ix = Number(rawImgX.toFixed(1));
            const iy = Number(rawImgTipY.toFixed(1));
            raysMarkup = `
                <line x1="${objX}" y1="${tipY}" x2="${lensX}" y2="${tipY}" stroke="#f59e0b" stroke-width="2" />
                <line x1="${lensX}" y1="${tipY}" x2="${ix}" y2="${iy}" stroke="#f59e0b" stroke-width="2" />
                <line x1="${objX}" y1="${tipY}" x2="${ix}" y2="${iy}" stroke="#2563eb" stroke-width="2" />
            `;
            imageMarkup = `
                <line x1="${ix}" y1="${Math.max(30, axisY - 12)}" x2="${ix}" y2="${Math.min(204, iy + 12)}" stroke="#10b981" stroke-width="3" stroke-linecap="round" opacity="0.32" />
                <line x1="${ix}" y1="${axisY}" x2="${ix}" y2="${iy}" stroke="#10b981" stroke-width="3.5" stroke-linecap="round" />
                <polygon points="${ix},${iy + 5} ${ix - 5},${iy - 5} ${ix + 5},${iy - 5}" fill="#10b981" />
                <text x="${ix}" y="${Math.min(212, iy + 16)}" text-anchor="middle" font-size="10.5" font-weight="700" class="stem-svg-text--green">实像 ${st.magnification}×</text>
            `;
        } else {
            const r1EndY = Math.min(210, Math.max(12, yAtX(lensX, tipY, fRightX, axisY, 426)));
            const r2EndY = Math.min(210, Math.max(12, yAtX(objX, tipY, lensX, axisY, 426)));
            raysMarkup = `
                <line x1="${objX}" y1="${tipY}" x2="${lensX}" y2="${tipY}" stroke="#f59e0b" stroke-width="2" />
                <line x1="${lensX}" y1="${tipY}" x2="426" y2="${r1EndY.toFixed(1)}" stroke="#f59e0b" stroke-width="2" />
                <line x1="${objX}" y1="${tipY}" x2="426" y2="${r2EndY.toFixed(1)}" stroke="#2563eb" stroke-width="2" />
            `;
            imageMarkup = `
                <rect x="278" y="164" width="148" height="24" rx="12" fill="rgba(16,185,129,0.16)" stroke="#10b981" stroke-width="1" />
                <text x="352" y="180" text-anchor="middle" font-size="10.5" font-weight="700" class="stem-svg-text--green">实像在远侧 v=${st.imageDist}cm →</text>
            `;
        }
    } else {
        const r1EndY = Math.min(212, Math.max(12, yAtX(lensX, tipY, fRightX, axisY, 426)));
        const r2EndY = Math.min(212, Math.max(12, yAtX(objX, tipY, lensX, axisY, 426)));
        const rawVx = lensX + st.imageDist * pxPerCm;
        const rawVh = objH * st.magnification;
        const vx = Number(Math.max(28, rawVx).toFixed(1));
        const vTipY = Number(Math.max(58, axisY - Math.min(68, rawVh)).toFixed(1));
        raysMarkup = `
            <line x1="${objX}" y1="${tipY}" x2="${lensX}" y2="${tipY}" stroke="#f59e0b" stroke-width="2" />
            <line x1="${lensX}" y1="${tipY}" x2="426" y2="${r1EndY.toFixed(1)}" stroke="#f59e0b" stroke-width="2" />
            <line x1="${objX}" y1="${tipY}" x2="426" y2="${r2EndY.toFixed(1)}" stroke="#2563eb" stroke-width="2" />
            <line x1="${lensX}" y1="${tipY}" x2="${vx}" y2="${vTipY}" stroke="#a855f7" stroke-width="1.8" stroke-dasharray="5 4" />
            <line x1="${lensX}" y1="${axisY}" x2="${vx}" y2="${vTipY}" stroke="#a855f7" stroke-width="1.8" stroke-dasharray="5 4" />
        `;
        imageMarkup = `
            <line x1="${vx}" y1="${axisY}" x2="${vx}" y2="${vTipY}" stroke="#a855f7" stroke-width="3.2" stroke-dasharray="5 3" stroke-linecap="round" />
            <polygon points="${vx},${vTipY - 5} ${vx - 5},${vTipY + 5} ${vx + 5},${vTipY + 5}" fill="#a855f7" opacity="0.88" />
            <text x="${Math.max(66, vx)}" y="${axisY + 30}" text-anchor="middle" font-size="10.5" font-weight="700" class="stem-svg-text--purple">正立虚像 ${st.magnification}×</text>
            <text x="366" y="96" text-anchor="middle" font-size="11" font-weight="600" class="stem-svg-text--purple">透过透镜直视</text>
        `;
    }

    return `
        <svg viewBox="0 0 440 218" class="optics-lab-svg" role="img" aria-label="凸透镜成像实时光路图">
            <defs>
                <linearGradient id="opticsLensGrad" x1="0%" y1="0%" x2="100%" y2="0%">
                    <stop offset="0%" stop-color="rgba(56,189,248,0.22)" />
                    <stop offset="50%" stop-color="rgba(186,230,253,0.58)" />
                    <stop offset="100%" stop-color="rgba(56,189,248,0.22)" />
                </linearGradient>
            </defs>
            <line x1="16" y1="${axisY}" x2="426" y2="${axisY}" stroke="#94a3b8" stroke-width="1.4" stroke-dasharray="4 3" />
            ${[
                { x: twoFLeftX, lbl: '2F' },
                { x: fLeftX, lbl: 'F' },
                { x: lensX, lbl: 'O' },
                { x: fRightX, lbl: "F'" },
                { x: twoFRightX, lbl: "2F'" },
            ].map((m) => `
                <circle cx="${m.x}" cy="${axisY}" r="2.8" class="stem-svg-dot" />
                <text x="${m.x}" y="${axisY + 15}" text-anchor="middle" font-size="10" font-weight="700" class="stem-svg-text--muted">${m.lbl}</text>
            `).join('')}
            <path d="M ${lensX} 26 Q ${lensX + 16} ${axisY} ${lensX} 204 Q ${lensX - 16} ${axisY} ${lensX} 26 Z" fill="url(#opticsLensGrad)" stroke="#0284c7" stroke-width="2" />
            <line x1="${lensX}" y1="22" x2="${lensX}" y2="208" stroke="rgba(2,132,199,0.28)" stroke-width="1" stroke-dasharray="3 3" />
            ${raysMarkup}
            ${imageMarkup}
            <g class="optics-candle-group" style="cursor:ew-resize">
                <rect x="${objX - 4}" y="${tipY + 11}" width="8" height="${objH - 11}" rx="2.5" fill="#fb923c" stroke="#ea580c" stroke-width="1.2" />
                <path d="M ${objX} ${tipY - 2} C ${objX + 6} ${tipY + 5}, ${objX + 5} ${tipY + 12}, ${objX} ${tipY + 12} C ${objX - 5} ${tipY + 12}, ${objX - 6} ${tipY + 5}, ${objX} ${tipY - 2} Z" fill="#facc15" stroke="#ea580c" stroke-width="1" />
                <circle cx="${objX}" cy="${axisY}" r="4.5" fill="#ea580c" stroke="#ffffff" stroke-width="1.5" />
                <text x="${objX}" y="${tipY - 8}" text-anchor="middle" font-size="10.5" font-weight="700" class="stem-svg-text--orange">蜡烛 u=${u}</text>
            </g>
        </svg>
    `;
}

export function mountOpticsLab({
    documentObj,
    windowObj,
    getEl,
    getOpticsState,
    computeOpticsMetrics,
    setLabGoalState,
    emitLabTelemetry,
}) {
    const host = getEl('opticsLabHost');
    if (!host) return null;
    const slider = getEl('opticsSliderU');

    let lastRenderedU = getOpticsState().objectDist;
    let pendingOpticsRaf = 0;
    let queuedOpticsU = null;

    const commitOpticsU = (nextU) => {
        computeOpticsMetrics(nextU, getOpticsState().focalLength);
        const opticsState = getOpticsState();
        if (opticsState.objectDist === lastRenderedU) {
            return;
        }
        lastRenderedU = opticsState.objectDist;
        if (slider && Number(slider.value) !== opticsState.objectDist) {
            slider.value = String(opticsState.objectDist);
        }
        host.innerHTML = buildOpticsLabSvg(opticsState);
        const vText = opticsState.imageDist === null
            ? '∞（平行光）'
            : (opticsState.imageDist < 0 ? `同侧 ${Math.abs(opticsState.imageDist)} cm` : `${opticsState.imageDist} cm`);
        const setTxt = (id, v) => { const n = getEl(id); if (n) n.textContent = v; };
        setTxt('opticsValU', String(opticsState.objectDist));
        setTxt('opticsMetricU', `物距 u=${opticsState.objectDist}cm`);
        setTxt('opticsMetricV', `像距 v=${vText}`);
        const natEl = getEl('opticsMetricNature');
        if (natEl) {
            natEl.textContent = opticsState.imageNature;
            natEl.className = opticsState.imageDist !== null && opticsState.imageDist < 0
                ? 'optics-badge--virtual'
                : (opticsState.imageDist === null ? 'optics-badge--focal' : 'optics-badge--real');
        }
        const liveFormula = getEl('opticsFormulaLive');
        if (liveFormula) {
            liveFormula.innerHTML = `u=${escapeHtml(opticsState.objectDist)}cm · v=<strong>${escapeHtml(vText)}</strong>${opticsState.magnification ? ` · ${escapeHtml(opticsState.magnification)}×` : ''}`;
        }
        setLabGoalState(getEl('opticsGoalProjector'), opticsState.goalProjector, '拖到 f < u < 2f（10~20cm）观察放大实像');
        setLabGoalState(getEl('opticsGoalMagnifier'), opticsState.goalMagnifier, '拖到 u < f（<10cm）观察正立放大虚像');
        emitLabTelemetry({ ...opticsState }, 160);
    };

    const applyU = (nextU, immediate = false) => {
        if (immediate) {
            if (pendingOpticsRaf) {
                windowObj.cancelAnimationFrame(pendingOpticsRaf);
                pendingOpticsRaf = 0;
            }
            commitOpticsU(nextU);
            return;
        }
        queuedOpticsU = nextU;
        if (!pendingOpticsRaf) {
            pendingOpticsRaf = windowObj.requestAnimationFrame(() => {
                pendingOpticsRaf = 0;
                if (queuedOpticsU !== null) {
                    commitOpticsU(queuedOpticsU);
                }
            });
        }
    };

    const onSliderInput = (e) => applyU(Number(e.target.value));
    slider?.addEventListener('input', onSliderInput);

    const jumpButtons = Array.from(documentObj.querySelectorAll('[data-optics-jump]'));
    const jumpHandlers = jumpButtons.map((btn) => {
        const fn = () => applyU(Number(btn.getAttribute('data-optics-jump') || 15), true);
        btn.addEventListener('click', fn);
        return [btn, fn];
    });

    let draggingCandle = false;
    const updateFromPointer = (e) => {
        const rect = host.getBoundingClientRect();
        if (!rect.width) return;
        const svgX = ((e.clientX - rect.left) / rect.width) * 440;
        const rawU = (220 - svgX) / 5.4;
        const snapped = Math.round(Math.max(4, Math.min(34, rawU)) * 2) / 2;
        applyU(snapped);
    };
    const onPointerDown = (e) => {
        draggingCandle = true;
        host.setPointerCapture?.(e.pointerId);
        updateFromPointer(e);
    };
    const onPointerMove = (e) => {
        if (!draggingCandle) return;
        updateFromPointer(e);
    };
    const onPointerUp = (e) => {
        draggingCandle = false;
        host.releasePointerCapture?.(e.pointerId);
    };
    host.addEventListener('pointerdown', onPointerDown);
    host.addEventListener('pointermove', onPointerMove);
    host.addEventListener('pointerup', onPointerUp);
    host.addEventListener('pointercancel', onPointerUp);

    return () => {
        if (pendingOpticsRaf) windowObj.cancelAnimationFrame(pendingOpticsRaf);
        slider?.removeEventListener('input', onSliderInput);
        jumpHandlers.forEach(([btn, fn]) => btn.removeEventListener('click', fn));
        host.removeEventListener('pointerdown', onPointerDown);
        host.removeEventListener('pointermove', onPointerMove);
        host.removeEventListener('pointerup', onPointerUp);
        host.removeEventListener('pointercancel', onPointerUp);
    };
}

export function buildChickenRabbitSvg(st) {
    const heads = st.totalHeads || 10;
    const rabbits = st.rabbits || 0;
    const target = st.targetLegs || 28;
    const baseLegs = heads * 2;
    const extraLegs = st.totalLegs - baseLegs;
    const cells = Array.from({ length: heads }, (_, idx) => {
        const isRabbit = idx < rabbits;
        const col = idx % 5;
        const row = Math.floor(idx / 5);
        const cx = 18 + col * 82;
        const cy = 16 + row * 72;
        const fill = isRabbit ? 'rgba(16,185,129,0.14)' : 'rgba(245,158,11,0.13)';
        const stroke = isRabbit ? '#10b981' : '#f59e0b';
        const legsBars = isRabbit
            ? `<rect x="${cx + 12}" y="${cy + 46}" width="8" height="7" rx="2" fill="#f59e0b"/>
               <rect x="${cx + 24}" y="${cy + 46}" width="8" height="7" rx="2" fill="#f59e0b"/>
               <rect x="${cx + 40}" y="${cy + 46}" width="8" height="7" rx="2" fill="#10b981"/>
               <rect x="${cx + 52}" y="${cy + 46}" width="8" height="7" rx="2" fill="#10b981"/>`
            : `<rect x="${cx + 24}" y="${cy + 46}" width="8" height="7" rx="2" fill="#f59e0b"/>
               <rect x="${cx + 40}" y="${cy + 46}" width="8" height="7" rx="2" fill="#f59e0b"/>`;
        return `
            <g class="cr-animal-cell" data-cr-animal-kind="${isRabbit ? 'rabbit' : 'chicken'}" style="cursor:pointer">
                <rect x="${cx}" y="${cy}" width="72" height="60" rx="12" fill="${fill}" stroke="${stroke}" stroke-width="1.6"/>
                <text x="${cx + 36}" y="${cy + 25}" text-anchor="middle" font-size="20">${isRabbit ? '🐰' : '🐥'}</text>
                <text x="${cx + 36}" y="${cy + 41}" text-anchor="middle" font-size="9.5" font-weight="700" class="${isRabbit ? 'stem-svg-text--green' : 'stem-svg-text--amber'}">${isRabbit ? '4只脚 (+2)' : '2只脚'}</text>
                ${legsBars}
            </g>
        `;
    }).join('');

    const barMaxW = 396;
    const pctFill = Math.min(1, st.totalLegs / Math.max(target, heads * 4));
    const targetX = 22 + Math.round((target / (heads * 4)) * barMaxW);
    const curW = Math.round(pctFill * barMaxW);
    const barColor = st.totalLegs === target ? '#10b981' : (st.totalLegs < target ? '#f59e0b' : '#ef4444');

    return `
        <svg viewBox="0 0 440 218" class="optics-lab-svg cr-lab-svg" role="img" aria-label="鸡兔同笼假设法可视化实验台">
            ${cells}
            <rect x="22" y="168" width="${barMaxW}" height="14" rx="7" fill="rgba(148,163,184,0.2)"/>
            <rect x="22" y="168" width="${curW}" height="14" rx="7" fill="${barColor}"/>
            <line x1="${targetX}" y1="162" x2="${targetX}" y2="188" stroke="#3b82f6" stroke-width="2.4"/>
            <text x="${targetX}" y="203" text-anchor="middle" font-size="10.5" font-weight="700" class="stem-svg-text--blue">目标 ${target} 脚</text>
            <text x="22" y="203" font-size="10.5" font-weight="700" class="stem-svg-text--muted">全鸡基准 ${baseLegs} 脚 + 换兔补足 ${extraLegs} 脚 = ${st.totalLegs} 脚</text>
        </svg>
    `;
}

export function mountChickenRabbitLab({
    documentObj,
    getEl,
    getChickenRabbitState,
    computeChickenRabbitMetrics,
    setLabGoalState,
    syncIcons,
    emitLabTelemetry,
}) {
    const host = getEl('crLabHost');
    if (!host) return null;
    const slider = getEl('crSliderRabbits');

    let lastRenderedR = getChickenRabbitState().rabbits;
    const applyRabbits = (nextR) => {
        const prev = getChickenRabbitState();
        computeChickenRabbitMetrics(nextR, prev.totalHeads, prev.targetLegs);
        const st = getChickenRabbitState();
        if (st.rabbits === lastRenderedR) return;
        lastRenderedR = st.rabbits;
        if (slider && Number(slider.value) !== st.rabbits) slider.value = String(st.rabbits);
        host.innerHTML = buildChickenRabbitSvg(st);
        const setTxt = (id, v) => { const n = getEl(id); if (n) n.textContent = v; };
        setTxt('crValRabbits', String(st.rabbits));
        const animalsEl = getEl('crMetricAnimals');
        if (animalsEl) {
            animalsEl.innerHTML = `${iconHtml('bird')} ${st.chickens} 只鸡 · ${iconHtml('rabbit')} ${st.rabbits} 只兔`;
            syncIcons(animalsEl);
        }
        setTxt('crMetricLegs', `总脚数 ${st.totalLegs} / ${st.targetLegs}`);
        const diffEl = getEl('crMetricDiff');
        if (diffEl) {
            if (st.legDiff === 0) {
                diffEl.innerHTML = `${iconHtml('check_circle')} 正好 28 只脚`;
                syncIcons(diffEl);
            } else {
                diffEl.textContent = st.legDiff > 0 ? `还差 ${st.legDiff} 只脚` : `多了 ${Math.abs(st.legDiff)} 只脚`;
            }
            diffEl.className = st.legDiff === 0 ? 'optics-badge--real' : 'optics-badge--focal';
        }
        setLabGoalState(getEl('crGoalAllChicken'), st.goalAllChicken, '观察「假设全是鸡（0只兔）」少算 8 只脚');
        setLabGoalState(getEl('crGoalMatched'), st.goalMatched, '调出恰好 28 只脚的鸡兔组合');
        emitLabTelemetry({ ...st }, 150);
    };

    const onSlider = (e) => applyRabbits(Number(e.target.value));
    slider?.addEventListener('input', onSlider);

    const onHostClick = (e) => {
        const cell = e.target instanceof Element ? e.target.closest('[data-cr-animal-kind]') : null;
        if (!cell) return;
        const kind = cell.getAttribute('data-cr-animal-kind');
        applyRabbits(getChickenRabbitState().rabbits + (kind === 'rabbit' ? -1 : 1));
    };
    host.addEventListener('click', onHostClick);

    const jumpBtns = Array.from(documentObj.querySelectorAll('[data-cr-jump]'));
    const deltaBtns = Array.from(documentObj.querySelectorAll('[data-cr-delta]'));
    const handlers = [];
    jumpBtns.forEach((btn) => {
        const fn = () => applyRabbits(Number(btn.getAttribute('data-cr-jump') || 0));
        btn.addEventListener('click', fn);
        handlers.push([btn, fn]);
    });
    deltaBtns.forEach((btn) => {
        const fn = () => applyRabbits(getChickenRabbitState().rabbits + Number(btn.getAttribute('data-cr-delta') || 0));
        btn.addEventListener('click', fn);
        handlers.push([btn, fn]);
    });

    return () => {
        slider?.removeEventListener('input', onSlider);
        host.removeEventListener('click', onHostClick);
        handlers.forEach(([btn, fn]) => btn.removeEventListener('click', fn));
    };
}

export function buildCalculusLabSvg(st) {
    const ox = 220;
    const oy = 118;
    const sx = 84;
    const sy = 56;
    const toSvgX = (x) => ox + x * sx;
    const toSvgY = (y) => oy - y * sy;

    const pts = [];
    for (let i = -230; i <= 230; i += 6) {
        const x = i / 100;
        const y = (x * x * x) / 3 - x;
        const px = toSvgX(x);
        const py = toSvgY(y);
        if (py >= 10 && py <= 208) {
            pts.push(`${px.toFixed(1)},${py.toFixed(1)}`);
        }
    }

    const x0 = st.x0;
    const y0 = (x0 * x0 * x0) / 3 - x0;
    const k = x0 * x0 - 1;
    const p0x = toSvgX(x0);
    const p0y = toSvgY(y0);

    const dx = 0.95 / Math.sqrt(1 + k * k);
    const tx1 = toSvgX(x0 - dx);
    const ty1 = toSvgY(y0 - k * dx);
    const tx2 = toSvgX(x0 + dx);
    const ty2 = toSvgY(y0 + k * dx);

    const tanColor = Math.abs(k) <= 0.08 ? '#f59e0b' : (k > 0 ? '#10b981' : '#ef4444');
    const tanLabel = Math.abs(k) <= 0.08 ? "f'(x₀)=0 (驻点)" : (k > 0 ? `f'=${st.slope} > 0 增` : `f'=${st.slope} < 0 减`);

    return `
        <svg viewBox="0 0 440 218" class="optics-lab-svg calculus-lab-svg" role="img" aria-label="高中数学导数切线斜率动态实验台">
            <line x1="20" y1="${oy}" x2="424" y2="${oy}" stroke="#94a3b8" stroke-width="1.3"/>
            <line x1="${ox}" y1="14" x2="${ox}" y2="206" stroke="#94a3b8" stroke-width="1.3"/>
            <text x="418" y="${oy - 6}" text-anchor="end" font-size="10.5" font-weight="700" class="stem-svg-text--muted">x</text>
            <text x="${ox + 10}" y="22" font-size="10.5" font-weight="700" class="stem-svg-text--muted">y</text>
            ${[-2, -1, 1, 2].map((tick) => `
                <line x1="${toSvgX(tick)}" y1="${oy - 4}" x2="${toSvgX(tick)}" y2="${oy + 4}" stroke="#94a3b8" stroke-width="1.3"/>
                <text x="${toSvgX(tick)}" y="${oy + 15}" text-anchor="middle" font-size="9.5" font-weight="600" class="stem-svg-text--muted">${tick}</text>
            `).join('')}
            <rect x="${toSvgX(-1)}" y="18" width="${toSvgX(1) - toSvgX(-1)}" height="184" fill="rgba(239,68,68,0.06)" stroke="rgba(239,68,68,0.22)" stroke-dasharray="4 3"/>
            <circle cx="${toSvgX(-1)}" cy="${toSvgY(2 / 3)}" r="5" fill="none" stroke="#f59e0b" stroke-width="1.8" stroke-dasharray="3 2"/>
            <text x="${toSvgX(-1)}" y="${toSvgY(2 / 3) - 10}" text-anchor="middle" font-size="9.5" font-weight="700" class="stem-svg-text--amber">极大(-1, ⅔)</text>
            <circle cx="${toSvgX(1)}" cy="${toSvgY(-2 / 3)}" r="5" fill="none" stroke="#f59e0b" stroke-width="1.8" stroke-dasharray="3 2"/>
            <text x="${toSvgX(1)}" y="${toSvgY(-2 / 3) + 17}" text-anchor="middle" font-size="9.5" font-weight="700" class="stem-svg-text--amber">极小(1, -⅔)</text>
            <polyline points="${pts.join(' ')}" fill="none" stroke="#3b82f6" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>
            <line x1="${tx1.toFixed(1)}" y1="${ty1.toFixed(1)}" x2="${tx2.toFixed(1)}" y2="${ty2.toFixed(1)}" stroke="${tanColor}" stroke-width="2.6" stroke-linecap="round"/>
            <line x1="${p0x.toFixed(1)}" y1="${p0y.toFixed(1)}" x2="${p0x.toFixed(1)}" y2="${oy}" stroke="${tanColor}" stroke-width="1.2" stroke-dasharray="3 3" opacity="0.65"/>
            <circle cx="${p0x.toFixed(1)}" cy="${p0y.toFixed(1)}" r="6" fill="${tanColor}" stroke="#ffffff" stroke-width="2" style="cursor:ew-resize"/>
            <text x="${Math.min(378, Math.max(72, p0x)).toFixed(1)}" y="${Math.max(46, Math.min(198, p0y - 12)).toFixed(1)}" text-anchor="middle" font-size="10.5" font-weight="700" fill="${tanColor}">${tanLabel}</text>
        </svg>
    `;
}

export function mountCalculusLab({
    documentObj,
    windowObj,
    getEl,
    getCalculusState,
    computeCalculusMetrics,
    setLabGoalState,
    emitLabTelemetry,
}) {
    const host = getEl('calculusLabHost');
    if (!host) return null;
    const slider = getEl('calcSliderX');

    let lastRenderedX = getCalculusState().x0;
    let pendingCalcRaf = 0;
    let queuedCalcX = null;

    const commitCalcX = (nextX) => {
        computeCalculusMetrics(nextX);
        const st = getCalculusState();
        if (st.x0 === lastRenderedX) return;
        lastRenderedX = st.x0;
        if (slider && Number(slider.value) !== st.x0) slider.value = String(st.x0);
        host.innerHTML = buildCalculusLabSvg(st);
        const setTxt = (id, v) => { const n = getEl(id); if (n) n.textContent = v; };
        setTxt('calcValX', String(st.x0));
        setTxt('calcValSlopeInline', String(st.slope));
        setTxt('calcMetricX', `切点 x₀=${st.x0}`);
        setTxt('calcMetricSlope', `斜率 f'(x₀)=${st.slope}`);
        const trendEl = getEl('calcMetricTrend');
        if (trendEl) {
            trendEl.textContent = st.trend;
            trendEl.className = Math.abs(st.slope) <= 0.08
                ? 'optics-badge--focal'
                : (st.slope > 0 ? 'optics-badge--real' : 'optics-badge--virtual');
        }
        const liveFormula = getEl('calcFormulaLive');
        if (liveFormula) {
            liveFormula.innerHTML = `x₀=${escapeHtml(st.x0)} · f'(x₀)=<strong>${escapeHtml(st.slope)}</strong>`;
        }
        setLabGoalState(getEl('calcGoalStationary'), st.goalStationary, "拖到驻点 x₀ = -1 或 1（金色水平切线 f'=0）");
        setLabGoalState(getEl('calcGoalDecreasing'), st.goalDecreasing, '拖进 (-1, 1) 观察红色负斜率递减段');
        emitLabTelemetry({ ...st }, 150);
    };

    const applyX = (nextX, immediate = false) => {
        if (immediate) {
            if (pendingCalcRaf) {
                windowObj.cancelAnimationFrame(pendingCalcRaf);
                pendingCalcRaf = 0;
            }
            commitCalcX(nextX);
            return;
        }
        queuedCalcX = nextX;
        if (!pendingCalcRaf) {
            pendingCalcRaf = windowObj.requestAnimationFrame(() => {
                pendingCalcRaf = 0;
                if (queuedCalcX !== null) commitCalcX(queuedCalcX);
            });
        }
    };

    const onSlider = (e) => applyX(Number(e.target.value));
    slider?.addEventListener('input', onSlider);

    const jumpBtns = Array.from(documentObj.querySelectorAll('[data-calc-jump]'));
    const handlers = jumpBtns.map((btn) => {
        const fn = () => applyX(Number(btn.getAttribute('data-calc-jump') || 0), true);
        btn.addEventListener('click', fn);
        return [btn, fn];
    });

    let draggingPt = false;
    const updateFromPointer = (e) => {
        const rect = host.getBoundingClientRect();
        if (!rect.width) return;
        const svgX = ((e.clientX - rect.left) / rect.width) * 440;
        const rawX = (svgX - 220) / 84;
        const snapped = Math.round(Math.max(-2.2, Math.min(2.2, rawX)) * 10) / 10;
        applyX(snapped);
    };
    const onPointerDown = (e) => {
        draggingPt = true;
        host.setPointerCapture?.(e.pointerId);
        updateFromPointer(e);
    };
    const onPointerMove = (e) => { if (draggingPt) updateFromPointer(e); };
    const onPointerUp = (e) => { draggingPt = false; host.releasePointerCapture?.(e.pointerId); };

    host.addEventListener('pointerdown', onPointerDown);
    host.addEventListener('pointermove', onPointerMove);
    host.addEventListener('pointerup', onPointerUp);
    host.addEventListener('pointercancel', onPointerUp);

    return () => {
        if (pendingCalcRaf) windowObj.cancelAnimationFrame(pendingCalcRaf);
        slider?.removeEventListener('input', onSlider);
        handlers.forEach(([btn, fn]) => btn.removeEventListener('click', fn));
        host.removeEventListener('pointerdown', onPointerDown);
        host.removeEventListener('pointermove', onPointerMove);
        host.removeEventListener('pointerup', onPointerUp);
        host.removeEventListener('pointercancel', onPointerUp);
    };
}
