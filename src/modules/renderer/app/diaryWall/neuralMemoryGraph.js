/**
 * UniStudy Cognitive Active Memory — Interactive Canvas Neural Association Graph
 * Inspired by VCPChat Memomodules/memo-graph.js, refined with Grokbot × DeepSeek Harness aesthetics.
 * Zero external dependencies; auto-settles simulation loop to 0% idle CPU.
 */

function clamp(v, min, max) {
    return Math.max(min, Math.min(max, v));
}

function getThemePalette(isDark) {
    if (isDark) {
        return {
            bg: '#0f1218',
            grid: 'rgba(148, 163, 184, 0.06)',
            edgeDefault: 'rgba(148, 163, 184, 0.22)',
            edgeAnchor: 'rgba(129, 140, 248, 0.55)',
            edgeHop1: '#818cf8',
            edgeHop2: '#38bdf8',
            edgeHop3: 'rgba(56, 189, 248, 0.45)',
            conceptFill: '#4f46e5',
            conceptStrongFill: '#6366f1',
            conceptStroke: '#c7d2fe',
            misconceptionFill: '#f59e0b',
            resolvedFill: '#10b981',
            insightFill: '#a855f7',
            episodeFill: '#3b82f6',
            preferenceFill: '#06b6d4',
            text: '#e2e8f0',
            textDim: 'rgba(226, 232, 240, 0.35)',
            labelBg: 'rgba(15, 18, 24, 0.78)',
            ringHighlight: '#f8fafc',
        };
    }
    return {
        bg: '#f8fafc',
        grid: 'rgba(15, 23, 42, 0.05)',
        edgeDefault: 'rgba(100, 116, 139, 0.24)',
        edgeAnchor: 'rgba(79, 70, 229, 0.48)',
        edgeHop1: '#4f46e5',
        edgeHop2: '#0284c7',
        edgeHop3: 'rgba(2, 132, 199, 0.42)',
        conceptFill: '#4f46e5',
        conceptStrongFill: '#4338ca',
        conceptStroke: '#eef2ff',
        misconceptionFill: '#d97706',
        resolvedFill: '#059669',
        insightFill: '#7c3aed',
        episodeFill: '#2563eb',
        preferenceFill: '#0891b2',
        text: '#0f172a',
        textDim: 'rgba(15, 23, 42, 0.28)',
        labelBg: 'rgba(248, 250, 252, 0.86)',
        ringHighlight: '#1e293b',
    };
}

function getNodeBaseColor(node, palette) {
    if (node.nodeType === 'concept') {
        return node.strongAnchor ? palette.conceptStrongFill : palette.conceptFill;
    }
    if (node.lifecycleStatus === 'resolved') return palette.resolvedFill;
    if (node.memoryKind === 'misconception') return palette.misconceptionFill;
    if (node.memoryKind === 'insight') return palette.insightFill;
    if (node.memoryKind === 'preference') return palette.preferenceFill;
    return palette.episodeFill;
}

function computeBfsHops(startId, edges = [], maxHops = 3) {
    const adj = new Map();
    for (const e of edges) {
        if (!adj.has(e.source)) adj.set(e.source, []);
        if (!adj.has(e.target)) adj.set(e.target, []);
        adj.get(e.source).push(e.target);
        adj.get(e.target).push(e.source);
    }

    const hops = new Map([[startId, 0]]);
    const queue = [startId];
    while (queue.length > 0) {
        const curr = queue.shift();
        const dist = hops.get(curr);
        if (dist >= maxHops) continue;
        for (const next of adj.get(curr) || []) {
            if (!hops.has(next)) {
                hops.set(next, dist + 1);
                queue.push(next);
            }
        }
    }
    return hops;
}

export function createNeuralMemoryGraph(options = {}) {
    const canvas = options.canvas;
    const documentObj = options.documentObj || document;
    const windowObj = options.windowObj || window;
    const onSelectNode = typeof options.onSelectNode === 'function' ? options.onSelectNode : () => {};

    const state = {
        nodes: [],
        edges: [],
        nodeMap: new Map(),
        transform: { x: 0, y: 0, scale: 1 },
        selectedId: '',
        hoveredId: '',
        hopMap: new Map(),
        pulsePhase: 0,
        pulseFramesRemaining: 0,
        draggingNode: null,
        isPanning: false,
        lastPointer: { x: 0, y: 0 },
        pointerMoved: false,
        simAlpha: 0,
        rafId: 0,
        width: 640,
        height: 420,
        destroyed: false,
    };

    function isDarkTheme() {
        return documentObj?.body?.classList?.contains('dark-theme') === true;
    }

    function resizeCanvas() {
        if (!canvas) return;
        const rect = canvas.getBoundingClientRect();
        const w = Math.max(320, Math.floor(rect.width || canvas.parentElement?.clientWidth || 640));
        const h = Math.max(300, Math.floor(rect.height || canvas.parentElement?.clientHeight || 420));
        const dpr = clamp(windowObj?.devicePixelRatio || 1, 1, 2);
        state.width = w;
        state.height = h;
        canvas.width = Math.floor(w * dpr);
        canvas.height = Math.floor(h * dpr);
        const ctx = canvas.getContext('2d');
        if (ctx) {
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        }
        draw();
    }

    function screenToWorld(sx, sy) {
        return {
            x: (sx - state.width / 2 - state.transform.x) / state.transform.scale,
            y: (sy - state.height / 2 - state.transform.y) / state.transform.scale,
        };
    }

    function hitTest(sx, sy) {
        const pt = screenToWorld(sx, sy);
        for (let i = state.nodes.length - 1; i >= 0; i -= 1) {
            const n = state.nodes[i];
            const dx = pt.x - n.x;
            const dy = pt.y - n.y;
            const hitR = n.radius + 7;
            if (dx * dx + dy * dy <= hitR * hitR) {
                return n;
            }
        }
        return null;
    }

    function setData(snapshot = {}) {
        const rawNodes = Array.isArray(snapshot.nodes) ? snapshot.nodes : [];
        const rawEdges = Array.isArray(snapshot.edges) ? snapshot.edges : [];
        const prevCoords = new Map(state.nodes.map((n) => [n.id, { x: n.x, y: n.y }]));

        const conceptNodes = rawNodes.filter((n) => n.nodeType === 'concept');
        const memoryNodes = rawNodes.filter((n) => n.nodeType !== 'concept');
        const innerR = Math.min(state.width, state.height) * 0.28;
        const outerR = Math.min(state.width, state.height) * 0.44;

        state.nodes = rawNodes.map((n) => {
            const prev = prevCoords.get(n.id);
            let x = prev?.x;
            let y = prev?.y;
            if (!Number.isFinite(x) || !Number.isFinite(y)) {
                if (n.nodeType === 'concept') {
                    const idx = conceptNodes.indexOf(n);
                    const angle = (idx / Math.max(1, conceptNodes.length)) * Math.PI * 2;
                    x = Math.cos(angle) * innerR;
                    y = Math.sin(angle) * innerR;
                } else {
                    const idx = memoryNodes.indexOf(n);
                    const angle = (idx / Math.max(1, memoryNodes.length)) * Math.PI * 2 + 0.3;
                    x = Math.cos(angle) * outerR;
                    y = Math.sin(angle) * outerR;
                }
            }
            const radius = n.nodeType === 'concept'
                ? clamp(8 + Math.sqrt(Number(n.occurrences || 1)) * 2.5 + (n.strongAnchor ? 3 : 0), 9, 19)
                : clamp(7 + Math.sqrt(Number(n.recallCount || 0) + 1) * 2.2, 8, 16);
            return {
                ...n,
                x,
                y,
                vx: 0,
                vy: 0,
                radius,
            };
        });

        state.nodeMap = new Map(state.nodes.map((n) => [n.id, n]));
        state.edges = rawEdges.filter((e) => state.nodeMap.has(e.source) && state.nodeMap.has(e.target));

        if (state.selectedId && !state.nodeMap.has(state.selectedId)) {
            state.selectedId = '';
            state.hopMap = new Map();
        } else if (state.selectedId) {
            state.hopMap = computeBfsHops(state.selectedId, state.edges, 3);
        }

        state.simAlpha = 1.0;
        scheduleTick();
    }

    function selectNodeById(nodeId = '') {
        if (!nodeId || !state.nodeMap.has(nodeId)) {
            state.selectedId = '';
            state.hopMap = new Map();
            onSelectNode(null, []);
            draw();
            return;
        }
        state.selectedId = nodeId;
        state.hopMap = computeBfsHops(nodeId, state.edges, 3);
        state.pulsePhase = 0;
        state.pulseFramesRemaining = 42;

        const target = state.nodeMap.get(nodeId);
        const neighbors = [...state.hopMap.entries()]
            .filter(([id, hop]) => id !== nodeId && hop > 0)
            .map(([id, hop]) => ({ node: state.nodeMap.get(id), hop }))
            .filter((item) => Boolean(item.node))
            .sort((a, b) => a.hop - b.hop);

        onSelectNode(target, neighbors);
        scheduleTick();
    }

    function resetView() {
        state.transform = { x: 0, y: 0, scale: 1 };
        draw();
    }

    function stepSimulation() {
        const nodes = state.nodes;
        const count = nodes.length;
        if (count === 0) return;

        const repulsion = count > 50 ? 2200 : 3800;
        const springLen = count > 50 ? 112 : 142;
        const centerPull = 0.0075;
        const damping = 0.82;

        for (let i = 0; i < count; i += 1) {
            const a = nodes[i];
            if (a === state.draggingNode) continue;
            a.vx -= a.x * centerPull * state.simAlpha;
            a.vy -= a.y * centerPull * state.simAlpha;

            for (let j = i + 1; j < count; j += 1) {
                const b = nodes[j];
                const dx = a.x - b.x;
                const dy = a.y - b.y;
                const distSq = dx * dx + dy * dy + 24;
                const dist = Math.sqrt(distSq);
                const force = (repulsion / distSq) * state.simAlpha;
                const fx = (dx / dist) * force;
                const fy = (dy / dist) * force;
                if (a !== state.draggingNode) {
                    a.vx += fx;
                    a.vy += fy;
                }
                if (b !== state.draggingNode) {
                    b.vx -= fx;
                    b.vy -= fy;
                }
            }
        }

        for (const edge of state.edges) {
            const a = state.nodeMap.get(edge.source);
            const b = state.nodeMap.get(edge.target);
            if (!a || !b) continue;
            const dx = b.x - a.x;
            const dy = b.y - a.y;
            const dist = Math.sqrt(dx * dx + dy * dy) || 1;
            const targetLen = edge.type === 'strong-anchor' ? springLen * 0.78 : springLen;
            const k = (edge.type === 'strong-anchor' ? 0.045 : 0.028) * state.simAlpha;
            const f = (dist - targetLen) * k;
            const fx = (dx / dist) * f;
            const fy = (dy / dist) * f;
            if (a !== state.draggingNode) {
                a.vx += fx;
                a.vy += fy;
            }
            if (b !== state.draggingNode) {
                b.vx -= fx;
                b.vy -= fy;
            }
        }

        for (const n of nodes) {
            if (n === state.draggingNode) continue;
            n.vx *= damping;
            n.vy *= damping;
            n.x = clamp(n.x + n.vx, -680, 680);
            n.y = clamp(n.y + n.vy, -480, 480);
        }

        state.simAlpha *= 0.94;
        if (state.simAlpha < 0.015) {
            state.simAlpha = 0;
        }
    }

    function draw() {
        if (!canvas || state.destroyed) return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        const palette = getThemePalette(isDarkTheme());
        const w = state.width;
        const h = state.height;

        ctx.clearRect(0, 0, w, h);
        ctx.fillStyle = palette.bg;
        ctx.fillRect(0, 0, w, h);

        // Subtle dotted engineering grid
        ctx.save();
        ctx.fillStyle = palette.grid;
        const step = 28;
        for (let gx = (state.transform.x % step + step) % step; gx < w; gx += step) {
            for (let gy = (state.transform.y % step + step) % step; gy < h; gy += step) {
                ctx.fillRect(gx, gy, 1.5, 1.5);
            }
        }
        ctx.restore();

        ctx.save();
        ctx.translate(w / 2 + state.transform.x, h / 2 + state.transform.y);
        ctx.scale(state.transform.scale, state.transform.scale);

        const hasSelection = Boolean(state.selectedId && state.hopMap.size > 0);

        // 1. Draw edges
        for (const edge of state.edges) {
            const a = state.nodeMap.get(edge.source);
            const b = state.nodeMap.get(edge.target);
            if (!a || !b) continue;

            const hopA = state.hopMap.get(edge.source);
            const hopB = state.hopMap.get(edge.target);
            const activeEdge = hasSelection && hopA !== undefined && hopB !== undefined;
            const maxHop = activeEdge ? Math.max(hopA, hopB) : 99;

            ctx.save();
            ctx.beginPath();
            ctx.moveTo(a.x, a.y);
            ctx.lineTo(b.x, b.y);

            if (activeEdge) {
                if (maxHop === 1) {
                    ctx.strokeStyle = palette.edgeHop1;
                    ctx.lineWidth = edge.type === 'strong-anchor' ? 2.6 : 2.0;
                } else if (maxHop === 2) {
                    ctx.strokeStyle = palette.edgeHop2;
                    ctx.lineWidth = 1.6;
                    ctx.setLineDash([5, 4]);
                } else {
                    ctx.strokeStyle = palette.edgeHop3;
                    ctx.lineWidth = 1.2;
                    ctx.setLineDash([3, 5]);
                }
            } else {
                ctx.globalAlpha = hasSelection ? 0.14 : 0.85;
                ctx.strokeStyle = edge.type === 'strong-anchor' ? palette.edgeAnchor : palette.edgeDefault;
                ctx.lineWidth = edge.type === 'strong-anchor' ? 1.8 : 1.1;
            }
            ctx.stroke();
            ctx.restore();
        }

        // 2. Draw animated TagWave propagation pulse from selected node
        if (hasSelection && state.pulseFramesRemaining > 0) {
            const center = state.nodeMap.get(state.selectedId);
            if (center) {
                const progress = 1 - state.pulseFramesRemaining / 42;
                const waveR = center.radius + progress * 140;
                ctx.save();
                ctx.beginPath();
                ctx.arc(center.x, center.y, waveR, 0, Math.PI * 2);
                ctx.strokeStyle = palette.edgeHop1;
                ctx.globalAlpha = (1 - progress) * 0.48;
                ctx.lineWidth = 2.2;
                ctx.stroke();
                ctx.restore();
            }
        }

        // 3. Draw nodes
        for (const n of state.nodes) {
            const hop = state.hopMap.get(n.id);
            const dimmed = hasSelection && hop === undefined;
            const isSelected = n.id === state.selectedId;
            const isHovered = n.id === state.hoveredId;
            const fill = getNodeBaseColor(n, palette);

            ctx.save();
            ctx.globalAlpha = dimmed ? 0.18 : 1;

            if (n.nodeType === 'concept') {
                // Diamond glyph for concept/anchor hubs
                const r = n.radius + (isSelected ? 2.5 : (isHovered ? 1.5 : 0));
                ctx.beginPath();
                ctx.moveTo(n.x, n.y - r);
                ctx.lineTo(n.x + r, n.y);
                ctx.lineTo(n.x, n.y + r);
                ctx.lineTo(n.x - r, n.y);
                ctx.closePath();
                ctx.fillStyle = fill;
                ctx.fill();
                ctx.lineWidth = n.strongAnchor || isSelected ? 2.4 : 1.4;
                ctx.strokeStyle = isSelected ? palette.ringHighlight : palette.conceptStroke;
                ctx.stroke();
            } else {
                // Circle glyph for memory items + optional FSRS retention arc
                const r = n.radius + (isSelected ? 2.5 : (isHovered ? 1.5 : 0));
                ctx.beginPath();
                ctx.arc(n.x, n.y, r, 0, Math.PI * 2);
                ctx.fillStyle = fill;
                ctx.fill();
                if (isSelected || isHovered) {
                    ctx.lineWidth = 2.4;
                    ctx.strokeStyle = palette.ringHighlight;
                    ctx.stroke();
                }

                // FSRS Retrievability ring (when linked)
                if (Number.isFinite(Number(n.retrievability))) {
                    const ret = clamp(Number(n.retrievability), 0.05, 1);
                    ctx.beginPath();
                    ctx.arc(n.x, n.y, r + 3.5, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * ret);
                    ctx.strokeStyle = ret < 0.72 ? palette.misconceptionFill : palette.resolvedFill;
                    ctx.lineWidth = 2;
                    ctx.stroke();
                }
            }

            // Label rendering (always for concepts, selected, hovered, or 1-hop neighbors)
            const showLabel = n.nodeType === 'concept' || isSelected || isHovered || (hasSelection && hop <= 1) || state.nodes.length <= 24;
            if (showLabel) {
                const label = String(n.label || '').slice(0, 14);
                ctx.font = `${isSelected || n.strongAnchor ? '600' : '500'} 11px system-ui, -apple-system, "Segoe UI", sans-serif`;
                ctx.textAlign = 'center';
                ctx.textBaseline = 'top';
                const textW = ctx.measureText(label).width;
                const ly = n.y + n.radius + 5;
                ctx.fillStyle = palette.labelBg;
                ctx.fillRect(n.x - textW / 2 - 4, ly - 1, textW + 8, 15);
                ctx.fillStyle = dimmed ? palette.textDim : palette.text;
                ctx.fillText(label, n.x, ly + 1);
            }

            ctx.restore();
        }

        ctx.restore();
    }

    function tick() {
        state.rafId = 0;
        if (state.destroyed) return;
        if (state.simAlpha > 0) {
            stepSimulation();
        }
        if (state.pulseFramesRemaining > 0) {
            state.pulseFramesRemaining -= 1;
        }
        draw();
        if (state.simAlpha > 0 || state.pulseFramesRemaining > 0) {
            scheduleTick();
        }
    }

    function scheduleTick() {
        if (!state.rafId && !state.destroyed && typeof windowObj?.requestAnimationFrame === 'function') {
            state.rafId = windowObj.requestAnimationFrame(tick);
        } else if (!state.rafId && !state.destroyed) {
            draw();
        }
    }

    function getPointerPos(event) {
        const rect = canvas.getBoundingClientRect();
        return {
            x: event.clientX - rect.left,
            y: event.clientY - rect.top,
        };
    }

    function onMouseDown(event) {
        const pos = getPointerPos(event);
        state.lastPointer = pos;
        state.pointerMoved = false;
        const hit = hitTest(pos.x, pos.y);
        if (hit) {
            state.draggingNode = hit;
            canvas.style.cursor = 'grabbing';
        } else {
            state.isPanning = true;
            canvas.style.cursor = 'grabbing';
        }
    }

    function onMouseMove(event) {
        const pos = getPointerPos(event);
        const dx = pos.x - state.lastPointer.x;
        const dy = pos.y - state.lastPointer.y;
        if (Math.abs(dx) > 2 || Math.abs(dy) > 2) {
            state.pointerMoved = true;
        }
        state.lastPointer = pos;

        if (state.draggingNode) {
            const world = screenToWorld(pos.x, pos.y);
            state.draggingNode.x = world.x;
            state.draggingNode.y = world.y;
            state.draggingNode.vx = 0;
            state.draggingNode.vy = 0;
            state.simAlpha = Math.max(state.simAlpha, 0.25);
            scheduleTick();
            return;
        }
        if (state.isPanning) {
            state.transform.x += dx;
            state.transform.y += dy;
            draw();
            return;
        }
        const hit = hitTest(pos.x, pos.y);
        const nextHover = hit ? hit.id : '';
        if (nextHover !== state.hoveredId) {
            state.hoveredId = nextHover;
            canvas.style.cursor = hit ? 'pointer' : 'grab';
            draw();
        }
    }

    function onMouseUp(event) {
        const wasDraggingNode = state.draggingNode;
        state.draggingNode = null;
        state.isPanning = false;
        canvas.style.cursor = 'grab';
        if (!state.pointerMoved) {
            const pos = getPointerPos(event);
            const hit = wasDraggingNode || hitTest(pos.x, pos.y);
            if (hit) {
                selectNodeById(hit.id);
            } else if (state.selectedId) {
                selectNodeById('');
            }
        }
    }

    function onWheel(event) {
        event.preventDefault();
        const factor = event.deltaY < 0 ? 1.12 : 0.89;
        state.transform.scale = clamp(state.transform.scale * factor, 0.45, 2.6);
        draw();
    }

    let resizeObserver = null;
    let themeObserver = null;
    if (canvas) {
        canvas.style.cursor = 'grab';
        canvas.addEventListener('mousedown', onMouseDown);
        windowObj?.addEventListener('mousemove', onMouseMove);
        windowObj?.addEventListener('mouseup', onMouseUp);
        canvas.addEventListener('wheel', onWheel, { passive: false });
        if (typeof ResizeObserver === 'function' && canvas.parentElement) {
            resizeObserver = new ResizeObserver(() => resizeCanvas());
            resizeObserver.observe(canvas.parentElement);
        }
        if (typeof MutationObserver === 'function' && documentObj?.body) {
            themeObserver = new MutationObserver(() => draw());
            themeObserver.observe(documentObj.body, { attributes: true, attributeFilter: ['class'] });
        }
        resizeCanvas();
    }

    function destroy() {
        state.destroyed = true;
        if (state.rafId && typeof windowObj?.cancelAnimationFrame === 'function') {
            windowObj.cancelAnimationFrame(state.rafId);
        }
        if (canvas) {
            canvas.removeEventListener('mousedown', onMouseDown);
            canvas.removeEventListener('wheel', onWheel);
        }
        windowObj?.removeEventListener('mousemove', onMouseMove);
        windowObj?.removeEventListener('mouseup', onMouseUp);
        resizeObserver?.disconnect?.();
        themeObserver?.disconnect?.();
    }

    return {
        setData,
        selectNodeById,
        resetView,
        resize: resizeCanvas,
        redraw: draw,
        destroy,
    };
}
