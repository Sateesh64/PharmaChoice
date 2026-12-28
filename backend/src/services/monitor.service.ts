import { listAssignments } from '../repositories/assignment.repository.js';
import { insertAudit } from '../repositories/audit.repository.js';
import * as monitor from '../repositories/monitor.repository.js';
import type { MonitoredOrder } from '../repositories/monitor.repository.js';
import * as requests from '../repositories/request.repository.js';
import { findLiveReservation } from '../repositories/reservation.repository.js';
import type { Client, User } from '../types/auth.js';
import type { Dependencies } from '../types/dependencies.js';
import { statusLabels } from '../types/request.js';
import { AppError, notFound } from '../utils/errors.js';
import { withTransaction } from '../utils/transaction.js';
import { adminAssignmentView } from './assignment.view.js';
import * as complaints from './complaint.service.js';
import { adminCanCancel } from './order.service.js';
import * as payments from './payment.service.js';
import * as quotations from './quotation.service.js';
import * as refunds from './refund.service.js';
import { detailView } from './request.service.js';
import { closeReservation, settleOverdue } from './reservation.service.js';
import * as settlements from './settlement.service.js';

const noOrder = () => notFound('This order was not found');

export const orderView = (order: MonitoredOrder) => ({
  id: order.publicId,
  requestNumber: order.requestNumber,
  status: order.status,
  statusLabel: statusLabels[order.status],
  selectionMode: order.selectionMode,
  district: order.district,
  customerName: order.customerName,
  ...(order.pharmacyName ? { pharmacyName: order.pharmacyName } : {}),
  ...(order.total ? { total: order.total } : {}),
  needsAttention: order.needsAttention,
  createdAt: order.createdAt.toISOString(),
  statusChangedAt: order.statusChangedAt.toISOString(),
});

export async function listOrders({ db }: Dependencies, { cursor, limit, ...search }: Omit<Parameters<typeof monitor.searchOrders>[1], 'before'> & { cursor?: string | undefined }) {
  const found = await monitor.searchOrders(db, { ...search, before: cursor, limit: limit + 1 });
  return { items: found.slice(0, limit).map(orderView), nextCursor: found.length > limit ? (found[limit - 1]?.publicId ?? null) : null };
}

const iso = (date: Date | null) => date?.toISOString();
/** Leaves out what is empty. */
const filled = <T extends object>(view: T) => Object.fromEntries(Object.entries(view).filter(([, value]) => value !== null && value !== undefined)) as T;

/**
 * Everything about one order in one place. Looking is recorded, because an order says something about a person's health.
 * Prescriptions are only counted: they are for the pharmacy that holds the order.
 */
export async function getOrder(dependencies: Dependencies, admin: User, publicId: string, client: Client) {
  const { db } = dependencies;
  const id = await requests.findRequestId(db, publicId);
  if (!id) throw noOrder();
  await settleOverdue(dependencies, { requestId: id });
  const request = (await requests.findRequest(db, id))!;
  await insertAudit(db, { actorId: admin.id, action: 'request.view', entityType: 'request', entityId: id, ip: client.ip });
  const { prescriptions, timeline: _timeline, quotation: _quotation, payment: _payment, refunds: _refunds, canCancel: _canCancel, ...details } = await detailView(db, request);
  const [order] = await monitor.searchOrders(db, { requestId: id, limit: 1 });
  return {
    request: details,
    customer: { id: order!.customerId, name: order!.customerName },
    prescriptionCount: prescriptions.length,
    needsAttention: order!.needsAttention,
    asked: (await monitor.listAskedPharmacies(db, id)).map(({ viewedAt, ...asked }) => filled({ ...asked, viewedAt: iso(viewedAt) })),
    reservations: (await monitor.listReservations(db, id)).map(({ publicId: reservationId, pharmacyPublicId, createdAt, expiresAt, closedAt, ...reservation }) =>
      filled({ id: reservationId, pharmacyId: pharmacyPublicId, ...reservation, createdAt: iso(createdAt), expiresAt: iso(expiresAt), closedAt: iso(closedAt) }),
    ),
    quotations: await quotations.viewsOfRequest(db, id),
    payments: await payments.viewsOfRequest(dependencies, id),
    refunds: await refunds.viewsOfRequest(db, id),
    settlements: await settlements.viewsOfRequest(db, id),
    assignments: (await listAssignments(db, { group: 'all', requestId: id, limit: 100 })).map(adminAssignmentView),
    complaints: await complaints.viewsOfRequest(db, id),
    timeline: (await monitor.listFullHistory(db, id)).map(({ at, status, ...entry }) => filled({ status, label: statusLabels[status], ...entry, at: at.toISOString() })),
    canRelease: (await findLiveReservation(db, id))?.status === 'active',
    canCancel: await adminCanCancel(db, request),
  };
}

/** For a pharmacy that does not answer the phone. In nearby mode the request goes out to others at once. */
export async function releaseReservation(dependencies: Dependencies, admin: User, publicId: string, reason: string, client: Client): Promise<void> {
  const { db } = dependencies;
  const id = await requests.findRequestId(db, publicId);
  if (!id) throw noOrder();
  await withTransaction(db, async (tx) => {
    const request = await requests.lockRequest(tx, id);
    const reservation = await findLiveReservation(tx, id);
    if (reservation?.status !== 'active') throw new AppError(409, 'WRONG_STATUS', 'No pharmacy holds this request, or it is already paid');
    await closeReservation(tx, request, reservation, { status: 'released', actor: { role: 'admin', id: admin.id }, reason });
    await insertAudit(tx, {
      actorId: admin.id,
      action: 'reservation.release',
      entityType: 'request',
      entityId: id,
      before: { status: request.status, attempt: reservation.attemptNumber },
      after: { reason },
      ip: client.ip,
    });
  });
}

export async function listDocuments({ db }: Dependencies, { owner, cursor, limit }: { owner?: 'pharmacy' | 'rider' | undefined; cursor: number; limit: number }) {
  const found = await monitor.listWaitingDocuments(db, { owner, offset: cursor, limit: limit + 1 });
  return {
    items: found.slice(0, limit).map(({ publicId, createdAt, ...document }) => ({ id: publicId, ...document, createdAt: createdAt.toISOString() })),
    nextCursor: found.length > limit ? String(cursor + limit) : null,
  };
}
