import type { RequestHandler, Response } from 'express';
import { currentIdentity } from '../middlewares/authenticate.js';
import * as files from '../services/file.service.js';
import type { Dependencies } from '../types/dependencies.js';
import { clientOf } from '../utils/client.js';
import { sendData } from '../utils/respond.js';
import type { UploadBody } from '../validators/customer.validator.js';

const fileId = (res: Response) => (res.locals.input.params as { fileId: string }).fileId;

export const fileController = (dependencies: Dependencies) =>
  ({
    start: async (_req, res) =>
      sendData(res, await files.startUpload(dependencies, currentIdentity(res).user, res.locals.input.body as UploadBody), { status: 201 }),
    finish: async (_req, res) => sendData(res, await files.finishUpload(dependencies, currentIdentity(res).user, fileId(res))),
    link: async (req, res) => sendData(res, await files.createLink(dependencies, currentIdentity(res).user, fileId(res), clientOf(req))),
  }) satisfies Record<string, RequestHandler>;
