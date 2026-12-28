import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import type { Queryable } from '../types/dependencies.js';

export const settlementStatuses = ['on_hold', 'eligible', 'processing', 'paid', 'failed', 'cancelled'] as const;
export type SettlementStatus = (typeof settlementStatuses)[number];

/** Whoever PharmaChoice owes money. */
export interface Payee {
  kind: 'pharmacy' | 'rider';
  id: number;
}
const columnOf = ({ kind }: Payee) => (kind === 'pharmacy' ? 'pharmacy_id' : 'rider_id');

/** Rupees as text. Negative only when an adjustment takes money back. */
export interface Share {
  gross: string;
  commission: string;
  commissionTax: string;
  statutoryDeductions: string;
}

export interface Settlement extends Share {
  id: number;
  publicId: string;
  requestId: number;
  paymentId: number;
  requestNumber: string;
  pharmacyId: number | null;
  riderId: number | null;
  payeeId: string;
  payeeName: string;
  kind: 'pharmacy_sale' | 'rider_delivery' | 'adjustment';
  net: string;
  status: SettlementStatus;
  isTest: boolean;
  eligibleAt: Date | null;
  bankReference: string | null;
  paidAt: Date | null;
  createdAt: Date;
}

const SELECT = `SELECT s.*, r.request_number, p.is_test, COALESCE(h.public_id, d.public_id) AS payee_public_id, COALESCE(h.name, u.full_name) AS payee_name
  FROM payment_settlements s JOIN medicine_requests r ON r.id = s.request_id JOIN payments p ON p.id = s.payment_id
  LEFT JOIN pharmacies h ON h.id = s.pharmacy_id LEFT JOIN riders d ON d.id = s.rider_id LEFT JOIN users u ON u.id = d.user_id`;

const toSettlement = (row: RowDataPacket): Settlement => ({
  id: row.id,
  publicId: row.public_id,
  requestId: row.request_id,
  paymentId: row.payment_id,
  requestNumber: row.request_number,
  pharmacyId: row.pharmacy_id,
  riderId: row.rider_id,
  payeeId: row.payee_public_id,
  payeeName: row.payee_name,
  kind: row.kind,
  gross: row.gross_amount,
  commission: row.commission,
  commissionTax: row.commission_tax,
  statutoryDeductions: row.statutory_deductions,
  net: row.net_amount,
  status: row.status,
  isTest: row.is_test === 1,
  eligibleAt: row.eligible_at,
  bankReference: row.bank_reference,
  paidAt: row.paid_at,
  createdAt: row.created_at,
});

export async function insertSettlement(
  db: Queryable,
  settlement: Share & Pick<Settlement, 'publicId' | 'requestId' | 'paymentId' | 'pharmacyId' | 'riderId' | 'kind' | 'status'> & { eligibleAt: Date | null; adjustsId: number | null },
): Promise<void> {
  await db.execute(
    `INSERT INTO payment_settlements (public_id, request_id, payment_id, pharmacy_id, rider_id, kind, gross_amount, commission, commission_tax,
       statutory_deductions, status, eligible_at, adjusts_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      settlement.publicId,
      settlement.requestId,
      settlement.paymentId,
      settlement.pharmacyId,
      settlement.riderId,
      settlement.kind,
      settlement.gross,
      settlement.commission,
      settlement.commissionTax,
      settlement.statutoryDeductions,
      settlement.status,
      settlement.eligibleAt,
      settlement.adjustsId,
    ],
  );
}

/** What the pharmacy earns from this order, unless it was cancelled. */
export async function findSale(db: Queryable, requestId: number): Promise<Settlement | undefined> {
  const [rows] = await db.execute<RowDataPacket[]>(
    `${SELECT} WHERE s.request_id = ? AND s.kind = 'pharmacy_sale' AND s.status <> 'cancelled' FOR UPDATE OF s`,
    [requestId],
  );
  return rows[0] ? toSettlement(rows[0]) : undefined;
}

export async function cancelSettlement(db: Queryable, id: number): Promise<void> {
  await db.execute("UPDATE payment_settlements SET status = 'cancelled' WHERE id = ? AND status IN ('on_hold', 'eligible')", [id]);
}

/** Starts the time in which a customer can complain. Called when the order is delivered. */
export async function startHold(db: Queryable, requestId: number, hours: number): Promise<void> {
  await db.execute("UPDATE payment_settlements SET eligible_at = NOW(3) + INTERVAL ? HOUR WHERE request_id = ? AND status = 'on_hold' AND eligible_at IS NULL", [
    hours,
    requestId,
  ]);
}

/** An open refund holds the money back, because it may change the amount. */
export async function releaseDueSettlements(db: Queryable): Promise<number> {
  const [result] = await db.execute<ResultSetHeader>(
    `UPDATE payment_settlements s SET s.status = 'eligible' WHERE s.status = 'on_hold' AND s.eligible_at <= NOW(3)
        AND NOT EXISTS (SELECT 1 FROM refunds f WHERE f.payment_id = s.payment_id AND f.status IN ('requested', 'approved', 'processing'))`,
  );
  return result.affectedRows;
}

export async function searchSettlements(
  db: Queryable,
  search: {
    requestId?: number | undefined;
    payee?: Payee | undefined;
    kind?: Payee['kind'] | undefined;
    status?: SettlementStatus | undefined;
    before?: string | undefined;
    limit: number;
  },
): Promise<Settlement[]> {
  const where: string[] = [];
  const values: (string | number)[] = [];
  if (search.kind) where.push(`s.${search.kind}_id IS NOT NULL`);
  if (search.payee) {
    where.push(`s.${columnOf(search.payee)} = ?`);
    values.push(search.payee.id);
  }
  const conditions = { 's.request_id = ?': search.requestId, 's.status = ?': search.status, 's.public_id < ?': search.before };
  for (const [condition, value] of Object.entries(conditions)) {
    if (value === undefined) continue;
    where.push(condition);
    values.push(value);
  }
  const [rows] = await db.query<RowDataPacket[]>(
    `${SELECT} ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY s.public_id DESC LIMIT ?`,
    [...values, search.limit],
  );
  return rows.map(toSettlement);
}

/** Locked in the order of their IDs, so that two administrators cannot pay the same ones. */
export async function lockSettlements(db: Queryable, publicIds: string[]): Promise<Settlement[]> {
  const [rows] = await db.query<RowDataPacket[]>(`${SELECT} WHERE s.public_id IN (?) ORDER BY s.id FOR UPDATE OF s`, [publicIds]);
  return rows.map(toSettlement);
}

/** Money this payee still owes back. */
export async function findOpenAdjustments(db: Queryable, payee: { pharmacyId: number | null; riderId: number | null }): Promise<string[]> {
  const [rows] = await db.execute<RowDataPacket[]>(
    "SELECT public_id FROM payment_settlements WHERE pharmacy_id <=> ? AND rider_id <=> ? AND kind = 'adjustment' AND status = 'eligible'",
    [payee.pharmacyId, payee.riderId],
  );
  return rows.map((row) => row.public_id as string);
}

export async function isReferenceUsed(db: Queryable, bankReference: string): Promise<boolean> {
  const [rows] = await db.execute<RowDataPacket[]>('SELECT 1 FROM payment_settlements WHERE bank_reference = ? LIMIT 1', [bankReference]);
  return rows.length > 0;
}

export async function markPaid(db: Queryable, ids: number[], bankReference: string, paidOn: string): Promise<void> {
  await db.query("UPDATE payment_settlements SET status = 'paid', bank_reference = ?, paid_at = ? WHERE id IN (?) AND status = 'eligible'", [bankReference, paidOn, ids]);
}

export interface SettlementTotals {
  onHold: string;
  eligible: string;
  paid: string;
}

export async function sumSettlements(db: Queryable, payee: Payee): Promise<SettlementTotals> {
  const [rows] = await db.execute<RowDataPacket[]>(
    `SELECT COALESCE(SUM(IF(status = 'on_hold', net_amount, 0)), 0.00) AS onHold, COALESCE(SUM(IF(status = 'eligible', net_amount, 0)), 0.00) AS eligible,
            COALESCE(SUM(IF(status = 'paid', net_amount, 0)), 0.00) AS paid FROM payment_settlements WHERE ${columnOf(payee)} = ?`,
    [payee.id],
  );
  return rows[0] as unknown as SettlementTotals;
}

// ---------------------------------------------------------------- Bank accounts

export interface PayoutAccount {
  id: number;
  accountHolder: string;
  accountEncrypted: Buffer;
  accountLast4: string;
  ifsc: string;
  status: 'pending' | 'active' | 'rejected' | 'disabled';
  createdAt: Date;
}

const toAccount = (row: RowDataPacket): PayoutAccount => ({
  id: row.id,
  accountHolder: row.account_holder,
  accountEncrypted: row.account_encrypted,
  accountLast4: row.account_last4,
  ifsc: row.ifsc,
  status: row.status,
  createdAt: row.created_at,
});

/** The account in use and a newer one that waits for a check. Older ones stay in the table as history. */
export async function listPayoutAccounts(db: Queryable, payee: Payee): Promise<PayoutAccount[]> {
  const [rows] = await db.execute<RowDataPacket[]>(`SELECT * FROM payout_accounts WHERE ${columnOf(payee)} = ? AND status <> 'disabled' ORDER BY id DESC`, [payee.id]);
  return rows.map(toAccount);
}

export async function insertPayoutAccount(db: Queryable, payee: Payee, account: Omit<PayoutAccount, 'id' | 'status' | 'createdAt'>): Promise<number> {
  await db.execute(`UPDATE payout_accounts SET status = 'disabled' WHERE ${columnOf(payee)} = ? AND status IN ('pending', 'rejected')`, [payee.id]);
  const [result] = await db.execute<ResultSetHeader>(
    `INSERT INTO payout_accounts (${columnOf(payee)}, account_holder, account_encrypted, account_last4, ifsc) VALUES (?, ?, ?, ?, ?)`,
    [payee.id, account.accountHolder, account.accountEncrypted, account.accountLast4, account.ifsc],
  );
  return result.insertId;
}

/** Only one account can be active, so the earlier one is switched off first. */
export async function decidePayoutAccount(db: Queryable, payee: Payee, accountId: number, approve: boolean): Promise<void> {
  if (approve) await db.execute(`UPDATE payout_accounts SET status = 'disabled' WHERE ${columnOf(payee)} = ? AND status = 'active'`, [payee.id]);
  await db.execute("UPDATE payout_accounts SET status = ? WHERE id = ? AND status = 'pending'", [approve ? 'active' : 'rejected', accountId]);
}
