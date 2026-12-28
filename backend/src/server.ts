import { createServer } from 'node:http';
import { createApp } from './app.js';
import { createPool } from './config/database.js';
import { env } from './config/env.js';
import { logger } from './config/logger.js';
import { createRedis } from './config/redis.js';
import { startDispatcher } from './jobs/dispatcher.js';
import { startWorker } from './jobs/worker.js';
import { createEmail } from './services/integrations/email/index.js';
import { createPaymentGateway } from './services/integrations/payment/index.js';
import { createPush } from './services/integrations/push/index.js';
import { mockSms } from './services/integrations/sms/mock.js';
import { createStorage } from './services/integrations/storage/index.js';
import { createLiveServer } from './sockets/server.js';

const db = createPool();
const redis = createRedis();

// Socket.IO must see each request first, so the API is added behind it.
const server = createServer((req, res) => app(req, res));
const sockets = createLiveServer(server, { db, redis });
const dependencies = {
  db,
  redis,
  sms: mockSms,
  email: createEmail(),
  push: createPush(),
  storage: createStorage(),
  payments: createPaymentGateway(redis),
  live: sockets.live,
};

const app = createApp(dependencies);
server.on('error', (error) => {
  logger.fatal({ err: error }, 'The API could not start');
  process.exit(1);
});
server.listen(env.PORT, () => {
  logger.info(`API ready on http://localhost:${env.PORT} (health: /health, docs: /docs)`);
});

// The website works without the worker: pages check the time limits too. It only waits here until Redis can be reached.
const worker = env.RUN_WORKER ? startWorker(dependencies) : undefined;
worker?.then(
  () => logger.info('Background worker ready'),
  (error: unknown) => logger.error({ err: error }, 'The background worker could not start'),
);

const dispatcher = startDispatcher(dependencies);

let stopping = false;

/** Finishes the requests in progress, then closes the connections. */
async function stop(signal: string): Promise<void> {
  if (stopping) return;
  stopping = true;
  logger.info(`${signal} received, stopping`);
  setTimeout(() => process.exit(1), 10_000).unref();
  await sockets.stop();
  await (await worker?.catch(() => undefined))?.stop();
  await dispatcher.stop();
  await db.end();
  redis.disconnect();
}

process.on('SIGINT', () => void stop('SIGINT'));
process.on('SIGTERM', () => void stop('SIGTERM'));
