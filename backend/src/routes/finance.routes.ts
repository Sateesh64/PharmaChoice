import { Router } from 'express';
import { adminFinance, customerFinance, pharmacyFinance } from '../controllers/finance.controller.js';
import { validate } from '../middlewares/validate.js';
import type { Dependencies } from '../types/dependencies.js';
import * as schema from '../validators/finance.validator.js';
import { pharmacyParams, reasonBody, requestParams } from '../validators/pharmacy.validator.js';

// Each is mounted under its role's path, where index.ts has already checked the role.
const order = { params: requestParams };

export function customerFinanceRoutes(dependencies: Dependencies): Router {
  const router = Router();
  const handle = customerFinance(dependencies);
  const payment = validate({ params: schema.paymentParams });
  router.post('/requests/:requestId/payments', validate(order), handle.startPayment);
  router.get('/payments', validate({ query: schema.pageQuery }), handle.listPayments);
  router.get('/payments/:paymentId', payment, handle.getPayment);
  router.post('/payments/:paymentId/check', payment, handle.checkPayment);
  router.post('/requests/:requestId/refund-requests', validate({ ...order, body: schema.refundRequestBody }), handle.requestRefund);
  router.get('/refunds', validate({ query: schema.pageQuery }), handle.listRefunds);
  router.get('/requests/:requestId/bill', validate(order), handle.getBill);
  return router;
}

export function pharmacyFinanceRoutes(dependencies: Dependencies): Router {
  const router = Router();
  const handle = pharmacyFinance(dependencies);
  router.post('/orders/:requestId/prepare', validate(order), handle.prepare);
  router.post('/orders/:requestId/bill', validate({ ...order, body: schema.billBody }), handle.createBill);
  router.get('/orders/:requestId/bill', validate(order), handle.getBill);
  router.post('/orders/:requestId/ready', validate(order), handle.markReady);
  router.post('/orders/:requestId/cannot-fulfil', validate({ ...order, body: reasonBody }), handle.cannotSupply);
  router.get('/settlements', validate({ query: schema.settlementQuery }), handle.listSettlements);
  router.get('/payouts', handle.getPayouts);
  router.put('/payout-account', validate({ body: schema.payoutAccountBody }), handle.savePayoutAccount);
  return router;
}

export function adminFinanceRoutes(dependencies: Dependencies): Router {
  const router = Router();
  const handle = adminFinance(dependencies);
  const pharmacy = { params: pharmacyParams };
  router.post('/requests/:requestId/cancel', validate({ ...order, body: reasonBody }), handle.cancelRequest);
  router.get('/payments', validate({ query: schema.adminPaymentQuery }), handle.listPayments);
  router.post('/payments/:paymentId/recheck', validate({ params: schema.paymentParams }), handle.recheckPayment);
  router.get('/refunds', validate({ query: schema.adminRefundQuery }), handle.listRefunds);
  router.post('/refunds', validate({ body: schema.refundBody }), handle.raiseRefund);
  router.post('/refunds/:refundId/decision', validate({ params: schema.refundParams, body: schema.refundDecisionBody }), handle.decideRefund);
  router.get('/settlements', validate({ query: schema.adminSettlementQuery }), handle.listSettlements);
  router.post('/settlements/mark-paid', validate({ body: schema.markPaidBody }), handle.markPaid);
  router.get('/pharmacies/:pharmacyId/payout-accounts', validate(pharmacy), handle.getPayoutAccounts);
  router.post('/pharmacies/:pharmacyId/payout-accounts/decision', validate({ ...pharmacy, body: schema.accountDecisionBody }), handle.decidePayoutAccount);
  router.get('/delivery-fee-rules', handle.listFeeRules);
  router.post('/delivery-fee-rules', validate({ body: schema.feeRuleBody }), handle.addFeeRule);
  router.get('/commission-rules', handle.listCommissionRules);
  router.post('/commission-rules', validate({ body: schema.commissionRuleBody }), handle.addCommissionRule);
  return router;
}
