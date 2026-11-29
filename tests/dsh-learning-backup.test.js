const test = require('node:test');
const assert = require('assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');

const { createZip, readZip, crc32 } = require('../src/modules/main/utils/zipLite');

// Learning-record backup: the zip helper, the files inside, and a full restore.

const loadBackup = () => import('../src/modules/main/dsh/learningBackup.mjs');

function chainable() {
    const fn = function () { return proxy; };
    const proxy = new Proxy(fn, { get: (_t, key) => (key === 'then' ? undefined : proxy), apply: () => proxy });
    return proxy;
}

async function makePlugin(dataRoot) {
    const { unistudyMemoryPlugin } = await import('../src/modules/main/dsh/plugins/studyDomainPlugins.mjs');
    const ctx = { tools: { register() {} }, sessionProjections: { register() {} }, provide() {} };
    unistudyMemoryPlugin(ctx, {
        dsh: { defineTool: (def) => def, zod: chainable() },
        dataRoot,
        studyServices: {},
        skipDefaultSeed: true,
        deferredSaveMs: 0,
    });
    return ctx.unistudyMemory;
}

const stateDir = (root) => path.join(root, 'DshLearningState');
const stateFile = (root) => path.join(stateDir(root), 'learning-state.json');

async function fresh(prefix, extra = {}, reviewLines = []) {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
    await fs.mkdir(stateDir(root), { recursive: true });
    await fs.writeFile(stateFile(root), JSON.stringify({
        version: 4, cards: [], concepts: [], studyDays: [], telemetryLog: [], selfTests: [], focusSessions: [], ...extra,
    }));
    if (reviewLines.length) {
        await fs.writeFile(path.join(stateDir(root), 'review-log.jsonl'), `${reviewLines.map((l) => JSON.stringify(l)).join('\n')}\n`);
    }
    return { root, mem: await makePlugin(root) };
}

test('zip: round trip keeps names, Chinese text and binary bytes', () => {
    const bin = Buffer.from([0, 1, 2, 255, 254, 0, 0, 7]);
    const big = '复习'.repeat(5000);
    const zip = createZip([
        { name: 'a.txt', data: 'hello' },
        { name: '目录/笔记.json', data: big },
        { name: 'bin.dat', data: bin },
    ]);
    const files = readZip(zip);
    assert.deepEqual([...files.keys()], ['a.txt', '目录/笔记.json', 'bin.dat']);
    assert.equal(files.get('a.txt').toString(), 'hello');
    assert.equal(files.get('目录/笔记.json').toString(), big);
    assert.ok(zip.length < Buffer.byteLength(big), 'repeated text is deflated');
    assert.deepEqual(files.get('bin.dat'), bin);
});

test('zip: only() unpacks just the wanted entries', () => {
    const zip = createZip([{ name: 'keep.xml', data: '<a/>' }, { name: 'skip.bin', data: 'x' }]);
    const files = readZip(zip, { only: (name) => name.endsWith('.xml') });
    assert.deepEqual([...files.keys()], ['keep.xml']);
});

test('zip: refuses garbage, damaged data and names that climb out', () => {
    assert.throws(() => readZip(Buffer.from('not a zip at all, just text here')), { code: 'EZIP' });
    const zip = createZip([{ name: 'a.txt', data: 'stored text' }]);
    const damaged = Buffer.from(zip);
    damaged[30 + 'a.txt'.length] ^= 0xff; // first byte of the stored data
    assert.throws(() => readZip(damaged), /已损坏/);
    assert.throws(() => createZip([{ name: '../evil.txt', data: 'x' }]));

    // Hand-patch an entry name to "../x" after writing.
    const sneaky = Buffer.from(createZip([{ name: 'ab/x', data: 'y' }]));
    const at = sneaky.lastIndexOf(Buffer.from('ab/x'));
    sneaky.write('../x', at);
    assert.throws(() => readZip(sneaky), /不安全/);
});

test('zip: size limits stop an archive that unpacks too big', () => {
    const zip = createZip([{ name: 'big.txt', data: 'a'.repeat(10000) }]);
    assert.throws(() => readZip(zip, { limits: { maxEntryBytes: 1000 } }), /太大/);
    assert.throws(() => readZip(zip, { limits: { maxTotalBytes: 1000 } }), /太大/);
});

test('zip: reads a deflated entry written by another tool', () => {
    // Build a one-entry archive by hand, the way zip programs do.
    const data = Buffer.from('<p:sld><a:t>第一页</a:t></p:sld>');
    const body = zlib.deflateRawSync(data);
    const name = Buffer.from('ppt/slides/slide1.xml');
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(8, 8);
    local.writeUInt32LE(crc32(data), 14); local.writeUInt32LE(body.length, 18); local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(8, 10);
    central.writeUInt32LE(crc32(data), 16); central.writeUInt32LE(body.length, 20); central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(name.length, 28); central.writeUInt32LE(0, 42);
    const cdOffset = local.length + name.length + body.length;
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(1, 8); end.writeUInt16LE(1, 10);
    end.writeUInt32LE(central.length + name.length, 12); end.writeUInt32LE(cdOffset, 16);
    const files = readZip(Buffer.concat([local, name, body, central, name, end]));
    assert.equal(files.get('ppt/slides/slide1.xml').toString(), data.toString());
});

test('backup: build and parse round trip, demo cards not counted', async () => {
    const m = await loadBackup();
    const state = {
        version: 4,
        cards: [{ id: 'c1' }, { id: 'c2' }, { id: 'seed_fsrs_1', demo: true }],
        studyDays: ['2026-11-27', '2026-11-25'],
        reviewLog: [{ cardId: 'inline-copy', rating: 3 }],
    };
    const reviewLog = [
        { id: 'r1', cardId: 'c1', rating: 3 },
        { id: 'r2', cardId: 'seed_fsrs_1', rating: 2 },
        { id: 'r3', cardId: 'c2', rating: 1, deleted: true },
    ];
    const entries = m.buildLearningBackupEntries({
        state, reviewLog, settings: { examPlans: [{ title: '期末' }], weeklyGoals: { cards: 20 }, apiKey: 'x' }, appVersion: '1.2.3',
        now: new Date('2026-11-28T10:00:00Z').getTime(),
    });
    assert.deepEqual(entries.map((e) => e.name), Object.values(m.BACKUP_FILES));
    assert.doesNotMatch(entries.find((e) => e.name === 'settings.json').data, /apiKey/);
    assert.doesNotMatch(entries.find((e) => e.name === 'learning-state.json').data, /inline-copy/);

    const files = readZip(createZip(entries));
    const parsed = m.parseLearningBackup(files);
    assert.equal(parsed.manifest.appVersion, '1.2.3');
    assert.deepEqual(parsed.summary, { cards: 2, reviews: 1, studyDays: 2, lastStudyDay: '2026-11-27' });
    assert.deepEqual(parsed.settings, { examPlans: [{ title: '期末' }], weeklyGoals: { cards: 20 } });
    assert.equal(parsed.reviewLog.length, 3);
    assert.match(m.backupFileName(new Date(2026, 0, 5).getTime()), /学习记录-20260105\.zip$/);
});

test('backup: refuses other files, newer versions and a broken record', async () => {
    const m = await loadBackup();
    const pack = (manifest, state = { cards: [] }) => new Map([
        ['manifest.json', Buffer.from(JSON.stringify(manifest))],
        ['learning-state.json', Buffer.from(JSON.stringify(state))],
    ]);
    assert.throws(() => m.parseLearningBackup(new Map()), /缺少 manifest\.json/);
    assert.throws(() => m.parseLearningBackup(pack({ format: 'other' })), /不是 UniStudy/);
    assert.throws(() => m.parseLearningBackup(pack({ format: m.BACKUP_FORMAT, version: m.BACKUP_VERSION + 1 })), /更新版本/);
    assert.throws(() => m.parseLearningBackup(pack({ format: m.BACKUP_FORMAT, version: 1, stateVersion: 999 })), /更新版本/);
    assert.throws(() => m.parseLearningBackup(pack({ format: m.BACKUP_FORMAT, version: 1 }, { cards: 'no' })), /不完整/);
    const bad = pack({ format: m.BACKUP_FORMAT, version: 1 });
    bad.set('learning-state.json', Buffer.from('{oops'));
    assert.throws(() => m.parseLearningBackup(bad), { code: 'EBACKUP' });
    // No settings file is fine.
    assert.deepEqual(m.parseLearningBackup(pack({ format: m.BACKUP_FORMAT, version: 1 })).settings, {});
});

test('restore: a backup from one install replaces the record on another, old one kept', async () => {
    const src = await fresh('unistudy-backup-src-', {
        cards: [{ id: 'mine-1', front: '牛顿第二定律', back: 'F=ma' }],
        studyDays: ['2026-11-26', '2026-11-27'],
    }, [{ id: 'r1', cardId: 'mine-1', rating: 3, ts: 1 }]);
    const entries = await src.mem.exportBackupEntries({ settings: { weeklyGoals: { cards: 30 } } });
    const zip = createZip(entries);

    const dst = await fresh('unistudy-backup-dst-', { cards: [{ id: 'other', front: '旧卡', back: '旧' }] });
    const files = readZip(zip);
    const preview = await dst.mem.inspectBackup(files);
    assert.equal(preview.backup.cards, 1);
    assert.equal(preview.current.cards, 1);
    assert.ok(preview.exportedAt);

    const result = await dst.mem.restoreBackup(files);
    assert.deepEqual(result.settings, { weeklyGoals: { cards: 30 } });
    assert.equal(result.summary.reviews, 1);

    const saved = JSON.parse(await fs.readFile(stateFile(dst.root), 'utf8'));
    assert.deepEqual(saved.cards.map((c) => c.id), ['mine-1']);
    assert.deepEqual(saved.studyDays, ['2026-11-26', '2026-11-27']);
    assert.ok(saved.telemetryLog.some((e) => e.type === 'state.restored'));
    const log = await fs.readFile(path.join(stateDir(dst.root), 'review-log.jsonl'), 'utf8');
    assert.match(log, /"cardId":"mine-1"/);

    const kept = await fs.readdir(path.join(stateDir(dst.root), 'backups'));
    const keptState = kept.find((n) => /^before-restore-.*\.json$/.test(n));
    assert.ok(keptState, 'the replaced record is kept');
    assert.match(await fs.readFile(path.join(stateDir(dst.root), 'backups', keptState), 'utf8'), /"other"/);

    // A fresh plugin on the same folder sees the restored record.
    const again = await makePlugin(dst.root);
    const reexport = await again.exportBackupEntries({});
    const manifest = JSON.parse(reexport.find((e) => e.name === 'manifest.json').data);
    assert.equal(manifest.summary.cards, 1);
    assert.equal(manifest.summary.reviews, 1);
});

test('restore: a bad file leaves the current record alone', async () => {
    const dst = await fresh('unistudy-backup-bad-', { cards: [{ id: 'keep-me', front: 'a', back: 'b' }] });
    await assert.rejects(() => dst.mem.restoreBackup(new Map([['manifest.json', Buffer.from('{"format":"x"}')]])), /不是 UniStudy/);
    const saved = JSON.parse(await fs.readFile(stateFile(dst.root), 'utf8'));
    assert.deepEqual(saved.cards.map((c) => c.id), ['keep-me']);
});
