import jwt from 'jsonwebtoken';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cookieIn, PASSWORD, startApi } from '../helpers/api.js';

let api: Awaited<ReturnType<typeof startApi>>;

beforeAll(async () => {
  api = await startApi();
}, 60_000);
beforeEach(async () => {
  await api.clearLimits();
  api.control.failSms = false;
});
afterAll(() => api.stop());

const person = (n: number, changes: object = {}) => ({
  fullName: 'Asha Rao',
  phone: `90000 0000${n}`,
  email: `asha${n}@example.com`,
  password: PASSWORD,
  role: 'customer',
  acceptedPrivacyVersion: '2026-12-draft',
  ...changes,
});
const phoneOf = (n: number) => `+91900000000${n}`;
const wrong = (code: string) => (code === '000000' ? '000001' : '000000');

describe('registration', () => {
  it('opens an account only after the code, on the right dashboard', async () => {
    const sent = await api.post('/auth/register', person(1, { role: 'pharmacy' }));
    expect(sent.status).toBe(201);
    expect(sent.body.data).toMatchObject({ sentTo: '+91 ••••••0001', isTest: true, expiresInSeconds: 300 });
    expect(JSON.stringify(sent.body)).not.toContain(api.codeFor(phoneOf(1)));
    expect((await api.post('/auth/login', { identifier: '9000000001', password: PASSWORD })).body.error.code).toBe('NOT_VERIFIED');

    const done = await api.post('/auth/otp/verify', { challengeId: sent.body.data.challengeId, code: api.codeFor(phoneOf(1)) });
    expect(done.status).toBe(200);
    expect(done.body.data).toMatchObject({ dashboardPath: '/pharmacy/dashboard', user: { roles: ['pharmacy'], status: 'active' } });
    expect(JSON.stringify(done.body)).not.toMatch(/passwordHash|password_hash|refresh/i);
  });

  it('stores no password or code in plain text, and records the accepted privacy notice', async () => {
    const user = await api.one('SELECT id, password_hash FROM users WHERE phone = ?', [phoneOf(1)]);
    expect(user?.password_hash).toMatch(/^\$2b\$/);
    const otp = await api.one('SELECT code_hash FROM otp_requests WHERE user_id = ?', [user?.id]);
    expect(otp?.code_hash).toMatch(/^[0-9a-f]{64}$/);
    const audit = await api.one("SELECT after_data FROM audit_logs WHERE action = 'account.register' AND entity_id = ?", [user?.id]);
    expect(audit?.after_data).toMatchObject({ acceptedPrivacyVersion: '2026-12-draft' });
  });

  it('refuses a used contact, an admin role and wrong details', async () => {
    const usedPhone = await api.post('/auth/register', person(1, { email: 'new@example.com' }));
    expect([usedPhone.status, usedPhone.body.error.fields[0].field]).toEqual([409, 'phone']);
    const usedEmail = await api.post('/auth/register', person(2, { email: 'ASHA1@example.com' }));
    expect([usedEmail.status, usedEmail.body.error.fields[0].field]).toEqual([409, 'email']);

    const bad = await api.post('/auth/register', person(3, { role: 'admin', phone: '12345', email: 'x', password: 'short' }));
    expect(bad.status).toBe(400);
    expect(bad.body.error.fields.map((f: { field: string }) => f.field).toSorted()).toEqual(['email', 'password', 'phone', 'role']);
    expect((await api.post('/auth/register', person(3, { password: 'Password12345' }))).body.error.fields[0].field).toBe('password');
    expect((await api.post('/auth/register', person(3, { acceptedPrivacyVersion: 'old' }))).status).toBe(400);
  });

  it('does not let a second registration take over the first', async () => {
    const victim = await api.post('/auth/register', person(4));
    await api.clearLimits();
    await api.post('/auth/register', person(4, { password: 'attacker chose this' }));
    // The victim types the newest text into their own page. It belongs to the other registration, so it must fail.
    const result = await api.post('/auth/otp/verify', { challengeId: victim.body.data.challengeId, code: api.codeFor(phoneOf(4)) });
    expect(result.status).toBe(410);
    expect((await api.one('SELECT status FROM users WHERE phone = ?', [phoneOf(4)]))?.status).toBe('pending');
  });

  it('creates one account when the same details arrive twice at once', async () => {
    const [a, b] = await Promise.all([
      api.post('/auth/register', person(5)),
      api.post('/auth/register', person(6, { email: 'asha5@example.com' })),
    ]);
    expect([a.status, b.status].every((status) => status === 201 || status === 409)).toBe(true);
    expect((await api.one("SELECT COUNT(*) AS n FROM users WHERE email = 'asha5@example.com'"))?.n).toBe(1);
  });

  it('says so when the text could not be sent, and allows another try at once', async () => {
    api.control.failSms = true;
    expect((await api.post('/auth/register', person(7))).body.error.code).toBe('CODE_NOT_SENT');
    api.control.failSms = false;
    expect((await api.post('/auth/register', person(7))).status).toBe(201);
  });
});

describe('one-time codes', () => {
  const ask = (destination: string, purpose = 'login') => api.post('/auth/otp/request', { destination, purpose });
  const enter = (challengeId: string, code: string) => api.post('/auth/otp/verify', { challengeId, code });

  it('signs in once with a code', async () => {
    const user = await api.addUser('rider');
    const { challengeId } = (await ask(user.phone)).body.data;
    const code = api.codeFor(user.phone)!;
    expect((await enter(challengeId, code)).body.data.dashboardPath).toBe('/rider/dashboard');
    expect((await enter(challengeId, code)).body.error.code).toBe('OTP_EXPIRED');
  });

  it('opens one session when the same code is sent twice at once', async () => {
    const user = await api.addUser('customer');
    const { challengeId } = (await ask(user.phone)).body.data;
    const code = api.codeFor(user.phone)!;
    const results = await Promise.all(Array.from({ length: 5 }, () => enter(challengeId, code)));
    expect(results.filter((res) => res.status === 200)).toHaveLength(1);
  });

  it('refuses a code after 5 minutes', async () => {
    const user = await api.addUser('customer');
    const { challengeId } = (await ask(user.phone)).body.data;
    await api.db.query('UPDATE otp_requests SET expires_at = NOW(3) WHERE public_id = ?', [challengeId]);
    const res = await enter(challengeId, api.codeFor(user.phone)!);
    expect([res.status, res.body.error.code]).toEqual([410, 'OTP_EXPIRED']);
  });

  it('stops after 5 wrong tries, even with the right code, and even when they arrive together', async () => {
    const user = await api.addUser('customer');
    const { challengeId } = (await ask(user.phone)).body.data;
    const code = api.codeFor(user.phone)!;
    await Promise.all(Array.from({ length: 8 }, () => enter(challengeId, wrong(code))));
    expect((await api.one('SELECT attempts FROM otp_requests WHERE public_id = ?', [challengeId]))?.attempts).toBe(5);
    expect((await enter(challengeId, code)).status).toBe(410);
  });

  it('cancels the earlier code when a new one is sent', async () => {
    const user = await api.addUser('customer');
    const first = (await ask(user.phone)).body.data.challengeId;
    const firstCode = api.codeFor(user.phone)!;
    await api.clearLimits();
    await ask(user.phone);
    expect((await enter(first, firstCode)).status).toBe(410);
  });

  it('makes people wait 30 seconds, and allows 5 codes an hour', async () => {
    const user = await api.addUser('customer');
    expect((await ask(user.phone)).status).toBe(200);
    const soon = await ask(user.phone);
    expect([soon.status, soon.body.error.code]).toEqual([429, 'OTP_LIMIT']);
    expect(Number(soon.headers['retry-after'])).toBeGreaterThan(0);
    const statuses = [];
    for (let i = 0; i < 5; i += 1) {
      const waits = await api.redis.keys('limit:code-wait*');
      if (waits.length) await api.redis.del(waits);
      statuses.push((await ask(user.phone)).status);
    }
    expect(statuses).toEqual([200, 200, 200, 200, 429]);
  });

  it('gives the same reply for a contact without an account, and sends nothing', async () => {
    const user = await api.addUser('customer');
    const real = await ask(user.email);
    const before = api.inbox.length;
    const unknown = await ask('nobody@example.com');
    expect(unknown.status).toBe(real.status);
    expect(Object.keys(unknown.body.data)).toEqual(Object.keys(real.body.data));
    expect(api.inbox).toHaveLength(before);
    const guess = await enter(unknown.body.data.challengeId, '123456');
    expect([guess.status, guess.body.error.code]).toEqual([400, 'OTP_INVALID']);
  });

  it('never sends a code to an email its owner has not confirmed', async () => {
    const user = await api.addUser('customer');
    await api.db.query('UPDATE users SET email_verified_at = NULL WHERE id = ?', [user.id]);
    await ask(user.email);
    await ask(user.email, 'reset_password');
    expect(api.codeFor(user.email)).toBeUndefined();
  });
});

describe('passwords', () => {
  const login = (identifier: string, password = PASSWORD) => api.post('/auth/login', { identifier, password });

  it('accepts the number or the email, and explains neither when wrong', async () => {
    const user = await api.addUser('customer');
    expect((await login(user.phone)).status).toBe(200);
    expect((await login(user.email.toUpperCase())).status).toBe(200);
    const wrongPassword = await login(user.email, 'not the password');
    const noAccount = await login('nobody@example.com');
    expect(wrongPassword.status).toBe(401);
    expect(noAccount.body.error).toEqual(wrongPassword.body.error);
  });

  it('locks for 15 minutes after 5 failures, known or unknown, and a code still works', async () => {
    const user = await api.addUser('customer');
    for (const identifier of [user.email, 'ghost@example.com']) {
      const statuses = [];
      for (let i = 0; i < 6; i += 1) statuses.push((await login(identifier, 'not the password')).status);
      expect(statuses).toEqual([401, 401, 401, 401, 401, 423]);
    }
    expect((await login(user.email)).status).toBe(423);

    const { challengeId } = (await api.post('/auth/otp/request', { destination: user.phone, purpose: 'login' })).body.data;
    expect((await api.post('/auth/otp/verify', { challengeId, code: api.codeFor(user.phone) })).status).toBe(200);
    expect((await login(user.email)).status).toBe(200);
  });

  it('stops one address that tries one password on many accounts', async () => {
    const answers = await Promise.all(Array.from({ length: 51 }, (_, index) => login(`person${index}@example.com`, 'summer2026!')));
    expect(answers.filter(({ status }) => status === 401)).toHaveLength(50);
    expect(answers.filter(({ status }) => status === 429)).toHaveLength(1);
    const user = await api.addUser('customer');
    expect((await login(user.email)).status).toBe(429); // the right password does not help while the address is stopped
  });

  it('counts failures that arrive together, then unlocks when the time is over', async () => {
    const user = await api.addUser('customer');
    await Promise.all(Array.from({ length: 10 }, () => login(user.email, 'not the password')));
    expect((await login(user.email)).status).toBe(423);
    await api.db.query('UPDATE users SET locked_until = NOW(3) WHERE id = ?', [user.id]);
    expect((await login(user.email)).status).toBe(200);
  });

  it('resets once, clears the lock and signs out every device', async () => {
    const user = await api.addUser('customer');
    const old = await api.signIn(user);
    const { challengeId } = (await api.post('/auth/otp/request', { destination: user.phone, purpose: 'reset_password' })).body.data;
    const grant = (await api.post('/auth/otp/verify', { challengeId, code: api.codeFor(user.phone) })).body.data;
    expect(grant.accessToken).toBeUndefined();
    expect((await api.get('/me', grant.resetToken)).status).toBe(401); // it is not a sign-in token

    const reset = { resetToken: grant.resetToken, newPassword: 'a different one 7' };
    const both = await Promise.all([api.post('/auth/password/reset', reset), api.post('/auth/password/reset', reset)]);
    expect(both.map((res) => res.status).toSorted()).toEqual([200, 410]);
    expect((await api.get('/me', old.token)).status).toBe(401);
    expect((await api.withCookie('/auth/refresh', old.cookie)).status).toBe(401);
    expect((await login(user.email)).status).toBe(401);
    expect((await login(user.email, 'a different one 7')).status).toBe(200);
  });

  it('changes with the current password, and keeps only this device signed in', async () => {
    const user = await api.addUser('customer');
    const [here, there] = [await api.signIn(user), await api.signIn(user)];
    const change = (currentPassword: string) =>
      request(api.app).put('/api/v1/me/password').set('Authorization', `Bearer ${here.token}`).send({ currentPassword, newPassword: 'a different one 7' });
    expect((await change('not the password')).body.error.fields[0].field).toBe('currentPassword');
    expect((await change(PASSWORD)).status).toBe(200);
    expect((await api.get('/me', here.token)).status).toBe(200);
    expect((await api.get('/me', there.token)).status).toBe(401);
  });

  it('refuses a suspended account, only after the right password, and ends its sessions', async () => {
    const user = await api.addUser('customer');
    const { token, cookie } = await api.signIn(user);
    await api.db.query("UPDATE users SET status = 'suspended' WHERE id = ?", [user.id]);
    expect((await login(user.email, 'not the password')).status).toBe(401);
    expect((await login(user.email)).body.error.code).toBe('ACCOUNT_SUSPENDED');
    expect((await api.get('/me', token)).status).toBe(403);
    expect((await api.withCookie('/auth/refresh', cookie)).status).toBe(401);
  });
});

describe('administrators', () => {
  it('need a password and then a code', async () => {
    const admin = await api.addUser('admin');
    const first = await api.post('/auth/login', { identifier: admin.email, password: PASSWORD });
    expect(first.status).toBe(202);
    expect(first.body.data.accessToken).toBeUndefined();
    expect(cookieIn(first)).toBeUndefined();
    const second = await api.post('/auth/otp/verify', { challengeId: first.body.data.challengeId, code: api.codeFor(admin.phone) });
    expect(second.body.data.dashboardPath).toBe('/admin/dashboard');
  });

  it('cannot use their phone alone to get in', async () => {
    const admin = await api.addUser('admin');
    await api.post('/auth/otp/request', { destination: admin.phone, purpose: 'login' });
    await api.post('/auth/otp/request', { destination: admin.phone, purpose: 'reset_password' });
    expect(api.codeFor(admin.phone)).toBeUndefined();
    await api.post('/auth/otp/request', { destination: admin.email, purpose: 'reset_password' });
    await vi.waitFor(() => expect(api.codeFor(admin.email)).toBeDefined());
  });
});

describe('sessions', () => {
  it('keeps the refresh token in a cookie that scripts and other sites cannot use', async () => {
    const { res } = await api.signIn(await api.addUser('customer'));
    const cookie = (res.headers['set-cookie'] as unknown as string[])[0]!;
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/SameSite=Strict/);
    expect(cookie).toMatch(/Path=\/api\/v1\/auth/);
    expect(res.headers['cache-control']).toBe('no-store');
    const row = await api.one('SELECT COUNT(*) AS n FROM user_sessions WHERE refresh_token_hash = ?', [cookie.split(/[=;]/)[1]!]);
    expect(row?.n).toBe(0); // only a hash is stored
  });

  it('gives a new token each time, and allows two tabs to refresh together', async () => {
    const { cookie } = await api.signIn(await api.addUser('customer'));
    const [a, b] = await Promise.all([api.withCookie('/auth/refresh', cookie), api.withCookie('/auth/refresh', cookie)]);
    expect([a.status, b.status]).toEqual([200, 200]);
    expect(new Set([cookie, cookieIn(a), cookieIn(b)]).size).toBe(3);
  });

  it('closes the session when a replaced token comes back later', async () => {
    const user = await api.addUser('customer');
    const { cookie } = await api.signIn(user);
    const next = await api.withCookie('/auth/refresh', cookie);
    await api.db.query('UPDATE user_sessions SET rotated_at = NOW(3) - INTERVAL 11 SECOND WHERE user_id = ? AND rotated_at IS NOT NULL', [user.id]);
    expect((await api.withCookie('/auth/refresh', cookie)).status).toBe(401);
    expect((await api.withCookie('/auth/refresh', cookieIn(next)!)).status).toBe(401);
    expect((await api.get('/me', next.body.data.accessToken)).status).toBe(401);
    expect((await api.one("SELECT COUNT(*) AS n FROM audit_logs WHERE action = 'session.reuse_detected' AND entity_id = ?", [user.id]))?.n).toBe(1);
  });

  it('signs out at once, and refuses another website', async () => {
    const { cookie, token } = await api.signIn(await api.addUser('customer'));
    const other = await api.withCookie('/auth/logout', cookie).set('Origin', 'https://other.example');
    expect(other.body.error.code).toBe('WRONG_ORIGIN');
    expect((await api.withCookie('/auth/logout', cookie)).status).toBe(200);
    expect((await api.get('/me', token)).status).toBe(401);
    expect((await api.withCookie('/auth/refresh', cookie)).status).toBe(401);
    expect((await api.post('/auth/logout')).status).toBe(200);
  });

  it('lists devices, and signs out only your own', async () => {
    const [user, stranger] = [await api.addUser('customer'), await api.addUser('customer')];
    const [here, there, theirs] = [await api.signIn(user), await api.signIn(user), await api.signIn(stranger)];
    await api.withCookie('/auth/refresh', here.cookie);
    const list = (await api.get('/auth/sessions', here.token)).body.data as { id: string; isCurrent: boolean }[];
    expect(list).toHaveLength(2);
    const remove = (id: string, token: string) => request(api.app).delete(`/api/v1/auth/sessions/${id}`).set('Authorization', `Bearer ${token}`);
    const other = list.find((device) => !device.isCurrent)!;
    expect((await remove(other.id, theirs.token)).status).toBe(404);
    expect((await remove(other.id, here.token)).status).toBe(200);
    expect((await api.get('/me', there.token)).status).toBe(401);
  });
});

describe('access between roles', () => {
  const roles = ['customer', 'pharmacy', 'rider', 'admin'] as const;

  it('keeps every role out of the other three areas', async () => {
    for (const role of roles) {
      const { token } = await api.signIn(await api.addUser(role));
      for (const area of roles) {
        const res = await api.get(`/${area}/anything`, token);
        // 404 means the check was passed and there is simply nothing at this address yet.
        expect([role, area, res.status]).toEqual([role, area, area === role ? 404 : 403]);
      }
    }
    for (const area of roles) expect((await api.get(`/${area}/anything`)).status).toBe(401);
  });

  it('refuses changed, expired and unsigned tokens', async () => {
    const { token } = await api.signIn(await api.addUser('customer'));
    const { sub, sid } = jwt.decode(token) as { sub: string; sid: string };
    const options = { subject: sub, issuer: 'pharmachoice', audience: 'access' };
    const secret = process.env.JWT_SECRET!;
    const bad = [
      jwt.sign({ sid }, 'another secret', options),
      jwt.sign({ sid }, secret, { ...options, expiresIn: -1 }),
      jwt.sign({ sid }, secret, { ...options, audience: 'password-reset' }),
      jwt.sign({ sid }, '', { ...options, algorithm: 'none' }),
    ];
    for (const forged of bad) expect((await api.get('/me', forged)).status).toBe(401);
    expect((await api.get('/me', jwt.sign({ sid }, secret, options))).status).toBe(200); // the control: only those changes mattered
  });

  it('applies a role change immediately', async () => {
    const user = await api.addUser('admin');
    const { token } = await api.signIn(user);
    await api.db.query("UPDATE user_roles SET role_id = (SELECT id FROM roles WHERE code = 'customer') WHERE user_id = ?", [user.id]);
    expect((await api.get('/admin/anything', token)).status).toBe(403);
  });
});

it('refuses sign-in, instead of dropping its limits, when Redis is down', async () => {
  const { createApp } = await import('../../src/app.js');
  const { Redis } = await import('ioredis');
  const { mockSms } = await import('../../src/services/integrations/sms/mock.js');
  const { mockEmail } = await import('../../src/services/integrations/email/mock.js');
  const dead = new Redis({ host: '127.0.0.1', port: 1, maxRetriesPerRequest: 0, retryStrategy: () => null });
  dead.on('error', () => undefined);
  const app = createApp({ db: api.db, redis: dead, sms: mockSms, email: mockEmail, push: api.push, storage: api.storage, payments: api.payments, live: api.live });
  const res = await request(app).post('/api/v1/auth/login').send({ identifier: '9000000001', password: PASSWORD });
  expect([res.status, res.body.error.code]).toEqual([503, 'SERVICE_UNAVAILABLE']);
  dead.disconnect();
});
