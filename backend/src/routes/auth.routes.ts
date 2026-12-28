import cookieParser from 'cookie-parser';
import { Router } from 'express';
import { accountController } from '../controllers/account.controller.js';
import { authController } from '../controllers/auth.controller.js';
import { managementController } from '../controllers/management.controller.js';
import { authenticate } from '../middlewares/authenticate.js';
import { ownWebsiteOnly } from '../middlewares/sameSite.js';
import { validate } from '../middlewares/validate.js';
import type { Dependencies } from '../types/dependencies.js';
import * as account from '../validators/account.validator.js';
import * as schema from '../validators/auth.validator.js';
import { acceptInviteBody } from '../validators/management.validator.js';

export function authRoutes(dependencies: Dependencies): Router {
  const router = Router();
  const handle = authController(dependencies);
  const signedIn = authenticate(dependencies);

  router.post('/register', validate({ body: schema.registerBody }), handle.register);
  router.post('/otp/request', validate({ body: schema.codeRequestBody }), handle.requestCode);
  router.post('/otp/verify', validate({ body: schema.codeVerifyBody }), handle.verifyCode);
  router.post('/login', validate({ body: schema.loginBody }), handle.login);
  router.post('/password/reset', validate({ body: schema.passwordResetBody }), handle.resetPassword);
  router.post('/admin-invite', validate({ body: acceptInviteBody }), managementController(dependencies).acceptInvitation);

  router.post('/refresh', ownWebsiteOnly, cookieParser(), handle.refresh);
  router.post('/logout', ownWebsiteOnly, cookieParser(), handle.logout);

  router.get('/sessions', signedIn, handle.devices);
  router.delete('/sessions/:sessionId', signedIn, validate({ params: schema.sessionParams }), handle.endDevice);
  return router;
}

export function accountRoutes(dependencies: Dependencies): Router {
  const router = Router();
  const handle = authController(dependencies);
  router.use(authenticate(dependencies));
  router.get('/', handle.me);
  router.put('/password', validate({ body: schema.passwordChangeBody }), handle.changePassword);

  const profile = accountController(dependencies);
  router.patch('/', validate({ body: account.profileBody }), profile.rename);
  router.post('/contact-change', validate({ body: account.contactChangeBody }), profile.requestContactChange);
  router.post('/contact-change/confirm', validate({ body: account.contactConfirmBody }), profile.confirmContactChange);
  router.delete('/', validate({ body: account.closeAccountBody }), profile.close);
  return router;
}
