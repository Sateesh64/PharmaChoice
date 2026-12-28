import type { Request } from 'express';
import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import { RedisStore, type RedisReply } from 'rate-limit-redis';
import { env } from '../config/env.js';
import type { Dependencies } from '../types/dependencies.js';
import { AppError } from '../utils/errors.js';
import { readAccessToken } from '../utils/tokens.js';

/** People behind one address, as in an office or a mobile network, are counted one by one once they have signed in. */
function callerOf(req: Request): string {
  const token = /^Bearer (\S+)$/.exec(req.get('authorization') ?? '')?.[1];
  const claims = token ? readAccessToken(token) : undefined; // the signature is checked, so nobody can invent a person
  return claims ? `person:${claims.userId}` : `address:${ipKeyGenerator(req.ip ?? '')}`;
}
const addressOf = (req: Request) => ipKeyGenerator(req.ip ?? '');

export const limitCallers = (redis: Dependencies['redis'], limit = env.RATE_LIMIT_PER_MINUTE) => perMinute(redis, 'caller', limit, callerOf);
/** Wider, because many people can share an address. */
export const limitAddresses = (redis: Dependencies['redis'], limit = env.RATE_LIMIT_PER_ADDRESS) => perMinute(redis, 'address', limit, addressOf);

/** Counts are kept in Redis, so the limit holds across several API servers. */
function perMinute(redis: Dependencies['redis'], name: string, limit: number, keyGenerator: (req: Request) => string) {
  return rateLimit({
    windowMs: 60_000,
    limit,
    keyGenerator,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    // If Redis is down, keep serving. Sign-in has its own stricter limits, which refuse instead.
    passOnStoreError: true,
    store: new RedisStore({
      prefix: `rate:${name}:`,
      sendCommand: (command: string, ...args: string[]) => redis.call(command, ...args) as Promise<RedisReply>,
    }),
    handler: (_req, _res, next) => next(new AppError(429, 'RATE_LIMITED', 'Too many requests. Please wait a minute and try again')),
  });
}
