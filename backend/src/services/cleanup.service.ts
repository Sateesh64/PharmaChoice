import { jobPolicy } from '../config/jobPolicy.js';
import { logger } from '../config/logger.js';
import { notificationPolicy } from '../config/notificationPolicy.js';
import { deleteOldTrails } from '../repositories/delivery.repository.js';
import { deleteOldEvents } from '../repositories/event.repository.js';
import { deleteAbandonedFiles } from '../repositories/file.repository.js';
import { deleteOldNotifications, deleteOldPushDevices } from '../repositories/notification.repository.js';
import { deleteOldChallenges } from '../repositories/otp.repository.js';
import { deleteOldSessions } from '../repositories/session.repository.js';
import { getRiderSettings } from '../repositories/settings.repository.js';
import type { Dependencies } from '../types/dependencies.js';
import { withTransaction } from '../utils/transaction.js';

/** Repeats one limited delete until nothing is left. */
async function inBatches(remove: (limit: number) => Promise<number>): Promise<number> {
  for (let total = 0; ; ) {
    const removed = await remove(jobPolicy.batchSize);
    total += removed;
    if (removed < jobPolicy.batchSize) return total;
  }
}

/** Removes what nobody needs any more: uploads that were never used, old one-time codes, ended sign-ins, old notifications, and the trails of old deliveries. */
export async function cleanUp({ db, storage }: Pick<Dependencies, 'db' | 'storage'>): Promise<{ files: number; codes: number; sessions: number; positions: number; notifications: number }> {
  const files = await inBatches(async (limit) => {
    const keys = await withTransaction(db, (tx) => deleteAbandonedFiles(tx, jobPolicy.keepUnusedFilesHours, limit));
    for (const key of keys) {
      await storage.remove(key).catch((error: unknown) => logger.error({ err: error }, 'An unused file could not be removed'));
    }
    return keys.length;
  });
  const codes = await inBatches((limit) => deleteOldChallenges(db, jobPolicy.keepOldCodesHours, limit));
  const sessions = await inBatches((limit) => deleteOldSessions(db, jobPolicy.keepOldSessionsDays, limit));
  const { locationHistoryDays } = await getRiderSettings(db);
  const positions = await inBatches((limit) => deleteOldTrails(db, locationHistoryDays, limit));
  await inBatches((limit) => deleteOldEvents(db, notificationPolicy.keepEventsDays, limit));
  await inBatches((limit) => deleteOldPushDevices(db, limit));
  const notifications = await inBatches((limit) => deleteOldNotifications(db, notificationPolicy.keepNotificationsDays, limit));
  return { files, codes, sessions, positions, notifications };
}
