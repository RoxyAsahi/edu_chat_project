const test = require('node:test');
const assert = require('assert/strict');

const load = () => import('../src/modules/renderer/app/dshLearning/inspectorModalView.js');

test('lab effectiveness markup lists each lab with its follow-up accuracy and verdict', async () => {
    const { buildLabEffectivenessMarkup } = await load();
    const html = buildLabEffectivenessMarkup({
        labs: [{
            labKey: 'inline_lab:pendulum', label: 'pendulum<b>', inline: true, interactions: 3, activeMinutes: 1,
            followupCount: 4, followupCorrect: 3, followupAccuracy: 0.75, verdict: '用完后正确率高于平时',
        }],
        baseline: { count: 5, correct: 1, accuracy: 0.2 },
    });
    assert.match(html, /data-lab-effectiveness="true"/);
    assert.match(html, /对话实验/);
    assert.match(html, /操作 3 次/);
    assert.match(html, /之后答题 3\/4（75%）/);
    assert.match(html, /用完后正确率高于平时/);
    assert.match(html, /没用实验时的答题正确率：20%（1\/5）/);
    assert.ok(!html.includes('<b>'), 'labels are escaped');
});

test('lab effectiveness markup has a plain-language empty state', async () => {
    const { buildLabEffectivenessMarkup } = await load();
    const html = buildLabEffectivenessMarkup(undefined);
    assert.match(html, /还没有实验操作记录/);
    assert.match(html, /unico\/lab\.webp/);
    assert.match(html, /还没有不用实验时的答题记录/);
});
