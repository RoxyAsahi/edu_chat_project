const test = require('node:test');
const assert = require('assert/strict');
const path = require('path');
const { pathToFileURL } = require('url');

const load = (rel) => import(pathToFileURL(path.join(__dirname, '..', rel)).href);

test('class cards: preview names the lesson, sources and weak spots', async () => {
    const m = await load('src/modules/renderer/app/dshLearning/classCards.js');
    const text = m.buildPreviewRequest({
        topic: '二次函数',
        sources: ['第三章讲义.pdf', '第三章讲义.pdf', '', '习题.docx'],
        weakConcepts: ['配方法', '判别式'],
    });
    assert.ok(text.startsWith(m.PREVIEW_HEADER));
    assert.match(text, /下节课要学「二次函数」/);
    assert.match(text, /《第三章讲义\.pdf》、《习题\.docx》/);
    assert.equal((text.match(/第三章讲义/g) || []).length, 1);
    assert.match(text, /「配方法」、「判别式」/);
    assert.match(text, /每次只出一张 quest-card/);
    assert.match(text, /不要把整节课提前讲完/);
});

test('class cards: without a topic the model asks first', async () => {
    const m = await load('src/modules/renderer/app/dshLearning/classCards.js');
    assert.match(m.buildPreviewRequest({}), /先问我下节课学什么/);
    assert.match(m.buildRecapRequest({}), /先问我刚上的是哪节课/);
    assert.doesNotMatch(m.buildPreviewRequest({}), /不太稳/);
});

test('class cards: recap starts with closed-notes recall and tags concepts', async () => {
    const m = await load('src/modules/renderer/app/dshLearning/classCards.js');
    const text = m.buildRecapRequest({ topic: '  牛顿第二定律 ' });
    assert.ok(text.startsWith(m.RECAP_HEADER));
    assert.match(text, /刚上完「牛顿第二定律」/);
    assert.match(text, /合上笔记/);
    assert.match(text, /conceptLabel/);
    assert.ok(text.indexOf('合上笔记') < text.indexOf('quest-card'));
});

test('class cards: topic comes from args first, then the current topic', async () => {
    const m = await load('src/modules/renderer/app/dshLearning/classCards.js');
    assert.equal(m.resolveClassTopic(' 电磁感应 ', '旧课题'), '电磁感应');
    assert.equal(m.resolveClassTopic('', '旧课题'), '旧课题');
    assert.equal(m.resolveClassTopic('', ''), '');
});

test('class cards: weak spots come from repair/strengthen next steps', async () => {
    const m = await load('src/modules/renderer/app/dshLearning/classCards.js');
    const dashboard = {
        nextSteps: [
            { kind: 'repair', label: '配方法' },
            { kind: 'advance', label: '新章节' },
            { kind: 'strengthen', label: '判别式' },
            { kind: 'repair', label: '配方法' },
            { kind: 'strengthen', label: '顶点式' },
            { kind: 'repair', label: '对称轴' },
        ],
    };
    assert.deepEqual(m.weakConceptLabels(dashboard), ['配方法', '判别式', '顶点式']);
    assert.deepEqual(m.weakConceptLabels({}), []);
    assert.deepEqual(m.weakConceptLabels(null), []);
});
