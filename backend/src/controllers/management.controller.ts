import type { RequestHandler, Response } from 'express';
import type { z } from 'zod';
import { currentIdentity } from '../middlewares/authenticate.js';
import * as audit from '../services/audit.service.js';
import * as monitor from '../services/monitor.service.js';
import * as people from '../services/people.service.js';
import * as reports from '../services/report.service.js';
import * as settings from '../services/settings.service.js';
import type { Dependencies } from '../types/dependencies.js';
import { clientOf } from '../utils/client.js';
import { sendData } from '../utils/respond.js';
import type * as schema from '../validators/management.validator.js';

const userOf = (res: Response) => currentIdentity(res).user;
const param = (res: Response, name: string) => (res.locals.input.params as Record<string, string>)[name]!;
const queryOf = <T extends z.ZodType>(res: Response) => res.locals.input.query as z.infer<T>;
const bodyOf = <T extends z.ZodType>(res: Response) => res.locals.input.body as z.infer<T>;

function sendReport(res: Response, report: reports.Report, format: 'json' | 'csv'): void {
  if (format === 'json') return void sendData(res, report);
  res.attachment(`pharmachoice-${report.report}-${report.from}-to-${report.to}.csv`).type('text/csv').send(reports.reportAsCsv(report));
}

export const managementController = (dependencies: Dependencies) =>
  ({
    getOverview: async (_req, res) => sendData(res, await reports.getOverview(dependencies, queryOf<typeof schema.overviewQuery>(res))),

    listCustomers: async (_req, res) => {
      const { items, nextCursor } = await people.listCustomers(dependencies, queryOf<typeof schema.peopleQuery>(res));
      sendData(res, items, { nextCursor });
    },
    getCustomer: async (req, res) => sendData(res, await people.getCustomer(dependencies, userOf(res), param(res, 'userId'), clientOf(req))),
    setUserStatus: async (req, res) =>
      sendData(res, await people.setStatus(dependencies, userOf(res), param(res, 'userId'), bodyOf<typeof schema.userStatusBody>(res), clientOf(req))),
    listAdmins: async (_req, res) => {
      const { items, nextCursor } = await people.listAdmins(dependencies, queryOf<typeof schema.peopleQuery>(res));
      sendData(res, items, { nextCursor });
    },
    inviteAdmin: async (req, res) =>
      sendData(res, await people.inviteAdmin(dependencies, userOf(res), bodyOf<typeof schema.inviteBody>(res), clientOf(req)), { status: 201 }),
    withdrawInvitation: async (req, res) => {
      await people.withdrawInvitation(dependencies, userOf(res), param(res, 'userId'), clientOf(req));
      sendData(res, { ok: true });
    },
    acceptInvitation: async (req, res) => {
      const { token, newPassword } = bodyOf<typeof schema.acceptInviteBody>(res);
      await people.acceptInvitation(dependencies, token, newPassword, clientOf(req));
      sendData(res, { ok: true });
    },

    listDocuments: async (_req, res) => {
      const { items, nextCursor } = await monitor.listDocuments(dependencies, queryOf<typeof schema.documentQuery>(res));
      sendData(res, items, { nextCursor });
    },
    listOrders: async (_req, res) => {
      const { items, nextCursor } = await monitor.listOrders(dependencies, queryOf<typeof schema.orderQuery>(res));
      sendData(res, items, { nextCursor });
    },
    getOrder: async (req, res) => sendData(res, await monitor.getOrder(dependencies, userOf(res), param(res, 'requestId'), clientOf(req))),
    releaseReservation: async (req, res) => {
      await monitor.releaseReservation(dependencies, userOf(res), param(res, 'requestId'), bodyOf<typeof schema.reasonBody>(res).reason, clientOf(req));
      sendData(res, { ok: true });
    },

    getAdminReport: async (req, res) => {
      const options = queryOf<typeof schema.reportOptions>(res);
      sendReport(res, await reports.getAdminReport(dependencies, userOf(res), param(res, 'report') as reports.AdminReport, options, clientOf(req)), options.format);
    },
    getPharmacyReport: async (_req, res) => {
      const options = queryOf<typeof schema.reportOptions>(res);
      sendReport(res, await reports.getPharmacyReport(dependencies, userOf(res), param(res, 'report') as reports.PharmacyReport, options), options.format);
    },

    listSettings: async (_req, res) => sendData(res, await settings.list(dependencies)),
    changeSetting: async (req, res) =>
      sendData(res, await settings.change(dependencies, userOf(res), param(res, 'key'), bodyOf<typeof schema.settingBody>(res), clientOf(req))),
    listAudit: async (_req, res) => {
      const { items, nextCursor } = await audit.list(dependencies, queryOf<typeof schema.auditQuery>(res));
      sendData(res, items, { nextCursor });
    },
  }) satisfies Record<string, RequestHandler>;
