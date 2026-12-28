import type { RequestHandler, Response } from 'express';
import type { z } from 'zod';
import { currentIdentity } from '../middlewares/authenticate.js';
import * as business from '../services/business.service.js';
import * as inventory from '../services/inventory.service.js';
import * as inbox from '../services/pharmacyRequest.service.js';
import * as quotations from '../services/quotation.service.js';
import * as reservations from '../services/reservation.service.js';
import type { Dependencies } from '../types/dependencies.js';
import { clientOf } from '../utils/client.js';
import { sendData } from '../utils/respond.js';
import type * as schema from '../validators/pharmacy.validator.js';

const userOf = (res: Response) => currentIdentity(res).user;
const body = <T extends z.ZodType>(res: Response) => res.locals.input.body as z.infer<T>;
const query = <T extends z.ZodType>(res: Response) => res.locals.input.query as z.infer<T>;
const param = (res: Response, name: string) => (res.locals.input.params as Record<string, string>)[name]!;

export const pharmacyController = (dependencies: Dependencies) =>
  ({
    getProfile: async (_req, res) => sendData(res, await business.getProfile(dependencies, userOf(res))),
    saveProfile: async (req, res) =>
      sendData(res, await business.saveProfile(dependencies, userOf(res), body<typeof schema.profileBody>(res), clientOf(req))),
    listDocuments: async (_req, res) => sendData(res, await business.listDocuments(dependencies, userOf(res))),
    addDocument: async (_req, res) =>
      sendData(res, await business.addDocument(dependencies, userOf(res), body<typeof schema.documentBody>(res)), { status: 201 }),
    submit: async (_req, res) => sendData(res, await business.submitForApproval(dependencies, userOf(res))),
    setAccepting: async (_req, res) =>
      sendData(res, await business.setAccepting(dependencies, userOf(res), body<typeof schema.acceptingBody>(res).accepting)),
    getDashboard: async (_req, res) => sendData(res, await inbox.getDashboard(dependencies, userOf(res))),

    searchStock: async (_req, res) => {
      const { items, nextCursor } = await inventory.search(dependencies, userOf(res), query<typeof schema.stockQuery>(res));
      sendData(res, items, { nextCursor });
    },
    addStock: async (_req, res) => sendData(res, await inventory.add(dependencies, userOf(res), body<typeof schema.stockBody>(res)), { status: 201 }),
    editStock: async (_req, res) => {
      const changes = body<typeof schema.stockEditBody>(res) as Parameters<typeof inventory.edit>[3];
      sendData(res, await inventory.edit(dependencies, userOf(res), param(res, 'itemId'), changes));
    },
    archiveStock: async (_req, res) => {
      await inventory.archive(dependencies, userOf(res), param(res, 'itemId'));
      sendData(res, { ok: true });
    },
    setBatch: async (_req, res) =>
      sendData(res, await inventory.setBatch(dependencies, userOf(res), param(res, 'itemId'), body<typeof schema.batchBody>(res))),
    propose: async (_req, res) =>
      sendData(res, await inventory.propose(dependencies, userOf(res), body<typeof schema.proposalBody>(res)), { status: 201 }),

    listRequests: async (_req, res) => {
      const { items, nextCursor } = await inbox.list(dependencies, userOf(res), query<typeof schema.inboxQuery>(res));
      sendData(res, items, { nextCursor });
    },
    getRequest: async (_req, res) => sendData(res, await inbox.get(dependencies, userOf(res), param(res, 'requestId'))),
    reserve: async (_req, res) => {
      const { isNew, reservation } = await reservations.reserve(dependencies, userOf(res), param(res, 'requestId'));
      sendData(res, reservation, { status: isNew ? 201 : 200 });
    },
    decline: async (_req, res) => {
      await reservations.decline(dependencies, userOf(res), param(res, 'requestId'), body<typeof schema.reasonBody>(res).reason);
      sendData(res, { ok: true });
    },
    startReview: async (_req, res) => sendData(res, await reservations.startReview(dependencies, userOf(res), param(res, 'reservationId'))),
    release: async (_req, res) =>
      sendData(res, await reservations.release(dependencies, userOf(res), param(res, 'reservationId'), body<typeof schema.reasonBody>(res).reason)),
    reviewPrescription: async (req, res) =>
      sendData(
        res,
        await reservations.reviewPrescription(
          dependencies,
          userOf(res),
          param(res, 'reservationId'),
          param(res, 'prescriptionId'),
          body<typeof schema.reviewBody>(res),
          clientOf(req),
        ),
        { status: 201 },
      ),

    createDraft: async (_req, res) =>
      sendData(res, await quotations.createDraft(dependencies, userOf(res), param(res, 'reservationId'), body<typeof schema.quotationBody>(res)), {
        status: 201,
      }),
    editDraft: async (_req, res) =>
      sendData(res, await quotations.editDraft(dependencies, userOf(res), param(res, 'quotationId'), body<typeof schema.quotationBody>(res))),
    submitQuotation: async (_req, res) => sendData(res, await quotations.submit(dependencies, userOf(res), param(res, 'quotationId'))),
    revise: async (_req, res) =>
      sendData(res, await quotations.revise(dependencies, userOf(res), param(res, 'quotationId'), body<typeof schema.revisionBody>(res)), { status: 201 }),
    listQuotations: async (_req, res) => {
      const { items, nextCursor } = await quotations.listForPharmacy(dependencies, userOf(res), query<typeof schema.quotationQuery>(res));
      sendData(res, items, { nextCursor });
    },
  }) satisfies Record<string, RequestHandler>;
