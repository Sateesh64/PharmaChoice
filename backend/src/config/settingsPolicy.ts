/** Every setting an administrator can change, and what it may be. A value outside these limits could stop the platform. */
export const cancelLimits = ['rider_assigned', 'rider_at_pharmacy', 'handover'] as const;
export type CancelLimit = (typeof cancelLimits)[number];

export type SettingRule =
  | { kind: 'number'; min: number; max: number; unit: string }
  | { kind: 'boolean' }
  | { kind: 'choice'; choices: Record<string, string> }
  /** Distances of a search, nearest first. */
  | { kind: 'distances'; max: number; unit: 'km' };

interface Definition {
  group: string;
  label: string;
  rule: SettingRule;
}

const number = (min: number, max: number, unit: string): SettingRule => ({ kind: 'number', min, max, unit });
const define = (group: string, entries: Record<string, [label: string, rule: SettingRule]>) =>
  Object.entries(entries).map(([key, [label, rule]]): [string, Definition] => [key, { group, label, rule }]);

export const settingDefinitions = new Map<string, Definition>([
  ...define('Orders', {
    'order.customer_cancel_until': [
      'A customer can cancel a paid order',
      {
        kind: 'choice',
        choices: {
          rider_assigned: 'Until a rider accepts it',
          rider_at_pharmacy: 'Until the rider reaches the pharmacy',
          handover: 'Until the pharmacy hands it over',
        },
      },
    ],
    'reservation.quote_minutes': ['Time for a pharmacy to send a quotation', number(5, 120, 'minutes')],
    'reservation.max_attempts': ['Pharmacies that may try one request', number(1, 20, 'pharmacies')],
    'reservation.max_open_per_pharmacy': ['Requests without a quotation that one pharmacy may hold', number(1, 100, 'requests')],
    'quotation.valid_minutes': ['Time for a customer to answer a quotation', number(5, 240, 'minutes')],
    'quotation.max_revisions': ['Changes to one quotation', number(0, 10, 'changes')],
    'payment.expiry_minutes': ['Time to pay', number(5, 60, 'minutes')],
  }),
  ...define('Finding a pharmacy', {
    'pharmacy.search_radii_km': ['Distance of each round', { kind: 'distances', max: 50, unit: 'km' }],
    'pharmacy.round_wait_minutes': ['Wait before looking further away', number(1, 60, 'minutes')],
    'pharmacy.same_district_only': ["Only pharmacies in the customer's district", { kind: 'boolean' }],
  }),
  ...define('Riders and deliveries', {
    'rider.failed_delivery_pay_percent': ['Pay for a failed delivery', number(0, 100, '% of the earning')],
    'rider.allocation_strategy': [
      'How a rider is chosen',
      { kind: 'choice', choices: { offer: 'Ask several riders, the first to accept gets it', auto: 'Give it to the best rider at once' } },
    ],
    'rider.search_radii_km': ['Distance of each round', { kind: 'distances', max: 30, unit: 'km' }],
    'rider.offers_per_round': ['Riders asked at the same time', number(1, 20, 'riders')],
    'rider.offer_seconds': ['Time for a rider to accept', number(15, 300, 'seconds')],
    'rider.location_max_age_seconds': ['Ignore a position older than', number(30, 600, 'seconds')],
    'rider.location_history_days': ['Keep the route of a delivery for', number(1, 365, 'days')],
    'qr.valid_days': ['Life of a new pharmacy code', number(1, 730, 'days')],
    'qr.max_distance_meters': ['Furthest a rider may be from the pharmacy when scanning', number(50, 2000, 'metres')],
    'delivery.near_customer_meters': ['"Out for delivery" begins this far from the customer', number(100, 5000, 'metres')],
    'delivery.otp_hours': ['Life of a delivery code', number(1, 24, 'hours')],
  }),
  ...define('Payouts', {
    'settlement.hold_hours': ['Wait after a delivery before a pharmacy is paid', number(0, 720, 'hours')],
    'settlement.statutory_percent': ['Legal deduction from the sales of a pharmacy', number(0, 100, '%')],
  }),
]);

/** Settings that may have decimals. All others are whole numbers. */
export const decimalSettings: readonly string[] = ['settlement.statutory_percent'];
