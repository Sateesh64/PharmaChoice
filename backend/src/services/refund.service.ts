import { ulid } from 'ulid';
import { logger } from '../config/logger.js';
import { paymentPolicy } from '../config/paymentPolicy.js';
import { insertAudit } from '../repositories/audit.repository.js';
import { recordEvent } from '../repositories/event.repository.js';
import { listOrderLines } from '../repositories/order.repository.js';
import * as payments from '../repositories/payment.repository.js';
import type { Payment } from '../repositories/payment.repository.js';
import * as quotations from '../repositories/quotation.repository.js';
import type { Quotation } from '../repositories/quotation.repository.js';
import * as refunds from '../repositories/refund.repository.js';
import type { Bearer, Refund, RefundStatus, RefundStep } from '../repositories/refund.repository.js';
import * as requests from '../repositories/request.repository.js';
import type { Client, User } from '../types/auth.js';
import type { Dependencies, Queryable } from '../types/dependencies.js';
import { refundableStatuses } from '../types/request.js';
import { AppError, notFound } from '../utils/errors.js';
import { toPaise, toRupees } from '../utils/money.js';
import { totalOf } from '../utils/quotationMath.js';
import { partOf } from '../utils/settlementMath.js';
import { withTransaction } from '../utils/transaction.js';
import { GatewayError, type GatewayRefund, type PaymentProviderName } from './integrations/payment/interface.js';
import { recoverRefund } from './settlement.service.js';

const noRefund = () => notFound('This refund was not found');
const SYSTEM = { actorId: null, ip: 'system' };

// ---------------------------------------------------------------- Views

/** For the customer. */
export const refundView = (refund: Refund) => ({
  id: refund.publicId,
  paymentId: refund.paymentPublicId,
  requestId: refund.requestPublicId,
  requestNumber: refund.requestNumber,
  amount: refund.amount,
  status: refund.status,
  isTest: refund.isTest,
  reason: refund.reason,
  createdAt: refund.createdAt.toISOString(),
  ...(refund.status === 'rejected' && refund.decisionReason ? { decisionReason: refund.decisionReason } : {}),
  ...(refund.completedAt ? { completedAt: refund.completedAt.toISOString() } : {}),
});

const adminView = (refund: Refund, steps: RefundStep[]) => ({
  ...refundView(refund),
  medicineAmount: refund.medicineAmount,
  serviceAmount: refund.serviceAmount,
  borneBy: refund.borneBy,
  raisedBySystem: refund.requestedBy === null,
  ...(refund.decisionReason ? { decisionReason: refund.decisionReason } : {}),
  ...(refund.failureReason ? { failureReason: refund.failureReason } : {}),
  steps: steps.filter(({ refundId }) => refundId === refund.id).map(({ action, at, by }) => ({ action, at: at.toISOString(), by: by ?? 'PharmaChoice' })),
});

const adminViews = async (db: Queryable, found: Refund[]) => {
  const steps = await refunds.listSteps(db, found.map(({ id }) => id));
  return found.map((refund) => adminView(refund, steps));
};

export const viewsOfRequest = async (db: Queryable, requestId: number) => adminViews(db, await refunds.searchRefunds(db, { requestId, limit: 50 }));

// ---------------------------------------------------------------- Raising a refund

interface Parts {
  medicine: bigint;
  service: bigint;
}

const partsOf = (quotation: Quotation): Parts => {
  const medicine = toPaise(quotation.medicineTotal) - toPaise(quotation.discount);
  return { medicine, service: toPaise(quotation.grandTotal) - medicine };
};

/** What the customer has paid and not been promised back yet. The order must be locked. */
async function refundable(tx: Queryable, payment: Payment, quotation: Quotation): Promise<Parts> {
  const all = partsOf(quotation);
  const used = await refunds.sumRefunds(tx, payment.id);
  return { medicine: all.medicine - toPaise(used.medicine), service: all.service - toPaise(used.service) };
}

/** Records one step of a refund in the log, and tells the people it concerns. */
async function step(tx: Queryable, id: number, action: string, who: { actorId: number | null; ip: string }, after?: Record<string, unknown>): Promise<void> {
  await insertAudit(tx, { ...who, action: `refund.${action}`, entityType: 'refund', entityId: id, ...(after ? { after } : {}) });
  await recordEvent(tx, { type: 'refund.changed', refundId: id, step: action });
}

/** Gives back everything that is left, without waiting for anyone. For orders that will not be delivered. */
export async function refundEverything(tx: Queryable, payment: Payment, reason: string): Promise<void> {
  const left = await refundable(tx, payment, await quotations.findQuotationById(tx, payment.quotationId));
  if (left.medicine + left.service <= 0n) return;
  const id = await refunds.insertRefund(tx, {
    publicId: ulid(),
    paymentId: payment.id,
    medicineAmount: toRupees(left.medicine),
    serviceAmount: toRupees(left.service),
    borneBy: 'platform', // the pharmacy was not paid, so there is nothing to take back from it
    reason,
    requestedBy: null,
  });
  await step(tx, id, 'requested', SYSTEM, { reason });
  await refunds.decideRefund(tx, id, { status: 'approved', adminId: null, reason: null, borneBy: 'platform' });
  await step(tx, id, 'approved', SYSTEM);
}

async function raise(
  tx: Queryable,
  payment: Payment,
  refund: { medicine: bigint; service: bigint; borneBy: Bearer; reason: string },
  who: { actorId: number; ip: string },
): Promise<string> {
  const left = await refundable(tx, payment, await quotations.findQuotationById(tx, payment.quotationId));
  if (refund.medicine + refund.service <= 0n) throw new AppError(422, 'NOTHING_TO_REFUND', 'Enter an amount above zero');
  if (refund.medicine > left.medicine || refund.service > left.service) {
    const message = `At most ₹${toRupees(left.medicine)} for medicines and ₹${toRupees(left.service)} for delivery and fees can still be refunded`;
    throw new AppError(422, 'REFUND_TOO_LARGE', message);
  }
  const publicId = ulid();
  const id = await refunds.insertRefund(tx, {
    publicId,
    paymentId: payment.id,
    medicineAmount: toRupees(refund.medicine),
    serviceAmount: toRupees(refund.service),
    borneBy: refund.borneBy,
    reason: refund.reason,
    requestedBy: who.actorId,
  });
  await step(tx, id, 'requested', who, { reason: refund.reason });
  return publicId;
}

/** For medicines that were wrong, damaged or missing. An administrator decides. Before delivery, the order is cancelled instead. */
export async function requestByCustomer(
  { db }: Dependencies,
  user: User,
  requestId: string,
  input: { reason: string; itemIds: string[] },
  client: Client,
) {
  return withTransaction(db, async (tx) => {
    const request = await requests.findCustomerRequest(tx, user.id, requestId, { lock: true });
    if (!request) throw notFound('This request was not found');
    const payment = await payments.findLivePayment(tx, request.id);
    if (payment?.status !== 'captured' || !refundableStatuses.includes(request.status)) {
      throw new AppError(409, 'WRONG_STATUS', 'You can ask for a refund after the delivery. Before that, cancel the order');
    }
    const earlier = await refunds.searchRefunds(tx, { requestId: request.id, limit: 50 });
    if (earlier.some(({ status }) => ['requested', 'approved', 'processing'].includes(status))) {
      throw new AppError(409, 'REFUND_IN_PROGRESS', 'A refund for this order is already being looked at');
    }
    const lines = await listOrderLines(tx, payment.quotationId);
    const chosen = input.itemIds.length ? lines.filter(({ position }) => input.itemIds.includes(String(position))) : lines;
    if (!chosen.length || (input.itemIds.length && chosen.length !== new Set(input.itemIds).size)) throw notFound('A medicine was not found in this order');
    // A discount covered the whole order, so each medicine carries its part of it.
    const { medicine } = partsOf(await quotations.findQuotationById(tx, payment.quotationId));
    const publicId = await raise(
      tx,
      payment,
      { medicine: partOf(medicine, totalOf(chosen), totalOf(lines)), service: 0n, borneBy: 'pharmacy', reason: input.reason },
      { actorId: user.id, ip: client.ip },
    );
    return refundView((await refunds.findRefund(tx, publicId))!);
  });
}

export async function raiseByAdmin(
  { db }: Dependencies,
  admin: User,
  input: { paymentId: string; medicineAmount: string; serviceAmount: string; borneBy: Bearer; reason: string },
  client: Client,
) {
  const found = await payments.findPayment(db, input.paymentId);
  if (!found) throw notFound('This payment was not found');
  return withTransaction(db, async (tx) => {
    await requests.lockRequest(tx, found.requestId);
    const payment = await payments.findPaymentById(tx, found.id);
    if (payment.status !== 'captured' && payment.status !== 'captured_unused') throw new AppError(409, 'WRONG_STATUS', 'This payment has not been received');
    const amounts = { medicine: toPaise(input.medicineAmount), service: toPaise(input.serviceAmount) };
    const publicId = await raise(tx, payment, { ...amounts, borneBy: input.borneBy, reason: input.reason }, { actorId: admin.id, ip: client.ip });
    return (await adminViews(tx, [(await refunds.findRefund(tx, publicId))!]))[0];
  });
}

/** Nobody approves their own request, so taking money out always needs two people. */
export async function decide(
  { db }: Dependencies,
  admin: User,
  refundId: string,
  input: { decision: 'approve' | 'reject'; reason: string; borneBy?: Bearer | undefined },
  client: Client,
) {
  const found = await refunds.findRefund(db, refundId);
  if (!found) throw noRefund();
  return withTransaction(db, async (tx) => {
    await requests.lockRequest(tx, found.requestId);
    const refund = (await refunds.findRefund(tx, refundId))!;
    if (refund.status !== 'requested') throw new AppError(409, 'WRONG_STATUS', 'Somebody has already decided about this refund');
    if (refund.requestedBy === admin.id) throw new AppError(422, 'SECOND_PERSON_NEEDED', 'Another administrator must decide about a refund that you raised');
    const status = input.decision === 'approve' ? 'approved' : 'rejected';
    const borneBy = input.borneBy ?? refund.borneBy;
    await refunds.decideRefund(tx, refund.id, { status, adminId: admin.id, reason: input.reason, borneBy });
    await step(tx, refund.id, status, { actorId: admin.id, ip: client.ip }, { reason: input.reason, borneBy });
    return (await adminViews(tx, [(await refunds.findRefund(tx, refundId))!]))[0];
  });
}

// ---------------------------------------------------------------- Lists

export async function listForCustomer({ db }: Dependencies, user: User, { cursor, limit }: { cursor?: string | undefined; limit: number }) {
  const found = await refunds.searchRefunds(db, { customerId: user.id, before: cursor, limit: limit + 1 });
  return { items: found.slice(0, limit).map(refundView), nextCursor: found.length > limit ? (found[limit - 1]?.publicId ?? null) : null };
}

export async function listForAdmin({ db }: Dependencies, { status, cursor, limit }: { status?: RefundStatus | undefined; cursor?: string | undefined; limit: number }) {
  const found = await refunds.searchRefunds(db, { status, before: cursor, limit: limit + 1 });
  return { items: await adminViews(db, found.slice(0, limit)), nextCursor: found.length > limit ? (found[limit - 1]?.publicId ?? null) : null };
}

// ---------------------------------------------------------------- Sending refunds

/** Saves what the gateway says about a refund. The same news twice changes nothing. Returns false for a refund we do not know. */
export async function applyRefund({ db }: Pick<Dependencies, 'db'>, provider: PaymentProviderName, news: GatewayRefund): Promise<boolean> {
  const found = await refunds.findRefund(db, news.refundId);
  if (!found || found.provider !== provider) return false;
  await withTransaction(db, async (tx) => {
    await requests.lockRequest(tx, found.requestId);
    const refund = (await refunds.findRefund(tx, news.refundId))!;
    if (refund.status !== 'approved' && refund.status !== 'processing') return;
    if (refund.status === news.status) return;
    await refunds.setRefundResult(tx, refund.id, {
      status: news.status,
      providerRefundId: news.providerRefundId,
      failureReason: news.status === 'failed' ? (news.message ?? 'The gateway refused this refund') : null,
    });
    await step(tx, refund.id, news.status, SYSTEM, news.message ? { message: news.message } : undefined);
    if (news.status === 'succeeded') await recoverRefund(tx, refund);
  });
  return true;
}

/** Sends one approved refund, or asks what became of it. Asking first makes a repeat after a crash harmless. */
async function advance({ db, payments: gateway }: Pick<Dependencies, 'db' | 'payments'>, refund: Refund): Promise<void> {
  if (refund.provider !== gateway.name) {
    logger.error({ refund: refund.publicId, provider: refund.provider }, 'This refund belongs to a payment gateway that is not connected now');
    return refunds.planRefundCheck(db, refund.id, paymentPolicy.retrySeconds);
  }
  await refunds.planRefundCheck(db, refund.id, paymentPolicy.refundCheckSeconds);
  const { publicId: refundId, paymentPublicId: orderId, amount } = refund;
  try {
    const news = (await gateway.findRefund(orderId, refundId)) ?? (await gateway.createRefund({ refundId, orderId, amount, note: `Refund for ${refund.requestNumber}` }));
    await applyRefund({ db }, gateway.name, news);
  } catch (error) {
    if (!(error instanceof GatewayError)) throw error;
    if (error.isFinal) await applyRefund({ db }, gateway.name, { refundId, providerRefundId: null, status: 'failed', message: error.message });
    else await refunds.planRefundCheck(db, refund.id, paymentPolicy.retrySeconds);
    logger.error({ refund: refundId, reason: error.message }, 'A refund could not be sent');
  }
}

/** For the background worker. */
export async function sendDueRefunds(dependencies: Pick<Dependencies, 'db' | 'payments'>): Promise<{ refunds: number }> {
  const due = await refunds.findDueRefunds(dependencies.db, 50);
  for (const publicId of due) {
    const refund = (await refunds.findRefund(dependencies.db, publicId))!;
    await advance(dependencies, refund).catch((error: unknown) => logger.error({ err: error, refund: publicId }, 'A refund could not be processed'));
  }
  return { refunds: due.length };
}
