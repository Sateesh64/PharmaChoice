import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import type { PaymentProviderName } from '../services/integrations/payment/interface.js';
import type { Queryable } from '../types/dependencies.js';

export const refundStatuses = ['requested', 'approved', 'rejected', 'processing', 'succeeded', 'failed'] as const;
export type RefundStatus = (typeof refundStatuses)[number];
export type Bearer = 'platform' | 'pharmacy';

export interface Refund {
  id: number;
  publicId: string;
  paymentId: number;
  paymentPublicId: string;
  provider: PaymentProviderName;
  isTest: boolean;
  requestId: number;
  requestPublicId: string;
  requestNumber: string;
  medicineAmount: string;
  serviceAmount: string;
  amount: string;
  borneBy: Bearer;
  reason: string;
  status: RefundStatus;
  /** Null when the system raised it. */
  requestedBy: number | null;
  decisionReason: string | null;
  failureReason: string | null;
  completedAt: Date | null;
  createdAt: Date;
}

const SELECT = `SELECT f.*, p.public_id AS payment_public_id, p.provider, p.is_test, p.request_id, r.public_id AS request_public_id, r.request_number
  FROM refunds f JOIN payments p ON p.id = f.payment_id JOIN medicine_requests r ON r.id = p.request_id`;

const toRefund = (row: RowDataPacket): Refund => ({
  id: row.id,
  publicId: row.public_id,
  paymentId: row.payment_id,
  paymentPublicId: row.payment_public_id,
  provider: row.provider,
  isTest: row.is_test === 1,
  requestId: row.request_id,
  requestPublicId: row.request_public_id,
  requestNumber: row.request_number,
  medicineAmount: row.medicine_amount,
  serviceAmount: row.service_amount,
  amount: row.amount,
  borneBy: row.borne_by,
  reason: row.reason,
  status: row.status,
  requestedBy: row.requested_by,
  decisionReason: row.decision_reason,
  failureReason: row.failure_reason,
  completedAt: row.completed_at,
  createdAt: row.created_at,
});

export async function findRefund(db: Queryable, publicId: string): Promise<Refund | undefined> {
  const [rows] = await db.execute<RowDataPacket[]>(`${SELECT} WHERE f.public_id = ?`, [publicId]);
  return rows[0] ? toRefund(rows[0]) : undefined;
}

export async function searchRefunds(
  db: Queryable,
  search: { customerId?: number; requestId?: number; status?: RefundStatus | undefined; before?: string | undefined; limit: number },
): Promise<Refund[]> {
  const conditions = {
    'p.customer_id = ?': search.customerId,
    'p.request_id = ?': search.requestId,
    'f.status = ?': search.status,
    'f.public_id < ?': search.before,
  };
  const used = Object.entries(conditions).filter(([, value]) => value !== undefined);
  const where = used.length ? `WHERE ${used.map(([condition]) => condition).join(' AND ')}` : '';
  const [rows] = await db.query<RowDataPacket[]>(`${SELECT} ${where} ORDER BY f.public_id DESC LIMIT ?`, [...used.map(([, value]) => value), search.limit]);
  return rows.map(toRefund);
}

/** What was given back already, or may still be. Rejected and failed refunds moved no money. */
export async function sumRefunds(db: Queryable, paymentId: number): Promise<{ medicine: string; service: string }> {
  const [rows] = await db.execute<RowDataPacket[]>(
    `SELECT COALESCE(SUM(medicine_amount), 0.00) AS medicine, COALESCE(SUM(service_amount), 0.00) AS service
       FROM refunds WHERE payment_id = ? AND status NOT IN ('rejected', 'failed')`,
    [paymentId],
  );
  return { medicine: rows[0]!.medicine, service: rows[0]!.service };
}

export async function insertRefund(
  db: Queryable,
  refund: Pick<Refund, 'publicId' | 'paymentId' | 'medicineAmount' | 'serviceAmount' | 'borneBy' | 'reason' | 'requestedBy'>,
): Promise<number> {
  const [result] = await db.execute<ResultSetHeader>(
    `INSERT INTO refunds (public_id, payment_id, medicine_amount, service_amount, borne_by, reason, requested_by) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [refund.publicId, refund.paymentId, refund.medicineAmount, refund.serviceAmount, refund.borneBy, refund.reason.slice(0, 300), refund.requestedBy],
  );
  return result.insertId;
}

/** An approved refund is sent by the background worker. */
export async function decideRefund(
  db: Queryable,
  id: number,
  decision: { status: 'approved' | 'rejected'; adminId: number | null; reason: string | null; borneBy: Bearer },
): Promise<void> {
  await db.execute(
    `UPDATE refunds SET status = ?, approved_by = ?, decision_reason = ?, borne_by = ?, next_check_at = IF(? = 'approved', NOW(3), NULL)
      WHERE id = ? AND status = 'requested'`,
    [decision.status, decision.adminId, decision.reason, decision.borneBy, decision.status, id],
  );
}

export async function findDueRefunds(db: Queryable, limit: number): Promise<string[]> {
  const [rows] = await db.query<RowDataPacket[]>('SELECT public_id FROM refunds WHERE next_check_at <= NOW(3) ORDER BY next_check_at LIMIT ?', [limit]);
  return rows.map((row) => row.public_id as string);
}

export async function planRefundCheck(db: Queryable, id: number, seconds: number): Promise<void> {
  await db.execute("UPDATE refunds SET next_check_at = NOW(3) + INTERVAL ? SECOND WHERE id = ? AND status IN ('approved', 'processing')", [seconds, id]);
}

export async function setRefundResult(
  db: Queryable,
  id: number,
  result: { status: 'processing' | 'succeeded' | 'failed'; providerRefundId: string | null; failureReason: string | null },
): Promise<void> {
  const isDone = result.status !== 'processing';
  await db.execute(
    `UPDATE refunds SET status = ?, provider_refund_id = COALESCE(?, provider_refund_id), failure_reason = ?, completed_at = IF(?, NOW(3), NULL),
            next_check_at = IF(?, NULL, next_check_at) WHERE id = ? AND status IN ('approved', 'processing')`,
    [result.status, result.providerRefundId, result.failureReason?.slice(0, 300) ?? null, isDone, isDone, id],
  );
}

export interface RefundStep {
  refundId: number;
  action: string;
  at: Date;
  by: string | null;
}

/** Who did what, and when. The steps are in the audit log, which nobody can edit on the website. */
export async function listSteps(db: Queryable, refundIds: number[]): Promise<RefundStep[]> {
  if (!refundIds.length) return [];
  const [rows] = await db.query<RowDataPacket[]>(
    `SELECT a.entity_id, a.action, a.created_at, u.full_name FROM audit_logs a LEFT JOIN users u ON u.id = a.actor_id
      WHERE a.entity_type = 'refund' AND a.entity_id IN (?) ORDER BY a.id`,
    [refundIds],
  );
  return rows.map((row) => ({ refundId: row.entity_id, action: String(row.action).replace('refund.', ''), at: row.created_at, by: row.full_name }));
}
