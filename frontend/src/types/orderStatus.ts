/** The same groups as in the backend (types/request.ts). */
export const beforeCollection = ['rider_assigned', 'rider_to_pharmacy', 'rider_at_pharmacy', 'qr_verified'];
export const carrying = ['collected', 'rider_to_customer', 'out_for_delivery'];
/** A rider holds the order. */
export const withRider = [...beforeCollection, ...carrying, 'delivery_failed'];
