import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { env } from '../config/env.js';

export const randomToken = () => randomBytes(32).toString('base64url');
export const randomCode = () => String(randomInt(0, 1_000_000)).padStart(6, '0');

/** For long random tokens. They cannot be guessed, so a plain hash is enough. */
export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

/** For short or guessable values such as codes and phone numbers. Useless to anyone without the server's secret. */
export const keyedHash = (value: string) => createHmac('sha256', env.OTP_SECRET).update(value).digest('hex');

export function sameHash(a: string, b: string): boolean {
  const [left, right] = [Buffer.from(a), Buffer.from(b)];
  return left.length === right.length && timingSafeEqual(left, right);
}
