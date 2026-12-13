const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const { DocumentProcessorService } = require('../dist/document-jobs');

for (const [extension, mimeType] of [
  ['pdf', 'application/pdf'],
  ['docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
]) {
  const fixture = readFileSync(path.join(__dirname, 'fixtures', `sample.${extension}`));
  test(`extracts a real ${extension.toUpperCase()} and stores embedded chunks`, async () => {
    const statements = [];
    let released = false;
    const client = {
      async query(sql, values) { statements.push({ sql, values }); },
      release() { released = true; },
    };
    const db = {
      async query(sql) {
        if (sql.includes("status='failed'")) return { rows: [] };
        assert.match(sql, /SELECT id, organization_id, filename, storage_key, mime_type/);
        return { rows: [{ id: 'document', storage_key: 'fixture', mime_type: mimeType }] };
      },
      async connect() { return client; },
    };
    const storage = {
      async get() { return fixture; },
    };
    const ai = {
      async embed(chunks) {
        assert.ok(chunks.length > 0);
        assert.match(chunks.join(' '), /Document processing regression fixture\./);
        return chunks.map(() => Array(1536).fill(0.1));
      },
    };
    await new DocumentProcessorService(db, storage, ai).process('document');
    const insert = statements.find(({ sql }) => sql.includes('INSERT INTO document_chunks'));
    assert.match(insert.values[1], /Document processing regression fixture\./);
    assert.equal(JSON.parse(insert.values[3]).length, 1536);
    assert.ok(statements.some(({ sql }) => sql.includes("status='ready'")));
    assert.ok(statements.some(({ sql }) => sql.includes("status='ready', failure_reason=NULL")));
    assert.equal(statements.at(-1).sql, 'COMMIT');
    assert.equal(released, true);
  });
}

test('failed reprocessing retains the original file and previously indexed text', async () => {
  let restored = false;
  const db = { async query(sql) {
    if (sql.includes('FROM documents')) return { rows: [{ id: 'doc', storage_key: 'key', mime_type: 'text/plain' }] };
    assert.match(sql, /status='ready'/);
    assert.match(sql, /EXISTS.*document_chunks/);
    restored = true;
    return { rowCount: 1 };
  } };
  const processor = new DocumentProcessorService(db, { async get() { return Buffer.from('text'); } },
    { async embed() { throw new Error('embedding failed'); } },
    { async discard() { assert.fail('Document should be preserved'); } });
  await assert.rejects(processor.process('doc'), /embedding failed/);
  assert.equal(restored, true);
});
