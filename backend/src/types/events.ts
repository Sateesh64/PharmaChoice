import type { Role } from './auth.js';
import type { ChatChannel } from './chat.js';
import type { RequestStatus } from './request.js';

/**
 * Something happened that people should hear about. It is saved together with the change itself (event.repository), and
 * event.service then decides who hears what. It holds internal numbers only, never names, medicines or codes.
 */
export type AppEvent =
  | { type: 'order.status'; requestId: number; from: RequestStatus | null; to: RequestStatus; actorRole: Role | 'system' | 'gateway' }
  /** Something on the order's page is new, and nobody needs a message about it. */
  | { type: 'order.changed'; requestId: number }
  | { type: 'order.handed_over'; requestId: number }
  | { type: 'quotation.revised'; requestId: number }
  | { type: 'payment.failed'; requestId: number }
  | { type: 'payment.problem'; requestId: number }
  | { type: 'rider_search.failed'; requestId: number }
  | { type: 'request.sent'; requestId: number; pharmacyIds: number[] }
  | { type: 'request.closed'; requestId: number; pharmacyIds: number[] }
  | { type: 'reservation.ended'; requestId: number; pharmacyId: number; byPharmacy: boolean }
  | { type: 'offer.sent'; requestId: number; riderIds: number[] }
  | { type: 'offer.closed'; requestId: number; riderIds: number[] }
  | { type: 'delivery.taken_back'; requestId: number; riderId: number; byRider: boolean }
  | { type: 'refund.changed'; refundId: number; step: string }
  | { type: 'pharmacy.status'; pharmacyId: number; status: string }
  | { type: 'rider.status'; riderId: number; status: string }
  | { type: 'complaint.changed'; complaintId: number; what: 'raised' | 'message' | 'answer' | 'resolved' | 'updated' }
  | { type: 'chat.sent'; messageId: number }
  | { type: 'announcement.sent'; announcementId: number }
  /** One device was signed out, or all of them, sometimes except the one in use. */
  | { type: 'session.closed'; userId: number; sessionId?: string; exceptSessionId?: string };

/** What a page should load again. */
export type LiveTopic = 'order' | 'inbox' | 'offers' | 'chat' | 'refunds' | 'complaints' | 'account' | 'notifications';

/** Messages from the server to a browser. They only say that something is new. The page then asks the API, which checks every right again. */
export interface LiveMessages {
  changed: { topic: LiveTopic; id?: string };
  notification: { id?: string; type: string; title: string; body: string; link: string | null };
  position: { requestId: string; latitude: number; longitude: number; recordedAt: string; etaMinutes?: number };
  chat_read: { requestId: string; channel: ChatChannel };
}
