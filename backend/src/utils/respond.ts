import type { Response } from 'express';

/** Every success reply has this shape. Lists also carry nextCursor in meta. */
export function sendData(res: Response, data: unknown, options: { status?: number; nextCursor?: string | null } = {}): void {
  res.status(options.status ?? 200).json({
    success: true,
    data,
    meta: {
      requestId: String(res.req.id),
      ...(options.nextCursor === undefined ? {} : { nextCursor: options.nextCursor }),
    },
  });
}
