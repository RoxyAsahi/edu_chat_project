const test = require('node:test');
const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');

// Every bundled third-party script or stylesheet must be credited in the notices
// file that ships with vendor/, so an added or replaced library is not left out.
const vendorDir = path.join(__dirname, '../vendor');
const notices = fs.readFileSync(path.join(vendorDir, 'THIRD_PARTY_NOTICES.md'), 'utf8');

test('every vendor script and stylesheet is listed in THIRD_PARTY_NOTICES.md', () => {
    const files = fs.readdirSync(vendorDir).filter((name) => /\.(m?js|css)$/.test(name));
    assert.ok(files.length > 0);
    const missing = files.filter((name) => !notices.includes(`\`${name}\``));
    assert.deepEqual(missing, []);
});

test('notices cover the bundled runtime, fonts and every npm runtime dependency', () => {
    assert.match(notices, /vendor\/dsh-runtime\//);
    assert.match(notices, /KaTeX_\*\.woff2/);
    const deps = Object.keys(require('../package.json').dependencies || {});
    const missing = deps.filter((name) => !notices.includes(`| ${name} |`));
    assert.deepEqual(missing, []);
});
