import type { CookieOptions, Request, RequestHandler, Response } from 'express';
import { authPolicy } from '../config/authPolicy.js';
import { env } from '../config/env.js';
import { currentIdentity } from '../middlewares/authenticate.js';
import * as auth from '../services/auth.service.js';
import * as sessions from '../services/session.service.js';
import { dashboardPath, publicUser } from '../services/user.view.js';
import type { Dependencies } from '../types/dependencies.js';
import { clientOf } from '../utils/client.js';
import { sendData } from '../utils/respond.js';
import type {
  CodeRequestBody,
  CodeVerifyBody,
  LoginBody,
  PasswordChangeBody,
  PasswordResetBody,
  RegisterBody,
} from '../validators/auth.validator.js';

const COOKIE = 'pc_refresh';
const cookieOptions: CookieOptions = {
  httpOnly: true, // scripts on the page cannot read it
  secure: env.NODE_ENV === 'production',
  sameSite: 'strict', // so the website and API need the same main domain, such as www. and api.
  path: '/api/v1/auth',
};

const cookieOf = (req: Request): string | undefined => {
  const value: unknown = req.cookies?.[COOKIE];
  return typeof value === 'string' ? value : undefined;
};

function sendSession(res: Response, session: sessions.OpenedSession): void {
  res.cookie(COOKIE, session.refreshToken, { ...cookieOptions, maxAge: authPolicy.refreshTokenDays * 86_400_000 });
  sendData(res, session.reply);
}

export function authController(dependencies: Dependencies) {
  const handlers = {
    register: async (req, res) => {
      sendData(res, await auth.register(dependencies, res.locals.input.body as RegisterBody, clientOf(req)), { status: 201 });
    },
    requestCode: async (req, res) => {
      const { destination, purpose } = res.locals.input.body as CodeRequestBody;
      sendData(res, await auth.requestCode(dependencies, destination, purpose, clientOf(req)));
    },
    verifyCode: async (req, res) => {
      const { challengeId, code } = res.locals.input.body as CodeVerifyBody;
      const result = await auth.verifyCode(dependencies, challengeId, code, clientOf(req));
      if (result.kind === 'session') sendSession(res, result.session);
      else sendData(res, result.grant);
    },
    login: async (req, res) => {
      const { identifier, password } = res.locals.input.body as LoginBody;
      const result = await auth.signIn(dependencies, identifier, password, clientOf(req));
      if (result.kind === 'session') sendSession(res, result.session);
      else sendData(res, result.sent, { status: 202 }); // the password was right; now a code is needed
    },
    resetPassword: async (req, res) => {
      const { resetToken, newPassword } = res.locals.input.body as PasswordResetBody;
      await auth.resetPassword(dependencies, resetToken, newPassword, clientOf(req));
      sendData(res, { ok: true });
    },
    refresh: async (req, res) => {
      try {
        sendSession(res, await sessions.refreshSession(dependencies, cookieOf(req), clientOf(req)));
      } catch (error) {
        if ((error as { code?: string }).code === 'SESSION_REVOKED') res.clearCookie(COOKIE, cookieOptions);
        throw error;
      }
    },
    logout: async (req, res) => {
      await sessions.endSession(dependencies, cookieOf(req));
      res.clearCookie(COOKIE, cookieOptions);
      sendData(res, { ok: true });
    },
    devices: async (_req, res) => {
      sendData(res, await sessions.getDevices(dependencies, currentIdentity(res)));
    },
    endDevice: async (_req, res) => {
      const { sessionId } = res.locals.input.params as { sessionId: string };
      await sessions.endDevice(dependencies, currentIdentity(res), sessionId);
      sendData(res, { ok: true });
    },
    me: (_req, res) => {
      const { user } = currentIdentity(res);
      sendData(res, { ...publicUser(user), dashboardPath: dashboardPath(user) });
    },
    changePassword: async (req, res) => {
      await auth.changePassword(dependencies, currentIdentity(res), res.locals.input.body as PasswordChangeBody, clientOf(req));
      sendData(res, { ok: true });
    },
  } satisfies Record<string, RequestHandler>;
  return handlers;
}
