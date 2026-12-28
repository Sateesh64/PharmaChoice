import type { RowDataPacket } from 'mysql2/promise';
import type { Queryable } from '../types/dependencies.js';
import { recordEvent } from './event.repository.js';
import type { OrderScope } from './reservation.repository.js';

/** What already happened between one request and one pharmacy in this search. */
export interface AskedPharmacy {
  /** It was asked and may still accept. */
  isOpen: boolean;
  /** It declined, gave the request back, ran out of time or had its quotation rejected. */
  wasTried: boolean;
  /** It said no, or the customer said no to its quotation. */
  saidNo: boolean;
}

/** What happened before the start of a search no longer counts, neither refusals nor attempts. */
export async function beginSearch(db: Queryable, requestId: number, options: { startFresh: boolean }): Promise<void> {
  await db.execute(
    'UPDATE medicine_requests SET search_started_at = IF(?, NOW(3), COALESCE(search_started_at, created_at)), search_radius_km = NULL WHERE id = ?',
    [options.startFresh, requestId],
  );
}

export async function saveRound(db: Queryable, requestId: number, round: { radiusKm: number; waitMinutes: number }): Promise<void> {
  await db.execute('UPDATE medicine_requests SET search_radius_km = ?, next_round_at = NOW(3) + INTERVAL ? MINUTE WHERE id = ?', [
    round.radiusKm,
    round.waitMinutes,
    requestId,
  ]);
}

/** Puts the request in the inbox of several pharmacies, as one round. */
export async function insertRound(db: Queryable, requestId: number, pharmacies: { id: number; distanceMeters: number }[]): Promise<void> {
  const [rows] = await db.execute<RowDataPacket[]>('SELECT COALESCE(MAX(round_number), 0) + 1 AS next FROM request_broadcasts WHERE request_id = ?', [
    requestId,
  ]);
  await db.query('INSERT INTO request_broadcasts (request_id, pharmacy_id, round_number, distance_meters) VALUES ?', [
    pharmacies.map((pharmacy) => [requestId, pharmacy.id, rows[0]!.next, pharmacy.distanceMeters]),
  ]);
  await recordEvent(db, { type: 'request.sent', requestId, pharmacyIds: pharmacies.map(({ id }) => id) });
}

export async function listAsked(db: Queryable, requestId: number): Promise<Map<number, AskedPharmacy>> {
  const [rows] = await db.execute<RowDataPacket[]>(
    `SELECT b.pharmacy_id,
            MAX(b.status = 'open') AS is_open,
            MAX(b.status = 'declined' OR COALESCE(v.status, '') IN ('released', 'expired', 'quotation_rejected')) AS was_tried,
            MAX(b.status = 'declined' OR COALESCE(v.status, '') IN ('released', 'quotation_rejected')) AS said_no
       FROM request_broadcasts b JOIN medicine_requests r ON r.id = b.request_id
       LEFT JOIN pharmacy_request_reservations v ON v.broadcast_id = b.id
      WHERE b.request_id = ? AND b.created_at >= r.search_started_at GROUP BY b.pharmacy_id`,
    [requestId],
  );
  return new Map(rows.map((row) => [row.pharmacy_id as number, { isOpen: row.is_open === 1, wasTried: row.was_tried === 1, saidNo: row.said_no === 1 }]));
}

/** Reservations in this search. */
export async function countAttempts(db: Queryable, requestId: number): Promise<number> {
  const [rows] = await db.execute<RowDataPacket[]>(
    `SELECT COUNT(*) AS total FROM pharmacy_request_reservations v JOIN medicine_requests r ON r.id = v.request_id
      WHERE v.request_id = ? AND v.created_at >= r.search_started_at`,
    [requestId],
  );
  return rows[0]!.total as number;
}

export async function countOpen(db: Queryable, requestId: number): Promise<number> {
  const [rows] = await db.execute<RowDataPacket[]>("SELECT COUNT(*) AS total FROM request_broadcasts WHERE request_id = ? AND status = 'open'", [requestId]);
  return rows[0]!.total as number;
}

export async function isRoundOver(db: Queryable, requestId: number): Promise<boolean> {
  const [rows] = await db.execute<RowDataPacket[]>('SELECT next_round_at <= NOW(3) AS is_over FROM medicine_requests WHERE id = ?', [requestId]);
  return rows[0]?.is_over === 1;
}

/** Searches that waited long enough and must go further. */
export async function findDueSearches(db: Queryable, scope: Pick<OrderScope, 'requestId' | 'customerId'>): Promise<number[]> {
  const where = ['next_round_at <= NOW(3)'];
  const values: number[] = [];
  const conditions = { 'id = ?': scope.requestId, 'customer_id = ?': scope.customerId };
  for (const [condition, value] of Object.entries(conditions)) {
    if (value === undefined) continue;
    where.push(condition);
    values.push(value);
  }
  const [rows] = await db.query<RowDataPacket[]>(`SELECT id FROM medicine_requests WHERE ${where.join(' AND ')} ORDER BY next_round_at LIMIT 200`, values);
  return rows.map((row) => row.id as number);
}
