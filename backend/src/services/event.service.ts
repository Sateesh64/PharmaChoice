import { logger } from '../config/logger.js';
import { findChatMessage } from '../repositories/chat.repository.js';
import * as events from '../repositories/event.repository.js';
import type { OrderPeople } from '../repositories/event.repository.js';
import * as notifications from '../repositories/notification.repository.js';
import type { NewNotification } from '../repositories/notification.repository.js';
import type { LiveAudience } from '../sockets/interface.js';
import type { Dependencies, Queryable } from '../types/dependencies.js';
import type { AppEvent, LiveMessages } from '../types/events.js';
import { withTransaction } from '../utils/transaction.js';
import { approvalWords, orderLink, orderNote, statusNotes } from './event.messages.js';
import { audienceRoles } from './notification.service.js';

/** What follows from one event. Notifications are saved with it. The rest is only spoken to open pages. */
interface Plan {
  notes: NewNotification[];
  changes: (LiveMessages['changed'] & { to: LiveAudience })[];
  announcement?: { to: LiveAudience; message: LiveMessages['notification'] };
}

const admins: LiveAudience = { role: 'admin' };
const everyoneOn = ({ customerId, pharmacyUserId, riderUserId }: OrderPeople): LiveAudience => ({
  users: [customerId, pharmacyUserId, riderUserId].filter((id) => id !== null),
});

/** The page of this order is out of date for everyone on it, and for administrators. */
const orderChanged = (people: OrderPeople): Plan['changes'] => [
  { topic: 'order', id: people.requestPublicId, to: everyoneOn(people) },
  { topic: 'order', id: people.requestPublicId, to: admins },
];

const forAdmins = async (tx: Queryable, note: Pick<NewNotification, 'requestId' | 'type' | 'title' | 'body' | 'link'>): Promise<NewNotification[]> =>
  (await events.findActiveAdmins(tx)).map((userId) => ({ ...note, userId, push: true, email: false }));

async function planOrder(tx: Queryable, event: Extract<AppEvent, { requestId: number }>): Promise<Plan> {
  const people = await events.findOrderPeople(tx, event.requestId);
  const { requestId, requestNumber, requestPublicId } = people;
  const adminLink = `/admin/orders/${requestPublicId}`;
  switch (event.type) {
    case 'order.status':
      if (event.to === 'rider_assigned') {
        await notifications.markOfferNotesRead(tx, requestId);
        return { notes: statusNotes(event, people), changes: [...orderChanged(people), { topic: 'notifications', to: everyoneOn(people) }] };
      }
      return { notes: statusNotes(event, people), changes: orderChanged(people) };
    case 'order.changed':
      return { notes: [], changes: orderChanged(people) };
    case 'order.handed_over':
      return {
        notes: orderNote(people, 'rider', event.type, { title: 'The package is ready for you', body: `Check ${requestNumber} and confirm that you have it.`, push: true }),
        changes: orderChanged(people),
      };
    case 'quotation.revised':
      return {
        notes: orderNote(people, 'customer', event.type, { title: 'The pharmacy changed your quotation', body: `Please look at the new prices for ${requestNumber}.`, push: true }),
        changes: orderChanged(people),
      };
    case 'payment.failed': {
      const words = { title: 'Your payment did not go through', body: `Nothing is paid for ${requestNumber}. Open the order to try again.`, push: true, email: true };
      return { notes: orderNote(people, 'customer', event.type, words), changes: orderChanged(people) };
    }
    case 'payment.problem': {
      const note = { requestId, type: event.type, title: 'A payment needs you', body: `Something is wrong with a payment for ${requestNumber}.`, link: adminLink };
      return { notes: await forAdmins(tx, note), changes: orderChanged(people) };
    }
    case 'rider_search.failed': {
      const note = { requestId, type: event.type, title: 'No rider for an order', body: `Nobody nearby accepted ${requestNumber}. You can assign a rider.`, link: '/admin/deliveries' };
      return { notes: await forAdmins(tx, note), changes: orderChanged(people) };
    }
    case 'request.sent': {
      const users = await events.findPharmacyUsers(tx, event.pharmacyIds);
      const words = { title: 'New medicine request', body: `${requestNumber} is waiting for your answer. Please accept or decline it soon.`, push: true };
      return { notes: users.flatMap((userId) => orderNote(people, 'pharmacy', event.type, words, userId)), changes: [{ topic: 'inbox', to: { users } }] };
    }
    case 'request.closed': {
      const users = await events.findPharmacyUsers(tx, event.pharmacyIds);
      const words = { title: 'A request is no longer available', body: `${requestNumber} was taken or withdrawn.` };
      const notes = users.flatMap((userId) => orderNote(people, 'pharmacy', event.type, words, userId));
      return { notes, changes: [{ topic: 'order', id: requestPublicId, to: { users } }] };
    }
    case 'reservation.ended': {
      const users = await events.findPharmacyUsers(tx, [event.pharmacyId]);
      const words = event.byPharmacy ? undefined : { title: 'You no longer hold a request', body: `${requestNumber} ended without a delivery from you. Open it to see why.`, push: true };
      return { notes: users.flatMap((userId) => orderNote(people, 'pharmacy', event.type, words, userId)), changes: [{ topic: 'order', id: requestPublicId, to: { users } }] };
    }
    case 'offer.sent': {
      const users = await events.findRiderUsers(tx, event.riderIds);
      const words = { title: 'New delivery nearby', body: `Open the app to accept ${requestNumber}. Be quick, others see it too.`, push: true };
      const notes = users.flatMap((userId) => orderNote({ ...people, assignmentPublicId: null }, 'rider', event.type, words, userId));
      return { notes, changes: [{ topic: 'offers', to: { users } }] };
    }
    case 'offer.closed': {
      const to = { users: await events.findRiderUsers(tx, event.riderIds) };
      await notifications.markOfferNotesRead(tx, requestId);
      return { notes: [], changes: [{ topic: 'offers', to }, { topic: 'notifications', to }] };
    }
    case 'delivery.taken_back': {
      const users = await events.findRiderUsers(tx, [event.riderId]);
      const words = event.byRider ? undefined : { title: 'A delivery was taken back', body: `You do not need to deliver ${requestNumber} any more.`, push: true };
      const notes = users.flatMap((userId) => orderNote({ ...people, assignmentPublicId: null }, 'rider', event.type, words, userId));
      return { notes, changes: [{ topic: 'order', id: requestPublicId, to: { users } }] };
    }
  }
}

async function planRefund(tx: Queryable, { refundId, step, type }: Extract<AppEvent, { type: 'refund.changed' }>): Promise<Plan> {
  const { requestId, amount } = await events.findRefundFacts(tx, refundId);
  const people = await events.findOrderPeople(tx, requestId);
  const number = people.requestNumber;
  const changes: Plan['changes'] = [
    ...orderChanged(people),
    { topic: 'refunds', to: { users: [people.customerId] } },
    { topic: 'refunds', to: admins },
  ];
  const words = {
    succeeded: { title: 'Your refund was sent', body: `₹${amount} for ${number} went back the way you paid. Your bank may need a few days to show it.`, push: true, email: true },
    rejected: { title: 'Your refund was not approved', body: `Open ${number} to see why.`, push: true, email: true },
  }[step];
  const failed = { requestId, type: 'refund.failed', title: 'A refund failed', body: `The refund for ${number} could not be sent.`, link: '/admin/refunds' };
  return { notes: step === 'failed' ? await forAdmins(tx, failed) : orderNote(people, 'customer', `${type}.${step}`, words), changes };
}

async function planPartner(tx: Queryable, kind: 'pharmacy' | 'rider', id: number, status: string): Promise<Plan> {
  const { publicId, userId } = await events.findPartnerFacts(tx, kind, id);
  const changes: Plan['changes'] = [
    { topic: 'account', to: { users: [userId] } },
    { topic: 'account', to: admins },
  ];
  const type = `${kind}.${status}`;
  if (status === 'submitted') {
    const [title, folder] = kind === 'pharmacy' ? ['A pharmacy waits for approval', 'pharmacies'] : ['A rider waits for approval', 'riders'];
    return { notes: await forAdmins(tx, { requestId: null, type, title, body: 'Please check the details and documents.', link: `/admin/${folder}/${publicId}` }), changes };
  }
  const words = approvalWords[status];
  const link = kind === 'pharmacy' ? '/pharmacy/business' : '/rider/registration';
  const note = words && { requestId: null, type, userId, title: words.title, body: words.body, link, push: true, email: false };
  return { notes: note ? [note] : [], changes };
}

async function planComplaint(tx: Queryable, { complaintId, what }: Extract<AppEvent, { type: 'complaint.changed' }>): Promise<Plan> {
  const { publicId, raisedBy, raiserRole } = await events.findComplaintFacts(tx, complaintId);
  const changes: Plan['changes'] = [
    { topic: 'complaints', id: publicId, to: { users: [raisedBy] } },
    { topic: 'complaints', id: publicId, to: admins },
  ];
  const type = `complaint.${what}`;
  if (what === 'raised' || what === 'message') {
    const title = what === 'raised' ? 'New complaint' : 'New answer to a complaint';
    return { notes: await forAdmins(tx, { requestId: null, type, title, body: 'Somebody needs your help.', link: `/admin/complaints/${publicId}` }), changes };
  }
  if (what === 'updated') return { notes: [], changes };
  const title = what === 'answer' ? 'There is an answer to your complaint' : 'Your complaint was resolved';
  // The email about it is sent by the complaint itself.
  const note = { userId: raisedBy, requestId: null, type, title, body: 'Open Help to read it.', link: `/${raiserRole}/help/${publicId}`, push: true, email: false };
  return { notes: [note], changes };
}

/** Says who wrote, never what. While one message about this chat is unread, more would only be noise. */
async function planChat(tx: Queryable, messageId: number): Promise<Plan> {
  const { requestId, channel, senderId, recipientId } = await findChatMessage(tx, messageId);
  const people = await events.findOrderPeople(tx, requestId);
  const changes: Plan['changes'] = [{ topic: 'chat', id: people.requestPublicId, to: { users: [senderId, recipientId] } }];
  if (await notifications.hasUnreadChatNote(tx, recipientId, requestId, channel)) return { notes: [], changes };
  const partner = channel === 'customer_rider' ? 'rider' : 'pharmacy';
  const [side, sender] = recipientId === people.customerId ? (['customer', partner] as const) : ([partner, 'customer'] as const);
  const note = {
    userId: recipientId,
    requestId,
    type: `chat.${channel}`,
    title: `New message from the ${sender}`,
    body: `About ${people.requestNumber}. Open the order to read it.`,
    link: `${orderLink(side, people)}?chat=${channel}`,
    push: true,
    email: false,
  };
  return { notes: [note], changes };
}

async function planAnnouncement(tx: Queryable, id: number): Promise<Plan> {
  const announcement = await notifications.findAnnouncement(tx, id);
  const role = audienceRoles[announcement.audience];
  await notifications.handOutAnnouncement(tx, announcement, role);
  const { title, body } = announcement;
  return { notes: [], changes: [{ topic: 'notifications', to: admins }], announcement: { to: { role }, message: { type: 'announcement', title, body, link: null } } };
}

async function plan(tx: Queryable, event: Exclude<AppEvent, { type: 'session.closed' }>): Promise<Plan> {
  switch (event.type) {
    case 'refund.changed':
      return planRefund(tx, event);
    case 'pharmacy.status':
      return planPartner(tx, 'pharmacy', event.pharmacyId, event.status);
    case 'rider.status':
      return planPartner(tx, 'rider', event.riderId, event.status);
    case 'complaint.changed':
      return planComplaint(tx, event);
    case 'chat.sent':
      return planChat(tx, event.messageId);
    case 'announcement.sent':
      return planAnnouncement(tx, event.announcementId);
    default:
      return planOrder(tx, event);
  }
}

type Core = Pick<Dependencies, 'db' | 'live'>;

async function speak({ live }: Core, { notes, changes, announcement }: Plan, noteIds: number[]): Promise<void> {
  for (const { to, ...message } of changes) if (to.role || to.users?.length) await live.send(to, 'changed', message);
  for (const [index, { userId, type, title, body, link }] of notes.entries()) {
    await live.send({ users: [userId] }, 'notification', { id: String(noteIds[index]), type, title, body, link });
  }
  if (announcement) await live.send(announcement.to, 'notification', announcement.message);
}

/** Handles the next event. Its notifications are saved together with the note that it is done, so none is lost or doubled. */
async function handleNext(dependencies: Core): Promise<boolean> {
  const { db, live } = dependencies;
  let id: number | undefined;
  try {
    const outcome = await withTransaction(db, async (tx) => {
      const claimed = await events.claimEvent(tx);
      id = claimed?.id;
      if (!claimed) return undefined;
      const { event } = claimed;
      const next = event.type === 'session.closed' ? undefined : await plan(tx, event);
      const noteIds: number[] = [];
      for (const note of next?.notes ?? []) noteIds.push(await notifications.insertNotification(tx, note));
      await events.finishEvent(tx, claimed.id);
      return { event, next, noteIds };
    });
    if (!outcome) return false;
    if (outcome.event.type === 'session.closed') await live.disconnect(outcome.event);
    if (outcome.next) await speak(dependencies, outcome.next, outcome.noteIds);
  } catch (error) {
    if (id === undefined) throw error; // the database is away, so trying the next one is useless
    logger.error({ err: error, event: id }, 'An event could not be handled');
    await events.postponeEvent(db, id);
  }
  return true;
}

/** Tells everyone about everything that happened since the last time. Several servers may do this together. */
export async function handleEvents(dependencies: Core): Promise<{ events: number }> {
  let handled = 0;
  while (await handleNext(dependencies)) handled += 1;
  return { events: handled };
}
