// Pure alpha silhouette measuring & window fitting for UniStudy DeskPet (ported from VCPChat).

const DEFAULT_THRESHOLD = 24;
const MAX_SAMPLES = 400000;

export function measureSilhouette(pixels, width, height, { flipY = false, threshold = DEFAULT_THRESHOLD } = {}) {
    if (!pixels || !(width > 0) || !(height > 0)) return null;
    const step = Math.max(1, Math.floor(Math.sqrt((width * height) / MAX_SAMPLES)));
    const rowLeft = [];
    const rowRight = [];
    let top = -1;
    let bottom = -1;
    let left = width;
    let right = -1;

    for (let y = 0; y < height; y += step) {
        const row = flipY ? height - 1 - y : y;
        const base = row * width * 4 + 3;
        let l = -1;
        let r = -1;
        for (let x = 0; x < width; x += step) {
            if (pixels[base + x * 4] >= threshold) {
                if (l < 0) l = x;
                r = x;
            }
        }
        rowLeft.push(l);
        rowRight.push(r);
        if (l < 0) continue;
        if (top < 0) top = y;
        bottom = y;
        if (l < left) left = l;
        if (r > right) right = r;
    }
    if (top < 0) return null;

    const box = {
        left,
        top,
        right: Math.min(width, right + step),
        bottom: Math.min(height, bottom + step),
    };
    const h = box.bottom - box.top;
    let sum = 0;
    let count = 0;
    for (let i = 0; i < rowLeft.length; i += 1) {
        const y = i * step;
        if (rowLeft[i] < 0 || y < box.top) continue;
        const depth = (y - box.top) / h;
        if (depth > 0.1) break;
        if (depth >= 0.02) {
            sum += (rowLeft[i] + rowRight[i] + step) / 2;
            count += 1;
        }
    }
    const headX = count ? sum / count : (box.left + box.right) / 2;
    const opaque = (x, y) => pixels[(flipY ? height - 1 - y : y) * width * 4 + x * 4 + 3] >= threshold;
    const maxGap = Math.max(step * 2, Math.round((box.right - box.left) * 0.03));

    const runAt = (y) => {
        const cx = Math.min(box.right - 1, Math.max(box.left, Math.round(headX / step) * step));
        let l = -1;
        for (let d = 0; d <= maxGap && l < 0; d += step) {
            if (cx - d >= box.left && opaque(cx - d, y)) l = cx - d;
            else if (cx + d < box.right && opaque(cx + d, y)) l = cx + d;
        }
        if (l < 0) return 0;
        let r = l;
        for (let x = l - step, gap = 0; x >= box.left && gap <= maxGap; x -= step) {
            if (opaque(x, y)) { l = x; gap = 0; } else gap += step;
        }
        for (let x = r + step, gap = 0; x < box.right && gap <= maxGap; x += step) {
            if (opaque(x, y)) { r = x; gap = 0; } else gap += step;
        }
        return r + step - l;
    };

    let headWidth = 0;
    for (let y = box.top; y < box.bottom && (y - box.top) / h <= 0.15; y += step) {
        headWidth = Math.max(headWidth, runAt(y));
    }

    return {
        ...box,
        head: {
            x: headX,
            y: box.top,
            width: Math.min(headWidth || (box.right - box.left), box.right - box.left),
        },
    };
}

export function silhouetteAspect(silhouette) {
    if (!silhouette) return null;
    const w = silhouette.right - silhouette.left;
    const h = silhouette.bottom - silhouette.top;
    return w > 0 && h > 0 ? h / w : null;
}

export function fitSilhouette(box, { width, height, topReserve = 152, bottomReserve = 48, widthFill = 0.94, heightFill = 0.98 }) {
    if (!box) return null;
    const w = box.right - box.left;
    const h = box.bottom - box.top;
    if (!(w > 0) || !(h > 0)) return null;
    const availH = Math.max(1, height - topReserve - bottomReserve);
    const scale = Math.min((width * widthFill) / w, (availH * heightFill) / h);
    return {
        scale,
        x: width / 2 - ((box.left + box.right) / 2) * scale,
        y: height - bottomReserve - box.bottom * scale,
    };
}
