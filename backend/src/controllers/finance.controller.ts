import type { RequestHandler, Response } from 'express';
import type { z } from 'zod';
import { currentIdentity } from '../middlewares/authenticate.js';
import * as fees from '../services/feeRule.service.js';
import * as orders from '../services/order.service.js';
import * as payments from '../services/payment.service.js';
import * as inbox from '../services/pharmacyRequest.service.js';
import * as refunds from '../services/refund.service.js';
import * as settlements from '../services/settlement.service.js';
import type { Dependencies } from '../types/dependencies.js';
import { clientOf } from '../utils/client.js';
import { sendData } from '../utils/respond.js';
import type * as schema from '../validators/finance.validator.js';

const userOf = (res: Response) => currentIdentity(res).user;
const body = <T extends z.ZodType>(res: Response) => res.locals.input.body as z.infer<T>;
const query = <T extends z.ZodType>(res: Response) => res.locals.input.query as z.infer<T>;
const param = (res: Response, name: string) => (res.locals.input.params as Record<string, string>)[name]!;
const sendPage = (res: Response, { items, nextCursor }: { items: unknown[]; nextCursor: string | null }) => sendData(res, items, { nextCursor });

export const customerFinance = (dependencies: Dependencies) =>
  ({
    startPayment: async (_req, res) => sendData(res, await payments.start(dependencies, userOf(res), param(res, 'requestId')), { status: 201 }),
    listPayments: async (_req, res) => sendPage(res, await payments.listForCustomer(dependencies, userOf(res), query<typeof schema.pageQuery>(res))),
    getPayment: async (_req, res) => sendData(res, await payments.getForCustomer(dependencies, userOf(res), param(res, 'paymentId'))),
    checkPayment: async (_req, res) => sendData(res, await payments.checkForCustomer(dependencies, userOf(res), param(res, 'paymentId'))),
    requestRefund: async (req, res) => {
      const input = body<typeof schema.refundRequestBody>(res);
      sendData(res, await refunds.requestByCustomer(dependencies, userOf(res), param(res, 'requestId'), input, clientOf(req)), { status: 201 });
    },
    listRefunds: async (_req, res) => sendPage(res, await refunds.listForCustomer(dependencies, userOf(res), query<typeof schema.pageQuery>(res))),
    getBill: async (req, res) => sendData(res, await orders.getBillLink(dependencies, userOf(res), param(res, 'requestId'), 'customer', clientOf(req))),
  }) satisfies Record<string, RequestHandler>;

export const pharmacyFinance = (dependencies: Dependencies) => {
  const sendOrder = async (res: Response) => sendData(res, await inbox.get(dependencies, userOf(res), param(res, 'requestId')));
  return {
    prepare: async (_req, res) => {
      await orders.startPreparing(dependencies, userOf(res), param(res, 'requestId'));
      await sendOrder(res);
    },
    createBill: async (_req, res) =>
      sendData(res, await orders.createBill(dependencies, userOf(res), param(res, 'requestId'), body<typeof schema.billBody>(res).lines), { status: 201 }),
    getBill: async (req, res) => sendData(res, await orders.getBillLink(dependencies, userOf(res), param(res, 'requestId'), 'pharmacy', clientOf(req))),
    markReady: async (_req, res) => {
      await orders.markReady(dependencies, userOf(res), param(res, 'requestId'));
      await sendOrder(res);
    },
    cannotSupply: async (_req, res) => {
      const { reason } = res.locals.input.body as { reason: string };
      await orders.cannotSupply(dependencies, userOf(res), param(res, 'requestId'), reason);
      await sendOrder(res);
    },
    listSettlements: async (_req, res) => sendPage(res, await settlements.listOwn(dependencies, userOf(res), 'pharmacy', query<typeof schema.settlementQuery>(res))),
    getPayouts: async (_req, res) => sendData(res, await settlements.getOwnPayouts(dependencies, userOf(res), 'pharmacy')),
    savePayoutAccount: async (req, res) =>
      sendData(res, await settlements.savePayoutAccount(dependencies, userOf(res), 'pharmacy', body<typeof schema.payoutAccountBody>(res), clientOf(req))),
  } satisfies Record<string, RequestHandler>;
};

export const adminFinance = (dependencies: Dependencies) =>
  ({
    cancelRequest: async (req, res) => {
      const { reason } = res.locals.input.body as { reason: string };
      sendData(res, await orders.cancelByAdmin(dependencies, userOf(res), param(res, 'requestId'), reason, clientOf(req)));
    },
    listPayments: async (_req, res) => sendPage(res, await payments.listForAdmin(dependencies, query<typeof schema.adminPaymentQuery>(res))),
    recheckPayment: async (req, res) => sendData(res, await payments.recheckForAdmin(dependencies, userOf(res), param(res, 'paymentId'), clientOf(req))),
    listRefunds: async (_req, res) => sendPage(res, await refunds.listForAdmin(dependencies, query<typeof schema.adminRefundQuery>(res))),
    raiseRefund: async (req, res) =>
      sendData(res, await refunds.raiseByAdmin(dependencies, userOf(res), body<typeof schema.refundBody>(res), clientOf(req)), { status: 201 }),
    decideRefund: async (req, res) =>
      sendData(res, await refunds.decide(dependencies, userOf(res), param(res, 'refundId'), body<typeof schema.refundDecisionBody>(res), clientOf(req))),
    listSettlements: async (_req, res) => sendPage(res, await settlements.listForAdmin(dependencies, query<typeof schema.adminSettlementQuery>(res))),
    markPaid: async (req, res) => sendData(res, await settlements.markPaid(dependencies, userOf(res), body<typeof schema.markPaidBody>(res), clientOf(req))),
    getPayoutAccounts: async (req, res) =>
      sendData(res, await settlements.getPayoutAccounts(dependencies, userOf(res), 'pharmacy', param(res, 'pharmacyId'), clientOf(req))),
    decidePayoutAccount: async (req, res) => {
      const input = body<typeof schema.accountDecisionBody>(res);
      sendData(res, await settlements.decidePayoutAccount(dependencies, userOf(res), 'pharmacy', param(res, 'pharmacyId'), input, clientOf(req)));
    },
    listFeeRules: async (_req, res) => sendData(res, await fees.listFeeRules(dependencies)),
    addFeeRule: async (req, res) =>
      sendData(res, await fees.addFeeRule(dependencies, userOf(res), body<typeof schema.feeRuleBody>(res), clientOf(req)), { status: 201 }),
    listCommissionRules: async (_req, res) => sendData(res, await fees.listCommissionRules(dependencies)),
    addCommissionRule: async (req, res) =>
      sendData(res, await fees.addCommissionRule(dependencies, userOf(res), body<typeof schema.commissionRuleBody>(res), clientOf(req)), { status: 201 }),
  }) satisfies Record<string, RequestHandler>;
