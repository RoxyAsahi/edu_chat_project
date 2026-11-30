import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

import {
    ONBOARDING_FLOW_KEY,
    ONBOARDING_STEPS,
    advanceOnboarding,
    buildOnboardingDiagnoseRequest,
    buildOnboardingFlowHtml,
    buildOnboardingTodayButtonHtml,
    currentOnboardingStep,
    normalizeOnboardingFlow,
    readOnboardingFlow,
    saveOnboardingFlow,
    shouldShowOnboardingFlow,
} from '../src/modules/renderer/app/workspace/onboardingFlow.js';

function memoryStorage() {
    const store = new Map();
    return {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => store.set(k, String(v)),
    };
}

test('the steps go grade, subject, material, three questions, then today', () => {
    assert.deepEqual(ONBOARDING_STEPS, ['grade', 'subject', 'material', 'diagnose', 'today']);
    let flow = normalizeOnboardingFlow({});
    assert.equal(currentOnboardingStep(flow, {}), 'grade');
    assert.equal(currentOnboardingStep(flow, { grade: '高中' }), 'subject');
    const profile = { grade: '高中', subject: '数学' };
    assert.equal(currentOnboardingStep(flow, profile), 'material');
    flow = advanceOnboarding(flow, { type: 'material', value: 'skipped' });
    assert.equal(flow.material, 'skipped');
    assert.equal(currentOnboardingStep(flow, profile), 'diagnose');
    flow = advanceOnboarding(flow, { type: 'diagnose-asked', topic: '  二次函数  ' });
    assert.equal(flow.topic, '二次函数');
    assert.equal(currentOnboardingStep(flow, profile), 'today');
    flow = advanceOnboarding(flow, { type: 'diagnose-done' });
    assert.equal(flow.diagnose, 'done');
    flow = advanceOnboarding(flow, { type: 'finish' });
    assert.equal(currentOnboardingStep(flow, profile), '');
    assert.equal(buildOnboardingFlowHtml({ flow, profile }), '');
});

test('a pretest started elsewhere does not move the guide on, and going back reopens a step', () => {
    const fresh = advanceOnboarding({ material: 'done' }, { type: 'diagnose-done' });
    assert.equal(fresh.diagnose, '');
    const asked = { material: 'done', diagnose: 'asked' };
    assert.deepEqual(advanceOnboarding(asked, { type: 'back', step: 'material' }).material, '');
    assert.equal(advanceOnboarding(asked, { type: 'back', step: 'diagnose' }).diagnose, '');
    assert.equal(advanceOnboarding(asked, { type: 'skip' }).skipped, true);
    assert.equal(normalizeOnboardingFlow({ material: 'weird', diagnose: 'x', finished: 'yes' }).material, '');
});

test('only new students see it; one already under way stays', () => {
    assert.equal(shouldShowOnboardingFlow({ flow: {}, profile: {} }), true);
    assert.equal(shouldShowOnboardingFlow({ flow: {}, profile: {}, legacyDismissed: true }), false);
    assert.equal(shouldShowOnboardingFlow({ flow: { material: 'done' }, profile: {}, legacyDismissed: true }), true);
    assert.equal(shouldShowOnboardingFlow({ flow: { skipped: true }, profile: {} }), false);
});

test('progress is saved locally and broken data is ignored', () => {
    const storage = memoryStorage();
    assert.deepEqual(readOnboardingFlow(storage), normalizeOnboardingFlow({}));
    saveOnboardingFlow(storage, { material: 'done', topic: 'x'.repeat(100) });
    const back = readOnboardingFlow(storage);
    assert.equal(back.material, 'done');
    assert.ok(back.topic.length <= 40);
    storage.setItem(ONBOARDING_FLOW_KEY, '{not json');
    assert.deepEqual(readOnboardingFlow(storage), normalizeOnboardingFlow({}));
    assert.deepEqual(readOnboardingFlow(null), normalizeOnboardingFlow({}));
});

test('the card shows one step at a time with what was already chosen', () => {
    const grade = buildOnboardingFlowHtml({ flow: {}, profile: {} });
    assert.match(grade, /3 分钟上手 · 第 1\/5 步/);
    assert.match(grade, /data-profile-field="grade" data-profile-value="高中"/);
    assert.match(grade, /data-onboarding-action="skip"/);

    const subject = buildOnboardingFlowHtml({ flow: {}, profile: { grade: '初中' }, suggestedSubject: '物理' });
    assert.match(subject, /第 2\/5 步/);
    assert.match(subject, /年级：初中/);
    assert.match(subject, /is-suggested" title="按当前学科猜的" data-onboarding-action="profile" data-profile-field="subject" data-profile-value="物理"/);

    const diagnose = buildOnboardingFlowHtml({ flow: { material: 'skipped', topic: '<b>x</b>' }, profile: { grade: '初中', subject: '物理' } });
    assert.match(diagnose, /第 4\/5 步/);
    assert.match(diagnose, /资料：先跳过/);
    assert.match(diagnose, /data-onboarding-topic/);
    assert.match(diagnose, /value="&lt;b&gt;x&lt;\/b&gt;"/);
    assert.match(diagnose, /出 3 道题/);

    const today = buildOnboardingFlowHtml({ flow: { material: 'done', diagnose: 'done' }, profile: { grade: '初中', subject: '物理' } });
    assert.match(today, /第 5\/5 步/);
    assert.match(today, /data-onboarding-action="today"/);
    assert.match(buildOnboardingTodayButtonHtml(), /data-onboarding-action="today"/);

    const text = [grade, subject, diagnose, today].join(' ').replace(/<[^>]+>/g, ' ');
    assert.doesNotMatch(text, /FSRS|pretest|onboarding|slash/i);
});

test('the request asks for exactly three pretest questions at the right level', () => {
    const request = buildOnboardingDiagnoseRequest({ grade: '高中', subject: '数学' }, '二次函数');
    assert.match(request, /前测/);
    assert.match(request, /只出 3 道/);
    assert.match(request, /我是高中学生，科目是数学/);
    assert.match(request, /先别讲解/);
    assert.match(request, /我想先测的是：二次函数$/);
    assert.match(buildOnboardingDiagnoseRequest({ grade: '自学' }, ''), /我是自学[^，]*）.*我想先测的是：$/);
    assert.doesNotMatch(buildOnboardingDiagnoseRequest({}, ''), /（/);
});

test('each step shows its own Unico and the step body animates in, with reduced-motion off', () => {
    const __dirname = path.dirname(fileURLToPath(import.meta.url));
    const profiles = [
        [{}, {}, 'hello'],
        [{}, { grade: '初中' }, 'subject'],
        [{}, { grade: '初中', subject: '物理' }, 'source'],
        [{ material: 'skipped' }, { grade: '初中', subject: '物理' }, 'exam'],
        [{ material: 'done', diagnose: 'done' }, { grade: '初中', subject: '物理' }, 'today'],
    ];
    for (const [flow, profile, scene] of profiles) {
        const html = buildOnboardingFlowHtml({ flow, profile });
        assert.match(html, new RegExp(`onboarding-flow__hello"><img class="unico-art unico-art--sm" src="[^"]*unico/${scene}\.webp"`));
        assert.ok(fs.existsSync(path.join(__dirname, '..', 'src', 'assets', 'illustrations', 'unico', `${scene}.webp`)), scene);
    }
    assert.match(buildOnboardingFlowHtml({ flow: {}, profile: {} }), /data-onboarding-step-body="grade"/);
    const css = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'styles', 'shell.css'), 'utf8');
    assert.match(css, /prefers-reduced-motion: reduce\)\s*\{\s*\.onboarding-flow__hello \.unico-art,/);
});
