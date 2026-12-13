const { test } = require('node:test');
const assert = require('node:assert/strict');
const { ChatService } = require('../dist/chat');
const { OpenAIService } = require('../dist/openai.service');

function workspace() {
  const calls = [];
  const history = [
    { role: 'assistant', content: 'Recent answer', citations: [{ documentId: 'selected' }] },
    { role: 'user', content: 'Recent question', citations: [] },
    { role: 'assistant', content: 'Unrelated answer', citations: [{ documentId: 'other' }] },
    { role: 'user', content: 'Unrelated question', citations: [] },
  ];
  const db = {
    async query(sql, args) {
      calls.push({ sql, args });
      if (sql.includes('FROM memberships')) return { rows: [{ role: 'member' }] };
      if (sql.includes('SELECT created_by')) return { rows: [{ created_by: 'creator' }] };
      if (sql.includes('FROM documents')) return { rows: [{ id: 'selected' }] };
      if (sql.includes('FROM messages')) return { rows: history };
      if (sql.includes('FROM document_chunks')) {
        assert.match(sql, /d.organization_id = \$1/);
        assert.match(sql, /d.id = ANY\(\$3/);
        assert.deepEqual(args[2], ['selected']);
        return { rows: [{ document_id: 'selected', filename: 'Guide.pdf', content: 'Test excerpt', similarity: 0.9 }] };
      }
      if (sql.includes('UPDATE conversations')) return { rows: [{ id: 'chat' }] };
      return { rows: [] };
    },
    async connect() { return db; },
    release() {},
  };
  const ai = {
    async embed(query) { calls.push({ query }); return [[0.5]]; },
    async answer(question, context, history, send) {
      calls.push({ context, history });
      send('Answer');
      return 'Answer';
    },
  };
  return { calls, ai, chat: new ChatService(db, ai) };
}

const dto = { question: 'Tell me more', conversationId: 'chat', documentIds: ['selected'] };

test('follow-ups use recent, in-scope history and save only the completed answer', async () => {
  const { chat, calls } = workspace();
  const deltas = [];
  const result = await chat.ask('org', 'creator', dto, d => deltas.push(d));
  assert.deepEqual(deltas, ['Answer']);
  assert.equal(result.citations[0].documentId, 'selected');
  assert.equal(calls.find(c => c.query).query, 'Recent question\nTell me more');
  const input = calls.find(c => c.history);
  assert.deepEqual(input.history.map(turn => turn.content), ['Recent question', 'Recent answer']);
  assert.match(input.context, /Guide.pdf\nTest excerpt/);
  assert.equal(calls.at(-1).sql, 'COMMIT');
});

test('a missing document never silently expands the selection', async () => {
  const { chat, calls } = workspace();
  await assert.rejects(chat.ask('org', 'creator', { ...dto, documentIds: ['selected', 'deleted'] }), /ready documents/);
  assert.ok(!calls.some(c => c.query));
});

test('members cannot rename or delete someone else’s conversations', async () => {
  const { chat } = workspace();
  for (const action of ['delete', { title: 'Renamed' }]) {
    await assert.rejects(chat.manage('org', 'other', 'chat', action), /creator or a workspace admin/);
  }
});

test('a failed provider stream does not save partial messages', async () => {
  const { chat, calls, ai } = workspace();
  ai.answer = async (question, context, history, send) => {
    send('partial');
    throw new Error('interrupted');
  };
  await assert.rejects(chat.ask('org', 'creator', dto, () => {}), /interrupted/);
  assert.ok(!calls.some(c => c.sql === 'BEGIN'));
});

test('provider deltas are forwarded and a completion event is required', async () => {
  const ai = new OpenAIService();
  let complete = true;
  ai.client = { responses: { async *create(request) {
    assert.equal(request.stream, true);
    yield { type: 'response.output_text.delta', delta: 'Hello ' };
    yield { type: 'response.output_text.delta', delta: 'there' };
    if (complete) yield { type: 'response.completed' };
  } } };
  const deltas = [];
  assert.equal(await ai.answer('question', 'context', [], d => deltas.push(d)), 'Hello there');
  assert.deepEqual(deltas, ['Hello ', 'there']);
  complete = false;
  await assert.rejects(ai.answer('question', 'context', [], () => {}), /interrupted/);
});
