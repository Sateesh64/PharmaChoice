import type { RequestHandler, Response } from 'express';
import { currentIdentity } from '../middlewares/authenticate.js';
import * as addresses from '../services/address.service.js';
import * as pharmacies from '../services/pharmacy.service.js';
import * as quotations from '../services/quotation.service.js';
import * as requests from '../services/request.service.js';
import type { Dependencies } from '../types/dependencies.js';
import { AppError } from '../utils/errors.js';
import { sendData } from '../utils/respond.js';
import type { AddressBody, AddressEditBody, PharmacyQuery } from '../validators/customer.validator.js';
import { idempotencyKey, type PharmacyChoice, type PrescriptionInput, type RequestBody, type RequestQuery } from '../validators/request.validator.js';

const userOf = (res: Response) => currentIdentity(res).user;
const addressId = (res: Response) => (res.locals.input.params as { addressId: string }).addressId;
const quotationId = (res: Response) => (res.locals.input.params as { quotationId: string }).quotationId;
const requestId = (res: Response) => (res.locals.input.params as { requestId: string }).requestId;

export const customerController = (dependencies: Dependencies) =>
  ({
    listAddresses: async (_req, res) => sendData(res, await addresses.list(dependencies, userOf(res))),
    addAddress: async (_req, res) => {
      const { isDefault, ...details } = res.locals.input.body as AddressBody;
      sendData(res, await addresses.add(dependencies, userOf(res), details, isDefault), { status: 201 });
    },
    editAddress: async (_req, res) => {
      const { isDefault, ...changes } = res.locals.input.body as AddressEditBody;
      sendData(res, await addresses.edit(dependencies, userOf(res), addressId(res), changes as Parameters<typeof addresses.edit>[3], isDefault));
    },
    removeAddress: async (_req, res) => {
      await addresses.remove(dependencies, userOf(res), addressId(res));
      sendData(res, { ok: true });
    },
    listPharmacies: async (_req, res) => {
      const { cursor, ...query } = res.locals.input.query as PharmacyQuery;
      const { items, nextCursor } = await pharmacies.listForAddress(dependencies, userOf(res), { ...query, offset: cursor });
      sendData(res, items, { nextCursor });
    },
    submitRequest: async (req, res) => {
      const key = idempotencyKey.safeParse(req.get('idempotency-key'));
      if (!key.success) throw new AppError(400, 'VALIDATION_FAILED', 'The Idempotency-Key header is missing or not valid');
      const { isNew, request } = await requests.submit(dependencies, userOf(res), key.data, res.locals.input.body as RequestBody);
      sendData(res, request, { status: isNew ? 201 : 200 });
    },
    listRequests: async (_req, res) => {
      const { items, nextCursor } = await requests.list(dependencies, userOf(res), res.locals.input.query as RequestQuery);
      sendData(res, items, { nextCursor });
    },
    getRequest: async (_req, res) => sendData(res, await requests.get(dependencies, userOf(res), requestId(res))),
    addPrescription: async (_req, res) => {
      const input = res.locals.input.body as PrescriptionInput;
      sendData(res, await requests.addPrescription(dependencies, userOf(res), requestId(res), input), { status: 201 });
    },
    changePharmacy: async (_req, res) => {
      const choice = res.locals.input.body as PharmacyChoice;
      sendData(res, await requests.changePharmacy(dependencies, userOf(res), requestId(res), choice));
    },
    cancelRequest: async (_req, res) => {
      const { reason } = res.locals.input.body as { reason: string };
      sendData(res, await requests.cancel(dependencies, userOf(res), requestId(res), reason));
    },
    getReorderDraft: async (_req, res) => sendData(res, await requests.getReorderDraft(dependencies, userOf(res), requestId(res))),
    listQuotations: async (_req, res) => sendData(res, await quotations.listForCustomer(dependencies, userOf(res), requestId(res))),
    decideSubstitute: async (_req, res) => {
      const { quotationId, itemId } = res.locals.input.params as { quotationId: string; itemId: string };
      const { decision } = res.locals.input.body as { decision: 'approved' | 'rejected' };
      sendData(res, await quotations.decideSubstitute(dependencies, userOf(res), quotationId, itemId, decision));
    },
    acceptQuotation: async (_req, res) => {
      const { expectedTotal } = res.locals.input.body as { expectedTotal: string };
      sendData(res, await quotations.accept(dependencies, userOf(res), quotationId(res), expectedTotal));
    },
    rejectQuotation: async (_req, res) => {
      const { reason } = res.locals.input.body as { reason: string };
      const request = await quotations.reject(dependencies, userOf(res), quotationId(res), reason);
      sendData(res, await requests.get(dependencies, userOf(res), request));
    },
  }) satisfies Record<string, RequestHandler>;
