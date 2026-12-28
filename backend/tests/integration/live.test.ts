import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import jwt from 'jsonwebtoken';
import { io, type Socket } from 'socket.io-client';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { startDispatcher } from '../../src/jobs/dispatcher.js';
import { createLiveServer } from '../../src/sockets/server.js';
import { startApi } from '../helpers/api.js';
import { customerTools } from '../helpers/customer.js';
import { ok, orderTools, type Customer, type Shop } from '../helpers/orders.js';

/** Two servers with real sockets, as in production behind a load balancer. */
let api: Awaited<ReturnType<typeof startApi>>;
let servers: { http: Server; url: string; sockets: ReturnType<typeof createLiveServer> }[] = [];
let asha: Customer;
let shop: Shop;
let orders: ReturnType<typeof orderTools>;
const open: Socket[] = [];

beforeAll(async () => {
  api = await startApi();
  const tools = await customerTools(api);
  orders = orderTools(api, tools);
  asha = await tools.newCustomer();
  shop = await orders.newShop();
  servers = await Promise.all(
    [1, 2].map(async () => {
      const http = createServer();
      const sockets = createLiveServer(http, api);
      await new Promise<void>((resolve) => http.listen(0, '127.0.0.1', resolve));
      await sockets.ready;
      return { http, sockets, url: `http://127.0.0.1:${(http.address() as AddressInfo).port}` };
    }),
  );
}, 60_000);
afterEach(() => {
  for (const socket of open.splice(0)) socket.disconnect();
});
afterAll(async () => {
  for (const { sockets } of servers) await sockets.stop();
  await api.stop();
});

/** Connects like a browser, and collects everything it hears. */
async function connect(token: unknown, server = 0, headers: Record<string, string> = {}) {
  const socket = io(servers[server]!.url, { auth: { token }, transports: ['websocket'], reconnection: false, forceNew: true, extraHeaders: headers });
  open.push(socket);
  const heard: [string, Record<string, unknown>][] = [];
  socket.onAny((name: string, message: Record<string, unknown>) => heard.push([name, message]));
  const refusal = await new Promise<string | undefined>((resolve) => {
    socket.on('connect', () => resolve(undefined));
    socket.on('connect_error', (error) => resolve(error.message));
  });
  return { socket, heard, refusal };
}
const signIn = async (user: { phone: string; email: string }) => (await api.signIn(user)).token;
const live = (index: number) => servers[index]!.sockets.live;

describe('connecting', () => {
  it('needs a valid access token of an open sign-in', async () => {
    const user = await api.addUser('customer');
    const { token, cookie } = await api.signIn(user);
    expect((await connect(undefined)).refusal).toBe('NOT_SIGNED_IN');
    expect((await connect({ $ne: null })).refusal).toBe('NOT_SIGNED_IN');
    expect((await connect(jwt.sign({ sid: 'x' }, 'another secret of thirty-two letters', { subject: 'x' }))).refusal).toBe('NOT_SIGNED_IN');
    expect((await connect(token)).refusal).toBeUndefined();
    ok(await api.withCookie('/auth/logout', cookie).set('Origin', 'http://localhost:5173'));
    expect((await connect(token)).refusal).toBe('NOT_SIGNED_IN');
    await api.db.query("UPDATE users SET status = 'suspended' WHERE id = ?", [shop.owner.id]);
    const suspended = await connect(await signIn(shop.owner).catch(() => undefined));
    expect(suspended.refusal).toBe('NOT_SIGNED_IN');
    await api.db.query("UPDATE users SET status = 'active' WHERE id = ?", [shop.owner.id]);
  });

  it('is refused from another website', async () => {
    const token = await signIn(asha.user);
    expect((await connect(token, 0, { Origin: 'https://evil.example' })).refusal).toBeTruthy();
    expect((await connect(token, 0, { Origin: 'http://localhost:5173' })).refusal).toBeUndefined();
  });

  it('ends when the browser tries to send something, such as a wish to join a room', async () => {
    const { socket } = await connect(await signIn(asha.user));
    socket.emit('join', 'role:admin');
    await vi.waitFor(() => expect(socket.connected).toBe(false));
  });

  it('ends when the sign-in is closed, on every server, and leaves other devices alone', async () => {
    const user = await api.addUser('customer');
    const [phone, laptop] = [await api.signIn(user), await api.signIn(user)];
    const [onPhone, onLaptop] = [await connect(phone.token, 0), await connect(laptop.token, 1)];
    const { sid } = jwt.decode(laptop.token) as { sid: string };
    await live(0).disconnect({ userId: user.id, sessionId: sid });
    await vi.waitFor(() => expect(onLaptop.socket.connected).toBe(false));
    expect(onPhone.socket.connected).toBe(true);
    await live(1).disconnect({ userId: user.id });
    await vi.waitFor(() => expect(onPhone.socket.connected).toBe(false));
  });
});

describe('listening', () => {
  it('brings a message to the named people and roles only, whichever server they are on', async () => {
    const [mine, shops] = [await connect(await signIn(asha.user), 0), await connect(await signIn(shop.owner), 1)];
    const boss = await connect(await signIn(await api.addUser('admin')), 1);
    await live(1).send({ users: [asha.user.id] }, 'changed', { topic: 'refunds' });
    await live(0).send({ role: 'admin' }, 'changed', { topic: 'account' });
    await vi.waitFor(() => {
      expect(mine.heard).toEqual([['changed', { topic: 'refunds' }]]);
      expect(boss.heard).toEqual([['changed', { topic: 'account' }]]);
    });
    expect(shops.heard).toEqual([]);
    await live(0).send({}, 'changed', { topic: 'account' }); // nobody named means nobody
    await live(0).send({ users: [asha.user.id] }, 'changed', { topic: 'chat' });
    await vi.waitFor(() => expect(mine.heard).toHaveLength(2));
    expect(shops.heard).toEqual([]);
  });

  it('hears about a new order within moments, without anybody asking', async () => {
    const dispatcher = startDispatcher({ db: api.db, push: api.push, email: api.email, live: live(0) });
    const [mine, shops] = [await connect(await signIn(asha.user), 0), await connect(await signIn(shop.owner), 1)];
    const stranger = await connect(await signIn(await api.addUser('customer')), 1);
    const id = await orders.requested(asha, shop);
    ok(await shop.send('post', `/pharmacy/requests/${id}/reserve`));
    await vi.waitFor(
      () => {
        expect(shops.heard).toContainEqual(['changed', { topic: 'inbox' }]);
        expect(shops.heard).toContainEqual(['notification', expect.objectContaining({ type: 'request.sent', link: `/pharmacy/requests/${id}` })]);
        expect(mine.heard).toContainEqual(['notification', expect.objectContaining({ type: 'order.pharmacy_reserved' })]);
      },
      { timeout: 3000 },
    );
    expect(stranger.heard).toEqual([]);
    await dispatcher.stop();
  });
});
