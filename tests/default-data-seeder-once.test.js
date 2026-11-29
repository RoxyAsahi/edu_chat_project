const test = require('node:test');
const assert = require('assert/strict');
const fs = require('fs-extra');
const os = require('os');
const path = require('path');

const {
    SEED_STATE_FILE,
    seedDefaultDataRootIfChanged,
} = require('../src/modules/main/utils/defaultDataSeeder');

async function makeRoots(t) {
    const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'unistudy-seed-once-test-'));
    t.after(() => fs.remove(tempRoot).catch(() => {}));
    const dataRoot = path.join(tempRoot, 'data');
    const seedRoot = path.join(tempRoot, 'seed');
    await fs.outputJson(path.join(seedRoot, 'Agents', 'seed_agent', 'config.json'), { name: 'Seed Agent' });
    await fs.outputFile(path.join(seedRoot, 'Notes', 'welcome.md'), '# hi');
    return { dataRoot, seedRoot };
}

test('the first launch seeds and leaves a marker; the next launch skips seeding', async (t) => {
    const { dataRoot, seedRoot } = await makeRoots(t);

    const first = await seedDefaultDataRootIfChanged({ dataRoot, seedRoot, appVersion: '2.0.0' });
    assert.equal(first.skipped, false);
    assert.equal(first.copiedFiles, 2);
    assert.ok(await fs.pathExists(path.join(dataRoot, SEED_STATE_FILE)));

    // A file the student deleted inside a seeded folder is not brought back on a normal launch.
    await fs.remove(path.join(dataRoot, 'Notes', 'welcome.md'));
    const second = await seedDefaultDataRootIfChanged({ dataRoot, seedRoot, appVersion: '2.0.0' });
    assert.equal(second.skipped, true);
    assert.equal(second.copiedFiles, 0);
    assert.equal(await fs.pathExists(path.join(dataRoot, 'Notes', 'welcome.md')), false);
});

test('a new app version seeds again, filling only what is missing', async (t) => {
    const { dataRoot, seedRoot } = await makeRoots(t);
    await seedDefaultDataRootIfChanged({ dataRoot, seedRoot, appVersion: '2.0.0' });
    await fs.outputFile(path.join(dataRoot, 'Notes', 'welcome.md'), 'edited by the student');
    await fs.outputFile(path.join(seedRoot, 'Notes', 'new-guide.md'), '# new');

    const result = await seedDefaultDataRootIfChanged({ dataRoot, seedRoot, appVersion: '2.1.0' });
    assert.equal(result.skipped, false);
    assert.equal(await fs.readFile(path.join(dataRoot, 'Notes', 'welcome.md'), 'utf8'), 'edited by the student');
    assert.ok(await fs.pathExists(path.join(dataRoot, 'Notes', 'new-guide.md')));
});

test('a seeded folder missing from the data root is restored even with a matching marker', async (t) => {
    const { dataRoot, seedRoot } = await makeRoots(t);
    await seedDefaultDataRootIfChanged({ dataRoot, seedRoot, appVersion: '2.0.0' });
    await fs.remove(path.join(dataRoot, 'Agents'));

    const result = await seedDefaultDataRootIfChanged({ dataRoot, seedRoot, appVersion: '2.0.0' });
    assert.equal(result.skipped, false);
    assert.ok(await fs.pathExists(path.join(dataRoot, 'Agents', 'seed_agent', 'config.json')));
});

test('a missing seed folder behaves as before and writes no marker', async (t) => {
    const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'unistudy-seed-once-test-'));
    t.after(() => fs.remove(tempRoot).catch(() => {}));
    const dataRoot = path.join(tempRoot, 'data');
    const result = await seedDefaultDataRootIfChanged({ dataRoot, seedRoot: path.join(tempRoot, 'nope'), appVersion: '2.0.0' });
    assert.equal(result.seedRootMissing, true);
    assert.equal(await fs.pathExists(path.join(dataRoot, SEED_STATE_FILE)), false);
});
