import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import type { Queryable } from '../types/dependencies.js';
import type { RequestStatus } from '../types/request.js';
import { recordEvent } from './event.repository.js';

export type AssignmentStatus = 'offered' | 'accepted' | 'rejected' | 'expired' | 'withdrawn' | 'released' | 'completed';
export type Strategy = 'offer' | 'auto' | 'manual';

/** One rider's offer or delivery, with what the pages of the rider, the pharmacy and the administrator need. */
export interface Assignment {
  id: number;
  publicId: string;
  status: AssignmentStatus;
  strategy: Strategy;
  distanceMeters: number | null;
  earning: string;
  expiresAt: Date;
  isOverdue: boolean;
  endedAt: Date | null;
  reason: string | null;
  createdAt: Date;
  requestId: number;
  requestPublicId: string;
  requestNumber: string;
  orderStatus: RequestStatus;
  preparationStatus: string;
  riderId: number;
  riderPublicId: string;
  riderUserId: number;
  riderName: string;
  riderPhone: string | null;
  vehicleType: string;
  vehicleNumber: string | null;
  pharmacyId: number;
  pharmacyName: string;
  pharmacyAddress: string;
  pharmacyPhone: string;
  pharmacyLatitude: number;
  pharmacyLongitude: number;
  dropDistrict: string;
  dropAddress: string;
  dropLatitude: number;
  dropLongitude: number;
  contactName: string;
  contactPhone: string;
  tripMeters: number;
  arrivedAt: Date | null;
  verifiedAt: Date | null;
  handedOverAt: Date | null;
  collectedAt: Date | null;
}

const SELECT = `SELECT a.*, (a.expires_at <= NOW(3)) AS is_overdue, r.public_id AS request_public_id, r.request_number, r.status AS order_status, r.preparation_status,
    r.delivery_district, r.delivery_address, r.delivery_latitude, r.delivery_longitude, r.contact_name, r.contact_phone,
    d.public_id AS rider_public_id, d.user_id, u.full_name, u.phone, d.vehicle_type, d.vehicle_number,
    p.id AS pharmacy_id, p.name AS pharmacy_name, CONCAT_WS(', ', p.line1, p.line2, p.city, p.pincode) AS pharmacy_address, p.contact_phone AS pharmacy_phone,
    p.latitude AS pharmacy_latitude, p.longitude AS pharmacy_longitude,
    ST_Distance_Sphere(p.location, ST_SRID(POINT(r.delivery_longitude, r.delivery_latitude), 4326)) AS trip_meters,
    v.arrived_at, v.verified_at, v.handed_over_at, v.collected_at
  FROM rider_assignments a JOIN medicine_requests r ON r.id = a.request_id
  JOIN riders d ON d.id = a.rider_id JOIN users u ON u.id = d.user_id
  JOIN pharmacy_request_reservations h ON h.live_request_id = r.id JOIN pharmacies p ON p.id = h.pharmacy_id
  LEFT JOIN pharmacy_visits v ON v.assignment_id = a.id`;

const toAssignment = (row: RowDataPacket): Assignment => ({
  id: row.id,
  publicId: row.public_id,
  status: row.status,
  strategy: row.strategy,
  distanceMeters: row.distance_meters,
  earning: row.rider_earning,
  expiresAt: row.expires_at,
  isOverdue: row.is_overdue === 1,
  endedAt: row.ended_at,
  reason: row.reason,
  createdAt: row.created_at,
  requestId: row.request_id,
  requestPublicId: row.request_public_id,
  requestNumber: row.request_number,
  orderStatus: row.order_status,
  preparationStatus: row.preparation_status,
  riderId: row.rider_id,
  riderPublicId: row.rider_public_id,
  riderUserId: row.user_id,
  riderName: row.full_name,
  riderPhone: row.phone,
  vehicleType: row.vehicle_type,
  vehicleNumber: row.vehicle_number,
  pharmacyId: row.pharmacy_id,
  pharmacyName: row.pharmacy_name,
  pharmacyAddress: row.pharmacy_address,
  pharmacyPhone: row.pharmacy_phone,
  pharmacyLatitude: Number(row.pharmacy_latitude),
  pharmacyLongitude: Number(row.pharmacy_longitude),
  dropDistrict: row.delivery_district,
  dropAddress: row.delivery_address,
  dropLatitude: Number(row.delivery_latitude),
  dropLongitude: Number(row.delivery_longitude),
  contactName: row.contact_name,
  contactPhone: row.contact_phone,
  tripMeters: Math.round(row.trip_meters),
  arrivedAt: row.arrived_at,
  verifiedAt: row.verified_at,
  handedOverAt: row.handed_over_at,
  collectedAt: row.collected_at,
});

async function findOne(db: Queryable, condition: string, values: (string | number)[]): Promise<Assignment | undefined> {
  const [rows] = await db.execute<RowDataPacket[]>(`${SELECT} WHERE ${condition}`, values);
  return rows[0] ? toAssignment(rows[0]) : undefined;
}
export const findAssignment = (db: Queryable, riderId: number, publicId: string) => findOne(db, 'a.public_id = ? AND a.rider_id = ?', [publicId, riderId]);
export const findAssignmentById = async (db: Queryable, id: number) => (await findOne(db, 'a.id = ?', [id]))!;
/** The rider who holds the order, also after the delivery. */
export const findLiveAssignment = (db: Queryable, requestId: number) => findOne(db, 'a.live_request_id = ?', [requestId]);

const groups = {
  offers: "a.status = 'offered' AND a.expires_at > NOW(3) AND r.status = 'paid'",
  active: "a.status = 'accepted'",
  completed: "a.status = 'completed'",
  /** Given up by the rider, or stopped for them. Offers they never accepted do not count. */
  cancelled: "a.status = 'released'",
  /** Everyone who was asked. */
  all: 'TRUE',
} as const;
export type AssignmentGroup = keyof typeof groups;

export async function listAssignments(
  db: Queryable,
  search: { group: AssignmentGroup; requestId?: number | undefined; riderId?: number | undefined; before?: string | undefined; limit: number },
): Promise<Assignment[]> {
  const where: string[] = [groups[search.group]];
  const values: (string | number)[] = [];
  if (search.riderId !== undefined) {
    where.push('a.rider_id = ?');
    values.push(search.riderId);
  }
  if (search.requestId !== undefined) {
    where.push('a.request_id = ?');
    values.push(search.requestId);
  }
  if (search.before) {
    where.push('a.public_id < ?');
    values.push(search.before);
  }
  const [rows] = await db.query<RowDataPacket[]>(`${SELECT} WHERE ${where.join(' AND ')} ORDER BY a.public_id DESC LIMIT ?`, [...values, search.limit]);
  return rows.map(toAssignment);
}

export async function insertAssignments(
  db: Queryable,
  requestId: number,
  offers: { publicId: string; riderId: number; distanceMeters: number | null; score: number | null }[],
  terms: { status: 'offered' | 'accepted'; strategy: Strategy; round: number; earning: string; seconds: number; adminId: number | null; reason: string | null },
): Promise<void> {
  for (const offer of offers) {
    await db.execute(
      `INSERT INTO rider_assignments (public_id, request_id, rider_id, status, strategy, search_round, assigned_by, distance_meters, score, rider_earning,
         expires_at, responded_at, reason) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW(3) + INTERVAL ? SECOND, IF(? = 'accepted', NOW(3), NULL), ?)`,
      [
        offer.publicId,
        requestId,
        offer.riderId,
        terms.status,
        terms.strategy,
        terms.round,
        terms.adminId,
        offer.distanceMeters,
        offer.score,
        terms.earning,
        terms.seconds,
        terms.status,
        terms.reason,
      ],
    );
  }
  if (terms.status === 'offered') await recordEvent(db, { type: 'offer.sent', requestId, riderIds: offers.map(({ riderId }) => riderId) });
}

export async function answerOffer(db: Queryable, id: number, status: 'accepted' | 'rejected', reason: string | null = null): Promise<void> {
  const [result] = await db.execute<ResultSetHeader>(
    `UPDATE rider_assignments SET status = ?, responded_at = NOW(3), ended_at = IF(? = 'rejected', NOW(3), NULL), reason = ? WHERE id = ? AND status = 'offered'`,
    [status, status, reason, id],
  );
  if (result.affectedRows !== 1) throw new Error('This offer was already closed');
}

/** Somebody got the order, or nobody needs it any more. Offers whose time was over anyway are recorded as such. */
export async function closeOffers(db: Queryable, requestId: number, reason: string): Promise<void> {
  const [open] = await db.execute<RowDataPacket[]>("SELECT rider_id FROM rider_assignments WHERE request_id = ? AND status = 'offered'", [requestId]);
  if (!open.length) return;
  await recordEvent(db, { type: 'offer.closed', requestId, riderIds: open.map((row) => row.rider_id as number) });
  await db.execute(
    `UPDATE rider_assignments SET status = IF(expires_at <= NOW(3), 'expired', 'withdrawn'), ended_at = NOW(3), reason = ? WHERE request_id = ? AND status = 'offered'`,
    [reason, requestId],
  );
}

export async function expireOffers(db: Queryable, requestId: number): Promise<void> {
  await db.execute("UPDATE rider_assignments SET status = 'expired', ended_at = NOW(3) WHERE request_id = ? AND status = 'offered' AND expires_at <= NOW(3)", [requestId]);
}

/** The rider went offline, so nobody should wait for their answer. */
export async function expireOffersOf(db: Queryable, riderId: number): Promise<void> {
  await db.execute("UPDATE rider_assignments SET status = 'expired', ended_at = NOW(3), reason = 'Went offline' WHERE rider_id = ? AND status = 'offered'", [riderId]);
}

export async function countOpenOffers(db: Queryable, requestId: number): Promise<number> {
  const [rows] = await db.execute<RowDataPacket[]>("SELECT COUNT(*) AS n FROM rider_assignments WHERE request_id = ? AND status = 'offered' AND expires_at > NOW(3)", [requestId]);
  return rows[0]!.n as number;
}

/** Ends an accepted delivery. A completed one also counts as the rider's latest work. */
export async function endAssignment(db: Queryable, assignment: Pick<Assignment, 'id' | 'riderId'>, status: 'released' | 'completed', reason: string | null = null): Promise<void> {
  const [result] = await db.execute<ResultSetHeader>(
    "UPDATE rider_assignments SET status = ?, ended_at = NOW(3), reason = ? WHERE id = ? AND status = 'accepted'",
    [status, reason, assignment.id],
  );
  if (result.affectedRows !== 1) throw new Error('This delivery was already closed');
  if (status === 'completed') await db.execute('UPDATE riders SET last_delivery_ended_at = NOW(3) WHERE id = ?', [assignment.riderId]);
}

export async function countActive(db: Queryable, riderId: number): Promise<number> {
  const [rows] = await db.execute<RowDataPacket[]>("SELECT COUNT(*) AS n FROM rider_assignments WHERE rider_id = ? AND status = 'accepted'", [riderId]);
  return rows[0]!.n as number;
}

/** Days begin at midnight in India. */
export async function sumWork(db: Queryable, riderId: number): Promise<{ completedToday: number; earnedToday: string; completed: number; cancelled: number }> {
  const [rows] = await db.execute<RowDataPacket[]>(
    `SELECT COALESCE(SUM(status = 'completed'), 0) AS completed, COALESCE(SUM(status = 'released'), 0) AS cancelled,
            COALESCE(SUM(status = 'completed' AND ended_at >= today), 0) AS completed_today,
            COALESCE(SUM(IF(status = 'completed' AND ended_at >= today, rider_earning, 0)), 0.00) AS earned_today
       FROM rider_assignments, (SELECT CAST(DATE(NOW() + INTERVAL 330 MINUTE) AS DATETIME) - INTERVAL 330 MINUTE AS today) AS clock WHERE rider_id = ?`,
    [riderId],
  );
  const row = rows[0]!;
  return { completed: Number(row.completed), cancelled: Number(row.cancelled), completedToday: Number(row.completed_today), earnedToday: String(row.earned_today) };
}

// ---------------------------------------------------------------- Where the search of each order stands

export interface RiderSearch {
  step: number;
  round: number;
  isDue: boolean;
  wasAlerted: boolean;
  pharmacyLatitude: number;
  pharmacyLongitude: number;
}

export async function findSearch(db: Queryable, requestId: number): Promise<RiderSearch | undefined> {
  const [rows] = await db.execute<RowDataPacket[]>(
    `SELECT r.rider_search_step, r.rider_search_round, r.next_rider_round_at <= NOW(3) AS is_due, r.rider_alerted_at, p.latitude, p.longitude
       FROM medicine_requests r JOIN pharmacy_request_reservations h ON h.live_request_id = r.id JOIN pharmacies p ON p.id = h.pharmacy_id WHERE r.id = ?`,
    [requestId],
  );
  const row = rows[0];
  if (!row) return undefined;
  return {
    step: row.rider_search_step,
    round: row.rider_search_round,
    isDue: row.is_due === 1,
    wasAlerted: row.rider_alerted_at !== null,
    pharmacyLatitude: Number(row.latitude),
    pharmacyLongitude: Number(row.longitude),
  };
}

/** Starts from the nearest distance. The round number goes on, because each round of an order is recorded once. */
export async function beginSearch(db: Queryable, requestId: number): Promise<void> {
  await db.execute('UPDATE medicine_requests SET rider_search_step = 0, next_rider_round_at = NOW(3), rider_alerted_at = NULL WHERE id = ?', [requestId]);
}
export async function saveSearch(db: Queryable, requestId: number, next: { step: number; round: number; seconds: number; alert: boolean }): Promise<void> {
  await db.execute(
    `UPDATE medicine_requests SET rider_search_step = ?, rider_search_round = ?, next_rider_round_at = NOW(3) + INTERVAL ? SECOND,
       rider_alerted_at = IF(?, COALESCE(rider_alerted_at, NOW(3)), rider_alerted_at) WHERE id = ?`,
    [next.step, next.round, next.seconds, next.alert ? 1 : 0, requestId],
  );
}
export async function hurrySearch(db: Queryable, requestId: number): Promise<void> {
  await db.execute('UPDATE medicine_requests SET next_rider_round_at = NOW(3) WHERE id = ? AND next_rider_round_at IS NOT NULL', [requestId]);
}
export async function endSearch(db: Queryable, requestId: number): Promise<void> {
  await db.execute('UPDATE medicine_requests SET next_rider_round_at = NULL, rider_alerted_at = NULL WHERE id = ?', [requestId]);
}

export async function findDueSearches(db: Queryable, limit: number): Promise<number[]> {
  const [rows] = await db.query<RowDataPacket[]>("SELECT id FROM medicine_requests WHERE next_rider_round_at <= NOW(3) AND status = 'paid' ORDER BY next_rider_round_at LIMIT ?", [limit]);
  return rows.map((row) => row.id as number);
}

export interface WaitingOrder {
  requestId: string;
  requestNumber: string;
  pharmacyName: string;
  area: string;
  paidAt: Date;
  needsAttention: boolean;
  openOffers: number;
}

/** Paid orders without a rider, those that need an administrator first. */
export async function listWaitingOrders(db: Queryable, limit: number): Promise<WaitingOrder[]> {
  const [rows] = await db.query<RowDataPacket[]>(
    `SELECT r.public_id, r.request_number, p.name, COALESCE(p.line2, p.city) AS area, r.status_changed_at, r.rider_alerted_at IS NOT NULL AS alerted,
            (SELECT COUNT(*) FROM rider_assignments a WHERE a.request_id = r.id AND a.status = 'offered' AND a.expires_at > NOW(3)) AS offers
       FROM medicine_requests r JOIN pharmacy_request_reservations h ON h.live_request_id = r.id JOIN pharmacies p ON p.id = h.pharmacy_id
      WHERE r.status = 'paid' ORDER BY alerted DESC, r.status_changed_at LIMIT ?`,
    [limit],
  );
  return rows.map((row) => ({
    requestId: row.public_id,
    requestNumber: row.request_number,
    pharmacyName: row.name,
    area: row.area,
    paidAt: row.status_changed_at,
    needsAttention: row.alerted === 1,
    openOffers: row.offers,
  }));
}

/** The rider's part of the delivery fee that the customer accepted, at the percentage in force now. */
export async function findEarningTerms(db: Queryable, requestId: number): Promise<{ deliveryFee: string; sharePercent: string; paymentId: number }> {
  const [rows] = await db.execute<RowDataPacket[]>(
    `SELECT q.delivery_fee, f.rider_share_percent, y.id AS payment_id
       FROM medicine_requests r JOIN payments y ON y.live_request_id = r.id AND y.status = 'captured' JOIN pharmacy_quotations q ON q.id = y.quotation_id
       JOIN delivery_fee_rules f ON f.service_area_id = r.service_area_id AND f.effective_from <= NOW(3) AND (f.effective_to IS NULL OR f.effective_to > NOW(3))
      WHERE r.id = ? ORDER BY f.effective_from DESC LIMIT 1`,
    [requestId],
  );
  if (!rows[0]) throw new Error('This order has no payment or no delivery fee');
  return { deliveryFee: rows[0].delivery_fee, sharePercent: rows[0].rider_share_percent, paymentId: rows[0].payment_id };
}
