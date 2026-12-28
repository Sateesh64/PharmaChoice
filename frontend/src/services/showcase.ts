import type { Role } from '../types/auth';

/**
 * The public showcase, where visitors try every role with shared accounts. `npm run build` with VITE_SHOWCASE=true turns
 * it on. The password is public on purpose and must stay the same as in backend/src/config/showcase.ts.
 */
export const isShowcase = import.meta.env.VITE_SHOWCASE === 'true';
export const showcasePassword = 'pharma-showcase';
export const showcaseEmail = (role: Role) => `${role}@example.com`;

interface Point {
  latitude: number;
  longitude: number;
}
/** Beside the first demo pharmacy, in Ameerpet. */
const start: Point = { latitude: 17.4376, longitude: 78.4484 };
/** A little below the fastest move that the API accepts, so a short demonstration does not take half an hour. */
const METERS_PER_SECOND = 35;

let from = start;
let target = start;
let leftAt = 0;

/** Where the invented rider is now: on a straight line to the target. */
export function showcasePosition(now = Date.now()): Point {
  const north = (target.latitude - from.latitude) * 111_320;
  const east = (target.longitude - from.longitude) * 111_320 * Math.cos((from.latitude * Math.PI) / 180);
  const share = Math.min(1, ((now - leftAt) / 1000) * (METERS_PER_SECOND / Math.max(Math.hypot(north, east), 1)));
  const between = (a: number, b: number) => Number((a + (b - a) * share).toFixed(6));
  return { latitude: between(from.latitude, target.latitude), longitude: between(from.longitude, target.longitude) };
}
export const showcaseTarget = () => target;

/** Visitors are rarely in Hyderabad, so on the showcase the rider "rides" to where the delivery goes next. */
export function rideTo({ latitude, longitude }: Point, now = Date.now()): void {
  if (latitude === target.latitude && longitude === target.longitude) return;
  from = showcasePosition(now);
  target = { latitude, longitude };
  leftAt = now;
}
