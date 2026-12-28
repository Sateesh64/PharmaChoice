import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import type { Queryable } from '../types/dependencies.js';

/** Percentages are text such as "10.00". */
export interface CommissionRule {
  id: number;
  pharmacyId: string | null;
  pharmacyName: string | null;
  commissionPercent: string;
  commissionTaxPercent: string;
  effectiveFrom: Date;
}

const toCommission = (row: RowDataPacket): CommissionRule => ({
  id: row.id,
  pharmacyId: row.pharmacy_public_id,
  pharmacyName: row.pharmacy_name,
  commissionPercent: row.commission_percent,
  commissionTaxPercent: row.commission_tax_percent,
  effectiveFrom: row.effective_from,
});
const SELECT_COMMISSION = `SELECT c.*, p.public_id AS pharmacy_public_id, p.name AS pharmacy_name FROM commission_rules c LEFT JOIN pharmacies p ON p.id = c.pharmacy_id`;

/** The rate in force now. A rate agreed with one pharmacy wins over the general one. */
export async function findCommissionRule(db: Queryable, pharmacyId: number): Promise<CommissionRule> {
  const [rows] = await db.execute<RowDataPacket[]>(
    `${SELECT_COMMISSION} WHERE (c.pharmacy_id IS NULL OR c.pharmacy_id = ?) AND c.effective_from <= NOW(3) AND (c.effective_to IS NULL OR c.effective_to > NOW(3))
      ORDER BY c.pharmacy_id IS NULL, c.effective_from DESC LIMIT 1`,
    [pharmacyId],
  );
  if (!rows[0]) throw new Error('No commission is set');
  return toCommission(rows[0]);
}

export async function listCommissionRules(db: Queryable): Promise<CommissionRule[]> {
  const [rows] = await db.query<RowDataPacket[]>(`${SELECT_COMMISSION} ORDER BY c.pharmacy_id IS NOT NULL, p.name, c.effective_from DESC LIMIT 200`);
  return rows.map(toCommission);
}

export async function insertCommissionRule(
  db: Queryable,
  rule: { pharmacyId: number | null; commissionPercent: string; commissionTaxPercent: string; effectiveFrom: Date; adminId: number },
): Promise<number> {
  const [result] = await db.execute<ResultSetHeader>(
    'INSERT INTO commission_rules (pharmacy_id, commission_percent, commission_tax_percent, effective_from, created_by) VALUES (?, ?, ?, ?, ?)',
    [rule.pharmacyId, rule.commissionPercent, rule.commissionTaxPercent, rule.effectiveFrom, rule.adminId],
  );
  return result.insertId;
}

export interface DeliveryFeeRule {
  id: number;
  areaName: string;
  baseFee: string;
  includedKm: string;
  perKmFee: string;
  platformFee: string;
  serviceTaxPercent: string;
  riderSharePercent: string;
  effectiveFrom: Date;
}

export async function listFeeRules(db: Queryable): Promise<DeliveryFeeRule[]> {
  const [rows] = await db.query<RowDataPacket[]>(
    'SELECT f.*, a.name AS area_name FROM delivery_fee_rules f JOIN service_areas a ON a.id = f.service_area_id ORDER BY a.name, f.effective_from DESC LIMIT 200',
  );
  return rows.map((row) => ({
    id: row.id,
    areaName: row.area_name,
    baseFee: row.base_fee,
    includedKm: row.included_km,
    perKmFee: row.per_km_fee,
    platformFee: row.platform_fee,
    serviceTaxPercent: row.service_tax_percent,
    riderSharePercent: row.rider_share_percent,
    effectiveFrom: row.effective_from,
  }));
}

export async function insertFeeRule(
  db: Queryable,
  rule: Omit<DeliveryFeeRule, 'id' | 'areaName'> & { serviceAreaId: number; adminId: number },
): Promise<number> {
  const [result] = await db.execute<ResultSetHeader>(
    `INSERT INTO delivery_fee_rules (service_area_id, base_fee, included_km, per_km_fee, platform_fee, service_tax_percent, rider_share_percent,
       effective_from, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      rule.serviceAreaId,
      rule.baseFee,
      rule.includedKm,
      rule.perKmFee,
      rule.platformFee,
      rule.serviceTaxPercent,
      rule.riderSharePercent,
      rule.effectiveFrom,
      rule.adminId,
    ],
  );
  return result.insertId;
}
