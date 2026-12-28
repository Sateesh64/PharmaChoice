import type { RowDataPacket } from 'mysql2/promise';
import type { Queryable } from '../types/dependencies.js';

export interface AuditEntry {
  actorId: number | null;
  action: string;
  entityType: string;
  entityId: number;
  before?: Record<string, unknown>;
  after?: Record<string, unknown>;
  ip: string;
}

/** Never put a password, code or token in before or after. */
export async function insertAudit(db: Queryable, entry: AuditEntry): Promise<void> {
  await db.execute(
    'INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, before_data, after_data, ip_address) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [
      entry.actorId,
      entry.action,
      entry.entityType,
      entry.entityId,
      entry.before ? JSON.stringify(entry.before) : null,
      entry.after ? JSON.stringify(entry.after) : null,
      entry.ip,
    ],
  );
}

export interface AuditRecord {
  id: number;
  actorName: string | null;
  actorId: string | null;
  action: string;
  entityType: string;
  /** What people call the thing, such as an order number. Internal numbers stay inside the backend. */
  entityName: string | null;
  before: unknown;
  after: unknown;
  ip: string | null;
  at: Date;
}

const NAMES = `CASE l.entity_type
    WHEN 'request' THEN (SELECT request_number FROM medicine_requests WHERE id = l.entity_id)
    WHEN 'pharmacy' THEN (SELECT name FROM pharmacies WHERE id = l.entity_id)
    WHEN 'rider' THEN (SELECT u.full_name FROM riders d JOIN users u ON u.id = d.user_id WHERE d.id = l.entity_id)
    WHEN 'pharmacy_document' THEN (SELECT p.name FROM pharmacy_documents d JOIN pharmacies p ON p.id = d.pharmacy_id WHERE d.id = l.entity_id)
    WHEN 'rider_document' THEN (SELECT u.full_name FROM rider_documents x JOIN riders d ON d.id = x.rider_id JOIN users u ON u.id = d.user_id WHERE x.id = l.entity_id)
    WHEN 'user' THEN (SELECT full_name FROM users WHERE id = l.entity_id)
    WHEN 'medicine' THEN (SELECT CONCAT(brand_name, ' ', strength) FROM medicines WHERE id = l.entity_id)
    WHEN 'category' THEN (SELECT name FROM medicine_categories WHERE id = l.entity_id)
    WHEN 'complaint' THEN (SELECT subject FROM complaints WHERE id = l.entity_id)
    WHEN 'announcement' THEN (SELECT title FROM announcements WHERE id = l.entity_id)
    WHEN 'refund' THEN (SELECT r.request_number FROM refunds f JOIN payments y ON y.id = f.payment_id JOIN medicine_requests r ON r.id = y.request_id WHERE f.id = l.entity_id)
    WHEN 'payment' THEN (SELECT r.request_number FROM payments y JOIN medicine_requests r ON r.id = y.request_id WHERE y.id = l.entity_id)
    WHEN 'settlement' THEN (SELECT r.request_number FROM payment_settlements s JOIN medicine_requests r ON r.id = s.request_id WHERE s.id = l.entity_id)
    WHEN 'setting' THEN l.after_data ->> '$.key' END`;

/** Newest first. Each page starts before the last record of the one before, so it does not move while new records arrive. */
export async function searchAudit(
  db: Queryable,
  search: { actorId?: string | undefined; entity?: string | undefined; from?: string | undefined; to?: string | undefined; before?: number | undefined; limit: number },
): Promise<AuditRecord[]> {
  const conditions = {
    'u.public_id = ?': search.actorId,
    'l.entity_type = ?': search.entity,
    'l.created_at >= ? - INTERVAL 330 MINUTE': search.from,
    'l.created_at < ? + INTERVAL 1 DAY - INTERVAL 330 MINUTE': search.to,
    'l.id < ?': search.before,
  };
  const used = Object.entries(conditions).filter(([, value]) => value !== undefined);
  const where = used.length ? `WHERE ${used.map(([condition]) => condition).join(' AND ')}` : '';
  const [rows] = await db.query<RowDataPacket[]>(
    `SELECT l.*, u.full_name, u.public_id, ${NAMES} AS entity_name FROM audit_logs l LEFT JOIN users u ON u.id = l.actor_id ${where} ORDER BY l.id DESC LIMIT ?`,
    [...used.map(([, value]) => value), search.limit],
  );
  return rows.map((row) => ({
    id: row.id,
    actorName: row.full_name,
    actorId: row.public_id,
    action: row.action,
    entityType: row.entity_type,
    entityName: row.entity_name,
    before: row.before_data,
    after: row.after_data,
    ip: row.ip_address,
    at: row.created_at,
  }));
}
