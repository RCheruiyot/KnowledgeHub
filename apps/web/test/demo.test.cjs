const assert = require('node:assert/strict');
const { test } = require('node:test');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { runInNewContext } = require('node:vm');
const { webcrypto } = require('node:crypto');
const ts = require('typescript');

function load(name) {
  const context = { exports: {}, crypto: webcrypto, structuredClone, TextEncoder, TextDecoderStream,
    Response, ReadableStream, FormData, File, setTimeout };
  runInNewContext(ts.transpileModule(readFileSync(join(__dirname, '../src/' + name + '.ts'), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, context);
  return context.exports;
}
const { createDemoAuth, releaseDemo, withDemo } = load('demo');
const { readAnswer } = load('answerStream');

function demo(t) {
  const auth = createDemoAuth();
  t.after(() => releaseDemo(auth));
  const request = withDemo(() => { assert.fail('Demo request reached the live API'); });
  const call = (path, options = {}, read) => request('/organizations/demo/' + path, { ...options, token: auth.token }, read);
  const ask = (question, documentIds = null, conversationId) => {
    const deltas = [];
    return call('chat/stream', { method: 'POST', body: JSON.stringify({ question, documentIds, conversationId }) },
      response => readAnswer(response, delta => deltas.push(delta))).then(result => {
        assert.equal(deltas.join(''), result.answer);
        return result;
      });
  };
  return { auth, request, call, ask };
}

test('demo provides a profile, sample documents, team, and an example with working sources', async t => {
  const { auth, request, call } = demo(t);
  assert.equal((await request('/auth/me', { token: auth.token })).username, 'Visitor');
  const docs = await call('documents');
  assert.equal(docs.length, 3);
  assert.equal((await call('members')).members.length, 3);
  assert.equal((await call('documents/failures')).length, 0);
  const chats = await call('chat/conversations');
  const messages = await call(`chat/conversations/${chats[0].id}/messages`);
  const citation = messages[1].citations[0];
  assert.ok(docs.some(doc => doc.id === citation.documentId));
  const blob = await call(`documents/${citation.documentId}/preview`, {}, response => response.blob());
  assert.match(blob.type, /^text\/plain/);
  assert.ok((await blob.text()).includes(citation.excerpt));
});

test('answers stream, respect document selection, save follow-ups, and support conversation management', async t => {
  const { call, ask } = demo(t);
  const docs = await call('documents');
  const handbook = docs.find(doc => doc.filename === 'Team handbook.md');
  const launch = docs.find(doc => doc.filename === 'Product launch.md');
  const first = await ask('What is our learning budget?', [handbook.id]);
  assert.match(first.answer, /\$500/);
  assert.equal(first.citations[0].documentId, handbook.id);
  const followUp = await ask('How do I request time off?', [handbook.id], first.conversationId);
  assert.equal(followUp.conversationId, first.conversationId);
  assert.match(followUp.answer, /two weeks/);
  assert.equal((await call(`chat/conversations/${first.conversationId}/messages`)).length, 4);
  const scoped = await ask('learning budget', [launch.id]);
  assert.equal(scoped.citations.length, 0);
  assert.match(scoped.answer, /couldn’t find/);
  const actions = await ask('What are the launch action items?', [launch.id]);
  assert.match(actions.answer, /April 12/);
  await call(`chat/conversations/${first.conversationId}`, { method: 'PATCH', body: JSON.stringify({ title: 'Handbook questions' }) });
  assert.equal((await call('chat/conversations')).find(chat => chat.id === first.conversationId).title, 'Handbook questions');
  await call(`chat/conversations/${first.conversationId}`, { method: 'DELETE' });
  await assert.rejects(call(`chat/conversations/${first.conversationId}/messages`), /no longer/);
});

test('text uploads can be previewed, searched, reprocessed, and deleted without reaching the API', async t => {
  const { call, ask } = demo(t);
  const body = new FormData();
  const text = '# Office\n\n## Door code\nThe office door code is 9876.';
  body.append('file', new File([text], 'Office.md'));
  const doc = await call('documents', { method: 'POST', body });
  assert.equal(doc.status, 'ready');
  const blob = await call(`documents/${doc.id}/preview`, {}, response => response.blob());
  assert.equal(await blob.text(), text);
  assert.match((await ask('door code', [doc.id])).answer, /9876/);
  assert.equal((await call(`documents/${doc.id}/reprocess`, { method: 'POST' })).id, doc.id);
  await call(`documents/${doc.id}`, { method: 'DELETE' });
  await assert.rejects(ask('door code', [doc.id]), /available document/);
});

test('demo validates uploads and keeps Markdown content from introducing answer links', async t => {
  const { call, ask } = demo(t);
  for (const file of [new File(['binary'], 'handbook.pdf'), new File([''], 'empty.txt'), new File(['x'.repeat(1024 * 1024 + 1)], 'large.txt')]) {
    const body = new FormData();
    body.append('file', file);
    await assert.rejects(call('documents', { method: 'POST', body }), /Markdown or text|some text|smaller than 1 MB/);
  }
  const body = new FormData();
  body.append('file', new File(['A reference [link](https://example.com)'], 'Links.txt'));
  const doc = await call('documents', { method: 'POST', body });
  const result = await ask('reference', [doc.id]);
  assert.ok(result.answer.includes('\\[link\\]\\(https://example\\.com\\)'));
  assert.equal(result.citations[0].excerpt, 'A reference [link](https://example.com)');
});

test('demo sessions are isolated, reset on release, and never fall through to the live API', async t => {
  const first = demo(t);
  const second = demo(t);
  const docs = await first.call('documents');
  docs[0].filename = 'Changed returned copy';
  assert.notEqual((await first.call('documents'))[0].filename, docs[0].filename);
  await first.call(`documents/${docs[0].id}`, { method: 'DELETE' });
  assert.equal((await first.call('documents')).length, 2);
  assert.equal((await second.call('documents')).length, 3);
  await assert.rejects(first.call('members', { method: 'POST', body: '{}' }), /Create an account/);
  await assert.rejects(first.request('/organizations/real/documents', { token: first.auth.token }), /unavailable/);
  releaseDemo(first.auth);
  await assert.rejects(first.call('documents'), /demo has ended/);
  await assert.rejects(first.request('/auth/me', { token: 'demo:unknown' }), /demo has ended/);
  const fresh = demo(t);
  assert.equal((await fresh.call('documents')).length, 3);
});

test('normal authentication and workspace requests keep their token, body, and response reader', async () => {
  const calls = [];
  const reader = response => response.blob();
  const request = withDemo(async (...args) => { calls.push(args); return 'live-result'; });
  const login = { method: 'POST', body: '{"identifier":"test"}' };
  assert.equal(await request('/auth/login', login), 'live-result');
  assert.equal(calls[0][1], login);
  const options = { token: 'real-jwt' };
  assert.equal(await request('/organizations/real/documents/id/preview', options, reader), 'live-result');
  assert.equal(calls[1][1], options);
  assert.equal(calls[1][2], reader);
});
