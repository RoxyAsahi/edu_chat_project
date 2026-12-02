/**
 * Deterministic zero-eval mathematical expression & equation verifier for UniStudy.
 *
 * Designed as an education-specialized deterministic verification tool so the AI tutor
 * verifies numeric answers, variant problems, and algebraic/geometry/physics steps before
 * giving feedback to the student (eliminating LLM arithmetic hallucinations).
 *
 * Security: strict recursive-descent tokenizer + parser — never calls `eval` or `Function`.
 */

const MAX_EXPR_LENGTH = 512;
const MAX_PARSE_DEPTH = 64;
const MAX_FACTORIAL = 20;

const CONSTANTS = Object.freeze({
    pi: Math.PI,
    e: Math.E,
    tau: Math.PI * 2,
});

function gcdInt(a, b) {
    let x = Math.abs(Math.trunc(a));
    let y = Math.abs(Math.trunc(b));
    if (!Number.isFinite(x) || !Number.isFinite(y)) return NaN;
    while (y !== 0) {
        const t = x % y;
        x = y;
        y = t;
    }
    return x;
}

function lcmInt(a, b) {
    const x = Math.abs(Math.trunc(a));
    const y = Math.abs(Math.trunc(b));
    if (x === 0 || y === 0) return 0;
    return (x / gcdInt(x, y)) * y;
}

function factorial(n) {
    if (!Number.isInteger(n) || n < 0 || n > MAX_FACTORIAL) {
        throw new Error(`阶乘仅支持 0 到 ${MAX_FACTORIAL} 的整数（收到 ${n}）。`);
    }
    let acc = 1;
    for (let i = 2; i <= n; i += 1) acc *= i;
    return acc;
}

const FUNCTIONS = Object.freeze({
    sqrt: { arity: 1, fn: (x) => Math.sqrt(x) },
    cbrt: { arity: 1, fn: (x) => Math.cbrt(x) },
    abs: { arity: 1, fn: (x) => Math.abs(x) },
    sin: { arity: 1, fn: (x) => Math.sin(x) },
    cos: { arity: 1, fn: (x) => Math.cos(x) },
    tan: { arity: 1, fn: (x) => Math.tan(x) },
    asin: { arity: 1, fn: (x) => Math.asin(x) },
    acos: { arity: 1, fn: (x) => Math.acos(x) },
    atan: { arity: 1, fn: (x) => Math.atan(x) },
    ln: { arity: 1, fn: (x) => Math.log(x) },
    log: { arity: [1, 2], fn: (x, base) => (base === undefined ? Math.log10(x) : Math.log(x) / Math.log(base)) },
    log10: { arity: 1, fn: (x) => Math.log10(x) },
    log2: { arity: 1, fn: (x) => Math.log2(x) },
    exp: { arity: 1, fn: (x) => Math.exp(x) },
    floor: { arity: 1, fn: (x) => Math.floor(x) },
    ceil: { arity: 1, fn: (x) => Math.ceil(x) },
    round: { arity: 1, fn: (x) => Math.round(x) },
    deg: { arity: 1, fn: (x) => (x * Math.PI) / 180 },
    rad: { arity: 1, fn: (x) => (x * 180) / Math.PI },
    fact: { arity: 1, fn: (x) => factorial(x) },
    pow: { arity: 2, fn: (a, b) => Math.pow(a, b) },
    min: { arity: [1, 16], fn: (...args) => Math.min(...args) },
    max: { arity: [1, 16], fn: (...args) => Math.max(...args) },
    gcd: { arity: 2, fn: (a, b) => gcdInt(a, b) },
    lcm: { arity: 2, fn: (a, b) => lcmInt(a, b) },
});

function readBraceGroup(str, openIdx) {
    if (str[openIdx] !== '{') return null;
    let depth = 0;
    for (let i = openIdx; i < str.length; i += 1) {
        if (str[i] === '{') depth += 1;
        else if (str[i] === '}') {
            depth -= 1;
            if (depth === 0) {
                return { content: str.slice(openIdx + 1, i), endIdx: i + 1 };
            }
        }
    }
    return null;
}

function expandLatexMath(raw = '') {
    let s = String(raw ?? '')
        .replace(/^\s*\$\$?|\$\$?\s*$/g, '')
        .replace(/\\(?:left|right|big|Big|bigg|Bigg)\b/g, '')
        .replace(/\\(?:times|cdot)\b/g, '*')
        .replace(/\\div\b/g, '/')
        .replace(/\\pi\b/g, ' pi ')
        .replace(/\\tau\b/g, ' tau ')
        .replace(/\\(?:sin|cos|tan|asin|acos|atan|ln|log|exp|abs|floor|ceil)\b/g, (m) => m.slice(1));

    // Iteratively expand `\frac{a}{b}` and `\sqrt[n]{x}` / `\sqrt{x}` up to 12 passes (safe against malformed input).
    for (let pass = 0; pass < 12; pass += 1) {
        let changed = false;

        const fracIdx = s.search(/\\(?:d|t)?frac\b/);
        if (fracIdx !== -1) {
            const afterCmd = s.indexOf('{', fracIdx);
            const g1 = afterCmd !== -1 ? readBraceGroup(s, afterCmd) : null;
            if (g1) {
                let nextIdx = g1.endIdx;
                while (nextIdx < s.length && /\s/.test(s[nextIdx])) nextIdx += 1;
                const g2 = readBraceGroup(s, nextIdx);
                if (g2) {
                    s = `${s.slice(0, fracIdx)}((${g1.content})/(${g2.content}))${s.slice(g2.endIdx)}`;
                    changed = true;
                }
            }
        }

        const sqrtIdx = s.indexOf('\\sqrt');
        if (sqrtIdx !== -1) {
            let cursor = sqrtIdx + 5;
            while (cursor < s.length && /\s/.test(s[cursor])) cursor += 1;
            let rootOrder = null;
            if (s[cursor] === '[') {
                const closeBr = s.indexOf(']', cursor + 1);
                if (closeBr !== -1) {
                    rootOrder = s.slice(cursor + 1, closeBr).trim();
                    cursor = closeBr + 1;
                    while (cursor < s.length && /\s/.test(s[cursor])) cursor += 1;
                }
            }
            const g = readBraceGroup(s, cursor);
            if (g) {
                const replacement = rootOrder
                    ? `pow((${g.content}), 1/(${rootOrder}))`
                    : `sqrt(${g.content})`;
                s = `${s.slice(0, sqrtIdx)}${replacement}${s.slice(g.endIdx)}`;
                changed = true;
            }
        }

        if (!changed) break;
    }

    // Replace remaining exponent braces `^{...}` with `^(...)`
    for (let pass = 0; pass < 12; pass += 1) {
        const idx = s.indexOf('^{');
        if (idx === -1) break;
        const g = readBraceGroup(s, idx + 1);
        if (!g) break;
        s = `${s.slice(0, idx)}^(${g.content})${s.slice(g.endIdx)}`;
    }

    return s;
}

function normalizeMathSource(raw = '') {
    return expandLatexMath(raw)
        .replace(/\u2212|\u2013|\u2014/g, '-')
        .replace(/×|·|⋅/g, '*')
        .replace(/÷/g, '/')
        .replace(/π/g, 'pi')
        .replace(/（/g, '(')
        .replace(/）/g, ')')
        .replace(/，/g, ',')
        .replace(/＝/g, '=')
        .replace(/\*\*/g, '^')
        .trim();
}

function tokenize(source) {
    if (!source) throw new Error('表达式不能为空。');
    if (source.length > MAX_EXPR_LENGTH) {
        throw new Error(`表达式过长（上限 ${MAX_EXPR_LENGTH} 字符）。`);
    }
    const tokens = [];
    let i = 0;
    while (i < source.length) {
        const ch = source[i];
        if (/\s/.test(ch)) {
            i += 1;
            continue;
        }
        if (/[0-9.]/.test(ch)) {
            let start = i;
            let dots = 0;
            while (i < source.length && /[0-9.]/.test(source[i])) {
                if (source[i] === '.') dots += 1;
                i += 1;
            }
            if (dots > 1) throw new Error(`数字格式非法：${source.slice(start, i)}`);
            if (i < source.length && (source[i] === 'e' || source[i] === 'E')) {
                const expPos = i;
                let j = i + 1;
                if (source[j] === '+' || source[j] === '-') j += 1;
                if (j < source.length && /[0-9]/.test(source[j])) {
                    while (j < source.length && /[0-9]/.test(source[j])) j += 1;
                    i = j;
                } else {
                    i = expPos;
                }
            }
            const rawNum = source.slice(start, i);
            const value = Number(rawNum);
            if (!Number.isFinite(value)) throw new Error(`无效数字：${rawNum}`);
            tokens.push({ type: 'num', value });
            continue;
        }
        if (/[a-zA-Z_]/.test(ch)) {
            let start = i;
            while (i < source.length && /[a-zA-Z0-9_]/.test(source[i])) i += 1;
            tokens.push({ type: 'ident', name: source.slice(start, i) });
            continue;
        }
        if ('+-*/^%(),!'.includes(ch)) {
            tokens.push({ type: 'op', value: ch });
            i += 1;
            continue;
        }
        throw new Error(`不支持的字符：${ch}`);
    }
    return tokens;
}

function normalizeVariables(rawVars = {}) {
    const map = new Map();
    if (!rawVars || typeof rawVars !== 'object') return map;
    for (const [key, val] of Object.entries(rawVars)) {
        const cleanKey = String(key || '').trim();
        if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(cleanKey)) continue;
        const num = typeof val === 'number' ? val : Number(val);
        if (Number.isFinite(num)) {
            map.set(cleanKey, num);
        }
    }
    return map;
}

function lookupIdentifier(name, vars) {
    if (vars.has(name)) return vars.get(name);
    const lower = name.toLowerCase();
    if (vars.has(lower)) return vars.get(lower);
    if (Object.prototype.hasOwnProperty.call(CONSTANTS, lower)) return CONSTANTS[lower];
    throw new Error(`未知变量或常量：${name}`);
}

export function evaluateMathExpression(rawExpression, rawVariables = {}) {
    const source = normalizeMathSource(rawExpression);
    const tokens = tokenize(source);
    const vars = normalizeVariables(rawVariables);
    let pos = 0;
    let depth = 0;

    const peek = () => tokens[pos] || null;
    const consume = () => tokens[pos++] || null;

    function withDepth(fn) {
        depth += 1;
        if (depth > MAX_PARSE_DEPTH) {
            throw new Error('表达式嵌套层数过深。');
        }
        try {
            return fn();
        } finally {
            depth -= 1;
        }
    }

    function parseAddSub() {
        return withDepth(() => {
            let left = parseMulDiv();
            while (true) {
                const tok = peek();
                if (tok?.type === 'op' && (tok.value === '+' || tok.value === '-')) {
                    consume();
                    const right = parseMulDiv();
                    left = tok.value === '+' ? left + right : left - right;
                } else {
                    break;
                }
            }
            return left;
        });
    }

    function canStartImplicitMul(tok) {
        if (!tok) return false;
        return tok.type === 'ident' || (tok.type === 'op' && tok.value === '(');
    }

    function parseMulDiv() {
        return withDepth(() => {
            let left = parseUnary();
            while (true) {
                const tok = peek();
                if (tok?.type === 'op' && (tok.value === '*' || tok.value === '/')) {
                    consume();
                    const right = parseUnary();
                    if (tok.value === '/') {
                        if (right === 0) throw new Error('除数不能为 0。');
                        left /= right;
                    } else {
                        left *= right;
                    }
                } else if (canStartImplicitMul(tok)) {
                    const right = parseUnary();
                    left *= right;
                } else {
                    break;
                }
            }
            return left;
        });
    }

    function parseUnary() {
        return withDepth(() => {
            const tok = peek();
            if (tok?.type === 'op' && (tok.value === '+' || tok.value === '-')) {
                consume();
                const val = parseUnary();
                return tok.value === '-' ? -val : val;
            }
            return parsePower();
        });
    }

    function parsePower() {
        return withDepth(() => {
            const base = parsePostfix();
            const tok = peek();
            if (tok?.type === 'op' && tok.value === '^') {
                consume();
                const exp = parseUnary();
                const res = Math.pow(base, exp);
                if (!Number.isFinite(res)) throw new Error('幂运算结果超出有效数值范围。');
                return res;
            }
            return base;
        });
    }

    function parsePostfix() {
        return withDepth(() => {
            let val = parsePrimary();
            while (true) {
                const tok = peek();
                if (tok?.type === 'op' && tok.value === '!') {
                    consume();
                    val = factorial(val);
                } else if (tok?.type === 'op' && tok.value === '%') {
                    consume();
                    val /= 100;
                } else {
                    break;
                }
            }
            return val;
        });
    }

    function parsePrimary() {
        return withDepth(() => {
            const tok = peek();
            if (!tok) throw new Error('表达式不完整。');
            if (tok.type === 'num') {
                consume();
                return tok.value;
            }
            if (tok.type === 'ident') {
                consume();
                const lower = tok.name.toLowerCase();
                if (peek()?.type === 'op' && peek().value === '(' && Object.prototype.hasOwnProperty.call(FUNCTIONS, lower)) {
                    consume(); // '('
                    const args = [];
                    if (!(peek()?.type === 'op' && peek().value === ')')) {
                        while (true) {
                            args.push(parseAddSub());
                            if (peek()?.type === 'op' && peek().value === ',') {
                                consume();
                                continue;
                            }
                            break;
                        }
                    }
                    const close = consume();
                    if (!close || close.type !== 'op' || close.value !== ')') {
                        throw new Error(`函数 ${tok.name} 缺少右括号。`);
                    }
                    const spec = FUNCTIONS[lower];
                    const [minA, maxA] = Array.isArray(spec.arity) ? spec.arity : [spec.arity, spec.arity];
                    if (args.length < minA || args.length > maxA) {
                        throw new Error(`函数 ${tok.name} 参数数量错误（收到 ${args.length} 个）。`);
                    }
                    const out = spec.fn(...args);
                    if (!Number.isFinite(out)) {
                        throw new Error(`函数 ${tok.name} 计算结果无效（可能定义域越界）。`);
                    }
                    return out;
                }
                return lookupIdentifier(tok.name, vars);
            }
            if (tok.type === 'op' && tok.value === '(') {
                consume();
                const inner = parseAddSub();
                const close = consume();
                if (!close || close.type !== 'op' || close.value !== ')') {
                    throw new Error('括号未闭合。');
                }
                return inner;
            }
            throw new Error(`意外的符号：${tok.value || tok.name}`);
        });
    }

    const result = parseAddSub();
    if (pos < tokens.length) {
        const extra = tokens[pos];
        throw new Error(`表达式末尾存在多余符号：${extra.value || extra.name || extra.type}`);
    }
    if (!Number.isFinite(result)) {
        throw new Error('计算结果超出有限实数范围。');
    }
    return result;
}

/**
 * Continued-fraction rational approximation when a floating value represents a clean fraction.
 */
export function toExactFraction(value, maxDenominator = 1000, eps = 1e-10) {
    if (!Number.isFinite(value)) return null;
    if (Math.abs(value - Math.round(value)) <= eps) {
        return null; // Already an integer; no need for fraction form.
    }
    const sign = value < 0 ? -1 : 1;
    let x = Math.abs(value);
    let h1 = 1;
    let h2 = 0;
    let k1 = 0;
    let k2 = 1;
    for (let iter = 0; iter < 24; iter += 1) {
        const a = Math.floor(x);
        const h = a * h1 + h2;
        const k = a * k1 + k2;
        if (k > maxDenominator) break;
        if (Math.abs(Math.abs(value) - h / k) <= eps) {
            return `${sign < 0 ? '-' : ''}${h}/${k}`;
        }
        h2 = h1;
        h1 = h;
        k2 = k1;
        k1 = k;
        const frac = x - a;
        if (frac <= eps) break;
        x = 1 / frac;
    }
    return null;
}

function roundClean(value, digits = 8) {
    if (!Number.isFinite(value)) return value;
    const rounded = Number(value.toFixed(digits));
    return Object.is(rounded, -0) ? 0 : rounded;
}

function numbersMatch(actual, expected, tolerance = 1e-6) {
    const tol = Math.max(1e-12, Number(tolerance) || 1e-6);
    const diff = Math.abs(actual - expected);
    const scale = Math.max(1, Math.abs(actual), Math.abs(expected));
    return {
        matched: diff <= tol * scale,
        difference: roundClean(diff, 10),
    };
}

/**
 * Verify a mathematical expression, numeric answer against expected, or an `LHS = RHS` equation.
 */
export function verifyMath({
    expression = '',
    expected = undefined,
    variables = {},
    tolerance = 1e-6,
} = {}) {
    const normalized = normalizeMathSource(expression);
    if (!normalized) {
        return {
            ok: false,
            verified: false,
            mode: 'error',
            error: '请提供需要验算的数学表达式或等式。',
        };
    }

    try {
        // Mode 1: Equation check (contains `=` or `==`)
        if (normalized.includes('=')) {
            const parts = normalized.split(/==?/).map((p) => p.trim()).filter(Boolean);
            if (parts.length !== 2) {
                return {
                    ok: false,
                    verified: false,
                    mode: 'equation',
                    error: '等式验算仅支持包含单个等号的左右两边（例如 2*(3+4) = 14）。',
                };
            }
            const lhs = evaluateMathExpression(parts[0], variables);
            const rhs = evaluateMathExpression(parts[1], variables);
            const cmp = numbersMatch(lhs, rhs, tolerance);
            return {
                ok: true,
                mode: 'equation',
                verified: cmp.matched,
                lhs: roundClean(lhs),
                rhs: roundClean(rhs),
                lhsFraction: toExactFraction(lhs),
                rhsFraction: toExactFraction(rhs),
                difference: cmp.difference,
                summary: cmp.matched
                    ? `等式成立：左边 = ${roundClean(lhs)}，右边 = ${roundClean(rhs)}。`
                    : `等式不成立：左边 = ${roundClean(lhs)}，右边 = ${roundClean(rhs)}（差值 ${cmp.difference}）。`,
            };
        }

        // Mode 2: Evaluate expression (and optionally check against `expected`)
        const actual = evaluateMathExpression(normalized, variables);
        const actualClean = roundClean(actual);
        const fraction = toExactFraction(actual);

        if (expected !== undefined && expected !== null && String(expected).trim() !== '') {
            const expectedNum = typeof expected === 'number'
                ? expected
                : evaluateMathExpression(String(expected), variables);
            const expectedClean = roundClean(expectedNum);
            const cmp = numbersMatch(actual, expectedNum, tolerance);
            return {
                ok: true,
                mode: 'verify',
                verified: cmp.matched,
                value: actualClean,
                fraction,
                expected: expectedClean,
                difference: cmp.difference,
                summary: cmp.matched
                    ? `验算通过：${normalized} = ${actualClean}${fraction ? `（即 ${fraction}）` : ''}，与目标答案 ${expectedClean} 一致。`
                    : `验算不一致：${normalized} = ${actualClean}${fraction ? `（即 ${fraction}）` : ''}，目标答案是 ${expectedClean}（差值 ${cmp.difference}）。`,
            };
        }

        return {
            ok: true,
            mode: 'evaluate',
            verified: true,
            value: actualClean,
            fraction,
            summary: `计算结果：${normalized} = ${actualClean}${fraction ? `（约等于分数 ${fraction}）` : ''}。`,
        };
    } catch (error) {
        return {
            ok: false,
            verified: false,
            mode: 'error',
            error: error?.message || String(error),
        };
    }
}
