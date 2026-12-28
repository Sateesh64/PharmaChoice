import type { ErrorRequestHandler, RequestHandler } from 'express';
import { logger } from '../config/logger.js';
import { AppError } from '../utils/errors.js';

export const routeNotFound: RequestHandler = (_req, _res, next) => {
  next(new AppError(404, 'NOT_FOUND', 'This address does not exist'));
};

/** Problems found by Express itself, before any of our code runs. */
function fromExpress(error: { type?: string; status?: number }): AppError | undefined {
  if (error.type === 'entity.parse.failed') return new AppError(400, 'INVALID_JSON', 'The request body is not valid JSON');
  if (error.type === 'entity.too.large') return new AppError(413, 'BODY_TOO_LARGE', 'The request is too large');
  if (error.status === 400) return new AppError(400, 'BAD_REQUEST', 'The request could not be read');
  return undefined;
}

export const errorHandler: ErrorRequestHandler = (error, req, res, next) => {
  if (res.headersSent) {
    next(error);
    return;
  }
  let known = error instanceof AppError ? error : fromExpress(error ?? {});
  if (!known) {
    // Full details go to the log. The caller gets the request ID to quote, and nothing about our internals.
    logger.error({ err: error, requestId: req.id }, 'Unexpected error');
    known = new AppError(500, 'INTERNAL_ERROR', 'Something went wrong on our side. Please try again');
  }
  if (known.retryAfterSeconds) res.set('Retry-After', String(known.retryAfterSeconds));
  res.status(known.status).json({
    success: false,
    error: { code: known.code, message: known.message, ...(known.fields ? { fields: known.fields } : {}) },
    meta: { requestId: String(req.id) },
  });
};
