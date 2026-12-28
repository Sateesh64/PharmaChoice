import { Redis } from 'ioredis';
import { env } from './env.js';
import { logger } from './logger.js';

export function createRedis(): Redis {
  const redis = new Redis(env.REDIS_URL, {
    connectTimeout: 5_000,
    maxRetriesPerRequest: 1, // answer a web request quickly instead of waiting for Redis to return
    retryStrategy: (attempt) => Math.min(attempt * 200, 5_000),
  });
  redis.on('error', (error) => logger.warn({ reason: error.message }, 'Redis connection problem'));
  return redis;
}
