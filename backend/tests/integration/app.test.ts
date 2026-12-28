import { Redis } from 'ioredis';
import mysql from 'mysql2/promise';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { emptyTestRedis } from '../helpers/redis.js';
import { createPool } from '../../src/config/database.js';
import { createRedis } from '../../src/config/redis.js';
import { mockEmail } from '../../src/services/integrations/email/mock.js';
import { mockPush } from '../../src/services/integrations/push/mock.js';
import { createSimulator } from '../../src/services/integrations/payment/simulator.js';
import { localFiles } from '../../src/services/integrations/storage/local.js';
import { mockSms } from '../../src/services/integrations/sms/mock.js';
import { signAccessToken } from '../../src/utils/tokens.js';

const db = createPool();
const redis = createRedis();
const live = { send: async () => undefined, disconnect: async () => undefined };
const messages = { sms: mockSms, email: mockEmail, push: mockPush, storage: localFiles, payments: createSimulator(redis), live };
const app = createApp({ db, redis, ...messages });

const clearLimits = () => emptyTestRedis(redis);

beforeAll(clearLimits);
afterAll(async () => {
  await clearLimits();
  await db.end();
  redis.disconnect();
});

describe('health', () => {
  it('reads MySQL and Redis', async () => {
    const res = await request(app).get('/health');
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ status: 'ok', checks: { database: 'up', redis: 'up' } });
    expect(res.headers['cache-control']).toBe('no-store');
  });

  it('answers 503 and says which part is down, without details', async () => {
    const deadDb = mysql.createPool({ host: '127.0.0.1', port: 1, user: 'nobody', connectTimeout: 500 });
    const deadRedis = new Redis({ host: '127.0.0.1', port: 1, maxRetriesPerRequest: 0, retryStrategy: () => null });
    deadRedis.on('error', () => undefined);
    const broken = createApp({ db: deadDb, redis: deadRedis, ...messages });
    const res = await request(broken).get('/health');
    expect(res.status).toBe(503);
    expect(res.body.data).toEqual({ status: 'degraded', checks: { database: 'down', redis: 'down' } });
    expect(JSON.stringify(res.body)).not.toMatch(/ECONNREFUSED|127\.0\.0\.1/);
    expect((await request(broken).get('/health/live')).status).toBe(200);
    await deadDb.end();
    deadRedis.disconnect();
  });
});

describe('protection', () => {
  it('allows only the listed website', async () => {
    const own = await request(app).get('/health').set('Origin', 'http://localhost:5173');
    expect(own.headers['access-control-allow-origin']).toBe('http://localhost:5173');
    const other = await request(app).get('/health').set('Origin', 'https://other.example');
    expect(other.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('sets security headers and hides the framework name', async () => {
    const res = await request(app).get('/health');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['content-security-policy']).toBeDefined();
    expect(res.headers['x-powered-by']).toBeUndefined();
  });

  it('limits requests from one address, counted in Redis', async () => {
    await clearLimits();
    const limited = createApp({ db, redis, ...messages }, { rateLimitPerMinute: 2 });
    const statuses = [];
    for (let i = 0; i < 3; i += 1) statuses.push((await request(limited).get('/api/v1/nothing')).status);
    expect(statuses).toEqual([404, 404, 429]);
    expect((await request(limited).get('/health')).status).toBe(200);
  });

  it('counts signed-in people behind one address one by one, up to a limit for the address', async () => {
    await clearLimits();
    const limited = createApp({ db, redis, ...messages }, { rateLimitPerMinute: 1, rateLimitPerAddress: 4 });
    const call = async (token: string) => (await request(limited).get('/api/v1/nothing').set('Authorization', `Bearer ${token}`)).status;
    const [asha, ravi, meena] = ['asha', 'ravi', 'meena'].map((name) => signAccessToken(name, 'any'));
    expect([await call(asha!), await call(ravi!), await call(asha!)]).toEqual([404, 404, 429]);
    expect(await call(`${asha}x`)).toBe(404); // not a real token, so it counts for the address
    expect(await call(meena!)).toBe(429);
  });
});
