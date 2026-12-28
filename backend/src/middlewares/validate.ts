import type { RequestHandler } from 'express';
import type { ZodType } from 'zod';
import { AppError, type FieldProblem } from '../utils/errors.js';

export interface RequestSchemas {
  body?: ZodType;
  query?: ZodType;
  params?: ZodType;
}

/** Checks the request before the controller runs. Checked values are placed in res.locals.input. */
export function validate(schemas: RequestSchemas): RequestHandler {
  return (req, res, next) => {
    const input: Record<string, unknown> = {};
    const problems: FieldProblem[] = [];
    for (const part of ['params', 'query', 'body'] as const) {
      const schema = schemas[part];
      if (!schema) continue;
      const result = schema.safeParse(req[part] ?? {});
      if (result.success) input[part] = result.data;
      else problems.push(...result.error.issues.map((issue) => ({ field: issue.path.join('.') || part, message: issue.message })));
    }
    if (problems.length) {
      next(new AppError(400, 'VALIDATION_FAILED', 'Please check the highlighted fields', problems));
      return;
    }
    res.locals.input = input;
    next();
  };
}
