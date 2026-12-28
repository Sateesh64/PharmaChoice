import type { Role } from '../types/auth.js';
import type { LiveMessages } from '../types/events.js';

/** Everyone who should hear one message. The server always decides this. A browser cannot ask to hear more. */
export interface LiveAudience {
  users?: number[];
  role?: Role;
}

export interface LiveGateway {
  /** Reaches open pages on every server. Never throws: pages also ask again by themselves, only less often. */
  send<Name extends keyof LiveMessages>(to: LiveAudience, name: Name, message: LiveMessages[Name]): Promise<void>;
  /** Closes the live connections of one device, or of all devices of a person except one. */
  disconnect(who: { userId: number; sessionId?: string | undefined; exceptSessionId?: string | undefined }): Promise<void>;
}
