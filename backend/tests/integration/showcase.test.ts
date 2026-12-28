import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { PASSWORD, startApi } from '../helpers/api.js';

// Set before the settings are read. Every test file reads them anew.
vi.hoisted(() => {
  process.env.DEMO_MODE = 'true';
  process.env.SHOWCASE_MODE = 'true';
});

let api: Awaited<ReturnType<typeof startApi>>;
beforeAll(async () => {
  api = await startApi();
}, 60_000);
beforeEach(() => api.clearLimits());
afterAll(() => api.stop());

const change = (method: 'put' | 'patch' | 'delete' | 'post', path: string, token: string, body: object = {}) =>
  request(api.app)[method](`/api/v1${path}`).set('Authorization', `Bearer ${token}`).send(body);

/** A shared demo account, as the command makes it. */
async function demo(role: 'customer' | 'pharmacy' | 'rider' | 'admin') {
  const user = await api.addUser(role);
  await api.db.query('UPDATE users SET email = ?, email_verified_at = NOW(3) WHERE id = ?', [`${role}@example.com`, user.id]);
  return { ...user, email: `${role}@example.com` };
}

describe('the public showcase', () => {
  it('shows the code of an administrator, also when many visitors ask at once', async () => {
    await demo('admin');
    for (let visitor = 0; visitor < 7; visitor += 1) {
      const sent = await api.post('/auth/login', { identifier: 'admin@example.com', password: PASSWORD });
      expect(sent.status).toBe(202);
      const done = await api.post('/auth/otp/verify', { challengeId: sent.body.data.challengeId, code: sent.body.data.testCode });
      expect(done.body.data.dashboardPath).toBe('/admin/dashboard');
    }
  });

  it('keeps shared accounts open and unchanged', async () => {
    const user = await demo('customer');
    const { token } = await api.signIn(user);
    const newPassword = 'Quiet-Lamp-7291';
    const refused = [
      await change('put', '/me/password', token, { currentPassword: PASSWORD, newPassword }),
      await change('patch', '/me', token, { fullName: 'Somebody Else' }),
      await change('post', '/me/contact-change', token, { email: 'new@example.com', currentPassword: PASSWORD }),
    ];
    for (const res of refused) expect([res.status, res.body.error.code]).toEqual([403, 'SHOWCASE_ONLY']);

    const sent = await api.post('/auth/otp/request', { destination: 'customer@example.com', purpose: 'reset_password' });
    const grant = await api.post('/auth/otp/verify', { challengeId: sent.body.data.challengeId, code: sent.body.data.testCode });
    expect((await api.post('/auth/password/reset', { resetToken: grant.body.data.resetToken, newPassword })).body.error.code).toBe('SHOWCASE_ONLY');

    for (let tries = 0; tries < 6; tries += 1) await api.post('/auth/login', { identifier: 'customer@example.com', password: 'not this one' });
    expect((await api.post('/auth/login', { identifier: 'customer@example.com', password: PASSWORD })).status).toBe(200);
  });

  it('hides where other visitors are, and does not let one sign out another', async () => {
    const user = await demo('rider');
    const mine = await api.signIn(user);
    await api.signIn(user);
    const devices = (await api.get('/auth/sessions', mine.token)).body.data as { id: string; ipAddress: string | null; isCurrent: boolean }[];
    expect(devices.map((device) => device.ipAddress)).toEqual([null, null]);
    const other = devices.find((device) => !device.isCurrent)!;
    expect((await change('delete', `/auth/sessions/${other.id}`, mine.token)).body.error.code).toBe('SHOWCASE_ONLY');
  });

  it('leaves an account of your own alone', async () => {
    const { token } = await api.signIn(await api.addUser('customer'));
    expect((await change('patch', '/me', token, { fullName: 'Asha Rao' })).status).toBe(200);
  });
});
