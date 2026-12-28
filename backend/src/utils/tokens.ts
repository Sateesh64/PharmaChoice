import jwt from 'jsonwebtoken';
import { authPolicy } from '../config/authPolicy.js';
import { env } from '../config/env.js';

const issuer = 'pharmachoice';
const algorithm = 'HS256';
type Audience = 'access' | 'password-reset' | 'admin-invitation' | 'local-file';

const sign = (claims: Record<string, string | number>, subject: string, audience: Audience, seconds: number) =>
  jwt.sign(claims, env.JWT_SECRET, { algorithm, issuer, audience, subject, expiresIn: seconds });

function read(token: string, audience: Audience): jwt.JwtPayload | undefined {
  try {
    const payload = jwt.verify(token, env.JWT_SECRET, { algorithms: [algorithm], issuer, audience });
    return typeof payload === 'object' ? payload : undefined;
  } catch {
    return undefined; // expired, changed, or made for another purpose
  }
}

/** Holds only who and which session. Roles are read from the database on every request, so changes apply at once. */
export const signAccessToken = (userId: string, sessionId: string) =>
  sign({ sid: sessionId }, userId, 'access', authPolicy.accessTokenMinutes * 60);

export function readAccessToken(token: string): { userId: string; sessionId: string; expiresAt: number } | undefined {
  const payload = read(token, 'access');
  if (!payload?.sub || typeof payload.sid !== 'string') return undefined;
  return { userId: payload.sub, sessionId: payload.sid, expiresAt: (payload.exp ?? 0) * 1000 };
}

/** The fingerprint changes with the password, which makes the token work only once. */
export const signResetToken = (userId: string, fingerprint: string) =>
  sign({ fp: fingerprint }, userId, 'password-reset', authPolicy.resetTokenMinutes * 60);

export function readResetToken(token: string): { userId: string; fingerprint: string } | undefined {
  const payload = read(token, 'password-reset');
  return payload?.sub && typeof payload.fp === 'string' ? { userId: payload.sub, fingerprint: payload.fp } : undefined;
}

/** Goes to the email of a new administrator. The fingerprint makes it work only once. */
export const signInvitation = (userId: string, fingerprint: string) => sign({ fp: fingerprint }, userId, 'admin-invitation', authPolicy.invitationHours * 3600);

export function readInvitation(token: string): { userId: string; fingerprint: string } | undefined {
  const payload = read(token, 'admin-invitation');
  return payload?.sub && typeof payload.fp === 'string' ? { userId: payload.sub, fingerprint: payload.fp } : undefined;
}

/** What a link to a locally stored file allows. S3 signs its own links. */
export interface FileToken {
  action: 'upload' | 'view';
  key: string;
  mimeType: string;
  sizeBytes: number;
}

export const signFileToken = ({ key, ...claims }: FileToken, seconds: number) => sign(claims, key, 'local-file', seconds);

export function readFileToken(token: string): FileToken | undefined {
  const payload = read(token, 'local-file');
  if (!payload?.sub || (payload.action !== 'upload' && payload.action !== 'view')) return undefined;
  return { action: payload.action, key: payload.sub, mimeType: String(payload.mimeType), sizeBytes: Number(payload.sizeBytes) };
}
