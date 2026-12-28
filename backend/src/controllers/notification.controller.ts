import type { RequestHandler, Response } from 'express';
import type { z } from 'zod';
import { currentIdentity } from '../middlewares/authenticate.js';
import * as chat from '../services/chat.service.js';
import * as notifications from '../services/notification.service.js';
import type { Dependencies } from '../types/dependencies.js';
import { clientOf } from '../utils/client.js';
import { sendData } from '../utils/respond.js';
import type * as schema from '../validators/notification.validator.js';

const userOf = (res: Response) => currentIdentity(res).user;
const queryOf = <T extends z.ZodType>(res: Response) => res.locals.input.query as z.infer<T>;
const bodyOf = <T extends z.ZodType>(res: Response) => res.locals.input.body as z.infer<T>;
const chatOf = (res: Response) => res.locals.input.params as z.infer<typeof schema.chatParams>;

export const notificationController = (dependencies: Dependencies) =>
  ({
    list: async (_req, res) => {
      const { items, nextCursor } = await notifications.list(dependencies, userOf(res), queryOf<typeof schema.notificationQuery>(res));
      sendData(res, items, { nextCursor });
    },
    count: async (_req, res) => sendData(res, await notifications.countUnread(dependencies, userOf(res))),
    markRead: async (_req, res) => sendData(res, await notifications.markRead(dependencies, userOf(res), bodyOf<typeof schema.readBody>(res).ids)),
    allowPush: async (_req, res) => sendData(res, await notifications.allowPush(dependencies, currentIdentity(res), bodyOf<typeof schema.pushBody>(res).token)),
    stopPush: async (_req, res) => {
      await notifications.stopPush(dependencies, currentIdentity(res));
      sendData(res, { stopped: true });
    },

    announce: async (req, res) =>
      sendData(res, await notifications.announce(dependencies, userOf(res), bodyOf<typeof schema.announcementBody>(res), clientOf(req)), { status: 201 }),
    listAnnouncements: async (_req, res) => {
      const { items, nextCursor } = await notifications.listAnnouncements(dependencies, queryOf<typeof schema.announcementQuery>(res));
      sendData(res, items, { nextCursor });
    },

    readChat: async (_req, res) => {
      const { requestId, channel } = chatOf(res);
      const { chat: page, nextCursor } = await chat.read(dependencies, userOf(res), requestId, channel, queryOf<typeof schema.chatQuery>(res));
      sendData(res, page, { nextCursor });
    },
    writeChat: async (_req, res) => {
      const { requestId, channel } = chatOf(res);
      sendData(res, await chat.write(dependencies, userOf(res), requestId, channel, bodyOf<typeof schema.messageBody>(res)), { status: 201 });
    },
    markChatRead: async (_req, res) => {
      const { requestId, channel } = chatOf(res);
      await chat.markRead(dependencies, userOf(res), requestId, channel);
      sendData(res, { read: true });
    },
  }) satisfies Record<string, RequestHandler>;
