import { Router } from 'express';
import { notificationController } from '../controllers/notification.controller.js';
import { authenticate } from '../middlewares/authenticate.js';
import { validate } from '../middlewares/validate.js';
import type { Dependencies } from '../types/dependencies.js';
import * as schema from '../validators/notification.validator.js';

/** Mounted at /notifications, for every role. Everyone sees only their own. */
export function notificationRoutes(dependencies: Dependencies): Router {
  const router = Router();
  const handle = notificationController(dependencies);
  router.use(authenticate(dependencies));
  router.get('/', validate({ query: schema.notificationQuery }), handle.list);
  router.get('/count', handle.count);
  router.post('/read', validate({ body: schema.readBody }), handle.markRead);
  return router;
}

/** Mounted at /me/push-token. */
export function pushRoutes(dependencies: Dependencies): Router {
  const router = Router();
  const handle = notificationController(dependencies);
  router.use(authenticate(dependencies));
  router.put('/', validate({ body: schema.pushBody }), handle.allowPush);
  router.delete('/', handle.stopPush);
  return router;
}

/** Mounted at /requests. The service lets in only the people who hold the order now. */
export function chatRoutes(dependencies: Dependencies): Router {
  const router = Router();
  const handle = notificationController(dependencies);
  const chat = { params: schema.chatParams };
  router.use(authenticate(dependencies));
  router.get('/:requestId/messages/:channel', validate({ ...chat, query: schema.chatQuery }), handle.readChat);
  router.post('/:requestId/messages/:channel', validate({ ...chat, body: schema.messageBody }), handle.writeChat);
  router.post('/:requestId/messages/:channel/read', validate(chat), handle.markChatRead);
  return router;
}

/** Mounted under /admin, where index.ts has already checked the role. */
export function announcementRoutes(dependencies: Dependencies): Router {
  const router = Router();
  const handle = notificationController(dependencies);
  router.get('/notifications', validate({ query: schema.announcementQuery }), handle.listAnnouncements);
  router.post('/notifications', validate({ body: schema.announcementBody }), handle.announce);
  return router;
}
