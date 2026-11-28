'use strict';

const test = require('node:test');
const assert = require('assert/strict');
const {
    REPO_ROOT,
    loadRegistry,
    checkTopLevelDocs,
    checkModuleDocsStructure,
    checkSourceCoverage,
    checkDocReferences,
    checkDependencyBoundaries,
    checkMainTestsRegistration,
} = require('../scripts/verify-governance');

test('top-level AI governance entrypoints (AGENTS.md, CLAUDE.md, DOCUMENTATION_INDEX.md) are complete and linked', () => {
    const registry = loadRegistry(REPO_ROOT);
    const errors = checkTopLevelDocs(REPO_ROOT, registry);
    assert.deepEqual(errors, []);
});

test('every registered module has an AGENTS.md with required sections and valid entrypoints/tests', () => {
    const registry = loadRegistry(REPO_ROOT);
    const errors = checkModuleDocsStructure(REPO_ROOT, registry);
    assert.deepEqual(errors, []);
});

test('100% of src/ and scripts/ code files are owned and documented in their module AGENTS.md', () => {
    const registry = loadRegistry(REPO_ROOT);
    const { errors, totalSourceFiles, coveredSourceFiles } = checkSourceCoverage(REPO_ROOT, registry);
    assert.deepEqual(errors, []);
    assert.ok(totalSourceFiles > 150, `Expected >150 source files, got ${totalSourceFiles}`);
    assert.equal(coveredSourceFiles, totalSourceFiles);
});

test('all markdown links and backticked file paths across governance docs resolve to existing files', () => {
    const registry = loadRegistry(REPO_ROOT);
    const errors = checkDocReferences(REPO_ROOT, registry);
    assert.deepEqual(errors, []);
});

test('process and domain dependency boundaries hold across renderer, preloads, and pure-Node main domains', () => {
    const registry = loadRegistry(REPO_ROOT);
    const errors = checkDependencyBoundaries(REPO_ROOT, registry);
    assert.deepEqual(errors, []);
});

test('all non-renderer main test files under tests/ are explicitly registered in package.json test:main', () => {
    const { errors, registeredMainTests } = checkMainTestsRegistration(REPO_ROOT);
    assert.deepEqual(errors, []);
    assert.ok(registeredMainTests >= 35, `Expected >=35 main test files, got ${registeredMainTests}`);
});
