import type { RequestHandler } from 'express';
import { env } from '../config/env.js';
import { AppError } from '../utils/errors.js';

/** For routes that trust the refresh cookie. Browsers always send Origin on these calls, so another site is refused. */
export const ownWebsiteOnly: RequestHandler = (req, _res, next) => {
  const origin = req.get('origin');
  if (origin && !env.CORS_ORIGINS.includes(origin)) throw new AppError(403, 'WRONG_ORIGIN', 'This website may not do that');
  next();
};
