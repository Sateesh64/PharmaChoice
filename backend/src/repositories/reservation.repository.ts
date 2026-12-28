import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import type { Queryable } from '../types/dependencies.js';
import type { RequestStatus } from '../types/request.js';

export type ReservationStatus = 'active' | 'converted' | 'released' | 'expired' | 'quotation_rejected' | 'cancelled';

export interface Reservation {
  id: number;
  publicId: string;
  requestId: number;
  pharmacyId: number;
  attemptNumber: number;
  status: ReservationStatus;
  expiresAt: Date | null;
  closeReason: string | null;
  distanceMeters: number;
  /** Its time is over, even if nothing has closed it yet. */
  isOverdue: boolean;
}

const SELECT = `SELECT v.*, b.distance_meters, (v.status = 'active' AND v.expires_at <= NOW(3)) AS is_overdue
  FROM pharmacy_request_reservations v JOIN request_broadcasts b ON b.id = v.broadcast_id`;

const toReservation = (row: RowDataPacket): Reservation => ({
  id: row.id,
  publicId: row.public_id,
  requestId: row.request_id,
  pharmacyId: row.pharmacy_id,
  attemptNumber: row.attempt_number,
  status: row.status,
  expiresAt: row.expires_at,
  closeReason: row.close_reason,
  distanceMeters: row.distance_meters,
  isOverdue: row.is_overdue === 1,
});

export async function findReservation(db: Queryable, pharmacyId: number, publicId: string): Promise<Reservation | undefined> {
  const [rows] = await db.execute<RowDataPacket[]>(`${SELECT} WHERE v.public_id = ? AND v.pharmacy_id = ?`, [publicId, pharmacyId]);
  return rows[0] ? toReservation(rows[0]) : undefined;
}

export async function findReservationById(db: Queryable, id: number): Promise<Reservation> {
  const [rows] = await db.execute<RowDataPacket[]>(`${SELECT} WHERE v.id = ?`, [id]);
  return toReservation(rows[0]!);
}

export async function findLiveReservation(db: Queryable, requestId: number): Promise<Reservation | undefined> {
  const [rows] = await db.execute<RowDataPacket[]>(`${SELECT} WHERE v.live_request_id = ?`, [requestId]);
  return rows[0] ? toReservation(rows[0]) : undefined;
}

/** The latest invitation of this pharmacy to this request, open or not. */
export async function findBroadcast(db: Queryable, requestId: number, pharmacyId: number): Promise<{ id: number; status: string } | undefined> {
  const [rows] = await db.execute<RowDataPacket[]>(
    'SELECT id, status FROM request_broadcasts WHERE request_id = ? AND pharmacy_id = ? ORDER BY id DESC LIMIT 1',
    [requestId, pharmacyId],
  );
  return rows[0] ? { id: rows[0].id, status: rows[0].status } : undefined;
}

export async function setBroadcast(db: Queryable, id: number, status: 'reserved' | 'declined', reason: string | null = null): Promise<void> {
  await db.execute('UPDATE request_broadcasts SET status = ?, closed_reason = ? WHERE id = ?', [status, reason, id]);
}

export async function markViewed(db: Queryable, requestId: number, pharmacyId: number): Promise<void> {
  await db.execute('UPDATE request_broadcasts SET viewed_at = NOW(3) WHERE request_id = ? AND pharmacy_id = ? AND viewed_at IS NULL', [
    requestId,
    pharmacyId,
  ]);
}

export async function insertReservation(
  db: Queryable,
  reservation: { publicId: string; requestId: number; pharmacyId: number; broadcastId: number; userId: number; minutes: number },
): Promise<void> {
  await db.execute('UPDATE medicine_requests SET reservation_attempts = reservation_attempts + 1 WHERE id = ?', [reservation.requestId]);
  await db.execute(
    `INSERT INTO pharmacy_request_reservations (public_id, request_id, pharmacy_id, broadcast_id, attempt_number, reserved_by, expires_at)
     SELECT ?, r.id, ?, ?, r.reservation_attempts, ?, NOW(3) + INTERVAL ? MINUTE FROM medicine_requests r WHERE r.id = ?`,
    [reservation.publicId, reservation.pharmacyId, reservation.broadcastId, reservation.userId, reservation.minutes, reservation.requestId],
  );
}

/** Gives the next step its own time limit. */
export async function extendReservation(db: Queryable, id: number, minutes: number): Promise<void> {
  await db.execute("UPDATE pharmacy_request_reservations SET expires_at = NOW(3) + INTERVAL ? MINUTE WHERE id = ? AND status = 'active'", [minutes, id]);
}

/** A message about a payment can arrive just after the time to pay, so the order waits a little longer than the payment page. */
export async function addGrace(db: Queryable, id: number, minutes: number): Promise<void> {
  await db.execute("UPDATE pharmacy_request_reservations SET expires_at = expires_at + INTERVAL ? MINUTE WHERE id = ? AND status = 'active'", [minutes, id]);
}

/** Paid: the reservation becomes the order and has no time limit any more. */
export async function convertReservation(db: Queryable, id: number): Promise<void> {
  const [result] = await db.execute<ResultSetHeader>(
    "UPDATE pharmacy_request_reservations SET status = 'converted', expires_at = NULL WHERE id = ? AND status = 'active'",
    [id],
  );
  if (result.affectedRows !== 1) throw new Error('This reservation was already closed');
}

/** Notes why a paid order stopped. The status stays "converted", because the pharmacy did hold a paid order. */
export async function noteStoppedOrder(db: Queryable, id: number, closedBy: number | null, reason: string): Promise<void> {
  await db.execute("UPDATE pharmacy_request_reservations SET closed_at = NOW(3), closed_by = ?, close_reason = ? WHERE id = ? AND status = 'converted'", [
    closedBy,
    reason,
    id,
  ]);
}

export async function endReservation(
  db: Queryable,
  id: number,
  end: { status: Exclude<ReservationStatus, 'active' | 'converted'>; closedBy: number | null; reason: string },
): Promise<void> {
  const [result] = await db.execute<ResultSetHeader>(
    "UPDATE pharmacy_request_reservations SET status = ?, closed_at = NOW(3), closed_by = ?, close_reason = ? WHERE id = ? AND status = 'active'",
    [end.status, end.closedBy, end.reason, id],
  );
  if (result.affectedRows !== 1) throw new Error('This reservation was already closed');
}

/** Reservations without a quotation. Limited, so a pharmacy cannot collect requests it does not answer. */
export async function countUnquoted(db: Queryable, pharmacyId: number): Promise<number> {
  const [rows] = await db.execute<RowDataPacket[]>(
    `SELECT COUNT(*) AS total FROM pharmacy_request_reservations v JOIN medicine_requests r ON r.id = v.request_id
      WHERE v.pharmacy_id = ? AND v.status = 'active' AND v.expires_at > NOW(3) AND r.status IN ('pharmacy_reserved', 'pharmacy_reviewing')`,
    [pharmacyId],
  );
  return rows[0]!.total as number;
}

/** Pharmacies that hold as many requests without a quotation as they may. */
export async function findBusyPharmacies(db: Queryable, max: number): Promise<Set<number>> {
  const [rows] = await db.query<RowDataPacket[]>(
    `SELECT v.pharmacy_id FROM pharmacy_request_reservations v JOIN medicine_requests r ON r.id = v.request_id
      WHERE v.status = 'active' AND v.expires_at > NOW(3) AND r.status IN ('pharmacy_reserved', 'pharmacy_reviewing')
      GROUP BY v.pharmacy_id HAVING COUNT(*) >= ?`,
    [max],
  );
  return new Set(rows.map((row) => row.pharmacy_id as number));
}

export interface OrderScope {
  requestId?: number;
  pharmacyId?: number;
  customerId?: number;
}

/** Orders with a live reservation, or only those whose time is over. */
export async function findReservedRequests(db: Queryable, scope: OrderScope, options: { onlyOverdue: boolean }): Promise<number[]> {
  const where = ["v.status = 'active'"];
  const values: number[] = [];
  const conditions = { 'v.request_id = ?': scope.requestId, 'v.pharmacy_id = ?': scope.pharmacyId, 'r.customer_id = ?': scope.customerId };
  for (const [condition, value] of Object.entries(conditions)) {
    if (value === undefined) continue;
    where.push(condition);
    values.push(value);
  }
  if (options.onlyOverdue) where.push('v.expires_at <= NOW(3)');
  const [rows] = await db.query<RowDataPacket[]>(
    `SELECT v.request_id FROM pharmacy_request_reservations v JOIN medicine_requests r ON r.id = v.request_id WHERE ${where.join(' AND ')} ORDER BY v.expires_at LIMIT 200`,
    values,
  );
  return rows.map((row) => row.request_id as number);
}

// ---------------------------------------------------------------- Prescription checks

export interface PrescriptionReview {
  decision: 'approved' | 'rejected';
  pharmacistName: string;
  pharmacistRegistration: string;
  reason: string | null;
}

/** Every prescription of the order with this pharmacy's own decision. Another pharmacy's decision never counts. */
export async function listReviews(
  db: Queryable,
  reservation: Pick<Reservation, 'id' | 'requestId'>,
): Promise<{ prescriptionId: number; fileId: string; review: (PrescriptionReview & { at: Date }) | null }[]> {
  const [rows] = await db.execute<RowDataPacket[]>(
    `SELECT p.id, f.public_id, w.decision, w.pharmacist_name, w.pharmacist_registration, w.reason, w.created_at
       FROM medicine_prescriptions p JOIN files f ON f.id = p.file_id
       LEFT JOIN prescription_reviews w ON w.prescription_id = p.id AND w.reservation_id = ?
      WHERE p.request_id = ? ORDER BY p.id`,
    [reservation.id, reservation.requestId],
  );
  return rows.map((row) => ({
    prescriptionId: row.id,
    fileId: row.public_id,
    review: row.decision
      ? {
          decision: row.decision,
          pharmacistName: row.pharmacist_name,
          pharmacistRegistration: row.pharmacist_registration,
          reason: row.reason,
          at: row.created_at,
        }
      : null,
  }));
}

export async function insertReview(
  db: Queryable,
  review: PrescriptionReview & { prescriptionId: number; reservationId: number; userId: number },
): Promise<void> {
  await db.execute(
    `INSERT INTO prescription_reviews (prescription_id, reservation_id, decision, pharmacist_name, pharmacist_registration, reason, reviewed_by)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      review.prescriptionId,
      review.reservationId,
      review.decision,
      review.pharmacistName,
      review.pharmacistRegistration,
      review.reason,
      review.userId,
    ],
  );
}

// ---------------------------------------------------------------- The pharmacy's inbox

export type InboxTab = 'new' | 'working' | 'accepted' | 'paid' | 'completed' | 'closed';

export interface InboxEntry {
  requestId: number;
  publicId: string;
  requestNumber: string;
  status: RequestStatus;
  tab: InboxTab;
  preparationStatus: string;
  distanceMeters: number;
  district: string;
  pincode: string;
  createdAt: Date;
  reservationId: string | null;
  /** Why this pharmacy can no longer accept it, if it never held it. */
  closedReason: string | null;
}

/** Only the newest invitation of a pharmacy to a request counts. A customer may ask the same pharmacy again. */
const INBOX = `FROM request_broadcasts b JOIN medicine_requests r ON r.id = b.request_id
  LEFT JOIN pharmacy_request_reservations v ON v.broadcast_id = b.id
  WHERE b.pharmacy_id = ? AND NOT EXISTS (
    SELECT 1 FROM request_broadcasts newer WHERE newer.request_id = b.request_id AND newer.pharmacy_id = b.pharmacy_id AND newer.id > b.id)`;
const TAB = `CASE
  WHEN b.status = 'open' AND r.status IN ('submitted', 'finding_pharmacy') THEN 'new'
  WHEN v.status = 'active' AND r.status = 'payment_pending' THEN 'accepted'
  WHEN v.status = 'active' THEN 'working'
  WHEN v.status = 'converted' AND r.status IN ('delivered', 'returned') THEN 'completed'
  WHEN v.status = 'converted' AND r.status <> 'cancelled' THEN 'paid'
  ELSE 'closed' END`;

const toEntry = (row: RowDataPacket): InboxEntry => ({
  requestId: row.id,
  publicId: row.public_id,
  requestNumber: row.request_number,
  status: row.status,
  tab: row.tab,
  preparationStatus: row.preparation_status,
  distanceMeters: row.distance_meters,
  district: row.delivery_district,
  pincode: String(row.delivery_address).slice(-6),
  createdAt: row.created_at,
  reservationId: row.reservation_public_id,
  closedReason: row.broadcast_status === 'declined' ? `You declined: ${row.closed_reason}` : (row.close_reason ?? row.closed_reason),
});
const INBOX_COLUMNS = `r.id, r.public_id, r.request_number, r.status, r.delivery_district, r.delivery_address, r.created_at,
  b.distance_meters, b.status AS broadcast_status, b.closed_reason, v.close_reason, r.preparation_status, v.public_id AS reservation_public_id, ${TAB} AS tab`;

export async function listInbox(
  db: Queryable,
  pharmacyId: number,
  search: { tab: InboxTab; before?: string | undefined; limit: number },
): Promise<InboxEntry[]> {
  const [rows] = await db.query<RowDataPacket[]>(
    `SELECT ${INBOX_COLUMNS} ${INBOX} AND ${TAB} = ? ${search.before ? 'AND r.public_id < ?' : ''} ORDER BY r.public_id DESC LIMIT ?`,
    [pharmacyId, search.tab, ...(search.before ? [search.before] : []), search.limit],
  );
  return rows.map(toEntry);
}

export async function findInboxEntry(db: Queryable, pharmacyId: number, publicId: string): Promise<InboxEntry | undefined> {
  const [rows] = await db.query<RowDataPacket[]>(`SELECT ${INBOX_COLUMNS} ${INBOX} AND r.public_id = ?`, [pharmacyId, publicId]);
  return rows[0] ? toEntry(rows[0]) : undefined;
}

export interface InboxCounts {
  totalRequests: number;
  newRequests: number;
  accepted: number;
  pendingQuotations: number;
  customerApproved: number;
  paid: number;
  awaitingCollection: number;
  completed: number;
  rejected: number;
  revenue: string;
}

export async function countInbox(db: Queryable, pharmacyId: number): Promise<InboxCounts> {
  const [rows] = await db.query<RowDataPacket[]>(
    `SELECT COUNT(*) AS totalRequests, SUM(tab = 'new') AS newRequests,
            SUM(tab = 'working' AND status <> 'quotation_pending_approval') AS accepted,
            SUM(tab = 'working' AND status = 'quotation_pending_approval') AS pendingQuotations,
            SUM(tab = 'accepted') AS customerApproved, SUM(tab = 'paid') AS paid,
            SUM(tab = 'paid' AND preparation_status = 'ready') AS awaitingCollection, SUM(tab = 'completed') AS completed,
            SUM(broadcast_status = 'declined') AS rejected
       FROM (SELECT ${TAB} AS tab, r.status, r.preparation_status, b.status AS broadcast_status ${INBOX}) AS inbox`,
    [pharmacyId],
  );
  const [sales] = await db.query<RowDataPacket[]>(
    `SELECT COALESCE(SUM(q.medicine_total - q.discount), 0.00) AS revenue
       FROM pharmacy_quotations q JOIN pharmacy_request_reservations v ON v.id = q.reservation_id AND v.status = 'converted'
       JOIN medicine_requests r ON r.id = v.request_id AND r.status = 'delivered'
      WHERE q.pharmacy_id = ? AND q.status = 'accepted'`,
    [pharmacyId],
  );
  const counts = Object.fromEntries(Object.entries(rows[0]!).map(([name, value]) => [name, Number(value ?? 0)]));
  return { ...counts, revenue: String(sales[0]!.revenue) } as InboxCounts;
}
