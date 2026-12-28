import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import type { GatewayEvent, GatewayPayment, PaymentProviderName } from '../services/integrations/payment/interface.js';
import type { Queryable } from '../types/dependencies.js';
import type { RequestStatus } from '../types/request.js';

export const paymentStatuses = ['created', 'pending', 'captured', 'captured_unused', 'failed', 'expired'] as const;
export type PaymentStatus = (typeof paymentStatuses)[number];

export interface Payment {
  id: number;
  publicId: string;
  requestId: number;
  requestPublicId: string;
  requestNumber: string;
  orderStatus: RequestStatus;
  quotationId: number;
  customerId: number;
  amount: string;
  currency: string;
  provider: PaymentProviderName;
  isTest: boolean;
  providerOrderId: string | null;
  session: string | null;
  status: PaymentStatus;
  failureReason: string | null;
  expiresAt: Date;
  /** Its time is over, even if nothing has closed it yet. */
  isOverdue: boolean;
  gatewayClosedAt: Date | null;
  capturedAt: Date | null;
  createdAt: Date;
}

const SELECT = `SELECT p.*, p.expires_at <= NOW(3) AS is_overdue, r.public_id AS request_public_id, r.request_number, r.status AS order_status
  FROM payments p JOIN medicine_requests r ON r.id = p.request_id`;

const toPayment = (row: RowDataPacket): Payment => ({
  id: row.id,
  publicId: row.public_id,
  requestId: row.request_id,
  requestPublicId: row.request_public_id,
  requestNumber: row.request_number,
  orderStatus: row.order_status,
  quotationId: row.quotation_id,
  customerId: row.customer_id,
  amount: row.amount,
  currency: row.currency,
  provider: row.provider,
  isTest: row.is_test === 1,
  providerOrderId: row.provider_order_id,
  session: row.checkout_session,
  status: row.status,
  failureReason: row.failure_reason,
  expiresAt: row.expires_at,
  isOverdue: row.is_overdue === 1,
  gatewayClosedAt: row.gateway_closed_at,
  capturedAt: row.captured_at,
  createdAt: row.created_at,
});

async function findOne(db: Queryable, where: string, values: (string | number)[]): Promise<Payment | undefined> {
  const [rows] = await db.execute<RowDataPacket[]>(`${SELECT} WHERE ${where}`, values);
  return rows[0] ? toPayment(rows[0]) : undefined;
}

export const findPayment = (db: Queryable, publicId: string) => findOne(db, 'p.public_id = ?', [publicId]);
export const findPaymentById = async (db: Queryable, id: number) => (await findOne(db, 'p.id = ?', [id]))!;
/** Always asks for the customer too, so nobody can open another person's payment by its ID. */
export const findCustomerPayment = (db: Queryable, customerId: number, publicId: string) =>
  findOne(db, 'p.public_id = ? AND p.customer_id = ?', [publicId, customerId]);
/** The open or successful payment of an order. A unique index allows only one. */
export const findLivePayment = (db: Queryable, requestId: number) => findOne(db, 'p.live_request_id = ?', [requestId]);
export const findLatestPayment = (db: Queryable, requestId: number) => findOne(db, 'p.request_id = ? ORDER BY p.id DESC LIMIT 1', [requestId]);

export async function insertPayment(
  db: Queryable,
  payment: Pick<Payment, 'publicId' | 'requestId' | 'quotationId' | 'customerId' | 'amount' | 'provider' | 'isTest' | 'expiresAt'>,
  firstCheckSeconds: number,
): Promise<void> {
  await db.execute(
    `INSERT INTO payments (public_id, request_id, quotation_id, customer_id, amount, provider, is_test, expires_at, next_check_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, NOW(3) + INTERVAL ? SECOND)`,
    [
      payment.publicId,
      payment.requestId,
      payment.quotationId,
      payment.customerId,
      payment.amount,
      payment.provider,
      payment.isTest ? 1 : 0,
      payment.expiresAt,
      firstCheckSeconds,
    ],
  );
}

export async function saveSession(db: Queryable, id: number, providerOrderId: string, session: string): Promise<void> {
  await db.execute('UPDATE payments SET provider_order_id = ?, checkout_session = ? WHERE id = ?', [providerOrderId, session, id]);
}

/** The customer has tried. The payment stays open, so they can try again. */
export async function markTried(db: Queryable, id: number, failureReason: string | null): Promise<void> {
  await db.execute("UPDATE payments SET status = 'pending', failure_reason = ? WHERE id = ? AND status IN ('created', 'pending')", [
    failureReason?.slice(0, 300) ?? null,
    id,
  ]);
}

/** `captured_unused` means the money arrived after the order had moved on. */
export async function markCaptured(db: Queryable, id: number, status: 'captured' | 'captured_unused'): Promise<void> {
  const [result] = await db.execute<ResultSetHeader>(
    `UPDATE payments SET status = ?, captured_at = NOW(3), failure_reason = NULL, next_check_at = NULL
      WHERE id = ? AND status NOT IN ('captured', 'captured_unused')`,
    [status, id],
  );
  if (result.affectedRows !== 1) throw new Error('This payment was already received');
}

/** Stops waiting for an unpaid order. The background worker then closes it at the gateway as well. */
export async function closeOpenPayment(db: Queryable, requestId: number): Promise<void> {
  await db.execute(
    `UPDATE payments SET status = IF(failure_reason IS NULL, 'expired', 'failed'), next_check_at = NOW(3)
      WHERE request_id = ? AND status IN ('created', 'pending')`,
    [requestId],
  );
}

/** Payments whose next question to the gateway is due. */
export async function findDueChecks(db: Queryable, limit: number): Promise<string[]> {
  const [rows] = await db.query<RowDataPacket[]>('SELECT public_id FROM payments WHERE next_check_at <= NOW(3) ORDER BY next_check_at LIMIT ?', [limit]);
  return rows.map((row) => row.public_id as string);
}

/** Null means that nothing is left to ask. */
export async function planCheck(db: Queryable, id: number, seconds: number | null): Promise<void> {
  await db.execute(
    `UPDATE payments SET next_check_at = IF(? IS NULL, NULL, NOW(3) + INTERVAL ? SECOND) WHERE id = ? AND status NOT IN ('captured', 'captured_unused')`,
    [seconds, seconds ?? 0, id],
  );
}

export async function markClosedAtGateway(db: Queryable, id: number): Promise<void> {
  await db.execute('UPDATE payments SET gateway_closed_at = NOW(3) WHERE id = ?', [id]);
}

export interface PaymentSearch {
  requestId?: number | undefined;
  customerId?: number | undefined;
  status?: PaymentStatus | undefined;
  /** Dates in India, both included. */
  from?: string | undefined;
  to?: string | undefined;
  before?: string | undefined;
  limit: number;
}

export async function searchPayments(db: Queryable, search: PaymentSearch): Promise<Payment[]> {
  const conditions: Record<string, string | number | undefined> = {
    'p.request_id = ?': search.requestId,
    'p.customer_id = ?': search.customerId,
    'p.status = ?': search.status,
    'p.created_at >= ? - INTERVAL 330 MINUTE': search.from,
    'p.created_at < ? + INTERVAL 1 DAY - INTERVAL 330 MINUTE': search.to,
    'p.public_id < ?': search.before,
  };
  const used = Object.entries(conditions).filter(([, value]) => value !== undefined);
  const where = used.length ? `WHERE ${used.map(([condition]) => condition).join(' AND ')}` : '';
  const [rows] = await db.query<RowDataPacket[]>(`${SELECT} ${where} ORDER BY p.public_id DESC LIMIT ?`, [...used.map(([, value]) => value), search.limit]);
  return rows.map(toPayment);
}

// ---------------------------------------------------------------- Attempts

export interface Attempt {
  paymentId: number;
  reference: string;
  method: string | null;
  amount: string;
  status: GatewayPayment['status'];
  errorMessage: string | null;
  createdAt: Date;
}

export async function listAttempts(db: Queryable, paymentIds: number[]): Promise<Attempt[]> {
  if (!paymentIds.length) return [];
  const [rows] = await db.query<RowDataPacket[]>('SELECT * FROM payment_attempts WHERE payment_id IN (?) ORDER BY id', [paymentIds]);
  return rows.map((row) => ({
    paymentId: row.payment_id,
    reference: row.provider_payment_id,
    method: row.method,
    amount: row.amount,
    status: row.status,
    errorMessage: row.error_message,
    createdAt: row.created_at,
  }));
}

/** Saves what the gateway says about one try. Messages can arrive in the wrong order, so a success is never taken back. */
export async function saveAttempt(db: Queryable, paymentId: number, provider: PaymentProviderName, attempt: GatewayPayment): Promise<void> {
  await db.execute(
    `INSERT INTO payment_attempts (payment_id, provider, provider_payment_id, method, amount, status, error_code, error_message)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?) AS new
     ON DUPLICATE KEY UPDATE
       error_code = IF(payment_attempts.status = 'succeeded', NULL, new.error_code),
       error_message = IF(payment_attempts.status = 'succeeded', NULL, new.error_message),
       status = IF(payment_attempts.status = 'succeeded', 'succeeded', new.status)`,
    [
      paymentId,
      provider,
      attempt.paymentId,
      attempt.method?.slice(0, 30) ?? null,
      attempt.amount,
      attempt.status,
      attempt.errorCode?.slice(0, 80) ?? null,
      attempt.errorMessage?.slice(0, 300) ?? null,
    ],
  );
}

// ---------------------------------------------------------------- Messages from the gateway

/** Returns nothing if this message was saved before. The unique index decides, so two copies arriving together are safe. */
export async function insertEvent(db: Queryable, provider: PaymentProviderName, event: GatewayEvent): Promise<number | undefined> {
  const [result] = await db.execute<ResultSetHeader>(
    'INSERT IGNORE INTO payment_webhook_events (provider, provider_event_id, event_type, payload) VALUES (?, ?, ?, ?)',
    [provider, event.id.slice(0, 120), event.type.slice(0, 80), JSON.stringify(event)],
  );
  return result.affectedRows ? result.insertId : undefined;
}

export async function findWaitingEvents(db: Queryable, limit: number): Promise<number[]> {
  const [rows] = await db.query<RowDataPacket[]>("SELECT id FROM payment_webhook_events WHERE status = 'received' ORDER BY id LIMIT ?", [limit]);
  return rows.map((row) => row.id as number);
}

export async function findEvent(db: Queryable, id: number): Promise<{ provider: PaymentProviderName; event: GatewayEvent; isWaiting: boolean; ageHours: number }> {
  const [rows] = await db.execute<RowDataPacket[]>(
    'SELECT provider, payload, status, TIMESTAMPDIFF(HOUR, created_at, NOW(3)) AS age FROM payment_webhook_events WHERE id = ?',
    [id],
  );
  const row = rows[0]!;
  return { provider: row.provider, event: row.payload as GatewayEvent, isWaiting: row.status === 'received', ageHours: Number(row.age) };
}

export async function finishEvent(db: Queryable, id: number, status: 'received' | 'processed' | 'ignored' | 'failed', error: string | null = null): Promise<void> {
  await db.execute("UPDATE payment_webhook_events SET status = ?, error = ?, processed_at = IF(? = 'received', NULL, NOW(3)) WHERE id = ?", [
    status,
    error?.slice(0, 500) ?? null,
    status,
    id,
  ]);
}
