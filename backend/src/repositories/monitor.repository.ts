import type { RowDataPacket } from 'mysql2/promise';
import type { Role } from '../types/auth.js';
import type { Queryable } from '../types/dependencies.js';
import { finishedStatuses, type RequestStatus } from '../types/request.js';

/** What an administrator sees of all orders. Nothing here changes anything. */
export interface MonitoredOrder {
  publicId: string;
  requestNumber: string;
  status: RequestStatus;
  selectionMode: 'selected' | 'nearby';
  district: string;
  createdAt: Date;
  statusChangedAt: Date;
  customerId: string;
  customerName: string;
  pharmacyName: string | null;
  total: string | null;
  needsAttention: boolean;
}

/** Nobody goes on by themselves: no rider was found, or a package is coming back. */
export const needsAttention = "((r.status = 'paid' AND r.rider_alerted_at IS NOT NULL) OR r.status = 'delivery_failed')";
export const orderGroups = ['attention', 'active', 'finished'] as const;
export type OrderGroup = (typeof orderGroups)[number];

export async function searchOrders(
  db: Queryable,
  search: {
    group?: OrderGroup | undefined;
    status?: RequestStatus | undefined;
    q?: string | undefined;
    from?: string | undefined;
    to?: string | undefined;
    customerId?: number;
    requestId?: number;
    before?: string | undefined;
    limit: number;
  },
): Promise<MonitoredOrder[]> {
  const where: string[] = [];
  const values: unknown[] = [];
  const add = (condition: string, ...used: unknown[]) => {
    where.push(condition);
    values.push(...used);
  };
  if (search.group === 'attention') add(needsAttention);
  if (search.group === 'active') add('r.status NOT IN (?)', finishedStatuses);
  if (search.group === 'finished') add('r.status IN (?)', finishedStatuses);
  if (search.status) add('r.status = ?', search.status);
  if (search.customerId !== undefined) add('r.customer_id = ?', search.customerId);
  if (search.requestId !== undefined) add('r.id = ?', search.requestId);
  if (search.from) add('r.created_at >= ? - INTERVAL 330 MINUTE', search.from);
  if (search.to) add('r.created_at < ? + INTERVAL 1 DAY - INTERVAL 330 MINUTE', search.to);
  if (search.before) add('r.public_id < ?', search.before);
  if (search.q) {
    add('(LOCATE(?, r.request_number) > 0 OR LOCATE(?, u.full_name) > 0 OR LOCATE(?, u.phone) > 0 OR LOCATE(?, p.name) > 0)', search.q.toUpperCase(), search.q, search.q.replace(/[\s-]/g, ''), search.q);
  }
  const [rows] = await db.query<RowDataPacket[]>(
    `SELECT r.public_id, r.request_number, r.status, r.selection_mode, r.delivery_district, r.created_at, r.status_changed_at, u.public_id AS customer_public_id, u.full_name, p.name AS pharmacy_name,
            q.grand_total, ${needsAttention} AS needs_attention
       FROM medicine_requests r JOIN users u ON u.id = r.customer_id
       LEFT JOIN pharmacy_request_reservations v ON v.live_request_id = r.id LEFT JOIN pharmacies p ON p.id = v.pharmacy_id
       LEFT JOIN pharmacy_quotations q ON q.live_reservation_id = v.id
      ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY r.public_id DESC LIMIT ?`,
    [...values, search.limit],
  );
  return rows.map((row) => ({
    publicId: row.public_id,
    requestNumber: row.request_number,
    status: row.status,
    selectionMode: row.selection_mode,
    district: row.delivery_district,
    createdAt: row.created_at,
    statusChangedAt: row.status_changed_at,
    customerId: row.customer_public_id,
    customerName: row.full_name,
    pharmacyName: row.pharmacy_name,
    total: row.grand_total,
    needsAttention: row.needs_attention === 1,
  }));
}

export interface HistoryEntry {
  status: RequestStatus;
  actorRole: Role | 'system' | 'gateway';
  actorName: string | null;
  reason: string | null;
  at: Date;
}

export async function listFullHistory(db: Queryable, requestId: number): Promise<HistoryEntry[]> {
  const [rows] = await db.execute<RowDataPacket[]>(
    `SELECT h.to_status, h.actor_role, u.full_name, h.reason, h.created_at FROM request_status_history h LEFT JOIN users u ON u.id = h.actor_id
      WHERE h.request_id = ? ORDER BY h.id`,
    [requestId],
  );
  return rows.map((row) => ({ status: row.to_status, actorRole: row.actor_role, actorName: row.full_name, reason: row.reason, at: row.created_at }));
}

export interface AskedPharmacy {
  pharmacyName: string;
  round: number;
  distanceMeters: number;
  status: string;
  reason: string | null;
  viewedAt: Date | null;
}

export async function listAskedPharmacies(db: Queryable, requestId: number): Promise<AskedPharmacy[]> {
  const [rows] = await db.execute<RowDataPacket[]>(
    `SELECT p.name, b.round_number, b.distance_meters, b.status, b.closed_reason, b.viewed_at
       FROM request_broadcasts b JOIN pharmacies p ON p.id = b.pharmacy_id WHERE b.request_id = ? ORDER BY b.id`,
    [requestId],
  );
  return rows.map((row) => ({ pharmacyName: row.name, round: row.round_number, distanceMeters: row.distance_meters, status: row.status, reason: row.closed_reason, viewedAt: row.viewed_at }));
}

export interface ReservationRecord {
  publicId: string;
  pharmacyName: string;
  pharmacyPublicId: string;
  attemptNumber: number;
  status: string;
  createdAt: Date;
  expiresAt: Date | null;
  closedAt: Date | null;
  closeReason: string | null;
}

/** Every attempt of an order, also those that ended. */
export async function listReservations(db: Queryable, requestId: number): Promise<ReservationRecord[]> {
  const [rows] = await db.execute<RowDataPacket[]>(
    `SELECT v.public_id, p.name, p.public_id AS pharmacy_public_id, v.attempt_number, v.status, v.created_at, v.expires_at, v.closed_at, v.close_reason
       FROM pharmacy_request_reservations v JOIN pharmacies p ON p.id = v.pharmacy_id WHERE v.request_id = ? ORDER BY v.attempt_number`,
    [requestId],
  );
  return rows.map((row) => ({
    publicId: row.public_id,
    pharmacyName: row.name,
    pharmacyPublicId: row.pharmacy_public_id,
    attemptNumber: row.attempt_number,
    status: row.status,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
    closedAt: row.closed_at,
    closeReason: row.close_reason,
  }));
}

export async function sumCustomer(db: Queryable, customerId: number): Promise<{ requests: number; delivered: number; cancelled: number; paid: string; refunded: string; complaints: number }> {
  const [rows] = await db.execute<RowDataPacket[]>(
    `SELECT (SELECT COUNT(*) FROM medicine_requests WHERE customer_id = u.id) AS requests,
            (SELECT COUNT(*) FROM medicine_requests WHERE customer_id = u.id AND status = 'delivered') AS delivered,
            (SELECT COUNT(*) FROM medicine_requests WHERE customer_id = u.id AND status = 'cancelled') AS cancelled,
            (SELECT COALESCE(SUM(amount), 0.00) FROM payments WHERE customer_id = u.id AND status IN ('captured', 'captured_unused')) AS paid,
            (SELECT COALESCE(SUM(f.amount), 0.00) FROM refunds f JOIN payments y ON y.id = f.payment_id WHERE y.customer_id = u.id AND f.status = 'succeeded') AS refunded,
            (SELECT COUNT(*) FROM complaints WHERE raised_by = u.id) AS complaints
       FROM users u WHERE u.id = ?`,
    [customerId],
  );
  const { requests, delivered, cancelled, paid, refunded, complaints } = rows[0]!;
  return { requests, delivered, cancelled, paid: String(paid), refunded: String(refunded), complaints };
}

export interface WaitingDocument {
  /** The ID of its file, which the review uses too. */
  publicId: string;
  owner: 'pharmacy' | 'rider';
  ownerId: string;
  ownerName: string;
  documentType: string;
  createdAt: Date;
}

/** Documents that nobody has checked, of pharmacies and riders that wait for approval or work already. The oldest come first. */
export async function listWaitingDocuments(db: Queryable, search: { owner?: 'pharmacy' | 'rider' | undefined; offset: number; limit: number }): Promise<WaitingDocument[]> {
  const sources = {
    pharmacy: `SELECT f.public_id, 'pharmacy' AS owner, p.public_id AS owner_id, p.name AS owner_name, d.document_type, d.created_at
       FROM pharmacy_documents d JOIN pharmacies p ON p.id = d.pharmacy_id JOIN files f ON f.id = d.file_id WHERE d.status = 'pending' AND p.verification_status IN ('submitted', 'approved')`,
    rider: `SELECT f.public_id, 'rider' AS owner, r.public_id AS owner_id, u.full_name AS owner_name, d.document_type, d.created_at
       FROM rider_documents d JOIN riders r ON r.id = d.rider_id JOIN users u ON u.id = r.user_id JOIN files f ON f.id = d.file_id WHERE d.status = 'pending' AND r.verification_status IN ('submitted', 'approved')`,
  };
  const source = search.owner ? sources[search.owner] : `${sources.pharmacy} UNION ALL ${sources.rider}`;
  const [rows] = await db.query<RowDataPacket[]>(`SELECT * FROM (${source}) AS waiting ORDER BY created_at, public_id LIMIT ? OFFSET ?`, [search.limit, search.offset]);
  return rows.map((row) => ({ publicId: row.public_id, owner: row.owner, ownerId: row.owner_id, ownerName: row.owner_name, documentType: row.document_type, createdAt: row.created_at }));
}
