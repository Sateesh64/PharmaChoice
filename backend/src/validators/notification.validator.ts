import { z } from 'zod';
import { chatPolicy } from '../config/notificationPolicy.js';
import { audiences } from '../repositories/notification.repository.js';
import { chatChannels } from '../types/chat.js';
import { id, offsetCursor, optionalText, requiredText } from './common.js';

const limit = z.coerce.number().int().min(1).max(50).default(20);
const number = z.string().regex(/^[1-9]\d{0,15}$/, 'Is not valid').transform(Number);

export const notificationQuery = z.strictObject({ unread: z.enum(['true', 'false']).default('false').transform((value) => value === 'true'), cursor: number.optional(), limit });
export const readBody = z.union([
  z.strictObject({ all: z.literal(true) }).transform(() => ({ ids: undefined })),
  z.strictObject({ ids: z.array(number).min(1, 'Name at least one').max(100) }),
]);
/** What Firebase gives a browser: letters, digits and a few signs. */
export const pushBody = z.strictObject({ token: z.string().regex(/^[\w:.-]{8,255}$/, 'Is not valid') });

export const announcementBody = z.strictObject({ audience: z.enum(audiences), title: requiredText(120, 'Enter a title'), body: requiredText(400, 'Enter a message') });
export const announcementQuery = z.strictObject({ cursor: offsetCursor, limit });

export const chatParams = z.strictObject({ requestId: id, channel: z.enum(chatChannels) });
export const chatQuery = z.strictObject({ cursor: id.optional(), limit: z.coerce.number().int().min(1).max(50).default(chatPolicy.pageSize) });
export const messageBody = z
  .strictObject({ clientMessageId: z.string().regex(/^[\w-]{8,64}$/, 'Is not valid'), body: optionalText(chatPolicy.maxLength), fileId: id.optional() })
  .refine(({ body, fileId }) => body || fileId, { path: ['body'], message: 'Write a message' });
