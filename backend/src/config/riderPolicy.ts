/** Rules of the rider module. Distances, waiting times and the way riders are chosen are in the platform_settings table. */
export const riderPolicy = {
  documentTypes: ['identity_proof', 'photo', 'driving_licence', 'vehicle_registration', 'vehicle_insurance', 'pan'],
  vehicleTypes: ['bicycle', 'motorcycle', 'scooter', 'electric'],
  /** After the widest distance was tried, the search starts again this often. */
  repeatSearchSeconds: 60,
  /** Faster than this between two positions is a mistake or a trick, not a ride. */
  maxMetersPerSecond: 45,
  /** GPS moves this much without anyone moving. */
  jumpToleranceMeters: 500,
  /** The history keeps one point this often, and only during a delivery. */
  historyEverySeconds: 30,
  /** Positions sent in one message may be spread over at most this long. */
  oldestPointSeconds: 600,
  /** A rider without a delivery whose page was closed is switched offline after this long. */
  offlineAfterSeconds: 900,
  /** How long the last position stays in Redis. */
  keepPositionSeconds: 6 * 3600,
  /** For a rough arrival time without a map service: roads are longer than a straight line, and city traffic is slow. */
  roadFactor: 1.4,
  averageKmPerHour: 20,
  scansPerMinute: 10,
  /** New codes one pharmacy may print in a day. */
  qrIssuesPerDay: 5,
} as const;

export type VehicleType = (typeof riderPolicy.vehicleTypes)[number];
export type RiderDocumentType = (typeof riderPolicy.documentTypes)[number];
