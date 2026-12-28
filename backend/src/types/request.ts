/** Every state of an order, with the words a customer sees. */
export const statusLabels = {
  submitted: 'Request sent',
  finding_pharmacy: 'Finding a pharmacy',
  no_pharmacy_found: 'No pharmacy accepted',
  pharmacy_declined: 'Choose a pharmacy again',
  pharmacy_reserved: 'A pharmacy accepted',
  pharmacy_reviewing: 'The pharmacy is checking your request',
  quotation_pending_approval: 'Quotation ready for you',
  payment_pending: 'Waiting for payment',
  paid: 'Paid',
  rider_assigned: 'Rider assigned',
  rider_to_pharmacy: 'Rider is going to the pharmacy',
  rider_at_pharmacy: 'Rider reached the pharmacy',
  qr_verified: 'Pharmacy confirmed',
  collected: 'Order collected',
  rider_to_customer: 'Rider is on the way to you',
  out_for_delivery: 'Out for delivery',
  delivered: 'Delivered',
  delivery_failed: 'Delivery failed',
  returned: 'Returned to the pharmacy',
  cancelled: 'Cancelled',
} as const;

export type RequestStatus = keyof typeof statusLabels;

export const finishedStatuses = ['delivered', 'returned', 'cancelled'] as const satisfies RequestStatus[];
export const activeStatuses = (Object.keys(statusLabels) as RequestStatus[]).filter(
  (status) => !(finishedStatuses as readonly RequestStatus[]).includes(status),
);

const endOfReservation = ['finding_pharmacy', 'pharmacy_declined', 'cancelled'] as const;

const riderLeft = ['paid', 'cancelled'] as const;

/** Every change an order may make. Anything else is a mistake in our code and is refused. */
const transitions: Partial<Record<RequestStatus, readonly RequestStatus[]>> = {
  submitted: ['finding_pharmacy', 'no_pharmacy_found', 'pharmacy_reserved', 'pharmacy_declined', 'cancelled'],
  finding_pharmacy: ['pharmacy_reserved', 'no_pharmacy_found', 'cancelled'],
  no_pharmacy_found: ['submitted', 'cancelled'],
  pharmacy_declined: ['submitted', 'cancelled'],
  pharmacy_reserved: ['pharmacy_reviewing', ...endOfReservation],
  pharmacy_reviewing: ['quotation_pending_approval', ...endOfReservation],
  quotation_pending_approval: ['payment_pending', ...endOfReservation],
  payment_pending: ['paid', ...endOfReservation],
  paid: ['rider_assigned', 'cancelled'],
  // Until the package is handed over, a rider can drop out. The order then waits for another one, or an administrator stops it.
  rider_assigned: ['rider_to_pharmacy', ...riderLeft],
  rider_to_pharmacy: ['rider_at_pharmacy', ...riderLeft],
  rider_at_pharmacy: ['qr_verified', ...riderLeft],
  qr_verified: ['collected', ...riderLeft],
  // Afterwards it is delivered, or it goes back to the pharmacy.
  collected: ['rider_to_customer', 'delivered'],
  rider_to_customer: ['out_for_delivery', 'delivered', 'delivery_failed'],
  out_for_delivery: ['delivered', 'delivery_failed'],
  delivery_failed: ['returned'],
};
export const canChangeTo = (from: RequestStatus, to: RequestStatus) => transitions[from]?.includes(to) ?? false;

/** Nothing is paid yet, so stopping the request ends it at once. */
export const cancellableStatuses: readonly RequestStatus[] = [
  'submitted',
  'finding_pharmacy',
  'no_pharmacy_found',
  'pharmacy_declined',
  'pharmacy_reserved',
  'pharmacy_reviewing',
  'quotation_pending_approval',
  'payment_pending',
];
/** Paid, and no rider has been sent. Cancelling gives everything back. */
export const fullRefundStatuses: readonly RequestStatus[] = ['paid'];
/** The pharmacy still has the medicines and can pack them, also while the rider is on the way. */
export const preparableStatuses: readonly RequestStatus[] = ['paid', 'rider_assigned', 'rider_to_pharmacy', 'rider_at_pharmacy', 'qr_verified'];
/** A rider holds the order and has not collected it. The rider can give it up, and only an administrator can cancel it. */
export const beforeCollectionStatuses: readonly RequestStatus[] = ['rider_assigned', 'rider_to_pharmacy', 'rider_at_pharmacy', 'qr_verified'];
/** The rider has the package and is to bring it to the customer. */
export const carryingStatuses: readonly RequestStatus[] = ['collected', 'rider_to_customer', 'out_for_delivery'];
/** The customer can follow the rider. */
export const trackableStatuses: readonly RequestStatus[] = [...beforeCollectionStatuses, ...carryingStatuses];
/** The customer can report wrong, damaged or missing medicines. */
export const refundableStatuses: readonly RequestStatus[] = ['delivered', 'delivery_failed', 'returned'];
/** Prescriptions can be added until the pharmacy has quoted. A new one must be checked before the quotation is sent. */
export const prescriptionStatuses: readonly RequestStatus[] = cancellableStatuses.slice(0, 6);
/** A pharmacy may still accept the request. */
export const openStatuses: readonly RequestStatus[] = ['submitted', 'finding_pharmacy'];
/** Nobody will act unless the customer chooses again. */
export const rechoosableStatuses: readonly RequestStatus[] = ['no_pharmacy_found', 'pharmacy_declined'];
