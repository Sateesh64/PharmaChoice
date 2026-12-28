import { pino } from 'pino';
import { env } from './env.js';

/** Fields listed here are removed before a log line is written, at the top level and one level down. */
const secretFields = ['password', 'newPassword', 'currentPassword', 'code', 'otp', 'token', 'accessToken', 'refreshToken', 'resetToken'];

export const logger = pino({
  level: env.LOG_LEVEL,
  redact: {
    paths: [
      'req.headers.authorization',
      'req.headers.cookie',
      'res.headers["set-cookie"]',
      ...secretFields.flatMap((field) => [field, `*.${field}`]),
    ],
    censor: '[removed]',
  },
  ...(env.NODE_ENV === 'development' ? { transport: { target: 'pino-pretty', options: { ignore: 'pid,hostname', singleLine: true } } } : {}),
});
