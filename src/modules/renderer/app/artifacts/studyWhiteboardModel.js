/**
 * Pure logic model for ZCode-inspired Interactive Study Whiteboard ("手写草稿白板").
 * Extended for Education: 3 subject paper backgrounds (白纸 / 方格草稿纸 / 直角坐标系)
 * and 6 drawing tools (自由画笔 / 直线 / 受力箭头 / 方框 / 圆与椭圆 / 橡皮擦),
 * with deterministic Canvas 2D rendering, undo/redo stacks, and Socratic Add-to-Chat prompts.
 */

export const WHITEBOARD_DEFAULT_WIDTH = 1200;
export const WHITEBOARD_DEFAULT_HEIGHT = 760;
export const WHITEBOARD_BACKGROUND_COLOR = '#ffffff';
export const WHITEBOARD_DEFAULT_COLOR = '#111827';

export const WHITEBOARD_SWATCHES = Object.freeze([
    { color: '#111827', label: '墨黑' },
    { color: '#2563eb', label: '几何蓝' },
    { color: '#dc2626', label: '批注红' },
    { color: '#16a34a', label: '辅助绿' },
    { color: '#ca8a04', label: '高亮橙' },
    { color: '#7c3aed', label: '向量紫' },
]);

export const WHITEBOARD_WIDTHS = Object.freeze([
    { value: 2, label: '细' },
    { value: 4, label: '中' },
    { value: 7, label: '粗' },
]);

export const WHITEBOARD_TOOLS = Object.freeze([
    { id: 'pen', label: '画笔', hint: '自由书写演算步骤' },
    { id: 'line', label: '直线', hint: '画几何辅助线' },
    { id: 'arrow', label: '箭头', hint: '画物理受力或光路方向' },
    { id: 'rect', label: '方框', hint: '画滑块、电路或流程框' },
    { id: 'circle', label: '圆', hint: '画圆、透镜或轨迹' },
    { id: 'eraser', label: '橡皮', hint: '擦除局部笔迹' },
]);

export const WHITEBOARD_BACKGROUNDS = Object.freeze([
    { id: 'blank', label: '白纸' },
    { id: 'grid', label: '方格纸' },
    { id: 'axes', label: '坐标系' },
]);

const VALID_TOOLS = new Set(WHITEBOARD_TOOLS.map((t) => t.id));
const VALID_BACKGROUNDS = new Set(WHITEBOARD_BACKGROUNDS.map((b) => b.id));

let strokeSeq = 0;

export function createWhiteboardState({
    id = 'study-whiteboard-main',
    name = '手写草稿白板',
    background = 'grid',
    width = WHITEBOARD_DEFAULT_WIDTH,
    height = WHITEBOARD_DEFAULT_HEIGHT,
} = {}) {
    const now = Date.now();
    return {
        id: String(id || 'study-whiteboard-main'),
        name: String(name || '手写草稿白板').trim() || '手写草稿白板',
        background: VALID_BACKGROUNDS.has(background) ? background : 'grid',
        width: Math.max(400, Number(width) || WHITEBOARD_DEFAULT_WIDTH),
        height: Math.max(300, Number(height) || WHITEBOARD_DEFAULT_HEIGHT),
        strokes: [],
        undoneStrokes: [],
        createdAt: now,
        updatedAt: now,
    };
}

export function createWhiteboardStroke({
    tool = 'pen',
    color = WHITEBOARD_DEFAULT_COLOR,
    width = 4,
    points = [],
} = {}) {
    const cleanTool = VALID_TOOLS.has(tool) ? tool : 'pen';
    const cleanPoints = Array.isArray(points)
        ? points
            .filter((p) => p && Number.isFinite(Number(p.x)) && Number.isFinite(Number(p.y)))
            .map((p) => ({ x: Math.round(Number(p.x) * 10) / 10, y: Math.round(Number(p.y) * 10) / 10 }))
        : [];
    return {
        id: `wb_stroke_${Date.now()}_${++strokeSeq}`,
        tool: cleanTool,
        color: String(color || WHITEBOARD_DEFAULT_COLOR),
        width: Math.max(1, Math.min(48, Number(width) || 4)),
        points: cleanPoints,
    };
}

export function pushWhiteboardStroke(board, stroke) {
    if (!board || !stroke || !Array.isArray(stroke.points) || stroke.points.length === 0) {
        return board;
    }
    return {
        ...board,
        strokes: [...(board.strokes || []), stroke],
        undoneStrokes: [],
        updatedAt: Date.now(),
    };
}

export function undoWhiteboardStroke(board) {
    if (!board || !Array.isArray(board.strokes) || board.strokes.length === 0) {
        return board;
    }
    const nextStrokes = board.strokes.slice(0, -1);
    const popped = board.strokes[board.strokes.length - 1];
    return {
        ...board,
        strokes: nextStrokes,
        undoneStrokes: [...(board.undoneStrokes || []), popped],
        updatedAt: Date.now(),
    };
}

export function redoWhiteboardStroke(board) {
    if (!board || !Array.isArray(board.undoneStrokes) || board.undoneStrokes.length === 0) {
        return board;
    }
    const nextUndone = board.undoneStrokes.slice(0, -1);
    const restored = board.undoneStrokes[board.undoneStrokes.length - 1];
    return {
        ...board,
        strokes: [...(board.strokes || []), restored],
        undoneStrokes: nextUndone,
        updatedAt: Date.now(),
    };
}

export function clearWhiteboardStrokes(board) {
    if (!board || !Array.isArray(board.strokes) || board.strokes.length === 0) {
        return board;
    }
    return {
        ...board,
        strokes: [],
        undoneStrokes: [],
        updatedAt: Date.now(),
    };
}

export function setWhiteboardBackground(board, background = 'grid') {
    const cleanBg = VALID_BACKGROUNDS.has(background) ? background : 'blank';
    if (!board || board.background === cleanBg) return board;
    return {
        ...board,
        background: cleanBg,
        updatedAt: Date.now(),
    };
}

export function serializeWhiteboardState(board) {
    if (!board || typeof board !== 'object') return '';
    return JSON.stringify({
        v: 1,
        id: board.id,
        name: board.name,
        background: board.background,
        width: board.width,
        height: board.height,
        strokes: Array.isArray(board.strokes) ? board.strokes.slice(-260) : [],
    });
}

export function deserializeWhiteboardState(raw = '', fallbackOptions = {}) {
    const base = createWhiteboardState(fallbackOptions);
    if (!raw || typeof raw !== 'string') return base;
    try {
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object') return base;
        const strokes = Array.isArray(parsed.strokes)
            ? parsed.strokes
                .filter((s) => s && Array.isArray(s.points) && s.points.length > 0)
                .map((s) => createWhiteboardStroke(s))
            : [];
        return {
            ...base,
            name: String(parsed.name || base.name),
            background: VALID_BACKGROUNDS.has(parsed.background) ? parsed.background : base.background,
            width: Math.max(400, Number(parsed.width) || base.width),
            height: Math.max(300, Number(parsed.height) || base.height),
            strokes,
            undoneStrokes: [],
        };
    } catch (_err) {
        return base;
    }
}

export function sanitizeWhiteboardFilename(name = '草稿白板') {
    const cleaned = String(name || '草稿白板')
        .trim()
        .replace(/[<>:"/\\|?*\u0000-\u001f]+/g, '-')
        .replace(/^\.+|\.+$/g, '')
        .slice(0, 48);
    return cleaned || 'study-whiteboard';
}

export function buildWhiteboardAskPrompt({
    subjectName = '',
    topicTitle = '',
    background = 'grid',
} = {}) {
    const bgHint = background === 'axes'
        ? '坐标系草图'
        : background === 'grid'
            ? '方格草稿演算图'
            : '手写草稿图';
    const ctxPrefix = [subjectName, topicTitle].filter(Boolean).join(' · ');
    return [
        ctxPrefix ? `【${ctxPrefix} · ${bgHint}】` : `【${bgHint}】`,
        '这是我在草稿白板上画的思路与步骤图。请先看看我已经写对/画对的部分，再指出下一步卡住或遗漏的关键点（先给我启发提示，不要直接写出全部最终答案）。',
    ].join('\n');
}

function drawBackground(ctx, width, height, background) {
    ctx.fillStyle = WHITEBOARD_BACKGROUND_COLOR;
    ctx.fillRect(0, 0, width, height);

    if (background === 'grid' || background === 'axes') {
        const step = 40;
        ctx.save();
        ctx.strokeStyle = background === 'axes' ? 'rgba(148, 163, 184, 0.24)' : 'rgba(148, 163, 184, 0.32)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        for (let x = step; x < width; x += step) {
            ctx.moveTo(x + 0.5, 0);
            ctx.lineTo(x + 0.5, height);
        }
        for (let y = step; y < height; y += step) {
            ctx.moveTo(0, y + 0.5);
            ctx.lineTo(width, y + 0.5);
        }
        ctx.stroke();
        ctx.restore();
    }

    if (background === 'axes') {
        const cx = Math.round(width / 2 / 40) * 40;
        const cy = Math.round(height / 2 / 40) * 40;
        ctx.save();
        ctx.strokeStyle = '#64748b';
        ctx.fillStyle = '#475569';
        ctx.lineWidth = 1.6;

        // X axis
        ctx.beginPath();
        ctx.moveTo(28, cy);
        ctx.lineTo(width - 28, cy);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(width - 24, cy);
        ctx.lineTo(width - 36, cy - 5);
        ctx.lineTo(width - 36, cy + 5);
        ctx.closePath();
        ctx.fill();

        // Y axis
        ctx.beginPath();
        ctx.moveTo(cx, height - 28);
        ctx.lineTo(cx, 28);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(cx, 24);
        ctx.lineTo(cx - 5, 36);
        ctx.lineTo(cx + 5, 36);
        ctx.closePath();
        ctx.fill();

        // Axis labels
        ctx.font = '600 15px "Segoe UI", system-ui, sans-serif';
        ctx.fillText('x', width - 22, cy + 18);
        ctx.fillText('y', cx + 12, 34);
        ctx.fillText('O', cx - 18, cy + 18);
        ctx.restore();
    }
}

function drawStroke(ctx, stroke) {
    const pts = stroke?.points || [];
    if (pts.length === 0) return;

    const first = pts[0];
    const last = pts[pts.length - 1];
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = stroke.tool === 'eraser' ? WHITEBOARD_BACKGROUND_COLOR : stroke.color;
    ctx.fillStyle = stroke.tool === 'eraser' ? WHITEBOARD_BACKGROUND_COLOR : stroke.color;
    ctx.lineWidth = stroke.width;

    if (stroke.tool === 'pen' || stroke.tool === 'eraser') {
        if (pts.length === 1) {
            ctx.beginPath();
            ctx.arc(first.x, first.y, stroke.width / 2, 0, Math.PI * 2);
            ctx.fill();
        } else {
            ctx.beginPath();
            ctx.moveTo(first.x, first.y);
            for (let i = 1; i < pts.length; i += 1) {
                ctx.lineTo(pts[i].x, pts[i].y);
            }
            ctx.stroke();
        }
        ctx.restore();
        return;
    }

    if (stroke.tool === 'line' || stroke.tool === 'arrow') {
        ctx.beginPath();
        ctx.moveTo(first.x, first.y);
        ctx.lineTo(last.x, last.y);
        ctx.stroke();
        if (stroke.tool === 'arrow') {
            const dx = last.x - first.x;
            const dy = last.y - first.y;
            const dist = Math.hypot(dx, dy);
            if (dist >= 6) {
                const angle = Math.atan2(dy, dx);
                const headLen = Math.max(12, stroke.width * 3.4);
                ctx.beginPath();
                ctx.moveTo(last.x, last.y);
                ctx.lineTo(
                    last.x - headLen * Math.cos(angle - Math.PI / 6),
                    last.y - headLen * Math.sin(angle - Math.PI / 6),
                );
                ctx.moveTo(last.x, last.y);
                ctx.lineTo(
                    last.x - headLen * Math.cos(angle + Math.PI / 6),
                    last.y - headLen * Math.sin(angle + Math.PI / 6),
                );
                ctx.stroke();
            }
        }
        ctx.restore();
        return;
    }

    if (stroke.tool === 'rect') {
        ctx.strokeRect(
            Math.min(first.x, last.x),
            Math.min(first.y, last.y),
            Math.abs(last.x - first.x),
            Math.abs(last.y - first.y),
        );
        ctx.restore();
        return;
    }

    if (stroke.tool === 'circle') {
        const cx = (first.x + last.x) / 2;
        const cy = (first.y + last.y) / 2;
        const rx = Math.abs(last.x - first.x) / 2;
        const ry = Math.abs(last.y - first.y) / 2;
        if (rx > 0.5 || ry > 0.5) {
            ctx.beginPath();
            ctx.ellipse(cx, cy, Math.max(1, rx), Math.max(1, ry), 0, 0, Math.PI * 2);
            ctx.stroke();
        }
        ctx.restore();
    }
}

export function drawStudyWhiteboard(ctx, board, { draftStroke = null, scale = 1 } = {}) {
    if (!ctx || !board) return;
    ctx.save();
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.clearRect(0, 0, board.width, board.height);
    drawBackground(ctx, board.width, board.height, board.background);
    for (const stroke of board.strokes || []) {
        drawStroke(ctx, stroke);
    }
    if (draftStroke) {
        drawStroke(ctx, draftStroke);
    }
    ctx.restore();
}
