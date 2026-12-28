import type { RequestHandler } from 'express';
import { currentIdentity } from '../middlewares/authenticate.js';
import * as account from '../services/account.service.js';
import { publicUser } from '../services/user.view.js';
import type { Dependencies } from '../types/dependencies.js';
import { clientOf } from '../utils/client.js';
import { sendData } from '../utils/respond.js';
import type { CloseAccountBody, ContactChangeBody, ContactConfirmBody, ProfileBody } from '../validators/account.validator.js';

export const accountController = (dependencies: Dependencies) =>
  ({
    rename: async (_req, res) => {
      const { fullName } = res.locals.input.body as ProfileBody;
      sendData(res, publicUser(await account.rename(dependencies, currentIdentity(res), fullName)));
    },
    requestContactChange: async (req, res) => {
      const { email, phone, currentPassword } = res.locals.input.body as ContactChangeBody;
      const contact = email ? { channel: 'email' as const, value: email } : { channel: 'sms' as const, value: phone! };
      sendData(res, await account.requestContactChange(dependencies, currentIdentity(res), contact, currentPassword, clientOf(req)));
    },
    confirmContactChange: async (req, res) => {
      const { challengeId, code } = res.locals.input.body as ContactConfirmBody;
      sendData(res, publicUser(await account.confirmContactChange(dependencies, currentIdentity(res), challengeId, code, clientOf(req))));
    },
    close: async (req, res) => {
      const { currentPassword } = res.locals.input.body as CloseAccountBody;
      await account.closeAccount(dependencies, currentIdentity(res), currentPassword, clientOf(req));
      sendData(res, { ok: true });
    },
  }) satisfies Record<string, RequestHandler>;
