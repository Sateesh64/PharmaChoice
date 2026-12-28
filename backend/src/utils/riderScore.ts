export interface Candidate {
  distanceMeters: number;
  ratingAverage: number;
  ratingCount: number;
  offersReceived: number;
  offersAccepted: number;
  /** Null for a rider who has not delivered yet. */
  minutesSinceDelivery: number | null;
}

/** Half for being close, the rest for rating, for accepting offers, and for having waited. New riders get average values. */
export function riderScore(rider: Candidate, radiusMeters: number): number {
  const closeness = Math.max(0, 1 - rider.distanceMeters / radiusMeters);
  const rating = (rider.ratingCount < 10 ? 4 : rider.ratingAverage) / 5;
  const acceptance = rider.offersReceived < 20 ? 0.8 : rider.offersAccepted / rider.offersReceived;
  const waiting = rider.minutesSinceDelivery === null ? 1 : Math.min(1, rider.minutesSinceDelivery / 60);
  return Number((0.5 * closeness + 0.2 * rating + 0.15 * acceptance + 0.15 * waiting).toFixed(4));
}
