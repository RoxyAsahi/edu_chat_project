// Strip Markdown, HTML, thought-chain blocks, emotion tags, and VCP/DailyNote protocol blocks
// into concise, readable plain text for the DeskPet floating speech bubble (ported from VCPChat).

const LATEX_SYMBOLS = [
    [/\\ge(?:q)?\b/g, '≥'],
    [/\\le(?:q)?\b/g, '≤'],
    [/\\neq?\b/g, '≠'],
    [/\\approx\b/g, '≈'],
    [/\\times\b/g, '×'],
    [/\\cdot\b/g, '·'],
    [/\\pm\b/g, '±'],
    [/\\infty\b/g, '∞'],
    [/\\to\b|\\rightarrow\b/g, '→'],
    [/\\Rightarrow\b/g, '⇒'],
    [/\\lambda\b/g, 'λ'],
    [/\\mu\b/g, 'μ'],
    [/\\sigma\b/g, 'σ'],
    [/\\pi\b/g, 'π'],
    [/\\alpha\b/g, 'α'],
    [/\\beta\b/g, 'β'],
    [/\\theta\b/g, 'θ'],
    [/\\Delta\b/g, 'Δ'],
    [/\\sum\b/g, '∑'],
    [/\\int\b/g, '∫'],
];

function prettifyInlineLatex(text) {
    return text.replace(/\$\$([\s\S]*?)\$\$|\$([^$\n]+)\$/g, (_full, blockExpr, inlineExpr) => {
        let expr = String(blockExpr ?? inlineExpr ?? '').trim();
        expr = expr.replace(/\\text\{([^}]*)\}/g, '$1');
        expr = expr.replace(/\\frac\{([^}]*)\}\{([^}]*)\}/g, '($1)/($2)');
        for (const [re, sym] of LATEX_SYMBOLS) {
            expr = expr.replace(re, sym);
        }
        return expr.replace(/[{}]/g, '').replace(/\s+/g, ' ').trim();
    });
}

export function toBubbleText(markdown = '') {
    const cleaned = String(markdown || '')
        .replace(/<!--\s*emo:[^>]*-->/gi, '')
        .replace(/<think\b[^>]*>[\s\S]*?<\/think>/gi, '')
        .replace(/<think\b[^>]*>[\s\S]*$/gi, '')
        .replace(/<<<\[(?:TOOL_REQUEST|DAILY_NOTE|END_DAILY_NOTE|END_TOOL_REQUEST)\][\s\S]*?>>>/gi, '')
        .replace(/```[\w-]*\n[\s\S]*?```/g, '[代码]')
        .replace(/```[\w-]*\n[\s\S]*$/g, '[代码]')
        .replace(/<img\b[^>]*>/gi, '[图片]')
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<\/?[a-z][\w-]*(?:\s[^<>]*)?>/gi, '')
        .replace(/!\[[^\]\n]*\]\([^)\n]*\)/g, '[图片]')
        .replace(/\[([^\]\n]+)\]\([^)\n]*\)/g, '$1')
        .replace(/^[ \t]{0,3}#{1,6}[ \t]+/gm, '')
        .replace(/^[ \t]{0,3}>[ \t]?/gm, '')
        .replace(/^[ \t]{0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/gm, '')
        .replace(/^([ \t]*)[-*+][ \t]+/gm, '$1• ')
        .replace(/(\*\*|__)(?=\S)([^\n]*?\S)\1/g, '$2')
        .replace(/~~(?=\S)([^\n]*?\S)~~/g, '$2')
        .replace(/(^|[^\w*])\*(?=\S)([^*\n]*?\S)\*(?![\w*])/g, '$1$2')
        .replace(/`([^`\n]+)`/g, '$1')
        .replace(/&nbsp;/g, ' ')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&amp;/g, '&')
        .replace(/[ \t]+\n/g, '\n')
        .replace(/\n{2,}/g, '\n')
        .trim();
    return prettifyInlineLatex(cleaned);
}
