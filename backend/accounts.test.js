import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { signToken, verifyToken } from './api/_jwt.js';
import { allowedRedirect, requireUser, sessionToken, MOBILE_REDIRECT } from './api/_auth.js';
import { setDbForTests } from './api/_db.js';
import config from './api/auth/config.js';
import googleStart from './api/auth/google/start.js';
import googleCallback from './api/auth/google/callback.js';
import emailStart from './api/auth/email/start.js';
import emailVerify from './api/auth/email/verify.js';
import records, { cleanRecords } from './api/records.js';
import account from './api/account.js';

function mockRes() {
  return {
    code: 0, body: null, headers: {},
    setHeader(k, v) { this.headers[k] = v; },
    status(c) { this.code = c; return this; },
    json(b) { this.body = b; return this; },
    send(b) { this.body = b; return this; },
    end() { return this; },
  };
}

/** Fake Neon: records every query and answers from `reply`. */
function fakeDb(reply = () => []) {
  const calls = [];
  const sql = async (strings, ...values) => {
    const text = strings.join('$').replace(/\s+/g, ' ').trim();
    calls.push({ text, values });
    return reply(text, values);
  };
  sql.calls = calls;
  return sql;
}

const ENV = {
  JWT_SECRET: 'test-secret-that-is-long-enough-123',
  DATABASE_URL: 'postgres://fake',
  GOOGLE_CLIENT_ID: 'gid',
  GOOGLE_CLIENT_SECRET: 'gsecret',
  RESEND_API_KEY: 're_test',
  EMAIL_FROM: 'WeighWell <hi@example.com>',
  ALLOWED_WEB_ORIGINS: 'https://app.example.com',
  PUBLIC_BASE_URL: 'https://api.example.com',
};

beforeEach(() => {
  Object.assign(process.env, ENV);
  setDbForTests(null);
});

test('JWT signs, verifies, rejects tampering and expiry', () => {
  const t = signToken({ sub: 'u1' }, 's', 60);
  assert.equal(verifyToken(t, 's').sub, 'u1');
  assert.equal(verifyToken(t, 'other'), null);
  const [h, , s] = t.split('.');
  const forged = `${h}.${Buffer.from(JSON.stringify({ sub: 'admin', exp: 9e9 })).toString('base64url')}.${s}`;
  assert.equal(verifyToken(forged, 's'), null);
  assert.equal(verifyToken(signToken({ sub: 'u1' }, 's', -5), 's'), null);
});

test('redirects: only the app scheme and allowed web origins', () => {
  assert.equal(allowedRedirect(MOBILE_REDIRECT), MOBILE_REDIRECT);
  assert.equal(allowedRedirect('https://app.example.com/home?x=1'), 'https://app.example.com/home');
  assert.equal(allowedRedirect('https://evil.example.com/'), null);
  assert.equal(allowedRedirect('http://localhost:5000/'), 'http://localhost:5000/');
  assert.equal(allowedRedirect('javascript:alert(1)'), null);
});

test('requireUser accepts session tokens only', async () => {
  const good = sessionToken({ id: 'u1', email: 'a@b.c' });
  assert.equal((await requireUser({ headers: { authorization: `Bearer ${good}` } }, mockRes())).id, 'u1');
  const notSession = signToken({ typ: 'email', sub: 'u1' }, ENV.JWT_SECRET, 60);
  const res = mockRes();
  assert.equal(await requireUser({ headers: { authorization: `Bearer ${notSession}` } }, res), null);
  assert.equal(res.code, 401);
});

test('config reports what is switched on', () => {
  const res = mockRes();
  config({ method: 'GET' }, res);
  assert.deepEqual(res.body, { accounts: true, google: true, email: true });
});

test('Google sign-in: start → Google → callback → app with token', async () => {
  let res = mockRes();
  googleStart({ query: { redirect: MOBILE_REDIRECT }, headers: {} }, res);
  assert.equal(res.code, 302);
  const google = new URL(res.headers.Location);
  assert.equal(google.hostname, 'accounts.google.com');
  assert.equal(google.searchParams.get('redirect_uri'), 'https://api.example.com/api/auth/google/callback');
  const state = google.searchParams.get('state');

  const sql = fakeDb(() => [{ id: 'user-uuid', email: 'sam@example.com', name: 'Sam' }]);
  setDbForTests(sql);
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    if (String(url).includes('oauth2.googleapis.com/token')) return { ok: true, json: async () => ({ access_token: 'at' }) };
    return { ok: true, json: async () => ({ sub: 'g-123', email: 'Sam@Example.com', email_verified: true, name: 'Sam' }) };
  };
  try {
    res = mockRes();
    await googleCallback({ query: { code: 'c', state }, headers: {} }, res);
  } finally {
    globalThis.fetch = realFetch;
  }
  assert.equal(res.code, 302);
  assert.ok(res.headers.Location.startsWith(`${MOBILE_REDIRECT}#token=`));
  const token = decodeURIComponent(res.headers.Location.split('#token=')[1]);
  const payload = verifyToken(token, ENV.JWT_SECRET);
  assert.equal(payload.sub, 'user-uuid');
  assert.equal(payload.typ, 'session');
  assert.equal(sql.calls[0].values[0], 'sam@example.com');
});

test('Google start refuses unknown redirect', () => {
  const res = mockRes();
  googleStart({ query: { redirect: 'https://evil.example.com' }, headers: {} }, res);
  assert.equal(res.code, 400);
});

test('email link: send, then verify opens the app signed in', async () => {
  let sent;
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, opts) => { sent = JSON.parse(opts.body); return { ok: true }; };
  let res = mockRes();
  try {
    await emailStart({ method: 'POST', body: { email: 'Ann@Example.com', redirect: 'https://app.example.com/' }, headers: {} }, res);
  } finally {
    globalThis.fetch = realFetch;
  }
  assert.equal(res.code, 200);
  assert.deepEqual(sent.to, ['ann@example.com']);
  const link = sent.text.match(/https:\/\/api\.example\.com\S+/)[0];
  const t = decodeURIComponent(new URL(link).searchParams.get('t'));

  setDbForTests(fakeDb(() => [{ id: 'u-ann', email: 'ann@example.com', name: null }]));
  res = mockRes();
  await emailVerify({ query: { t }, headers: {} }, res);
  assert.equal(res.code, 302);
  assert.ok(res.headers.Location.startsWith('https://app.example.com/#token='));
});

test('records: validation', () => {
  assert.equal(cleanRecords([{ kind: 'hack', id: '1' }]), null);
  assert.deepEqual(cleanRecords([{ kind: 'food', id: '1', data: { a: 1 } }]), [{ kind: 'food', id: '1', data: { a: 1 }, deleted: false }]);
});

test('records: get, save and delete are scoped to the signed-in user', async () => {
  const auth = { authorization: `Bearer ${sessionToken({ id: 'u1', email: 'a@b.c' })}` };
  const sql = fakeDb((text) => (text.startsWith('select') ? [{ kind: 'food', id: '1', data: {}, deleted: false }] : []));
  setDbForTests(sql);

  let res = mockRes();
  await records({ method: 'GET', query: {}, headers: auth }, res);
  assert.equal(res.code, 200);
  assert.equal(res.body.records.length, 1);
  assert.equal(res.body.next, null);
  assert.equal(sql.calls[0].values[0], 'u1');

  res = mockRes();
  await records({ method: 'POST', body: { records: [{ kind: 'food', id: '2', data: { g: 100 } }] }, headers: auth }, res);
  assert.equal(res.body.saved, 1);
  assert.equal(sql.calls[1].values[0], 'u1');
  assert.ok(sql.calls[1].text.includes('on conflict'));

  res = mockRes();
  await records({ method: 'GET', query: {}, headers: {} }, res);
  assert.equal(res.code, 401);
});

test('account delete removes the user row', async () => {
  const sql = fakeDb();
  setDbForTests(sql);
  const res = mockRes();
  await account({ method: 'DELETE', headers: { authorization: `Bearer ${sessionToken({ id: 'u9', email: 'x@y.z' })}` } }, res);
  assert.equal(res.code, 200);
  assert.ok(sql.calls[0].text.startsWith('delete from users'));
  assert.equal(sql.calls[0].values[0], 'u9');
});
