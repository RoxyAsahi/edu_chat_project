import assert from 'node:assert/strict';
import test from 'node:test';

import {
    buildSocraticStudyModeTemporaryMessages,
    buildStudyModeTopicKey,
    readPersistedStudyMode,
    writePersistedStudyMode,
} from '../src/modules/renderer/app/composer/studyModeModel.js';

function createMemoryStorage() {
    const map = new Map();
    return {
        getItem(k) { return map.has(k) ? map.get(k) : null; },
        setItem(k, v) { map.set(k, String(v)); },
    };
}

test('buildSocraticStudyModeTemporaryMessages returns empty list when disabled', () => {
    assert.deepEqual(buildSocraticStudyModeTemporaryMessages({ enabled: false }), []);
    assert.deepEqual(buildSocraticStudyModeTemporaryMessages(null), []);
});

test('guided turns carry short Chinese tutoring rules for both levels', () => {
    const gentle = buildSocraticStudyModeTemporaryMessages({ enabled: true, level: 'gentle' });
    assert.equal(gentle.length, 1);
    assert.equal(gentle[0].role, 'system');
    const g = gentle[0].content;
    assert.match(g, /UniStudy 引导学/);
    assert.match(g, /只给第一步/);
    for (const rule of [/情绪优先/, /错了先问理由/, /按水平调整/, /低投入时降低门槛/, /KaTeX/]) assert.match(g, rule);
    assert.ok(g.length < 1200, `prompt grew to ${g.length} chars`);

    const strict = buildSocraticStudyModeTemporaryMessages({ enabled: true, level: 'strict' });
    assert.equal(strict.length, 1);
    assert.match(strict[0].content, /不给最终答案或完整解法/);
    assert.match(strict[0].content, /看完整解析/);
    // The old fixed passphrase no longer unlocks anything.
    assert.doesNotMatch(strict[0].content, /直接给我完整解析/);
});

test('an unlocked turn asks for the full solution plus a variant question', () => {
    const unlocked = buildSocraticStudyModeTemporaryMessages({ enabled: true, level: 'strict', unlocked: true });
    assert.match(unlocked[0].content, /完整的解法/);
    assert.match(unlocked[0].content, /变式题/);
    assert.doesNotMatch(unlocked[0].content, /不给最终答案/);
    // The shared rules stay identical across levels.
    const tail = (msg) => msg[0].content.split('\n').slice(3).join('\n');
    assert.equal(tail(unlocked), tail(buildSocraticStudyModeTemporaryMessages({ enabled: true, level: 'gentle' })));
});

test('readPersistedStudyMode and writePersistedStudyMode persist per-topic settings safely', () => {
    const storage = createMemoryStorage();
    const keyA = buildStudyModeTopicKey('agent-math', 'topic-1');
    const keyB = buildStudyModeTopicKey('agent-eng', 'topic-2');

    // On by default for a study topic, off without one.
    assert.deepEqual(readPersistedStudyMode(storage, keyA), { enabled: true, level: 'gentle' });
    assert.deepEqual(readPersistedStudyMode(storage, 'default'), { enabled: false, level: 'gentle' });

    writePersistedStudyMode(storage, keyA, { enabled: true, level: 'strict' });
    assert.deepEqual(readPersistedStudyMode(storage, keyA), { enabled: true, level: 'strict' });
    assert.deepEqual(readPersistedStudyMode(storage, keyB), { enabled: true, level: 'gentle' });

    // Turning it off for one topic is remembered.
    writePersistedStudyMode(storage, keyB, { enabled: false, level: 'gentle' });
    assert.deepEqual(readPersistedStudyMode(storage, keyB), { enabled: false, level: 'gentle' });
});
