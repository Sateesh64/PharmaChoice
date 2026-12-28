import { Queue, Worker } from 'bullmq';
import { Redis } from 'ioredis';
import { env } from '../config/env.js';
import { jobPolicy } from '../config/jobPolicy.js';
import { logger } from '../config/logger.js';
import { searchForAll } from '../services/assignment.service.js';
import { cleanUp } from '../services/cleanup.service.js';
import { switchOffIdle } from '../services/location.service.js';
import { followUp } from '../services/payment.service.js';
import { sendDueRefunds } from '../services/refund.service.js';
import { settleEverything } from '../services/reservation.service.js';
import { releaseDue } from '../services/settlement.service.js';
import type { Dependencies } from '../types/dependencies.js';

type JobDependencies = Pick<Dependencies, 'db' | 'redis' | 'storage' | 'sms' | 'payments'>;
interface Job {
  everyMs: number;
  run: (dependencies: JobDependencies) => Promise<object>;
}

/** Every kind of background work. Each may run twice or late without harm, because MySQL decides what is still to do. */
const timetable = {
  'follow-payments': { everyMs: jobPolicy.settleEverySeconds * 1000, run: followUp },
  'send-refunds': { everyMs: jobPolicy.settleEverySeconds * 1000, run: sendDueRefunds },
  'release-settlements': { everyMs: jobPolicy.releaseSettlementsMinutes * 60_000, run: releaseDue },
  'settle-requests': { everyMs: jobPolicy.settleEverySeconds * 1000, run: settleEverything },
  'search-riders': { everyMs: jobPolicy.searchRidersEverySeconds * 1000, run: searchForAll },
  'switch-off-idle-riders': { everyMs: jobPolicy.offlineCheckMinutes * 60_000, run: switchOffIdle },
  'clean-up': { everyMs: jobPolicy.cleanUpEveryMinutes * 60_000, run: cleanUp },
} satisfies Record<string, Job>;
type JobName = keyof typeof timetable;

/** Runs the timetable. Several servers may do this together: Redis gives each job to one of them. */
export async function startWorker(dependencies: JobDependencies, options: { queueName?: string } = {}): Promise<{ stop: () => Promise<void> }> {
  const queueName = options.queueName ?? 'maintenance';
  // BullMQ waits for work on its connection, so it needs its own, which never gives up.
  const connection = new Redis(env.REDIS_URL, { maxRetriesPerRequest: null, retryStrategy: (attempt) => Math.min(attempt * 200, 5_000) });
  connection.on('error', (error) => logger.warn({ reason: error.message }, 'Redis connection problem in the background worker'));

  const queue = new Queue(queueName, { connection });
  queue.on('error', (error) => logger.warn({ reason: error.message }, 'Background queue problem'));
  const writeTimetable = async () => {
    for (const [name, { everyMs }] of Object.entries(timetable)) {
      await queue.upsertJobScheduler(name, { every: everyMs }, { name, opts: { removeOnComplete: true, removeOnFail: 20 } });
    }
  };

  const worker = new Worker(queueName, async (job) => timetable[job.name as JobName].run(dependencies), { connection });
  worker.on('error', (error) => logger.warn({ reason: error.message }, 'Background worker problem'));
  worker.on('failed', (job, error) => logger.error({ err: error, job: job?.name }, 'Background work failed'));
  worker.on('completed', (job, result: Record<string, number>) => {
    if (Object.values(result).some((count) => count > 0)) logger.info({ job: job.name, ...result }, 'Background work done');
  });

  await writeTimetable();
  const renewal = setInterval(
    () => void writeTimetable().catch((error: unknown) => logger.warn({ err: error }, 'The timetable could not be renewed')),
    jobPolicy.renewTimetableMinutes * 60_000,
  );
  return {
    stop: async () => {
      clearInterval(renewal);
      await worker.close(); // waits for the job in progress
      await queue.close();
      connection.disconnect();
    },
  };
}
