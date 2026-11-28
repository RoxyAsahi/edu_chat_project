import assert from 'node:assert/strict';
import test from 'node:test';

import {
    audioScriptToMarkdown,
    buildAudioOverviewScript,
    formatAudioDuration,
} from '../src/modules/renderer/app/artifacts/audioOverviewModel.js';
import { parseGeneratedAudioOverview } from '../src/modules/renderer/app/artifacts/artifactGeneration.js';

test('buildAudioOverviewScript plays generated dialogue and keeps source count', () => {
    const generated = parseGeneratedAudioOverview(JSON.stringify({
        title: '一般过去时',
        turns: [
            { speaker: 'Unico', tag: '开场', text: '今天我们聊一般过去时，先从你昨天做了什么说起。' },
            { speaker: '小研', tag: '疑问', text: '我总觉得 didn\'t 后面也要用过去式，比如 didn\'t went。' },
            { speaker: 'Unico', tag: '追问', text: '你想想，did 已经告诉我们是过去了，后面还需要再说一遍吗？' },
            { speaker: '同学小研', tag: '纠错', text: '哦，那后面用原形就行，I didn\'t go。' },
            { speaker: 'Unico', tag: '小结', text: '对，助动词扛起时间，动词回到原形。' },
        ],
    }));
    assert.equal(generated.turns.length, 5);
    assert.equal(generated.turns[3].speaker, '小研');
    assert.equal(generated.turns[3].role, '学习搭子');

    const script = buildAudioOverviewScript({
        subjectName: '英语',
        topicTitle: 'Past Simple',
        sourceDocs: [{ id: 'd1', name: 'Unit3_Grammar.pdf' }],
        generated,
    });
    assert.equal(script.isExample, false);
    assert.match(script.title, /^一般过去时 · 双人听讲概览/);
    assert.equal(script.turns.length, 5);
    assert.equal(script.sourceCount, 1);
    assert.match(script.turns[1].text, /didn't went/);
    assert.ok(script.totalSeconds >= 10);

    // A topic name alone no longer picks a built-in script.
    const fallback = buildAudioOverviewScript({ subjectName: '概率论', topicTitle: 'Poisson 泊松分布' });
    assert.equal(fallback.isExample, true);
    assert.ok(fallback.turns.length >= 6);

    assert.equal(parseGeneratedAudioOverview({ turns: [{ speaker: 'Unico', text: '只有老师一个人说话' }] }), null);
});

test('buildAudioOverviewScript synthesizes generic topic script from notes and chat', () => {
    const script = buildAudioOverviewScript({
        subjectName: '历史',
        topicTitle: '工业革命专题',
        topicNotes: [{ title: '蒸汽机影响时间线' }],
        chatHistory: [{ role: 'assistant', content: '工业革命推动了工厂制度普及与城市化进程。' }],
    });

    assert.match(script.title, /工业革命专题/);
    assert.equal(script.isExample, true);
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
