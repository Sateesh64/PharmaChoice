import cors from 'cors';
import express, { type Express } from 'express';
import helmet from 'helmet';
import { env } from './config/env.js';
import { errorHandler, routeNotFound } from './middlewares/errorHandler.js';
import { limitAddresses, limitCallers } from './middlewares/rateLimit.js';
import { requestLog } from './middlewares/requestLog.js';
import { docsRoutes } from './routes/docs.routes.js';
import { healthRoutes } from './routes/health.routes.js';
import { apiRoutes } from './routes/index.js';
import { webhookRoutes } from './routes/webhook.routes.js';
import { isSimulator, simulatorRoutes } from './services/integrations/payment/simulator.js';
import { localFileRoutes } from './services/integrations/storage/local.js';
import type { Dependencies } from './types/dependencies.js';

/** Builds the API without opening a port, so tests can call it directly. */
export function createApp(dependencies: Dependencies, options: { rateLimitPerMinute?: number; rateLimitPerAddress?: number } = {}): Express {
  const app = express();
  app.set('trust proxy', env.TRUST_PROXY_HOPS);

  app.use(requestLog);
  app.use(helmet());
  app.use(cors({ origin: env.CORS_ORIGINS, credentials: true, exposedHeaders: ['X-Request-Id', 'Retry-After'], maxAge: 600 }));

  app.use('/health', healthRoutes(dependencies));
  if (env.NODE_ENV !== 'production' || env.DEMO_MODE) app.use('/docs', docsRoutes());

  const limitRate = limitAddresses(dependencies.redis, options.rateLimitPerAddress);
  app.use('/webhooks', limitRate, webhookRoutes(dependencies)); // before express.json, because the signature covers the raw body
  if (isSimulator(dependencies.payments)) app.use('/dev-gateway', limitRate, simulatorRoutes(dependencies.payments));
  if (dependencies.storage.isTest) app.use('/dev-storage', limitRate, localFileRoutes());
  // Half an emoji is not valid text and MySQL refuses it, so it becomes the replacement character.
  app.use(express.json({ limit: '100kb', reviver: (_key, value: unknown) => (typeof value === 'string' ? value.toWellFormed() : value) }));
  app.use('/api/v1', limitRate, limitCallers(dependencies.redis, options.rateLimitPerMinute), apiRoutes(dependencies));

  app.use(routeNotFound);
  app.use(errorHandler);
  return app;
}
