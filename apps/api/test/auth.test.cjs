const assert = require('node:assert/strict');
const { test } = require('node:test');
const bcrypt = require('bcrypt');
const { ValidationPipe } = require('@nestjs/common');
const { AuthService, RegisterCredentials, LoginCredentials, UsernameDto } = require('../dist/auth');

const password = 'test-password-only';
const hash = bcrypt.hashSync(password, 4);
const user = { id: 'user-id', email: 'roy@example.com', username: 'Roy.Name', password_hash: hash };

for (const [dto, expectedQuery, expectedValue] of [
  [{ identifier: '  ROY.NAME ', password }, 'lower(username)=$1', 'roy.name'],
  [{ identifier: ' ROY@EXAMPLE.COM ', password }, 'email=$1', 'roy@example.com'],
  [{ email: 'ROY@example.com', password }, 'email=$1', 'roy@example.com'],
]) {
  test(`signs in using ${Object.keys(dto)[0]}: ${expectedValue}`, async () => {
    const auth = new AuthService({ async query(sql, values) {
      if (sql.includes('FROM users')) {
        assert.ok(sql.includes(expectedQuery));
        assert.equal(values[0], expectedValue);
        return { rows: [user] };
      }
      return { rows: [{ id: 'org', name: "Roy.Name's workspace", role: 'owner' }] };
    } });
    const response = await auth.login(dto);
    assert.equal(response.user.username, 'Roy.Name');
    assert.equal(response.user.password_hash, undefined);
    assert.ok(response.token);
  });
}

test('email login still works for an existing customer without a username', async () => {
  const auth = new AuthService({ async query(sql) {
    return { rows: sql.includes('FROM users') ? [{ ...user, username: null }] : [{ id: 'org' }] };
  } });
  const response = await auth.login({ email: user.email, password });
  assert.equal(response.user.username, null);
});

test('rejects unknown accounts and incorrect passwords with the same message', async () => {
  for (const rows of [[], [user]]) {
    const auth = new AuthService({ async query() { return { rows }; } });
    await assert.rejects(auth.login({ identifier: 'name', password: 'wrong-password' }), (error) => error.getStatus() === 401 && error.message === 'Invalid email, username, or password');
  }
});

test('creates a username-based workspace and hashes the password', async () => {
  const calls = [];
  let released = false;
  const client = {
    async query(sql, values) {
      calls.push(sql);
      if (sql.includes('INSERT INTO users')) {
        assert.equal(values[0], user.email);
        assert.equal(values[1], user.username);
        assert.notEqual(values[2], password);
        assert.ok(await bcrypt.compare(password, values[2]));
        return { rows: [{ id: user.id, email: user.email, username: user.username }] };
      }
      if (sql.includes('INSERT INTO organizations')) {
        assert.equal(values[0], "Roy.Name's workspace");
        return { rows: [{ id: 'org', name: values[0] }] };
      }
      return { rows: [] };
    },
    release() { released = true; },
  };
  const response = await new AuthService({ async connect() { return client; } }).register({ email: ' ROY@example.com ', username: ' Roy.Name ', password });
  assert.equal(response.user.username, user.username);
  assert.equal(response.user.password_hash, undefined);
  assert.equal(calls.at(-1), 'COMMIT');
  assert.equal(released, true);
});

test('duplicate usernames produce a useful conflict and roll back registration', async () => {
  const calls = [];
  const client = {
    async query(sql) {
      calls.push(sql);
      if (sql.includes('INSERT INTO users')) throw { code: '23505', constraint: 'users_username_lower_key' };
    },
    release() {},
  };
  await assert.rejects(new AuthService({ async connect() { return client; } }).register({ email: user.email, username: user.username, password }), (error) => error.getStatus() === 409 && /username is already taken/.test(error.message));
  assert.equal(calls.at(-1), 'ROLLBACK');
});

test('validates usernames and separates registration from sign-in fields', async () => {
  const pipe = new ValidationPipe({ whitelist: true, transform: true });
  const body = { type: 'body', metatype: RegisterCredentials };
  const response = await pipe.transform({ email: user.email, username: ' Roy.Name ', password }, body);
  assert.equal(response.username, 'Roy.Name');
  for (const username of ['', 'ab', 'full name', 'same@email.com', 'x'.repeat(31)]) {
    await assert.rejects(pipe.transform({ email: user.email, username, password }, body), (error) => error.getStatus() === 400);
  }
  await assert.rejects(pipe.transform({ email: user.email, password }, body));
  await pipe.transform({ identifier: 'Roy.Name', password }, { type: 'body', metatype: LoginCredentials });
  await assert.rejects(pipe.transform({ username: 'bad@name' }, { type: 'body', metatype: UsernameDto }));
});

test('updates only the authenticated customer username and handles conflicts', async () => {
  const service = new AuthService({ async query(sql, values) {
    assert.equal(values[0], user.id);
    assert.equal(values[1], 'New.Name');
    return { rows: [{ id: user.id, email: user.email, username: values[1] }] };
  } });
  assert.equal((await service.updateProfile(user.id, { username: ' New.Name ' })).username, 'New.Name');
  const conflict = new AuthService({ async query() { throw { code: '23505', constraint: 'users_username_lower_key' }; } });
  await assert.rejects(conflict.updateProfile(user.id, { username: 'Taken' }), (error) => error.getStatus() === 409);
});
