import { ulid } from 'ulid';
import { logger } from '../config/logger.js';
import { findLiveAssignment } from '../repositories/assignment.repository.js';
import { insertAudit } from '../repositories/audit.repository.js';
import { recordEvent } from '../repositories/event.repository.js';
import { insertBillFile } from '../repositories/file.repository.js';
import * as orders from '../repositories/order.repository.js';
import type { Bill, BillLine, OrderLine } from '../repositories/order.repository.js';
import { findLivePayment } from '../repositories/payment.repository.js';
import { findQuotationById, type Quotation } from '../repositories/quotation.repository.js';
import * as requests from '../repositories/request.repository.js';
import type { StoredRequest } from '../repositories/request.repository.js';
import * as reservations from '../repositories/reservation.repository.js';
import { getCancelLimit } from '../repositories/settings.repository.js';
import type { Client, Role, User } from '../types/auth.js';
import type { Dependencies, Queryable } from '../types/dependencies.js';
import { beforeCollectionStatuses, cancellableStatuses, fullRefundStatuses, preparableStatuses, statusLabels, type RequestStatus } from '../types/request.js';
import { printBill } from '../utils/billPdf.js';
import { AppError, notFound, type FieldProblem } from '../utils/errors.js';
import { indianDate } from '../utils/openingHours.js';
import { withTransaction } from '../utils/transaction.js';
import { stopRiders } from './assignment.service.js';
import { requireApproved, requireBusiness } from './business.service.js';
import { createLink } from './file.service.js';
import { refundEverything } from './refund.service.js';
import { closeReservation, settleOverdue } from './reservation.service.js';
import { cancelSale } from './settlement.service.js';

const noOrder = () => notFound('This order was not found');

// ---------------------------------------------------------------- Stock

/**
 * Takes the paid medicines out of stock, the first to expire first. The pharmacy has confirmed them, so a stock list
 * that shows too few does not stop the order: what is listed is taken, and the pharmacist enters the real batches later.
 */
export async function reserveStock(tx: Queryable, quotation: Quotation): Promise<void> {
  for (const line of await orders.listOrderLines(tx, quotation.id)) {
    if (line.medicineId === null) continue;
    let missing = line.quantity;
    for (const batch of await orders.lockBatches(tx, quotation.pharmacyId, line.medicineId)) {
      const quantity = batch.isExpired ? 0 : Math.min(missing, batch.quantity);
      if (!quantity) continue;
      await orders.takeFromBatch(tx, { requestId: quotation.requestId, lineId: line.id, batchId: batch.id, quantity });
      missing -= quantity;
    }
  }
}

// ---------------------------------------------------------------- Stopping an order

interface Stop {
  actor: { role: Role; id: number };
  /** Words the customer will read. */
  reason: string;
}

/** Stops a paid order before anything has left the pharmacy: the stock goes back, and so does all of the money. */
async function cancelPaid(tx: Queryable, request: StoredRequest, { actor, reason }: Stop): Promise<void> {
  const payment = await findLivePayment(tx, request.id);
  const reservation = await reservations.findLiveReservation(tx, request.id);
  if (payment?.status !== 'captured' || !reservation) throw new Error('A paid order has no payment');
  await requests.saveCancellation(tx, request.id, actor.id, reason);
  await requests.changeStatus(tx, { requestId: request.id, from: request.status, to: 'cancelled', actorRole: actor.role, actorId: actor.id, reason });
  await reservations.noteStoppedOrder(tx, reservation.id, actor.id, reason);
  await recordEvent(tx, { type: 'reservation.ended', requestId: request.id, pharmacyId: reservation.pharmacyId, byPharmacy: actor.role === 'pharmacy' });
  await stopRiders(tx, request.id, 'The order was cancelled');
  await orders.returnStock(tx, request.id);
  await cancelSale(tx, request.id);
  await refundEverything(tx, payment, reason);
}

const beforeArrival: readonly RequestStatus[] = ['rider_assigned', 'rider_to_pharmacy'];

/** A rider holds the order, but the package has not left the pharmacy. */
const isStillInPharmacy = async (db: Queryable, request: StoredRequest) =>
  beforeCollectionStatuses.includes(request.status) && !(await findLiveAssignment(db, request.id))?.handedOverAt;

/** How long a customer can cancel a paid order is a setting. By default, only until a rider accepts it. */
export async function customerCanCancel(db: Queryable, request: StoredRequest): Promise<boolean> {
  if (cancellableStatuses.includes(request.status) || fullRefundStatuses.includes(request.status)) return true;
  if (!beforeCollectionStatuses.includes(request.status)) return false;
  const limit = await getCancelLimit(db);
  if (limit === 'rider_at_pharmacy') return beforeArrival.includes(request.status);
  return limit === 'handover' && isStillInPharmacy(db, request);
}

/** Cancels an order. An administrator can always do this until the package is handed over. The order must be locked. */
export async function cancelOrder(tx: Queryable, request: StoredRequest, stop: Stop): Promise<void> {
  if (fullRefundStatuses.includes(request.status)) return cancelPaid(tx, request, stop);
  const isAllowed = await (stop.actor.role === 'admin' ? isStillInPharmacy : customerCanCancel)(tx, request);
  if (beforeCollectionStatuses.includes(request.status) && isAllowed) return cancelPaid(tx, request, stop);
  if (!cancellableStatuses.includes(request.status)) {
    throw new AppError(409, 'TOO_LATE_TO_CANCEL', `This request can no longer be cancelled here. The status is: ${statusLabels[request.status]}`);
  }
  await requests.closeBroadcasts(tx, request.id, 'The request was cancelled');
  await requests.saveCancellation(tx, request.id, stop.actor.id, stop.reason);
  const reservation = await reservations.findLiveReservation(tx, request.id);
  if (reservation) return closeReservation(tx, request, reservation, { status: 'cancelled', ...stop });
  await requests.changeStatus(tx, {
    requestId: request.id,
    from: request.status,
    to: 'cancelled',
    actorRole: stop.actor.role,
    actorId: stop.actor.id,
    reason: stop.reason,
  });
}

/** For the page of an administrator, who can cancel longer than a customer. */
export const adminCanCancel = async (db: Queryable, request: StoredRequest) =>
  cancellableStatuses.includes(request.status) || fullRefundStatuses.includes(request.status) || isStillInPharmacy(db, request);

export async function cancelByAdmin(dependencies: Dependencies, admin: User, requestId: string, reason: string, client: Client) {
  const { db } = dependencies;
  const id = await requests.findRequestId(db, requestId);
  if (!id) throw noOrder();
  await settleOverdue(dependencies, { requestId: id });
  return withTransaction(db, async (tx) => {
    const request = await requests.lockRequest(tx, id);
    if (request.status !== 'cancelled') {
      await cancelOrder(tx, request, { actor: { role: 'admin', id: admin.id }, reason });
      await insertAudit(tx, {
        actorId: admin.id,
        action: 'request.cancel',
        entityType: 'request',
        entityId: id,
        before: { status: request.status },
        after: { reason },
        ip: client.ip,
      });
    }
    return { id: request.publicId, requestNumber: request.requestNumber, status: 'cancelled', statusLabel: statusLabels.cancelled };
  });
}

// ---------------------------------------------------------------- Preparing a paid order

interface Order {
  tx: Queryable;
  request: StoredRequest;
  quotation: Quotation;
}

/** Runs work on a paid order of this pharmacy, with the order locked. */
async function onOrder<T>({ db }: Dependencies, user: User, requestId: string, work: (order: Order) => Promise<T>, options = { approvedOnly: true }): Promise<T> {
  const business = await (options.approvedOnly ? requireApproved : requireBusiness)(db, user);
  const entry = await reservations.findInboxEntry(db, business.id, requestId);
  if (!entry) throw noOrder();
  return withTransaction(db, async (tx) => {
    const request = await requests.lockRequest(tx, entry.requestId);
    const reservation = await reservations.findLiveReservation(tx, request.id);
    const payment = await findLivePayment(tx, request.id);
    if (reservation?.pharmacyId !== business.id || reservation.status !== 'converted') throw new AppError(409, 'WRONG_STATUS', 'This order is not paid yet');
    if (payment?.status !== 'captured' || !preparableStatuses.includes(request.status)) {
      throw new AppError(409, 'WRONG_STATUS', `This cannot be done now. The status is: ${statusLabels[request.status]}`);
    }
    return work({ tx, request, quotation: await findQuotationById(tx, payment.quotationId) });
  });
}

export const startPreparing = (dependencies: Dependencies, user: User, requestId: string) =>
  onOrder(dependencies, user, requestId, async ({ tx, request }) => {
    if (request.preparationStatus === 'not_started') await orders.setPreparation(tx, request.id, 'preparing');
  });

export const markReady = (dependencies: Dependencies, user: User, requestId: string) =>
  onOrder(dependencies, user, requestId, async ({ tx, request }) => {
    if (request.preparationStatus === 'ready') return; // pressed twice
    if (!(await orders.findBill(tx, request.id))) throw new AppError(409, 'BILL_MISSING', 'Make the bill first');
    await orders.setPreparation(tx, request.id, 'ready');
  });

/** Allowed also for a pharmacy whose approval has just ended, so that the customer gets the money back. */
export const cannotSupply = (dependencies: Dependencies, user: User, requestId: string, reason: string) =>
  onOrder(
    dependencies,
    user,
    requestId,
    async ({ tx, request }) => {
      if (!fullRefundStatuses.includes(request.status)) throw new AppError(409, 'WRONG_STATUS', 'A rider is already on the way. Please contact support');
      await cancelPaid(tx, request, { actor: { role: 'pharmacy', id: user.id }, reason: `The pharmacy cannot supply this order: ${reason}` });
    },
    { approvedOnly: false },
  );

// ---------------------------------------------------------------- The bill

export interface BillInput {
  quotationItemId: string;
  batchNumber: string;
  expiresOn: string;
  quantity: number;
}

const batchView = ({ batchNumber, expiresOn, quantity }: Omit<BillInput, 'quotationItemId'>) => ({ batchNumber, expiresOn, quantity });
const billView = (bill: Bill) => ({
  id: bill.publicId,
  billNumber: bill.billNumber,
  netTotal: bill.netTotal,
  createdAt: bill.createdAt.toISOString(),
  ...(bill.fileId ? { fileId: bill.fileId } : {}),
});

/** What the pharmacy needs to pack a paid order. Suggests the batches that were taken from stock. */
export async function packingView(db: Queryable, requestId: number, preparationStatus: string) {
  const payment = await findLivePayment(db, requestId);
  if (payment?.status !== 'captured') return undefined;
  const taken = await orders.listAllocations(db, requestId);
  const bill = await orders.findBill(db, requestId);
  return {
    preparationStatus,
    isTest: payment.isTest,
    paidAt: payment.capturedAt!.toISOString(),
    lines: (await orders.listOrderLines(db, payment.quotationId)).map((line) => ({
      id: String(line.position),
      medicineName: line.medicineName,
      ...(line.strength ? { strength: line.strength } : {}),
      unit: line.unit,
      quantity: line.quantity,
      batches: taken.filter(({ lineId }) => lineId === line.id).map(batchView),
    })),
    ...(bill ? { bill: billView(bill) } : {}),
  };
}

/** The year from April to March, as Indian bills are numbered: 2627 for April 2026 to March 2027. */
export function financialYear(today = indianDate()): string {
  const [year = 0, month = 0] = today.split('-').map(Number);
  const start = month >= 4 ? year : year - 1;
  return `${String(start).slice(-2)}${String(start + 1).slice(-2)}`;
}

/** Every unit that was paid for must have a batch, and nothing else may be on the bill. */
function checkBatches(lines: OrderLine[], given: BillInput[]): void {
  const problems: FieldProblem[] = [];
  const seen = new Set<string>();
  for (const [index, batch] of given.entries()) {
    const field = `lines.${index}`;
    const key = `${batch.quotationItemId}:${batch.batchNumber}`;
    if (!lines.some(({ position }) => String(position) === batch.quotationItemId)) problems.push({ field, message: 'This medicine is not in the order' });
    if (seen.has(key)) problems.push({ field, message: `Batch ${batch.batchNumber} is entered twice. Add the quantities` });
    if (batch.expiresOn <= indianDate()) problems.push({ field, message: `Batch ${batch.batchNumber} has expired and must not be supplied` });
    seen.add(key);
  }
  for (const line of lines) {
    const packed = given.filter(({ quotationItemId }) => quotationItemId === String(line.position)).reduce((sum, { quantity }) => sum + quantity, 0);
    if (packed !== line.quantity) problems.push({ field: 'lines', message: `${line.medicineName}: the batches add up to ${packed}, but ${line.quantity} were paid for` });
  }
  if (problems.length) throw new AppError(422, 'BATCHES_WRONG', problems[0]!.message, problems);
}

/** Makes the bill once, with the batches that were really packed. They replace the ones that were taken from stock at payment. */
export async function createBill(dependencies: Dependencies, user: User, requestId: string, given: BillInput[]) {
  const id = await onOrder(dependencies, user, requestId, async ({ tx, request, quotation }) => {
    if (request.preparationStatus !== 'preparing') throw new AppError(409, 'WRONG_STATUS', 'Start preparing the order first');
    if (await orders.findBill(tx, request.id)) throw new AppError(409, 'BILL_EXISTS', 'This order already has a bill');
    const lines = await orders.listOrderLines(tx, quotation.id);
    checkBatches(lines, given);
    await orders.returnStock(tx, request.id);
    const billLines: BillLine[] = [];
    for (const line of lines) {
      const shelf = line.medicineId === null ? [] : await orders.lockBatches(tx, quotation.pharmacyId, line.medicineId);
      for (const batch of given.filter(({ quotationItemId }) => quotationItemId === String(line.position))) {
        const listed = shelf.find(({ batchNumber }) => batchNumber.toUpperCase() === batch.batchNumber);
        if (listed && listed.expiresOn !== batch.expiresOn) {
          throw new AppError(422, 'BATCHES_WRONG', `Your stock list says that batch ${batch.batchNumber} expires on ${listed.expiresOn}. Check the pack`);
        }
        const quantity = Math.min(listed?.quantity ?? 0, batch.quantity);
        if (listed && quantity) await orders.takeFromBatch(tx, { requestId: request.id, lineId: line.id, batchId: listed.id, quantity });
        billLines.push({
          ...batchView(batch),
          lineId: line.id,
          batchId: listed?.id ?? null,
          medicineName: [line.medicineName, line.strength].filter(Boolean).join(' '),
          unitPrice: line.unitPrice,
          taxPercent: line.taxPercent,
        });
      }
    }
    await orders.insertBill(
      tx,
      {
        publicId: ulid(),
        requestId: request.id,
        quotationId: quotation.id,
        pharmacyId: quotation.pharmacyId,
        billNumber: await orders.nextBillNumber(tx, quotation.pharmacyId, financialYear()),
        medicineTotal: quotation.medicineTotal,
        discount: quotation.discount,
        generatedBy: user.id,
      },
      billLines,
    );
    await recordEvent(tx, { type: 'order.changed', requestId: request.id });
    return request.id;
  });
  // The bill is saved. If the file cannot be made now, it is made when somebody opens it.
  const bill = await withFile(dependencies, id).catch((error: unknown) => {
    logger.error({ err: error }, 'The file of a bill could not be made');
    return orders.findBill(dependencies.db, id);
  });
  return billView(bill!);
}

/** The bill with its PDF, which is made the first time. */
async function withFile({ db, storage }: Dependencies, requestId: number): Promise<Bill> {
  const bill = await orders.findBill(db, requestId);
  if (!bill) throw notFound('There is no bill for this order yet');
  if (bill.fileId) return bill;
  const lines = await orders.listBillLines(db, bill.id);
  const bytes = await printBill(bill, lines, await orders.findBillParties(db, requestId, bill.pharmacyId));
  const publicId = ulid();
  const storageKey = `files/${publicId}`;
  await storage.save(storageKey, bytes, 'application/pdf');
  const isUsed = await withTransaction(db, async (tx) => {
    await requests.lockRequest(tx, requestId);
    if ((await orders.findBill(tx, requestId))?.fileId) return false; // someone else was faster
    return orders.setBillFile(tx, bill.id, await insertBillFile(tx, { publicId, uploadedBy: bill.generatedBy, storageKey, sizeBytes: bytes.length }));
  });
  if (!isUsed) await storage.remove(storageKey);
  return (await orders.findBill(db, requestId))!;
}

/** A short-lived link to the bill, for the customer or for the pharmacy that made it. */
export async function getBillLink(dependencies: Dependencies, user: User, requestId: string, as: 'customer' | 'pharmacy', client: Client) {
  const { db } = dependencies;
  let id: number | undefined;
  if (as === 'customer') id = (await requests.findCustomerRequest(db, user.id, requestId))?.id;
  else id = (await reservations.findInboxEntry(db, (await requireBusiness(db, user)).id, requestId))?.requestId;
  if (!id) throw noOrder();
  const bill = await withFile(dependencies, id);
  if (as === 'pharmacy' && bill.pharmacyId !== (await requireBusiness(db, user)).id) throw noOrder();
  return createLink(dependencies, user, bill.fileId!, client);
}
