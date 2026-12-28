import { createHash, createHmac } from 'node:crypto';
import { sameHash } from '../../../utils/crypto.js';

/** Cashfree's scheme: the time and the exact body, signed with the secret key. The simulator uses the same one. */
export const signWebhook = (timestamp: string, rawBody: Buffer | string, secret: string) =>
  createHmac('sha256', secret).update(timestamp).update(rawBody).digest('base64');

export const isSigned = (rawBody: Buffer, timestamp: string | undefined, signature: string | undefined, secret: string) =>
  Boolean(timestamp && signature && sameHash(signature, signWebhook(timestamp, rawBody, secret)));

/** Names a message that has no ID of its own. The same bytes always get the same name. */
export const bodyId = (rawBody: Buffer) => `sha256:${createHash('sha256').update(rawBody).digest('hex')}`;
