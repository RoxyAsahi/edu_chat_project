const test = require('node:test');
const assert = require('assert/strict');

test('mathVerifier evaluates expressions, variables, fractions, and Unicode operators without eval', async () => {
    const { evaluateMathExpression, toExactFraction, verifyMath } = await import('../src/modules/main/dsh/mathVerifier.mjs');

    assert.equal(evaluateMathExpression('2 + 3 × 4 − 6 ÷ 2'), 11);
    assert.equal(evaluateMathExpression('2^3^2'), 512);
    assert.equal(evaluateMathExpression('5! + 20% * 50'), 130);
    assert.equal(toExactFraction(1 / 3), '1/3');
    assert.equal(toExactFraction(3), null);

    // Cone volume with implicit multiplication & variable substitution
    const cone = verifyMath({
        expression: '(1/3) * pi * r^2 * h',
        variables: { r: 3, h: 5 },
        expected: '15pi',
    });
    assert.equal(cone.ok, true);
    assert.equal(cone.verified, true);
    assert.equal(cone.mode, 'verify');

    // Catches common diameter-as-radius mistake deterministically
    const diameterTrap = verifyMath({
        expression: '(1/3) * pi * (d/2)^2 * h',
        variables: { d: 6, h: 5 },
        expected: '60pi',
    });
    assert.equal(diameterTrap.ok, true);
    assert.equal(diameterTrap.verified, false);
    assert.match(diameterTrap.summary, /验算不一致/);

    // Equation verification mode
    const eqOk = verifyMath({ expression: 'sqrt(9^2 + 12^2) = 15' });
    assert.equal(eqOk.ok, true);
    assert.equal(eqOk.verified, true);
    assert.equal(eqOk.mode, 'equation');

    const eqBad = verifyMath({ expression: 'sin(deg(30)) = 0.6' });
    assert.equal(eqBad.ok, true);
    assert.equal(eqBad.verified, false);

    // Rejects injection attempts & division by zero safely
    const divZero = verifyMath({ expression: '1 / (2 - 2)' });
    assert.equal(divZero.ok, false);
    assert.match(divZero.error, /除数不能为 0/);

    const injection = verifyMath({ expression: 'process.exit(1)' });
    assert.equal(injection.ok, false);

    // LaTeX syntax frequently emitted by LLM tutors works safely without eval
    const latexCone = verifyMath({
        expression: '$\\frac{1}{3} \\pi \\times 5^{2} \\cdot 6$',
        expected: '50pi',
    });
    assert.equal(latexCone.ok, true);
    assert.equal(latexCone.verified, true);

    const latexSqrt = verifyMath({
        expression: '\\sqrt{9^{2} + 12^{2}} = \\left(3 \\times 5\\right)',
    });
    assert.equal(latexSqrt.ok, true);
    assert.equal(latexSqrt.verified, true);

    const latexCubeRoot = verifyMath({ expression: '\\sqrt[3]{27}', expected: 3 });
    assert.equal(latexCubeRoot.ok, true);
    assert.equal(latexCubeRoot.verified, true);
});
