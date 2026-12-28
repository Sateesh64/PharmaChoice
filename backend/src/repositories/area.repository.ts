import type { RowDataPacket } from 'mysql2/promise';
import type { Queryable } from '../types/dependencies.js';

export interface ServiceArea {
  id: number;
  name: string;
  state: string;
  districts: string[];
  latitude: number;
  longitude: number;
  radiusKm: number;
}

const COLUMNS = 'id, name, state, districts, latitude, longitude, radius_km';

const toArea = (row: RowDataPacket): ServiceArea => ({
  id: row.id,
  name: row.name,
  state: row.state,
  districts: (row.districts as string[] | null) ?? [],
  latitude: Number(row.latitude),
  longitude: Number(row.longitude),
  radiusKm: Number(row.radius_km),
});

export async function listServiceAreas(db: Queryable): Promise<ServiceArea[]> {
  const [rows] = await db.execute<RowDataPacket[]>(`SELECT ${COLUMNS} FROM service_areas WHERE is_active = 1 ORDER BY name`);
  return rows.map(toArea);
}

/** The nearest active area that covers this point. */
export async function findAreaAt(db: Queryable, latitude: number, longitude: number): Promise<ServiceArea | undefined> {
  const [rows] = await db.query<RowDataPacket[]>(
    `SELECT * FROM (
       SELECT ${COLUMNS}, ST_Distance_Sphere(ST_SRID(POINT(longitude, latitude), 4326), ST_SRID(POINT(?, ?), 4326)) AS meters
         FROM service_areas WHERE is_active = 1) AS a
      WHERE meters <= radius_km * 1000 ORDER BY meters LIMIT 1`,
    [longitude, latitude],
  );
  return rows[0] ? toArea(rows[0]) : undefined;
}
