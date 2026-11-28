const test = require('node:test');
const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');

// Names of internal parts, file formats and other products should not show up
// in text a student reads. The credits list (技术参考与致谢) names the projects
// we learned from on purpose and is left out of the check.
const BANNED = /\bDSH\b|JSONL|VCPChat|deepseek|\bClaude\b|\bSource\b|SessionProjection|Subagent/i;

function visibleHtmlText(html) {
    const withoutCredits = html.replace(/<div class="dsh-about-refs">[\s\S]*?<\/div>\s*<\/div>/, '');
    const noComments = withoutCredits.replace(/<!--[\s\S]*?-->/g, '').replace(/<script[\s\S]*?<\/script>/gi, '').replace(/<style[\s\S]*?<\/style>/gi, '');
    const shown = [];
    for (const m of noComments.matchAll(/\b(?:title|aria-label|placeholder|alt|data-tooltip)="([^"]*)"/g)) shown.push(m[1]);
    for (const m of noComments.replace(/<[^>]+>/g, '\n').split('\n')) {
        const line = m.trim();
        if (line) shown.push(line);
    }
    return shown;
}

test('the main page shows no internal or product names to students', () => {
    const html = fs.readFileSync(path.join(__dirname, '../src/renderer/index.html'), 'utf8');
    const hits = visibleHtmlText(html).filter((line) => BANNED.test(line));
    assert.deepEqual(hits, []);
});

test('the command palette help shows no internal or product names', () => {
    const source = fs.readFileSync(path.join(__dirname, '../src/modules/renderer/app/dshLearning/commandPaletteController.js'), 'utf8');
    const strings = [...source.matchAll(/(?:desc|subtitle|title|label):\s*'([^']*)'/g)].map((m) => m[1]);
    assert.ok(strings.length > 5);
    assert.deepEqual(strings.filter((s) => BANNED.test(s)), []);
});
