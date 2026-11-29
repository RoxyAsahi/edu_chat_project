const test = require('node:test');
const assert = require('assert/strict');
const fs = require('fs-extra');
const os = require('os');
const path = require('path');

const { initializeDatabase, closeDatabase, getDb } = require('../src/modules/main/knowledge-base/db');
const { UNKNOWN_EMBEDDING_MODEL } = require('../src/modules/main/knowledge-base/helpers');

test('chunks saved before the per-chunk model column are marked unknown once', async (t) => {
    const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'unistudy-kb-embmodel-'));
    t.after(async () => {
        await closeDatabase();
        await fs.remove(tempRoot).catch(() => {});
    });

    await initializeDatabase(tempRoot);
    // Only the chunk rows matter here.
    const insert = async (id, embedding) => getDb().execute('PRAGMA foreign_keys = OFF').then(() => getDb().execute({
        sql: 'INSERT INTO kb_chunk (id, kb_id, document_id, chunk_index, content, embedding, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
        args: [id, 'kb', 'doc', 0, '内容', embedding, 1],
    }));
    await insert('with-vector', '[1,0]');
    await insert('no-vector', '[]');
    // Back to the schema of an older version, then start again.
    await getDb().execute('ALTER TABLE kb_chunk DROP COLUMN embedding_model');
    await closeDatabase();
    await initializeDatabase(tempRoot);

    const read = async () => Object.fromEntries((await getDb().execute('SELECT id, embedding_model FROM kb_chunk')).rows
        .map((row) => [row.id, row.embedding_model]));
    assert.deepEqual(await read(), { 'with-vector': UNKNOWN_EMBEDDING_MODEL, 'no-vector': null });

    // A chunk saved now without a model is not touched by a later start.
    await insert('new', '[0,1]');
    await closeDatabase();
    await initializeDatabase(tempRoot);
    assert.equal((await read()).new, null);
});
