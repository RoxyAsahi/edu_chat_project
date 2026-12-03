/**
 * ZCode-inspired Interactive Study Whiteboard Artifact View ("手写草稿白板").
 * Mounts cleanly inside `#v3ArtifactCanvas` (50/50 side-by-side companion pane) so
 * students can sketch geometry auxiliary lines, physics force diagrams, or handwritten
 * derivations and click "发给 Unico 批改" to attach the diagram PNG into the composer.
 */
import {
    WHITEBOARD_BACKGROUNDS,
    WHITEBOARD_DEFAULT_COLOR,
    WHITEBOARD_SWATCHES,
    WHITEBOARD_TOOLS,
    WHITEBOARD_WIDTHS,
    buildWhiteboardAskPrompt,
    clearWhiteboardStrokes,
    createWhiteboardState,
    createWhiteboardStroke,
    deserializeWhiteboardState,
    drawStudyWhiteboard,
    pushWhiteboardStroke,
    redoWhiteboardStroke,
    sanitizeWhiteboardFilename,
    serializeWhiteboardState,
    setWhiteboardBackground,
    undoWhiteboardStroke,
} from './studyWhiteboardModel.js';

function escapeHtml(text) {
    return String(text || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function buildPngBlobFileFromBoard(board, documentObj) {
    const offscreen = documentObj.createElement('canvas');
    offscreen.width = board.width;
    offscreen.height = board.height;
    const ctx = offscreen.getContext('2d');
    if (!ctx) throw new Error('无法初始化白板画布上下文');
    drawStudyWhiteboard(ctx, board, { scale: 1 });
    const dataUrl = offscreen.toDataURL('image/png');
    const commaIdx = dataUrl.indexOf(',');
    if (commaIdx === -1) throw new Error('白板图片数据无效');
    const binary = atob(dataUrl.slice(commaIdx + 1));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
        bytes[i] = binary.charCodeAt(i);
    }
    const filename = `${sanitizeWhiteboardFilename(board.name)}.png`;
    return {
        dataUrl,
        filename,
        file: new File([bytes], filename, { type: 'image/png' }),
    };
}

export function createStudyWhiteboardArtifact({
    subjectName = '当前学科',
    topicTitle = '草稿白板',
    agentId = '',
    topicId = '',
    windowObj = window,
    onAttachWhiteboardImage = null,
    onFillComposer = null,
    ui = null,
} = {}) {
    const storageKey = `unistudy.whiteboard.v1.${agentId || 'default'}.${topicId || 'default'}`;
    const storage = windowObj?.localStorage;
    const initialTitle = `${topicTitle || subjectName || '学习'} · 草稿白板`;

    let board = (() => {
        try {
            return deserializeWhiteboardState(storage?.getItem?.(storageKey) || '', {
                id: `whiteboard:${agentId || 'default'}:${topicId || 'default'}`,
                name: initialTitle,
                background: 'grid',
            });
        } catch (_err) {
            return createWhiteboardState({ name: initialTitle, background: 'grid' });
        }
    })();

    let activeTool = 'pen';
    let activeColor = WHITEBOARD_DEFAULT_COLOR;
    let activeWidth = 4;
    let draftStroke = null;
    let activePointerId = null;

    function persistBoard() {
        try {
            storage?.setItem?.(storageKey, serializeWhiteboardState(board));
        } catch (_err) {
            // Ignore storage quota errors.
        }
    }

    return {
        id: `study_whiteboard:${agentId || 'default'}:${topicId || 'default'}`,
        kind: 'whiteboard',
        title: '手写草稿白板',
        subtitle: `${subjectName} · 支持几何辅助线、受力箭头与视觉批改`,
        getAskPrompt: () => buildWhiteboardAskPrompt({
            subjectName,
            topicTitle,
            background: board.background,
        }),
        getCopyText: () => `【手写草稿白板】${board.name}（共 ${board.strokes.length} 笔）`,
        getExportMarkdown: () => `# ${board.name}\n\n- 学科：${subjectName}\n- 底图：${board.background}\n- 笔迹数：${board.strokes.length}\n`,
        renderCustom(bodyEl, helpers = {}) {
            const documentObj = bodyEl.ownerDocument || document;
            bodyEl.innerHTML = `
                <div class="study-wb">
                    <div class="study-wb__toolbar" role="toolbar" aria-label="草稿白板工具栏">
                        <div class="study-wb__group" data-wb-tools>
                            ${WHITEBOARD_TOOLS.map((t) => `
                                <button type="button" class="study-wb__btn ${t.id === activeTool ? 'is-active' : ''}" data-wb-tool="${t.id}" title="${escapeHtml(t.hint)}">${escapeHtml(t.label)}</button>
                            `).join('')}
                        </div>
                        <div class="study-wb__sep" aria-hidden="true"></div>
                        <div class="study-wb__group study-wb__swatches" data-wb-swatches>
                            ${WHITEBOARD_SWATCHES.map((s) => `
                                <button type="button" class="study-wb__swatch ${s.color === activeColor ? 'is-active' : ''}" data-wb-color="${s.color}" title="${escapeHtml(s.label)}" aria-label="${escapeHtml(s.label)}" style="background:${s.color}"></button>
                            `).join('')}
                        </div>
                        <div class="study-wb__sep" aria-hidden="true"></div>
                        <div class="study-wb__group" data-wb-widths>
                            ${WHITEBOARD_WIDTHS.map((w) => `
                                <button type="button" class="study-wb__btn study-wb__btn--compact ${w.value === activeWidth ? 'is-active' : ''}" data-wb-width="${w.value}">${escapeHtml(w.label)}</button>
                            `).join('')}
                        </div>
                        <div class="study-wb__sep" aria-hidden="true"></div>
                        <div class="study-wb__group" data-wb-bgs>
                            ${WHITEBOARD_BACKGROUNDS.map((b) => `
                                <button type="button" class="study-wb__btn study-wb__btn--compact ${b.id === board.background ? 'is-active' : ''}" data-wb-bg="${b.id}">${escapeHtml(b.label)}</button>
                            `).join('')}
                        </div>
                    </div>
                    <div class="study-wb__stage">
                        <canvas class="study-wb__canvas" data-wb-canvas aria-label="手写草稿画布"></canvas>
                    </div>
                    <div class="study-wb__footer">
                        <div class="study-wb__footer-left">
                            <button type="button" class="study-wb__btn" data-wb-undo title="撤销 (Ctrl+Z)">撤销</button>
                            <button type="button" class="study-wb__btn" data-wb-redo title="重做 (Ctrl+Y)">重做</button>
                            <button type="button" class="study-wb__btn study-wb__btn--danger" data-wb-clear>清空</button>
                            <span class="study-wb__count" data-wb-count>0 笔</span>
                        </div>
                        <div class="study-wb__footer-right">
                            <button type="button" class="study-wb__btn" data-wb-download>保存图片</button>
                            <button type="button" class="study-wb__cta" data-wb-send>发给 Unico 批改思路</button>
                        </div>
                    </div>
                </div>
            `;

            const canvas = bodyEl.querySelector('[data-wb-canvas]');
            const undoBtn = bodyEl.querySelector('[data-wb-undo]');
            const redoBtn = bodyEl.querySelector('[data-wb-redo]');
            const clearBtn = bodyEl.querySelector('[data-wb-clear]');
            const countEl = bodyEl.querySelector('[data-wb-count]');
            const sendBtn = bodyEl.querySelector('[data-wb-send]');

            function syncToolbarAndCounts() {
                bodyEl.querySelectorAll('[data-wb-tool]').forEach((btn) => {
                    btn.classList.toggle('is-active', btn.dataset.wbTool === activeTool);
                });
                bodyEl.querySelectorAll('[data-wb-color]').forEach((btn) => {
                    btn.classList.toggle('is-active', btn.dataset.wbColor === activeColor);
                });
                bodyEl.querySelectorAll('[data-wb-width]').forEach((btn) => {
                    btn.classList.toggle('is-active', Number(btn.dataset.wbWidth) === activeWidth);
                });
                bodyEl.querySelectorAll('[data-wb-bg]').forEach((btn) => {
                    btn.classList.toggle('is-active', btn.dataset.wbBg === board.background);
                });
                if (undoBtn) undoBtn.disabled = board.strokes.length === 0;
                if (redoBtn) redoBtn.disabled = board.undoneStrokes.length === 0;
                if (clearBtn) clearBtn.disabled = board.strokes.length === 0;
                if (countEl) countEl.textContent = `${board.strokes.length} 笔`;
            }

            function renderCanvas() {
                if (!canvas) return;
                const dpr = Math.max(1, Math.min(2, windowObj?.devicePixelRatio || 1));
                const targetW = Math.round(board.width * dpr);
                const targetH = Math.round(board.height * dpr);
                if (canvas.width !== targetW || canvas.height !== targetH) {
                    canvas.width = targetW;
                    canvas.height = targetH;
                }
                const ctx = canvas.getContext('2d');
                if (!ctx) return;
                drawStudyWhiteboard(ctx, board, { draftStroke, scale: dpr });
            }

            function pointerToBoardPoint(event) {
                const rect = canvas.getBoundingClientRect();
                if (rect.width <= 0 || rect.height <= 0) return null;
                return {
                    x: Math.min(board.width, Math.max(0, ((event.clientX - rect.left) / rect.width) * board.width)),
                    y: Math.min(board.height, Math.max(0, ((event.clientY - rect.top) / rect.height) * board.height)),
                };
            }

            canvas?.addEventListener('pointerdown', (event) => {
                if (event.button !== 0) return;
                const pt = pointerToBoardPoint(event);
                if (!pt) return;
                event.preventDefault();
                canvas.setPointerCapture?.(event.pointerId);
                activePointerId = event.pointerId;
                const strokeWidth = activeTool === 'eraser' ? Math.max(16, activeWidth * 4) : activeWidth;
                draftStroke = createWhiteboardStroke({
                    tool: activeTool,
                    color: activeColor,
                    width: strokeWidth,
                    points: [pt],
                });
                renderCanvas();
            });

            canvas?.addEventListener('pointermove', (event) => {
                if (activePointerId !== event.pointerId || !draftStroke) return;
                const pt = pointerToBoardPoint(event);
                if (!pt) return;
                event.preventDefault();
                if (draftStroke.tool === 'pen' || draftStroke.tool === 'eraser') {
                    draftStroke = { ...draftStroke, points: [...draftStroke.points, pt] };
                } else {
                    draftStroke = { ...draftStroke, points: [draftStroke.points[0], pt] };
                }
                renderCanvas();
            });

            const finishStroke = (event) => {
                if (activePointerId !== event.pointerId || !draftStroke) return;
                event.preventDefault();
                const committed = draftStroke;
                draftStroke = null;
                activePointerId = null;
                board = pushWhiteboardStroke(board, committed);
                persistBoard();
                syncToolbarAndCounts();
                renderCanvas();
            };

            canvas?.addEventListener('pointerup', finishStroke);
            canvas?.addEventListener('pointercancel', finishStroke);

            bodyEl.querySelector('[data-wb-tools]')?.addEventListener('click', (event) => {
                const btn = event.target?.closest?.('[data-wb-tool]');
                if (!btn) return;
                activeTool = btn.dataset.wbTool || 'pen';
                syncToolbarAndCounts();
            });
            bodyEl.querySelector('[data-wb-swatches]')?.addEventListener('click', (event) => {
                const btn = event.target?.closest?.('[data-wb-color]');
                if (!btn) return;
                activeColor = btn.dataset.wbColor || WHITEBOARD_DEFAULT_COLOR;
                if (activeTool === 'eraser') activeTool = 'pen';
                syncToolbarAndCounts();
            });
            bodyEl.querySelector('[data-wb-widths]')?.addEventListener('click', (event) => {
                const btn = event.target?.closest?.('[data-wb-width]');
                if (!btn) return;
                activeWidth = Number(btn.dataset.wbWidth) || 4;
                syncToolbarAndCounts();
            });
            bodyEl.querySelector('[data-wb-bgs]')?.addEventListener('click', (event) => {
                const btn = event.target?.closest?.('[data-wb-bg]');
                if (!btn) return;
                board = setWhiteboardBackground(board, btn.dataset.wbBg || 'grid');
                persistBoard();
                syncToolbarAndCounts();
                renderCanvas();
            });

            undoBtn?.addEventListener('click', () => {
                board = undoWhiteboardStroke(board);
                persistBoard();
                syncToolbarAndCounts();
                renderCanvas();
            });
            redoBtn?.addEventListener('click', () => {
                board = redoWhiteboardStroke(board);
                persistBoard();
                syncToolbarAndCounts();
                renderCanvas();
            });
            clearBtn?.addEventListener('click', () => {
                board = clearWhiteboardStrokes(board);
                persistBoard();
                syncToolbarAndCounts();
                renderCanvas();
            });

            bodyEl.querySelector('[data-wb-download]')?.addEventListener('click', () => {
                try {
                    const { dataUrl, filename } = buildPngBlobFileFromBoard(board, documentObj);
                    const a = documentObj.createElement('a');
                    a.href = dataUrl;
                    a.download = filename;
                    documentObj.body.appendChild(a);
                    a.click();
                    a.remove();
                    (ui || helpers.ui)?.showToastNotification?.(`已保存白板图片 ${filename}`, 'success');
                } catch (err) {
                    (ui || helpers.ui)?.showToastNotification?.(`导出白板图片失败：${err?.message || ''}`, 'error');
                }
            });

            sendBtn?.addEventListener('click', async () => {
                if (board.strokes.length === 0) {
                    (ui || helpers.ui)?.showToastNotification?.('先在白板上画出你的思路或辅助线，再发给 Unico 哦。', 'info');
                    return;
                }
                sendBtn.disabled = true;
                try {
                    const { file } = buildPngBlobFileFromBoard(board, documentObj);
                    if (typeof onAttachWhiteboardImage === 'function') {
                        await onAttachWhiteboardImage(file);
                    }
                    const prompt = buildWhiteboardAskPrompt({
                        subjectName,
                        topicTitle,
                        background: board.background,
                    });
                    if (typeof onFillComposer === 'function') {
                        onFillComposer(prompt);
                    } else if (typeof helpers.askUnico === 'function') {
                        helpers.askUnico(prompt);
                    }
                    (ui || helpers.ui)?.showToastNotification?.('已把白板草图附进输入框，按 Enter 即可请 Unico 批改思路！', 'success');
                } catch (err) {
                    (ui || helpers.ui)?.showToastNotification?.(`发送白板失败：${err?.message || ''}`, 'error');
                } finally {
                    sendBtn.disabled = false;
                }
            });

            syncToolbarAndCounts();
            renderCanvas();
        },
    };
}
