/**
 * Real Three.js 3D Cone & Ghost Cylinder Interactive Sandbox.
 * Guarantees deterministic disposal of every BufferGeometry, Material, ResizeObserver,
 * pointer listener, rAF loop, and WebGL context upon teardown.
 */
import { escapeHtml } from '../dshLearningConstants.js';

function disposeObjectResources(obj) {
    if (!obj) return;
    if (obj.geometry && typeof obj.geometry.dispose === 'function') {
        obj.geometry.dispose();
    }
    if (obj.material) {
        if (Array.isArray(obj.material)) {
            obj.material.forEach((mat) => mat?.dispose?.());
        } else if (typeof obj.material.dispose === 'function') {
            obj.material.dispose();
        }
    }
}

export function mountThreeConeLab({
    documentObj,
    windowObj,
    getEl,
    getStageMode,
    getLabState,
    computeLabMetrics,
    setLabGoalState,
    emitLabTelemetry,
}) {
    const host = getEl('coneLabCanvasHost');
    if (!host) return null;

    const rSlider = getEl('labSliderRadius');
    const hSlider = getEl('labSliderHeight');
    const cylToggle = getEl('labToggleCylinder');

    const updateHudLabels = () => {
        const labState = getLabState();
        const setTxt = (id, v) => { const n = getEl(id); if (n) n.textContent = v; };
        setTxt('labValRadius', String(labState.radius));
        setTxt('labValHeight', String(labState.height));
        setTxt('labMetricCone', `圆锥 ${labState.coneVolume}`);
        setTxt('labMetricCyl', `圆柱 ${labState.cylinderVolume}`);
        setTxt('labMetricRatio', `${labState.volumeRatio}×`);
        const liveFormula = getEl('labFormulaLive');
        if (liveFormula) {
            liveFormula.innerHTML = `⅓π × ${escapeHtml(labState.radius)}² × ${escapeHtml(labState.height)} = <strong>${escapeHtml(labState.coneVolume)}</strong>`;
        }
        setLabGoalState(getEl('labGoalDouble'), labState.goalDoubleRadius, '半径 r 调至 3.0');
        setLabGoalState(getEl('labGoalCyl'), labState.goalCompareCylinder, '打开圆柱对比框');
    };

    const THREE = windowObj.THREE;
    let rebuildMesh = null;
    let webglCleanup = null;

    if (THREE) {
        const isDark = documentObj.body.classList.contains('dark-theme');
        const width = Math.max(240, host.clientWidth || 320);
        const height = getStageMode() === 'split' ? 195 : 225;
        const scene = new THREE.Scene();
        scene.background = new THREE.Color(isDark ? 0x161d2b : 0xf6f9fe);

        const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 100);
        camera.position.set(0, 4.8, 9.5);
        camera.lookAt(0, 0.4, 0);

        let renderer = null;
        try {
            renderer = new THREE.WebGLRenderer({ antialias: true });
            renderer.setSize(width, height);
            renderer.setPixelRatio(Math.min(windowObj.devicePixelRatio || 1, 2));
            host.innerHTML = '';
            host.appendChild(renderer.domElement);
        } catch (_err) {
            renderer = null;
        }

        if (renderer) {
            scene.add(new THREE.AmbientLight(0xffffff, 0.78));
            const dirLight = new THREE.DirectionalLight(0xffffff, 0.85);
            dirLight.position.set(5, 9, 7);
            scene.add(dirLight);

            let grid = new THREE.GridHelper(12, 12, isDark ? 0x334155 : 0xc7d7f4, isDark ? 0x1e293b : 0xe4ebf7);
            grid.position.y = -1.8;
            scene.add(grid);

            let lastThemeDark = isDark;
            const syncSceneTheme = () => {
                const nextDark = documentObj.body.classList.contains('dark-theme');
                if (nextDark === lastThemeDark) return;
                lastThemeDark = nextDark;
                scene.background = new THREE.Color(nextDark ? 0x161d2b : 0xf6f9fe);
                scene.remove(grid);
                disposeObjectResources(grid);
                grid = new THREE.GridHelper(12, 12, nextDark ? 0x334155 : 0xc7d7f4, nextDark ? 0x1e293b : 0xe4ebf7);
                grid.position.y = -1.8;
                scene.add(grid);
            };
            let themeObs = null;
            if (typeof windowObj.MutationObserver === 'function' && documentObj.body) {
                themeObs = new windowObj.MutationObserver(() => syncSceneTheme());
                themeObs.observe(documentObj.body, { attributes: true, attributeFilter: ['class'] });
            }

            const group = new THREE.Group();
            scene.add(group);
            let coneMesh = null;
            let cylMesh = null;
            let baseRing = null;

            const disposeDynamicMeshes = () => {
                if (coneMesh) { group.remove(coneMesh); disposeObjectResources(coneMesh); coneMesh = null; }
                if (cylMesh) { group.remove(cylMesh); disposeObjectResources(cylMesh); cylMesh = null; }
                if (baseRing) { group.remove(baseRing); disposeObjectResources(baseRing); baseRing = null; }
            };

            rebuildMesh = () => {
                disposeDynamicMeshes();
                const labState = getLabState();
                const r = labState.radius * 0.72;
                const h = labState.height * 0.72;

                const coneGeo = new THREE.ConeGeometry(r, h, 36);
                const coneMat = new THREE.MeshStandardMaterial({
                    color: 0x1a73e8,
                    transparent: true,
                    opacity: 0.86,
                    roughness: 0.35,
                });
                coneMesh = new THREE.Mesh(coneGeo, coneMat);
                coneMesh.position.y = -1.8 + h / 2;
                group.add(coneMesh);

                const ringGeo = new THREE.RingGeometry(Math.max(0.05, r - 0.06), r + 0.04, 40);
                const ringMat = new THREE.MeshBasicMaterial({ color: 0xf59e0b, side: THREE.DoubleSide });
                baseRing = new THREE.Mesh(ringGeo, ringMat);
                baseRing.rotation.x = -Math.PI / 2;
                baseRing.position.y = -1.78;
                group.add(baseRing);

                if (labState.showCylinder) {
                    const cylGeo = new THREE.CylinderGeometry(r, r, h, 36, 1, false);
                    const cylMat = new THREE.MeshStandardMaterial({
                        color: 0x34a853,
                        transparent: true,
                        opacity: 0.24,
                        wireframe: false,
                        side: THREE.DoubleSide,
                    });
                    cylMesh = new THREE.Mesh(cylGeo, cylMat);
                    cylMesh.position.y = -1.8 + h / 2;
                    group.add(cylMesh);
                }
            };

            rebuildMesh();

            let isDragging = false;
            let lastX = 0;
            let lastY = 0;
            const canvasEl = renderer.domElement;
            canvasEl.style.cursor = 'grab';
            const onPointerDown = (e) => {
                isDragging = true;
                lastX = e.clientX;
                lastY = e.clientY;
                canvasEl.style.cursor = 'grabbing';
                canvasEl.setPointerCapture?.(e.pointerId);
            };
            const onPointerMove = (e) => {
                if (!isDragging) return;
                const dx = e.clientX - lastX;
                const dy = e.clientY - lastY;
                lastX = e.clientX;
                lastY = e.clientY;
                group.rotation.y += dx * 0.012;
                group.rotation.x = Math.max(-0.55, Math.min(0.65, group.rotation.x + dy * 0.008));
            };
            const onPointerUp = (e) => {
                isDragging = false;
                canvasEl.style.cursor = 'grab';
                canvasEl.releasePointerCapture?.(e.pointerId);
            };
            canvasEl.addEventListener('pointerdown', onPointerDown);
            canvasEl.addEventListener('pointermove', onPointerMove);
            canvasEl.addEventListener('pointerup', onPointerUp);
            canvasEl.addEventListener('pointercancel', onPointerUp);

            let rafId = 0;
            let disposed = false;
            const paneEl = getEl('questStagePane');
            const animate = () => {
                if (disposed) return;
                rafId = windowObj.requestAnimationFrame(animate);
                if (documentObj.hidden || paneEl?.classList.contains('hidden')) {
                    return;
                }
                if (!isDragging) {
                    group.rotation.y += 0.0065;
                }
                renderer.render(scene, camera);
            };
            animate();

            const syncViewportSize = () => {
                if (disposed) return;
                const nextW = Math.max(240, host.clientWidth || 320);
                const nextH = getStageMode() === 'split' ? 200 : 225;
                camera.aspect = nextW / nextH;
                camera.updateProjectionMatrix();
                renderer.setSize(nextW, nextH);
            };
            host.__unistudySyncViewport = syncViewportSize;
            let resizeObs = null;
            if (typeof windowObj.ResizeObserver === 'function') {
                resizeObs = new windowObj.ResizeObserver(() => syncViewportSize());
                resizeObs.observe(host);
            }
            windowObj.addEventListener('resize', syncViewportSize);

            webglCleanup = () => {
                disposed = true;
                delete host.__unistudySyncViewport;
                windowObj.cancelAnimationFrame(rafId);
                resizeObs?.disconnect();
                themeObs?.disconnect();
                windowObj.removeEventListener('resize', syncViewportSize);
                canvasEl.removeEventListener('pointerdown', onPointerDown);
                canvasEl.removeEventListener('pointermove', onPointerMove);
                canvasEl.removeEventListener('pointerup', onPointerUp);
                canvasEl.removeEventListener('pointercancel', onPointerUp);
                disposeDynamicMeshes();
                scene.remove(grid);
                disposeObjectResources(grid);
                try {
                    renderer.renderLists?.dispose?.();
                } catch (_err) {
                    // Best-effort render list cleanup.
                }
                try {
                    renderer.forceContextLoss?.();
                } catch (_err) {
                    // Non-fatal in headless or software GL.
                }
                renderer.dispose();
            };
        }
    }

    if (!rebuildMesh) {
        rebuildMesh = () => {
            const labState = getLabState();
            const rx = Math.round(labState.radius * 26);
            const hPx = Math.round(labState.height * 26);
            const topY = Math.max(20, 175 - hPx);
            host.innerHTML = `
                <svg viewBox="0 0 360 210" class="quest-lab-fallback-svg" role="img" aria-label="圆锥与圆柱体积对比示意图">
                    <rect width="360" height="210" rx="12" fill="#f6f9fe"/>
                    ${labState.showCylinder ? `<rect x="${180 - rx}" y="${topY}" width="${rx * 2}" height="${175 - topY}" fill="rgba(52,168,83,0.16)" stroke="#34a853" stroke-dasharray="4 3" stroke-width="2"/>` : ''}
                    <polygon points="180,${topY} ${180 - rx},175 ${180 + rx},175" fill="rgba(26,115,232,0.72)" stroke="#1a73e8" stroke-width="2"/>
                    <ellipse cx="180" cy="175" rx="${rx}" ry="14" fill="rgba(245,158,11,0.28)" stroke="#f59e0b" stroke-width="2"/>
                    <text x="180" y="200" text-anchor="middle" font-size="12" fill="#202124">r=${labState.radius}, h=${labState.height} · V圆锥=${labState.coneVolume} (${labState.volumeRatio}×)</text>
                </svg>
            `;
        };
        rebuildMesh();
    }

    let pendingConeRaf = 0;
    const onControlChange = () => {
        const labState = getLabState();
        computeLabMetrics(
            rSlider?.value ?? labState.radius,
            hSlider?.value ?? labState.height,
            cylToggle ? cylToggle.checked : labState.showCylinder,
            labState.initialVolume,
        );
        updateHudLabels();
        if (!pendingConeRaf) {
            pendingConeRaf = windowObj.requestAnimationFrame(() => {
                pendingConeRaf = 0;
                rebuildMesh?.();
            });
        }
        emitLabTelemetry({ ...getLabState() }, 180);
    };

    rSlider?.addEventListener('input', onControlChange);
    hSlider?.addEventListener('input', onControlChange);
    cylToggle?.addEventListener('change', onControlChange);

    return () => {
        if (pendingConeRaf) {
            windowObj.cancelAnimationFrame(pendingConeRaf);
            pendingConeRaf = 0;
        }
        rSlider?.removeEventListener('input', onControlChange);
        hSlider?.removeEventListener('input', onControlChange);
        cylToggle?.removeEventListener('change', onControlChange);
        webglCleanup?.();
    };
}
