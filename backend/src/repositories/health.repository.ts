import type { Dependencies } from '../types/dependencies.js';

export async function pingDatabase(db: Dependencies['db']): Promise<void> {
  await db.query('SELECT 1');
}

export async function pingRedis(redis: Dependencies['redis']): Promise<void> {
  await redis.ping();
}
