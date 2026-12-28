import { io } from 'socket.io-client';
import type { LiveMessages } from '../types/live';
import { apiOrigin, getAccessToken, refreshSession, toApiError } from './apiClient';

export interface LiveListener {
  onMessage: <Name extends keyof LiveMessages>(name: Name, message: LiveMessages[Name]) => void;
  onStateChange: (isLive: boolean) => void;
  /** The sign-in was closed, on this device or by somebody else. */
  onSignedOut: () => void;
}

const RETRY_SECONDS = [1, 5, 15, 60];

/**
 * Opens the live connection for the person who is signed in. The page only listens, and the server decides what it
 * hears. The token of the moment is sent with every connection, because it lasts only a few minutes.
 */
export function openLiveConnection({ onMessage, onStateChange, onSignedOut }: LiveListener): () => void {
  let isClosed = false;
  let tries = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const socket = io(apiOrigin, { autoConnect: false, auth: (send) => send({ token: getAccessToken() }), reconnectionDelayMax: 30_000 });

  /** Gets a new token first. This also finds out whether the sign-in is still open. */
  const connectAgain = () => {
    clearTimeout(timer);
    const seconds = RETRY_SECONDS[Math.min(tries, RETRY_SECONDS.length - 1)]!;
    tries += 1;
    timer = setTimeout(() => {
      refreshSession().then(
        () => {
          if (!isClosed) socket.connect();
        },
        (error: unknown) => {
          if (isClosed) return;
          if (toApiError(error).code === 'SESSION_REVOKED') onSignedOut();
          else connectAgain();
        },
      );
    }, seconds * 1000);
  };

  socket.on('connect', () => {
    tries = 0;
    onStateChange(true);
  });
  socket.on('disconnect', (reason) => {
    onStateChange(false);
    if (reason === 'io server disconnect') connectAgain(); // the token ran out, or the sign-in was closed
  });
  // For a lost network Socket.IO tries again by itself. After a refusal by the server it does not.
  socket.on('connect_error', () => {
    if (!socket.active) connectAgain();
  });
  for (const name of ['changed', 'notification', 'position', 'chat_read'] as const) socket.on(name, (message) => onMessage(name, message));

  socket.connect();
  return () => {
    isClosed = true;
    clearTimeout(timer);
    socket.removeAllListeners();
    socket.disconnect();
  };
}
