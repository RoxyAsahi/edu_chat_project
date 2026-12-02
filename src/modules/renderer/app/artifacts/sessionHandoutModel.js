/**
 * Pure logic for ZCode-inspired Structured Study Session Handout Export.
 * Converts the active learning conversation into a clean, print-ready Markdown
 * and zero-script CSP A4 HTML handout (filtering plumbing noise, keeping Q&A,
 * active goal, verified calculations, and cited study materials).
 */

function escapeHtml(text = '') {
    return String(text ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function cleanMessageBody(raw = '') {
    return String(raw || '')
        .replace(/<<<\[TOOL_REQUEST\]>>>[\s\S]*?<<<\[END_TOOL_REQUEST\]>>>/g, '')
        .replace(/```quest-card\s*[\s\S]*?```/g, (block) => {
            const promptMatch = block.match(/"prompt"\s*:\s*"([^"]+)"/);
            return promptMatch ? `> **[随堂练习题]** ${promptMatch[1]}` : '> **[随堂练习题卡]**';
        })
        .trim();
}

function renderSimpleMarkdownToSafeHtml(md = '') {
    const lines = String(md || '').split(/\r?\n/);
    const out = [];
    let inList = false;
    let inCode = false;
    let codeBuf = [];

    const flushList = () => {
        if (inList) {
            out.push('</ul>');
            inList = false;
        }
    };

    const formatInline = (line) => escapeHtml(line)
        .replace(/`([^`]+)`/g, '<code>$1</code>')
        .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');

    for (const line of lines) {
        if (line.trim().startsWith('```')) {
            if (inCode) {
                out.push(`<pre class="handout-code"><code>${escapeHtml(codeBuf.join('\n'))}</code></pre>`);
                codeBuf = [];
                inCode = false;
            } else {
                flushList();
                inCode = true;
            }
            continue;
        }
        if (inCode) {
            codeBuf.push(line);
            continue;
        }
        const trimmed = line.trim();
        if (!trimmed) {
            flushList();
            continue;
        }
        const heading = trimmed.match(/^(#{1,3})\s+(.+)$/);
        if (heading) {
            flushList();
            const level = Math.min(4, heading[1].length + 1);
            out.push(`<h${level}>${formatInline(heading[2])}</h${level}>`);
            continue;
        }
        if (/^[-*•]\s+/.test(trimmed)) {
            if (!inList) {
                out.push('<ul>');
                inList = true;
            }
            out.push(`<li>${formatInline(trimmed.replace(/^[-*•]\s+/, ''))}</li>`);
            continue;
        }
        if (trimmed.startsWith('>')) {
            flushList();
            out.push(`<blockquote>${formatInline(trimmed.replace(/^>\s?/, ''))}</blockquote>`);
            continue;
        }
        flushList();
        out.push(`<p>${formatInline(trimmed)}</p>`);
    }
    flushList();
    if (inCode && codeBuf.length > 0) {
        out.push(`<pre class="handout-code"><code>${escapeHtml(codeBuf.join('\n'))}</code></pre>`);
    }
    return out.join('\n');
}

export function buildSessionHandout({
    agentName = '学科辅导',
    topicTitle = '学习复盘讲义',
    messages = [],
    goal = null,
    now = new Date(),
} = {}) {
    const dateStamp = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const list = Array.isArray(messages) ? messages : [];
    const turns = [];
    const citedDocs = new Map();
    const verifiedTools = [];

    let current = null;
    for (const msg of list) {
        if (!msg || typeof msg !== 'object') continue;
        const role = String(msg.role || '').toLowerCase();
        const rawText = typeof msg.content === 'string'
            ? msg.content
            : (Array.isArray(msg.content) ? msg.content.map((p) => p?.text || '').join('\n') : '');
        const cleaned = cleanMessageBody(rawText);

        if (role === 'user') {
            if (!cleaned) continue;
            current = {
                index: turns.length + 1,
                question: cleaned,
                answer: '',
                highlights: [],
            };
            turns.push(current);
        } else if (role === 'assistant') {
            if (!cleaned) continue;
            if (!current) {
                current = {
                    index: turns.length + 1,
                    question: '开场引导',
                    answer: '',
                    highlights: [],
                };
                turns.push(current);
            }
            current.answer = current.answer ? `${current.answer}\n\n${cleaned}` : cleaned;
            for (const ref of Array.isArray(msg.knowledgeBaseRefs) ? msg.knowledgeBaseRefs : []) {
                const docName = String(ref?.documentName || ref?.name || '').trim();
                if (docName) {
                    citedDocs.set(docName, (citedDocs.get(docName) || 0) + 1);
                }
            }
            for (const evt of Array.isArray(msg.dshToolEvents) ? msg.dshToolEvents : []) {
                if (evt?.name === 'unistudy_math_verify' && evt.summary) {
                    verifiedTools.push(String(evt.summary).slice(0, 120));
                    current.highlights.push(`已验算：${String(evt.summary).split('\n')[0].slice(0, 80)}`);
                } else if (evt?.name === 'skill' && evt.argsSummary) {
                    current.highlights.push(`启用学科讲法：${evt.argsSummary}`);
                }
            }
        }
    }

    const mdLines = [
        `# ${topicTitle}`,
        '',
        `- **学科空间**：${agentName}`,
        `- **整理日期**：${dateStamp}`,
        `- **有效问答轮次**：${turns.length} 轮`,
    ];
    if (goal?.objective) {
        mdLines.push(`- **本次学习目标**：${goal.objective}`);
    }
    if (citedDocs.size > 0) {
        mdLines.push(`- **参考资料**：${Array.from(citedDocs.keys()).join('、')}`);
    }
    mdLines.push('', '---', '');

    for (const turn of turns) {
        mdLines.push(`## 第 ${turn.index} 轮`);
        mdLines.push('', `> **提问**：${turn.question.replace(/\n/g, '\n> ')}`, '');
        if (turn.highlights.length > 0) {
            mdLines.push(`*${turn.highlights.join(' · ')}*`, '');
        }
        mdLines.push(turn.answer || '（暂无回复）', '', '---', '');
    }

    if (citedDocs.size > 0) {
        mdLines.push('## 引用资料清单', '');
        for (const [docName, count] of citedDocs.entries()) {
            mdLines.push(`- ${docName}（引用 ${count} 次）`);
        }
        mdLines.push('');
    }

    const markdown = mdLines.join('\n');

    const turnsHtml = turns.map((turn) => `
        <section class="handout-turn">
            <div class="handout-turn__num">第 ${turn.index} 轮</div>
            <div class="handout-q"><strong>提问：</strong>${escapeHtml(turn.question).replace(/\n/g, '<br/>')}</div>
            ${turn.highlights.length > 0 ? `<div class="handout-badges">${turn.highlights.map((h) => `<span>${escapeHtml(h)}</span>`).join('')}</div>` : ''}
            <div class="handout-a">${renderSimpleMarkdownToSafeHtml(turn.answer)}</div>
        </section>
    `).join('\n');

    const html = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8" />
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline';" />
<title>${escapeHtml(topicTitle)}</title>
<style>
  * { box-sizing: border-box; }
  body {
    margin: 0;
    padding: 28px 34px;
    font-family: "Microsoft YaHei", "PingFang SC", "Segoe UI", system-ui, sans-serif;
    color: #1c1f23;
    background: #ffffff;
    font-size: 13px;
    line-height: 1.7;
  }
  .handout-head {
    border-bottom: 1.5px solid #e2e8f0;
    padding-bottom: 14px;
    margin-bottom: 20px;
  }
  .handout-head h1 {
    margin: 0 0 8px;
    font-size: 20px;
    font-weight: 700;
    color: #0f172a;
  }
  .handout-meta {
    display: flex;
    flex-wrap: wrap;
    gap: 10px 18px;
    font-size: 12px;
    color: #475569;
  }
  .handout-goal {
    margin-top: 10px;
    padding: 8px 12px;
    border-radius: 8px;
    background: #eff6ff;
    border: 1px solid #bfdbfe;
    color: #1e3a8a;
    font-size: 12.5px;
  }
  .handout-turn {
    margin-bottom: 18px;
    padding: 14px 16px;
    border: 1px solid #e2e8f0;
    border-radius: 10px;
    page-break-inside: avoid;
  }
  .handout-turn__num {
    font-size: 11px;
    font-weight: 700;
    color: #3964fe;
    margin-bottom: 6px;
  }
  .handout-q {
    padding: 8px 10px;
    border-radius: 8px;
    background: #f8fafc;
    margin-bottom: 10px;
    color: #0f172a;
  }
  .handout-badges {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin-bottom: 8px;
  }
  .handout-badges span {
    font-size: 11px;
    padding: 2px 8px;
    border-radius: 999px;
    background: #ecfdf5;
    color: #065f46;
    border: 1px solid #a7f3d0;
  }
  .handout-a p { margin: 0 0 8px; }
  .handout-a ul { margin: 0 0 8px; padding-left: 20px; }
  .handout-a blockquote {
    margin: 8px 0;
    padding: 6px 10px;
    border-left: 3px solid #3964fe;
    background: #f8fafc;
    color: #334155;
  }
  .handout-code {
    padding: 8px 10px;
    border-radius: 6px;
    background: #f1f5f9;
    font-family: Consolas, ui-monospace, monospace;
    font-size: 11.5px;
    overflow-x: auto;
  }
  code {
    background: #f1f5f9;
    padding: 1px 4px;
    border-radius: 4px;
    font-family: Consolas, ui-monospace, monospace;
    font-size: 12px;
  }
  .handout-footer {
    margin-top: 20px;
    padding-top: 10px;
    border-top: 1px solid #e2e8f0;
    font-size: 11px;
    color: #64748b;
    display: flex;
    justify-content: space-between;
  }
</style>
</head>
<body>
  <header class="handout-head">
    <h1>${escapeHtml(topicTitle)}</h1>
    <div class="handout-meta">
      <span>学科：${escapeHtml(agentName)}</span>
      <span>整理日期：${escapeHtml(dateStamp)}</span>
      <span>共 ${turns.length} 轮学习问答</span>
      ${citedDocs.size > 0 ? `<span>参考资料：${escapeHtml(Array.from(citedDocs.keys()).join('、'))}</span>` : ''}
    </div>
    ${goal?.objective ? `<div class="handout-goal"><strong>学习目标：</strong>${escapeHtml(goal.objective)}</div>` : ''}
  </header>
  <main>
    ${turnsHtml || '<p>本话题暂无可整理的问答内容。</p>'}
  </main>
  <footer class="handout-footer">
    <span>由 UniStudy 学习终端整理生成</span>
    <span>${escapeHtml(dateStamp)}</span>
  </footer>
</body>
</html>`;

    const safeTopic = String(topicTitle || '复盘讲义')
        .replace(/[<>:"/\\|?*\u0000-\u001f]+/g, '_')
        .slice(0, 40) || '复盘讲义';

    return {
        markdown,
        html,
        suggestedName: `UniStudy-${safeTopic}-${dateStamp}`,
        turnCount: turns.length,
        citationCount: citedDocs.size,
        verifiedCount: verifiedTools.length,
    };
}
