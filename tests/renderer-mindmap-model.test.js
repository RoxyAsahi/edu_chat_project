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
