import { ulid } from 'ulid';
import { logger } from '../config/logger.js';
import { paymentPolicy } from '../config/paymentPolicy.js';
import { insertAudit } from '../repositories/audit.repository.js';
import { recordEvent } from '../repositories/event.repository.js';
import * as payments from '../repositories/payment.repository.js';
import type { Attempt, Payment, PaymentStatus } from '../repositories/payment.repository.js';
import * as quotations from '../repositories/quotation.repository.js';
import * as requests from '../repositories/request.repository.js';
import * as reservations from '../repositories/reservation.repository.js';
import type { Client, User } from '../types/auth.js';
import type { Dependencies } from '../types/dependencies.js';
import { AppError, notFound } from '../utils/errors.js';
import { toPaise } from '../utils/money.js';
import { withTransaction } from '../utils/transaction.js';
import { beginRiderSearch, searchRidersSoon } from './assignment.service.js';
import { GatewayError, type GatewayPayment, type PaymentProviderName, type WebhookHeaders } from './integrations/payment/interface.js';
import { limitUse } from './limit.service.js';
import { reserveStock } from './order.service.js';
import { applyRefund, refundEverything } from './refund.service.js';
import { closeReservation, settleOverdue } from './reservation.service.js';
import { recordSale } from './settlement.service.js';

type Core = Pick<Dependencies, 'db' | 'redis' | 'sms' | 'payments'>;

const isOpen = ({ status }: Payment) => status === 'created' || status === 'pending';
const noPayment = () => notFound('This payment was not found');
const gatewayDown = () => new AppError(502, 'GATEWAY_UNAVAILABLE', 'The payment service does not answer. Nothing was charged. Please try again in a minute');

// ---------------------------------------------------------------- Views

export const paymentView = (payment: Payment) => ({
  id: payment.publicId,
  requestId: payment.requestPublicId,
  requestNumber: payment.requestNumber,
  amount: payment.amount,
  currency: payment.currency,
  status: payment.status,
  isTest: payment.isTest,
  createdAt: payment.createdAt.toISOString(),
  ...(isOpen(payment) ? { expiresAt: payment.expiresAt.toISOString() } : {}),
  ...(payment.failureReason ? { failureReason: payment.failureReason } : {}),
  ...(payment.capturedAt ? { capturedAt: payment.capturedAt.toISOString() } : {}),
});

const attemptView = ({ reference, method, amount, status, errorMessage, createdAt }: Attempt) => ({
  reference,
  amount,
  status,
  createdAt: createdAt.toISOString(),
  ...(method ? { method } : {}),
  ...(errorMessage ? { errorMessage } : {}),
});

/** The transaction reference helps a customer who calls their bank, so it is part of both views. */
async function views(dependencies: Pick<Dependencies, 'db'>, found: Payment[]) {
  const attempts = await payments.listAttempts(dependencies.db, found.map(({ id }) => id));
  return found.map((payment) => ({ ...paymentView(payment), attempts: attempts.filter(({ paymentId }) => paymentId === payment.id).map(attemptView) }));
}

export const viewsOfRequest = async (dependencies: Pick<Dependencies, 'db'>, requestId: number) =>
  views(dependencies, await payments.searchPayments(dependencies.db, { requestId, limit: 50 }));

export async function getForCustomer(dependencies: Dependencies, user: User, paymentId: string) {
  const payment = await payments.findCustomerPayment(dependencies.db, user.id, paymentId);
  if (!payment) throw noPayment();
  return (await views(dependencies, [payment]))[0];
}

interface Page {
  cursor?: string | undefined;
  limit: number;
}
const nextOf = (found: Payment[], limit: number) => (found.length > limit ? (found[limit - 1]?.publicId ?? null) : null);

export async function listForCustomer(dependencies: Dependencies, user: User, { cursor, limit }: Page) {
  const found = await payments.searchPayments(dependencies.db, { customerId: user.id, before: cursor, limit: limit + 1 });
  return { items: await views(dependencies, found.slice(0, limit)), nextCursor: nextOf(found, limit) };
}

export async function listForAdmin(
  dependencies: Dependencies,
  { cursor, limit, ...search }: Page & { status?: PaymentStatus | undefined; from?: string | undefined; to?: string | undefined },
) {
  const found = await payments.searchPayments(dependencies.db, { ...search, before: cursor, limit: limit + 1 });
  const page = found.slice(0, limit);
  const items = await views(dependencies, page);
  return { items: items.map((item, index) => ({ ...item, provider: page[index]!.provider, orderStatus: page[index]!.orderStatus })), nextCursor: nextOf(found, limit) };
}

// ---------------------------------------------------------------- Starting to pay

/**
 * Opens a payment for the accepted total. The amount comes from the saved quotation, never from the browser.
 * An order has at most one open payment, so pressing twice, or trying again after a failure, opens the same one.
 */
export async function start(dependencies: Dependencies, user: User, requestId: string) {
  const { db, redis, payments: gateway } = dependencies;
  await settleOverdue(dependencies, { customerId: user.id });
  await limitUse(redis, { name: 'start-payment', subject: user.publicId, max: 30, seconds: 3600 });
  const { payment, phone } = await withTransaction(db, async (tx) => {
    const request = await requests.findCustomerRequest(tx, user.id, requestId, { lock: true });
    if (!request) throw notFound('This request was not found');
    const live = await payments.findLivePayment(tx, request.id);
    if (live?.status === 'captured') throw new AppError(409, 'ALREADY_PAID', 'This order is already paid');
    const reservation = await reservations.findLiveReservation(tx, request.id);
    const quotation = reservation && (await quotations.listReservationQuotations(tx, reservation.id)).find(({ status }) => status === 'accepted');
    if (request.status !== 'payment_pending' || !reservation?.expiresAt || !quotation) {
      throw new AppError(409, 'WRONG_STATUS', 'There is nothing to pay for this order now');
    }
    if (live?.isOverdue || reservation.isOverdue) throw new AppError(410, 'PAYMENT_WINDOW_CLOSED', 'The time to pay ran out');
    if (live) return { payment: live, phone: request.contactPhone };
    const publicId = ulid();
    await payments.insertPayment(
      tx,
      {
        publicId,
        requestId: request.id,
        quotationId: quotation.id,
        customerId: user.id,
        amount: quotation.grandTotal,
        provider: gateway.name,
        isTest: gateway.isTest,
        expiresAt: reservation.expiresAt,
      },
      paymentPolicy.firstCheckSeconds,
    );
    await reservations.addGrace(tx, reservation.id, paymentPolicy.graceMinutes);
    return { payment: (await payments.findPayment(tx, publicId))!, phone: request.contactPhone };
  });

  let { session } = payment;
  if (!session) {
    try {
      const order = await gateway.createOrder({
        orderId: payment.publicId,
        amount: payment.amount,
        currency: payment.currency,
        customerId: user.publicId,
        customerPhone: phone,
        expiresAt: payment.expiresAt,
      });
      session = order.session;
      await payments.saveSession(db, payment.id, order.providerOrderId, session);
    } catch (error) {
      if (!(error instanceof GatewayError)) throw error;
      logger.error({ payment: payment.publicId, reason: error.message }, 'A payment could not be opened');
      throw gatewayDown();
    }
  }
  return {
    paymentId: payment.publicId,
    provider: payment.provider,
    isTest: payment.isTest,
    amount: payment.amount,
    providerSession: session,
    expiresAt: payment.expiresAt.toISOString(),
  };
}

// ---------------------------------------------------------------- News from the gateway

/** `problem` needs a person: the money arrived, but not as expected. */
interface Outcome {
  status: 'processed' | 'ignored' | 'failed';
  problem?: string;
  paid?: { customerPhone: string; pharmacyPhone: string; requestId: number; requestNumber: string };
}

/**
 * The only place where an order becomes paid. The news comes from a signed message or from asking the gateway, never
 * from the browser. Everything is saved together with the order locked, and the same news twice changes nothing.
 */
async function applyPayment({ db }: Pick<Dependencies, 'db'>, provider: PaymentProviderName, news: GatewayPayment): Promise<Outcome> {
  const found = await payments.findPayment(db, news.orderId);
  if (!found || found.provider !== provider) return { status: 'ignored', problem: 'Unknown order' };
  return withTransaction(db, async (tx): Promise<Outcome> => {
    const request = await requests.lockRequest(tx, found.requestId);
    const payment = await payments.findPaymentById(tx, found.id);
    const known = (await payments.listAttempts(tx, [payment.id])).find(({ reference }) => reference === news.paymentId);
    await payments.saveAttempt(tx, payment.id, provider, news);

    if (news.status !== 'succeeded') {
      if (known?.status !== 'succeeded') {
        await payments.markTried(tx, payment.id, news.status === 'failed' ? (news.errorMessage ?? 'The payment did not go through') : null);
        if (news.status === 'failed' && known?.status !== 'failed' && isOpen(payment)) await recordEvent(tx, { type: 'payment.failed', requestId: request.id });
      }
      return { status: 'processed' };
    }
    if (news.currency !== payment.currency || toPaise(news.amount) !== toPaise(payment.amount)) {
      if (known?.status !== 'succeeded') await recordEvent(tx, { type: 'payment.problem', requestId: request.id });
      return { status: 'failed', problem: `Received ${news.currency} ${news.amount} instead of ${payment.currency} ${payment.amount} (${news.paymentId})` };
    }
    if (payment.capturedAt) {
      if (known?.status === 'succeeded') return { status: 'processed' };
      await recordEvent(tx, { type: 'payment.problem', requestId: request.id });
      return { status: 'failed', problem: `A second payment for the same order succeeded (${news.paymentId}). Return it in the dashboard of the gateway` };
    }

    const quotation = await quotations.findQuotationById(tx, payment.quotationId);
    const reservation = await reservations.findLiveReservation(tx, request.id);
    const isExpected = isOpen(payment) && request.status === 'payment_pending' && reservation?.status === 'active' && reservation.id === quotation.reservationId;
    if (!isExpected) {
      await payments.markCaptured(tx, payment.id, 'captured_unused');
      await refundEverything(tx, payment, 'The payment arrived after the order was closed');
      return { status: 'processed' };
    }
    await payments.markCaptured(tx, payment.id, 'captured');
    await reservations.convertReservation(tx, reservation.id);
    await reserveStock(tx, quotation);
    await recordSale(tx, quotation, payment.id);
    await requests.changeStatus(tx, { requestId: request.id, from: request.status, to: 'paid', actorRole: 'gateway', actorId: null });
    await beginRiderSearch(tx, request.id);
    const phones = await requests.findPhones(tx, request.id, quotation.pharmacyId);
    return { status: 'processed', paid: { ...phones, requestId: request.id, requestNumber: request.requestNumber } };
  });
}

/** The payment stands even if a text cannot be sent. Both sides also see it on the website. */
async function tellBoth({ sms }: Pick<Dependencies, 'sms'>, { customerPhone, pharmacyPhone, requestNumber }: NonNullable<Outcome['paid']>): Promise<void> {
  const messages = [
    { to: customerPhone, template: 'payment_received' as const, values: { requestNumber } },
    { to: pharmacyPhone, template: 'order_paid' as const, values: { requestNumber } },
  ];
  for (const message of messages) {
    await sms.send(message).catch((error: unknown) => logger.error({ err: error }, 'A text about a payment could not be sent'));
  }
}

async function takeNews(dependencies: Core, provider: PaymentProviderName, news: GatewayPayment): Promise<Outcome> {
  const outcome = await applyPayment(dependencies, provider, news);
  if (outcome.paid) {
    await tellBoth(dependencies, outcome.paid);
    await searchRidersSoon(dependencies, outcome.paid.requestId);
  }
  if (outcome.status === 'failed') logger.error({ payment: news.orderId, problem: outcome.problem }, 'A payment needs an administrator');
  return outcome;
}

/** Checks the signature and saves the message. Returns the number of a new message, or nothing for one we already have. */
export async function receiveWebhook({ db, payments: gateway }: Dependencies, provider: string, rawBody: Buffer, headers: WebhookHeaders): Promise<number | undefined> {
  if (provider !== gateway.name) throw notFound('This address does not exist');
  const event = gateway.readWebhook(rawBody, headers);
  if (!event) {
    logger.warn({ provider }, 'A payment message with a wrong signature was refused');
    throw new AppError(401, 'INVALID_SIGNATURE', 'The signature is not valid');
  }
  return payments.insertEvent(db, gateway.name, event);
}

export async function processEvent(dependencies: Core, id: number): Promise<void> {
  const { provider, event, isWaiting, ageHours } = await payments.findEvent(dependencies.db, id);
  if (!isWaiting) return;
  try {
    let outcome: Outcome = { status: 'ignored' };
    if (event.payment) outcome = await takeNews(dependencies, provider, event.payment);
    else if (event.refund) outcome = { status: (await applyRefund(dependencies, provider, event.refund)) ? 'processed' : 'ignored' };
    await payments.finishEvent(dependencies.db, id, outcome.status, outcome.problem);
  } catch (error) {
    logger.error({ err: error, event: id }, 'A payment message could not be processed');
    await payments.finishEvent(dependencies.db, id, ageHours >= paymentPolicy.retryEventsHours ? 'failed' : 'received', (error as Error).message);
  }
}

// ---------------------------------------------------------------- Asking the gateway

/** Ends an unpaid order whose time is over. */
async function closeUnpaid({ db }: Pick<Dependencies, 'db'>, { id, requestId }: Payment): Promise<void> {
  await withTransaction(db, async (tx) => {
    const request = await requests.lockRequest(tx, requestId);
    if (!isOpen(await payments.findPaymentById(tx, id))) return;
    const reservation = await reservations.findLiveReservation(tx, requestId);
    if (request.status === 'payment_pending' && reservation?.status === 'active') {
      await closeReservation(tx, request, reservation, { status: 'expired', actor: { role: 'system', id: null }, reason: 'The time to pay ran out' });
    } else {
      await payments.closeOpenPayment(tx, requestId);
    }
  });
}

/** Asks the gateway about one payment. When the time is over, it is closed there first, so nothing can be paid in between. */
export async function check(dependencies: Core, publicId: string): Promise<void> {
  const { db, payments: gateway } = dependencies;
  const payment = await payments.findPayment(db, publicId);
  if (!payment || payment.capturedAt) return;
  if (payment.provider !== gateway.name) {
    logger.error({ payment: publicId, provider: payment.provider }, 'This payment belongs to a payment gateway that is not connected now');
    await payments.planCheck(db, payment.id, isOpen(payment) ? paymentPolicy.retrySeconds : 86_400);
    return;
  }
  const isOver = payment.isOverdue || !isOpen(payment);
  try {
    if (isOver && !payment.gatewayClosedAt) await gateway.closeOrder(publicId);
    for (const news of await gateway.listPayments(publicId)) await takeNews(dependencies, gateway.name, news);
  } catch (error) {
    await payments.planCheck(db, payment.id, paymentPolicy.retrySeconds);
    throw error;
  }
  if (!isOver) return payments.planCheck(db, payment.id, paymentPolicy.checkEverySeconds);
  if (payment.gatewayClosedAt) return payments.planCheck(db, payment.id, null);
  await payments.markClosedAtGateway(db, payment.id);
  await closeUnpaid(dependencies, payment);
  await payments.planCheck(db, payment.id, paymentPolicy.lastCheckMinutes * 60);
}

/** The payment page sent the customer back. That proves nothing, so the gateway is asked. */
export async function checkForCustomer(dependencies: Dependencies, user: User, paymentId: string) {
  const payment = await payments.findCustomerPayment(dependencies.db, user.id, paymentId);
  if (!payment) throw noPayment();
  if (isOpen(payment)) {
    await limitUse(dependencies.redis, { name: 'check-payment', subject: user.publicId, max: paymentPolicy.checksPerMinute, seconds: 60 });
    await check(dependencies, paymentId).catch((error: unknown) => {
      if (!(error instanceof GatewayError)) throw error; // the background worker asks again
    });
  }
  return getForCustomer(dependencies, user, paymentId);
}

export async function recheckForAdmin(dependencies: Dependencies, admin: User, paymentId: string, client: Client) {
  const { db } = dependencies;
  const payment = await payments.findPayment(db, paymentId);
  if (!payment) throw noPayment();
  await insertAudit(db, { actorId: admin.id, action: 'payment.recheck', entityType: 'payment', entityId: payment.id, ip: client.ip });
  await check(dependencies, paymentId).catch((error: unknown) => {
    throw error instanceof GatewayError ? gatewayDown() : error;
  });
  return (await views(dependencies, [(await payments.findPayment(db, paymentId))!]))[0];
}

/** For the background worker: messages that are still waiting, then payments that nobody has told us about. */
export async function followUp(dependencies: Core): Promise<{ messages: number; checks: number }> {
  const { db } = dependencies;
  const events = await payments.findWaitingEvents(db, 100);
  for (const id of events) await processEvent(dependencies, id);
  const due = await payments.findDueChecks(db, 50);
  for (const publicId of due) {
    await check(dependencies, publicId).catch((error: unknown) => logger.error({ err: error, payment: publicId }, 'A payment could not be checked'));
  }
  return { messages: events.length, checks: due.length };
}
