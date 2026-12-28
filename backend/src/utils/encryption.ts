import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { env } from '../config/env.js';

const key = () => Buffer.from(env.DATA_ENCRYPTION_KEY, 'hex');

/**
 * AES-256-GCM. The result holds the random start value, the check value and the encrypted text.
 * The owner is part of the check, so a value copied to another owner's row can no longer be read.
 */
export function encrypt(text: string, owner: string): Buffer {
  const start = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key(), start).setAAD(Buffer.from(owner));
  const encrypted = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
  return Buffer.concat([start, cipher.getAuthTag(), encrypted]);
}

export function decrypt(value: Buffer, owner: string): string {
  const decipher = createDecipheriv('aes-256-gcm', key(), value.subarray(0, 12)).setAAD(Buffer.from(owner)).setAuthTag(value.subarray(12, 28));
  return Buffer.concat([decipher.update(value.subarray(28)), decipher.final()]).toString('utf8');
}
