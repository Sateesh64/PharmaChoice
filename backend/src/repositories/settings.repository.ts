import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { cancelLimits, type CancelLimit } from '../config/settingsPolicy.js';
import type { Queryable } from '../types/dependencies.js';

export interface PharmacySearchSettings {
  sameDistrictOnly: boolean;
  /** The distance of each round of a nearby search, nearest first. */
  radiiKm: number[];
  /** The widest distance the search may reach. */
  maxRadiusKm: number;
  /** How long the asked pharmacies have before the search goes further. */
  roundWaitMinutes: number;
  /** Reservations in one search before the customer must decide. */
  maxAttempts: number;
}

async function readSettings(db: Queryable, keys: string[]): Promise<Map<string, unknown>> {
  const [rows] = await db.query<RowDataPacket[]>('SELECT setting_key, setting_value FROM platform_settings WHERE setting_key IN (?)', [keys]);
  return new Map(rows.map((row) => [row.setting_key as string, row.setting_value as unknown]));
}

export interface Setting {
  key: string;
  value: unknown;
  description: string;
  updatedAt: Date;
  updatedBy: string | null;
}

export async function listSettings(db: Queryable): Promise<Setting[]> {
  const [rows] = await db.query<RowDataPacket[]>(
    'SELECT s.setting_key, s.setting_value, s.description, s.updated_at, u.full_name FROM platform_settings s LEFT JOIN users u ON u.id = s.updated_by',
  );
  return rows.map((row) => ({ key: row.setting_key, value: row.setting_value, description: row.description, updatedAt: row.updated_at, updatedBy: row.full_name }));
}

/** Returns the value it replaces, or undefined for a setting that does not exist. */
export async function replaceSetting(db: Queryable, key: string, value: unknown, adminId: number): Promise<{ before: unknown } | undefined> {
  const [rows] = await db.execute<RowDataPacket[]>('SELECT setting_value FROM platform_settings WHERE setting_key = ? FOR UPDATE', [key]);
  if (!rows[0]) return undefined;
  await db.execute<ResultSetHeader>('UPDATE platform_settings SET setting_value = ?, updated_by = ? WHERE setting_key = ?', [JSON.stringify(value), adminId, key]);
  return { before: rows[0].setting_value as unknown };
}

/** How long customers can cancel a paid order themselves. */
export async function getCancelLimit(db: Queryable): Promise<CancelLimit> {
  const value = (await readSettings(db, ['order.customer_cancel_until'])).get('order.customer_cancel_until');
  const limit = cancelLimits.find((name) => name === value);
  if (!limit) throw new Error('The setting order.customer_cancel_until is missing or wrong');
  return limit;
}

/** The part of the promised earning that a rider gets for a package that came back. */
export async function getFailedDeliveryPay(db: Queryable): Promise<string> {
  const value = (await readSettings(db, ['rider.failed_delivery_pay_percent'])).get('rider.failed_delivery_pay_percent');
  if (typeof value !== 'number' || value < 0 || value > 100) throw new Error('The setting rider.failed_delivery_pay_percent is missing or wrong');
  return value.toFixed(2);
}

const orderKeys = {
  quoteMinutes: 'reservation.quote_minutes',
  maxOpenPerPharmacy: 'reservation.max_open_per_pharmacy',
  decisionMinutes: 'quotation.valid_minutes',
  maxRevisions: 'quotation.max_revisions',
  paymentMinutes: 'payment.expiry_minutes',
} as const;
export type OrderSettings = Record<keyof typeof orderKeys, number>;

/** Time limits and maximums of the steps between a request and its payment. */
export async function getOrderSettings(db: Queryable): Promise<OrderSettings> {
  const values = await readSettings(db, Object.values(orderKeys));
  const entries = Object.entries(orderKeys).map(([name, key]) => {
    const value = values.get(key);
    if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) throw new Error(`The setting ${key} is missing or wrong`);
    return [name, value];
  });
  return Object.fromEntries(entries) as OrderSettings;
}

/** How long a payout waits for complaints after the delivery, and the legal deduction in percent. */
export async function getSettlementSettings(db: Queryable): Promise<{ holdHours: number; statutoryPercent: string }> {
  const values = await readSettings(db, ['settlement.hold_hours', 'settlement.statutory_percent']);
  const [holdHours, percent] = [values.get('settlement.hold_hours'), values.get('settlement.statutory_percent')];
  const isValid = typeof holdHours === 'number' && holdHours >= 0 && typeof percent === 'number' && percent >= 0 && percent <= 100;
  if (!isValid) throw new Error('The settlement settings are missing or wrong');
  return { holdHours, statutoryPercent: percent.toFixed(2) };
}

/** An administrator changes these on the Settings page, without a new release. */
export async function getPharmacySearchSettings(db: Queryable): Promise<PharmacySearchSettings> {
  const values = await readSettings(db, [
    'pharmacy.search_radii_km',
    'pharmacy.same_district_only',
    'pharmacy.round_wait_minutes',
    'reservation.max_attempts',
  ]);
  const radii = values.get('pharmacy.search_radii_km');
  const sameDistrictOnly = values.get('pharmacy.same_district_only');
  const roundWaitMinutes = values.get('pharmacy.round_wait_minutes');
  const maxAttempts = values.get('reservation.max_attempts');
  const isCount = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value > 0;
  const isRadii = (value: unknown): value is number[] => Array.isArray(value) && value.length > 0 && value.every((km) => typeof km === 'number' && km > 0);
  if (!isRadii(radii) || typeof sameDistrictOnly !== 'boolean' || !isCount(roundWaitMinutes) || !isCount(maxAttempts)) {
    throw new Error('The pharmacy search settings are missing or wrong');
  }
  const radiiKm = radii.toSorted((a, b) => a - b);
  return { sameDistrictOnly, radiiKm, maxRadiusKm: radiiKm.at(-1)!, roundWaitMinutes, maxAttempts };
}

export interface RiderSettings {
  /** offer = several riders are asked and the first to accept gets it. auto = the best rider is assigned at once. */
  strategy: 'offer' | 'auto';
  /** The distance from the pharmacy in each round, nearest first. */
  radiiKm: number[];
  offersPerRound: number;
  offerSeconds: number;
  /** A position older than this counts as unknown. */
  locationMaxAgeSeconds: number;
  locationHistoryDays: number;
  qrValidDays: number;
  /** How close to the pharmacy a rider must be to arrive and to scan. */
  pharmacyMeters: number;
  /** From this distance the order is "out for delivery". */
  nearCustomerMeters: number;
  codeHours: number;
}

const riderKeys = {
  offersPerRound: 'rider.offers_per_round',
  offerSeconds: 'rider.offer_seconds',
  locationMaxAgeSeconds: 'rider.location_max_age_seconds',
  locationHistoryDays: 'rider.location_history_days',
  qrValidDays: 'qr.valid_days',
  pharmacyMeters: 'qr.max_distance_meters',
  nearCustomerMeters: 'delivery.near_customer_meters',
  codeHours: 'delivery.otp_hours',
} as const;

export async function getRiderSettings(db: Queryable): Promise<RiderSettings> {
  const values = await readSettings(db, [...Object.values(riderKeys), 'rider.allocation_strategy', 'rider.search_radii_km']);
  const strategy = values.get('rider.allocation_strategy');
  const radii = values.get('rider.search_radii_km');
  if (strategy !== 'offer' && strategy !== 'auto') throw new Error('The setting rider.allocation_strategy is missing or wrong');
  if (!Array.isArray(radii) || !radii.length || !radii.every((km) => typeof km === 'number' && km > 0)) {
    throw new Error('The setting rider.search_radii_km is missing or wrong');
  }
  const counts = Object.entries(riderKeys).map(([name, key]) => {
    const value = values.get(key);
    if (typeof value !== 'number' || !Number.isInteger(value) || value < 1) throw new Error(`The setting ${key} is missing or wrong`);
    return [name, value];
  });
  return { strategy, radiiKm: (radii as number[]).toSorted((a, b) => a - b), ...(Object.fromEntries(counts) as Record<keyof typeof riderKeys, number>) };
}
