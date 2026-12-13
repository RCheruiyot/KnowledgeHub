const assert = require('node:assert/strict');
const { test } = require('node:test');
const { BadRequestException } = require('@nestjs/common');
const { allowedWebOrigins, ApiExceptionFilter } = require('../dist/http-errors');

test('allows localhost and 127.0.0.1 on the configured port without opening other origins', () => {
  const origins = allowedWebOrigins('http://localhost:5173');
  assert.ok(origins.includes('http://127.0.0.1:5173'));
  assert.ok(origins.includes('http://localhost:5173'));
  assert.equal(origins.includes('http://127.0.0.1:9999'), false);
  assert.deepEqual(allowedWebOrigins('https://app.example.com'), ['https://app.example.com']);
  assert.deepEqual(allowedWebOrigins('http://127.0.0.1:5173, https://app.example.com/'), ['http://127.0.0.1:5173', 'http://localhost:5173', 'https://app.example.com']);
});

for (const exception of [new BadRequestException(['Username is required']), Object.assign(new Error('database secret-password\nsecret-continuation'), { code: 'ECONNREFUSED' })]) {
  test(`correlates ${exception.name} without logging credentials`, () => {
    const filter = new ApiExceptionFilter();
    const logs = [];
    filter.logger = { warn(...args) { logs.push(args); }, error(...args) { logs.push(args); } };
    const response = { headers: {}, setHeader(name, value) { this.headers[name] = value; }, status(value) { this.statusCode = value; return this; }, json(value) { this.body = value; } };
    filter.catch(exception, { switchToHttp() { return {
      getRequest() { return { method: 'POST', path: '/auth/register', requestId: 'request-123', body: { password: 'secret-password' }, headers: { authorization: 'secret-token' } }; },
      getResponse() { return response; },
    }; } });
    assert.equal(response.headers['X-Request-ID'], 'request-123');
    assert.equal(response.body.requestId, 'request-123');
    assert.equal(logs[0][0].requestId, 'request-123');
    if (exception instanceof BadRequestException) assert.deepEqual(response.body.message, ['Username is required']);
    else assert.match(response.body.message, /Something went wrong/);
    assert.doesNotMatch(JSON.stringify({ logs, response }), /secret-password|secret-token|secret-continuation/);
  });
}
