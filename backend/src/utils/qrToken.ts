import { createHmac } from 'node:crypto';
import { env } from '../config/env.js';
import { randomToken, sameHash } from './crypto.js';

/** What is printed in a pharmacy's QR code: a random number, the version of the secret, and the signature. Nothing about the pharmacy. */
export interface QrIdentity {
  tokenId: string;
  keyVersion: number;
}

const PREFIX = 'PCQR';
const signatureOf = ({ tokenId, keyVersion }: QrIdentity, secret: string) =>
  createHmac('sha256', secret).update(`pharmacy-qr:${keyVersion}:${tokenId}`).digest('base64url');

/** Signed with the newest secret. Older secrets stay valid for codes that are already printed. */
export const newQrIdentity = (): QrIdentity => ({ tokenId: randomToken(), keyVersion: Math.max(...env.QR_SECRETS.keys()) });

export function qrTextOf(identity: QrIdentity): string {
  const secret = env.QR_SECRETS.get(identity.keyVersion);
  if (!secret) throw new Error(`QR_SECRETS has no secret with version ${identity.keyVersion}`);
  return [PREFIX, identity.keyVersion, identity.tokenId, signatureOf(identity, secret)].join('.');
}

/** Checks the signature before anything is looked up. Returns nothing for a text that this server did not sign. */
export function readQrText(text: string): QrIdentity | undefined {
  const match = /^PCQR\.(\d{1,4})\.([\w-]{43})\.([\w-]{43})$/.exec(text.trim());
  if (!match) return undefined;
  const identity = { keyVersion: Number(match[1]), tokenId: match[2]! };
  const secret = env.QR_SECRETS.get(identity.keyVersion);
  return secret && sameHash(match[3]!, signatureOf(identity, secret)) ? identity : undefined;
}
