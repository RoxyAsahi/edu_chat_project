const test = require('node:test');
const assert = require('assert/strict');
const fs = require('fs-extra');
const os = require('os');
const path = require('path');

const {
    SRT_MIME_TYPE,
    VTT_MIME_TYPE,
    parseSubtitles,
    subtitleCuesToParagraphs,
} = require('../src/modules/main/knowledge-base/subtitleText');
const {
    inferMimeType,
    parseKnowledgeBaseDocument,
} = require('../src/modules/main/knowledge-base/parserAdapter');

test('subtitleText parses SRT and WebVTT lectures, deduplicates rolling captions, and preserves [MM:SS] timestamps', () => {
    const srt = [
        '1',
        '00:00:05,000 --> 00:00:12,000',
        '同学们好，今天我们推导<b>圆锥体积公式</b>。',
        '',
        '2',
        '00:00:12,500 --> 00:00:18,000',
        '等底等高的圆柱装满水，正好可以倒满三次圆锥。',
        '',
        '3',
        '00:02:10,000 --> 00:02:20,000',
        '特别注意：题目如果给的是直径 d，一定要先除以 2 再平方！',
    ].join('\n');

    const parsed = parseSubtitles(srt);
    assert.equal(parsed.cueCount, 3);
    assert.equal(parsed.durationLabel, '02:20');

    const paragraphs = subtitleCuesToParagraphs(parsed.cues);
    assert.equal(paragraphs.length, 2, 'Large gap between 00:18 and 02:10 splits into 2 timestamped lecture segments');
    assert.equal(paragraphs[0].timestampLabel, '[00:05 - 00:18]');
    assert.match(paragraphs[0].text, /圆锥体积公式/);
    assert.doesNotMatch(paragraphs[0].text, /<b>/);
    assert.equal(paragraphs[1].timestampLabel, '[02:10 - 02:20]');
    assert.match(paragraphs[1].text, /直径 d/);

    const vtt = [
        'WEBVTT',
        '',
        'NOTE 自动字幕',
        '',
        '00:01.000 --> 00:04.000 align:start',
        '<c>过去时态</c>中 did 后面用动词原形。',
        '',
        '00:04.500 --> 00:07.000',
        '过去时态中 did 后面用动词原形。',
    ].join('\n');

    const vttParsed = parseSubtitles(vtt);
    assert.equal(vttParsed.cueCount, 1, 'Adjacent duplicate rolling captions collapse cleanly');
    assert.equal(vttParsed.cues[0].endMs, 7000);
});

test('parserAdapter ingests .srt and .vtt lecture subtitles as structured timestamped KB documents', async (t) => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'unistudy-subtitle-kb-'));
    t.after(() => fs.remove(tmpDir));

    const srtFile = path.join(tmpDir, 'cone-lecture.srt');
    await fs.writeFile(srtFile, [
        '1',
        '00:04:12,000 --> 00:04:28,000',
        '求圆锥体积前，先看清已知条件是半径还是直径。',
    ].join('\n'), 'utf8');

    assert.equal(inferMimeType({ name: 'cone-lecture.srt' }), SRT_MIME_TYPE);
    assert.equal(inferMimeType({ name: 'calculus.vtt' }), VTT_MIME_TYPE);

    const parsed = await parseKnowledgeBaseDocument({
        name: 'cone-lecture.srt',
        storedPath: srtFile,
    });
    assert.equal(parsed.mimeType, SRT_MIME_TYPE);
    assert.equal(parsed.contentType, 'docx-text');
    assert.equal(parsed.structure.format, 'subtitle');
    assert.equal(parsed.structure.paragraphs.length, 1);
    assert.match(parsed.structure.paragraphs[0].sectionTitle, /\[04:12 - 04:28\]/);
    assert.match(parsed.text, /\[04:12 - 04:28\] 求圆锥体积前/);

    // UTF-16LE with BOM subtitle decoding
    const utf16Content = '1\r\n00:00:01,000 --> 00:00:05,000\r\n凸透镜成像规律总结。\r\n';
    const utf16Buf = Buffer.concat([Buffer.from([0xFF, 0xFE]), Buffer.from(utf16Content, 'utf16le')]);
    const utf16File = path.join(tmpDir, 'optics-utf16.srt');
    await fs.writeFile(utf16File, utf16Buf);
    const parsedUtf16 = await parseKnowledgeBaseDocument({
        name: 'optics-utf16.srt',
        storedPath: utf16File,
    });
    assert.match(parsedUtf16.text, /凸透镜成像规律总结/);
});
