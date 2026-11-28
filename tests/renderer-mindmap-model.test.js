import assert from 'node:assert/strict';
import test from 'node:test';

import {
    buildMindMapTree,
    computeMindMapLayout,
    mindMapTreeToMarkdown,
} from '../src/modules/renderer/app/artifacts/mindMapModel.js';

test('buildMindMapTree extracts sources, notes, chat headings and domain enrichment', () => {
    const tree = buildMindMapTree({
        subjectName: '英语老师',
        topicTitle: '一般过去时专项',
        sourceDocs: [
            { id: 'doc-1', name: 'Unit 5 Past Simple.pdf', status: 'done' },
        ],
        topicNotes: [
            { id: 'note-1', title: '不规则动词速记卡', content: 'go -> went, see -> saw' },
        ],
        chatHistory: [
            {
                id: 'm1',
                role: 'assistant',
                content: '## 核心时态区分\n- **规则动词变化** 直接加 -ed\n- **否定句还原** did not + 原形',
            },
        ],
    });

    assert.equal(tree.id, 'mm-root');
    assert.ok(tree.children.length >= 3);
    assert.ok(tree.children.some((b) => b.id === 'br-sources' && b.children[0].sourceDocId === 'doc-1'));
    assert.ok(tree.children.some((b) => b.id === 'br-notes'));
    assert.ok(tree.children.some((b) => b.id === 'br-chat-core'));
    assert.equal(tree.isExample, false);
});

test('buildMindMapTree puts generated knowledge branches first and keeps sources', () => {
    const tree = buildMindMapTree({
        subjectName: '数学',
        topicTitle: '圆锥',
        sourceDocs: [{ id: 'doc-1', name: '圆锥.pdf', status: 'done' }],
        topicNotes: [{ id: 'n1', title: '笔记', content: 'x' }],
        generated: {
            title: '圆锥的体积',
            branches: [
                { id: 'br-ai-1', label: '公式', summary: 's', tone: 'indigo', children: [{ id: 'a', label: 'V=1/3Sh' }] },
                { id: 'br-ai-2', label: '易错', summary: 's', tone: 'rose', children: [{ id: 'b', label: '漏乘 1/3' }] },
            ],
        },
    });
    assert.equal(tree.label, '圆锥的体积');
    assert.deepEqual(tree.children.map((b) => b.id), ['br-ai-1', 'br-ai-2', 'br-sources']);
    assert.equal(tree.isExample, false);
});

test('buildMindMapTree marks the generic fallback as an example, with no subject templates', () => {
    for (const topicTitle of ['Past Simple', 'Poisson 泊松分布']) {
        const tree = buildMindMapTree({ subjectName: '英语', topicTitle });
        assert.equal(tree.isExample, true);
        assert.equal(tree.label, topicTitle);
        assert.ok(tree.children.every((b) => b.id.startsWith('br-gen-')));
    }
});

test('computeMindMapLayout computes non-overlapping coordinates and honors collapsed branches', () => {
    const tree = buildMindMapTree({
        subjectName: '概率论与统计',
        topicTitle: 'Poisson 泊松分布',
    });

    const fullLayout = computeMindMapLayout(tree, new Set());
    assert.ok(fullLayout.width > 400);
    assert.ok(fullLayout.height > 200);
    assert.equal(fullLayout.visibleNodeCount, fullLayout.totalNodeCount);
    assert.equal(fullLayout.edges.length, fullLayout.nodes.length - 1);

    const firstBranch = tree.children[0];
    const collapsedLayout = computeMindMapLayout(tree, new Set([firstBranch.id]));
    assert.ok(collapsedLayout.visibleNodeCount < fullLayout.visibleNodeCount);
    const collapsedBranchNode = collapsedLayout.nodes.find((n) => n.id === firstBranch.id);
    assert.equal(collapsedBranchNode.isCollapsed, true);
    assert.equal(collapsedBranchNode.hiddenCount, firstBranch.children.length);
});

test('mindMapTreeToMarkdown exports clean hierarchical markdown outline', () => {
    const tree = buildMindMapTree({
        subjectName: '英语',
        topicTitle: 'Past Simple',
    });
    const md = mindMapTreeToMarkdown(tree);
    assert.match(md, /^# .+（思维导图）/);
    assert.match(md, /## /);
    assert.match(md, /- \*\*/);
});
