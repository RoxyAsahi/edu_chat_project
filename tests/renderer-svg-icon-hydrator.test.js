const test = require('node:test');
const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { JSDOM } = require('jsdom');

function loadVendorLucideIcons(repoRoot) {
    const src = fs.readFileSync(path.join(repoRoot, 'vendor', 'lucide.min.js'), 'utf8');
    const ctx = { window: {}, self: {}, globalThis: {} };
    ctx.globalThis = ctx;
    ctx.window = ctx;
    ctx.self = ctx;
    vm.runInNewContext(src, ctx);
    return ctx.lucide?.icons || {};
}

function collectAllUsedIconNames(repoRoot) {
    const names = new Set();
    const targets = [
        path.join(repoRoot, 'src', 'renderer', 'index.html'),
        path.join(repoRoot, 'src', 'renderer', 'renderer.js'),
    ];
    function walk(dir) {
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
            const full = path.join(dir, entry.name);
            if (entry.isDirectory()) walk(full);
            else if (entry.name.endsWith('.js')) targets.push(full);
        }
    }
    walk(path.join(repoRoot, 'src', 'modules', 'renderer'));

    const htmlRe = /material-symbols-outlined[^>]*>([a-z0-9_]+)</g;
    const iconPropRe = /\bicon\s*:\s*'([a-z0-9_]+)'/g;
    for (const file of targets) {
        const text = fs.readFileSync(file, 'utf8');
        for (const m of text.matchAll(htmlRe)) names.add(m[1]);
        for (const m of text.matchAll(iconPropRe)) names.add(m[1]);
    }
    return [...names].sort();
}

test('LUCIDE_ICON_MAP maps 100% of used icon tokens to genuine official icons in vendor/lucide.min.js', async () => {
    const { LUCIDE_ICON_MAP } = await import('../src/modules/renderer/app/dom/svgIconHydrator.js');
    const repoRoot = path.resolve(__dirname, '..');
    const vendorIcons = loadVendorLucideIcons(repoRoot);
    assert.ok(Object.keys(vendorIcons).length > 1500, 'Expected bundled vendor/lucide.min.js icon library');

    const used = collectAllUsedIconNames(repoRoot);
    assert.ok(used.length >= 100, `Expected at least 100 used icons, found ${used.length}`);

    const missingTokens = used.filter((name) => !LUCIDE_ICON_MAP[name]);
    assert.deepEqual(missingTokens, [], `Unmapped icon tokens: ${missingTokens.join(', ')}`);

    const missingInLucide = Object.entries(LUCIDE_ICON_MAP)
        .filter(([, lucideName]) => !vendorIcons[lucideName])
        .map(([token, lucideName]) => `${token}->${lucideName}`);
    assert.deepEqual(missingInLucide, [], `Invalid Lucide icon names not found in vendor/lucide.min.js: ${missingInLucide.join(', ')}`);
});

test('installSvgIconHydrator renders genuine Lucide SVGs with proportional 1.65 stroke and tracks dynamic swaps', async () => {
    const { installSvgIconHydrator } = await import('../src/modules/renderer/app/dom/svgIconHydrator.js');
    const repoRoot = path.resolve(__dirname, '..');
    const vendorIcons = loadVendorLucideIcons(repoRoot);

    const dom = new JSDOM(`<!doctype html><html><body>
        <button id="btn">
            <span id="ic1" class="material-symbols-outlined">auto_awesome</span>
            <span id="ic2" class="material-symbols-outlined">panel_left_close</span>
        </button>
    </body></html>`);

    dom.window.lucide = { icons: vendorIcons };
    const doc = dom.window.document;
    const handle = installSvgIconHydrator(doc);
    try {
        const ic1 = doc.getElementById('ic1');
        const ic2 = doc.getElementById('ic2');

        assert.equal(ic1.classList.contains('dsh-svg-icon'), true);
        assert.equal(ic1.dataset.lucideRendered, 'Sparkles');
        const svg1 = ic1.querySelector('svg.lucide.unistudy-lucide-icon.dsh-icon-svg');
        assert.ok(svg1, 'Must render genuine Lucide SVG');
        assert.equal(svg1.getAttribute('stroke-width'), '1.65');

        // Simulate dynamic JS icon toggle (e.g., sidebar collapse toggle)
        ic2.textContent = 'panel_left_open';
        await new Promise((r) => setTimeout(r, 15));
        assert.equal(ic2.dataset.lucideRendered, 'PanelLeftOpen');
        assert.ok(ic2.querySelector('svg.lucide-panel-left-open'));

        // Simulate innerHTML injection of new icon node
        const host = doc.createElement('div');
        doc.body.appendChild(host);
        host.innerHTML = '<span id="ic3" class="material-symbols-outlined">chevron_right</span>';
        await new Promise((r) => setTimeout(r, 15));
        const ic3 = doc.getElementById('ic3');
        assert.equal(ic3.dataset.lucideRendered, 'ChevronRight');
        assert.ok(ic3.querySelector('svg.lucide-chevron-right'));
    } finally {
        handle.disconnect();
    }
});
