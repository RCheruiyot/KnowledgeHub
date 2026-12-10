const assert = require('node:assert/strict');
const { test } = require('node:test');
const { processingFailureReason } = require('../dist/document-errors');
const { DocumentProcessorService } = require('../dist/document-jobs');
const { DocumentsService } = require('../dist/documents');

const { FailedUploadsService } = require('../dist/failed-uploads');

for (const code of ['credit_balance_exhausted', 'insufficient_quota']) {
  test(`removes the failed file and record while explaining ${code}`, async () => {
    const failure = Object.assign(new Error('private provider details'), { status: 429, code });
    let document = { id: 'doc', organization_id: 'org', filename: 'sample.txt', storage_key: 'file', mime_type: 'text/plain' };
    let removedFile = false;
    const db = {
      async query(sql, values) {
        if (sql.includes('SELECT')) return { rows: document ? [document] : [] };
        if (sql.includes('UPDATE')) {
          document.status = 'failed';
          document.failure_reason = values[1];
        }
        if (sql.includes('DELETE')) {
          assert.equal(removedFile, true);
          assert.equal(document.status, 'failed');
          document = undefined;
        }
        return { rows: [] };
      },
    };
    const storage = {
      async get() { return Buffer.from('A document with readable text.'); },
      async remove(key) { assert.equal(key, 'file'); removedFile = true; },
    };
    const failures = new FailedUploadsService(db, storage);
    const processor = new DocumentProcessorService(db, storage, { async embed() { throw failure; } }, failures);
    await assert.rejects(processor.process('doc'), (error) => error === failure);
    assert.equal(document, undefined);
    assert.equal(removedFile, true);
    const notices = failures.list('org');
    assert.equal(notices.length, 1);
    assert.match(notices[0].reason, /credits or quota/);
    assert.match(notices[0].reason, /upload the document again/);
    assert.doesNotMatch(notices[0].reason, /private provider details/);
    assert.deepEqual(failures.list('another-org'), []);
    assert.equal(notices[0].storage_key, undefined);
  });
}

test('cleans up older failed uploads at startup', async () => {
  let deleted = false;
  const doc = { id: 'old', organization_id: 'org', filename: 'old.pdf', storage_key: 'old-file', failure_reason: 'Check billing, then reprocess this document. No new upload is needed.' };
  const db = { async query(sql) {
    if (sql.includes('SELECT')) return { rows: [doc] };
    deleted = true;
    return { rows: [] };
  } };
  const files = [];
  const failures = new FailedUploadsService(db, { async remove(key) { files.push(key); } });
  try {
    await failures.onApplicationBootstrap();
    assert.equal(deleted, true);
    assert.deepEqual(files, ['old-file']);
    assert.match(failures.list('org')[0].reason, /upload the document again/);
    assert.doesNotMatch(failures.list('org')[0].reason, /No new upload/);
  } finally { failures.onModuleDestroy(); }
});

test('retains a cleanup reference when storage is unavailable and retries safely', async () => {
  let available = false;
  let deleted = false;
  const doc = { id: 'retry', organization_id: 'org', filename: 'file.txt', storage_key: 'file' };
  const failures = new FailedUploadsService({ async query() { deleted = true; } }, {
    async remove() { if (!available) throw new Error('Storage offline'); },
  });
  await assert.rejects(failures.discard(doc, 'Try uploading again.'), /Storage offline/);
  assert.equal(deleted, false);
  available = true;
  await failures.discard(doc, 'Try uploading again.');
  assert.equal(deleted, true);
  assert.equal(failures.list('org').length, 1);
});

test('separates rate limits from exhausted quota and keeps raw errors private', () => {
  const secret = 'sk-test-secret';
  assert.match(processingFailureReason({ status: 429 }, 'embedding'), /rate limited/);
  assert.match(processingFailureReason({ status: 401, message: secret }, 'embedding'), /credentials/);
  assert.match(processingFailureReason({ error: { code: 'insufficient_quota' } }, 'embedding'), /credits or quota/);
  assert.match(processingFailureReason(new Error('OPENAI_API_KEY is required for document processing and chat'), 'embedding'), /not configured/);
  assert.match(processingFailureReason(new Error('No extractable text was found in this document'), 'extraction'), /OCR/);
  for (const stage of ['storage', 'extraction', 'embedding', 'indexing']) {
    assert.doesNotMatch(processingFailureReason(new Error(secret), stage), new RegExp(secret));
  }
});

test('reprocessing clears the old failure before enqueueing', async () => {
  let cleared = false;
  let enqueued = false;
  const db = {
    async query(sql) {
      if (sql.includes('SELECT role')) return { rows: [{ role: 'owner' }] };
      if (sql.includes('UPDATE documents')) {
        assert.match(sql, /status='processing', failure_reason=NULL/);
        cleared = true;
        return { rows: [] };
      }
      if (sql.includes('FROM documents d')) return { rows: [{ id: 'doc', status: cleared ? 'processing' : 'failed', failure_reason: cleared ? null : 'Old error' }] };
      return { rows: [] };
    },
  };
  const service = new DocumentsService(db, {}, {
    enqueue(id) { assert.equal(id, 'doc'); assert.equal(cleared, true); enqueued = true; },
  });
  const document = await service.reprocess('org', 'owner', 'doc');
  assert.equal(enqueued, true);
  assert.equal(document.status, 'processing');
  assert.equal(document.failure_reason, null);
});

test('removes the stored file if creating its document record fails', async () => {
  const failure = new Error('Database unavailable');
  let storedKey;
  let removedKey;
  const service = new DocumentsService({
    async query(sql) {
      if (sql.includes('SELECT role')) return { rows: [{ role: 'owner' }] };
      throw failure;
    },
  }, {
    async put(key) { storedKey = key; },
    async remove(key) { removedKey = key; },
  }, { enqueue() { assert.fail('Failed uploads must not be queued'); } }, {});
  await assert.rejects(service.upload('org', 'owner', { originalname: 'sample.txt', mimetype: 'text/plain', buffer: Buffer.from('hello') }), (error) => error === failure);
  assert.ok(storedKey);
  assert.equal(removedKey, storedKey);
});
