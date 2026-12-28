import type { Point } from '../types/rider';

const radians = (degrees: number) => (degrees * Math.PI) / 180;

/** In a straight line. For words such as "about 2 km away" only. The API makes every decision about distance itself. */
export function metersBetween(a: Point, b: Point): number {
  const part = Math.sin(radians(b.latitude - a.latitude) / 2) ** 2 + Math.cos(radians(a.latitude)) * Math.cos(radians(b.latitude)) * Math.sin(radians(b.longitude - a.longitude) / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.sqrt(part));
}
/** Opens Google Maps, on a phone as the app, with the way from here. It needs no key. */
export const directionsTo = ({ latitude, longitude }: Point, isBicycle = false) =>
  `https://www.google.com/maps/dir/?${new URLSearchParams({ api: '1', destination: `${latitude},${longitude}`, travelmode: isBicycle ? 'bicycling' : 'driving' }).toString()}`;
