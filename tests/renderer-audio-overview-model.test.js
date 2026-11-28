import assert from 'node:assert/strict';
import test from 'node:test';

import {
    audioScriptToMarkdown,
    buildAudioOverviewScript,
    formatAudioDuration,
} from '../src/modules/renderer/app/artifacts/audioOverviewModel.js';

test('buildAudioOverviewScript synthesizes grounded dual-host dialogue for domain topics', () => {
    const englishScript = buildAudioOverviewScript({
        subjectName: '英语老师',
        topicTitle: 'Past Simple 一般过去时',
        sourceDocs: [{ id: 'd1', name: 'Unit3_Grammar.pdf' }],
    });

    assert.ok(englishScript.turns.length >= 6);
    assert.equal(englishScript.sourceCount, 1);
    assert.ok(englishScript.turns.some((t) => t.speaker === 'Unico'));
    assert.ok(englishScript.turns.some((t) => t.speaker === '小研'));
    assert.match(englishScript.turns[0].text, /Unit3_Grammar\.pdf/);
    assert.ok(englishScript.totalSeconds >= 30);

    const poissonScript = buildAudioOverviewScript({
        subjectName: '概率论',
        topicTitle: 'Poisson 泊松分布',
    });
    assert.match(poissonScript.title, /Poisson/);
    assert.ok(poissonScript.turns.length >= 6);
});

test('buildAudioOverviewScript synthesizes generic topic script from notes and chat', () => {
    const script = buildAudioOverviewScript({
        subjectName: '历史',
        topicTitle: '工业革命专题',
        topicNotes: [{ title: '蒸汽机影响时间线' }],
        chatHistory: [{ role: 'assistant', content: '工业革命推动了工厂制度普及与城市化进程。' }],
    });

    assert.match(script.title, /工业革命专题/);
    assert.ok(script.turns.some((t) => t.text.includes('蒸汽机影响时间线')));
    assert.ok(script.turns.some((t) => t.text.includes('工厂制度普及')));
});

test('formatAudioDuration and audioScriptToMarkdown format cleanly', () => {
    assert.equal(formatAudioDuration(0), '0:00');
    assert.equal(formatAudioDuration(75), '1:15');
    assert.equal(formatAudioDuration(130), '2:10');

    const script = buildAudioOverviewScript({ subjectName: '物理', topicTitle: '牛顿定律' });
    const md = audioScriptToMarkdown(script);
    assert.match(md, /^# 牛顿定律/);
    assert.match(md, /\*\*Unico（/);
    assert.match(md, /\*\*小研（/);
});
