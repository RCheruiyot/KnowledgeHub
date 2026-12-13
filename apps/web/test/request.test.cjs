const assert = require('node:assert/strict');
const { test } = require('node:test');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { runInNewContext } = require('node:vm');
const ts = require('typescript');
const source = ts.transpileModule(readFileSync(join(__dirname, '../src/request.ts'), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
function client(fetch, overrides = {}) {
  const logs = [];
  const context = { exports: {}, Headers, AbortController, URL, setTimeout, clearTimeout, fetch, navigator: { onLine: true }, location: { origin: 'http://127.0.0.1:5173', protocol: 'http:' }, console: { error(...args) { logs.push(args); } }, ...overrides };
  runInNewContext(source, context);
  return { request: context.exports.createRequest('http://localhost:3000'), logs };
}

test('explains blocked or unreachable requests and logs only safe diagnostics', async () => {
  const { request, logs } = client(async () => { throw new TypeError('Failed to fetch'); });
  await assert.rejects(request('/auth/register', { method: 'POST', token: 'secret-token', body: JSON.stringify({ password: 'secret-password' }) }), error => {
    assert.match(error.message, /Could not connect to the server/);
    assert.match(error.message, /browser security/);
    assert.equal(error.details.kind, 'network');
    assert.equal(error.details.pageOrigin, 'http://127.0.0.1:5173');
    assert.equal(error.details.url, 'http://localhost:3000/auth/register');
    return true;
  });
  assert.equal(logs.length, 1);
  assert.doesNotMatch(JSON.stringify(logs), /secret-token|secret-password/);
});

test('identifies offline and mixed-content failures', async () => {
  const fail = async () => { throw new TypeError('Failed to fetch'); };
  await assert.rejects(client(fail, { navigator: { onLine: false } }).request('/auth/login'), /offline/);
  await assert.rejects(client(fail, { location: { origin: 'https://example.test', protocol: 'https:' } }).request('/auth/login'), /insecure/);
});

test('preserves validation messages, status, and the server request ID', async () => {
  const { request, logs } = client(async () => new Response(JSON.stringify({ message: ['Username is required', 'Email is invalid'] }), { status: 400, headers: { 'X-Request-ID': 'request-123' } }));
  await assert.rejects(request('/auth/register', { method: 'POST' }), error => {
    assert.equal(error.message, 'Username is required Email is invalid');
    assert.equal(error.details.status, 400);
    assert.equal(error.details.requestId, 'request-123');
    return true;
  });
  assert.equal(logs[0][1].requestId, 'request-123');
});

test('handles proxy HTML responses and timeouts', async () => {
  await assert.rejects(client(async () => new Response('<h1>Bad gateway</h1>', { status: 502 })).request('/auth/register'), error => error.details.kind === 'invalid-response' && error.details.status === 502);
  const stalled = client((url, options) => new Promise((resolve, reject) => options.signal.addEventListener('abort', () => reject(new Error('Aborted')))));
  await assert.rejects(stalled.request('/auth/register', { timeoutMs: 5 }), error => error.details.kind === 'timeout' && /Try signing in first/.test(error.message));
});

test('keeps successful requests and authorization working', async () => {
  const { request, logs } = client(async (url, options) => {
    assert.equal(url, 'http://localhost:3000/auth/me');
    assert.equal(options.headers.get('authorization'), 'Bearer token');
    assert.equal(options.timeoutMs, undefined);
    assert.equal(options.token, undefined);
    return new Response(JSON.stringify({ username: 'Roy' }));
  });
  assert.equal((await request('/auth/me', { token: 'token' })).username, 'Roy');
  assert.equal(logs.length, 0);
});
