import { riderPolicy } from '../config/riderPolicy.js';

export interface Point {
  latitude: number;
  longitude: number;
}

const EARTH_RADIUS_METERS = 6_370_986; // the value MySQL uses, so both give the same distances
const radians = (degrees: number) => (degrees * Math.PI) / 180;

/** The straight-line distance between two places. */
export function metersBetween(a: Point, b: Point): number {
  const latitude = radians(b.latitude - a.latitude) / 2;
  const longitude = radians(b.longitude - a.longitude) / 2;
  const part = Math.sin(latitude) ** 2 + Math.cos(radians(a.latitude)) * Math.cos(radians(b.latitude)) * Math.sin(longitude) ** 2;
  return Math.round(2 * EARTH_RADIUS_METERS * Math.asin(Math.min(1, Math.sqrt(part))));
}

/** A rough arrival time from the straight-line distance. Not a route: no map service is asked. */
export const minutesFor = (meters: number) => Math.max(1, Math.ceil((meters * riderPolicy.roadFactor * 60) / (riderPolicy.averageKmPerHour * 1000)));

/** False for a jump that no vehicle can make. After a wrong position, a right one is accepted again once enough time has passed. */
export function isPossibleMove(from: Point & { at: number }, to: Point & { at: number }): boolean {
  const seconds = Math.max(0, (to.at - from.at) / 1000);
  return metersBetween(from, to) <= riderPolicy.jumpToleranceMeters + seconds * riderPolicy.maxMetersPerSecond;
}
