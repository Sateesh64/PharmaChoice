import { ulid } from 'ulid';
import { authPolicy } from '../config/authPolicy.js';
import { logger } from '../config/logger.js';
import { insertAudit } from '../repositories/audit.repository.js';
import {
  closeSession,
  insertSession,
  listDevices,
  lockSessionByToken,
  markReplaced,
  type Device,
} from '../repositories/session.repository.js';
import { findUserById } from '../repositories/user.repository.js';
import type { Client, Identity, User } from '../types/auth.js';
import type { Dependencies, Queryable } from '../types/dependencies.js';
import { hashToken, randomToken } from '../utils/crypto.js';
import { AppError, notFound } from '../utils/errors.js';
import { signAccessToken } from '../utils/tokens.js';
import { withTransaction } from '../utils/transaction.js';
import { dashboardPath, publicUser, type PublicUser } from './user.view.js';
import { protectDemoAccount, visibleIp } from './showcase.service.js';

export interface SessionReply {
  accessToken: string;
  expiresInSeconds: number;
  user: PublicUser;
  dashboardPath: string;
}

export interface OpenedSession {
  reply: SessionReply;
  /** Goes only into the HTTP-only cookie, never into the reply body. */
  refreshToken: string;
}

async function issue(tx: Queryable, user: User, sessionId: string, client: Client): Promise<OpenedSession> {
  const refreshToken = randomToken();
  await insertSession(tx, user.id, sessionId, hashToken(refreshToken), client);
  return {
    refreshToken,
    reply: {
      accessToken: signAccessToken(user.publicId, sessionId),
      expiresInSeconds: authPolicy.accessTokenMinutes * 60,
      user: publicUser(user),
      dashboardPath: dashboardPath(user),
    },
  };
}

export const openSession = (tx: Queryable, user: User, client: Client) => issue(tx, user, ulid(), client);

const sessionEnded = () => new AppError(401, 'SESSION_REVOKED', 'Your session has ended. Please sign in again');

/**
 * Swaps a refresh token for a new pair. Each token works once. If a replaced token comes back later, someone has
 * a copy of it, so the whole session is closed for both of them.
 */
export async function refreshSession({ db }: Dependencies, refreshToken: string | undefined, client: Client): Promise<OpenedSession> {
  if (!refreshToken) throw sessionEnded();
  const opened = await withTransaction(db, async (tx) => {
    const session = await lockSessionByToken(tx, hashToken(refreshToken));
    if (!session || session.isClosed) return undefined;
    if (session.isReplaced && !session.isWithinGrace) {
      await closeSession(tx, session.userId, session.sessionId);
      await insertAudit(tx, { actorId: null, action: 'session.reuse_detected', entityType: 'user', entityId: session.userId, ip: client.ip });
      logger.warn({ sessionId: session.sessionId }, 'A replaced refresh token was used again, so the session was closed');
      return undefined;
    }
    const user = await findUserById(tx, session.userId);
    if (user?.status !== 'active') return undefined;
    await markReplaced(tx, session.id);
    return issue(tx, user, session.sessionId, client);
  });
  if (!opened) throw sessionEnded();
  return opened;
}

/** Signing out always succeeds for the person, even if the session had already ended. */
export async function endSession({ db }: Dependencies, refreshToken: string | undefined): Promise<void> {
  if (!refreshToken) return;
  await withTransaction(db, async (tx) => {
    const session = await lockSessionByToken(tx, hashToken(refreshToken));
    if (session) await closeSession(tx, session.userId, session.sessionId);
  });
}

export async function getDevices({ db }: Dependencies, identity: Identity): Promise<(Device & { isCurrent: boolean })[]> {
  const devices = await listDevices(db, identity.user.id);
  return devices.map((device) => ({ ...device, ipAddress: visibleIp(device.ipAddress), isCurrent: device.id === identity.sessionId }));
}

export async function endDevice({ db }: Dependencies, identity: Identity, sessionId: string): Promise<void> {
  if (sessionId !== identity.sessionId) protectDemoAccount(identity.user.email); // it belongs to another visitor
  if (!(await closeSession(db, identity.user.id, sessionId))) throw notFound('This device is already signed out');
}
