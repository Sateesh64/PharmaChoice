import type { RowDataPacket } from 'mysql2/promise';
import type { Express } from 'express';
import request from 'supertest';
import { ulid } from 'ulid';
import { createApp } from '../../src/app.js';
import { createPool } from '../../src/config/database.js';
import { createRedis } from '../../src/config/redis.js';
import { applyFolder } from '../../src/database/migrator.js';
import { activateUser, insertUser, setOnlyRole } from '../../src/repositories/user.repository.js';
import { hashPassword } from '../../src/services/password.service.js';
import type { EmailProvider } from '../../src/services/integrations/email/interface.js';
import type { PushMessage, PushProvider } from '../../src/services/integrations/push/interface.js';
import { createSimulator } from '../../src/services/integrations/payment/simulator.js';
import type { SmsProvider } from '../../src/services/integrations/sms/interface.js';
import { localFiles } from '../../src/services/integrations/storage/local.js';
import { handleEvents } from '../../src/services/event.service.js';
import { sendWaiting } from '../../src/services/notification.service.js';
import type { LiveAudience, LiveGateway } from '../../src/sockets/interface.js';
import type { Role } from '../../src/types/auth.js';
import { emptyTestDatabase, migrationsFolder, openConnection, seedsFolder } from './database.js';
import { emptyTestRedis } from './redis.js';

export const PASSWORD = 'correct horse 42';

/** A running API with a clean database, and an inbox that catches every text and email instead of sending it. */
export async function startApi() {
  const connection = await openConnection();
  await emptyTestDatabase(connection);
  await applyFolder(connection, migrationsFolder, 'migration');
  await applyFolder(connection, seedsFolder, 'seed');
  await connection.end();

  const db = createPool();
  const redis = createRedis();
  await emptyTestRedis(redis);

  const inbox: { to: string; code: string; text?: string }[] = [];
  const control = { failSms: false, loseWebhooks: false, failEmail: false, failPush: false };
  const pushed: PushMessage[] = [];
  const push: PushProvider = {
    isTest: true,
    send: async (message) => {
      if (control.failPush) throw new Error('Firebase is down');
      if (message.token.startsWith('gone')) return 'gone';
      pushed.push(message);
      return 'sent';
    },
  };
  /** Everything that open pages would have been told, in order. */
  const spoken: { to: LiveAudience; name: string; message: Record<string, unknown> }[] = [];
  const disconnected: Parameters<LiveGateway['disconnect']>[0][] = [];
  const live: LiveGateway = {
    send: async (to, name, message) => void spoken.push({ to, name, message }),
    disconnect: async (who) => void disconnected.push(who),
  };
  /** Payment messages go through the real route, as if they came over the network. */
  const deliveries: Promise<unknown>[] = [];
  const payments = createSimulator(redis, async ({ body, headers }) => {
    if (control.loseWebhooks) return;
    const delivery = request(app).post('/webhooks/payments/mock').set(headers).send(body).then(() => undefined);
    deliveries.push(delivery);
    await delivery;
  });
  const sms: SmsProvider = {
    isTest: true,
    send: async (message) => {
      if (control.failSms) throw new Error('operator is down');
      inbox.push({ to: message.to, code: message.template === 'one_time_code' ? message.values.code : message.template });
    },
  };
  const email: EmailProvider = {
    isTest: true,
    send: async ({ to, text }) => {
      if (control.failEmail) throw new Error('mail server is down');
      inbox.push({ to, code: /\d{6}/.exec(text)?.[0] ?? 'notice', text });
    },
  };
  const app: Express = createApp(
    { db, redis, sms, email, push, storage: localFiles, payments, live },
    { rateLimitPerMinute: 100_000, rateLimitPerAddress: 100_000 },
  );

  let next = 0;
  /** Adds a confirmed account directly, and returns its contacts. */
  const addUser = async (role: Role) => {
    next += 1;
    const person = { fullName: `Test ${role}`, phone: `+9198${String(next).padStart(8, '0')}`, email: `${role}${next}@example.com` };
    const id = await insertUser(db, { publicId: ulid(), ...person, passwordHash: await hashPassword(PASSWORD) });
    await activateUser(db, id);
    await db.query('UPDATE users SET email_verified_at = NOW(3) WHERE id = ?', [id]);
    await setOnlyRole(db, id, role);
    return { id, ...person };
  };

  const post = (path: string, body: object = {}) => request(app).post(`/api/v1${path}`).send(body);
  const codeFor = (to: string) => inbox.findLast((message) => message.to === to)?.code;

  /** Signs in the way a person would, including an administrator's second step. */
  const signIn = async (user: { phone: string; email: string }) => {
    let res = await post('/auth/login', { identifier: user.email, password: PASSWORD });
    if (res.status === 202) res = await post('/auth/otp/verify', { challengeId: res.body.data.challengeId, code: codeFor(user.phone) });
    return { token: res.body.data.accessToken as string, cookie: cookieIn(res)!, res };
  };

  return {
    app,
    db,
    redis,
    inbox,
    control,
    storage: localFiles,
    sms,
    email,
    push,
    live,
    payments,
    pushed,
    spoken,
    disconnected,
    /** Tells people about everything that happened so far, as the running API does by itself. */
    tell: () => handleEvents({ db, live }),
    sendWaiting: () => sendWaiting({ db, push, email }),
    /** Resolves when every payment message that was sent so far has been answered. */
    delivered: () => Promise.all(deliveries),
    post,
    codeFor,
    addUser,
    signIn,
    get: (path: string, token?: string) => {
      const call = request(app).get(`/api/v1${path}`);
      return token ? call.set('Authorization', `Bearer ${token}`) : call;
    },
    withCookie: (path: string, cookie: string) => post(path).set('Cookie', cookie),
    clearLimits: () => emptyTestRedis(redis),
    one: async (sql: string, values: (string | number)[] = []) => (await db.query<RowDataPacket[]>(sql, values))[0][0],
    stop: async () => {
      await emptyTestRedis(redis);
      await db.end();
      redis.disconnect();
    },
  };
}

/** The refresh cookie from a reply, as "name=value". */
export function cookieIn(res: request.Response): string | undefined {
  const header = res.headers['set-cookie'] as unknown as string[] | undefined;
  return header?.find((cookie) => cookie.startsWith('pc_refresh='))?.split(';')[0];
}
