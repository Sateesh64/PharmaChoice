import type { OrderPeople } from '../repositories/event.repository.js';
import type { NewNotification } from '../repositories/notification.repository.js';
import type { AppEvent } from '../types/events.js';
import type { RequestStatus } from '../types/request.js';

/**
 * The words of every notification. They can appear on a locked screen, so they never name a medicine, a delivery code,
 * or a reason that a person typed. The order's page has the details.
 */
interface Words {
  title: string;
  body: string;
  push?: boolean;
  email?: boolean;
}

type StatusEvent = Extract<AppEvent, { type: 'order.status' }>;
type Side = 'customer' | 'pharmacy' | 'rider';

const forCustomer: Partial<Record<RequestStatus, (number: string, event: StatusEvent) => Words | undefined>> = {
  finding_pharmacy: (number, { from }) =>
    from === 'submitted' ? undefined : { title: 'We are asking other pharmacies', body: `The last pharmacy cannot take ${number}. Nothing for you to do.` },
  no_pharmacy_found: (number) => ({ title: 'No pharmacy accepted yet', body: `Open ${number} to search again or choose a pharmacy.`, push: true }),
  pharmacy_declined: (number) => ({ title: 'Please choose a pharmacy again', body: `The pharmacy cannot take ${number}. Open it to choose another one.`, push: true }),
  pharmacy_reserved: (number) => ({ title: 'A pharmacy accepted your request', body: `It checks ${number} now and then sends you a quotation.`, push: true }),
  quotation_pending_approval: (number) => ({ title: 'Your quotation is ready', body: `Please look at the prices for ${number} and answer in time.`, push: true }),
  paid: (number, { from }) =>
    from === 'payment_pending'
      ? { title: 'Payment received', body: `${number} is paid. The pharmacy prepares your order now.`, push: true, email: true }
      : { title: 'We are looking for another rider', body: `The rider for ${number} dropped out. Nothing for you to do.` },
  rider_assigned: (number) => ({ title: 'A rider has your order', body: `The rider collects ${number} from the pharmacy. You can follow the way on the map.`, push: true }),
  collected: (number) => ({ title: 'Your order is on its way', body: `Open ${number} to see your delivery code. Tell it to the rider only when you have your order.`, push: true }),
  out_for_delivery: (number) => ({ title: 'Your rider is close', body: `${number} arrives in a few minutes. Keep your delivery code ready.`, push: true }),
  delivered: (number) => ({ title: 'Your order was delivered', body: `${number} is complete. If something is wrong, open the order.`, push: true }),
  delivery_failed: (number) => ({ title: 'Your order could not be delivered', body: `The rider brings ${number} back to the pharmacy. Open the order to see what you can do.`, push: true, email: true }),
  returned: (number) => ({ title: 'Your order is back at the pharmacy', body: `Open ${number} to ask for a refund.` }),
  cancelled: (number, { actorRole }) =>
    actorRole === 'customer' ? undefined : { title: 'Your order was cancelled', body: `Open ${number} to see why. If you paid, the money is on its way back.`, push: true, email: true },
};

const forPharmacy: Partial<Record<RequestStatus, (number: string, event: StatusEvent) => Words | undefined>> = {
  payment_pending: (number) => ({ title: 'The customer accepted your quotation', body: `${number} waits for payment. Prepare it only after it is paid.` }),
  paid: (number, { from }) =>
    from === 'payment_pending'
      ? { title: 'An order is paid', body: `Please prepare ${number} now.`, push: true }
      : { title: 'Another rider will come', body: `The rider for ${number} dropped out. We are looking for a new one.` },
  rider_assigned: (number) => ({ title: 'A rider is coming', body: `A rider was found for ${number}.`, push: true }),
  rider_at_pharmacy: (number) => ({ title: 'The rider has arrived', body: `Let the rider scan your code for ${number}.`, push: true }),
  delivered: (number) => ({ title: 'An order was delivered', body: `${number} is with the customer.` }),
  delivery_failed: (number) => ({ title: 'An order comes back to you', body: `${number} could not be delivered. Confirm when you have the package.`, push: true }),
};

const forRider: typeof forPharmacy = {
  // A rider who accepted an offer knows it already.
  rider_assigned: (number, { actorRole }) => (actorRole === 'rider' ? undefined : { title: 'You have a new delivery', body: `${number} was assigned to you.`, push: true }),
};

const wordsFor: Record<Side, typeof forCustomer> = { customer: forCustomer, pharmacy: forPharmacy, rider: forRider };

const orderLinks: Record<Side, (people: OrderPeople) => string> = {
  customer: ({ requestPublicId }) => `/customer/requests/${requestPublicId}`,
  pharmacy: ({ requestPublicId }) => `/pharmacy/requests/${requestPublicId}`,
  rider: ({ assignmentPublicId }) => (assignmentPublicId ? `/rider/deliveries/${assignmentPublicId}` : '/rider/dashboard'),
};

export const orderLink = (side: Side, people: OrderPeople) => orderLinks[side](people);
const userOn = (side: Side, people: OrderPeople) => ({ customer: people.customerId, pharmacy: people.pharmacyUserId, rider: people.riderUserId })[side];

/** One message about an order to one side. Nobody on that side means no message. */
export function orderNote(people: OrderPeople, side: Side, type: string, words: Words | undefined, userId = userOn(side, people)): NewNotification[] {
  if (!words || userId === null) return [];
  const { title, body, push = false, email = false } = words;
  return [{ userId, requestId: people.requestId, type, title, body, link: orderLink(side, people), push, email }];
}

export const statusNotes = (event: StatusEvent, people: OrderPeople): NewNotification[] =>
  (['customer', 'pharmacy', 'rider'] as const).flatMap((side) => orderNote(people, side, `order.${event.to}`, wordsFor[side][event.to]?.(people.requestNumber, event)));

/** For a pharmacy or a rider whose approval changed. A text or an email is sent by the approval itself. */
export const approvalWords: Record<string, Words> = {
  approved: { title: 'You are approved', body: 'You can start on PharmaChoice now.', push: true },
  rejected: { title: 'Your registration was not approved', body: 'Open it to see why, correct it and send it again.', push: true },
  suspended: { title: 'Your account is suspended', body: 'You get no new orders. Open your registration to see why.', push: true },
};
