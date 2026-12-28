import type { RequestHandler, Response } from 'express';
import type { z } from 'zod';
import { currentIdentity } from '../middlewares/authenticate.js';
import * as complaints from '../services/complaint.service.js';
import * as reviews from '../services/review.service.js';
import type { Dependencies } from '../types/dependencies.js';
import { clientOf } from '../utils/client.js';
import { sendData } from '../utils/respond.js';
import type * as schema from '../validators/support.validator.js';

const userOf = (res: Response) => currentIdentity(res).user;
const param = (res: Response, name: string) => (res.locals.input.params as Record<string, string>)[name]!;
const queryOf = <T extends z.ZodType>(res: Response) => res.locals.input.query as z.infer<T>;
const bodyOf = <T extends z.ZodType>(res: Response) => res.locals.input.body as z.infer<T>;

export const supportController = (dependencies: Dependencies) =>
  ({
    raise: async (_req, res) => sendData(res, await complaints.raise(dependencies, userOf(res), bodyOf<typeof schema.complaintBody>(res)), { status: 201 }),
    listOwn: async (_req, res) => {
      const { items, nextCursor } = await complaints.listOwn(dependencies, userOf(res), queryOf<typeof schema.complaintPage>(res));
      sendData(res, items, { nextCursor });
    },
    getComplaint: async (_req, res) => sendData(res, await complaints.get(dependencies, userOf(res), param(res, 'complaintId'))),
    reply: async (_req, res) =>
      sendData(res, await complaints.reply(dependencies, userOf(res), param(res, 'complaintId'), bodyOf<typeof schema.complaintReplyBody>(res)), { status: 201 }),
    listComplaints: async (_req, res) => {
      const { items, nextCursor } = await complaints.listForAdmin(dependencies, queryOf<typeof schema.adminComplaintQuery>(res));
      sendData(res, items, { nextCursor });
    },
    manageComplaint: async (req, res) => {
      const changes = bodyOf<typeof schema.complaintEditBody>(res);
      sendData(res, await complaints.manage(dependencies, userOf(res), param(res, 'complaintId'), changes, clientOf(req)));
    },

    review: async (_req, res) =>
      sendData(res, await reviews.review(dependencies, userOf(res), param(res, 'requestId'), bodyOf<typeof schema.reviewBody>(res)), { status: 201 }),
    getPharmacy: async (_req, res) => sendData(res, await reviews.getPharmacyProfile(dependencies, param(res, 'pharmacyId'))),
    listReviews: async (_req, res) => {
      const { items, nextCursor } = await reviews.listForAdmin(dependencies, queryOf<typeof schema.adminReviewQuery>(res));
      sendData(res, items, { nextCursor });
    },
    hideReview: async (req, res) => {
      const input = bodyOf<typeof schema.reviewHideBody>(res);
      sendData(res, await reviews.setHidden(dependencies, userOf(res), Number(param(res, 'reviewId')), input, clientOf(req)));
    },
  }) satisfies Record<string, RequestHandler>;
