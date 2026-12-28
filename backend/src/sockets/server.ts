import type { Server as HttpServer } from 'node:http';
import type { Redis } from 'ioredis';
import { Server, type Socket } from 'socket.io';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { livePolicy } from '../config/notificationPolicy.js';
import { findUserInSession } from '../repositories/user.repository.js';
import type { Dependencies } from '../types/dependencies.js';
import { readAccessToken } from '../utils/tokens.js';
import type { LiveAudience, LiveGateway } from './interface.js';

interface Person {
  userId: number;
  sessionId: string;
  roles: string[];
  expiresAt: number;
}

type Letter =
  | { kind: 'message'; rooms: string[]; name: string; message: unknown }
  | { kind: 'disconnect'; userId: number; sessionId?: string | undefined; exceptSessionId?: string | undefined };

const CHANNEL = 'pharmachoice:live';
const userRoom = (id: number) => `user:${id}`;
const roleRoom = (role: string) => `role:${role}`;
const personOf = (socket: Socket) => socket.data as Person;

/**
 * The live connection to open pages. It is one-way: the server speaks and browsers listen, and every action still goes
 * through the REST API. Each browser proves who it is with its access token, and is then placed in the rooms of that
 * person and their role only. Redis passes each message to every server, because a person's pages can be on any of them.
 */
export function createLiveServer(httpServer: HttpServer, { db, redis }: Pick<Dependencies, 'db'> & { redis: Redis }) {
  const io = new Server(httpServer, {
    cors: { origin: env.CORS_ORIGINS },
    // Browsers do not apply CORS to web sockets, so the server checks the address of the website itself.
    allowRequest: (request, allow) => {
      const { origin } = request.headers;
      allow(null, origin === undefined || env.CORS_ORIGINS.includes(origin));
    },
    maxHttpBufferSize: livePolicy.maxMessageBytes,
    serveClient: false,
  });

  io.use(async (socket, next) => {
    try {
      const token: unknown = socket.handshake.auth.token;
      const claims = typeof token === 'string' ? readAccessToken(token) : undefined;
      const user = claims && (await findUserInSession(db, claims.userId, claims.sessionId));
      if (!claims || user?.status !== 'active') return next(new Error('NOT_SIGNED_IN'));
      if ((io.sockets.adapter.rooms.get(userRoom(user.id))?.size ?? 0) >= livePolicy.connectionsPerPerson) return next(new Error('TOO_MANY_CONNECTIONS'));
      Object.assign(socket.data, { userId: user.id, sessionId: claims.sessionId, roles: user.roles, expiresAt: claims.expiresAt } satisfies Person);
      return next();
    } catch (error) {
      logger.error({ err: error }, 'A live connection could not be checked');
      return next(new Error('SERVICE_UNAVAILABLE'));
    }
  });

  io.on('connection', async (socket) => {
    const { userId, roles, expiresAt } = personOf(socket);
    socket.onAny(() => socket.disconnect(true)); // there is nothing a browser may send
    // A token lasts a few minutes. The page connects again with a new one, which also proves that the sign-in is still open.
    const expiry = setTimeout(() => socket.disconnect(true), Math.max(expiresAt - Date.now(), 0));
    socket.on('disconnect', () => clearTimeout(expiry));
    await socket.join([userRoom(userId), ...roles.map(roleRoom)]);
  });

  /** Gives a letter to the pages that are connected to this server. */
  const deliver = (letter: Letter) => {
    if (letter.kind === 'message') {
      if (letter.rooms.length) io.local.to(letter.rooms).emit(letter.name, letter.message);
      return;
    }
    for (const id of io.sockets.adapter.rooms.get(userRoom(letter.userId)) ?? []) {
      const socket = io.sockets.sockets.get(id);
      if (!socket) continue;
      const { sessionId } = personOf(socket);
      if ((letter.sessionId ?? sessionId) === sessionId && letter.exceptSessionId !== sessionId) socket.disconnect(true);
    }
  };

  const listener = redis.duplicate({ maxRetriesPerRequest: null }); // waits for Redis instead of giving up
  listener.on('error', (error) => logger.warn({ reason: error.message }, 'Redis connection problem in live updates'));
  listener.on('message', (_channel, text) => deliver(JSON.parse(text) as Letter));
  const ready = listener.subscribe(CHANNEL).then(
    () => undefined,
    (error: unknown) => logger.warn({ err: error }, 'Live updates of other servers do not arrive'),
  );

  const post = async (letter: Letter) => {
    try {
      // The number of servers that heard it. None means that this server lost its own subscription.
      if ((await redis.publish(CHANNEL, JSON.stringify(letter))) > 0) return;
    } catch (error) {
      logger.warn({ err: error }, 'Redis could not pass on a live update');
    }
    deliver(letter);
  };

  const live: LiveGateway = {
    send: ({ users = [], role }: LiveAudience, name, message) => {
      const rooms = [...new Set(users)].map(userRoom).concat(role ? [roleRoom(role)] : []);
      return post({ kind: 'message', rooms, name, message });
    },
    disconnect: (who) => post({ kind: 'disconnect', ...who }),
  };
  return {
    live,
    /** Resolves when messages of other servers arrive too. */
    ready,
    /** Also closes the HTTP server. */
    stop: async () => {
      await io.close();
      listener.disconnect();
    },
  };
}
