#!/usr/bin/env node
/**
 * Permanent Real-Electron Light & Dark UI Quality Gate (`npm run verify:ui`).
 * Launches the real Electron renderer on the V3 Grokbot × DeepSeek Harness 3-column workbench,
 * verifies zero page/console errors and live runtime invariants (29 Cordis plugins, 12 tools,
 * V3 Left Subject Switcher, Center Floating Capsule & Minimal DSH Composer, Right Subject Vault
 * 资料库/学习台/动态, Settings theme sync, Command Palette, Inspector Runtime & Fork Tree),
 * and saves visual audit PNGs.
 */
const path = require('node:path');
const fs = require('node:fs');
const { spawnSync } = require('node:child_process');

const repoRoot = path.resolve(__dirname, '..');

const preloadCheck = spawnSync(process.execPath, [path.join(repoRoot, 'scripts', 'ensure-preloads.js'), '--quiet'], {
    cwd: repoRoot,
    stdio: 'inherit',
});
if (preloadCheck.status !== 0) {
    process.exit(preloadCheck.status || 1);
}

let playwright;
try {
    playwright = require('playwright');
} catch (_err) {
    const siblingPath = path.resolve(repoRoot, '..', 'edu_chat_project', 'node_modules', 'playwright');
    playwright = require(siblingPath);
}
const { _electron: electron } = playwright;

const OUT_DIR = process.env.VERIFY_UI_OUT_DIR
    ? path.resolve(process.env.VERIFY_UI_OUT_DIR)
    : path.join(repoRoot, '.tmp', 'verify-ui');

// "Failed to load resource" says nothing about which file; add the URL so CI logs are actionable.
function describeConsoleError(msg) {
    const text = msg.text();
    const url = msg.location?.()?.url || '';
    return url && !text.includes(url) ? `${text} (${url})` : text;
}

async function main() {
    fs.mkdirSync(OUT_DIR, { recursive: true });
    const env = { ...process.env };
    delete env.ELECTRON_RUN_AS_NODE;

    const app = await electron.launch({
        args: [repoRoot],
        env,
        timeout: 45000,
    });

    const pageErrors = [];
    const consoleErrors = [];
    let createdBranchTopicId = '';
    let activeAgentId = '';

    try {
        const win = await app.firstWindow({ timeout: 30000 });
        await win.setViewportSize({ width: 1440, height: 900 });
        win.on('pageerror', (err) => pageErrors.push(String(err)));
        win.on('console', (msg) => {
            if (msg.type() === 'error') consoleErrors.push(describeConsoleError(msg));
        });

        await win.waitForSelector('#v3SubjectCapsuleBtn', { state: 'visible', timeout: 25000 });
        await win.waitForSelector('#appBootLoading', { state: 'hidden', timeout: 25000 });
        await win.waitForTimeout(400);

        // Normalize to Light theme at start of run
        const startedDark = await win.evaluate(() => document.body.classList.contains('dark-theme'));
        if (startedDark) {
            await win.click('#themeToggleBtn');
            await win.waitForTimeout(400);
        }

        // Verify Plan A: booted directly into V3 3-column workbench
        const bootChecks = await win.evaluate(() => {
            const rail = document.getElementById('v3NavRail');
            const railRect = rail?.getBoundingClientRect?.();
            const navBtns = ['#workspaceBackToOverviewBtn', '#workspaceOpenSubjectBtn', '#manualNotesLibraryBtn', '#sourceShelfBtn']
                .map((sel) => document.querySelector(sel)?.getBoundingClientRect?.())
                .filter(Boolean);
            const railItemsVertical = navBtns.length === 4
                && navBtns[0].top < navBtns[1].top
                && navBtns[1].top < navBtns[2].top
                && navBtns[2].top < navBtns[3].top
                && Math.abs(navBtns[0].left - navBtns[3].left) <= 2;
            const topbarRemoved = !document.querySelector('.v3-topbar');
            const sidebarBrand = document.querySelector('.v3-sidebar-top__brand')?.textContent?.trim() || '';
            const winControlsVisible = Boolean(document.getElementById('close-btn')?.offsetParent);
            return {
                subjectVisible: !document.getElementById('workspaceSubjectPage')?.classList.contains('hidden'),
                overviewHidden: document.getElementById('workspaceOverviewPage')?.classList.contains('hidden'),
                capsuleVisible: Boolean(document.getElementById('v3SubjectCapsuleBtn')?.offsetParent),
                vaultLibraryActive: document.getElementById('v3VaultTabLibraryBtn')?.getAttribute('aria-selected') === 'true',
                pinnedCount: document.querySelectorAll('#v3PinnedSubjectsGrid .v3-pinned-card').length,
                railVisible: Boolean(railRect && railRect.width >= 48 && railRect.width <= 60 && railRect.left <= 2),
                railItemsVertical,
                topbarRemoved,
                sidebarBrand,
                winControlsVisible,
            };
        });
        console.log('[verify:ui] V3 Boot Checks:', JSON.stringify(bootChecks));
        if (
            !bootChecks.subjectVisible
            || !bootChecks.capsuleVisible
            || !bootChecks.vaultLibraryActive
            || !bootChecks.railVisible
            || !bootChecks.railItemsVertical
            || !bootChecks.topbarRemoved
            || bootChecks.sidebarBrand !== 'UniStudy'
            || !bootChecks.winControlsVisible
        ) {
            throw new Error(`V3 workbench boot invariant failed: ${JSON.stringify(bootChecks)}`);
        }

        // Verify mathematical single-baseline alignment (Y_center = 28px ± 1px) & unified 36px Grokbot surface across all 4 columns!
        const topBandChecks = await win.evaluate(() => {
            const selectors = [
                ['railHome', '#workspaceBackToOverviewBtn'],
                ['brand', '.v3-sidebar-top__brand'],
                ['leftSearch', '#v3SubjectSearchToggleBtn'],
                ['leftAdd', '#createNewAgentBtn'],
                ['leftToggle', '#v3LeftSidebarToggleBtn'],
                ['capsule', '#v3SubjectCapsuleBtn'],
                ['stageSwitch', '.v3-floating-stage-switch'],
                ['vaultSettings', '#v3VaultSettingsBtn'],
                ['vaultClose', '#v3VaultCollapseBtn'],
                ['winMin', '#minimize-btn'],
            ];
            const items = selectors.map(([name, sel]) => {
                const node = document.querySelector(sel);
                const r = node ? node.getBoundingClientRect() : null;
                const cs = node ? getComputedStyle(node) : null;
                return {
                    name,
                    height: r ? Math.round(r.height * 10) / 10 : -1,
                    centerY: r ? Math.round((r.top + r.height / 2) * 10) / 10 : -1,
                    bg: cs ? cs.backgroundColor : '',
                };
            });
            const centers = items.map((i) => i.centerY);
            const spreadY = Math.round((Math.max(...centers) - Math.min(...centers)) * 10) / 10;
            const heights = items.map((i) => i.height);
            const vaultLeftBtns = document.querySelectorAll('.v3-vault-top__left button').length;
            const centerPanelBg = getComputedStyle(document.querySelector('.v3-chat-stage')).backgroundColor;
            const rightPanelBg = getComputedStyle(document.querySelector('.v3-right-vault')).backgroundColor;
            const uploadBtnBg = getComputedStyle(document.getElementById('importTopicKnowledgeBaseFilesBtn')).backgroundColor;
            const winBtnIds = ['minimize-btn', 'maximize-btn', 'close-btn'];
            const winBtnRects = winBtnIds.map((id) => {
                const el = document.getElementById(id);
                const r = el.getBoundingClientRect();
                const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
                return { id, r, hitOk: Boolean(hit && (hit === el || el.contains(hit))), hitDesc: hit ? `${hit.tagName}#${hit.id}.${hit.className}` : 'null' };
            });
            const dragOverlaps = [];
            for (const node of document.querySelectorAll('*')) {
                const cs = getComputedStyle(node);
                const ar = cs.getPropertyValue('-webkit-app-region') || cs.appRegion || '';
                if (ar.trim() !== 'drag') continue;
                const r = node.getBoundingClientRect();
                if (r.width <= 0 || r.height <= 0) continue;
                for (const wb of winBtnRects) {
                    const overlaps = r.left < wb.r.right && r.right > wb.r.left && r.top < wb.r.bottom && r.bottom > wb.r.top;
                    if (overlaps) dragOverlaps.push({ dragClass: node.className || node.tagName, btn: wb.id, dragRight: Math.round(r.right), btnLeft: Math.round(wb.r.left) });
                }
            }
            const winControlsHitOk = winBtnRects.every((w) => w.hitOk);
            const winControlsHitDiag = winBtnRects.map((w) => ({ id: w.id, hitOk: w.hitOk, hitDesc: w.hitDesc }));
            return { items, spreadY, minH: Math.min(...heights), maxH: Math.max(...heights), vaultLeftBtns, centerPanelBg, rightPanelBg, uploadBtnBg, winControlsHitOk, winControlsHitDiag, dragOverlaps };
        });
        console.log('[verify:ui] Unified Grokbot Top-Band Geometry Checks:', JSON.stringify(topBandChecks));
        if (
            topBandChecks.spreadY > 1.2
            || topBandChecks.minH < 35
            || topBandChecks.maxH > 37
            || topBandChecks.vaultLeftBtns !== 1
            || topBandChecks.centerPanelBg !== 'rgb(252, 252, 252)'
            || topBandChecks.rightPanelBg !== 'rgb(252, 252, 252)'
            || topBandChecks.uploadBtnBg !== 'rgb(255, 255, 255)'
            || !topBandChecks.winControlsHitOk
            || topBandChecks.dragOverlaps.length > 0
        ) {
            throw new Error(`Unified Top-Band Alignment invariant failed: ${JSON.stringify(topBandChecks)}`);
        }

        // Verify real click on #maximize-btn works end-to-end while the right sidebar is OPEN!
        const beforeMax = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.isMaximized?.() ?? false);
        await win.click('#maximize-btn');
        await win.waitForTimeout(260);
        const afterMax = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.isMaximized?.() ?? false);
        await win.click('#maximize-btn');
        await win.waitForTimeout(260);
        const afterRestore = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.isMaximized?.() ?? false);
        await win.setViewportSize({ width: 1440, height: 900 });
        await win.waitForTimeout(160);
        console.log('[verify:ui] Top-Right Window Controls Real Click Checks:', JSON.stringify({ beforeMax, afterMax, afterRestore }));
        if (beforeMax === afterMax || afterRestore !== beforeMax) {
            throw new Error(`Top-right #maximize-btn real click failed while right sidebar open: ${JSON.stringify({ beforeMax, afterMax, afterRestore })}`);
        }

        // Verify DSH/ZCode stroke SVG icon hydration (0 unhydrated Material font icons) + Grokbot capsule resting vs hover chevron
        await win.mouse.move(10, 10);
        await win.waitForTimeout(160);
        const iconAndCapsuleRestChecks = await win.evaluate(() => {
            const allIcons = Array.from(document.querySelectorAll('.material-symbols-outlined'));
            const unhydrated = allIcons.filter((n) => !n.classList.contains('dsh-svg-icon') || !n.querySelector('svg.dsh-icon-svg'));
            const chev = document.getElementById('v3CapsuleSidebarIcon');
            const chevStyle = chev ? getComputedStyle(chev) : null;
            const modelModeIcon = document.querySelector('#chatModelModeBtn .material-symbols-outlined');
            const modelModeIconPx = modelModeIcon ? Number.parseFloat(getComputedStyle(modelModeIcon).fontSize) : -1;
            return {
                totalIcons: allIcons.length,
                unhydratedCount: unhydrated.length,
                unhydratedSample: unhydrated.slice(0, 5).map((n) => (n.textContent || '').trim()),
                modelModeIconPx,
                restingChevWidth: chev ? Math.round(chev.getBoundingClientRect().width) : -1,
                restingChevOpacity: chevStyle ? Number.parseFloat(chevStyle.opacity) : -1,
            };
        });
        await win.hover('#v3SubjectCapsuleBtn');
        await win.waitForTimeout(260);
        const capsuleHoverChecks = await win.evaluate(() => {
            const chev = document.getElementById('v3CapsuleSidebarIcon');
            const chevStyle = chev ? getComputedStyle(chev) : null;
            return {
                hoverChevWidth: chev ? Math.round(chev.getBoundingClientRect().width) : -1,
                hoverChevOpacity: chevStyle ? Number.parseFloat(chevStyle.opacity) : -1,
            };
        });
        await win.screenshot({ path: path.join(OUT_DIR, '01f_v3_capsule_hover_light.png') });
        await win.mouse.move(10, 10);
        await win.waitForTimeout(180);
        console.log('[verify:ui] DSH SVG Icons & Grokbot Capsule Motion Checks:', JSON.stringify({ ...iconAndCapsuleRestChecks, ...capsuleHoverChecks }));
        if (
            iconAndCapsuleRestChecks.unhydratedCount > 0
            || iconAndCapsuleRestChecks.modelModeIconPx <= 0
            || iconAndCapsuleRestChecks.modelModeIconPx > 14.5
            || iconAndCapsuleRestChecks.restingChevWidth > 1
            || iconAndCapsuleRestChecks.restingChevOpacity > 0.05
            || capsuleHoverChecks.hoverChevWidth < 10
            || capsuleHoverChecks.hoverChevOpacity < 0.5
        ) {
            throw new Error(`Icon/Capsule Grokbot invariant failed: ${JSON.stringify({ ...iconAndCapsuleRestChecks, ...capsuleHoverChecks })}`);
        }

        // Verify #chatModelModeMenu opens right-aligned cleanly inside .chat-stage (never clipped by right sidebar!)
        await win.click('#chatModelModeBtn');
        await win.waitForTimeout(180);
        const modelMenuBounds = await win.evaluate(() => {
            const menu = document.getElementById('chatModelModeMenu');
            const stage = document.querySelector('.chat-stage');
            const mr = menu?.getBoundingClientRect?.();
            const sr = stage?.getBoundingClientRect?.();
            return {
                open: Boolean(menu && !menu.classList.contains('hidden')),
                menuLeft: mr ? Math.round(mr.left) : -1,
                menuRight: mr ? Math.round(mr.right) : -1,
                stageLeft: sr ? Math.round(sr.left) : -1,
                stageRight: sr ? Math.round(sr.right) : -1,
                clippedRight: Boolean(mr && sr && mr.right > sr.right + 2),
                clippedLeft: Boolean(mr && sr && mr.left < sr.left - 2),
            };
        });
        await win.screenshot({ path: path.join(OUT_DIR, '01g_v3_model_menu_unclipped_light.png') });
        await win.keyboard.press('Escape');
        await win.waitForTimeout(120);
        console.log('[verify:ui] Model Mode Menu Bounds Checks:', JSON.stringify(modelMenuBounds));
        if (!modelMenuBounds.open || modelMenuBounds.clippedRight || modelMenuBounds.clippedLeft) {
            throw new Error(`Model mode menu clipping invariant failed: ${JSON.stringify(modelMenuBounds)}`);
        }

        // 1. V3 Workbench Direct Landing (Light) — Left Subject Switcher + Dedicated Left Toggle + Center Capsule Popover + Right Vault 资料库
        // Verify dedicated #v3LeftSidebarToggleBtn left-click collapses & expands the left sidebar cleanly!
        await win.click('#v3LeftSidebarToggleBtn');
        await win.waitForTimeout(260);
        const capsuleCollapsedChecks = await win.evaluate(() => {
            const layout = document.getElementById('workspaceSubjectPage');
            const sidebar = document.getElementById('workspaceSidebar');
            const toggleBtn = document.getElementById('v3LeftSidebarToggleBtn');
            const sidebarRect = sidebar?.getBoundingClientRect?.();
            const chatRect = document.querySelector('.chat-stage')?.getBoundingClientRect?.();
            return {
                leftCollapsedClass: layout?.classList.contains('layout--left-collapsed') || false,
                sidebarHidden: !sidebarRect || sidebarRect.width === 0 || getComputedStyle(sidebar).display === 'none',
                chatStageWidth: Math.round(chatRect?.width || 0),
                toggleCollapsedClass: toggleBtn?.classList.contains('is-sidebar-collapsed') || false,
                ariaExpanded: toggleBtn?.getAttribute('aria-expanded') || '',
                popoverHidden: document.getElementById('v3CapsulePopover')?.classList.contains('hidden') !== false,
            };
        });
        console.log('[verify:ui] Dedicated Left-Sidebar Collapse Checks:', JSON.stringify(capsuleCollapsedChecks));
        if (
            !capsuleCollapsedChecks.leftCollapsedClass
            || !capsuleCollapsedChecks.sidebarHidden
            || capsuleCollapsedChecks.chatStageWidth < 500
            || !capsuleCollapsedChecks.toggleCollapsedClass
            || capsuleCollapsedChecks.ariaExpanded !== 'false'
            || !capsuleCollapsedChecks.popoverHidden
        ) {
            throw new Error(`Left-sidebar collapse invariant failed: ${JSON.stringify(capsuleCollapsedChecks)}`);
        }
        await win.screenshot({ path: path.join(OUT_DIR, '01b_v3_left_sidebar_collapsed_light.png') });

        // Click left toggle button again to re-expand the left sidebar
        await win.click('#v3LeftSidebarToggleBtn');
        await win.waitForTimeout(260);
        const capsuleExpandedChecks = await win.evaluate(() => {
            const layout = document.getElementById('workspaceSubjectPage');
            const sidebar = document.getElementById('workspaceSidebar');
            const toggleBtn = document.getElementById('v3LeftSidebarToggleBtn');
            const sidebarRect = sidebar?.getBoundingClientRect?.();
            return {
                leftCollapsedClass: layout?.classList.contains('layout--left-collapsed') || false,
                sidebarWidth: Math.round(sidebarRect?.width || 0),
                ariaExpanded: toggleBtn?.getAttribute('aria-expanded') || '',
            };
        });
        console.log('[verify:ui] Dedicated Left-Sidebar Expand Checks:', JSON.stringify(capsuleExpandedChecks));
        if (
            capsuleExpandedChecks.leftCollapsedClass
            || capsuleExpandedChecks.sidebarWidth < 160
            || capsuleExpandedChecks.ariaExpanded !== 'true'
        ) {
            throw new Error(`Left-sidebar expand invariant failed: ${JSON.stringify(capsuleExpandedChecks)}`);
        }

        // 1c. Dynamic 0..N Pinned Subjects Drag-to-Pin / Reorder / Drag-to-Unpin E2E (matches Grokbot!)
        // First unpin any existing pinned cards via right-click so we deterministically verify 0 -> 3 -> 2 flow
        while (await win.locator('#v3PinnedSubjectsGrid .v3-pinned-card').count() > 0) {
            const firstPinned = win.locator('#v3PinnedSubjectsGrid .v3-pinned-card').first();
            await firstPinned.click({ button: 'right' });
            await win.waitForTimeout(160);
            await win.click('[data-subject-action="toggle-pin"]');
            await win.waitForTimeout(160);
        }
        const zeroPinnedChecks = await win.evaluate(() => ({
            pinnedCount: document.querySelectorAll('#v3PinnedSubjectsGrid .v3-pinned-card').length,
            gridHidden: document.getElementById('v3PinnedSubjectsGrid')?.classList.contains('hidden') || false,
            visibleRows: Array.from(document.querySelectorAll('#agentList .v3-subject-row')).filter((r) => !r.hidden).length,
        }));
        console.log('[verify:ui] Dynamic Pinned 0-State Checks:', JSON.stringify(zeroPinnedChecks));
        if (zeroPinnedChecks.pinnedCount !== 0 || !zeroPinnedChecks.gridHidden || zeroPinnedChecks.visibleRows < 2) {
            throw new Error(`Dynamic 0-pinned state invariant failed: ${JSON.stringify(zeroPinnedChecks)}`);
        }
        await win.screenshot({ path: path.join(OUT_DIR, '01c_v3_pinned_0_list_light.png') });

        // Drag first visible row UP into top drop zone to pin (0 -> 1)
        const pinnedCount = () => win.locator('#v3PinnedSubjectsGrid .v3-pinned-card').count();
        const waitForPinnedCount = async (expected, timeoutMs = 2500) => {
            const deadline = Date.now() + timeoutMs;
            while (Date.now() < deadline) {
                if (await pinnedCount() === expected) return true;
                await win.waitForTimeout(80);
            }
            return false;
        };
        const dragRowToPinOnce = async () => {
            const row = win.locator('#agentList .v3-subject-row:not([hidden])').first();
            const rowBox = await row.boundingBox();
            const scrollBox = await win.locator('.v3-sidebar-scroll').boundingBox();
            if (!rowBox || !scrollBox) throw new Error('Missing sidebar boxes for drag-to-pin');
            await win.mouse.move(rowBox.x + rowBox.width / 2, rowBox.y + rowBox.height / 2);
            await win.mouse.down();
            await win.mouse.move(rowBox.x + rowBox.width / 2, rowBox.y + rowBox.height / 2 - 14, { steps: 3 });
            await win.mouse.move(scrollBox.x + scrollBox.width / 2, scrollBox.y + 36, { steps: 8 });
            await win.waitForTimeout(120);
            await win.mouse.up();
        };
        // A synthetic drag can be dropped before the sortable starts tracking it;
        // wait for the pin to land and retry the gesture once instead of a fixed sleep.
        const dragRowToPin = async () => {
            const before = await pinnedCount();
            for (let attempt = 0; attempt < 2; attempt += 1) {
                await dragRowToPinOnce();
                if (await waitForPinnedCount(before + 1)) return;
            }
        };
        await dragRowToPin();
        await dragRowToPin();
        await dragRowToPin();

        const threePinnedChecks = await win.evaluate(() => ({
            pinnedCount: document.querySelectorAll('#v3PinnedSubjectsGrid .v3-pinned-card').length,
            gridHidden: document.getElementById('v3PinnedSubjectsGrid')?.classList.contains('hidden') || false,
            ids: Array.from(document.querySelectorAll('#v3PinnedSubjectsGrid .v3-pinned-card')).map((el) => el.dataset.agentId),
        }));
        console.log('[verify:ui] Dynamic Pinned 3-Items Drag-to-Pin Checks:', JSON.stringify(threePinnedChecks));
        if (threePinnedChecks.pinnedCount < 3 || threePinnedChecks.gridHidden) {
            throw new Error(`Dynamic 3-pinned drag-to-pin invariant failed: ${JSON.stringify(threePinnedChecks)}`);
        }
        await win.screenshot({ path: path.join(OUT_DIR, '01d_v3_pinned_3_grid_light.png') });

        // Drag first pinned card DOWN into #agentList to unpin (3 -> 2)
        // Let the pin animation and list relayout settle before measuring drop targets.
        await win.waitForTimeout(300);
        const dragPinnedToListOnce = async (captureScreenshot) => {
            const pinnedCardBox = await win.locator('#v3PinnedSubjectsGrid .v3-pinned-card').first().boundingBox();
            const listBox = await win.locator('#agentList').boundingBox();
            if (!pinnedCardBox || !listBox) throw new Error('Missing boxes for drag-to-unpin');
            await win.mouse.move(pinnedCardBox.x + pinnedCardBox.width / 2, pinnedCardBox.y + pinnedCardBox.height / 2);
            await win.mouse.down();
            await win.mouse.move(pinnedCardBox.x + pinnedCardBox.width / 2, pinnedCardBox.y + pinnedCardBox.height / 2 + 16, { steps: 3 });
            await win.mouse.move(listBox.x + listBox.width / 2, listBox.y + Math.max(44, listBox.height / 2), { steps: 10 });
            await win.waitForTimeout(160);
            if (captureScreenshot) await win.screenshot({ path: path.join(OUT_DIR, '01e_v3_dragging_unpin_light.png') });
            await win.mouse.up();
        };
        for (let attempt = 0; attempt < 2; attempt += 1) {
            await dragPinnedToListOnce(attempt === 0);
            if (await waitForPinnedCount(threePinnedChecks.pinnedCount - 1)) break;
        }

        const afterUnpinChecks = await win.evaluate(() => ({
            pinnedCount: document.querySelectorAll('#v3PinnedSubjectsGrid .v3-pinned-card').length,
            visibleRows: Array.from(document.querySelectorAll('#agentList .v3-subject-row')).filter((r) => !r.hidden).length,
        }));
        console.log('[verify:ui] Dynamic Drag-to-Unpin Checks:', JSON.stringify(afterUnpinChecks));
        if (afterUnpinChecks.pinnedCount !== threePinnedChecks.pinnedCount - 1 || afterUnpinChecks.visibleRows < 1) {
            throw new Error(`Dynamic drag-to-unpin invariant failed: ${JSON.stringify(afterUnpinChecks)}`);
        }

        // Left-click capsule toggles the Right Sidebar directly (exact Grokbot behavior!); right-click opens topic/branch popover!
        await win.click('#v3SubjectCapsuleBtn');
        await win.waitForTimeout(260);
        const capsuleRightCollapseCheck = await win.evaluate(() => {
            const activeBtn = document.getElementById('workspaceOpenSubjectBtn');
            const activePath = activeBtn?.querySelector('svg.lucide-message-circle path');
            return {
                rightCollapsed: document.getElementById('workspaceSubjectPage')?.classList.contains('layout--right-collapsed') || false,
                popoverHidden: document.getElementById('v3CapsulePopover')?.classList.contains('hidden') !== false,
                activeRailBg: activeBtn ? getComputedStyle(activeBtn).backgroundColor : '',
                activeRailColor: activeBtn ? getComputedStyle(activeBtn).color : '',
                activeIconFill: activePath ? getComputedStyle(activePath).fill : '',
            };
        });
        console.log('[verify:ui] Center Capsule -> Right Sidebar Toggle Checks:', JSON.stringify(capsuleRightCollapseCheck));
        if (
            !capsuleRightCollapseCheck.rightCollapsed
            || !capsuleRightCollapseCheck.popoverHidden
            || capsuleRightCollapseCheck.activeRailBg !== 'rgb(235, 235, 238)'
            || capsuleRightCollapseCheck.activeRailColor !== 'rgb(24, 24, 27)'
            || capsuleRightCollapseCheck.activeIconFill !== 'rgb(24, 24, 27)'
        ) {
            throw new Error(`Center capsule right-sidebar toggle / inverted rail invariant failed: ${JSON.stringify(capsuleRightCollapseCheck)}`);
        }
        await win.click('#v3SubjectCapsuleBtn');
        await win.waitForTimeout(260);
        const rightReopened = await win.evaluate(() => !document.getElementById('workspaceSubjectPage')?.classList.contains('layout--right-collapsed'));
        if (!rightReopened) {
            throw new Error('Second left-click on #v3SubjectCapsuleBtn did not reopen right sidebar');
        }
        // Right-click capsule opens the quick topic & branch menu when needed
        await win.click('#v3SubjectCapsuleBtn', { button: 'right' });
        await win.waitForTimeout(250);
        const nonBranchTopic = win.locator('#v3CapsuleTopicsList .v3-capsule-popover__topic').last();
        if (await nonBranchTopic.count()) {
            await nonBranchTopic.click();
            await win.waitForTimeout(700);
        } else {
            await win.keyboard.press('Escape');
            await win.waitForTimeout(150);
        }
        await win.screenshot({ path: path.join(OUT_DIR, '01_v3_workbench_light.png') });

        // Verify live DSH runtime reports 29 plugins + 12 tools (including study_subagent)
        const dshStatus = await win.evaluate(async () => {
            const res = await window.chatAPI?.dshGetStatus?.({});
            return res?.data || res;
        });
        const pluginCount = dshStatus?.mountedPlugins?.length || 0;
        const toolCount = dshStatus?.registeredTools?.length || 0;
        const hasSubagent = Boolean(dshStatus?.registeredTools?.includes('study_subagent'));
        const hasTopicMemo = Boolean(dshStatus?.registeredTools?.includes('study_topic_memo'));
        const hasProfilePatch = Boolean(dshStatus?.registeredTools?.includes('study_profile_patch'));
        console.log(`[verify:ui] DSH Status: plugins=${pluginCount}, tools=${toolCount}, study_subagent=${hasSubagent}, topic_memo=${hasTopicMemo}, profile_patch=${hasProfilePatch}`);
        if (pluginCount < 27 || toolCount < 13 || !hasSubagent || !hasTopicMemo || !hasProfilePatch) {
            throw new Error(`Unexpected DSH runtime counts: plugins=${pluginCount} (expected >=27), tools=${toolCount} (expected >=13), study_subagent=${hasSubagent}, topic_memo=${hasTopicMemo}, profile_patch=${hasProfilePatch}`);
        }

        // 2. Center Floating Capsule Popover + Right Vault 学习台 (Light) + Live Studio Artifact Feed check
        await win.click('#v3VaultTabStudioBtn');
        await win.waitForTimeout(300);
        const studioFeedChecks = await win.evaluate(() => ({
            feedVisible: !document.getElementById('v3StudioArtifactsFeed')?.classList.contains('hidden'),
            feedRowCount: document.querySelectorAll('#v3StudioArtifactsFeed .v3-studio-feed-row').length,
            emptyStateHidden: (() => {
                const empty = document.querySelector('#notesList .empty-list-state');
                return !empty || getComputedStyle(empty).display === 'none';
            })(),
            coreToolCount: document.querySelectorAll('.v3-studio-core-grid .v3-studio-chip').length,
            moreDrawerCollapsedByDefault: document.getElementById('v3StudioMoreToolsDrawer')?.classList.contains('hidden') === true,
            harnessPillHiddenInSidebar: document.getElementById('dshStatusPillBtn')?.classList.contains('hidden') === true,
            vaultHeroHidden: document.getElementById('v3VaultHero')?.classList.contains('hidden') === true,
            vaultSettingsCircleVisible: Boolean(document.getElementById('v3VaultSettingsBtn')?.offsetParent),
            vaultCloseCircleVisible: Boolean(document.getElementById('v3VaultCollapseBtn')?.offsetParent),
            vaultDividerVisible: Boolean(document.querySelector('.v3-vault-top__divider')?.offsetParent),
            studioDeckHiddenByDefault: document.getElementById('studioInteractiveDeck')?.classList.contains('hidden') === true,
        }));
        console.log('[verify:ui] Round 6 Studio Live Artifact Feed Checks:', JSON.stringify(studioFeedChecks));
        if (
            !studioFeedChecks.feedVisible
            || studioFeedChecks.feedRowCount < 1
            || !studioFeedChecks.emptyStateHidden
            || studioFeedChecks.coreToolCount !== 4
            || !studioFeedChecks.moreDrawerCollapsedByDefault
            || !studioFeedChecks.harnessPillHiddenInSidebar
            || !studioFeedChecks.vaultHeroHidden
            || !studioFeedChecks.vaultSettingsCircleVisible
            || !studioFeedChecks.vaultCloseCircleVisible
            || !studioFeedChecks.vaultDividerVisible
            || !studioFeedChecks.studioDeckHiddenByDefault
        ) {
            throw new Error(`Studio Live Artifact Feed invariant failed: ${JSON.stringify(studioFeedChecks)}`);
        }
        await win.click('#v3StudioMoreToolsBtn');
        await win.waitForTimeout(220);
        await win.screenshot({ path: path.join(OUT_DIR, '02b_v3_studio_more_expanded_light.png') });
        await win.click('#v3StudioMoreToolsBtn');
        await win.waitForTimeout(180);
        await win.click('#v3SubjectCapsuleBtn', { button: 'right' });
        await win.waitForTimeout(300);
        await win.screenshot({ path: path.join(OUT_DIR, '02_v3_capsule_studio_light.png') });
        // Open Subject Settings modal to verify Grokbot Image 5 pastel banner
        await win.click('[data-capsule-action="subject-settings"]');
        await win.waitForTimeout(280);
        await win.screenshot({ path: path.join(OUT_DIR, '02i_subject_settings_pastel_light.png') });
        await win.keyboard.press('Escape');
        await win.waitForTimeout(220);

        const ensureStudioMoreToolsOpen = async () => {
            const isHidden = await win.evaluate(() => (
                document.getElementById('v3StudioMoreToolsDrawer')?.classList.contains('hidden') === true
            ));
            if (isHidden) {
                await win.click('#v3StudioMoreToolsBtn');
                await win.waitForTimeout(180);
            }
        };

        // 2a. Round 5: Socratic "引导学" Study Mode toggle + Minimalist Pill (no permanent banner) + Strict level cycle (Light)
        const alreadyStudyOn = await win.evaluate(() => (
            document.getElementById('dshStudyModeBtn')?.classList.contains('is-active') || false
        ));
        if (!alreadyStudyOn) {
            await win.click('#dshStudyModeBtn');
            await win.waitForTimeout(250);
        }
        const studyModeOn = await win.evaluate(() => ({
            btnActive: document.getElementById('dshStudyModeBtn')?.classList.contains('is-active') || false,
            bannerHidden: document.getElementById('dshStudyModeBanner')?.classList.contains('hidden') === true,
            isStrict: document.getElementById('dshStudyModeBtn')?.classList.contains('is-strict') || false,
        }));
        await win.click('#dshStudyModeBtn', { button: 'right' });
        await win.waitForTimeout(220);
        const studyModeStrict = await win.evaluate(() => ({
            isStrict: document.getElementById('dshStudyModeBtn')?.classList.contains('is-strict') || false,
            label: (document.getElementById('dshStudyModeBtn')?.textContent || '').trim(),
        }));
        console.log('[verify:ui] Round 5 Socratic Study Mode Checks:', JSON.stringify({ ...studyModeOn, strict: studyModeStrict }));
        if (!studyModeOn.btnActive || !studyModeOn.bannerHidden || studyModeStrict.isStrict === studyModeOn.isStrict) {
            throw new Error(`Socratic Study Mode invariant failed: ${JSON.stringify({ ...studyModeOn, strict: studyModeStrict })}`);
        }
        await win.screenshot({ path: path.join(OUT_DIR, '02f_socratic_study_mode_light.png') });
        await win.click('#dshStudyModeBtn');
        await win.waitForTimeout(200);

        // 2b. Claude × ZCode In-Chat Artifact Card -> Right 50/50 Artifact Side-Pane (Light)
        const artifactCard = win.locator('.dsh-chat-artifact-card [data-artifact-open]').first();
        if (await artifactCard.count()) {
            await artifactCard.click();
            await win.waitForTimeout(450);
            const artifactChecks = await win.evaluate(() => {
                const collapsedMsg = document.querySelector('.message-item--artifact-collapsed');
                const hiddenChild = collapsedMsg?.querySelector('.md-content > :not(.reasoning-bubble):not(.tool-request-bubble):not(.unistudy-tool-result-bubble):not(.dsh-tool-timeline)');
                const inlineCollapsedHidden = hiddenChild ? getComputedStyle(hiddenChild).display === 'none' : Boolean(collapsedMsg);
                const meterTrigger = document.querySelector('.dsh-context-meter__trigger');
                const meterHeight = meterTrigger ? Math.round(meterTrigger.getBoundingClientRect().height) : 0;
                const winBtnRects = ['minimize-btn', 'maximize-btn', 'close-btn'].map((id) => {
                    const el = document.getElementById(id);
                    const r = el.getBoundingClientRect();
                    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
                    return { id, r, hitOk: Boolean(hit && (hit === el || el.contains(hit))) };
                });
                const artifactDragOverlaps = [];
                for (const node of document.querySelectorAll('*')) {
                    const cs = getComputedStyle(node);
                    const ar = cs.getPropertyValue('-webkit-app-region') || cs.appRegion || '';
                    if (ar.trim() !== 'drag') continue;
                    const r = node.getBoundingClientRect();
                    if (r.width <= 0 || r.height <= 0) continue;
                    for (const wb of winBtnRects) {
                        if (r.left < wb.r.right && r.right > wb.r.left && r.top < wb.r.bottom && r.bottom > wb.r.top) {
                            artifactDragOverlaps.push({ dragClass: node.className || node.tagName, btn: wb.id });
                        }
                    }
                }
                return {
                    canvasVisible: !document.getElementById('v3ArtifactCanvas')?.classList.contains('hidden'),
                    wideActive: document.body.classList.contains('v3-artifact-wide'),
                    title: document.getElementById('v3ArtifactTitle')?.textContent?.trim() || '',
                    openCardPill: document.querySelector('.dsh-chat-artifact-card.is-open-in-pane .dsh-chat-artifact-card__action')?.textContent?.trim() || '',
                    inlineCollapsedHidden,
                    meterHeight,
                    winControlsHitOk: winBtnRects.every((w) => w.hitOk),
                    artifactDragOverlaps,
                };
            });
            console.log('[verify:ui] Sprint 1 Artifact Side-Pane Checks:', JSON.stringify(artifactChecks));
            if (!artifactChecks.canvasVisible || !artifactChecks.wideActive || !artifactChecks.title || !artifactChecks.inlineCollapsedHidden || artifactChecks.meterHeight > 36 || !artifactChecks.winControlsHitOk || artifactChecks.artifactDragOverlaps.length > 0) {
                throw new Error(`Artifact side-pane invariant failed: ${JSON.stringify(artifactChecks)}`);
            }
            await win.screenshot({ path: path.join(OUT_DIR, '02b_artifact_sidepane_light.png') });
            await win.click('#v3ArtifactCloseBtn');
            await win.waitForTimeout(250);
        }

        // 2c. Sprint 2: "一节一节学" Interactive Study Companion with real KaTeX Math & Inline Recall (Light)
        await ensureStudioMoreToolsOpen();
        await win.click('#openCompanionStudioBtn');
        await win.waitForTimeout(450);
        await win.selectOption('[data-comp-preset-select]', 'probabilityPoisson');
        await win.waitForTimeout(450);
        const companionChecks = await win.evaluate(() => ({
            shellVisible: Boolean(document.querySelector('.dsh-companion-shell')),
            katexCount: document.querySelectorAll('#v3ArtifactCanvasBody .katex').length,
            sectionCount: document.querySelectorAll('.dsh-comp-step').length,
            quizOptCount: document.querySelectorAll('.dsh-comp-quiz-opt').length,
        }));
        console.log('[verify:ui] Sprint 2 Study Companion Checks:', JSON.stringify(companionChecks));
        if (!companionChecks.shellVisible || companionChecks.katexCount < 4 || companionChecks.quizOptCount < 3) {
            throw new Error(`Study Companion KaTeX/Recall invariant failed: ${JSON.stringify(companionChecks)}`);
        }
        // Answer question 1 if not already answered in persisted state
        const firstQuizOpt = win.locator('.dsh-comp-quiz-opt').first();
        if (await firstQuizOpt.isEnabled()) {
            await firstQuizOpt.click();
            await win.waitForTimeout(300);
        }
        await win.screenshot({ path: path.join(OUT_DIR, '02c_study_companion_katex_light.png') });
        await win.click('#v3ArtifactCloseBtn');
        await win.waitForTimeout(250);

        // 2d. Sprint 3: Two-host Audio Overview + Convert Artifact to Source + Grounding Scope Pill (Light)
        await ensureStudioMoreToolsOpen();
        await win.click('#openAudioOverviewStudioBtn');
        await win.waitForSelector('#v3ArtifactCanvasBody .dsh-audio-shell', { timeout: 150000 });
        await win.waitForTimeout(200);
        await win.click('[data-audio-play]');
        await win.waitForTimeout(300);
        await win.click('[data-audio-speed]');
        await win.waitForTimeout(200);
        const audioChecks = await win.evaluate(() => ({
            shellVisible: Boolean(document.querySelector('.dsh-audio-shell')),
            playing: Boolean(document.querySelector('.dsh-audio-deck.is-playing')),
            turnCount: document.querySelectorAll('.dsh-audio-turn').length,
            speedLabel: document.querySelector('[data-audio-speed]')?.textContent?.trim() || '',
        }));
        console.log('[verify:ui] Sprint 3 Audio Overview Checks:', JSON.stringify(audioChecks));
        if (!audioChecks.shellVisible || !audioChecks.playing || audioChecks.turnCount < 6 || audioChecks.speedLabel !== '1.25x') {
            throw new Error(`Audio Overview invariant failed: ${JSON.stringify(audioChecks)}`);
        }
        await win.screenshot({ path: path.join(OUT_DIR, '02d_notebooklm_audio_overview_light.png') });

        // Test NotebookLM "Convert Artifact to Source" + Live Grounding Scope Pill (and clean up synthetic doc!)
        const convertedDocId = await win.evaluate(async () => {
            const beforeIds = new Set(Array.from(document.querySelectorAll('#topicKnowledgeBaseFiles .kb-document-row')).map((n) => n.dataset.documentId));
            let createdId = '';
            const handler = (ev) => {
                const items = ev?.detail?.items || [];
                if (items[0]?.id && !beforeIds.has(items[0].id)) {
                    createdId = items[0].id;
                }
            };
            document.addEventListener('unistudy:artifact-to-source', handler, { once: true });
            document.getElementById('v3ArtifactToSourceBtn')?.click();
            await new Promise((r) => setTimeout(r, 900));
            return createdId;
        });
        const groundingPillChecks = await win.evaluate(() => {
            const pill = document.getElementById('v3GroundingScopePill');
            return {
                visible: Boolean(pill && !pill.classList.contains('hidden')),
                label: document.getElementById('v3GroundingScopeLabel')?.textContent?.trim() || '',
                totalCount: Number(pill?.dataset?.totalCount || 0),
            };
        });
        console.log('[verify:ui] Sprint 3 Convert-to-Source & Grounding Pill Checks:', JSON.stringify({ convertedDocId, ...groundingPillChecks }));
        if (!convertedDocId || !groundingPillChecks.visible || groundingPillChecks.totalCount < 1) {
            throw new Error(`Convert-to-Source / Grounding Pill invariant failed: ${JSON.stringify({ convertedDocId, ...groundingPillChecks })}`);
        }

        // Phase IV: Open converted source in Right Vault Reader to verify NotebookLM Instant Source Guide!
        await win.click('#v3ArtifactCloseBtn');
        await win.waitForTimeout(250);
        await win.click('#v3VaultTabLibraryBtn');
        await win.waitForTimeout(300);
        const convertedDocRow = win.locator(`#topicKnowledgeBaseFiles .kb-document-row[data-document-id="${convertedDocId}"]`).first();
        if (await convertedDocRow.count()) {
            await convertedDocRow.click();
            await win.waitForTimeout(600);
            const sourceGuideChecks = await win.evaluate(() => ({
                guideVisible: !document.getElementById('workspaceReaderPanel')?.classList.contains('hidden'),
                kpiCount: document.querySelectorAll('#readerGuideContent .reader-instant-guide__kpis span').length,
                questionCount: document.querySelectorAll('#readerGuideContent .reader-instant-question-btn').length,
                outlineCount: document.querySelectorAll('#readerGuideContent .reader-instant-outline-btn').length,
                searchInputReady: Boolean(document.getElementById('workspaceReaderSearchInput')),
                collapseBtnReady: Boolean(document.querySelector('[data-reader-toggle-guide]')),
            }));
            console.log('[verify:ui] Phase IV+V Instant Source Guide Checks:', JSON.stringify(sourceGuideChecks));
            if (!sourceGuideChecks.guideVisible || sourceGuideChecks.kpiCount < 3 || sourceGuideChecks.questionCount < 3 || !sourceGuideChecks.searchInputReady || !sourceGuideChecks.collapseBtnReady) {
                throw new Error(`Instant Source Guide invariant failed: ${JSON.stringify(sourceGuideChecks)}`);
            }
            await win.screenshot({ path: path.join(OUT_DIR, '02h_instant_source_guide_light.png') });
            await win.click('#workspaceReaderBackBtn');
            await win.waitForTimeout(250);
        }

        // Clean up synthetic converted document so user's real workspace remains untouched
        await win.evaluate(async (docId) => {
            await window.chatAPI?.deleteKnowledgeBaseDocument?.(docId);
        }, convertedDocId);
        await win.waitForTimeout(300);
        await win.click('#v3VaultTabStudioBtn');
        await win.waitForTimeout(250);

        // 2e. Round 6: NotebookLM "考前速查" Exam Briefing Cheat Sheet (glossary filter + trap check + Q&A reveal)
        await ensureStudioMoreToolsOpen();
        await win.click('#openExamBriefingStudioBtn');
        await win.waitForSelector('#v3ArtifactCanvasBody .dsh-brief-shell', { timeout: 150000 });
        const alreadyCheckedTrap = await win.evaluate(() => document.querySelectorAll('.dsh-brief-trap.is-checked').length > 0);
        if (!alreadyCheckedTrap) {
            await win.click('[data-brief-trap-id] >> nth=0');
            await win.waitForTimeout(200);
        }
        const alreadyRevealedQa = await win.evaluate(() => document.querySelectorAll('.dsh-brief-qa__answer').length > 0);
        if (!alreadyRevealedQa) {
            await win.click('[data-brief-qa-toggle] >> nth=0');
            await win.waitForTimeout(250);
        }
        const briefingChecks = await win.evaluate(() => {
            const input = document.querySelector('[data-brief-search]');
            if (input) {
                input.value = 'did';
                input.dispatchEvent(new Event('input', { bubbles: true }));
            }
            const imeSafe = document.querySelector('[data-brief-search]') === input;
            const filteredCount = document.querySelectorAll('.dsh-brief-term').length;
            if (input) {
                input.value = '';
                input.dispatchEvent(new Event('input', { bubbles: true }));
            }
            return {
                shellVisible: Boolean(document.querySelector('.dsh-brief-shell')),
                glossaryCount: document.querySelectorAll('.dsh-brief-term').length,
                filteredCount,
                imeSafe,
                trapChecked: document.querySelectorAll('.dsh-brief-trap.is-checked').length,
                qaRevealed: document.querySelectorAll('.dsh-brief-qa__answer').length,
                meterPresent: Boolean(document.querySelector('.dsh-brief-meter__fill')),
            };
        });
        console.log('[verify:ui] Round 6+Phase V Exam Briefing Checks:', JSON.stringify(briefingChecks));
        if (!briefingChecks.shellVisible || briefingChecks.glossaryCount < 3 || !briefingChecks.imeSafe || briefingChecks.trapChecked < 1 || briefingChecks.qaRevealed < 1 || !briefingChecks.meterPresent) {
            throw new Error(`Exam Briefing invariant failed: ${JSON.stringify(briefingChecks)}`);
        }
        await win.screenshot({ path: path.join(OUT_DIR, '02e_notebooklm_exam_briefing_light.png') });

        // Round 7: Prove Floating Selection Action Bar live in real Electron!
        const selBarChecks = await win.evaluate(async () => {
            const target = document.querySelector('#v3ArtifactCanvasBody .dsh-brief-qa__answer')
                || document.querySelector('#v3ArtifactCanvasBody .dsh-brief-hero__title');
            if (!target) return { visible: false, btnCount: 0 };
            const range = document.createRange();
            range.selectNodeContents(target);
            const sel = window.getSelection();
            sel.removeAllRanges();
            sel.addRange(range);
            document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
            await new Promise((r) => setTimeout(r, 120));
            const bar = document.getElementById('v3SelectionActionBar');
            const renderedSvgs = bar ? bar.querySelectorAll('.material-symbols-outlined svg.dsh-icon-svg').length : 0;
            return {
                visible: Boolean(bar && !bar.classList.contains('hidden')),
                btnCount: bar ? bar.querySelectorAll('.v3-sel-bar__btn').length : 0,
                renderedSvgs,
            };
        });
        console.log('[verify:ui] Round 7 Floating Selection Action Bar Checks:', JSON.stringify(selBarChecks));
        if (!selBarChecks.visible || selBarChecks.btnCount !== 6 || selBarChecks.renderedSvgs !== 3) {
            throw new Error(`Floating Selection Action Bar invariant failed: ${JSON.stringify(selBarChecks)}`);
        }
        await win.screenshot({ path: path.join(OUT_DIR, '02g_selection_action_bar_light.png') });
        await win.evaluate(() => {
            window.getSelection?.()?.removeAllRanges?.();
            document.dispatchEvent(new KeyboardEvent('keyup', { key: 'Escape', bubbles: true }));
        });
        await win.waitForTimeout(150);

        await win.click('#v3ArtifactCloseBtn');
        await win.waitForTimeout(250);

        // 2h. DeepStudent Upgrade: Chinese/English Essay Grading & Sentence Polish Workbench (Light)
        await ensureStudioMoreToolsOpen();
        await win.click('#openEssayGraderStudioBtn');
        await win.waitForSelector('#v3ArtifactCanvasBody .dsh-essay-shell', { timeout: 15000 });
        await win.waitForTimeout(260);
        const essayOverviewChecks = await win.evaluate(() => ({
            shellVisible: Boolean(document.querySelector('.dsh-essay-shell')),
            scoreRingVisible: Boolean(document.querySelector('.dsh-essay-score-ring svg')),
            tabCount: document.querySelectorAll('.dsh-essay-tab').length,
            dimCount: document.querySelectorAll('.dsh-essay-dim').length,
            modeOptionCount: document.querySelectorAll('[data-essay-mode] option').length,
            hasCustomRubricBtn: Boolean(document.querySelector('[data-essay-toggle-custom]')),
            annotatedVisible: Boolean(document.querySelector('.dsh-essay-annotated')),
        }));
        console.log('[verify:ui] DeepStudent Essay Grader Overview Checks:', JSON.stringify(essayOverviewChecks));
        if (!essayOverviewChecks.shellVisible || !essayOverviewChecks.scoreRingVisible || essayOverviewChecks.tabCount !== 4 || essayOverviewChecks.dimCount < 3 || essayOverviewChecks.modeOptionCount < 12 || !essayOverviewChecks.hasCustomRubricBtn || !essayOverviewChecks.annotatedVisible) {
            throw new Error(`Essay Grader Overview invariant failed: ${JSON.stringify(essayOverviewChecks)}`);
        }
        await win.screenshot({ path: path.join(OUT_DIR, '02j_essay_grader_light.png') });

        // DeepStudent v0.20.23 Essay Grader: Radar View + Inline Click Apply & Undo!
        await win.click('[data-essay-chart-mode="radar"]');
        await win.waitForTimeout(180);
        const essayBeforeInline = await win.evaluate(() => document.querySelector('[data-essay-input]')?.value || '');
        await win.click('[data-essay-ann-idx] >> nth=0');
        await win.waitForTimeout(180);
        const essayRadarAnnChecks = await win.evaluate(() => ({
            radarSvgVisible: Boolean(document.querySelector('.dsh-essay-radar')),
            annCardVisible: Boolean(document.querySelector('[data-essay-ann-card]')),
            applyBtnVisible: Boolean(document.querySelector('[data-essay-apply-ann]')),
            toCardsBtnVisible: Boolean(document.querySelector('[data-essay-to-cards]')),
        }));
        await win.screenshot({ path: path.join(OUT_DIR, '02j2_essay_radar_ann_light.png') });
        if (essayRadarAnnChecks.applyBtnVisible) {
            await win.click('[data-essay-apply-ann]');
            await win.waitForTimeout(160);
            const afterApply = await win.evaluate(() => document.querySelector('[data-essay-input]')?.value || '');
            await win.click('[data-essay-undo-ann]');
            await win.waitForTimeout(160);
            const afterUndo = await win.evaluate(() => document.querySelector('[data-essay-input]')?.value || '');
            console.log('[verify:ui] DeepStudent v0.20.23 Essay Radar & Inline Apply/Undo:', JSON.stringify({
                ...essayRadarAnnChecks,
                applyChanged: afterApply !== essayBeforeInline,
                undoRestored: afterUndo === essayBeforeInline,
            }));
            if (afterApply === essayBeforeInline || afterUndo !== essayBeforeInline) {
                throw new Error('Essay inline apply/undo invariant failed');
            }
        }
        if (!essayRadarAnnChecks.radarSvgVisible || !essayRadarAnnChecks.annCardVisible || !essayRadarAnnChecks.toCardsBtnVisible) {
            throw new Error(`Essay Radar/AnnCard invariant failed: ${JSON.stringify(essayRadarAnnChecks)}`);
        }
        await win.click('[data-essay-chart-mode="bar"]');
        await win.waitForTimeout(140);

        await win.click('[data-essay-tab="polish"]');
        await win.waitForTimeout(220);
        const essayBeforePolish = await win.evaluate(() => document.querySelector('[data-essay-input]')?.value || '');
        const polishCardCount = await win.locator('.dsh-essay-polish-card').count();
        if (polishCardCount < 1) {
            throw new Error(`Essay Grader Polish tab invariant failed: polishCardCount=${polishCardCount}`);
        }
        await win.screenshot({ path: path.join(OUT_DIR, '02k_essay_polish_light.png') });
        await win.click('[data-essay-apply-polish="0"]');
        await win.waitForTimeout(200);
        const essayAfterPolish = await win.evaluate(() => document.querySelector('[data-essay-input]')?.value || '');
        console.log('[verify:ui] DeepStudent Essay Polish Apply Check:', JSON.stringify({ polishCardCount, textChanged: essayAfterPolish !== essayBeforePolish }));
        if (essayAfterPolish === essayBeforePolish) {
            throw new Error('Essay Grader 1-click polish replace did not update textarea');
        }
        await win.click('#v3ArtifactCloseBtn');
        await win.waitForTimeout(250);

        // 2i. DeepStudent Teaching Scenarios: Edu Skills (14), 1-Click Learning Flows (6) & Zero-Code Study Packs (3)
        await win.click('#v3VaultSettingsBtn');
        await win.waitForSelector('#subjectSettingsEduSkillsBtn', { state: 'visible', timeout: 10000 });
        await win.click('#subjectSettingsEduSkillsBtn');
        await win.waitForSelector('#eduSkillsModal:not(.hidden) .edu-skill-card', { timeout: 15000 });
        await win.waitForTimeout(220);
        const eduSkillsCount = await win.locator('#eduSkillsModal .edu-skill-card').count();
        await win.click('#eduSkillsModal [data-edu-tab="workflows"]');
        await win.waitForSelector('#eduSkillsModal .edu-wf-card', { timeout: 10000 });
        await win.waitForTimeout(220);
        const eduWorkflowChecks = await win.evaluate(() => ({
            tabCount: document.querySelectorAll('#eduSkillsModal [data-edu-tab]').length,
            wfCount: document.querySelectorAll('#eduSkillsModal .edu-wf-card').length,
            packCount: document.querySelectorAll('#eduSkillsModal .edu-pack-card').length,
            hasImportBtn: Boolean(document.querySelector('#eduSkillsModal [data-edu-import-pack]')),
        }));
        console.log('[verify:ui] DeepStudent Teaching Workflows & Study Packs Check:', JSON.stringify({ eduSkillsCount, ...eduWorkflowChecks }));
        if (eduSkillsCount < 14 || eduWorkflowChecks.tabCount !== 3 || eduWorkflowChecks.wfCount !== 6 || eduWorkflowChecks.packCount < 3 || !eduWorkflowChecks.hasImportBtn) {
            throw new Error(`Edu Workflows & Study Packs invariant failed: ${JSON.stringify({ eduSkillsCount, ...eduWorkflowChecks })}`);
        }
        await win.screenshot({ path: path.join(OUT_DIR, '02l_edu_workflows_light.png') });
        await win.click('#eduSkillsModal button.edu-skills-modal__close');
        await win.waitForTimeout(180);

        // 2j. Structured K-12 Note Templates + Inline Copilot + Preview Active Recall Mask
        await ensureStudioMoreToolsOpen();
        await win.click('#analyzeNotesBtn');
        await win.waitForSelector('#noteTemplatesStrip .note-template-chip', { timeout: 12000 });
        await win.waitForTimeout(180);
        await win.click('#noteTemplatesStrip [data-note-template="cornell"]');
        await win.waitForTimeout(180);
        const noteTplChecks = await win.evaluate(() => ({
            templateChipCount: document.querySelectorAll('#noteTemplatesStrip .note-template-chip').length,
            copilotChipCount: document.querySelectorAll('#noteCopilotStrip .note-copilot-chip').length,
            titleValue: document.getElementById('noteTitleInput')?.value || '',
            hasBoldSlots: /\*\*[^*]+\*\*/.test(document.getElementById('noteContentInput')?.value || ''),
        }));
        await win.screenshot({ path: path.join(OUT_DIR, '02m_note_templates_light.png') });
        await win.click('#noteViewPreviewBtn');
        await win.waitForTimeout(180);
        await win.click('#noteRecallMaskToggleBtn');
        await win.waitForTimeout(180);
        const maskedBlankCount = await win.locator('#noteMarkdownPreviewContent .note-recall-blank.is-masked').count();
        console.log('[verify:ui] DeepStudent Note Templates & Recall Mask Check:', JSON.stringify({ ...noteTplChecks, maskedBlankCount }));
        if (noteTplChecks.templateChipCount !== 6 || noteTplChecks.copilotChipCount !== 4 || !noteTplChecks.hasBoldSlots || maskedBlankCount < 2) {
            throw new Error(`Note Templates & Recall Mask invariant failed: ${JSON.stringify({ ...noteTplChecks, maskedBlankCount })}`);
        }
        await win.click('#noteDetailCloseBtn');
        await win.waitForTimeout(180);

        // Quick Privacy ("无痕模式") Banner Toggle Check (zero clutter when off)
        const privacyToggleChecks = await win.evaluate(async () => {
            document.dispatchEvent(new CustomEvent('unistudy:toggle-privacy', { detail: { enabled: true } }));
            await new Promise((r) => setTimeout(r, 80));
            const bannerOn = !document.getElementById('dshPrivacyBanner')?.classList.contains('hidden');
            document.getElementById('dshExitPrivacyModeBtn')?.click();
            await new Promise((r) => setTimeout(r, 80));
            const bannerOff = document.getElementById('dshPrivacyBanner')?.classList.contains('hidden') === true;
            return { bannerOn, bannerOff };
        });
        console.log('[verify:ui] DeepStudent Quick Privacy Mode Check:', JSON.stringify(privacyToggleChecks));
        if (!privacyToggleChecks.bannerOn || !privacyToggleChecks.bannerOff) {
            throw new Error(`Quick Privacy Mode invariant failed: ${JSON.stringify(privacyToggleChecks)}`);
        }

        // 3. First-Principles Composer Unified `+` Menu (Light)
        if (await win.locator('#dshCommandLauncherBtn').isEnabled()) {
            await win.click('#dshCommandLauncherBtn');
            await win.waitForTimeout(300);
            await win.screenshot({ path: path.join(OUT_DIR, '03_v3_composer_plus_light.png') });
            await win.keyboard.press('Escape');
            await win.waitForTimeout(200);
        }

        // 4. Right Vault Collapse & Reopen Check
        await win.click('#v3VaultCollapseBtn');
        await win.waitForTimeout(250);
        const expandVisible = await win.locator('#v3RightPanelExpandBtn').isVisible();
        if (!expandVisible) {
            throw new Error('Right vault collapse did not reveal #v3RightPanelExpandBtn');
        }
        await win.click('#v3RightPanelExpandBtn');
        await win.waitForTimeout(250);

        // 5. DSH Centered Settings Modal: 5-Tab IA + Light -> Dark 3-Cube sync + sub-tabs
        await win.click('#globalSettingsBtn');
        await win.waitForTimeout(450);
        const settingsModalChecks = await win.evaluate(() => {
            const modal = document.getElementById('settingsModal');
            const dialog = modal?.querySelector('.settings-modal__dialog');
            const rect = dialog ? dialog.getBoundingClientRect() : { width: 0, height: 0 };
            const navCount = document.querySelectorAll('#settingsModal .settings-modal__nav-button').length;
            const title = document.getElementById('settingsModalTitle')?.textContent?.trim() || '';
            return {
                navCount,
                title,
                centeredModal: rect.width > 640 && rect.width < 1100 && rect.height > 480 && rect.height < 860,
                workspaceStaysMounted: !document.getElementById('workspaceSubjectPage')?.classList.contains('hidden'),
            };
        });
        console.log('[verify:ui] DSH Settings Modal Checks:', JSON.stringify(settingsModalChecks));
        if (settingsModalChecks.navCount !== 6 || !settingsModalChecks.centeredModal || !settingsModalChecks.workspaceStaysMounted) {
            throw new Error(`DSH Settings Modal invariant failed: ${JSON.stringify(settingsModalChecks)}`);
        }
        await win.screenshot({ path: path.join(OUT_DIR, '04_settings_general_light.png') });

        // Inspect 桌面桌宠 (Light) — VCPChat DeskPet outfit gallery & controls
        await win.click('#settingsNavDeskpetBtn');
        await win.waitForTimeout(450);
        const deskpetSettingsChecks = await win.evaluate(() => {
            const section = document.getElementById('settingsModalSectionDeskpet');
            const cards = Array.from(document.querySelectorAll('#deskpetOutfitGrid .deskpet-outfit-card'));
            const loadedImgs = cards.filter((c) => {
                const img = c.querySelector('img');
                return img && img.complete && img.naturalWidth > 0;
            }).length;
            return {
                visible: Boolean(section && !section.classList.contains('hidden')),
                cardCount: cards.length,
                loadedImgs,
            };
        });
        console.log('[verify:ui] DSH DeskPet Settings Checks:', JSON.stringify(deskpetSettingsChecks));
        if (!deskpetSettingsChecks.visible || deskpetSettingsChecks.cardCount < 3 || deskpetSettingsChecks.loadedImgs < 3) {
            throw new Error(`DSH DeskPet Settings invariant failed: ${JSON.stringify(deskpetSettingsChecks)}`);
        }
        await win.screenshot({ path: path.join(OUT_DIR, '04c_settings_deskpet_light.png') });

        // Inspect 学习与记忆 (Light) — consolidated toggles + RAG + collapsed disclosures
        await win.click('#settingsNavAiMemoryBtn');
        await win.waitForTimeout(300);
        await win.screenshot({ path: path.join(OUT_DIR, '04b_settings_memory_light.png') });

        // Inspect 模型服务 (Light) — DSH single-column provider card + inset editor + zero overlap
        await win.click('#settingsNavServicesBtn');
        await win.waitForTimeout(350);
        const dshModelsLayoutChecks = await win.evaluate(() => {
            const rowCard = document.querySelector('.dsh-provider-row-card');
            const editor = document.querySelector('.dsh-models-editor-shell');
            const addBtn = document.getElementById('modelServiceAddProviderBtn');
            const rowRect = rowCard ? rowCard.getBoundingClientRect() : null;
            const edRect = editor ? editor.getBoundingClientRect() : null;
            const addRect = addBtn ? addBtn.getBoundingClientRect() : null;
            return {
                hasRowCard: Boolean(rowCard),
                hasEditor: Boolean(editor),
                hasAddBtn: Boolean(addBtn),
                rowCardHeight: rowRect ? Math.round(rowRect.height) : 0,
                gapRowToEditor: (rowRect && edRect) ? Math.round(edRect.top - rowRect.bottom) : -999,
                gapEditorToAdd: (edRect && addRect) ? Math.round(addRect.top - edRect.bottom) : -999,
            };
        });
        console.log('[verify:ui] DSH Models Layout Checks:', JSON.stringify(dshModelsLayoutChecks));
        if (
            !dshModelsLayoutChecks.hasRowCard
            || !dshModelsLayoutChecks.hasEditor
            || !dshModelsLayoutChecks.hasAddBtn
            || dshModelsLayoutChecks.gapRowToEditor < 4
            || dshModelsLayoutChecks.gapEditorToAdd < 4
        ) {
            throw new Error(`DSH Models Layout overlap/missing element: ${JSON.stringify(dshModelsLayoutChecks)}`);
        }
        await win.screenshot({ path: path.join(OUT_DIR, '04d_settings_services_light.png') });
        await win.evaluate(() => {
            const scroller = document.querySelector('.settings-modal__content-scroll');
            if (scroller) scroller.scrollTop = scroller.scrollHeight;
        });
        await win.waitForTimeout(200);
        await win.screenshot({ path: path.join(OUT_DIR, '04e_settings_services_light_bottom.png') });
        await win.evaluate(() => {
            const scroller = document.querySelector('.settings-modal__content-scroll');
            if (scroller) scroller.scrollTop = 0;
        });

        // Inspect 关于 -> 移动端伴学规划 (UniStudy Mobile Roadmap card)
        await win.click('#settingsNavUpdatesBtn');
        await win.waitForTimeout(250);
        await win.click('#aboutMobileRoadmapDisclosure > summary');
        await win.waitForTimeout(200);
        const mobileRoadmapChecks = await win.evaluate(() => {
            const details = document.getElementById('aboutMobileRoadmapDisclosure');
            const cards = details ? details.querySelectorAll('.dsh-mobile-roadmap__card').length : 0;
            const steps = details ? details.querySelectorAll('.dsh-mobile-roadmap__step').length : 0;
            const scroller = document.querySelector('.settings-modal__content-scroll');
            if (scroller) scroller.scrollTop = scroller.scrollHeight;
            return {
                open: Boolean(details && details.open),
                cards,
                steps,
            };
        });
        await win.waitForTimeout(160);
        console.log('[verify:ui] Settings About Mobile Roadmap Checks:', JSON.stringify(mobileRoadmapChecks));
        if (!mobileRoadmapChecks.open || mobileRoadmapChecks.cards < 4 || mobileRoadmapChecks.steps < 3) {
            throw new Error(`Mobile roadmap disclosure invariant failed: ${JSON.stringify(mobileRoadmapChecks)}`);
        }
        await win.screenshot({ path: path.join(OUT_DIR, '04f_settings_about_mobile_roadmap_light.png') });
        await win.click('#aboutMobileRoadmapDisclosure > summary');
        await win.waitForTimeout(120);

        // Switch back to 通用设置 and toggle Dark Mode via DSH 3-Cube Appearance selector
        await win.click('#settingsNavProfileBtn');
        await win.waitForTimeout(250);
        await win.click('.settings-theme-option:has(input[value="dark"])');
        await win.waitForTimeout(450);
        const settingsDarkOk = await win.evaluate(() => document.body.classList.contains('dark-theme'));
        if (!settingsDarkOk) {
            throw new Error('Clicking Settings Dark cube did not apply dark-theme!');
        }
        // Guard against Settings Dark Mode white-out regression + inspect sub-tabs
        await win.click('#settingsNavServicesBtn');
        await win.waitForTimeout(350);
        const settingsServicesBg = await win.evaluate(() => {
            const el = document.querySelector('.model-service-workbench');
            return el ? getComputedStyle(el).backgroundColor : '';
        });
        console.log(`[verify:ui] Settings Services Dark bg: ${settingsServicesBg}`);
        if (settingsServicesBg === 'rgb(255, 255, 255)') {
            throw new Error(`Settings Services Dark Mode white-out regression detected: ${settingsServicesBg}`);
        }
        await win.screenshot({ path: path.join(OUT_DIR, '05a_settings_services_dark.png') });

        await win.click('#dshModelsTabRoutingBtn');
        await win.waitForTimeout(300);
        await win.screenshot({ path: path.join(OUT_DIR, '05b_settings_routing_dark.png') });
        await win.click('#dshModelsTabProvidersBtn');
        await win.waitForTimeout(200);

        await win.click('#settingsNavPromptAdvancedBtn');
        await win.waitForTimeout(300);
        await win.screenshot({ path: path.join(OUT_DIR, '05c_settings_plugins_dark.png') });

        await win.click('#settingsNavUpdatesBtn');
        await win.waitForTimeout(300);
        await win.screenshot({ path: path.join(OUT_DIR, '05d_settings_about_dark.png') });

        // Inspect 桌面桌宠 (Dark) — contrast, outfit cards, right-aligned DSH switches
        await win.click('#settingsNavDeskpetBtn');
        await win.waitForTimeout(400);
        const deskpetDarkChecks = await win.evaluate(() => {
            const heroH3 = document.querySelector('#settingsModalSectionDeskpet .deskpet-settings-hero h3');
            const blockStrong = document.querySelector('#settingsModalSectionDeskpet .deskpet-settings-block__header strong');
            const scaleVal = document.getElementById('deskpetScaleValue');
            const switches = document.querySelectorAll('#settingsModalSectionDeskpet label.toggle-switch');
            const cards = document.querySelectorAll('#deskpetOutfitGrid .deskpet-outfit-card');
            return {
                heroH3Color: heroH3 ? getComputedStyle(heroH3).color : '',
                blockStrongColor: blockStrong ? getComputedStyle(blockStrong).color : '',
                scaleValColor: scaleVal ? getComputedStyle(scaleVal).color : '',
                switchCount: switches.length,
                cardCount: cards.length,
            };
        });
        console.log('[verify:ui] DSH DeskPet Dark Checks:', JSON.stringify(deskpetDarkChecks));
        if (
            deskpetDarkChecks.heroH3Color === 'rgb(15, 23, 42)'
            || deskpetDarkChecks.blockStrongColor === 'rgb(15, 23, 42)'
            || deskpetDarkChecks.scaleValColor === 'rgb(15, 23, 42)'
            || deskpetDarkChecks.switchCount !== 7
            || deskpetDarkChecks.cardCount < 3
        ) {
            throw new Error(`DSH DeskPet Dark Mode invariant failed: ${JSON.stringify(deskpetDarkChecks)}`);
        }
        await win.screenshot({ path: path.join(OUT_DIR, '05e_settings_deskpet_dark.png') });
        await win.evaluate(() => {
            const scroller = document.querySelector('.settings-modal__content-scroll');
            if (scroller) scroller.scrollTop = scroller.scrollHeight;
        });
        await win.waitForTimeout(200);
        await win.screenshot({ path: path.join(OUT_DIR, '05f_settings_deskpet_dark_bottom.png') });
        await win.evaluate(() => {
            const scroller = document.querySelector('.settings-modal__content-scroll');
            if (scroller) scroller.scrollTop = 0;
        });

        // Inspect 关于 -> 移动端伴学规划 (Dark)
        await win.click('#settingsNavUpdatesBtn');
        await win.waitForTimeout(250);
        await win.click('#aboutMobileRoadmapDisclosure > summary');
        await win.waitForTimeout(200);
        const mobileRoadmapDarkChecks = await win.evaluate(() => {
            const details = document.getElementById('aboutMobileRoadmapDisclosure');
            const cards = details ? details.querySelectorAll('.dsh-mobile-roadmap__card').length : 0;
            const steps = details ? details.querySelectorAll('.dsh-mobile-roadmap__step').length : 0;
            const scroller = document.querySelector('.settings-modal__content-scroll');
            if (scroller) scroller.scrollTop = scroller.scrollHeight;
            return {
                open: Boolean(details && details.open),
                cards,
                steps,
            };
        });
        await win.waitForTimeout(160);
        if (!mobileRoadmapDarkChecks.open || mobileRoadmapDarkChecks.cards < 4 || mobileRoadmapDarkChecks.steps < 3) {
            throw new Error(`Mobile roadmap dark disclosure invariant failed: ${JSON.stringify(mobileRoadmapDarkChecks)}`);
        }
        await win.screenshot({ path: path.join(OUT_DIR, '05g_settings_about_mobile_roadmap_dark.png') });
        await win.click('#aboutMobileRoadmapDisclosure > summary');
        await win.waitForTimeout(120);

        // Close DSH Settings modal cleanly via top-right close button
        await win.click('#settingsModalCloseBtn');
        await win.waitForTimeout(300);

        // 6. V3 Workbench Dark Mode (资料库 tab) + Sprint 3 Interactive SVG Mind Map & Companion Dark Audit
        await win.click('#v3VaultTabLibraryBtn');
        await win.waitForTimeout(350);
        await win.screenshot({ path: path.join(OUT_DIR, '05_v3_workbench_dark.png') });

        await win.click('#v3VaultTabStudioBtn');
        await win.waitForTimeout(250);
        await ensureStudioMoreToolsOpen();
        await win.click('#openMindMapStudioBtn');
        await win.waitForSelector('#v3ArtifactCanvasBody .dsh-mindmap-shell', { timeout: 150000 });
        const mindMapBefore = await win.evaluate(() => ({
            shellVisible: Boolean(document.querySelector('.dsh-mindmap-shell')),
            svgVisible: Boolean(document.querySelector('.dsh-mm-svg')),
            nodeCount: document.querySelectorAll('.dsh-mm-node').length,
            edgeCount: document.querySelectorAll('.dsh-mm-edge').length,
            inspectorVisible: Boolean(document.querySelector('.dsh-mm-inspector')),
        }));
        await win.click('[data-mm-toggle-id] >> nth=0');
        await win.waitForTimeout(250);
        const mindMapCollapsedCount = await win.locator('.dsh-mm-node').count();
        await win.click('[data-mm-toggle-id] >> nth=0');
        await win.waitForTimeout(250);
        const mindMapRestoredCount = await win.locator('.dsh-mm-node').count();
        console.log('[verify:ui] Sprint 3 Mind Map Dark Checks:', JSON.stringify({
            ...mindMapBefore,
            mindMapCollapsedCount,
            mindMapRestoredCount,
        }));
        if (!mindMapBefore.shellVisible || !mindMapBefore.svgVisible || mindMapBefore.nodeCount < 8 || mindMapCollapsedCount >= mindMapBefore.nodeCount || mindMapRestoredCount !== mindMapBefore.nodeCount) {
            throw new Error(`Mind Map invariant failed: ${JSON.stringify({ ...mindMapBefore, mindMapCollapsedCount, mindMapRestoredCount })}`);
        }
        await win.screenshot({ path: path.join(OUT_DIR, '05e_notebooklm_mindmap_dark.png') });

        // DeepStudent Upgrade: Mind Map -> Outline Dual View + Recitation Cloze Masking (Dark)
        await win.click('[data-mm-view="outline"]');
        await win.waitForTimeout(220);
        await win.click('[data-mm-recite-toggle]');
        await win.waitForTimeout(240);
        const reciteBefore = await win.evaluate(() => ({
            outlineVisible: Boolean(document.querySelector('.dsh-mm-outline')),
            reciteBarVisible: Boolean(document.querySelector('[data-mm-recite-bar]')),
            maskedCount: document.querySelectorAll('.dsh-mm-blank.is-masked').length,
            progressText: document.querySelector('[data-mm-recite-progress]')?.textContent?.trim() || '',
        }));
        await win.click('.dsh-mm-blank.is-masked >> nth=0');
        await win.waitForTimeout(200);
        const reciteAfter = await win.evaluate(() => ({
            revealedCount: document.querySelectorAll('.dsh-mm-blank.is-revealed').length,
            progressText: document.querySelector('[data-mm-recite-progress]')?.textContent?.trim() || '',
        }));
        console.log('[verify:ui] DeepStudent Mind Map Outline + Recite Checks:', JSON.stringify({ reciteBefore, reciteAfter }));
        if (!reciteBefore.outlineVisible || !reciteBefore.reciteBarVisible || reciteBefore.maskedCount < 2 || reciteAfter.revealedCount < 1) {
            throw new Error(`Mind Map Outline + Recite invariant failed: ${JSON.stringify({ reciteBefore, reciteAfter })}`);
        }
        await win.screenshot({ path: path.join(OUT_DIR, '05e2_mindmap_outline_recite_dark.png') });
        await win.click('[data-mm-recite-exit]');
        await win.waitForTimeout(160);
        await win.click('[data-mm-view="mindmap"]');
        await win.waitForTimeout(160);

        // DeepStudent v0.20.23 Mind Map: Mastery Heat Overlay + Shift+F Spotlight Focus + Flashcard Projection
        await win.click('[data-mm-heat-toggle]');
        await win.waitForTimeout(160);
        await win.click('[data-mm-spotlight-toggle]');
        await win.waitForTimeout(200);
        const mmV020Checks = await win.evaluate(() => ({
            heatActive: Boolean(document.querySelector('.dsh-mindmap-shell.is-heat-mode')),
            heatDots: document.querySelectorAll('.dsh-mm-heat-dot').length,
            spotlightActive: Boolean(document.querySelector('.dsh-mindmap-shell.is-spotlight-mode')),
            dimmedNodes: document.querySelectorAll('.dsh-mm-node.is-spotlight-dimmed').length,
            projectBtnVisible: Boolean(document.querySelector('[data-mm-project-cards]')),
        }));
        console.log('[verify:ui] DeepStudent v0.20.23 Mind Map Heat & Spotlight Checks:', JSON.stringify(mmV020Checks));
        if (!mmV020Checks.heatActive || !mmV020Checks.spotlightActive || mmV020Checks.dimmedNodes < 1 || !mmV020Checks.projectBtnVisible) {
            throw new Error(`Mind Map Heat/Spotlight invariant failed: ${JSON.stringify(mmV020Checks)}`);
        }
        await win.screenshot({ path: path.join(OUT_DIR, '05e3_mindmap_heat_spotlight_dark.png') });
        await win.click('[data-mm-spotlight-toggle]');
        await win.click('[data-mm-heat-toggle]');
        await win.waitForTimeout(140);

        await win.click('#v3ArtifactCloseBtn');
        await win.waitForTimeout(250);
        await win.click('#openCompanionStudioBtn');
        await win.waitForTimeout(400);
        await win.selectOption('[data-comp-preset-select]', 'probabilityPoisson');
        await win.waitForTimeout(350);
        await win.screenshot({ path: path.join(OUT_DIR, '05f_study_companion_dark.png') });

        // Round 9 + Phase V: Interactive Feynman Teach-Back Coach (IME-safe in-place DOM update + coverage!)
        await win.click('[data-comp-open-feynman]');
        await win.waitForSelector('#v3ArtifactCanvasBody .dsh-feynman-shell', { timeout: 150000 });
        await win.waitForTimeout(200);
        const feynmanChecks = await win.evaluate(async () => {
            const ta = document.getElementById('dshFeynmanDraftInput');
            if (!ta) return { shellVisible: false, imeSafeSameNode: false, coveredPillars: 0, pctText: '', downloadBtnVisible: false };
            ta.value = '核心本质定义：昨天 yesterday 发生的动作要用一般过去时。因为助动词 did 已经承担了过去时，所以后面实义动词必须还原原形，比如 I didn\'t go；注意避免混淆：只表达状态时用 be 动词 was 或 were。';
            ta.dispatchEvent(new Event('input', { bubbles: true }));
            await new Promise((r) => setTimeout(r, 120));
            return {
                shellVisible: Boolean(document.querySelector('.dsh-feynman-shell')),
                imeSafeSameNode: document.getElementById('dshFeynmanDraftInput') === ta,
                coveredPillars: document.querySelectorAll('.dsh-feynman-pillar.is-covered').length,
                pctText: document.querySelector('.dsh-feynman-meter__pct')?.textContent?.trim() || '',
                downloadBtnVisible: Boolean(document.getElementById('v3ArtifactDownloadBtn')),
                classmateClaims: document.querySelectorAll('.dsh-feynman-classmate__claims li').length,
                classmateAskBtn: Boolean(document.querySelector('[data-feynman-classmate-ask]')),
                dictateBtn: Boolean(document.querySelector('[data-feynman-dictate]')),
            };
        });
        console.log('[verify:ui] Round 9+Phase V Feynman Teach-Back Dark Checks:', JSON.stringify(feynmanChecks));
        if (!feynmanChecks.shellVisible || !feynmanChecks.imeSafeSameNode || feynmanChecks.coveredPillars < 4 || !feynmanChecks.downloadBtnVisible || !feynmanChecks.classmateAskBtn || !feynmanChecks.dictateBtn) {
            throw new Error(`Feynman Teach-Back invariant failed: ${JSON.stringify(feynmanChecks)}`);
        }
        await win.screenshot({ path: path.join(OUT_DIR, '05g_feynman_teachback_dark.png') });

        await win.click('#v3ArtifactCloseBtn');
        await win.waitForTimeout(250);
        await win.click('#v3VaultTabLibraryBtn');
        await win.waitForTimeout(250);

        // 6b. Stage Split -> Quest -> Chat regression guard (side-by-side grid + auto-theater restore)
        await win.click('#stageModeSplitBtn');
        await win.waitForTimeout(550);
        const splitChecks = await win.evaluate(() => {
            const stage = document.querySelector('.chat-stage');
            const quest = document.getElementById('questStagePane');
            const msgs = document.getElementById('chatMessages');
            const qRect = quest ? quest.getBoundingClientRect() : { left: 0, width: 0 };
            const mRect = msgs ? msgs.getBoundingClientRect() : { left: 0, width: 0 };
            return {
                display: stage ? getComputedStyle(stage).display : '',
                sideBySide: qRect.width > 300 && mRect.width > 280 && mRect.left >= qRect.left + qRect.width - 10,
            };
        });
        console.log('[verify:ui] Split Stage Checks:', JSON.stringify(splitChecks));
        if (splitChecks.display !== 'grid' || !splitChecks.sideBySide) {
            throw new Error(`Split Stage side-by-side layout regression: ${JSON.stringify(splitChecks)}`);
        }
        await win.screenshot({ path: path.join(OUT_DIR, '06a_stage_split_dark.png') });

        await win.click('#stageModeQuestBtn');
        await win.waitForTimeout(400);
        await win.click('#stageModeChatBtn');
        await win.waitForTimeout(450);
        const sidebarsRestored = await win.evaluate(() => {
            const left = document.querySelector('.workspace-sidebar');
            return Boolean(left && left.getBoundingClientRect().width > 160 && !document.body.classList.contains('dsh-theater-mode'));
        });
        console.log(`[verify:ui] Sidebars restored after split->quest->chat: ${sidebarsRestored}`);
        if (!sidebarsRestored) {
            throw new Error('Auto-theater sidebar restore regression after split -> quest -> chat!');
        }

        // 7. V3 Dark Mode + Right Vault 动态 Tab + Fork Session (with KB inheritance!) + Plan Mode + Todo Dock
        const parentVaultDocCount = await win.locator('#topicKnowledgeBaseFiles .kb-document-row').count();
        await win.click('#v3VaultTabActivityBtn');
        await win.waitForTimeout(350);

        const beforeFork = await win.evaluate(() => {
            const dbg = window.__unistudyDebugState?.() || {};
            return {
                agentId: dbg.currentSelectedItemId || '',
                topicId: dbg.currentTopicId || '',
            };
        });
        activeAgentId = beforeFork.agentId;

        await win.evaluate(() => {
            document.dispatchEvent(new CustomEvent('unistudy:fork-session', { cancelable: true, detail: { messageId: '' } }));
        });
        // The fork switches topics, then the vault reloads its documents asynchronously.
        // Poll for both instead of reading the list after a fixed sleep.
        await win.waitForFunction(
            (oldTopicId) => (window.__unistudyDebugState?.()?.currentTopicId || '') !== oldTopicId,
            beforeFork.topicId,
            { timeout: 5000 },
        ).catch(() => {});

        const afterFork = await win.evaluate(() => {
            const dbg = window.__unistudyDebugState?.() || {};
            return dbg.currentTopicId || '';
        });
        if (afterFork && afterFork !== beforeFork.topicId) {
            createdBranchTopicId = afterFork;
        }
        if (parentVaultDocCount > 0) {
            await win.waitForFunction(
                () => document.querySelectorAll('#topicKnowledgeBaseFiles .kb-document-row').length > 0,
                null,
                { timeout: 5000 },
            ).catch(() => {});
        }
        const forkedVaultDocCount = await win.locator('#topicKnowledgeBaseFiles .kb-document-row').count();
        console.log(`[verify:ui] Fork KB inheritance: parentDocs=${parentVaultDocCount}, forkedDocs=${forkedVaultDocCount}`);
        if (parentVaultDocCount > 0 && forkedVaultDocCount === 0) {
            throw new Error(`Forked branch lost parent knowledgeBase docs! parent=${parentVaultDocCount}, forked=${forkedVaultDocCount}`);
        }

        if (await win.locator('#dshPlanModeBtn').isVisible()) {
            await win.click('#dshPlanModeBtn');
            await win.waitForTimeout(350);
        }
        await win.evaluate(() => {
            const dock = document.getElementById('dshTodoDock');
            if (dock) {
                dock.classList.remove('hidden');
                dock.innerHTML = `
                    <div class="dsh-todo-panel">
                        <button type="button" class="dsh-todo-panel__header" aria-expanded="true">
                            <span class="dsh-todo-panel__progress">1/3</span>
                            <span class="dsh-todo-panel__summary">进行中：委派教研子智能体编制 2 道变式题</span>
                        </button>
                        <ul class="dsh-todo-panel__list">
                            <li class="dsh-todo-panel__item is-completed"><span class="dsh-todo-dot dsh-todo-dot--done">✓</span><span>定位底面直径与半径易错点</span></li>
                            <li class="dsh-todo-panel__item is-in_progress"><span class="dsh-todo-dot dsh-todo-dot--active"></span><span>委派教研子智能体编制 2 道变式题</span></li>
                            <li class="dsh-todo-panel__item is-pending"><span class="dsh-todo-dot dsh-todo-dot--pending"></span><span>完成随堂闯关检测并写入 FSRS</span></li>
                        </ul>
                    </div>
                `;
            }
        });
        await win.waitForTimeout(350);
        const activityChecks = await win.evaluate(() => {
            const memText = document.getElementById('v3ActivityMemoryList')?.textContent || '';
            const goalBtn = document.querySelector('#v3ActivityHarnessCard [data-activity-action="open-goal"]');
            const duplicatePlanBtn = document.querySelector('#v3ActivityHarnessCard [data-activity-action="toggle-plan"]');
            const visibleToasts = document.querySelectorAll('#floating-toast-notifications-container .floating-toast-notification:not(.exiting)').length;
            return {
                hasDailyNoteLeak: /DailyNote\s+\d{4}/i.test(memText),
                hasGoalAction: Boolean(goalBtn),
                noDuplicatePlanBtn: !duplicatePlanBtn,
                visibleToasts,
            };
        });
        console.log('[verify:ui] Phase VI Activity & Toast Checks:', JSON.stringify(activityChecks));
        if (activityChecks.hasDailyNoteLeak || !activityChecks.hasGoalAction || !activityChecks.noDuplicatePlanBtn || activityChecks.visibleToasts > 2) {
            throw new Error(`Phase VI Activity / Toast invariant failed: ${JSON.stringify(activityChecks)}`);
        }
        await win.screenshot({ path: path.join(OUT_DIR, '06_v3_activity_fork_todo_dark.png') });

        // Clean up synthetic Todo preview, Plan Mode & branch topic
        await win.evaluate(() => {
            const dock = document.getElementById('dshTodoDock');
            if (dock) { dock.classList.add('hidden'); dock.innerHTML = ''; }
        });
        if (await win.locator('#dshPlanModeBtn.is-active').count()) {
            await win.click('#dshPlanModeBtn');
            await win.waitForTimeout(250);
        }
        if (createdBranchTopicId && activeAgentId) {
            await win.evaluate(async ({ agentId, topicId }) => {
                await window.chatAPI?.deleteTopic?.(agentId, topicId);
            }, { agentId: activeAgentId, topicId: createdBranchTopicId });
            await win.waitForTimeout(350);
            // Switch back to the original parent topic in UI so no stale branch stays focused
            const parentTopicRow = win.locator('.v3-branch-row, .v3-capsule-topic-row').last();
            if (await parentTopicRow.count()) {
                await parentTopicRow.click().catch(() => {});
                await win.waitForTimeout(300);
            }
        }

        // 7b. Review Default Landing Check (今日复习 first!) + Notes Library Dark Mode check
        await win.click('#manualNotesLibraryBtn');
        await win.waitForTimeout(550);
        const reviewLandingChecks = await win.evaluate(() => ({
            fsrsVisibleByDefault: !document.getElementById('fsrsCognitivePanel')?.classList.contains('hidden'),
            subjectFilterHiddenOnFsrs: document.getElementById('manualNotesLibrarySubjectTabsWrapper')?.classList.contains('hidden') === true,
            exportMenuPresent: Boolean(document.querySelector('.fsrs-export-menu')),
            examPlannerCollapsedByDefault: !document.querySelector('details.exam-planner')?.hasAttribute('open'),
        }));
        console.log('[verify:ui] First-Principles Review Landing Checks:', JSON.stringify(reviewLandingChecks));
        if (
            !reviewLandingChecks.fsrsVisibleByDefault
            || !reviewLandingChecks.subjectFilterHiddenOnFsrs
            || !reviewLandingChecks.exportMenuPresent
            || !reviewLandingChecks.examPlannerCollapsedByDefault
        ) {
            throw new Error(`First-Principles Review Landing invariant failed: ${JSON.stringify(reviewLandingChecks)}`);
        }
        await win.click('#manualNotesLibraryNotesTabBtn');
        await win.waitForTimeout(450);
        const notesDarkChecks = await win.evaluate(() => {
            const cards = Array.from(document.querySelectorAll('.manual-note-card'));
            const firstBg = cards[0] ? getComputedStyle(cards[0]).backgroundColor : '';
            const leakedRawTopicId = cards.some((card) => /topic_\d+/.test(card.textContent || ''));
            const searchEl = document.getElementById('manualNotesSearchInput');
            const sortBtn = document.getElementById('manualNotesSortBtn');
            const exportBtn = document.getElementById('manualNotesExportBtn');
            const toolsEl = document.getElementById('manualNotesLibraryTools');
            let imeSafeSearch = false;
            if (searchEl) {
                searchEl.value = '__no_match_probe__';
                searchEl.dispatchEvent(new Event('input', { bubbles: true }));
                imeSafeSearch = document.getElementById('manualNotesSearchInput') === searchEl;
                searchEl.value = '';
                searchEl.dispatchEvent(new Event('input', { bubbles: true }));
            }
            return {
                cardCount: cards.length,
                firstBg,
                leakedRawTopicId,
                toolbarVisible: Boolean(toolsEl && !toolsEl.classList.contains('hidden')),
                hasSearch: Boolean(searchEl),
                hasSort: Boolean(sortBtn),
                hasBatchExport: Boolean(exportBtn),
                imeSafeSearch,
            };
        });
        console.log('[verify:ui] Notes Library Dark Checks:', JSON.stringify(notesDarkChecks));
        if (
            notesDarkChecks.leakedRawTopicId
            || notesDarkChecks.firstBg === 'rgb(255, 255, 255)'
            || !notesDarkChecks.toolbarVisible
            || !notesDarkChecks.hasSearch
            || !notesDarkChecks.hasSort
            || !notesDarkChecks.hasBatchExport
            || !notesDarkChecks.imeSafeSearch
        ) {
            throw new Error(`Notes Library Dark regression detected: ${JSON.stringify(notesDarkChecks)}`);
        }
        await win.screenshot({ path: path.join(OUT_DIR, '07b_notes_library_dark.png') });

        // 7b2. Phase IV + Cognitive Active Memory v2 Audit (Core Profile + Diary Wall + Neural Graph + StudyDream)
        await win.click('#openDiaryWallBtn');
        await win.waitForTimeout(600);
        await win.screenshot({ path: path.join(OUT_DIR, '07e_diary_wall_dark.png') });

            const cogMemoryChecks = await win.evaluate(() => ({
            profileBannerVisible: Boolean(document.querySelector('#cognitiveProfileBanner .cog-profile-card')),
            controlBarVisible: Boolean(document.querySelector('#cognitiveMemoryBar .cog-bar')),
            graphBtnVisible: Boolean(document.querySelector('[data-cog-view="graph"]')),
            dreamBtnVisible: Boolean(document.querySelector('[data-cog-open-dream]')),
            subjectFilterVisibleOnDiary: !document.getElementById('manualNotesLibrarySubjectTabsWrapper')?.classList.contains('hidden'),
        }));
        console.log(`[verify:ui] Cognitive Memory Center v2: ${JSON.stringify(cogMemoryChecks)}`);
        if (
            !cogMemoryChecks.profileBannerVisible
            || !cogMemoryChecks.graphBtnVisible
            || !cogMemoryChecks.dreamBtnVisible
            || !cogMemoryChecks.subjectFilterVisibleOnDiary
        ) {
            throw new Error(`Cognitive Memory Center v2 failed to mount: ${JSON.stringify(cogMemoryChecks)}`);
        }

        // DeepStudent v0.20.23 Memory Transparency: Hard Rules + Prompt Preview + Snapshot History Rollback
        await win.click('[data-profile-toggle-preview]');
        await win.waitForTimeout(180);
        const memPreviewVisible = await win.locator('[data-profile-preview-box]').isVisible();
        await win.screenshot({ path: path.join(OUT_DIR, '07e2_memory_transparency_dark.png') });
        await win.click('[data-profile-toggle-history]');
        await win.waitForTimeout(180);
        const memHistoryVisible = await win.locator('[data-profile-history-box]').isVisible();
        console.log('[verify:ui] DeepStudent v0.20.23 Memory Transparency Checks:', JSON.stringify({ memPreviewVisible, memHistoryVisible }));
        if (!memPreviewVisible || !memHistoryVisible) {
            throw new Error(`Memory Transparency invariant failed: ${JSON.stringify({ memPreviewVisible, memHistoryVisible })}`);
        }
        await win.click('[data-profile-toggle-history]');
        await win.waitForTimeout(120);

        // Switch to Interactive Canvas Neural Association Graph and verify canvas rendering
        await win.click('[data-cog-view="graph"]');
        await win.waitForTimeout(650);
        const neuralGraphStats = await win.evaluate(() => {
            const canvas = document.getElementById('cognitiveNeuralCanvas');
            const stage = document.getElementById('cognitiveNeuralGraphStage');
            const inspector = document.getElementById('cognitiveGraphInspector');
            return {
                stageVisible: Boolean(stage && !stage.classList.contains('hidden')),
                canvasWidth: canvas?.width || 0,
                canvasHeight: canvas?.height || 0,
                inspectorText: (inspector?.textContent || '').trim().slice(0, 80),
            };
        });
        console.log(`[verify:ui] Neural Memory Graph: ${JSON.stringify(neuralGraphStats)}`);
        if (!neuralGraphStats.stageVisible || neuralGraphStats.canvasWidth <= 0 || neuralGraphStats.canvasHeight <= 0) {
            throw new Error(`Neural Memory Graph failed to render: ${JSON.stringify(neuralGraphStats)}`);
        }
        await win.screenshot({ path: path.join(OUT_DIR, '07f_neural_memory_graph_dark.png') });

        // Open StudyDream Consolidation Drawer & trigger live L1 consolidation scan
        await win.click('[data-cog-open-dream]');
        await win.waitForTimeout(350);
        await win.click('[data-dream-run-now]');
        await win.waitForTimeout(550);
        const dreamDrawerStats = await win.evaluate(() => {
            const modal = document.getElementById('cognitiveDreamModal');
            const content = document.getElementById('cognitiveDreamContent');
            return {
                open: Boolean(modal && !modal.classList.contains('hidden')),
                hasNarrative: Boolean(content?.querySelector('.cog-dream-narrative')),
                hasToolbar: Boolean(content?.querySelector('.cog-dream-toolbar')),
            };
        });
        console.log(`[verify:ui] StudyDream Approval Drawer: ${JSON.stringify(dreamDrawerStats)}`);
        if (!dreamDrawerStats.open || !dreamDrawerStats.hasToolbar) {
            throw new Error(`StudyDream Approval Drawer failed: ${JSON.stringify(dreamDrawerStats)}`);
        }
        await win.screenshot({ path: path.join(OUT_DIR, '07g_dream_consolidation_dark.png') });
        await win.click('#cognitiveDreamCloseBtn');
        await win.waitForTimeout(200);
        await win.click('[data-cog-view="cards"]');
        await win.waitForTimeout(200);

        // 7c. Round 8 + Phase VII: Audit FSRS Mastery Map (Dark) + Tier Filters + Markdown Report Export + Source Shelf Page
        await win.click('#manualNotesLibraryBtn');
        await win.waitForTimeout(250);
        await win.click('#manualNotesLibraryFsrsTabBtn');
        await win.mouse.move(1220, 120);
        await win.waitForTimeout(550);
        const fsrsDarkChecks = await win.evaluate(() => {
            const panel = document.getElementById('fsrsCognitivePanel');
            const pills = Array.from(document.querySelectorAll('[data-fsrs-tier]'));
            const searchInput = document.getElementById('fsrsConceptSearchInput');
            const reportBtn = document.getElementById('fsrsExportReportMdBtn');
            const ankiBtn = document.getElementById('fsrsExportAnkiCsvBtn');
            const notesToolsHidden = Boolean(document.getElementById('manualNotesLibraryTools')?.classList.contains('hidden'));
            const weakPill = document.querySelector('[data-fsrs-tier="weak"]');
            weakPill?.click();
            const weakActive = Boolean(weakPill?.classList.contains('is-active'));
            const imeSafeSameInput = document.getElementById('fsrsConceptSearchInput') === searchInput;
            document.querySelector('[data-fsrs-tier="all"]')?.click();
            return {
                visible: Boolean(panel && !panel.classList.contains('hidden')),
                textLen: (panel?.textContent || '').trim().length,
                tierPillCount: pills.length,
                hasReportMdExport: Boolean(reportBtn),
                hasAnkiExport: Boolean(ankiBtn),
                hasConceptSearch: Boolean(searchInput),
                notesToolsHidden,
                weakActive,
                imeSafeSameInput,
            };
        });
        console.log('[verify:ui] Round 8+Phase VII FSRS Mastery Dark Checks:', JSON.stringify(fsrsDarkChecks));
        if (
            !fsrsDarkChecks.visible
            || fsrsDarkChecks.tierPillCount !== 4
            || !fsrsDarkChecks.hasReportMdExport
            || !fsrsDarkChecks.hasAnkiExport
            || !fsrsDarkChecks.hasConceptSearch
            || !fsrsDarkChecks.notesToolsHidden
            || !fsrsDarkChecks.weakActive
            || !fsrsDarkChecks.imeSafeSameInput
        ) {
            throw new Error(`FSRS Mastery filter/export invariant failed: ${JSON.stringify(fsrsDarkChecks)}`);
        }
        await win.screenshot({ path: path.join(OUT_DIR, '07c_fsrs_mastery_dark.png') });

        await win.click('#sourceShelfBtn');
        await win.waitForTimeout(550);
        const shelfDarkChecks = await win.evaluate(() => {
            const panel = document.querySelector('.source-shelf-documents-panel');
            const bg = panel ? getComputedStyle(panel).backgroundColor : '';
            return {
                visible: !document.getElementById('sourceShelfPage')?.classList.contains('hidden'),
                panelBg: bg,
            };
        });
        console.log('[verify:ui] Round 8 Shelf Dark Checks:', JSON.stringify(shelfDarkChecks));
        if (!shelfDarkChecks.visible || shelfDarkChecks.panelBg === 'rgb(255, 255, 255)') {
            throw new Error(`Shelf Dark Mode white-out regression: ${JSON.stringify(shelfDarkChecks)}`);
        }
        await win.screenshot({ path: path.join(OUT_DIR, '07d_shelf_dark.png') });

        // Round 10: Overview Dashboard Dark Mode Audit!
        await win.click('#workspaceBackToOverviewBtn');
        await win.mouse.move(720, 450);
        await win.waitForTimeout(550);
        await win.screenshot({ path: path.join(OUT_DIR, '08b_overview_dark.png') });

        await win.click('#workspaceOpenSubjectBtn');
        await win.waitForTimeout(450);

        // 8. Inspector Runtime (29 Plugins + 12 Tools) triggered cleanly via Settings -> 引擎与插件 -> Developer Lab
        await win.click('#themeToggleBtn');
        await win.waitForTimeout(350);
        await win.click('#globalSettingsBtn');
        await win.waitForTimeout(350);
        await win.click('#settingsNavPromptAdvancedBtn');
        await win.waitForTimeout(260);
        const devLabHidden = await win.evaluate(() => document.getElementById('settingsDeveloperLabBody')?.classList.contains('hidden') === true);
        if (devLabHidden) {
            await win.click('label:has(#developerModeInput)');
            await win.waitForTimeout(220);
        }
        await win.click('#dshOpenInspectorSettingsBtn');
        await win.waitForTimeout(600);
        await win.screenshot({ path: path.join(OUT_DIR, '07_inspector_runtime_29_light.png') });
        await win.keyboard.press('Escape');
        await win.waitForTimeout(220);
        if (devLabHidden) {
            const settingsClosed = await win.evaluate(() => document.getElementById('globalSettingsModal')?.classList.contains('hidden') !== false);
            if (settingsClosed) {
                await win.click('#globalSettingsBtn');
                await win.waitForTimeout(280);
                await win.click('#settingsNavPromptAdvancedBtn');
                await win.waitForTimeout(220);
            }
            await win.click('label:has(#developerModeInput)');
            await win.waitForTimeout(160);
        }
        const stillOpen = await win.evaluate(() => document.getElementById('globalSettingsModal')?.classList.contains('hidden') === false);
        if (stillOpen) {
            await win.keyboard.press('Escape');
            await win.waitForTimeout(220);
        }

        // 9. Overview Secondary Tab (Light) + Review Light Mode (RemNote Hub + Mochi Focused Session) + Command Palette (Ctrl+K)
        await win.click('#manualNotesLibraryBtn');
        await win.mouse.move(1220, 120);
        await win.waitForTimeout(550);
        const fsrsLightTitleCheck = await win.evaluate(() => {
            const filtersEl = document.querySelector('.manual-notes-library-page__filters-card');
            return {
                title: (document.getElementById('manualNotesLibraryTitle')?.textContent || '').trim(),
                fsrsActive: !document.getElementById('fsrsCognitivePanel')?.classList.contains('hidden'),
                remnoteHubVisible: Boolean(document.querySelector('.remnote-home')),
                launchBtnVisible: Boolean(document.getElementById('fsrsStartSessionBtn')),
                emptySidebarHidden: filtersEl ? getComputedStyle(filtersEl).display === 'none' : true,
                masteryGroupCount: document.querySelectorAll('.remnote-deck-card').length,
                masteryTileCount: document.querySelectorAll('.fsrs-deck-concept-row').length,
                fakeArrowSvgGone: !document.querySelector('.fsrs-concept-svg'),
                forecastBarCount: document.querySelectorAll('.remnote-forecast-col').length,
                selfTestCardVisible: Boolean(document.querySelector('.remnote-selftest-card [data-fsrs-open-selftest]')),
            };
        });
        console.log('[verify:ui] Review Light Title Sync & RemNote Hub Check:', JSON.stringify(fsrsLightTitleCheck));
        if (
            !fsrsLightTitleCheck.fsrsActive
            || fsrsLightTitleCheck.title !== '今日复习'
            || !fsrsLightTitleCheck.remnoteHubVisible
            || !fsrsLightTitleCheck.launchBtnVisible
            || !fsrsLightTitleCheck.emptySidebarHidden
            || fsrsLightTitleCheck.masteryGroupCount < 2
            || fsrsLightTitleCheck.masteryTileCount < 4
            || !fsrsLightTitleCheck.fakeArrowSvgGone
            || fsrsLightTitleCheck.forecastBarCount !== 7
            || !fsrsLightTitleCheck.selfTestCardVisible
        ) {
            throw new Error(`Review Light RemNote Hub invariant failed: ${JSON.stringify(fsrsLightTitleCheck)}`);
        }
        await win.screenshot({ path: path.join(OUT_DIR, '07c_fsrs_mastery_light.png') });

        // Mode B: Click "开始今日复习" to enter Mochi × RemNote Distraction-Free Focused Review Session
        await win.click('#fsrsStartSessionBtn');
        await win.waitForTimeout(400);
        const mochiPreFlipChecks = await win.evaluate(() => {
            const session = document.querySelector('.mochi-session');
            const card = document.querySelector('.mochi-card');
            const dock = document.querySelector('.mochi-dock');
            const flipBtn = document.getElementById('fsrsFlipCardBtn');
            return {
                sessionVisible: Boolean(session),
                cardVisible: Boolean(card),
                flipBtnVisible: Boolean(flipBtn),
                dockHeightBefore: dock ? Math.round(dock.getBoundingClientRect().height) : 0,
                hubHidden: !document.querySelector('.remnote-home'),
                queueChipCount: document.querySelectorAll('.fsrs-queue-chip').length,
            };
        });
        console.log('[verify:ui] Mochi Focused Review Pre-Flip Checks:', JSON.stringify(mochiPreFlipChecks));
        if (
            !mochiPreFlipChecks.sessionVisible
            || !mochiPreFlipChecks.cardVisible
            || !mochiPreFlipChecks.flipBtnVisible
            || !mochiPreFlipChecks.hubHidden
            || mochiPreFlipChecks.dockHeightBefore < 50
        ) {
            throw new Error(`Mochi Focused Review Pre-Flip invariant failed: ${JSON.stringify(mochiPreFlipChecks)}`);
        }
        await win.screenshot({ path: path.join(OUT_DIR, '07c2_fsrs_focused_session_light.png') });

        // Flip card -> verify answer revealed + 4 FSRS rating buttons + ZERO dock height jank!
        await win.click('#fsrsFlipCardBtn');
        await win.waitForTimeout(300);
        const mochiFlippedChecks = await win.evaluate(() => {
            const card = document.querySelector('.mochi-card--flipped');
            const answer = document.querySelector('.mochi-card__answer');
            const dock = document.querySelector('.mochi-dock');
            const ratingBtns = document.querySelectorAll('[data-fsrs-panel-rate]');
            return {
                flipped: Boolean(card),
                answerVisible: Boolean(answer && answer.textContent.trim().length > 0),
                ratingBtnCount: ratingBtns.length,
                dockHeightAfter: dock ? Math.round(dock.getBoundingClientRect().height) : 0,
            };
        });
        console.log('[verify:ui] Mochi Focused Review Flipped Checks:', JSON.stringify(mochiFlippedChecks));
        if (
            !mochiFlippedChecks.flipped
            || !mochiFlippedChecks.answerVisible
            || mochiFlippedChecks.ratingBtnCount !== 4
            || Math.abs(mochiFlippedChecks.dockHeightAfter - mochiPreFlipChecks.dockHeightBefore) > 2
        ) {
            throw new Error(`Mochi Focused Review Flipped / Zero-Jank Dock invariant failed: ${JSON.stringify({ ...mochiPreFlipChecks, ...mochiFlippedChecks })}`);
        }
        await win.screenshot({ path: path.join(OUT_DIR, '07c3_fsrs_focused_flipped_light.png') });

        // Exit Focused Review Session -> must cleanly return to RemNote Deck Hub
        await win.click('#fsrsExitSessionBtn');
        await win.waitForTimeout(300);
        const returnedToHub = await win.evaluate(() => Boolean(document.querySelector('.remnote-home')));
        if (!returnedToHub) {
            throw new Error('Clicking #fsrsExitSessionBtn did not return to .remnote-home Deck Overview!');
        }

        await win.click('#workspaceBackToOverviewBtn');
        await win.mouse.move(1220, 120);
        await win.waitForTimeout(600);
        const todayDeskChecks = await win.evaluate(() => {
            const page = document.getElementById('workspaceOverviewPage');
            const grid = document.querySelector('.app-home--learning .home-grid.home-grid--bento');
            const left = document.querySelector('.home-left');
            const subjects = document.querySelector('.home-subjects');
            const right = document.querySelector('.home-side.home-right');
            const leftRect = left?.getBoundingClientRect() || null;
            const subjectsRect = subjects?.getBoundingClientRect() || null;
            const rightRect = right?.getBoundingClientRect() || null;
            const flowCards = Array.from(document.querySelectorAll('.home-side .home-flow-card'));
            const curriculumCards = Array.from(document.querySelectorAll('.home-curriculum-card'));
            const maxColumnBottom = Math.max(
                Math.round(leftRect?.bottom || 0),
                Math.round(subjectsRect?.bottom || 0),
                Math.round(rightRect?.bottom || 0),
            );
            return {
                classicHeroVisible: Boolean(document.querySelector('.home-left .home-hero')),
                threeColumnOrderOk: Boolean(
                    leftRect && subjectsRect && rightRect
                    && leftRect.width >= 220
                    && subjectsRect.width >= 320
                    && rightRect.width >= 220
                    && leftRect.right <= subjectsRect.left + 4
                    && subjectsRect.right <= rightRect.left + 4
                ),
                duplicateIntroRemoved: !document.querySelector('.home-subjects__intro'),
                flowCardCount: flowCards.length,
                diaryVisible: Boolean(document.querySelector('.home-right .home-diary')),
                curriculumPillText: (document.querySelector('.home-subjects__actions .home-curriculum__edition-btn')?.textContent || '').trim(),
                curriculumPackCount: curriculumCards.length,
                gridVisible: Boolean(grid),
                scrollOverflowY: page ? Math.max(0, page.scrollHeight - page.clientHeight) : -1,
                maxColumnBottom,
                viewportHeight: window.innerHeight,
            };
        });
        console.log('[verify:ui] Restored Classic 3-Column Home Checks:', JSON.stringify(todayDeskChecks));
        if (
            !todayDeskChecks.gridVisible
            || !todayDeskChecks.classicHeroVisible
            || !todayDeskChecks.threeColumnOrderOk
            || !todayDeskChecks.duplicateIntroRemoved
            || todayDeskChecks.flowCardCount !== 4
            || !todayDeskChecks.diaryVisible
            || !todayDeskChecks.curriculumPillText
            || todayDeskChecks.curriculumPackCount < 4
            || todayDeskChecks.scrollOverflowY > 2
            || todayDeskChecks.maxColumnBottom > todayDeskChecks.viewportHeight
        ) {
            throw new Error(`Restored Classic 3-Column Home invariant failed: ${JSON.stringify(todayDeskChecks)}`);
        }
        await win.screenshot({ path: path.join(OUT_DIR, '08_overview_light.png') });

        await win.click('#globalCommandPaletteBtn');
        await win.waitForTimeout(350);
        const cmdkChecks = await win.evaluate(() => ({
            visible: !document.getElementById('globalCommandPaletteOverlay')?.classList.contains('hidden'),
            studyEntry: (document.getElementById('globalCommandPaletteOverlay')?.textContent || '').includes('引导学'),
            briefingEntry: (document.getElementById('globalCommandPaletteOverlay')?.textContent || '').includes('考前速查'),
        }));
        console.log('[verify:ui] Round 8 Ctrl+K Command Palette Checks:', JSON.stringify(cmdkChecks));
        if (!cmdkChecks.visible || !cmdkChecks.studyEntry || !cmdkChecks.briefingEntry) {
            throw new Error(`Command Palette Phase II discovery invariant failed: ${JSON.stringify(cmdkChecks)}`);
        }
        // DeepStudent Upgrade: Command Palette Pinyin Initials Search + Star Favorite + Quick Section
        await win.fill('#dshCmdkInput', 'swdt');
        await win.waitForTimeout(180);
        const pinyinSwdtTop = await win.evaluate(() => document.querySelector('#dshCmdkResults .dsh-cmdk-item strong')?.textContent?.trim() || '');
        await win.fill('#dshCmdkInput', 'zwpg');
        await win.waitForTimeout(180);
        const pinyinZwpgTop = await win.evaluate(() => document.querySelector('#dshCmdkResults .dsh-cmdk-item strong')?.textContent?.trim() || '');
        // Star Essay Grader, clear input, verify "收藏与常用" appears at top, screenshot, then unstar cleanly
        await win.click('#dshCmdkResults [data-cmdk-fav] >> nth=0');
        await win.waitForTimeout(140);
        await win.fill('#dshCmdkInput', '');
        await win.waitForTimeout(200);
        const favGroupVisible = await win.evaluate(() => (document.querySelector('#dshCmdkResults .dsh-cmdk-group__title')?.textContent || '').includes('收藏与常用'));
        console.log('[verify:ui] DeepStudent Command Palette Pinyin & Favorites Checks:', JSON.stringify({ pinyinSwdtTop, pinyinZwpgTop, favGroupVisible }));
        if (pinyinSwdtTop !== '思维导图' || pinyinZwpgTop !== '作文批改' || !favGroupVisible) {
            throw new Error(`Command Palette Pinyin/Favorites invariant failed: ${JSON.stringify({ pinyinSwdtTop, pinyinZwpgTop, favGroupVisible })}`);
        }
        await win.screenshot({ path: path.join(OUT_DIR, '08c_command_palette_light.png') });
        // Restore favorite state so user profile stays clean
        await win.click('#dshCmdkResults [data-cmdk-fav].is-fav >> nth=0');
        await win.waitForTimeout(120);
        await win.keyboard.press('Escape');
        await win.waitForTimeout(200);

        // 10. Phase VII: Narrow Split-Screen (1024x700) & Rich Markdown (Tables / Code / Dark Syntax / KaTeX) Audit
        await win.click('#workspaceOpenSubjectBtn');
        await win.waitForTimeout(400);
        await win.setViewportSize({ width: 1024, height: 700 });
        await win.waitForTimeout(500);

        const narrowWorkbenchChecks = await win.evaluate(() => {
            const sidebar = document.querySelector('.workspace-sidebar')?.getBoundingClientRect() || { width: 0 };
            const chat = document.querySelector('.chat-stage')?.getBoundingClientRect() || { width: 0 };
            const right = document.querySelector('.settings-panel')?.getBoundingClientRect() || { width: 0 };
            const mobileTabsVisible = getComputedStyle(document.querySelector('.mobile-workspace-tabs')).display !== 'none';
            return {
                sidebarW: Math.round(sidebar.width),
                chatW: Math.round(chat.width),
                rightW: Math.round(right.width),
                mobileTabsVisible,
                overflowX: document.documentElement.scrollWidth - window.innerWidth,
            };
        });
        console.log('[verify:ui] Phase VII 1024x700 Workbench Checks:', JSON.stringify(narrowWorkbenchChecks));
        if (
            narrowWorkbenchChecks.mobileTabsVisible
            || narrowWorkbenchChecks.sidebarW < 150
            || narrowWorkbenchChecks.chatW < 340
            || narrowWorkbenchChecks.rightW < 180
            || narrowWorkbenchChecks.overflowX > 4
        ) {
            throw new Error(`1024x700 Narrow Workbench invariant failed: ${JSON.stringify(narrowWorkbenchChecks)}`);
        }
        await win.screenshot({ path: path.join(OUT_DIR, '09_narrow_1024_workbench_light.png') });

        // Open Companion Artifact in 1024x700 narrow split: must stay 2-column Chat + Canvas (NEVER crushed to 204px!)
        await win.click('#v3VaultTabStudioBtn');
        await win.waitForTimeout(250);
        await ensureStudioMoreToolsOpen();
        await win.click('#openCompanionStudioBtn');
        await win.waitForTimeout(450);
        const narrowArtifactChecks = await win.evaluate(() => {
            const chat = document.querySelector('.chat-stage')?.getBoundingClientRect() || { width: 0 };
            const canvas = document.getElementById('v3ArtifactCanvas')?.getBoundingClientRect() || { width: 0 };
            const composer = document.querySelector('.v3-composer-card')?.getBoundingClientRect() || { right: 0 };
            const sendBtn = document.getElementById('sendMessageBtn')?.getBoundingClientRect() || { right: 9999 };
            const stageBtns = Array.from(document.querySelectorAll('.dsh-stage-switch__btn'));
            const stageBtnsSingleLine = stageBtns.length === 3 && stageBtns.every((b) => {
                const r = b.getBoundingClientRect();
                return r.height > 16 && r.height <= 34;
            });
            const capsuleRect = document.querySelector('.v3-subject-capsule')?.getBoundingClientRect() || { right: 0 };
            const switchRect = document.querySelector('.v3-floating-stage-switch')?.getBoundingClientRect() || { left: 9999 };
            const leftToggleRect = document.getElementById('v3LeftSidebarToggleBtn')?.getBoundingClientRect() || { width: 0, height: 0 };
            const studyBarEl = document.getElementById('dshStudyModeBar');
            const studyBarVisible = Boolean(studyBarEl && !studyBarEl.classList.contains('hidden'));
            const studyBarRect = studyBarVisible ? studyBarEl.getBoundingClientRect() : null;
            const companionText = document.getElementById('v3ArtifactCanvas')?.textContent || '';
            return {
                wideActive: document.body.classList.contains('v3-artifact-wide'),
                chatW: Math.round(chat.width),
                canvasW: Math.round(canvas.width),
                sendBtnInsideComposer: sendBtn.right <= composer.right + 1,
                stageBtnsSingleLine,
                capsuleNoOverlap: capsuleRect.right <= switchRect.left + 1,
                leftToggleVisible: leftToggleRect.width >= 20 && leftToggleRect.height >= 20,
                studyModeBarInsideChat: !studyBarRect || studyBarRect.right <= chat.right + 2,
                noRawHtmlLeakInCompanion: !/<header\s+style=|<!--\s*标题区/i.test(companionText),
                overflowX: document.documentElement.scrollWidth - window.innerWidth,
            };
        });
        console.log('[verify:ui] Phase VII 1024x700 Artifact Split Checks:', JSON.stringify(narrowArtifactChecks));
        if (
            !narrowArtifactChecks.wideActive
            || narrowArtifactChecks.chatW < 340
            || narrowArtifactChecks.canvasW < 400
            || !narrowArtifactChecks.sendBtnInsideComposer
            || !narrowArtifactChecks.stageBtnsSingleLine
            || !narrowArtifactChecks.capsuleNoOverlap
            || !narrowArtifactChecks.leftToggleVisible
            || !narrowArtifactChecks.studyModeBarInsideChat
            || !narrowArtifactChecks.noRawHtmlLeakInCompanion
            || narrowArtifactChecks.overflowX > 4
        ) {
            throw new Error(`1024x700 Artifact Split invariant failed: ${JSON.stringify(narrowArtifactChecks)}`);
        }
        await win.screenshot({ path: path.join(OUT_DIR, '09b_narrow_1024_artifact_light.png') });
        await win.click('#v3ArtifactCloseBtn');
        await win.waitForTimeout(250);

        // Rich Markdown (Table scroll wrap + Code block + Dark syntax tokens + Blockquote + KaTeX)
        await win.setViewportSize({ width: 1280, height: 800 });
        await win.waitForTimeout(350);
        const richMdLightChecks = await win.evaluate(() => {
            const host = document.getElementById('chatMessages');
            if (!host) return { mounted: false };
            const item = document.createElement('div');
            item.id = 'verifyUiRichMdProbe';
            item.className = 'message-item assistant';
            item.innerHTML = `
                <div class="details-and-bubble-wrapper">
                    <div class="message-bubble">
                        <div class="md-content">
                            <h3>概率分布速查与代码实现</h3>
                            <blockquote><strong>核心直觉：</strong>当试验次数 $n \\ge 20$ 且单次成功概率 $p \\le 0.05$ 时，可用泊松分布 $\\text{Poi}(\\lambda=np)$ 近似二项分布。</blockquote>
                            <div class="md-table-scroll">
                                <table>
                                    <thead><tr><th>分布类型</th><th>概率质量函数 (PMF)</th><th>期望 E[X]</th><th>方差 Var(X)</th><th>典型建模场景</th></tr></thead>
                                    <tbody>
                                        <tr><td>二项分布</td><td>C(n,k) p^k (1-p)^(n-k)</td><td>np</td><td>np(1-p)</td><td>固定次数独立重复试验成功次数</td></tr>
                                        <tr><td>泊松分布</td><td>e^(-λ) λ^k / k!</td><td>λ</td><td>λ</td><td>单位时间内稀有事件到达次数</td></tr>
                                        <tr><td>几何分布</td><td>(1-p)^(k-1) p</td><td>1/p</td><td>(1-p)/p^2</td><td>首次成功所需独立试验次数</td></tr>
                                    </tbody>
                                </table>
                            </div>
                            <div class="dsh-code-block">
                                <div class="dsh-code-block__banner"><span class="dsh-code-block__lang">python</span><button type="button" class="dsh-code-copy-btn"><span>复制</span></button></div>
                                <pre><code class="language-python hljs"><span class="hljs-keyword">import</span> math

<span class="hljs-keyword">def</span> <span class="hljs-title">poisson_pmf</span>(<span class="hljs-params">lam: float, k: int</span>) -&gt; float:
    <span class="hljs-comment"># Compute P(X = k) for X ~ Poi(lam)</span>
    <span class="hljs-keyword">return</span> math.exp(-lam) * (lam ** k) / math.factorial(k)

<span class="hljs-built_in">print</span>(<span class="hljs-string">"P(X=3) ="</span>, <span class="hljs-built_in">round</span>(poisson_pmf(<span class="hljs-number">2.5</span>, <span class="hljs-number">3</span>), <span class="hljs-number">4</span>))</code></pre>
                            </div>
                        </div>
                    </div>
                </div>
            `;
            host.appendChild(item);
            if (typeof window.renderMathInElement === 'function') {
                window.renderMathInElement(item, {
                    delimiters: [
                        { left: '$$', right: '$$', display: true },
                        { left: '$', right: '$', display: false },
                    ],
                    throwOnError: false,
                });
            }
            item.scrollIntoView({ behavior: 'instant', block: 'end' });
            const scrollWrap = item.querySelector('.md-table-scroll');
            const firstTh = item.querySelector('th');
            return {
                mounted: true,
                hasTableScrollWrap: Boolean(scrollWrap),
                thNoWrap: firstTh ? getComputedStyle(firstTh).whiteSpace === 'nowrap' : false,
                overflowX: document.documentElement.scrollWidth - window.innerWidth,
            };
        });
        await win.waitForTimeout(250);
        console.log('[verify:ui] Phase VII Rich Markdown Light Checks:', JSON.stringify(richMdLightChecks));
        if (!richMdLightChecks.mounted || !richMdLightChecks.hasTableScrollWrap || !richMdLightChecks.thNoWrap || richMdLightChecks.overflowX > 4) {
            throw new Error(`Rich Markdown Light invariant failed: ${JSON.stringify(richMdLightChecks)}`);
        }
        await win.screenshot({ path: path.join(OUT_DIR, '09c_rich_markdown_light.png') });

        await win.click('#themeToggleBtn');
        await win.waitForTimeout(350);
        const richMdDarkChecks = await win.evaluate(() => {
            const kw = document.querySelector('#verifyUiRichMdProbe .hljs-keyword');
            const code = document.querySelector('#verifyUiRichMdProbe code');
            return {
                darkTheme: document.body.classList.contains('dark-theme'),
                keywordColor: kw ? getComputedStyle(kw).color : '',
                codeColor: code ? getComputedStyle(code).color : '',
            };
        });
        console.log('[verify:ui] Phase VII Rich Markdown Dark Checks:', JSON.stringify(richMdDarkChecks));
        if (!richMdDarkChecks.darkTheme || richMdDarkChecks.keywordColor === 'rgb(207, 34, 46)') {
            throw new Error(`Rich Markdown Dark syntax highlight invariant failed: ${JSON.stringify(richMdDarkChecks)}`);
        }
        await win.screenshot({ path: path.join(OUT_DIR, '09d_rich_markdown_dark.png') });

        // Inline Quest card (```quest-card fence) in dark, then light, then back to dark.
        const questConsoleErrors = [];
        const onQuestConsole = (msg) => { if (msg.type() === 'error') questConsoleErrors.push(msg.text()); };
        win.on('console', onQuestConsole);
        const questMountChecks = await win.evaluate(async () => {
            const host = document.getElementById('chatMessages');
            if (!host) return { mounted: false };
            const mod = await import(new URL('../modules/renderer/inlineQuestCards.js', window.location.href).href);
            const fence = '`'.repeat(3);
            const md = `${fence}quest-card\n${JSON.stringify({
                type: 'choice_scaffold',
                title: '泊松近似条件',
                prompt: '什么时候可以用泊松分布近似二项分布？',
                options: [
                    { id: 'a', label: 'A', text: 'n 很小、p 很大' },
                    { id: 'b', label: 'B', text: 'n 很大、p 很小', feedback: '对，λ = np 保持适中。' },
                    { id: 'c', label: 'C', text: '任何时候都可以' },
                ],
                correctOptionId: 'b',
                socraticHints: ['想想稀有事件'],
            })}\n${fence}\n${fence}quest-card\n${JSON.stringify({
                type: 'active_recall', title: '泊松期望', prompt: '先在脑中作答', front: 'Poi(λ) 的期望是多少？', back: 'λ',
            })}\n${fence}`;
            const item = document.createElement('div');
            item.id = 'verifyUiQuestCardProbe';
            item.className = 'message-item assistant';
            item.innerHTML = `<div class="details-and-bubble-wrapper"><div class="message-bubble"><div class="md-content">${mod.transformInlineQuestFences(md)}</div></div></div>`;
            host.appendChild(item);
            mod.mountInlineQuestCards(item);
            let draft = '';
            document.addEventListener(mod.INLINE_QUEST_DRAFT_EVENT, (e) => { draft = e.detail?.text || ''; }, { once: true });
            const composer = document.getElementById('messageInput');
            const composerBefore = composer ? composer.value : '';
            // Keep probe answers out of the real FSRS queue (verify:ui runs on the user's data root).
            let fsrsEvents = 0;
            const swallowFsrs = (e) => { fsrsEvents += 1; e.stopImmediatePropagation(); };
            window.addEventListener(mod.INLINE_QUEST_FSRS_EVENT, swallowFsrs, true);
            const choice = item.querySelector('.unistudy-quest-card[data-quest-type="choice_scaffold"]');
            const recall = item.querySelector('.unistudy-quest-card[data-quest-type="active_recall"]');
            const optionsLockedBeforeConfidence = [...(choice?.querySelectorAll('.unistudy-quest-card__option') || [])].every((b) => b.disabled);
            const revealLockedBeforeConfidence = Boolean(recall?.querySelector('[data-quest-action="reveal"]')?.disabled);
            choice?.querySelector('[data-quest-action="confidence"][data-confidence="high"]')?.click();
            choice?.querySelector('[data-quest-action="choose"][data-option-id="a"]')?.click();
            const retryKeepsAnswerHidden = !choice?.querySelector('.unistudy-quest-card__option.is-correct') && !draft;
            const hintUnlockedAfterTry = choice?.querySelector('[data-quest-action="hint"]')?.disabled === false;
            choice?.querySelector('[data-quest-action="choose"][data-option-id="c"]')?.click();
            recall?.querySelector('[data-quest-action="confidence"][data-confidence="mid"]')?.click();
            recall?.querySelector('[data-quest-action="reveal"]')?.click();
            window.removeEventListener(mod.INLINE_QUEST_FSRS_EVENT, swallowFsrs, true);
            item.scrollIntoView({ behavior: 'instant', block: 'end' });
            const cards = item.querySelectorAll('.unistudy-quest-card');
            const optionRects = [...(choice?.querySelectorAll('.unistudy-quest-card__option') || [])].map((b) => b.getBoundingClientRect());
            const cardRect = choice?.getBoundingClientRect();
            return {
                mounted: true,
                cardCount: cards.length,
                wrongMarked: Boolean(choice?.querySelector('.unistudy-quest-card__option.is-wrong')),
                correctMarked: Boolean(choice?.querySelector('.unistudy-quest-card__option.is-correct')),
                feedbackShown: Boolean(choice?.querySelector('.unistudy-quest-card__feedback:not([hidden])')),
                recallAnswerShown: Boolean(item.querySelector('.unistudy-quest-card__answer:not([hidden])')),
                optionsLockedBeforeConfidence,
                revealLockedBeforeConfidence,
                retryKeepsAnswerHidden,
                hintUnlockedAfterTry,
                choiceScheduled: fsrsEvents === 1,
                calibrationShown: Boolean(choice?.querySelector('.unistudy-quest-card__calibration')),
                draftFilled: draft.includes('我第一次选了 A') && draft.includes('很有把握'),
                composerFilled: Boolean(composer) && composer.value.includes('我第二次选了 C'),
                composerRestored: (() => { if (composer) { composer.value = composerBefore; composer.dispatchEvent(new Event('input', { bubbles: true })); } return true; })(),
                optionsInsideCard: Boolean(cardRect) && optionRects.every((r) => r.left >= cardRect.left - 1 && r.right <= cardRect.right + 1),
                optionsStacked: optionRects.every((r, i) => i === 0 || r.top >= optionRects[i - 1].bottom - 1),
                overflowX: document.documentElement.scrollWidth - window.innerWidth,
            };
        });
        console.log('[verify:ui] Inline Quest card checks:', JSON.stringify(questMountChecks));
        if (!questMountChecks.mounted || questMountChecks.cardCount !== 2 || !questMountChecks.wrongMarked
            || !questMountChecks.correctMarked || !questMountChecks.feedbackShown || !questMountChecks.recallAnswerShown
            || !questMountChecks.optionsLockedBeforeConfidence || !questMountChecks.revealLockedBeforeConfidence
            || !questMountChecks.retryKeepsAnswerHidden || !questMountChecks.hintUnlockedAfterTry || !questMountChecks.calibrationShown || !questMountChecks.choiceScheduled
            || !questMountChecks.draftFilled || !questMountChecks.composerFilled || !questMountChecks.optionsInsideCard || !questMountChecks.optionsStacked
            || questMountChecks.overflowX > 4) {
            throw new Error(`Inline Quest card invariant failed: ${JSON.stringify(questMountChecks)}`);
        }
        const readQuestColors = () => win.evaluate(() => {
            const card = document.querySelector('#verifyUiQuestCardProbe .unistudy-quest-card');
            const title = card?.querySelector('.unistudy-quest-card__prompt');
            return {
                dark: document.body.classList.contains('dark-theme'),
                cardBg: card ? getComputedStyle(card).backgroundColor : '',
                textColor: title ? getComputedStyle(title).color : '',
            };
        });
        const questDark = await readQuestColors();
        await win.screenshot({ path: path.join(OUT_DIR, '09e_inline_quest_card_dark.png') });
        await win.click('#themeToggleBtn');
        await win.waitForTimeout(350);
        const questLight = await readQuestColors();
        await win.screenshot({ path: path.join(OUT_DIR, '09f_inline_quest_card_light.png') });
        await win.click('#themeToggleBtn');
        await win.waitForTimeout(350);
        console.log('[verify:ui] Inline Quest card theme colors:', JSON.stringify({ questDark, questLight }));
        if (!questDark.dark || questLight.dark || questDark.cardBg === questLight.cardBg || questDark.textColor === questLight.textColor) {
            throw new Error(`Inline Quest card theme invariant failed: ${JSON.stringify({ questDark, questLight })}`);
        }
        win.off('console', onQuestConsole);
        if (questConsoleErrors.length) {
            throw new Error(`Inline Quest card produced console errors: ${questConsoleErrors.join(' | ')}`);
        }
        await win.evaluate(() => document.getElementById('verifyUiQuestCardProbe')?.remove());

        // Existing AI HTML "播放" preview must keep working; the optional UniStudyLab bridge is additive.
        const htmlLabConsoleErrors = [];
        const onHtmlLabConsole = (msg) => { if (msg.type() === 'error') htmlLabConsoleErrors.push(msg.text()); };
        win.on('console', onHtmlLabConsole);
        const htmlLabChecks = await win.evaluate(async () => {
            const host = document.getElementById('chatMessages');
            if (!host) return { mounted: false };
            const cp = await import(new URL('../modules/renderer/contentProcessor.js', window.location.href).href);
            const labHtml = [
                '<!DOCTYPE html><html><body>',
                '<h2 id="labTitle">单摆实验</h2>',
                '<svg id="labSvg" width="120" height="60"><circle cx="30" cy="30" r="20" fill="currentColor"></circle></svg>',
                '<button id="labBtn">开始</button>',
                '<script>document.getElementById("labBtn").textContent = "已运行";',
                'var storageOk = false; try { localStorage.setItem("k", "v"); storageOk = localStorage.getItem("k") === "v"; } catch (e) {}',
                'var parentBlocked = false; try { void window.parent.document.title; } catch (e) { parentBlocked = true; }',
                'if (window.UniStudyLab) window.UniStudyLab.report({ labKind: "verify_probe", length: 1.5, running: true,',
                '  title: document.getElementById("labTitle").textContent, svg: Boolean(document.getElementById("labSvg")),',
                '  btn: document.getElementById("labBtn").textContent, storageOk: storageOk, parentBlocked: parentBlocked });</script>',
                '</body></html>',
            ].join('\n');
            const item = document.createElement('div');
            item.id = 'verifyUiHtmlLabProbe';
            item.className = 'message-item assistant';
            item.innerHTML = '<div class="details-and-bubble-wrapper"><div class="message-bubble"><div class="md-content"><pre><code class="language-html"></code></pre></div></div></div>';
            item.querySelector('code').textContent = labHtml;
            host.appendChild(item);
            const telemetry = new Promise((resolve) => {
                const timer = setTimeout(() => resolve(null), 4000);
                document.addEventListener('unistudy:inline-lab-telemetry', (e) => { clearTimeout(timer); resolve(e.detail); }, { once: true });
            });
            cp.processAllPreBlocksInContentDiv(item.querySelector('.md-content'));
            const container = item.querySelector('.unistudy-html-preview-container');
            if (!container?.classList.contains('preview-mode')) {
                container?.querySelector('.unistudy-html-preview-toggle')?.click();
            }
            const detail = await telemetry;
            const frame = item.querySelector('.unistudy-html-preview-frame');
            await new Promise((resolve) => setTimeout(resolve, 300));
            const state = detail?.state || {};
            item.scrollIntoView({ behavior: 'instant', block: 'end' });
            return {
                mounted: true,
                hasToggle: Boolean(container),
                hasFrame: Boolean(frame),
                sandbox: frame?.getAttribute('sandbox') || '',
                parentSeesInnerDocument: Boolean(frame?.contentDocument),
                frameHeight: frame ? frame.getBoundingClientRect().height : 0,
                innerTitle: state.title || '',
                innerSvg: state.svg === true,
                scriptRan: state.btn === '已运行',
                storageOk: state.storageOk === true,
                parentBlocked: state.parentBlocked === true,
                previewStatus: container?.dataset.previewStatus || '',
                telemetryKind: detail?.state?.labKind || '',
                telemetryLength: detail?.state?.length ?? null,
            };
        });
        console.log('[verify:ui] AI HTML preview + lab bridge checks:', JSON.stringify(htmlLabChecks));
        await win.screenshot({ path: path.join(OUT_DIR, '09g_html_lab_preview_dark.png') });
        win.off('console', onHtmlLabConsole);
        if (!htmlLabChecks.mounted || !htmlLabChecks.hasToggle || !htmlLabChecks.hasFrame || htmlLabChecks.frameHeight < 40
            || htmlLabChecks.innerTitle !== '单摆实验' || !htmlLabChecks.innerSvg || !htmlLabChecks.scriptRan
            || !htmlLabChecks.storageOk || !htmlLabChecks.parentBlocked || htmlLabChecks.parentSeesInnerDocument
            || htmlLabChecks.sandbox.includes('allow-same-origin') || !htmlLabChecks.sandbox.includes('allow-scripts')
            || htmlLabChecks.previewStatus === 'error' || htmlLabChecks.telemetryKind !== 'verify_probe' || htmlLabChecks.telemetryLength !== 1.5) {
            throw new Error(`AI HTML preview / lab bridge invariant failed: ${JSON.stringify(htmlLabChecks)}`);
        }
        if (htmlLabConsoleErrors.length) {
            throw new Error(`AI HTML preview produced console errors: ${htmlLabConsoleErrors.join(' | ')}`);
        }
        await win.evaluate(() => {
            const probe = document.getElementById('verifyUiHtmlLabProbe');
            if (probe) {
                const toggle = probe.querySelector('.unistudy-html-preview-toggle');
                if (probe.querySelector('.unistudy-html-preview-frame')) toggle?.click();
                probe.remove();
            }
        });

        // Three.js preview must still load the local vendor build inside the sandboxed (opaque-origin) frame.
        const threeChecks = await win.evaluate(async () => {
            const host = document.getElementById('chatMessages');
            if (!host) return { mounted: false };
            const cp = await import(new URL('../modules/renderer/contentProcessor.js', window.location.href).href);
            const code = [
                'const scene = new THREE.Scene();',
                'const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 100);',
                'camera.position.z = 3;',
                'const renderer = new THREE.WebGLRenderer();',
                'renderer.setSize(200, 160);',
                'scene.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshNormalMaterial()));',
                'renderer.render(scene, camera);',
            ].join('\n');
            const item = document.createElement('div');
            item.id = 'verifyUiThreeProbe';
            item.className = 'message-item assistant';
            item.innerHTML = '<div class="details-and-bubble-wrapper"><div class="message-bubble"><div class="md-content"><pre><code class="language-javascript"></code></pre></div></div></div>';
            item.querySelector('code').textContent = code;
            host.appendChild(item);
            cp.processAllPreBlocksInContentDiv(item.querySelector('.md-content'));
            const container = item.querySelector('.unistudy-three-preview-container');
            if (!container?.classList.contains('preview-mode')) {
                container?.querySelector('.unistudy-html-preview-toggle')?.click();
            }
            const deadline = Date.now() + 6000;
            while (Date.now() < deadline && (!container || ['loading', 'idle', ''].includes(container.dataset.previewStatus || ''))) {
                await new Promise((resolve) => setTimeout(resolve, 100));
            }
            const frame = item.querySelector('.unistudy-three-preview-frame');
            const result = {
                mounted: true,
                hasContainer: Boolean(container),
                sandbox: frame?.getAttribute('sandbox') || '',
                status: container?.dataset.previewStatus || '',
                message: container?.querySelector('.unistudy-html-preview-status')?.textContent || '',
            };
            if (frame) container.querySelector('.unistudy-html-preview-toggle')?.click();
            item.remove();
            return result;
        });
        console.log('[verify:ui] Three.js sandboxed preview checks:', JSON.stringify(threeChecks));
        if (!threeChecks.mounted || !threeChecks.hasContainer || threeChecks.sandbox.includes('allow-same-origin')
            || /THREE is not available/.test(threeChecks.message) || ['loading', 'idle', ''].includes(threeChecks.status)) {
            throw new Error(`Three.js sandboxed preview invariant failed: ${JSON.stringify(threeChecks)}`);
        }

        // Clean up probe and check 1024x700 FSRS dark layout stacking cleanly!
        await win.evaluate(() => document.getElementById('verifyUiRichMdProbe')?.remove());
        await win.setViewportSize({ width: 1024, height: 700 });
        await win.click('#manualNotesLibraryBtn');
        await win.waitForTimeout(350);
        await win.click('#manualNotesLibraryFsrsTabBtn');
        await win.waitForTimeout(450);
        const narrowFsrsChecks = await win.evaluate(() => {
            const grid = document.querySelector('.fsrs-main-grid');
            const cols = grid ? getComputedStyle(grid).gridTemplateColumns.trim().split(/\s+/).length : 0;
            const title = document.querySelector('.fsrs-graph-section .fsrs-section-header h3');
            const titleRect = title ? title.getBoundingClientRect() : { height: 0 };
            return {
                gridColumns: cols,
                titleSingleLine: titleRect.height > 0 && titleRect.height < 34,
                overflowX: document.documentElement.scrollWidth - window.innerWidth,
            };
        });
        console.log('[verify:ui] Phase VII 1024x700 FSRS Dark Checks:', JSON.stringify(narrowFsrsChecks));
        if (narrowFsrsChecks.gridColumns !== 1 || !narrowFsrsChecks.titleSingleLine || narrowFsrsChecks.overflowX > 4) {
            throw new Error(`1024x700 FSRS Dark stacking invariant failed: ${JSON.stringify(narrowFsrsChecks)}`);
        }
        await win.screenshot({ path: path.join(OUT_DIR, '09e_narrow_1024_fsrs_dark.png') });

        // Restore default viewport & light theme cleanly before exit
        await win.setViewportSize({ width: 1440, height: 900 });
        await win.click('#themeToggleBtn');
        await win.waitForTimeout(300);

        // 11. VCPChat Parity: Ctrl+F In-Chat & Cross-Topic Search + Upgraded Context Menu Audit
        await win.click('#workspaceOpenSubjectBtn');
        await win.waitForTimeout(400);
        await win.keyboard.press('Control+f');
        await win.waitForTimeout(300);
        const searchQuery = await win.evaluate(() => {
            const text = document.querySelector('#chatMessages .md-content')?.innerText || '';
            if (text.includes('过去时')) return '过去时';
            if (text.includes('匆匆')) return '匆匆';
            const match = text.match(/[\u4e00-\u9fff]{2,4}|[A-Za-z]{4,}/);
            return match ? match[0] : '学习';
        });
        await win.fill('#v3ChatSearchInput', searchQuery);
        await win.waitForTimeout(350);
        const chatSearchLightChecks = await win.evaluate(() => {
            const bar = document.getElementById('v3ChatSearchBar');
            const marks = document.querySelectorAll('mark.dsh-search-mark');
            const countText = document.getElementById('v3ChatSearchCount')?.textContent?.trim() || '';
            return {
                barVisible: Boolean(bar && !bar.classList.contains('hidden')),
                markCount: marks.length,
                countText,
                hasActiveMark: Boolean(document.querySelector('mark.dsh-search-mark--active')),
            };
        });
        console.log('[verify:ui] VCPChat Parity Ctrl+F Search Checks:', JSON.stringify(chatSearchLightChecks));
        if (!chatSearchLightChecks.barVisible || chatSearchLightChecks.markCount < 1 || !chatSearchLightChecks.hasActiveMark) {
            throw new Error(`Ctrl+F In-Chat Search invariant failed: ${JSON.stringify(chatSearchLightChecks)}`);
        }
        await win.screenshot({ path: path.join(OUT_DIR, '10_vcpchat_search_bar_light.png') });

        // Switch to cross-topic search across subject history
        await win.click('#v3ChatSearchScopeBtn');
        await win.waitForTimeout(500);
        const crossTopicSearchChecks = await win.evaluate(() => ({
            scopeActive: Boolean(document.getElementById('v3ChatSearchScopeBtn')?.classList.contains('is-active')),
            resultsVisible: !document.getElementById('v3ChatSearchResults')?.classList.contains('hidden'),
            hitCount: document.querySelectorAll('.dsh-search-hit').length,
        }));
        console.log('[verify:ui] VCPChat Parity Cross-Topic Search Checks:', JSON.stringify(crossTopicSearchChecks));
        if (!crossTopicSearchChecks.scopeActive || !crossTopicSearchChecks.resultsVisible || crossTopicSearchChecks.hitCount < 1) {
            throw new Error(`Cross-Topic Search invariant failed: ${JSON.stringify(crossTopicSearchChecks)}`);
        }
        await win.screenshot({ path: path.join(OUT_DIR, '10b_vcpchat_cross_topic_search_light.png') });

        // Escape must close search bar AND unwrap 100% of <mark> tags cleanly
        await win.keyboard.press('Escape');
        await win.waitForTimeout(250);
        const searchCleared = await win.evaluate(() => ({
            barHidden: Boolean(document.getElementById('v3ChatSearchBar')?.classList.contains('hidden')),
            remainingMarks: document.querySelectorAll('mark.dsh-search-mark').length,
        }));
        if (!searchCleared.barHidden || searchCleared.remainingMarks !== 0) {
            throw new Error(`Ctrl+F close cleanup invariant failed: ${JSON.stringify(searchCleared)}`);
        }

        // Right-click assistant message to audit upgraded VCPChat Context Menu (quote, fork-branch, read-mode + Lucide SVGs; speak disabled by default!)
        const firstAssistantBubble = win.locator('#chatMessages .message-item.assistant .md-content').first();
        await firstAssistantBubble.scrollIntoViewIfNeeded();
        await firstAssistantBubble.click({ button: 'right', position: { x: 40, y: 24 } });
        await win.waitForTimeout(300);
        const ctxMenuChecks = await win.evaluate(() => {
            const menu = document.getElementById('chatContextMenu');
            const actions = Array.from(menu?.querySelectorAll('[data-action]') || []).map((b) => b.dataset.action);
            const icons = Array.from(menu?.querySelectorAll('.context-menu__icon') || []);
            const renderedSvgs = icons.filter((el) => Boolean(el.querySelector('svg'))).length;
            const visibleSpeakActionBtns = Array.from(document.querySelectorAll('.dsh-message-action-btn--speak'))
                .filter((el) => getComputedStyle(el).display !== 'none').length;
            return {
                visible: Boolean(menu),
                actions,
                iconCount: icons.length,
                renderedSvgs,
                readAloudDataset: document.body.dataset.enableReadAloud || '',
                visibleSpeakActionBtns,
            };
        });
        console.log('[verify:ui] VCPChat Parity Context Menu Checks:', JSON.stringify(ctxMenuChecks));
        if (
            !ctxMenuChecks.visible
            || !ctxMenuChecks.actions.includes('quote')
            || !ctxMenuChecks.actions.includes('fork-branch')
            || !ctxMenuChecks.actions.includes('read-mode')
            || ctxMenuChecks.actions.includes('speak')
            || ctxMenuChecks.readAloudDataset !== 'false'
            || ctxMenuChecks.visibleSpeakActionBtns !== 0
            || ctxMenuChecks.renderedSvgs < ctxMenuChecks.iconCount
        ) {
            throw new Error(`Upgraded Context Menu invariant failed: ${JSON.stringify(ctxMenuChecks)}`);
        }
        await win.screenshot({ path: path.join(OUT_DIR, '10c_vcpchat_context_menu_light.png') });
        await win.keyboard.press('Escape');
        await win.waitForTimeout(200);

        // 12. VCPChat DeskPet Real Transparent Electron Window E2E Verification
        await win.click('#deskpetToggleBtn');
        let petWin = null;
        for (let attempt = 0; attempt < 25; attempt += 1) {
            const wins = app.windows();
            petWin = wins.find((w) => w !== win && w.url().startsWith('unistudy-deskpet://'));
            if (petWin) break;
            await win.waitForTimeout(200);
        }
        if (!petWin) {
            throw new Error('DeskPet transparent Electron window did not open after clicking #deskpetToggleBtn');
        }
        petWin.on('pageerror', (err) => pageErrors.push(`[DeskPet] ${err.message || String(err)}`));
        petWin.on('console', (msg) => {
            if (msg.type() === 'error') consoleErrors.push(`[DeskPet] ${describeConsoleError(msg)}`);
        });
        await petWin.waitForLoadState('domcontentloaded');
        await petWin.waitForTimeout(900);

        const petUnicoPortraitChecks = await petWin.evaluate(() => window.__UNISTUDY_DESKPET__?.getState?.() || null);
        console.log('[verify:ui] UniStudy DeskPet Unico Portrait Checks:', JSON.stringify(petUnicoPortraitChecks));
        if (
            !petUnicoPortraitChecks
            || petUnicoPortraitChecks.outfitId !== 'builtin:unico-study'
            || petUnicoPortraitChecks.backendKind !== 'portrait'
            || !petUnicoPortraitChecks.bounds
            || petUnicoPortraitChecks.bounds.width < 40
        ) {
            throw new Error(`DeskPet Unico Portrait invariant failed: ${JSON.stringify(petUnicoPortraitChecks)}`);
        }
        await petWin.screenshot({ path: path.join(OUT_DIR, '11_deskpet_unico_portrait.png') });

        // Expand foot dock -> quick-ask composer bar + live cleaned speech bubble
        await petWin.evaluate(() => {
            window.__UNISTUDY_DESKPET__?.showPreviewBubble?.(
                '### 泊松分布速记\n当 $n \\ge 20, p \\le 0.05$ 时，可用 **Poi(λ=np)** 近似二项分布！',
                'happy',
            );
            window.__UNISTUDY_DESKPET__?.openComposer?.();
        });
        await petWin.waitForTimeout(450);
        const petComposerChecks = await petWin.evaluate(() => window.__UNISTUDY_DESKPET__?.getState?.() || null);
        console.log('[verify:ui] VCPChat DeskPet Composer & Bubble Checks:', JSON.stringify(petComposerChecks));
        if (
            !petComposerChecks
            || petComposerChecks.dockMode !== 'bar'
            || !petComposerChecks.bubbleVisible
            || !petComposerChecks.bubbleText.includes('泊松分布速记')
            || petComposerChecks.bubbleText.includes('###')
        ) {
            throw new Error(`DeskPet Composer/Bubble invariant failed: ${JSON.stringify(petComposerChecks)}`);
        }
        await petWin.screenshot({ path: path.join(OUT_DIR, '11b_deskpet_composer_bubble.png') });

        // Switch outfit to the built-in Unico sprite via main-window IPC
        await win.evaluate(() => window.chatAPI.deskpetSetOutfit({ outfitId: 'builtin:codex-unico' }));
        await petWin.waitForTimeout(950);
        await petWin.evaluate(() => {
            window.__UNISTUDY_DESKPET__?.closeComposer?.();
            window.__UNISTUDY_DESKPET__?.setDockPill?.();
            window.__UNISTUDY_DESKPET__?.showPreviewBubble?.('已换成 Unico 精灵动画！支持沿任务栏溜达、贴边与抛掷落地～', 'excited');
        });
        await petWin.waitForTimeout(450);
        const petSpriteChecks = await petWin.evaluate(() => window.__UNISTUDY_DESKPET__?.getState?.() || null);
        console.log('[verify:ui] VCPChat DeskPet Unico Sprite Checks:', JSON.stringify(petSpriteChecks));
        if (
            !petSpriteChecks
            || petSpriteChecks.outfitId !== 'builtin:codex-unico'
            || petSpriteChecks.backendKind !== 'sprite'
            || !petSpriteChecks.bounds
            || petSpriteChecks.bounds.width < 40
        ) {
            throw new Error(`DeskPet Codex Sprite invariant failed: ${JSON.stringify(petSpriteChecks)}`);
        }
        await petWin.screenshot({ path: path.join(OUT_DIR, '11c_deskpet_codex_unico.png') });

        // Close DeskPet cleanly and restore default Unico portrait outfit before exiting
        await win.evaluate(async () => {
            await window.chatAPI.deskpetSetOutfit({ outfitId: 'builtin:unico-study' });
            await window.chatAPI.deskpetClose();
        });
        await win.waitForTimeout(250);

        console.log(`[verify:ui] PAGE_ERRORS: ${pageErrors.length}`);
        if (pageErrors.length) console.log(pageErrors);
        console.log(`[verify:ui] CONSOLE_ERRORS: ${consoleErrors.length}`);
        if (consoleErrors.length) console.log(consoleErrors);
        console.log(`[verify:ui] Screenshots saved to: ${OUT_DIR}`);

        if (pageErrors.length > 0 || consoleErrors.length > 0) {
            process.exitCode = 1;
        }
    } finally {
        await app.close();
    }
}

main().catch((err) => {
    console.error('[verify:ui] FAILED:', err);
    process.exit(1);
});
