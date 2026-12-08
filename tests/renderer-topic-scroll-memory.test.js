const test = require('node:test');
const assert = require('assert/strict');
const { JSDOM } = require('jsdom');

test('topicScrollMemory preserves scrollTop and atBottom with 50-entry LRU eviction', async () => {
    const { createTopicScrollMemory } = await import('../src/modules/renderer/app/workspace/topicScrollMemory.js');
    const mem = createTopicScrollMemory({ maxEntries: 3, bottomThresholdPx: 40 });

    const containerA = { scrollTop: 320, scrollHeight: 2000, clientHeight: 600 };
    mem.capture('agent-1', 'topic-1', containerA);

    const containerB = { scrollTop: 1380, scrollHeight: 2000, clientHeight: 600 }; // within 40px of bottom (1400)
    mem.capture('agent-1', 'topic-2', containerB);

    mem.capture('agent-1', 'topic-3', { scrollTop: 120, scrollHeight: 1500, clientHeight: 600 });
    assert.equal(mem.size(), 3);

    // Refresh topic-1 recency via get(), then insert topic-4 -> topic-2 should evict
    assert.equal(mem.get('agent-1', 'topic-1')?.scrollTop, 320);
    mem.capture('agent-1', 'topic-4', { scrollTop: 500, scrollHeight: 2000, clientHeight: 600 });
    assert.equal(mem.size(), 3);
    assert.equal(mem.get('agent-1', 'topic-2'), null);

    // Restore non-bottom scroll position clamped safely to maxTop
    const restoreTarget = { scrollTop: 0, scrollHeight: 1000, clientHeight: 600 };
    assert.equal(mem.restore('agent-1', 'topic-1', restoreTarget), true);
    assert.equal(restoreTarget.scrollTop, 320);

    // Restore atBottom snaps to latest maxTop even if new messages grew scrollHeight
    mem.capture('agent-1', 'topic-bottom', { scrollTop: 990, scrollHeight: 1600, clientHeight: 600 });
    const grownTarget = { scrollTop: 0, scrollHeight: 2400, clientHeight: 600 };
    assert.equal(mem.restore('agent-1', 'topic-bottom', grownTarget), true);
    assert.equal(grownTarget.scrollTop, 1800);
});

test('chatSearchUtils skips MathML, Mermaid, pre, and code blocks during Ctrl+F highlighting', async () => {
    const { highlightTextNodesInContainer } = await import('../src/modules/renderer/app/chat/chatSearchUtils.js');
    const dom = new JSDOM(`<!doctype html><html><body>
        <div id="root">
            <div class="md-content">
                <p>这里讲圆锥体积公式推导。</p>
                <math><mi>圆锥体积</mi></math>
                <div class="mermaid-viewer"><span>圆锥体积流程图</span></div>
                <div class="mermaid"><span>圆锥体积节点</span></div>
                <pre><code>const label = "圆锥体积";</code></pre>
                <p>最后再核对一次圆锥体积。</p>
            </div>
        </div>
    </body></html>`);

    const root = dom.window.document.getElementById('root');
    const marks = highlightTextNodesInContainer(root, '圆锥体积', { documentObj: dom.window.document });
    assert.equal(marks.length, 2, 'Only plain prose paragraphs should be highlighted, skipping math/mermaid/pre/code');
    assert.equal(root.querySelectorAll('math mark, .mermaid mark, .mermaid-viewer mark, pre mark, code mark').length, 0);
});
