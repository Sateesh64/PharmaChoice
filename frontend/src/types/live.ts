import type { Role } from './auth';

export type ChatChannel = 'customer_pharmacy' | 'customer_rider';

export interface Notification {
  id: string;
  type: string;
  title: string;
  body: string;
  link?: string;
  readAt?: string;
  createdAt: string;
}

export interface ChatMessage {
  id: string;
  isMine: boolean;
  senderRole: Role;
  body?: string;
  fileId?: string;
  readAt?: string;
  createdAt: string;
}
export interface ChatPage {
  /** Missing while nobody holds the order on the other side. */
  partner?: { name: string; role: Role };
  canWrite: boolean;
  unread: number;
  /** Oldest first. */
  messages: ChatMessage[];
}

export type Audience = 'customers' | 'pharmacies' | 'riders';
export interface Announcement {
  id: string;
  audience: Audience;
  title: string;
  body: string;
  recipients?: number;
  createdBy: string;
  createdAt: string;
}

/** The same messages as in the backend (types/events.ts). They only say that something is new. */
export type LiveTopic = 'order' | 'inbox' | 'offers' | 'chat' | 'refunds' | 'complaints' | 'account' | 'notifications';
export interface LiveMessages {
  changed: { topic: LiveTopic; id?: string };
  notification: { id?: string; type: string; title: string; body: string; link: string | null };
  position: { requestId: string; latitude: number; longitude: number; recordedAt: string; etaMinutes?: number };
  chat_read: { requestId: string; channel: ChatChannel };
}
