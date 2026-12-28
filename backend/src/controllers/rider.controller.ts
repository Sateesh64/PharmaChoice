import type { RequestHandler, Response } from 'express';
import type { z } from 'zod';
import { currentIdentity } from '../middlewares/authenticate.js';
import * as assignments from '../services/assignment.service.js';
import * as deliveries from '../services/delivery.service.js';
import * as locations from '../services/location.service.js';
import * as inbox from '../services/pharmacyRequest.service.js';
import * as codes from '../services/qr.service.js';
import * as riders from '../services/rider.service.js';
import * as approvals from '../services/riderApproval.service.js';
import * as settlements from '../services/settlement.service.js';
import type { Dependencies } from '../types/dependencies.js';
import { clientOf } from '../utils/client.js';
import { sendData } from '../utils/respond.js';
import type { accountDecisionBody, payoutAccountBody, settlementQuery } from '../validators/finance.validator.js';
import type { decisionBody } from '../validators/pharmacy.validator.js';
import type * as schema from '../validators/rider.validator.js';

const userOf = (res: Response) => currentIdentity(res).user;
const body = <T extends z.ZodType>(res: Response) => res.locals.input.body as z.infer<T>;
const query = <T extends z.ZodType>(res: Response) => res.locals.input.query as z.infer<T>;
const param = (res: Response, name: string) => (res.locals.input.params as Record<string, string>)[name]!;
const reasonOf = (res: Response) => (res.locals.input.body as { reason: string }).reason;
const sendPage = (res: Response, { items, nextCursor }: { items: unknown[]; nextCursor: string | null }) => sendData(res, items, { nextCursor });

export const riderController = (dependencies: Dependencies) => {
  /** A step that needs nothing but the delivery itself. */
  const step =
    (work: (dependencies: Dependencies, user: ReturnType<typeof userOf>, assignmentId: string) => Promise<object>): RequestHandler =>
    async (_req, res) =>
      sendData(res, await work(dependencies, userOf(res), param(res, 'assignmentId')));
  return {
    getProfile: async (_req, res) => sendData(res, await riders.getProfile(dependencies, userOf(res))),
    saveProfile: async (req, res) => sendData(res, await riders.saveProfile(dependencies, userOf(res), body<typeof schema.profileBody>(res), clientOf(req))),
    listDocuments: async (_req, res) => sendData(res, await riders.listDocuments(dependencies, userOf(res))),
    addDocument: async (_req, res) => sendData(res, await riders.addDocument(dependencies, userOf(res), body<typeof schema.documentBody>(res)), { status: 201 }),
    submit: async (_req, res) => sendData(res, await riders.submitForApproval(dependencies, userOf(res))),
    setAvailability: async (_req, res) => sendData(res, await riders.setAvailability(dependencies, userOf(res), body<typeof schema.availabilityBody>(res))),
    savePoints: async (_req, res) => sendData(res, await locations.savePoints(dependencies, userOf(res), body<typeof schema.locationsBody>(res).points)),
    getDashboard: async (_req, res) => sendData(res, await riders.getDashboard(dependencies, userOf(res))),

    listOffers: async (_req, res) => sendData(res, await assignments.listOffers(dependencies, userOf(res))),
    accept: step(assignments.accept),
    reject: async (_req, res) => {
      await assignments.reject(dependencies, userOf(res), param(res, 'assignmentId'), body<typeof schema.rejectBody>(res).reason);
      sendData(res, { ok: true });
    },
    listDeliveries: async (_req, res) => sendPage(res, await assignments.listDeliveries(dependencies, userOf(res), query<typeof schema.deliveriesQuery>(res))),
    getDelivery: step(assignments.getDelivery),
    start: step(deliveries.start),
    arrive: async (_req, res) => sendData(res, await deliveries.arrive(dependencies, userOf(res), param(res, 'assignmentId'), body<typeof schema.placeBody>(res))),
    scan: async (_req, res) => sendData(res, await deliveries.scan(dependencies, userOf(res), param(res, 'assignmentId'), body<typeof schema.scanBody>(res))),
    collect: step(deliveries.collect),
    depart: step(deliveries.depart),
    near: step(deliveries.near),
    deliver: async (_req, res) => sendData(res, await deliveries.deliver(dependencies, userOf(res), param(res, 'assignmentId'), body<typeof schema.deliverBody>(res))),
    fail: async (_req, res) => sendData(res, await deliveries.fail(dependencies, userOf(res), param(res, 'assignmentId'), reasonOf(res))),
    release: async (_req, res) => {
      await assignments.release(dependencies, userOf(res), param(res, 'assignmentId'), reasonOf(res));
      sendData(res, { ok: true });
    },

    getEarnings: async (_req, res) => sendData(res, await settlements.getOwnPayouts(dependencies, userOf(res), 'rider')),
    listSettlements: async (_req, res) => sendPage(res, await settlements.listOwn(dependencies, userOf(res), 'rider', query<typeof settlementQuery>(res))),
    savePayoutAccount: async (req, res) =>
      sendData(res, await settlements.savePayoutAccount(dependencies, userOf(res), 'rider', body<typeof payoutAccountBody>(res), clientOf(req))),
  } satisfies Record<string, RequestHandler>;
};

export const customerDelivery = (dependencies: Dependencies) =>
  ({
    track: async (_req, res) => sendData(res, await locations.trackForCustomer(dependencies, userOf(res), param(res, 'requestId'))),
    getCode: async (_req, res) => sendData(res, await deliveries.getCode(dependencies, userOf(res), param(res, 'requestId'))),
  }) satisfies Record<string, RequestHandler>;

export const pharmacyDelivery = (dependencies: Dependencies) => {
  const sendOrder = async (res: Response) => sendData(res, await inbox.get(dependencies, userOf(res), param(res, 'requestId')));
  return {
    getRider: async (_req, res) => sendData(res, await deliveries.getRiderCard(dependencies, userOf(res), param(res, 'requestId'))),
    handOver: async (_req, res) => {
      await deliveries.handOver(dependencies, userOf(res), param(res, 'requestId'));
      await sendOrder(res);
    },
    confirmReturn: async (_req, res) => {
      await deliveries.confirmReturn(dependencies, userOf(res), param(res, 'requestId'));
      await sendOrder(res);
    },
    getCode: async (_req, res) => sendData(res, await codes.getOwnCode(dependencies, userOf(res))),
    reissueCode: async (req, res) => sendData(res, await codes.reissueOwnCode(dependencies, userOf(res), reasonOf(res), clientOf(req)), { status: 201 }),
  } satisfies Record<string, RequestHandler>;
};

export const adminDelivery = (dependencies: Dependencies) =>
  ({
    listRiders: async (_req, res) => sendPage(res, await approvals.listRiders(dependencies, query<typeof schema.riderListQuery>(res))),
    getRider: async (_req, res) => sendData(res, await approvals.getRider(dependencies, param(res, 'riderId'))),
    decide: async (req, res) =>
      sendData(res, await approvals.decide(dependencies, userOf(res), param(res, 'riderId'), body<typeof decisionBody>(res), clientOf(req))),
    setCapacity: async (req, res) => {
      const { maxActiveDeliveries } = body<typeof schema.capacityBody>(res);
      sendData(res, await approvals.setCapacity(dependencies, userOf(res), param(res, 'riderId'), maxActiveDeliveries, clientOf(req)));
    },
    getPayoutAccounts: async (req, res) => sendData(res, await settlements.getPayoutAccounts(dependencies, userOf(res), 'rider', param(res, 'riderId'), clientOf(req))),
    decidePayoutAccount: async (req, res) =>
      sendData(res, await settlements.decidePayoutAccount(dependencies, userOf(res), 'rider', param(res, 'riderId'), body<typeof accountDecisionBody>(res), clientOf(req))),
    listLive: async (_req, res) => sendData(res, await locations.trackForAdmin(dependencies)),
    listDeliveries: async (_req, res) => sendData(res, await assignments.listForAdmin(dependencies)),
    assign: async (req, res) =>
      sendData(res, await assignments.assignByAdmin(dependencies, userOf(res), param(res, 'requestId'), body<typeof schema.assignBody>(res), clientOf(req)), { status: 201 }),
    verifyPharmacy: async (req, res) => sendData(res, await deliveries.verifyByAdmin(dependencies, userOf(res), param(res, 'requestId'), reasonOf(res), clientOf(req))),
    completeDelivery: async (req, res) =>
      sendData(res, await deliveries.completeByAdmin(dependencies, userOf(res), param(res, 'requestId'), body<typeof schema.completeBody>(res), clientOf(req))),
    confirmReturn: async (req, res) => sendData(res, await deliveries.returnByAdmin(dependencies, userOf(res), param(res, 'requestId'), reasonOf(res), clientOf(req))),
    listCodes: async (_req, res) => sendData(res, await codes.listCodesForAdmin(dependencies, param(res, 'pharmacyId'))),
    reissueCode: async (req, res) =>
      sendData(res, await codes.reissueByAdmin(dependencies, userOf(res), param(res, 'pharmacyId'), reasonOf(res), clientOf(req)), { status: 201 }),
    listScans: async (_req, res) => sendPage(res, await codes.listScans(dependencies, query<typeof schema.scanQuery>(res))),
  }) satisfies Record<string, RequestHandler>;
