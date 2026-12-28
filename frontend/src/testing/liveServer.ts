import { act } from '@testing-library/react';
import type { LiveMessages } from '../types/live';

type Handler = (value?: unknown) => void;
type Authorize = (send: (data: { token?: string }) => void) => void;

/** The connection of the page, as the server sees it. */
class FakeSocket {
  active = false;
  connects = 0;
  token: string | undefined;
  isClosedByPage = false;
  readonly #handlers = new Map<string, Handler>();
  readonly #authorize: Authorize;

  constructor(authorize: Authorize) {
    this.#authorize = authorize;
  }
  on(name: string, handler: Handler) {
    this.#handlers.set(name, handler);
  }
  connect() {
    this.connects += 1;
    this.#authorize(({ token }) => {
      this.token = token;
    });
  }
  disconnect() {
    this.isClosedByPage = true;
  }
  removeAllListeners() {
    this.#handlers.clear();
  }
  tell(name: string, value?: unknown) {
    this.#handlers.get(name)?.(value);
  }
}

let newest: FakeSocket | undefined;
export const fakeIo = (_address: string, { auth }: { auth: Authorize }) => {
  newest = new FakeSocket(auth);
  return newest;
};
export const socket = () => {
  if (!newest) throw new Error('The page opened no connection');
  return newest;
};

/** What the server does. Each step waits for the changes on the page. */
const tell = (name: string, value?: unknown) => act(async () => socket().tell(name, value));
export const liveServer = {
  accept: () => tell('connect'),
  hangUp: () => tell('disconnect', 'io server disconnect'),
  send: <Name extends keyof LiveMessages>(name: Name, message: LiveMessages[Name]) => tell(name, message),
};
