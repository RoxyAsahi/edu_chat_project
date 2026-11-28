'use strict';

const fs = require('fs');
const path = require('path');

const REPO_ROOT = path.resolve(__dirname, '..');
const REGISTRY_PATH = path.join(REPO_ROOT, 'docs', 'module-registry.json');
const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', '.tmp', 'assets', 'fixtures', 'seed', 'vendor']);

function toPosix(filePath) {
    return String(filePath || '').replace(/\\/g, '/');
}

function loadRegistry(repoRoot = REPO_ROOT) {
    const registryFile = path.join(repoRoot, 'docs', 'module-registry.json');
    return JSON.parse(fs.readFileSync(registryFile, 'utf8'));
}

function walkCodeFiles(dirPath, repoRoot, out = []) {
    if (!fs.existsSync(dirPath)) {
        return out;
    }
    const entries = fs.readdirSync(dirPath, { withFileTypes: true })
        .sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
        if (SKIP_DIRS.has(entry.name)) {
            continue;
        }
        const full = path.join(dirPath, entry.name);
        if (entry.isDirectory()) {
            walkCodeFiles(full, repoRoot, out);
        } else if (/\.(js|mjs)$/i.test(entry.name)) {
            out.push(toPosix(path.relative(repoRoot, full)));
        }
    }
    return out;
}

function stripJsComments(source) {
    return String(source || '')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/^\s*\/\/.*$/gm, '');
}

function findOwningModule(relFile, modules) {
    let bestModule = null;
    let bestPrefixLen = -1;
    for (const mod of modules) {
        const dirs = Array.isArray(mod.ownsDirs) ? mod.ownsDirs : [];
        for (const dir of dirs) {
            const norm = toPosix(dir).replace(/\/+$/, '');
            if (relFile === norm || relFile.startsWith(`${norm}/`)) {
                if (norm.length > bestPrefixLen) {
                    bestPrefixLen = norm.length;
                    bestModule = mod;
                }
            }
        }
    }
    return bestModule;
}

function checkTopLevelDocs(repoRoot, registry) {
    const errors = [];
    const requiredFiles = [
        registry.rootDoc,
        ...(registry.compatEntrypoints || []),
        registry.indexDoc,
        'docs/module-registry.json',
    ];
    for (const rel of requiredFiles) {
        const full = path.join(repoRoot, rel);
        if (!fs.existsSync(full)) {
            errors.push(`Missing top-level governance file: ${rel}`);
        }
    }
    if (errors.length > 0) {
        return errors;
    }

    const rootDocText = fs.readFileSync(path.join(repoRoot, registry.rootDoc), 'utf8');
    const indexDocText = fs.readFileSync(path.join(repoRoot, registry.indexDoc), 'utf8');

    for (const compat of registry.compatEntrypoints || []) {
        const compatText = fs.readFileSync(path.join(repoRoot, compat), 'utf8');
        if (!compatText.includes(registry.rootDoc)) {
            errors.push(`${compat} must point to ${registry.rootDoc}`);
        }
    }

    for (const mod of registry.modules || []) {
        if (!rootDocText.includes(mod.doc)) {
            errors.push(`${registry.rootDoc} is missing link/reference to module doc: ${mod.doc}`);
        }
        if (!indexDocText.includes(mod.doc)) {
            errors.push(`${registry.indexDoc} is missing link/reference to module doc: ${mod.doc}`);
        }
    }

    return errors;
}

function checkModuleDocsStructure(repoRoot, registry) {
    const errors = [];
    const requiredSections = registry.requiredModuleSections || [];
    for (const mod of registry.modules || []) {
        const full = path.join(repoRoot, mod.doc);
        if (!fs.existsSync(full)) {
            errors.push(`Missing module doc for ${mod.id}: ${mod.doc}`);
            continue;
        }
        const text = fs.readFileSync(full, 'utf8');
        for (const section of requiredSections) {
            if (!text.includes(section)) {
                errors.push(`Module doc ${mod.doc} is missing required section "${section}"`);
            }
        }
        for (const entry of mod.entrypoints || []) {
            if (!fs.existsSync(path.join(repoRoot, entry))) {
                errors.push(`Registry entrypoint for ${mod.id} does not exist on disk: ${entry}`);
            }
        }
        for (const testRel of mod.tests || []) {
            if (!fs.existsSync(path.join(repoRoot, testRel))) {
                errors.push(`Registry test for ${mod.id} does not exist on disk: ${testRel}`);
            }
        }
    }
    return errors;
}

function checkSourceCoverage(repoRoot, registry) {
    const errors = [];
    const excluded = new Set((registry.excludedGeneratedFiles || []).map(toPosix));
    const docTextCache = new Map();

    const getDocText = (docRel) => {
        if (!docTextCache.has(docRel)) {
            const full = path.join(repoRoot, docRel);
            docTextCache.set(docRel, fs.existsSync(full) ? fs.readFileSync(full, 'utf8') : '');
        }
        return docTextCache.get(docRel);
    };

    const allSourceFiles = [
        ...walkCodeFiles(path.join(repoRoot, 'src'), repoRoot),
        ...walkCodeFiles(path.join(repoRoot, 'scripts'), repoRoot),
    ].filter((rel) => !excluded.has(rel));

    let coveredCount = 0;
    for (const rel of allSourceFiles) {
        const owner = findOwningModule(rel, registry.modules || []);
        if (!owner) {
            errors.push(`Unowned source file (add module or ownsDirs in docs/module-registry.json): ${rel}`);
            continue;
        }
        const docText = getDocText(owner.doc);
        if (!docText.includes(rel)) {
            errors.push(`Undocumented source file "${rel}" — register it in ${owner.doc}`);
            continue;
        }
        coveredCount++;
    }

    return {
        errors,
        totalSourceFiles: allSourceFiles.length,
        coveredSourceFiles: coveredCount,
    };
}

function checkDocReferences(repoRoot, registry) {
    const errors = [];
    const retiredAllowlist = new Set((registry.retiredReferenceAllowlist || []).map(toPosix));
    const docsToCheck = [
        registry.rootDoc,
        ...(registry.compatEntrypoints || []),
        registry.indexDoc,
        ...(registry.modules || []).map((mod) => mod.doc),
    ];

    const backtickPathRe = /`((?:src|scripts|tests|docs)\/[A-Za-z0-9_./-]+\.(?:js|mjs|json|md|html|css))`/g;
    const mdLinkRe = /\[[^\]]+\]\((\.\.?\/[^)#\s]+(?:#[^)\s]*)?)\)/g;

    for (const docRel of docsToCheck) {
        const fullDocPath = path.join(repoRoot, docRel);
        if (!fs.existsSync(fullDocPath)) {
            continue;
        }
        const docDir = path.dirname(fullDocPath);
        const text = fs.readFileSync(fullDocPath, 'utf8');

        for (const match of text.matchAll(mdLinkRe)) {
            const rawTarget = match[1].split('#')[0];
            if (!rawTarget || rawTarget.includes('*') || rawTarget.includes('<')) {
                continue;
            }
            const resolved = path.resolve(docDir, rawTarget);
            const relFromRoot = toPosix(path.relative(repoRoot, resolved));
            if (retiredAllowlist.has(relFromRoot)) {
                continue;
            }
            if (!fs.existsSync(resolved)) {
                errors.push(`Broken markdown link in ${docRel}: ${rawTarget} -> ${relFromRoot}`);
            }
        }

        for (const match of text.matchAll(backtickPathRe)) {
            const relTarget = toPosix(match[1]);
            if (relTarget.includes('*') || relTarget.includes('<') || retiredAllowlist.has(relTarget)) {
                continue;
            }
            if (!fs.existsSync(path.join(repoRoot, relTarget))) {
                errors.push(`Stale code path reference in ${docRel}: \`${relTarget}\``);
            }
        }
    }

    return errors;
}

function checkDependencyBoundaries(repoRoot, registry) {
    const errors = [];
    const excluded = new Set((registry.excludedGeneratedFiles || []).map(toPosix));

    for (const rule of registry.boundaryRules || []) {
        const regex = new RegExp(rule.forbiddenImportPattern, 'g');
        for (const dirRel of rule.includeDirs || []) {
            const files = walkCodeFiles(path.join(repoRoot, dirRel), repoRoot)
                .filter((rel) => !excluded.has(rel));
            for (const rel of files) {
                const raw = fs.readFileSync(path.join(repoRoot, rel), 'utf8');
                const stripped = stripJsComments(raw);
                const matches = stripped.match(regex);
                if (matches && matches.length > 0) {
                    errors.push(
                        `Boundary violation [${rule.id}] in ${rel}: forbidden import(s) ${[...new Set(matches)].join(', ')}`,
                    );
                }
            }
        }
    }

    return errors;
}

function checkMainTestsRegistration(repoRoot) {
    const errors = [];
    const pkgPath = path.join(repoRoot, 'package.json');
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
    const testMainScript = String(pkg?.scripts?.['test:main'] || '');

    const testsDir = path.join(repoRoot, 'tests');
    const entries = fs.readdirSync(testsDir, { withFileTypes: true })
        .filter((e) => e.isFile() && e.name.endsWith('.test.js') && !e.name.startsWith('renderer-'))
        .map((e) => `tests/${e.name}`)
        .sort();

    for (const testRel of entries) {
        if (!testMainScript.includes(testRel)) {
            errors.push(`Main test file "${testRel}" is not registered in package.json scripts["test:main"]`);
        }
    }

    return {
        errors,
        registeredMainTests: entries.length,
    };
}

function verifyGovernance(repoRoot = REPO_ROOT) {
    const registry = loadRegistry(repoRoot);
    const topLevelErrors = checkTopLevelDocs(repoRoot, registry);
    const structureErrors = checkModuleDocsStructure(repoRoot, registry);
    const coverage = checkSourceCoverage(repoRoot, registry);
    const referenceErrors = checkDocReferences(repoRoot, registry);
    const boundaryErrors = checkDependencyBoundaries(repoRoot, registry);
    const mainTestRegistration = checkMainTestsRegistration(repoRoot);

    const allErrors = [
        ...topLevelErrors,
        ...structureErrors,
        ...coverage.errors,
        ...referenceErrors,
        ...boundaryErrors,
        ...mainTestRegistration.errors,
    ];

    return {
        ok: allErrors.length === 0,
        errors: allErrors,
        sections: {
            topLevelErrors,
            structureErrors,
            coverageErrors: coverage.errors,
            referenceErrors,
            boundaryErrors,
            mainTestRegistrationErrors: mainTestRegistration.errors,
        },
        stats: {
            modules: (registry.modules || []).length,
            totalSourceFiles: coverage.totalSourceFiles,
            coveredSourceFiles: coverage.coveredSourceFiles,
            registeredMainTests: mainTestRegistration.registeredMainTests,
        },
    };
}

if (require.main === module) {
    const result = verifyGovernance(REPO_ROOT);
    if (result.ok) {
        console.log(
            `[verify:governance] PASS — ${result.stats.modules} modules, `
            + `${result.stats.coveredSourceFiles}/${result.stats.totalSourceFiles} source files documented, `
            + `${result.stats.registeredMainTests} main tests registered, 0 broken links, 0 boundary violations.`,
        );
        process.exit(0);
    } else {
        console.error(`[verify:governance] FAIL (${result.errors.length} issue(s)):`);
        for (const err of result.errors) {
            console.error(`  - ${err}`);
        }
        process.exit(1);
    }
}

module.exports = {
    REPO_ROOT,
    REGISTRY_PATH,
    loadRegistry,
    verifyGovernance,
    checkTopLevelDocs,
    checkModuleDocsStructure,
    checkSourceCoverage,
    checkDocReferences,
    checkDependencyBoundaries,
    checkMainTestsRegistration,
};
