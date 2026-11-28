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

test('buildSocraticStudyModeTemporaryMessages emits gentle and strict Socratic constraints when enabled', () => {
    const gentle = buildSocraticStudyModeTemporaryMessages({ enabled: true, level: 'gentle' });
    assert.equal(gentle.length, 1);
    assert.equal(gentle[0].role, 'system');
    assert.match(gentle[0].content, /Socratic Study Mode/);
    assert.match(gentle[0].content, /GENTLE SCAFFOLDING RULE/);

    const strict = buildSocraticStudyModeTemporaryMessages({ enabled: true, level: 'strict' });
    assert.equal(strict.length, 1);
    assert.match(strict[0].content, /STRICT ANTI-ANSWER-DISPENSER RULE/);
});

test('readPersistedStudyMode and writePersistedStudyMode persist per-topic settings safely', () => {
    const storage = createMemoryStorage();
    const keyA = buildStudyModeTopicKey('agent-math', 'topic-1');
    const keyB = buildStudyModeTopicKey('agent-eng', 'topic-2');

    assert.deepEqual(readPersistedStudyMode(storage, keyA), { enabled: false, level: 'gentle' });

    writePersistedStudyMode(storage, keyA, { enabled: true, level: 'strict' });
    assert.deepEqual(readPersistedStudyMode(storage, keyA), { enabled: true, level: 'strict' });
    assert.deepEqual(readPersistedStudyMode(storage, keyB), { enabled: false, level: 'gentle' });
});
