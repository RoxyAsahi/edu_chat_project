const test = require('node:test');
const assert = require('assert/strict');
const fs = require('fs/promises');
const path = require('path');

async function loadLayoutModule() {
    const modulePath = path.resolve(__dirname, '../src/modules/renderer/app/layout/layoutController.js');
    const source = await fs.readFile(modulePath, 'utf8');
    return import(`data:text/javascript;charset=utf-8,${encodeURIComponent(source)}`);
}

test('resolveLayoutWidths preserves center space by shrinking side panels', async () => {
    const { resolveLayoutWidths } = await loadLayoutModule();

    const resolved = resolveLayoutWidths({
        desiredLeft: 410,
        desiredRight: 400,
        contentWidth: 1200,
        collapsed: false,
    });

    assert.equal(resolved.left, 220);
    assert.equal(resolved.right, 396);
    assert.equal(resolved.center, 560);
});

test('resolveLayoutWidths uses a 1:3:1 default split when no widths are stored', async () => {
    const { resolveLayoutWidths } = await loadLayoutModule();

    const resolved = resolveLayoutWidths({
        desiredLeft: null,
        desiredRight: null,
        contentWidth: 1524,
        collapsed: false,
    });

    assert.equal(resolved.left, 300);
    assert.equal(resolved.right, 300);
    assert.equal(resolved.center, 900);
});

test('resolveLeftSidebarHeights falls back to compact minimums in short sidebars', async () => {
    const { resolveLeftSidebarHeights } = await loadLayoutModule();

    const resolved = resolveLeftSidebarHeights({
        desiredTop: 999,
        contentHeight: 300,
    });

    assert.equal(resolved.top, 108);
    assert.equal(resolved.bottom, 180);
    assert.equal(resolved.dividerHeight, 12);
});

test('layout normalizers keep numeric values and fall back for invalid ones', async () => {
    const {
        normalizeStoredLayoutWidth,
        normalizeStoredLayoutHeight,
    } = await loadLayoutModule();

    assert.equal(normalizeStoredLayoutWidth('512', 410), 512);
    assert.equal(normalizeStoredLayoutWidth(null, 300), 300);
    assert.equal(normalizeStoredLayoutWidth('invalid', 410), 410);
    assert.equal(normalizeStoredLayoutHeight(280, 360), 280);
    assert.equal(normalizeStoredLayoutHeight(undefined, 360), 360);
});

test('resolveLayoutWidths collapses the left sidebar cleanly while preserving center and right widths', async () => {
    const { resolveLayoutWidths } = await loadLayoutModule();

    const leftOnly = resolveLayoutWidths({
        desiredLeft: 280,
        desiredRight: 320,
        contentWidth: 1200,
        collapsed: false,
        leftCollapsed: true,
    });
    assert.equal(leftOnly.left, 0);
    assert.equal(leftOnly.leftCollapsed, true);
    assert.equal(leftOnly.effectiveLeftDividerWidth, 0);
    assert.equal(leftOnly.right, 320);
    assert.equal(leftOnly.center, 868);

    const bothCollapsed = resolveLayoutWidths({
        desiredLeft: 280,
        desiredRight: 320,
        contentWidth: 1200,
        collapsed: true,
        leftCollapsed: true,
    });
    assert.equal(bothCollapsed.left, 0);
    assert.equal(bothCollapsed.right, 0);
    assert.equal(bothCollapsed.center, 1200);
});
