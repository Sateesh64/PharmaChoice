import type { Redis } from 'ioredis';
import { logger } from '../config/logger.js';
import { AppError } from '../utils/errors.js';
import { keyedHash } from '../utils/crypto.js';

export interface Limit {
  name: string;
  /** Who or what is limited. Stored only as a keyed hash, because it is often a phone number. */
  subject: string;
  max: number;
  seconds: number;
}

const keyOf = (limit: Pick<Limit, 'name' | 'subject'>) => `limit:${limit.name}:${keyedHash(limit.subject)}`;

/** This protection must not disappear when Redis does, so these checks refuse instead of letting the request through. */
async function orRefuse<T>(work: Promise<T>): Promise<T> {
  try {
    return await work;
  } catch (error) {
    logger.error({ err: error }, 'Limits could not be checked');
    throw new AppError(503, 'SERVICE_UNAVAILABLE', 'This is not available right now. Please try again in a minute');
  }
}

/** Counts one use and returns how many uses are over the limit, with the seconds until it resets. */
export async function countUse(redis: Redis, limit: Limit): Promise<{ exceeded: boolean; resetSeconds: number }> {
  const key = keyOf(limit);
  const replies = await orRefuse(redis.multi().incr(key).expire(key, limit.seconds, 'NX').ttl(key).exec());
  const [count, , ttl] = (replies ?? []).map((reply) => Number(reply[1]));
  return { exceeded: (count ?? 0) > limit.max, resetSeconds: Math.max(ttl ?? limit.seconds, 1) };
}

export async function clearUse(redis: Redis, limit: Pick<Limit, 'name' | 'subject'>): Promise<void> {
  await orRefuse(redis.del(keyOf(limit)));
}

/** Counts one use and refuses once the limit is passed. */
export async function limitUse(redis: Redis, limit: Limit): Promise<void> {
  const use = await countUse(redis, limit);
  if (use.exceeded) {
    throw new AppError(429, 'RATE_LIMITED', 'You have done this many times. Please wait a while and try again', undefined, use.resetSeconds);
  }
}
