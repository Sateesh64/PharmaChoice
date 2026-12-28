import express, { Router } from 'express';
import { processEvent, receiveWebhook } from '../services/payment.service.js';
import type { Dependencies } from '../types/dependencies.js';
import { AppError } from '../utils/errors.js';
import { sendData } from '../utils/respond.js';

/**
 * Messages from the payment gateway. Nobody signs in here: the signature proves who sent it, and it covers the exact
 * bytes, so this is mounted before anything reads the body as JSON. The gateway gets its answer as soon as the message
 * is saved. If this server stops before the work is done, the background worker finishes it.
 */
export function webhookRoutes(dependencies: Dependencies): Router {
  const router = Router();
  router.post('/payments/:provider', express.raw({ type: () => true, limit: '100kb' }), async (req, res) => {
    const rawBody: unknown = req.body;
    if (!Buffer.isBuffer(rawBody)) throw new AppError(400, 'BAD_REQUEST', 'The message is empty');
    const id = await receiveWebhook(dependencies, req.params.provider, rawBody, req);
    sendData(res, { ok: true });
    if (id) await processEvent(dependencies, id);
  });
  return router;
}
