import { logger } from '../config/logger.js';
import { pingDatabase, pingRedis } from '../repositories/health.repository.js';
import type { Dependencies } from '../types/dependencies.js';

export type CheckResult = 'up' | 'down';

export interface Health {
  status: 'ok' | 'degraded';
  checks: { database: CheckResult; redis: CheckResult };
}

const TIME_LIMIT_MS = 2_000;

async function check(name: string, ping: () => Promise<void>): Promise<CheckResult> {
  let timer: NodeJS.Timeout | undefined;
  try {
    const tooSlow = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => reject(new Error('No answer in time')), TIME_LIMIT_MS);
    });
    await Promise.race([ping(), tooSlow]);
    return 'up';
  } catch (error) {
    // The reason goes to the log only. The public reply must not describe our servers.
    logger.error({ err: error, check: name }, 'Health check failed');
    return 'down';
  } finally {
    clearTimeout(timer);
  }
}

export async function getHealth({ db, redis }: Dependencies): Promise<Health> {
  const [database, cache] = await Promise.all([
    check('database', () => pingDatabase(db)),
    check('redis', () => pingRedis(redis)),
  ]);
  return { status: database === 'up' && cache === 'up' ? 'ok' : 'degraded', checks: { database, redis: cache } };
}
