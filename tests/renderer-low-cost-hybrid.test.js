import assert from 'node:assert/strict';
import test from 'node:test';

import {
    LOW_COST_HELPER_SLOTS,
    findLocalChatModel,
    isLocalProvider,
    planLowCostHybrid,
} from '../src/modules/renderer/app/settings/lowCostHybridPreset.js';

const cloud = { id: 'ds', presetId: 'deepseek', apiBaseUrl: 'https://api.deepseek.com', models: [{ id: 'deepseek-chat' }] };
const ollama = (models) => ({ id: 'ol', presetId: 'ollama', apiBaseUrl: 'http://127.0.0.1:11434', models });

test('only providers on this computer count as local', () => {
    assert.equal(isLocalProvider(cloud), false);
    assert.equal(isLocalProvider(ollama([])), true);
    assert.equal(isLocalProvider({ presetId: 'custom', apiBaseUrl: 'http://localhost:1234' }), true);
    assert.equal(isLocalProvider({ presetId: 'oneapi-compatible', apiBaseUrl: 'http://127.0.0.1:3000' }), false);
    assert.equal(isLocalProvider({ ...ollama([]), enabled: false }), false);
});

test('an embedding model is not picked for chat tasks', () => {
    const found = findLocalChatModel({ providers: [cloud, ollama([{ id: 'nomic-embed-text' }, { id: 'qwen2.5:7b' }])] });
    assert.equal(found.model.id, 'qwen2.5:7b');
    assert.equal(findLocalChatModel({ providers: [ollama([{ id: 'bge-m3' }])] }), null);
});

test('the preset moves helper tasks to the local model and leaves main chat alone', () => {
    const service = {
        providers: [cloud, ollama([{ id: 'qwen2.5:7b', name: 'qwen2.5:7b' }])],
        defaults: { chat: { providerId: 'ds', modelId: 'deepseek-chat' }, studyTool: { providerId: 'ds', modelId: 'deepseek-chat' } },
    };
    const plan = planLowCostHybrid(service);
    assert.equal(plan.ok, true);
    assert.deepEqual(plan.changes, [...LOW_COST_HELPER_SLOTS]);
    for (const slot of LOW_COST_HELPER_SLOTS) assert.deepEqual(plan.service.defaults[slot], { providerId: 'ol', modelId: 'qwen2.5:7b' });
    assert.deepEqual(plan.service.defaults.chat, service.defaults.chat);
    assert.deepEqual(plan.service.defaults.studyTool, service.defaults.studyTool);
    assert.equal(service.defaults.followUp, undefined, 'the input is not changed');
    assert.match(plan.message, /主聊天仍用原来的模型/);
    // Applying twice changes nothing.
    assert.deepEqual(planLowCostHybrid(plan.service).changes, []);
});

test('without a local model the preset explains the next step', () => {
    const none = planLowCostHybrid({ providers: [cloud], defaults: {} });
    assert.equal(none.ok, false);
    assert.match(none.message, /安装 Ollama/);
    const empty = planLowCostHybrid({ providers: [ollama([])], defaults: {} });
    assert.equal(empty.ok, false);
    assert.match(empty.message, /拉取模型/);
});

test('a local server on a common port counts as local, a local gateway does not', () => {
    for (const port of ['8080', '8000', '1337', '5000', '5001']) {
        assert.equal(isLocalProvider({ presetId: 'custom-openai-compatible', apiBaseUrl: `http://localhost:${port}/v1` }), true, port);
    }
    assert.equal(isLocalProvider({ presetId: 'oneapi-compatible', apiBaseUrl: 'http://127.0.0.1:8080' }), false);
    assert.equal(isLocalProvider({ presetId: 'custom-openai-compatible', apiBaseUrl: 'http://192.168.1.5:8080' }), false);
});

test('the settings line says when a provider is only guessed to be local', async () => {
    const { buildLocalityHint, describeProviderLocality } = await import('../src/modules/renderer/app/settings/lowCostHybridPreset.js');
    const guessed = { presetId: 'custom-openai-compatible', apiBaseUrl: 'http://127.0.0.1:8000' };
    assert.equal(describeProviderLocality(guessed).source, 'port');
    assert.equal(buildLocalityHint(guessed), '已按本机模型处理，可修改。');
    assert.equal(isLocalProvider({ ...guessed, runsLocally: false }), false);
    assert.equal(buildLocalityHint({ ...guessed, runsLocally: false }), '你已设为云端或转发服务。');
    assert.equal(isLocalProvider({ presetId: 'openai', apiBaseUrl: 'http://127.0.0.1:8080' }), false);
});
