/** Protects the system from oversized requests. Business limits, such as search distances, are in the platform_settings table. */
export const requestPolicy = {
  maxItems: 20,
  maxQuantity: 100,
  maxPrescriptions: 5,
  maxAddresses: 20,
  /** Requests one customer may submit in an hour. */
  submitsPerHour: 20,
  /** An email nobody confirmed can be claimed by a new registration after this long. */
  unconfirmedEmailHoldHours: 24,
} as const;
