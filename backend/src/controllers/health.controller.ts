import type { RequestHandler } from 'express';
import { getHealth } from '../services/health.service.js';
import type { Dependencies } from '../types/dependencies.js';
import { sendData } from '../utils/respond.js';

/** Is the process running? A hosting platform restarts it if this stops answering. */
export const live: RequestHandler = (_req, res) => {
  sendData(res, { status: 'ok' });
};

/** Can it do useful work? Answers 503 while MySQL or Redis is unreachable. */
export const ready =
  (dependencies: Dependencies): RequestHandler =>
  async (_req, res) => {
    const health = await getHealth(dependencies);
    sendData(res, health, { status: health.status === 'ok' ? 200 : 503 });
  };
