import type { Redis } from 'ioredis';

/** Empties Redis, but only the numbered database that is kept for tests. */
export async function emptyTestRedis(redis: Redis): Promise<void> {
  if (redis.options.db !== 15) throw new Error('Refusing to empty a Redis database that is not for tests');
  await redis.flushdb();
}
