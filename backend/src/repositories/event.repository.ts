import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { notificationPolicy } from '../config/notificationPolicy.js';
import type { Queryable } from '../types/dependencies.js';
import type { AppEvent } from '../types/events.js';
import { eventSaved } from '../utils/afterCommit.js';

/** Call it inside the transaction that makes the change. If the change is not saved, nobody hears about it. */
export async function recordEvent(db: Queryable, { type, ...data }: AppEvent): Promise<void> {
  await db.execute('INSERT INTO app_events (type, data) VALUES (?, ?)', [type, JSON.stringify(data)]);
  eventSaved(db);
}

/** Takes the next event that is due. Other servers skip it until this transaction ends. */
export async function claimEvent(db: Queryable): Promise<{ id: number; event: AppEvent } | undefined> {
  const [rows] = await db.execute<RowDataPacket[]>(
    'SELECT id, type, data FROM app_events WHERE next_try_at <= NOW(3) ORDER BY next_try_at, id LIMIT 1 FOR UPDATE SKIP LOCKED',
  );
  const row = rows[0];
  return row && { id: row.id, event: { type: row.type, ...row.data } as AppEvent };
}

export async function finishEvent(db: Queryable, id: number): Promise<void> {
  await db.execute('UPDATE app_events SET handled_at = NOW(3), next_try_at = NULL WHERE id = ?', [id]);
}

/** After the last try it stays in the table without a time, so somebody can look at it. */
export async function postponeEvent(db: Queryable, id: number): Promise<void> {
  await db.execute('UPDATE app_events SET tries = tries + 1, next_try_at = IF(tries >= ?, NULL, NOW(3) + INTERVAL ? SECOND) WHERE id = ?', [
    notificationPolicy.maxTries,
    notificationPolicy.retrySeconds,
    id,
  ]);
}

export async function deleteOldEvents(db: Queryable, olderThanDays: number, limit: number): Promise<number> {
  const [result] = await db.query<ResultSetHeader>('DELETE FROM app_events WHERE created_at < NOW(3) - INTERVAL ? DAY LIMIT ?', [olderThanDays, limit]);
  return result.affectedRows;
}

// ---------------------------------------------------------------- Who an event is about

export interface OrderPeople {
  requestId: number;
  requestPublicId: string;
  requestNumber: string;
  customerId: number;
  /** The owner of the pharmacy that holds the order now. */
  pharmacyUserId: number | null;
  /** The rider who holds or delivered the order. */
  riderUserId: number | null;
  assignmentPublicId: string | null;
}

export async function findOrderPeople(db: Queryable, requestId: number): Promise<OrderPeople> {
  const [rows] = await db.execute<RowDataPacket[]>(
    `SELECT r.id, r.public_id, r.request_number, r.customer_id, p.owner_user_id, d.user_id AS rider_user_id, a.public_id AS assignment_id
       FROM medicine_requests r
       LEFT JOIN pharmacy_request_reservations h ON h.live_request_id = r.id LEFT JOIN pharmacies p ON p.id = h.pharmacy_id
       LEFT JOIN rider_assignments a ON a.live_request_id = r.id LEFT JOIN riders d ON d.id = a.rider_id WHERE r.id = ?`,
    [requestId],
  );
  const row = rows[0]!;
  return {
    requestId: row.id,
    requestPublicId: row.public_id,
    requestNumber: row.request_number,
    customerId: row.customer_id,
    pharmacyUserId: row.owner_user_id,
    riderUserId: row.rider_user_id,
    assignmentPublicId: row.assignment_id,
  };
}

const idsOf = (rows: RowDataPacket[]) => rows.map((row) => row.user_id as number);

export async function findPharmacyUsers(db: Queryable, pharmacyIds: number[]): Promise<number[]> {
  if (!pharmacyIds.length) return [];
  return idsOf((await db.query<RowDataPacket[]>('SELECT owner_user_id AS user_id FROM pharmacies WHERE id IN (?)', [pharmacyIds]))[0]);
}

export async function findRiderUsers(db: Queryable, riderIds: number[]): Promise<number[]> {
  if (!riderIds.length) return [];
  return idsOf((await db.query<RowDataPacket[]>('SELECT user_id FROM riders WHERE id IN (?)', [riderIds]))[0]);
}

export async function findActiveAdmins(db: Queryable): Promise<number[]> {
  const [rows] = await db.query<RowDataPacket[]>(
    "SELECT u.id AS user_id FROM users u JOIN user_roles x ON x.user_id = u.id JOIN roles r ON r.id = x.role_id WHERE r.code = 'admin' AND u.status = 'active'",
  );
  return idsOf(rows);
}

export async function findRefundFacts(db: Queryable, refundId: number): Promise<{ requestId: number; amount: string }> {
  const [rows] = await db.execute<RowDataPacket[]>(
    'SELECT y.request_id, f.amount FROM refunds f JOIN payments y ON y.id = f.payment_id WHERE f.id = ?',
    [refundId],
  );
  return { requestId: rows[0]!.request_id, amount: rows[0]!.amount };
}

export async function findComplaintFacts(db: Queryable, complaintId: number): Promise<{ publicId: string; raisedBy: number; raiserRole: string }> {
  const [rows] = await db.execute<RowDataPacket[]>(
    `SELECT c.public_id, c.raised_by, (SELECT r.code FROM user_roles x JOIN roles r ON r.id = x.role_id WHERE x.user_id = c.raised_by ORDER BY x.is_primary DESC LIMIT 1) AS role
       FROM complaints c WHERE c.id = ?`,
    [complaintId],
  );
  return { publicId: rows[0]!.public_id, raisedBy: rows[0]!.raised_by, raiserRole: rows[0]!.role };
}

export async function findPartnerFacts(db: Queryable, kind: 'pharmacy' | 'rider', id: number): Promise<{ publicId: string; userId: number }> {
  const [rows] = await db.execute<RowDataPacket[]>(
    kind === 'pharmacy' ? 'SELECT public_id, owner_user_id AS user_id FROM pharmacies WHERE id = ?' : 'SELECT public_id, user_id FROM riders WHERE id = ?',
    [id],
  );
  return { publicId: rows[0]!.public_id, userId: rows[0]!.user_id };
}
