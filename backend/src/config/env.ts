import 'dotenv/config';
import { z } from 'zod';

const secret = z.string().min(32, 'Needs at least 32 random characters. Run: npm run setup');
/** "1:secret" or, after a change, "1:old secret,2:new secret". The number is saved with each printed code. */
const versionedSecrets = z
  .string()
  .regex(/^\d{1,4}:[^\s,:]{32,}(,\d{1,4}:[^\s,:]{32,})*$/, 'Must look like 1:secret, with at least 32 random characters. Run: npm run setup')
  .transform((value) => new Map(value.split(',').map((part) => [Number(part.split(':')[0]), part.split(':')[1]!] as const)));
const flag = z.enum(['true', 'false']).transform((value) => value === 'true');

export const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(4000),
    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
    CORS_ORIGINS: z
      .string()
      .transform((value) => value.split(',').map((origin) => origin.trim()).filter(Boolean))
      .pipe(z.array(z.url({ protocol: /^https?$/ })).min(1)),
    TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(5).default(0),
    DB_HOST: z.string().min(1),
    DB_PORT: z.coerce.number().int().min(1).max(65535).default(3306),
    DB_USER: z.string().min(1),
    DB_PASSWORD: z.string().min(1),
    DB_NAME: z.string().regex(/^\w+$/, 'Use only letters, digits and underscores'),
    DB_POOL_SIZE: z.coerce.number().int().min(1).max(100).default(10),
    DB_SSL: flag.default(false),
    REDIS_URL: z.url({ protocol: /^rediss?$/ }),
    /** False on servers that should only answer web requests. At least one server must run the background worker. */
    RUN_WORKER: flag.default(true),
    RATE_LIMIT_PER_MINUTE: z.coerce.number().int().min(1).default(300),
    RATE_LIMIT_PER_ADDRESS: z.coerce.number().int().min(1).default(3000),
    JWT_SECRET: secret,
    OTP_SECRET: secret,
    BCRYPT_COST: z.coerce.number().int().min(4).max(15).default(12),
    SMS_PROVIDER: z.enum(['mock']).default('mock'),
    EMAIL_PROVIDER: z.enum(['mock', 'smtp']).default('mock'),
    SMTP_HOST: z.string().default(''),
    SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(587),
    SMTP_SECURE: flag.default(false),
    SMTP_USER: z.string().default(''),
    SMTP_PASSWORD: z.string().default(''),
    /** For a mail catcher on your own computer, which has no encryption. */
    SMTP_ALLOW_PLAIN: flag.default(false),
    EMAIL_FROM: z.string().default(''),
    PUSH_PROVIDER: z.enum(['mock', 'fcm']).default('mock'),
    FCM_PROJECT_ID: z.string().default(''),
    FCM_CLIENT_EMAIL: z.string().default(''),
    /** One line, with \n written as two characters, as in the file of the service account. */
    FCM_PRIVATE_KEY: z
      .string()
      .default('')
      .transform((value) => value.replaceAll('\\n', '\n')),
    /** Where browsers reach this API. Used in links to locally stored files. */
    PUBLIC_API_ORIGIN: z.url({ protocol: /^https?$/ }).default('http://localhost:4000'),
    STORAGE_PROVIDER: z.enum(['local', 's3']).default('local'),
    S3_BUCKET: z.string().default(''),
    S3_REGION: z.string().default('ap-south-1'),
    S3_ENDPOINT: z.union([z.literal(''), z.url()]).default(''),
    /** Where people open the website. The payment gateway sends them back there. */
    PUBLIC_WEB_ORIGIN: z.url({ protocol: /^https?$/ }).default('http://localhost:5173'),
    PAYMENT_PROVIDER: z.enum(['mock', 'cashfree']).default('mock'),
    CASHFREE_MODE: z.enum(['sandbox', 'production']).default('sandbox'),
    CASHFREE_APP_ID: z.string().default(''),
    CASHFREE_SECRET_KEY: z.string().default(''),
    /** Encrypts bank account numbers. */
    DATA_ENCRYPTION_KEY: z.string().regex(/^[0-9a-f]{64}$/, 'Needs 64 hexadecimal characters. Run: npm run setup'),
    /** Signs the QR codes of pharmacies. */
    QR_SECRETS: versionedSecrets,
    DEMO_MODE: flag.default(false),
    /**
     * A public site where everyone may use the demo accounts. Shows the sign-in codes on the page and protects the demo
     * accounts from changes that would keep the next visitor out. Only for invented data.
     */
    SHOWCASE_MODE: flag.default(false),
  })
  .superRefine((value, context) => {
    const problem = (path: string, message: string) => context.addIssue({ code: 'custom', path: [path], message });
    if (value.JWT_SECRET === value.OTP_SECRET) problem('OTP_SECRET', 'Must differ from JWT_SECRET');
    if (value.SHOWCASE_MODE) {
      if (!value.DEMO_MODE) problem('SHOWCASE_MODE', 'Needs DEMO_MODE=true, because it shows sign-in codes to everyone');
      for (const name of ['SMS_PROVIDER', 'EMAIL_PROVIDER', 'PUSH_PROVIDER', 'PAYMENT_PROVIDER'] as const) {
        if (value[name] !== 'mock') problem(name, 'Must be mock when SHOWCASE_MODE is on, so that no visitor can reach a real person or move money');
      }
    }
    if (value.STORAGE_PROVIDER === 's3' && !value.S3_BUCKET) problem('S3_BUCKET', 'Is needed when STORAGE_PROVIDER is s3');
    if (value.EMAIL_PROVIDER === 'smtp') {
      if (!value.SMTP_HOST) problem('SMTP_HOST', 'Is needed when EMAIL_PROVIDER is smtp');
      if (!value.EMAIL_FROM.includes('@')) problem('EMAIL_FROM', 'Needs the sender, for example PharmaChoice <no-reply@example.com>');
    }
    if (value.PUSH_PROVIDER === 'fcm') {
      if (!value.FCM_PROJECT_ID) problem('FCM_PROJECT_ID', 'Is needed when PUSH_PROVIDER is fcm');
      if (!value.FCM_CLIENT_EMAIL) problem('FCM_CLIENT_EMAIL', 'Is needed when PUSH_PROVIDER is fcm');
      if (!value.FCM_PRIVATE_KEY.includes('PRIVATE KEY')) problem('FCM_PRIVATE_KEY', 'Needs the private_key of the service account when PUSH_PROVIDER is fcm');
    }
    if (value.PAYMENT_PROVIDER === 'cashfree') {
      if (!value.CASHFREE_APP_ID) problem('CASHFREE_APP_ID', 'Is needed when PAYMENT_PROVIDER is cashfree');
      if (!value.CASHFREE_SECRET_KEY) problem('CASHFREE_SECRET_KEY', 'Is needed when PAYMENT_PROVIDER is cashfree');
    }
    if (value.NODE_ENV !== 'production') {
      if (value.CASHFREE_MODE === 'production') problem('CASHFREE_MODE', 'Real money may only move when NODE_ENV is production');
      return;
    }
    if (value.BCRYPT_COST < 12) problem('BCRYPT_COST', 'Must be 12 or more in production');
    if (value.SMTP_ALLOW_PLAIN) problem('SMTP_ALLOW_PLAIN', 'Must be false in production, because emails would travel unencrypted');
    if (value.DEMO_MODE) return;
    for (const name of ['PUBLIC_API_ORIGIN', 'PUBLIC_WEB_ORIGIN'] as const) {
      if (!value[name].startsWith('https:')) problem(name, 'Must start with https:// in production, because sign-ins travel over it');
    }
    // A simulated service must never look like a real one to real customers.
    if (value.SMS_PROVIDER === 'mock') problem('SMS_PROVIDER', 'Is simulated. Connect a real provider, or set DEMO_MODE=true for a demonstration');
    if (value.EMAIL_PROVIDER === 'mock') problem('EMAIL_PROVIDER', 'Is simulated. Connect a real provider, or set DEMO_MODE=true for a demonstration');
    if (value.PUSH_PROVIDER === 'mock') problem('PUSH_PROVIDER', 'Is simulated. Connect Firebase, or set DEMO_MODE=true for a demonstration');
    if (value.PAYMENT_PROVIDER === 'mock') problem('PAYMENT_PROVIDER', 'Is simulated. Connect a real provider, or set DEMO_MODE=true for a demonstration');
    if (value.PAYMENT_PROVIDER === 'cashfree' && value.CASHFREE_MODE === 'sandbox') {
      problem('CASHFREE_MODE', 'Is the test system. Use production, or set DEMO_MODE=true for a demonstration');
    }
    if (value.STORAGE_PROVIDER === 'local') problem('STORAGE_PROVIDER', 'Keeps files on this server. Use s3, or set DEMO_MODE=true for a demonstration');
  });

export type Env = z.infer<typeof envSchema>;

/** Reads the settings once at start-up. A missing or wrong value stops the app and names the setting, never its value. */
export function parseEnv(source: Record<string, string | undefined>): Env {
  const result = envSchema.safeParse(source);
  if (!result.success) {
    const problems = result.error.issues.map((issue) => `  ${issue.path.join('.')}: ${issue.message}`);
    throw new Error(`Settings are missing or wrong. Check backend/.env\n${problems.join('\n')}`);
  }
  return result.data;
}

export const env = parseEnv(process.env);
