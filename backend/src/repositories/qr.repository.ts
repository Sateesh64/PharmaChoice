import type { RowDataPacket } from 'mysql2/promise';
import type { Queryable } from '../types/dependencies.js';
import type { Point } from '../utils/geo.js';
import type { QrIdentity } from '../utils/qrToken.js';

export interface QrCode extends QrIdentity {
  id: number;
  pharmacyId: number;
  status: 'active' | 'revoked';
  expiresAt: Date;
  isExpired: boolean;
  revokedAt: Date | null;
  revokedReason: string | null;
  issuedAt: Date;
}

const SELECT = 'SELECT q.*, (q.expires_at <= NOW(3)) AS is_expired FROM pharmacy_qr_codes q';
const toCode = (row: RowDataPacket): QrCode => ({
  id: row.id,
  pharmacyId: row.pharmacy_id,
  tokenId: row.token_id,
  keyVersion: row.key_version,
  status: row.status,
  expiresAt: row.expires_at,
  isExpired: row.is_expired === 1,
  revokedAt: row.revoked_at,
  revokedReason: row.revoked_reason,
  issuedAt: row.created_at,
});

export async function findActiveCode(db: Queryable, pharmacyId: number): Promise<QrCode | undefined> {
  const [rows] = await db.execute<RowDataPacket[]>(`${SELECT} WHERE q.live_pharmacy_id = ?`, [pharmacyId]);
  return rows[0] ? toCode(rows[0]) : undefined;
}

export async function findCodeByToken(db: Queryable, { tokenId, keyVersion }: QrIdentity): Promise<(QrCode & { isPharmacyApproved: boolean }) | undefined> {
  const [rows] = await db.execute<RowDataPacket[]>(
    `SELECT q.*, (q.expires_at <= NOW(3)) AS is_expired, p.verification_status = 'approved' AS is_approved
       FROM pharmacy_qr_codes q JOIN pharmacies p ON p.id = q.pharmacy_id WHERE q.token_id = ? AND q.key_version = ?`,
    [tokenId, keyVersion],
  );
  return rows[0] ? { ...toCode(rows[0]), isPharmacyApproved: rows[0].is_approved === 1 } : undefined;
}

/** Newest first. Replaced codes stay in the table. */
export async function listCodes(db: Queryable, pharmacyId: number): Promise<QrCode[]> {
  const [rows] = await db.execute<RowDataPacket[]>(`${SELECT} WHERE q.pharmacy_id = ? ORDER BY q.id DESC LIMIT 20`, [pharmacyId]);
  return rows.map(toCode);
}

/** The pharmacy must be locked. The earlier code stops working at once. */
export async function replaceCode(
  db: Queryable,
  code: QrIdentity & { pharmacyId: number; issuedBy: number; validDays: number; reason: string },
): Promise<void> {
  await db.execute("UPDATE pharmacy_qr_codes SET status = 'revoked', revoked_at = NOW(3), revoked_reason = ? WHERE pharmacy_id = ? AND status = 'active'", [
    code.reason,
    code.pharmacyId,
  ]);
  await db.execute('INSERT INTO pharmacy_qr_codes (pharmacy_id, token_id, key_version, issued_by, expires_at) VALUES (?, ?, ?, ?, NOW(3) + INTERVAL ? DAY)', [
    code.pharmacyId,
    code.tokenId,
    code.keyVersion,
    code.issuedBy,
    code.validDays,
  ]);
}

// ---------------------------------------------------------------- The log of every scan

export const scanResults = [
  'success', 'invalid', 'revoked', 'expired', 'pharmacy_inactive', 'not_assigned', 'wrong_pharmacy', 'not_paid', 'wrong_status', 'too_far',
] as const;
export type ScanResult = (typeof scanResults)[number];

export async function insertScan(
  db: Queryable,
  scan: Point & { riderId: number; requestId: number | null; qrCodeId: number | null; result: ScanResult; distanceMeters: number | null },
): Promise<void> {
  await db.execute('INSERT INTO qr_scan_attempts (rider_id, request_id, qr_code_id, result, latitude, longitude, distance_meters) VALUES (?, ?, ?, ?, ?, ?, ?)', [
    scan.riderId,
    scan.requestId,
    scan.qrCodeId,
    scan.result,
    scan.latitude,
    scan.longitude,
    scan.distanceMeters,
  ]);
}

export interface ScanEntry {
  id: number;
  result: ScanResult;
  riderName: string;
  /** Whose code was scanned. Empty for a code that is not ours. */
  pharmacyName: string | null;
  requestNumber: string | null;
  distanceMeters: number | null;
  at: Date;
}

export async function listScans(
  db: Queryable,
  search: { result?: ScanResult | undefined; pharmacyId?: string | undefined; before?: number | undefined; limit: number },
): Promise<ScanEntry[]> {
  const where = ['1 = 1'];
  const values: (string | number)[] = [];
  const conditions = { 's.result = ?': search.result, 'p.public_id = ?': search.pharmacyId, 's.id < ?': search.before };
  for (const [condition, value] of Object.entries(conditions)) {
    if (value === undefined) continue;
    where.push(condition);
    values.push(value);
  }
  const [rows] = await db.query<RowDataPacket[]>(
    `SELECT s.id, s.result, u.full_name, p.name, r.request_number, s.distance_meters, s.created_at
       FROM qr_scan_attempts s JOIN riders d ON d.id = s.rider_id JOIN users u ON u.id = d.user_id
       LEFT JOIN pharmacy_qr_codes q ON q.id = s.qr_code_id LEFT JOIN pharmacies p ON p.id = q.pharmacy_id
       LEFT JOIN medicine_requests r ON r.id = s.request_id
      WHERE ${where.join(' AND ')} ORDER BY s.id DESC LIMIT ?`,
    [...values, search.limit],
  );
  return rows.map((row) => ({
    id: row.id,
    result: row.result,
    riderName: row.full_name,
    pharmacyName: row.name,
    requestNumber: row.request_number,
    distanceMeters: row.distance_meters,
    at: row.created_at,
  }));
}
