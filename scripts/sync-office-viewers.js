#!/usr/bin/env node
/**
 * Bundles self-contained offline browser viewers for Office (PPTX, DOCX, XLSX)
 * and PDF (pdf.js + worker + CMaps + standard fonts) into `vendor/office-viewers/`.
 *
 * Uses the exact pure-JS renderer stack proved in ZCode (`@aiden0z/pptx-renderer`,
 * `docx-preview`, `pdfjs-dist`, plus `xlsx` for spreadsheets) with zero LibreOffice
 * dependency and zero bundler requirement in UniStudy's Electron renderer.
 */

'use strict';

const fs = require('node:fs');
const path = require('node:path');
const esbuild = require('esbuild');

const REPO_ROOT = path.resolve(__dirname, '..');
const OUT_DIR = path.join(REPO_ROOT, 'vendor', 'office-viewers');
const PDFJS_OUT_DIR = path.join(OUT_DIR, 'pdfjs');

function ensureCleanDir(dir) {
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(dir, { recursive: true });
}

function copyDirRecursive(src, dest) {
    if (!fs.existsSync(src)) return 0;
    fs.mkdirSync(dest, { recursive: true });
    let count = 0;
    for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
        const from = path.join(src, entry.name);
        const to = path.join(dest, entry.name);
        if (entry.isDirectory()) {
            count += copyDirRecursive(from, to);
        } else {
            fs.copyFileSync(from, to);
            count += 1;
        }
    }
    return count;
}

async function bundleBrowserEsm(entryPoint, outfile) {
    await esbuild.build({
        entryPoints: [entryPoint],
        outfile,
        bundle: true,
        format: 'esm',
        platform: 'browser',
        target: ['chrome130'],
        minify: true,
        legalComments: 'none',
        define: {
            'process.env.NODE_ENV': '"production"',
        },
    });
    return fs.statSync(outfile).size;
}

async function main() {
    ensureCleanDir(OUT_DIR);
    fs.mkdirSync(PDFJS_OUT_DIR, { recursive: true });

    const pptxEntry = path.join(REPO_ROOT, 'node_modules', '@aiden0z', 'pptx-renderer', 'dist', 'aiden0z-pptx-renderer.browser.es.js');
    const docxEntry = path.join(REPO_ROOT, 'node_modules', 'docx-preview', 'dist', 'docx-preview.mjs');
    const xlsxEntry = path.join(REPO_ROOT, 'node_modules', 'xlsx', 'xlsx.mjs');
    const pdfjsRoot = path.join(REPO_ROOT, 'node_modules', 'pdfjs-dist');

    const [pptxBytes, docxBytes, xlsxBytes] = await Promise.all([
        bundleBrowserEsm(pptxEntry, path.join(OUT_DIR, 'pptx-renderer.mjs')),
        bundleBrowserEsm(docxEntry, path.join(OUT_DIR, 'docx-preview.mjs')),
        bundleBrowserEsm(xlsxEntry, path.join(OUT_DIR, 'xlsx.mjs')),
    ]);

    fs.copyFileSync(path.join(pdfjsRoot, 'build', 'pdf.min.mjs'), path.join(PDFJS_OUT_DIR, 'pdf.min.mjs'));
    fs.copyFileSync(path.join(pdfjsRoot, 'build', 'pdf.worker.min.mjs'), path.join(PDFJS_OUT_DIR, 'pdf.worker.min.mjs'));
    const cmapCount = copyDirRecursive(path.join(pdfjsRoot, 'cmaps'), path.join(PDFJS_OUT_DIR, 'cmaps'));
    const fontCount = copyDirRecursive(path.join(pdfjsRoot, 'standard_fonts'), path.join(PDFJS_OUT_DIR, 'standard_fonts'));

    const manifest = {
        generatedAt: new Date().toISOString(),
        packages: {
            '@aiden0z/pptx-renderer': require(path.join(REPO_ROOT, 'node_modules', '@aiden0z', 'pptx-renderer', 'package.json')).version,
            'docx-preview': require(path.join(REPO_ROOT, 'node_modules', 'docx-preview', 'package.json')).version,
            'pdfjs-dist': require(path.join(pdfjsRoot, 'package.json')).version,
            xlsx: require(path.join(REPO_ROOT, 'node_modules', 'xlsx', 'package.json')).version,
        },
        bundles: {
            pptxRendererKB: Math.round(pptxBytes / 1024),
            docxPreviewKB: Math.round(docxBytes / 1024),
            xlsxKB: Math.round(xlsxBytes / 1024),
            pdfJsCmaps: cmapCount,
            pdfJsStandardFonts: fontCount,
        },
    };
    fs.writeFileSync(path.join(OUT_DIR, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
    console.log('[sync-office-viewers] Done:', JSON.stringify(manifest.bundles));
}

main().catch((err) => {
    console.error('[sync-office-viewers] Failed:', err);
    process.exit(1);
});
