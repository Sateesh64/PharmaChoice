import type { RequestHandler, Response } from 'express';
import { findUserInSession } from '../repositories/user.repository.js';
import type { Identity, Role } from '../types/auth.js';
import type { Dependencies } from '../types/dependencies.js';
import { AppError } from '../utils/errors.js';
import { readAccessToken } from '../utils/tokens.js';

const notSignedIn = () => new AppError(401, 'NOT_SIGNED_IN', 'Please sign in');

/** Proves who is calling. The database is read each time, so a suspension or sign-out takes effect at once. */
export const authenticate =
  ({ db }: Dependencies): RequestHandler =>
  async (req, res, next) => {
    const token = /^Bearer (\S+)$/.exec(req.get('authorization') ?? '')?.[1];
    const claims = token ? readAccessToken(token) : undefined;
    if (!claims) throw notSignedIn();
    const user = await findUserInSession(db, claims.userId, claims.sessionId);
    if (!user) throw notSignedIn();
    if (user.status !== 'active') throw new AppError(403, 'ACCOUNT_SUSPENDED', 'This account is suspended. Please contact support');
    res.locals.identity = { user, sessionId: claims.sessionId } satisfies Identity;
    next();
  };

/** Use after authenticate. Ownership of a particular order or file is checked later, in the service. */
export const requireRole =
  (...allowed: Role[]): RequestHandler =>
  (_req, res, next) => {
    if (!currentIdentity(res).user.roles.some((role) => allowed.includes(role))) throw new AppError(403, 'WRONG_ROLE', 'Your account cannot use this area');
    next();
  };

export function currentIdentity(res: Response): Identity {
  const identity = res.locals.identity as Identity | undefined;
  if (!identity) throw notSignedIn();
  return identity;
}
