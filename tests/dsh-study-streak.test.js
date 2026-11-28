const test = require('node:test');
const assert = require('assert/strict');

async function load() {
    return import('../src/modules/main/dsh/plugins/studyDomainPlugins.mjs');
}

const NOON = new Date('2026-11-28T12:00:00').getTime();

test('streak is 0 with no study days', async () => {
    const { computeStudyStreak } = await load();
    assert.equal(computeStudyStreak([], NOON), 0);
    assert.equal(computeStudyStreak(undefined, NOON), 0);
});

test('streak counts consecutive days ending today', async () => {
    const { computeStudyStreak } = await load();
    assert.equal(computeStudyStreak(['2026-11-26', '2026-11-27', '2026-11-28'], NOON), 3);
    assert.equal(computeStudyStreak(['2026-11-24', '2026-11-27', '2026-11-28'], NOON), 2);
});

test('streak stays alive through today when yesterday was studied', async () => {
    const { computeStudyStreak } = await load();
    assert.equal(computeStudyStreak(['2026-11-26', '2026-11-27'], NOON), 2);
});

test('streak breaks after a missed day', async () => {
    const { computeStudyStreak } = await load();
    assert.equal(computeStudyStreak(['2026-11-25', '2026-11-26'], NOON), 0);
});

test('streak crosses month boundaries', async () => {
    const { computeStudyStreak } = await load();
    const dec2 = new Date('2026-12-02T09:00:00').getTime();
    assert.equal(computeStudyStreak(['2026-11-30', '2026-12-01', '2026-12-02'], dec2), 3);
});

test('localStudyDayKey uses the local calendar day', async () => {
    const { localStudyDayKey } = await load();
    assert.equal(localStudyDayKey(NOON), '2026-11-28');
});
