import { randomUUID } from 'node:crypto';
import { pinoHttp } from 'pino-http';
import { logger } from '../config/logger.js';

/** Gives every request an ID, returned in the reply and written on each log line, so a report can be traced. */
export const requestLog = pinoHttp({
  logger,
  genReqId: (_req, res) => {
    const id = `req_${randomUUID()}`;
    res.setHeader('X-Request-Id', id);
    return id;
  },
  customLogLevel: (_req, res, error) => (error || res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info'),
  serializers: {
    // Only the path is kept. Query strings can hold searches, and headers can hold tokens.
    req: (req: { id: string; method: string; url: string }) => ({ id: req.id, method: req.method, path: req.url.split('?')[0] }),
    res: (res: { statusCode: number }) => ({ status: res.statusCode }),
  },
  autoLogging: { ignore: (req) => req.url?.startsWith('/health') ?? false },
});
