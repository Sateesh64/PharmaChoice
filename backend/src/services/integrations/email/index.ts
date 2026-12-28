import { env } from '../../../config/env.js';
import type { EmailProvider } from './interface.js';
import { mockEmail } from './mock.js';
import { createSmtp } from './smtp.js';

export const createEmail = (): EmailProvider =>
  env.EMAIL_PROVIDER === 'mock'
    ? mockEmail
    : createSmtp({
        host: env.SMTP_HOST,
        port: env.SMTP_PORT,
        isSecure: env.SMTP_SECURE,
        user: env.SMTP_USER,
        password: env.SMTP_PASSWORD,
        from: env.EMAIL_FROM,
        allowPlain: env.SMTP_ALLOW_PLAIN,
      });
