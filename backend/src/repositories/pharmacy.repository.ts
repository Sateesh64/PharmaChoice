import type { RowDataPacket } from 'mysql2/promise';
import type { Queryable } from '../types/dependencies.js';
import type { OpeningHours } from '../utils/openingHours.js';
import type { PharmacySearchSettings } from './settings.repository.js';

export interface Pharmacy {
  id: number;
  publicId: string;
  name: string;
  area: string;
  distanceMeters: number;
  openingHours: OpeningHours;
  ratingAverage: number;
  ratingCount: number;
  /** How many of the asked medicines it lists. */
  listedItems: number;
}

export interface DeliveryPoint {
  latitude: number;
  longitude: number;
  district: string;
}

const toPharmacy = (row: RowDataPacket): Pharmacy => ({
  id: row.id,
  publicId: row.public_id,
  name: row.name,
  area: row.line2 ?? row.city,
  distanceMeters: Math.round(row.distance_meters),
  openingHours: row.opening_hours,
  ratingAverage: Number(row.rating_average),
  ratingCount: row.rating_count,
  listedItems: Number(row.listed_items),
});

export interface PharmacySearch {
  settings: Pick<PharmacySearchSettings, 'sameDistrictOnly' | 'maxRadiusKm'>;
  q?: string | undefined;
  pharmacyId?: string | undefined;
  medicineIds?: string[] | undefined;
  offset?: number;
  limit: number;
}

/**
 * The one definition of an eligible pharmacy: approved, licence in date, accepting requests, close enough and, by
 * default, in the customer's own district. A nearby search also needs it to be open now.
 */
export async function findEligiblePharmacies(db: Queryable, point: DeliveryPoint, search: PharmacySearch): Promise<Pharmacy[]> {
  const { settings, q, pharmacyId, medicineIds, offset = 0, limit } = search;
  const conditions: string[] = [];
  const values: (string | number)[] = [];
  if (settings.sameDistrictOnly) {
    conditions.push('p.district = ?');
    values.push(point.district);
  }
  if (q) {
    conditions.push('LOCATE(?, p.name) > 0');
    values.push(q);
  }
  if (pharmacyId) {
    conditions.push('p.public_id = ?');
    values.push(pharmacyId);
  }
  const listed = medicineIds?.length
    ? `(SELECT COUNT(*) FROM pharmacy_medicines pm JOIN medicines m ON m.id = pm.medicine_id
         WHERE pm.pharmacy_id = p.id AND pm.is_available = 1 AND pm.archived_at IS NULL AND m.public_id IN (?))`
    : '0';
  const [rows] = await db.query<RowDataPacket[]>(
    `SELECT p.id, p.public_id, p.name, p.line2, p.city, p.opening_hours, p.rating_average, p.rating_count, ${listed} AS listed_items,
            ST_Distance_Sphere(p.location, ST_SRID(POINT(?, ?), 4326)) AS distance_meters
       FROM pharmacies p JOIN users u ON u.id = p.owner_user_id AND u.status = 'active'
      WHERE p.verification_status = 'approved' AND p.is_accepting_requests = 1
        AND p.licence_expires_on >= DATE(NOW() + INTERVAL 330 MINUTE)
        ${conditions.map((condition) => `AND ${condition}`).join(' ')}
     HAVING distance_meters <= ?
      ORDER BY distance_meters, p.id LIMIT ? OFFSET ?`,
    [
      ...(medicineIds?.length ? [medicineIds] : []),
      point.longitude,
      point.latitude,
      ...values,
      settings.maxRadiusKm * 1000,
      limit,
      offset,
    ],
  );
  return rows.map(toPharmacy);
}
