const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { runInNewContext } = require('node:vm');
const ts = require('typescript');
const context = { exports: {}, TextDecoderStream };
runInNewContext(ts.transpileModule(readFileSync(join(__dirname, '../src/answerStream.ts'), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText, context);
const { readAnswer } = context.exports;

test('stream handles split UTF-8 characters, partial lines and multiple events', async () => {
  const result = { answer: 'café', conversationId: 'chat', citations: [] };
  const bytes = Buffer.from([{ delta: 'café' }, { result }].map(JSON.stringify).join('\n') + '\n');
  const split = bytes.indexOf('é') + 1;
  const response = new Response(new ReadableStream({ start(controller) {
    controller.enqueue(bytes.subarray(0, split));
    controller.enqueue(bytes.subarray(split));
    controller.close();
  } }));
  const parts = [];
  assert.equal((await readAnswer(response, s => parts.push(s))).answer, 'café');
  assert.deepEqual(parts, ['café']);
});

test('interrupted answers are never treated as complete', async () => {
  const partial = '{"delta":"partial"}\n';
  await assert.rejects(readAnswer(new Response(partial), () => {}), /did not complete/);
  await assert.rejects(readAnswer(new Response(partial + '{"error":"failed"}\n'), () => {}), /interrupted/);
});
