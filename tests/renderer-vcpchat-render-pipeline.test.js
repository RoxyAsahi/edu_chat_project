const test = require('node:test');
const assert = require('assert/strict');
const fs = require('fs/promises');
const path = require('path');
const { pathToFileURL } = require('url');
const { JSDOM } = require('jsdom');

function toModuleUrl(relativePath) {
    return pathToFileURL(path.resolve(__dirname, '..', relativePath)).href;
}

async function loadStreamManagerModule() {
    const modulePath = path.resolve(__dirname, '../src/modules/renderer/streamManager.js');
    let source = await fs.readFile(modulePath, 'utf8');
    source = source.replace(
        /^import\s+\{\s*formatMessageTimestamp\s*\}\s+from\s+['"]\.\/domBuilder\.js['"];\s*/m,
        `const formatMessageTimestamp = () => '12:34';\n`,
    );
    source = source.replace(
        /^import\s+\{\s*createContentPipeline,\s*PIPELINE_MODES\s*\}\s+from\s+['"]\.\/contentPipeline\.js['"];\s*/m,
        `const PIPELINE_MODES = { STREAM_FAST: 'stream-fast' };\nconst createContentPipeline = () => ({ process: (text) => ({ text }) });\n`,
    );
    source = source.replace(
        /^\s*import\s+\{([\s\S]*?)\}\s+from\s+['"]\.\/dshMessageBlocks\.js['"];\s*/m,
        `\nimport { $1 } from '${toModuleUrl('src/modules/renderer/dshMessageBlocks.js')}';\n`,
    );
    source = source.replace(
        /^\s*import\s+\{([\s\S]*?)\}\s+from\s+['"]\.\/markdownCodeDomainScanner\.js['"];\s*/m,
        `\nimport { $1 } from '${toModuleUrl('src/modules/renderer/markdownCodeDomainScanner.js')}';\n`,
    );
    return import(`data:text/javascript;charset=utf-8,${encodeURIComponent(source)}`);
}

test('markdownCodeDomainScanner detects backtick fences, tilde fences, inline code, and streaming unclosed inline tails', async () => {
    const {
        collectMarkdownCodeDomains,
        replaceMarkdownCodeDomains,
    } = await import(toModuleUrl('src/modules/renderer/markdownCodeDomainScanner.js'));

    const sample = [
        'Before `inline` text',
        '```js',
        'const a = 1;',
        '```',
        '~~~python',
        'print("hi")',
        '~~~',
        'Unclosed `tail',
    ].join('\n');

    const closedDomains = collectMarkdownCodeDomains(sample);
    assert.equal(closedDomains.length, 3);
    assert.equal(closedDomains[0].kind, 'inline');
    assert.equal(closedDomains[1].kind, 'fence');
    assert.equal(closedDomains[2].kind, 'fence');

    const streamDomains = collectMarkdownCodeDomains(sample, { includeUnclosedInline: true });
    assert.equal(streamDomains.length, 4);
    assert.equal(streamDomains[3].kind, 'inline');
    assert.equal(streamDomains[3].closed, false);

    let idx = 0;
    const replaced = replaceMarkdownCodeDomains(sample, () => `[[CODE_${idx++}]]`);
    assert.match(replaced, /Before \[\[CODE_0\]\] text/);
    assert.match(replaced, /\[\[CODE_1\]\]/);
    assert.match(replaced, /\[\[CODE_2\]\]/);
});

test('contentPipeline isolates thought chains outside fences, fixes Chinese adjacent bold boundaries, and strips persona backfill', async () => {
    const {
        createContentPipeline,
        PIPELINE_MODES,
        normalizeAdjacentBoldBoundaries,
        stripPersonaBackfillTail,
    } = await import(toModuleUrl('src/modules/renderer/contentPipeline.js'));

    assert.equal(
        normalizeAdjacentBoldBoundaries('**“甲”**与**“乙”**'),
        '**“甲”**<!-- -->与<!-- -->**“乙”**',
    );

    const stripped = stripPersonaBackfillTail('正常回答内容<!-- persona_delta: {"mood":"calm","nested":{"a":1}} -->');
    assert.equal(stripped, '正常回答内容');

    let capturedThoughtMap = null;
    const pipeline = createContentPipeline({
        getToolRequestRegex: () => /(?<!`)<<<\[TOOL_REQUEST\]>>>(.*?)<<<\[END_TOOL_REQUEST\]>>>(?!`)/gs,
        processStartEndMarkers: (text) => text.replace(/「始」/g, '[START]').replace(/「末」/g, '[END]'),
        transformSpecialBlocks: (text, _codeMap, thoughtMap) => {
            capturedThoughtMap = thoughtMap;
            return text;
        },
    });

    const input = [
        '```markdown',
        '<think>',
        'code example should NOT be isolated as thought chain',
        '</think>',
        '<<<[TOOL_REQUEST]>>>tool_name:「始」Demo「末」<<<[END_TOOL_REQUEST]>>>',
        '```',
        '',
        '<think>',
        'real reasoning block',
        '</think>',
        '',
        '**“重点A”**和**“重点B”**<!-- persona_expression: {"tone":"steady"} -->',
    ].join('\n');

    const result = pipeline.process(input, { mode: PIPELINE_MODES.FULL_RENDER });
    assert.equal(capturedThoughtMap?.size, 1);
    const [isolatedThought] = [...capturedThoughtMap.values()];
    assert.match(isolatedThought, /real reasoning block/);
    assert.doesNotMatch(isolatedThought, /code example/);
    assert.match(result.text, /```markdown[\s\S]*<<<\[TOOL_REQUEST\]>>>tool_name:「始」Demo「末」<<<\[END_TOOL_REQUEST\]>>>[\s\S]*```/);
    assert.match(result.text, /\*\*“重点A”\*\*<!-- -->和<!-- -->\*\*“重点B”\*\*/);
    assert.doesNotMatch(result.text, /persona_expression/);
});

test('contentProcessor preserves code fence info tags, terminates standalone raw img tags, and guards single-dollar math vs prices', async () => {
    const {
        ensureNewlineAfterCodeBlock,
        ensureBlankLineAfterStandaloneImageTag,
        looksLikeSafeSingleDollarMath,
        normalizeSafeSingleDollarMathInTextNodes,
    } = await import(toModuleUrl('src/modules/renderer/contentProcessor.js'));

    // Language tags stay intact while inline code after fence + info string is broken onto a new line
    assert.equal(ensureNewlineAfterCodeBlock('```html\n<div>ok</div>\n```'), '```html\n<div>ok</div>\n```');
    assert.equal(ensureNewlineAfterCodeBlock('```html <div>ok</div>\n```'), '```html\n<div>ok</div>\n```');
    assert.equal(ensureNewlineAfterCodeBlock('~~~js const x = 1;\n~~~'), '~~~js\nconst x = 1;\n~~~');

    // Standalone <img> gets a blank line before Markdown, while <img> inside fences stays untouched
    const imgInput = '<img src="a.png" alt="a">\n# Heading\n```html\n<img src="b.png">\n# InsideFence\n```';
    const imgFixed = ensureBlankLineAfterStandaloneImageTag(imgInput);
    assert.match(imgFixed, /<img src="a\.png" alt="a">\n\n# Heading/);
    assert.match(imgFixed, /```html\n<img src="b\.png">\n# InsideFence\n```/);

    // Single-dollar math vs currency safety
    assert.equal(looksLikeSafeSingleDollarMath('x^2 + y^2 = r^2'), true);
    assert.equal(looksLikeSafeSingleDollarMath('\\alpha + \\beta'), true);
    assert.equal(looksLikeSafeSingleDollarMath('100 and '), false);
    assert.equal(looksLikeSafeSingleDollarMath('50, then 60'), false);

    const dom = new JSDOM('<!doctype html><body><div id="root"><p>价格从 $100 涨到 $200，面积公式为 $S = \\pi r^2$。</p><code>$x^2$</code></div></body>');
    const prevNodeFilter = global.NodeFilter;
    const prevDocument = global.document;
    global.NodeFilter = dom.window.NodeFilter;
    global.document = dom.window.document;
    try {
        const root = dom.window.document.getElementById('root');
        normalizeSafeSingleDollarMathInTextNodes(root);
        assert.equal(root.querySelector('p').textContent, '价格从 $100 涨到 $200，面积公式为 \\(S = \\pi r^2\\)。');
        assert.equal(root.querySelector('code').textContent, '$x^2$');
    } finally {
        global.NodeFilter = prevNodeFilter;
        global.document = prevDocument;
        dom.window.close();
    }
});

test('streamManager append-only stable blocks preserve earlier DOM identity and scan display math / bare HTML islands', async (t) => {
    const dom = new JSDOM(`
        <body>
          <div id="chatMessages">
            <article class="message-item thinking" data-message-id="assistant-append-only">
              <div class="name-time-block"></div>
              <div class="md-content"><div class="thinking-indicator"></div></div>
            </article>
          </div>
        </body>
    `, { url: 'http://localhost' });
    t.after(() => dom.window.close());

    const prev = {
        window: global.window,
        document: global.document,
        requestAnimationFrame: global.requestAnimationFrame,
        performance: global.performance,
    };
    global.window = dom.window;
    global.document = dom.window.document;
    global.requestAnimationFrame = () => 1;
    global.performance = { now: () => Date.now() };
    t.after(() => {
        global.window = prev.window;
        global.document = prev.document;
        global.requestAnimationFrame = prev.requestAnimationFrame;
        global.performance = prev.performance;
    });

    const {
        initStreamManager,
        startStreamingMessage,
        appendStreamChunk,
        findExplicitStablePrefix,
    } = await loadStreamManagerModule();

    // Unit-check cutoff scanner directly
    assert.equal(findExplicitStablePrefix('$$\nE = mc^2\n$$\ntail'), '$$\nE = mc^2\n$$\n'.length);
    assert.equal(findExplicitStablePrefix('$$\nE = mc^2\n'), 0);
    assert.equal(findExplicitStablePrefix('<div id="card"><p>hi</p></div>\ntail'), '<div id="card"><p>hi</p></div>'.length);
    assert.equal(findExplicitStablePrefix('<div id="card"><p>open'), 0);

    let history = [];
    let processedBlockCount = 0;

    initStreamManager({
        currentSelectedItemRef: { get: () => ({ id: 'agent-1' }) },
        currentTopicIdRef: { get: () => 'topic-1' },
        currentChatHistoryRef: {
            get: () => history,
            set: (next) => { history = next; },
        },
        globalSettingsRef: { get: () => ({ enableSmoothStreaming: false }) },
        chatMessagesDiv: dom.window.document.getElementById('chatMessages'),
        electronAPI: {
            async getChatHistory() { return history; },
            async saveChatHistory() { return { success: true }; },
        },
        uiHelper: { scrollToBottom() {} },
        markedInstance: { parse: (text) => `<section>${text}</section>` },
        processRenderedContent: (el) => {
            processedBlockCount += 1;
            el.dataset.enriched = 'true';
        },
        setContentAndProcessImages(contentDiv, rawHtml) { contentDiv.innerHTML = rawHtml; },
        runTextHighlights() {},
        processAnimationsInContent() {},
        prependNativeReasoningBubble: (html) => html,
        renderMessage() { throw new Error('reuse existing'); },
    });

    const ctx = { agentId: 'agent-1', topicId: 'topic-1' };
    const messageItem = dom.window.document.querySelector('.message-item');
    await startStreamingMessage({
        id: 'assistant-append-only',
        role: 'assistant',
        name: 'Unico',
        agentId: 'agent-1',
        topicId: 'topic-1',
        content: 'Thinking',
        isThinking: true,
        timestamp: 1,
    }, messageItem);

    // Chunk 1: complete fenced code block + tail
    appendStreamChunk('assistant-append-only', { content: '```js\nconst a = 1;\n```\nnext ' }, ctx);
    const stableRoot = messageItem.querySelector('.unistudy-stream-stable-root');
    const firstBlock = stableRoot.querySelector('.unistudy-stream-stable-block');
    assert.ok(firstBlock);
    assert.equal(firstBlock.dataset.enriched, 'true');
    assert.equal(processedBlockCount, 1);

    // Chunk 2: append second completed display math block
    appendStreamChunk('assistant-append-only', { content: 'line\n$$\nx^2 + 1\n$$\nfinal tail' }, ctx);
    const allBlocks = stableRoot.querySelectorAll('.unistudy-stream-stable-block');
    assert.equal(allBlocks.length, 2);
    // Earlier stable block DOM node MUST remain strictly identical (append-only, never wiped!)
    assert.equal(allBlocks[0], firstBlock);
    assert.equal(processedBlockCount, 2);
});

test('visibilityOptimizer supports event-driven pausable rAF/Timer wakeup and animation shadowDocument isolates duplicate IDs', async (t) => {
    const dom = new JSDOM(`<!doctype html><html><body>
        <main id="chatContainer">
            <article class="message-item" data-message-id="m1">
                <div class="md-content"></div>
            </article>
            <article class="message-item" data-message-id="m2">
                <div class="md-content"></div>
            </article>
        </main>
    </body></html>`, { url: 'http://localhost', runScripts: 'dangerously' });

    // Inject HTML via innerHTML (matching messageRenderer runtime) so <script> tags
    // are NOT executed during initial HTML parsing before processAnimationsInContent runs.
    const [m1Init, m2Init] = dom.window.document.querySelectorAll('.message-item .md-content');
    m1Init.innerHTML = `
        <div id="shared-target">msg1-before</div>
        <pre><code><script>window.__blockedCodeScript = true;</script></code></pre>
        <script>
            const el = document.getElementById('shared-target');
            if (el) el.textContent = 'msg1-after';
        </script>
    `;
    m2Init.innerHTML = `
        <div id="shared-target">msg2-before</div>
        <script>
            const el = document.getElementById('shared-target');
            if (el) el.textContent = 'msg2-after';
        </script>
    `;

    const prev = {
        window: global.window,
        document: global.document,
        Element: global.Element,
        HTMLElement: global.HTMLElement,
        Node: global.Node,
        IntersectionObserver: global.IntersectionObserver,
        MutationObserver: global.MutationObserver,
        requestAnimationFrame: global.requestAnimationFrame,
        cancelAnimationFrame: global.cancelAnimationFrame,
    };

    const rafQueue = [];
    global.window = dom.window;
    global.document = dom.window.document;
    global.Element = dom.window.Element;
    global.HTMLElement = dom.window.HTMLElement;
    global.Node = dom.window.Node;
    global.MutationObserver = dom.window.MutationObserver;
    global.IntersectionObserver = class {
        observe() {}
        unobserve() {}
        disconnect() {}
    };
    global.requestAnimationFrame = (cb) => {
        rafQueue.push(cb);
        return rafQueue.length;
    };
    global.cancelAnimationFrame = () => {};
    dom.window.IntersectionObserver = global.IntersectionObserver;
    dom.window.requestAnimationFrame = global.requestAnimationFrame;
    dom.window.cancelAnimationFrame = global.cancelAnimationFrame;
    dom.window.Element.prototype.getAnimations = () => [];

    const visibilityOptimizer = await import(`${toModuleUrl('src/modules/renderer/visibilityOptimizer.js')}?t=${Date.now()}`);
    const animationModule = await import(`${toModuleUrl('src/modules/renderer/animation.js')}?t=${Date.now()}`);

    const chatContainer = dom.window.document.getElementById('chatContainer');
    visibilityOptimizer.initializeVisibilityOptimizer(chatContainer);

    t.after(() => {
        visibilityOptimizer.destroyVisibilityOptimizer();
        dom.window.close();
        Object.entries(prev).forEach(([k, v]) => {
            if (v === undefined) delete global[k];
            else global[k] = v;
        });
    });

    const [msg1, msg2] = chatContainer.querySelectorAll('.message-item');
    const content1 = msg1.querySelector('.md-content');
    const content2 = msg2.querySelector('.md-content');

    // 1. Animation shadowDocument isolation + display-only script protection
    animationModule.processAnimationsInContent(content1, visibilityOptimizer);
    animationModule.processAnimationsInContent(content2, visibilityOptimizer);

    assert.equal(content1.querySelector('#shared-target').textContent, 'msg1-after');
    assert.equal(content2.querySelector('#shared-target').textContent, 'msg2-after');
    assert.equal(dom.window.__blockedCodeScript, undefined);

    // 2. CDN remapping includes Pixi v8
    assert.equal(
        animationModule.replaceCdnUrls('https://cdn.jsdelivr.net/npm/pixi.js@8/dist/pixi.min.js'),
        '../../vendor/pixi.min.js',
    );

    // 3. Event-driven pausable rAF: does NOT schedule native rAF while paused, wakes on resume
    visibilityOptimizer.pauseMessageAnimations(msg1);
    assert.equal(msg1.classList.contains('render-paused'), true);
    assert.equal(msg1.classList.contains('vcp-paused'), true);

    const pausableRAF = visibilityOptimizer.createPausableRAF(msg1);
    let rafRuns = 0;
    const beforeLen = rafQueue.length;
    pausableRAF(() => { rafRuns += 1; });
    assert.equal(rafQueue.length, beforeLen, 'Paused rAF must not poll native requestAnimationFrame');
    assert.equal(rafRuns, 0);

    // 4. Pausable timer API defers while paused and fires on resume
    const timerApi = visibilityOptimizer.createPausableTimerAPI(msg1);
    let timerFired = 0;
    timerApi.setTimeout(() => { timerFired += 1; }, 0);
    assert.equal(timerFired, 0);

    visibilityOptimizer.resumeMessageAnimations(msg1);
    assert.equal(timerFired, 1, 'Deferred timer fires immediately on resume');
    while (rafQueue.length > 0) {
        rafQueue.shift()(16);
    }
    assert.equal(rafRuns, 1, 'Paused rAF wakes up once message resumes');
    await new Promise((resolve) => setTimeout(resolve, 10));
});
