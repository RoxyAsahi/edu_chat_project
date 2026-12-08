const test = require('node:test');
const assert = require('assert/strict');

const {
    TEXTBOOK_EDITIONS,
    normalizeTextbookEdition,
    resolveEffectiveTextbookEdition,
    buildCurriculumPromptConstraint,
} = require('../src/modules/main/utils/curriculumCatalog');
const { buildPromptVariableMap } = require('../src/modules/main/utils/promptVariableResolver');
const { validateSettings } = require('../src/modules/main/utils/settingsSchema');

test('curriculumCatalog normalizes and auto-detects Shanghai 5-4 and National PEP textbook editions', () => {
    assert.ok(TEXTBOOK_EDITIONS.length >= 6);
    assert.equal(normalizeTextbookEdition('shanghai-54'), 'shanghai-54');
    assert.equal(normalizeTextbookEdition('沪教版'), 'shanghai-54');
    assert.equal(normalizeTextbookEdition('人教版'), 'national-pep');
    assert.equal(normalizeTextbookEdition('unknown'), 'auto');

    const shAuto = resolveEffectiveTextbookEdition({ textbookEdition: 'auto', city: '上海黄浦区', grade: '六年级' });
    assert.equal(shAuto.id, 'shanghai-54');

    const bjAuto = resolveEffectiveTextbookEdition({ textbookEdition: 'auto', city: '北京市海淀区', grade: '初二' });
    assert.equal(bjAuto.id, 'bnu');

    const defaultAuto = resolveEffectiveTextbookEdition({ textbookEdition: 'auto', city: '', grade: '' });
    assert.equal(defaultAuto.id, 'national-pep');
});

test('buildCurriculumPromptConstraint emits grounded syllabus guardrails only when profile is configured', () => {
    assert.equal(buildCurriculumPromptConstraint({ textbookEdition: 'auto', city: '', grade: '' }), '');

    const shPrompt = buildCurriculumPromptConstraint({
        textbookEdition: 'shanghai-54',
        city: '上海',
        grade: '六年级',
        subjectName: '沪教版数学',
    });
    assert.match(shPrompt, /课标与教材同步约束/);
    assert.match(shPrompt, /上海五四制/);
    assert.match(shPrompt, /严禁用超纲高年级定理直接代答/);
    assert.match(shPrompt, /六年级/);

    // Prompt variable resolver exposes TextbookEdition and CurriculumGuide
    const vars = buildPromptVariableMap({
        settings: {
            studyProfile: {
                city: '上海',
                grade: '六年级',
                textbookEdition: 'shanghai-54',
            },
        },
        context: { agentName: '数学' },
    });
    assert.match(vars.TextbookEdition?.value || '', /上海五四制/);
    assert.match(vars.CurriculumGuide?.value || '', /课标与教材同步约束/);

    // settingsSchema preserves and normalizes textbookEdition
    const { validated } = validateSettings({
        studyProfile: {
            city: '上海',
            grade: '六年级',
            textbookEdition: '沪教版',
        },
    });
    assert.equal(validated.studyProfile.textbookEdition, 'shanghai-54');
});
