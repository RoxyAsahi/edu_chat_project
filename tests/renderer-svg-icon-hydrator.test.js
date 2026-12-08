const test = require('node:test');
const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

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

test('DSH_SVG_ICON_PATHS covers 100% of icon names used across index.html and renderer modules', async () => {
    const { DSH_SVG_ICON_PATHS } = await import('../src/modules/renderer/app/dom/svgIconHydrator.js');
    const repoRoot = path.resolve(__dirname, '..');
    const used = collectAllUsedIconNames(repoRoot);
    assert.ok(used.length >= 100, `Expected at least 100 used icons, found ${used.length}`);

    const missing = used.filter((name) => !DSH_SVG_ICON_PATHS[name]);
    assert.deepEqual(missing, [], `Unmapped Material Symbols icons found: ${missing.join(', ')}`);
});

test('installSvgIconHydrator upgrades initial icons and tracks dynamic textContent swaps via MutationObserver', async () => {
    const { installSvgIconHydrator } = await import('../src/modules/renderer/app/dom/svgIconHydrator.js');
    const dom = new JSDOM(`<!doctype html><html><body>
        <button id="btn">
            <span id="ic1" class="material-symbols-outlined">auto_awesome</span>
            <span id="ic2" class="material-symbols-outlined">panel_left_close</span>
        </button>
    </body></html>`);

    const doc = dom.window.document;
    const handle = installSvgIconHydrator(doc);
    try {
        const ic1 = doc.getElementById('ic1');
        const ic2 = doc.getElementById('ic2');

        assert.equal(ic1.classList.contains('dsh-svg-icon'), true);
        assert.equal(ic1.dataset.dshIconName, 'auto_awesome');
        assert.ok(ic1.querySelector('svg.dsh-icon-svg'), 'Must replace ligature text with inline SVG');

        // Simulate dynamic JS icon toggle (e.g., sidebar collapse toggle)
        ic2.textContent = 'panel_left_open';
        await new Promise((r) => setTimeout(r, 15));
        assert.equal(ic2.dataset.dshIconName, 'panel_left_open');
        assert.ok(ic2.querySelector('svg.dsh-icon-svg'));

        // Simulate innerHTML injection of new icon node
        const host = doc.createElement('div');
        doc.body.appendChild(host);
        host.innerHTML = '<span id="ic3" class="material-symbols-outlined">chevron_right</span>';
        await new Promise((r) => setTimeout(r, 15));
        const ic3 = doc.getElementById('ic3');
        assert.equal(ic3.dataset.dshIconName, 'chevron_right');
        assert.ok(ic3.querySelector('svg.dsh-icon-svg'));
    } finally {
        handle.disconnect();
    }
});
