import { logger } from '../config/logger.js';
import { notificationPolicy } from '../config/notificationPolicy.js';
import { handleEvents } from '../services/event.service.js';
import { sendWaiting } from '../services/notification.service.js';
import type { Dependencies } from '../types/dependencies.js';
import { onEventsSaved } from '../utils/afterCommit.js';

type DispatcherDependencies = Pick<Dependencies, 'db' | 'live' | 'push' | 'email'>;

/** Runs one piece of work at a time. A call during the work makes it run once more, so nothing that came in between is missed. */
function oneAtATime(work: () => Promise<unknown>) {
  let running: Promise<void> | undefined;
  let again = false;
  const run = async () => {
    do {
      again = false;
      await work().catch((error: unknown) => logger.error({ err: error }, 'People could not be told about news. It is tried again in a moment'));
    } while (again);
    running = undefined;
  };
  return {
    start: () => {
      if (running) again = true;
      else running = run();
    },
    finished: async () => running,
  };
}

/**
 * Tells people what happened, as soon as it is saved, on every server. Slow push and email services run apart, so they
 * never hold up live updates. The timer finds what was left over, for example after a restart.
 */
export function startDispatcher(dependencies: DispatcherDependencies): { stop: () => Promise<void> } {
  const sending = oneAtATime(() => sendWaiting(dependencies));
  const telling = oneAtATime(async () => {
    if ((await handleEvents(dependencies)).events) sending.start();
  });
  onEventsSaved(telling.start);
  const timer = setInterval(() => {
    telling.start();
    sending.start();
  }, notificationPolicy.sweepSeconds * 1000);
  return {
    stop: async () => {
      clearInterval(timer);
      onEventsSaved(() => undefined);
      await telling.finished();
      await sending.finished();
    },
  };
}
