import type { RequestHandler, Response } from 'express';
import type { z } from 'zod';
import { currentIdentity } from '../middlewares/authenticate.js';
import * as approvals from '../services/approval.service.js';
import * as catalogue from '../services/catalogue.service.js';
import { reviewDocument as reviewRiderDocument } from '../services/riderApproval.service.js';
import type { Dependencies } from '../types/dependencies.js';
import { clientOf } from '../utils/client.js';
import { sendData } from '../utils/respond.js';
import type * as management from '../validators/management.validator.js';
import type * as schema from '../validators/pharmacy.validator.js';

const adminOf = (res: Response) => currentIdentity(res).user;
const param = (res: Response, name: string) => (res.locals.input.params as Record<string, string>)[name]!;

export const adminController = (dependencies: Dependencies) =>
  ({
    listPharmacies: async (_req, res) => {
      const { items, nextCursor } = await approvals.listPharmacies(dependencies, res.locals.input.query as z.infer<typeof schema.pharmacyListQuery>);
      sendData(res, items, { nextCursor });
    },
    getPharmacy: async (_req, res) => sendData(res, await approvals.getPharmacy(dependencies, param(res, 'pharmacyId'))),
    decide: async (req, res) => {
      const input = res.locals.input.body as z.infer<typeof schema.decisionBody>;
      sendData(res, await approvals.decide(dependencies, adminOf(res), param(res, 'pharmacyId'), input, clientOf(req)));
    },
    reviewDocument: async (req, res) => {
      const input = res.locals.input.body as z.infer<typeof schema.documentReviewBody>;
      const review = param(res, 'owner') === 'rider' ? reviewRiderDocument : approvals.reviewDocument;
      sendData(res, await review(dependencies, adminOf(res), param(res, 'documentId'), input, clientOf(req)));
    },
    listMedicines: async (_req, res) => {
      const { items, nextCursor } = await catalogue.listMedicines(dependencies, res.locals.input.query as z.infer<typeof schema.catalogueQuery>);
      sendData(res, items, { nextCursor });
    },
    editMedicine: async (req, res) => {
      const changes = res.locals.input.body as Parameters<typeof catalogue.editMedicine>[3];
      sendData(res, await catalogue.editMedicine(dependencies, adminOf(res), param(res, 'medicineId'), changes, clientOf(req)));
    },
    addMedicine: async (req, res) => {
      const input = res.locals.input.body as z.infer<typeof management.medicineBody>;
      sendData(res, await catalogue.addMedicine(dependencies, adminOf(res), input, clientOf(req)), { status: 201 });
    },
    listCategories: async (_req, res) => sendData(res, await catalogue.listCategories(dependencies)),
    addCategory: async (req, res) => {
      const input = res.locals.input.body as z.infer<typeof management.categoryBody>;
      sendData(res, await catalogue.addCategory(dependencies, adminOf(res), input, clientOf(req)), { status: 201 });
    },
    editCategory: async (req, res) => {
      const changes = res.locals.input.body as Parameters<typeof catalogue.editCategory>[3];
      sendData(res, await catalogue.editCategory(dependencies, adminOf(res), Number(param(res, 'categoryId')), changes, clientOf(req)));
    },
  }) satisfies Record<string, RequestHandler>;
