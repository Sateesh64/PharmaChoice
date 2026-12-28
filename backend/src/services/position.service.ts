import type { Redis } from 'ioredis';
import { riderPolicy } from '../config/riderPolicy.js';
import type { Point } from '../utils/geo.js';

/**
 * Where riders are now. Kept only in Redis, only while a rider is online, and overwritten by each new position.
 * MySQL has a thin history of deliveries (delivery.repository).
 */
export interface Position extends Point {
  accuracyMeters: number | null;
  /** Milliseconds, by the clock of the server. */
  at: number;
}

const MAP = 'riders:map';
const keyOf = (riderId: number) => `riders:position:${riderId}`;

export async function savePosition(redis: Redis, riderId: number, position: Position): Promise<void> {
  await redis
    .multi()
    .geoadd(MAP, position.longitude, position.latitude, String(riderId))
    .set(keyOf(riderId), JSON.stringify(position), 'EX', riderPolicy.keepPositionSeconds)
    .exec();
}

/** Called when a rider goes offline. Nobody can see them any more. */
export async function forgetPosition(redis: Redis, riderId: number): Promise<void> {
  await redis.multi().zrem(MAP, String(riderId)).del(keyOf(riderId)).exec();
}

export async function getPositions(redis: Redis, riderIds: number[]): Promise<Map<number, Position>> {
  if (!riderIds.length) return new Map();
  const values = await redis.mget(riderIds.map(keyOf));
  return new Map(riderIds.flatMap((id, index) => (values[index] ? [[id, JSON.parse(values[index]) as Position] as const] : [])));
}

/** Riders around a place whose position is recent, with their distance in metres. */
export async function findRidersNear(redis: Redis, point: Point, radiusKm: number, maxAgeSeconds: number): Promise<Map<number, number>> {
  const found = (await redis.geosearch(MAP, 'FROMLONLAT', point.longitude, point.latitude, 'BYRADIUS', radiusKm, 'km', 'ASC', 'COUNT', 200, 'WITHDIST')) as [string, string][];
  const near = found.map(([id, km]) => [Number(id), Math.round(Number(km) * 1000)] as const);
  const positions = await getPositions(redis, near.map(([id]) => id));
  const oldest = Date.now() - maxAgeSeconds * 1000;
  return new Map(near.filter(([id]) => (positions.get(id)?.at ?? 0) >= oldest));
}
