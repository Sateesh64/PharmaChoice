import { describe, expect, it } from 'vitest';
import { parseEnv } from '../../src/config/env.js';

const valid = {
  CORS_ORIGINS: 'http://localhost:5173, https://demo.example',
  DB_HOST: '127.0.0.1',
  DB_USER: 'app',
  DB_PASSWORD: 'secret-value',
  DB_NAME: 'pharmachoice',
  REDIS_URL: 'redis://127.0.0.1:6379',
  JWT_SECRET: 'a'.repeat(32),
  OTP_SECRET: 'b'.repeat(32),
  DATA_ENCRYPTION_KEY: 'c1'.repeat(32),
  QR_SECRETS: `1:${'d'.repeat(32)}`,
};

describe('settings', () => {
  it('applies defaults and splits the allowed origins', () => {
    const env = parseEnv(valid);
    expect(env.PORT).toBe(4000);
    expect(env.DB_SSL).toBe(false);
    expect(env.CORS_ORIGINS).toEqual(['http://localhost:5173', 'https://demo.example']);
  });

  it('reads "false" as false', () => {
    expect(parseEnv({ ...valid, DB_SSL: 'false' }).DB_SSL).toBe(false);
    expect(parseEnv({ ...valid, DB_SSL: 'true' }).DB_SSL).toBe(true);
  });

  it('names a wrong setting without printing its value', () => {
    const read = () => parseEnv({ ...valid, DB_PASSWORD: undefined, REDIS_URL: 'http://user:hidden@host' });
    expect(read).toThrow(/DB_PASSWORD[\s\S]*REDIS_URL/);
    expect(read).not.toThrow(/hidden/);
  });

  it('refuses short or shared secrets', () => {
    expect(() => parseEnv({ ...valid, JWT_SECRET: 'short' })).toThrow(/JWT_SECRET/);
    expect(() => parseEnv({ ...valid, OTP_SECRET: valid.JWT_SECRET })).toThrow(/OTP_SECRET/);
  });

  it('refuses simulated services in production unless it is a demonstration', () => {
    const production = { ...valid, NODE_ENV: 'production' };
    expect(() => parseEnv(production)).toThrow(/SMS_PROVIDER[\s\S]*EMAIL_PROVIDER/);
    expect(() => parseEnv(production)).toThrow(/PUBLIC_API_ORIGIN: Must start with https/);
    expect(parseEnv({ ...production, DEMO_MODE: 'true' }).DEMO_MODE).toBe(true);
  });

  it('needs the keys of the payment gateway, and never moves real money by accident', () => {
    const cashfree = { ...valid, PAYMENT_PROVIDER: 'cashfree', CASHFREE_APP_ID: 'app', CASHFREE_SECRET_KEY: 'key' };
    expect(() => parseEnv({ ...cashfree, CASHFREE_SECRET_KEY: '' })).toThrow(/CASHFREE_SECRET_KEY/);
    expect(parseEnv(cashfree).CASHFREE_MODE).toBe('sandbox');
    expect(() => parseEnv({ ...cashfree, CASHFREE_MODE: 'production' })).toThrow(/CASHFREE_MODE/);
    const live = { ...cashfree, NODE_ENV: 'production' };
    expect(() => parseEnv(live)).toThrow(/CASHFREE_MODE: Is the test system/);
    expect(() => parseEnv({ ...valid, NODE_ENV: 'production' })).toThrow(/PAYMENT_PROVIDER/);
  });

  it('allows the public showcase only for a demonstration without real services', () => {
    expect(() => parseEnv({ ...valid, SHOWCASE_MODE: 'true' })).toThrow(/Needs DEMO_MODE=true/);
    const showcase = { ...valid, SHOWCASE_MODE: 'true', DEMO_MODE: 'true' };
    expect(parseEnv(showcase).SHOWCASE_MODE).toBe(true);
    expect(() => parseEnv({ ...showcase, EMAIL_PROVIDER: 'smtp', SMTP_HOST: 'mail.example', EMAIL_FROM: 'a@example.com' })).toThrow(/EMAIL_PROVIDER: Must be mock/);
  });

  it('refuses a wildcard origin', () => {
    expect(() => parseEnv({ ...valid, CORS_ORIGINS: '*' })).toThrow(/CORS_ORIGINS/);
  });
});
