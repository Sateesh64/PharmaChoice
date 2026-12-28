import { ulid } from 'ulid';
import { logger } from '../config/logger.js';
import { insertAudit } from '../repositories/audit.repository.js';
import type { Business } from '../repositories/business.repository.js';
import { recordEvent } from '../repositories/event.repository.js';
import { closeOpenPayment } from '../repositories/payment.repository.js';
import { closeQuotations } from '../repositories/quotation.repository.js';
import * as requests from '../repositories/request.repository.js';
import type { StoredRequest } from '../repositories/request.repository.js';
import * as reservations from '../repositories/reservation.repository.js';
import type { OrderScope, PrescriptionReview, Reservation } from '../repositories/reservation.repository.js';
import { findDueSearches } from '../repositories/search.repository.js';
import { getOrderSettings } from '../repositories/settings.repository.js';
import type { Client, Role, User } from '../types/auth.js';
import type { Dependencies, Queryable } from '../types/dependencies.js';
import { openStatuses, type RequestStatus } from '../types/request.js';
import { AppError, notFound } from '../utils/errors.js';
import { withTransaction } from '../utils/transaction.js';
import { requireApproved, requireBusiness } from './business.service.js';
import { continueIfNobodyIsLeft, continueSearch, reopenSearch } from './search.service.js';

export const reservationView = (reservation: Reservation) => ({
  id: reservation.publicId,
  attemptNumber: reservation.attemptNumber,
  status: reservation.status,
  ...(reservation.expiresAt ? { expiresAt: reservation.expiresAt.toISOString() } : {}),
  ...(reservation.closeReason ? { closeReason: reservation.closeReason } : {}),
});

const noRequest = () => notFound('This request was not found');
const gone = () => new AppError(409, 'NO_LONGER_AVAILABLE', 'This request is no longer available');

// ---------------------------------------------------------------- Ending a reservation

interface Ending {
  status: 'released' | 'expired' | 'quotation_rejected' | 'cancelled';
  actor: { role: Role | 'system'; id: number | null };
  /** Words the customer will read. */
  reason: string;
}

/**
 * The one way a reservation ends without an order. It is closed with its reason and never deleted. The request then goes
 * back to the customer, who chose this pharmacy, or in nearby mode out to other pharmacies at once. If the customer did
 * not pay in time, nobody else is asked, because the customer must first say whether they still want the order.
 * The request must already be locked.
 */
export async function closeReservation(tx: Queryable, request: StoredRequest, reservation: Reservation, ending: Ending): Promise<void> {
  await closeOpenPayment(tx, request.id); // money that still arrives is sent back
  await closeQuotations(tx, reservation.id, ending.status === 'expired' ? 'expired' : 'withdrawn');
  await reservations.endReservation(tx, reservation.id, { status: ending.status, closedBy: ending.actor.id, reason: ending.reason });
  await recordEvent(tx, { type: 'reservation.ended', requestId: request.id, pharmacyId: reservation.pharmacyId, byPharmacy: ending.actor.role === 'pharmacy' });
  const unpaid = ending.status === 'expired' && request.status === 'payment_pending';
  if (request.selectionMode === 'nearby' && ending.status !== 'cancelled' && !unpaid) return reopenSearch(tx, request, ending);
  await requests.changeStatus(tx, {
    requestId: request.id,
    from: request.status,
    to: ending.status === 'cancelled' ? 'cancelled' : 'pharmacy_declined',
    actorRole: ending.actor.role,
    actorId: ending.actor.id,
    reason: ending.reason,
  });
}

const overdueReasons: Partial<Record<RequestStatus, string>> = {
  quotation_pending_approval: 'The quotation ran out before it was answered',
  payment_pending: 'The time to pay ran out',
};

async function closeIfOverdue(db: Dependencies['db'], requestId: number): Promise<void> {
  await withTransaction(db, async (tx) => {
    const request = await requests.lockRequest(tx, requestId);
    const reservation = await reservations.findLiveReservation(tx, requestId);
    if (!reservation?.isOverdue) return; // someone else was faster
    const reason = overdueReasons[request.status] ?? 'The pharmacy did not send a quotation in time';
    await closeReservation(tx, request, reservation, { status: 'expired', actor: { role: 'system', id: null }, reason });
  });
}

/**
 * Closes reservations whose time is over, and moves on searches that waited long enough. Every action and every page
 * calls this first, so a late reservation is never treated as active, even while the background worker is down.
 */
export async function settleOverdue({ db }: Pick<Dependencies, 'db'>, scope: OrderScope): Promise<void> {
  for (const requestId of await reservations.findReservedRequests(db, scope, { onlyOverdue: true })) await closeIfOverdue(db, requestId);
  if (scope.pharmacyId !== undefined) return; // a pharmacy's page does not move other people's searches
  for (const requestId of await findDueSearches(db, scope)) await continueSearch(db, requestId);
}

/** The same for every order, for the background worker. A request that fails is logged and does not hold up the others. */
export async function settleEverything({ db }: Pick<Dependencies, 'db'>): Promise<{ settled: number; failed: number }> {
  const result = { settled: 0, failed: 0 };
  const attempt = async (requestIds: number[], work: typeof closeIfOverdue) => {
    for (const requestId of requestIds) {
      try {
        await work(db, requestId);
        result.settled += 1;
      } catch (error) {
        result.failed += 1;
        logger.error({ err: error, requestId }, 'A request could not be moved on');
      }
    }
  };
  await attempt(await reservations.findReservedRequests(db, {}, { onlyOverdue: true }), closeIfOverdue);
  await attempt(await findDueSearches(db, {}), continueSearch);
  return result;
}

/** Used when an administrator suspends a pharmacy. */
export async function releaseAll({ db }: Dependencies, pharmacyId: number, adminId: number): Promise<void> {
  for (const requestId of await reservations.findReservedRequests(db, { pharmacyId }, { onlyOverdue: false })) {
    await withTransaction(db, async (tx) => {
      const request = await requests.lockRequest(tx, requestId);
      const reservation = await reservations.findLiveReservation(tx, requestId);
      if (reservation?.pharmacyId !== pharmacyId || reservation.status !== 'active') return;
      await closeReservation(tx, request, reservation, {
        status: 'released',
        actor: { role: 'admin', id: adminId },
        reason: 'This pharmacy cannot take orders at the moment',
      });
    });
  }
}

// ---------------------------------------------------------------- Accepting and declining

/**
 * The first pharmacy to get here holds the request alone. The row lock makes others wait, and a unique index in the
 * database refuses a second live reservation even if this code were wrong. Both ways of choosing a pharmacy use it.
 */
export async function reserve(dependencies: Dependencies, user: User, requestPublicId: string): Promise<{ isNew: boolean; reservation: object }> {
  const { db } = dependencies;
  const business = await requireApproved(db, user);
  const entry = await reservations.findInboxEntry(db, business.id, requestPublicId);
  if (!entry) throw noRequest();
  await settleOverdue(dependencies, { pharmacyId: business.id });
  const { quoteMinutes, maxOpenPerPharmacy } = await getOrderSettings(db);

  return withTransaction(db, async (tx) => {
    const request = await requests.lockRequest(tx, entry.requestId);
    const live = await reservations.findLiveReservation(tx, request.id);
    if (live?.pharmacyId === business.id) return { isNew: false, reservation: reservationView(live) }; // pressed twice
    const broadcast = await reservations.findBroadcast(tx, request.id, business.id);
    if (live || broadcast?.status !== 'open' || !openStatuses.includes(request.status)) throw gone();
    if ((await reservations.countUnquoted(tx, business.id)) >= maxOpenPerPharmacy) {
      throw new AppError(429, 'TOO_MANY_RESERVATIONS', `Send a quotation first. You already hold ${maxOpenPerPharmacy} requests without one`);
    }
    await reservations.setBroadcast(tx, broadcast.id, 'reserved');
    await requests.closeBroadcasts(tx, request.id, 'Another pharmacy accepted first');
    await reservations.insertReservation(tx, {
      publicId: ulid(),
      requestId: request.id,
      pharmacyId: business.id,
      broadcastId: broadcast.id,
      userId: user.id,
      minutes: quoteMinutes,
    });
    await requests.changeStatus(tx, { requestId: request.id, from: request.status, to: 'pharmacy_reserved', actorRole: 'pharmacy', actorId: user.id });
    return { isNew: true, reservation: reservationView((await reservations.findLiveReservation(tx, request.id))!) };
  });
}

export async function decline({ db }: Dependencies, user: User, requestPublicId: string, reason: string): Promise<void> {
  const business = await requireBusiness(db, user);
  const entry = await reservations.findInboxEntry(db, business.id, requestPublicId);
  if (!entry) throw noRequest();
  await withTransaction(db, async (tx) => {
    const request = await requests.lockRequest(tx, entry.requestId);
    const broadcast = await reservations.findBroadcast(tx, request.id, business.id);
    if (broadcast?.status === 'declined') return;
    if (broadcast?.status !== 'open') throw gone();
    await reservations.setBroadcast(tx, broadcast.id, 'declined', reason);
    if (request.selectionMode === 'nearby') return continueIfNobodyIsLeft(tx, request);
    await requests.changeStatus(tx, {
      requestId: request.id,
      from: request.status,
      to: 'pharmacy_declined',
      actorRole: 'pharmacy',
      actorId: user.id,
      reason: `The pharmacy declined: ${reason}`,
    });
  });
}

// ---------------------------------------------------------------- While holding a request

export interface Held {
  tx: Queryable;
  business: Business;
  request: StoredRequest;
  reservation: Reservation;
}

/** Runs work for the pharmacy that holds this reservation now, with the order locked. Everyone else is refused. */
export async function whileHolding<T>(dependencies: Dependencies, user: User, reservationId: string, work: (held: Held) => Promise<T>): Promise<T> {
  const { db } = dependencies;
  const business = await requireApproved(db, user);
  const found = await reservations.findReservation(db, business.id, reservationId);
  if (!found) throw notFound('This reservation was not found');
  await settleOverdue(dependencies, { requestId: found.requestId });
  return withTransaction(db, async (tx) => {
    const request = await requests.lockRequest(tx, found.requestId);
    const reservation = await reservations.findReservation(tx, business.id, reservationId);
    if (reservation?.status !== 'active' || reservation.isOverdue) {
      if (reservation?.status === 'expired' || reservation?.isOverdue) throw new AppError(410, 'RESERVATION_EXPIRED', 'Your time for this request ran out');
      throw new AppError(409, 'WRONG_STATUS', reservation?.closeReason ?? 'You no longer hold this request');
    }
    return work({ tx, business, request, reservation });
  });
}

/** Shows the customer that a pharmacist has started. Does nothing if that already happened. */
export async function beginReview({ tx, request }: Held, user: User): Promise<void> {
  if (request.status !== 'pharmacy_reserved') return;
  await requests.changeStatus(tx, { requestId: request.id, from: request.status, to: 'pharmacy_reviewing', actorRole: 'pharmacy', actorId: user.id });
  request.status = 'pharmacy_reviewing';
}

export const startReview = (dependencies: Dependencies, user: User, reservationId: string) =>
  whileHolding(dependencies, user, reservationId, async (held) => {
    await beginReview(held, user);
    return reservationView(held.reservation);
  });

/** Allowed until the order is paid, also for a pharmacy whose approval has just ended. */
export async function release(dependencies: Dependencies, user: User, reservationId: string, reason: string) {
  const { db } = dependencies;
  const business = await requireBusiness(db, user);
  const found = await reservations.findReservation(db, business.id, reservationId);
  if (!found) throw notFound('This reservation was not found');
  return withTransaction(db, async (tx) => {
    const request = await requests.lockRequest(tx, found.requestId);
    const reservation = (await reservations.findReservation(tx, business.id, reservationId))!;
    if (reservation.status === 'converted') throw new AppError(409, 'WRONG_STATUS', 'This order is already paid. Use "Cannot supply" to stop it');
    if (reservation.status === 'active') {
      await closeReservation(tx, request, reservation, {
        status: 'released',
        actor: { role: 'pharmacy', id: user.id },
        reason: `The pharmacy cannot supply this order: ${reason}`,
      });
    }
    return reservationView((await reservations.findReservation(tx, business.id, reservationId))!);
  });
}

/** A pharmacist's decision, recorded with their name and registration. It is final for this reservation. */
export const reviewPrescription = (
  dependencies: Dependencies,
  user: User,
  reservationId: string,
  prescriptionId: string,
  input: PrescriptionReview,
  client: Client,
) =>
  whileHolding(dependencies, user, reservationId, async (held) => {
    const { tx, request, reservation } = held;
    const prescription = (await reservations.listReviews(tx, reservation)).find(({ fileId }) => fileId === prescriptionId);
    if (!prescription) throw notFound('This prescription was not found');
    if (prescription.review) throw new AppError(409, 'ALREADY_REVIEWED', 'This prescription was already checked');
    await beginReview(held, user);
    if (request.status !== 'pharmacy_reviewing') throw new AppError(409, 'WRONG_STATUS', 'The quotation was already sent');
    await reservations.insertReview(tx, { ...input, prescriptionId: prescription.prescriptionId, reservationId: reservation.id, userId: user.id });
    await insertAudit(tx, {
      actorId: user.id,
      action: `prescription.${input.decision}`,
      entityType: 'prescription',
      entityId: prescription.prescriptionId,
      after: { pharmacist: input.pharmacistName, registration: input.pharmacistRegistration, reason: input.reason },
      ip: client.ip,
    });
    return reviewView({ ...input, at: new Date() });
  });

export const reviewView = ({ at, reason, ...review }: PrescriptionReview & { at: Date }) => ({
  ...review,
  ...(reason ? { reason } : {}),
  reviewedAt: at.toISOString(),
});
