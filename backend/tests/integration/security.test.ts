import type { RowDataPacket } from 'mysql2/promise';
import request from 'supertest';
import { ulid } from 'ulid';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Role } from '../../src/types/auth.js';
import { startApi } from '../helpers/api.js';
import { operations, problemsOf, type Operation } from '../helpers/contract.js';
import { customerTools } from '../helpers/customer.js';
import { ok, orderTools } from '../helpers/orders.js';

let api: Awaited<ReturnType<typeof startApi>>;
/** Two people of each role. The first ones own everything below, and the second ones try to reach it. */
let owners: Record<Role, string>;
let strangers: Record<Role, string>;
let ids: Record<string, string>;
const roles: Role[] = ['customer', 'pharmacy', 'rider', 'admin'];
const nameOf = ({ method, path }: Operation) => `${method.toUpperCase()} ${path}`;
const isOpen = ({ access }: Operation) => ['public', 'cookie', 'signature'].includes(access);
const mayUse = ({ access }: Operation, role: Role) => access === 'any' || access.split(', ').includes(role);
/** What a list cannot do without: the search text and the address. */
const needed = ({ query }: Operation) => {
  const values: Record<string, string> = { q: 'par', addressId: ids.addressId! };
  return `?${query.filter(({ required }) => required).map(({ name }) => `${name}=${values[name]}`).join('&')}`;
};
const isWebhook = (operation: Operation) => operation.access === 'signature';

const fill = (path: string, values: Record<string, string> = {}) =>
  path.replaceAll(/\{(\w+)\}/g, (_, name: string) => encodeURIComponent(values[name] ?? ids[path.includes('/pharmacy/inventory/') && name === 'itemId' ? 'stockId' : name] ?? ulid()));
const send = ({ method, path }: Pick<Operation, 'method' | 'path'>, token?: string, body?: unknown) => {
  const call = request(api.app)[method](path.startsWith('/health') || path.startsWith('/webhooks') ? path : `/api/v1${path}`);
  if (token) void call.set('Authorization', `Bearer ${token}`);
  if (path.endsWith('/customer/requests') && method === 'post') void call.set('Idempotency-Key', crypto.randomUUID());
  return body === undefined ? call : call.send(body as object);
};

/** The content of every table, except what a refused request may write. */
async function fingerprint(): Promise<Record<string, unknown>> {
  const [tables] = await api.db.query<RowDataPacket[]>('SHOW TABLES');
  const names = tables.map((row) => Object.values(row)[0] as string).filter((name) => !['user_sessions', 'audit_logs', 'qr_scan_attempts'].includes(name));
  const [sums] = await api.db.query<RowDataPacket[]>(`CHECKSUM TABLE ${names.join(', ')}`);
  return Object.fromEntries(sums.map((row) => [row.Table as string, row.Checksum]));
}

beforeAll(async () => {
  api = await startApi();
  const tools = await customerTools(api);
  const orders = orderTools(api, tools);
  const signedIn = async (role: Role) => (await api.signIn(await api.addUser(role))).token;
  const tokenOf = async (email: string) => (await api.signIn({ email, phone: '' })).token;

  const asha = await tools.newCustomer();
  const shop = await orders.newShop();
  const rider = await orders.newRider();
  const finished = await orders.delivered(asha, shop, rider);
  const complaint = ok(await asha.send('post', '/complaints', { category: 'damaged', subject: 'Torn strip', message: 'One strip is torn', requestId: finished.id }));
  ok(await asha.send('post', `/customer/requests/${finished.id}/reviews`, { subject: 'pharmacy', rating: 4, comment: 'Quick' }));
  const refund = ok(await asha.send('post', `/customer/requests/${finished.id}/refund-requests`, { reason: 'Torn strip' }));
  const running = await orders.onTheWay(asha, shop, rider);
  ok(await asha.send('post', `/requests/${running.id}/messages/customer_rider`, { clientMessageId: 'first-message', body: 'Please ring twice' }));
  const waiting = await orders.requested(asha, shop);
  const file = await asha.upload('prescription');
  const facts = (await api.one(
    `SELECT q.public_id AS quotationId, v.public_id AS reservationId, p.public_id AS paymentId, u.id AS userRowId, u.public_id AS userId
       FROM medicine_requests r JOIN pharmacy_request_reservations v ON v.request_id = r.id JOIN pharmacy_quotations q ON q.reservation_id = v.id
       JOIN payments p ON p.request_id = r.id JOIN users u ON u.id = r.customer_id WHERE r.public_id = ?`,
    [running.id],
  ))!;
  ids = {
    requestId: running.id,
    quotationId: facts.quotationId as string,
    reservationId: facts.reservationId as string,
    paymentId: facts.paymentId as string,
    userId: facts.userId as string,
    itemId: '1',
    prescriptionId: ulid(),
    reviewId: '1',
    categoryId: '1',
    assignmentId: running.delivery,
    addressId: asha.addressId,
    complaintId: complaint.id as string,
    refundId: refund.id as string,
    fileId: file.id,
    sessionId: ok(await asha.get('/auth/sessions'))[0].id as string,
    stockId: ok(await shop.get('/pharmacy/inventory'))[0].id as string,
    medicineId: ok(await api.get('/medicines'))[0].id as string,
    pharmacyId: shop.publicId,
    riderId: rider.publicId,
    channel: 'customer_rider',
    report: 'orders',
    owner: 'pharmacy',
    documentId: ulid(),
    provider: 'mock',
    key: 'order.customer_cancel_until',
    waitingId: waiting,
  };
  // Fresh sign-ins, so that nothing depends on the ones used above.
  const riderEmail = (await api.one('SELECT u.email FROM riders d JOIN users u ON u.id = d.user_id WHERE d.id = ?', [rider.id]))!.email as string;
  owners = { customer: await tokenOf(asha.user.email), pharmacy: await tokenOf(shop.owner.email), rider: await tokenOf(riderEmail), admin: await signedIn('admin') };
  const other = { customer: await tools.newCustomer(), shop: await orders.newShop(), rider: await orders.newRider() };
  const otherRider = (await api.one('SELECT u.email FROM riders d JOIN users u ON u.id = d.user_id WHERE d.id = ?', [other.rider.id]))!.email as string;
  strangers = { customer: await tokenOf(other.customer.user.email), pharmacy: await tokenOf(other.shop.owner.email), rider: await tokenOf(otherRider), admin: await signedIn('admin') };
}, 120_000);
beforeEach(() => api.clearLimits());
afterAll(() => api.stop());

describe('every endpoint', () => {
  it('is written in the API document', () => {
    /** The ends of all paths that Express knows, such as "POST /:id/accept". */
    const known: string[] = [];
    const walk = (stack: { route?: { path: string; methods: Record<string, boolean> }; handle: { stack?: never[] } }[]) => {
      for (const { route, handle } of stack) {
        if (route) for (const method of Object.keys(route.methods)) known.push(`${method} ${route.path === '/' ? '' : route.path}`);
        else if (handle.stack) walk(handle.stack);
      }
    };
    walk((api.app as unknown as { router: { stack: never[] } }).router.stack);
    expect(known.length).toBeGreaterThan(operations.length - 1);
    const described = operations.map(({ method, path }) => ({ method, path: path.replaceAll(/\{\w+\}/g, ':x') }));
    const missing = known.filter((entry) => {
      const [method, end = ''] = entry.split(' ');
      return !described.some((operation) => operation.method === method && operation.path.endsWith(end.replaceAll(/:\w+/g, ':x')));
    });
    expect(missing).toEqual(['get /openapi.json']);
  });

  it('refuses people who are not signed in', async () => {
    const before = await fingerprint();
    const open: string[] = [];
    for (const operation of operations.filter((each) => !isOpen(each))) {
      const res = await send({ ...operation, path: fill(operation.path) }, undefined, operation.body);
      if (res.status !== 401) open.push(`${nameOf(operation)}: ${res.status}`);
    }
    expect(open).toEqual([]);
    expect(await fingerprint()).toEqual(before);
  });

  it('refuses every other role, also with the right IDs', async () => {
    const before = await fingerprint();
    const open: string[] = [];
    let tries = 0;
    for (const operation of operations.filter((each) => !isOpen(each))) {
      for (const role of roles.filter((each) => !mayUse(operation, each))) {
        const res = await send({ ...operation, path: fill(operation.path) }, strangers[role], operation.body);
        tries += 1;
        if (res.status !== 403 || res.body.error.code !== 'WRONG_ROLE') open.push(`${nameOf(operation)} as ${role}: ${res.status}`);
      }
    }
    expect(open).toEqual([]);
    expect(tries).toBeGreaterThan(400);
    expect(await fingerprint()).toEqual(before);
  }, 60_000);

  it('hides what belongs to somebody else with the same role', async () => {
    const before = await fingerprint();
    const open: string[] = [];
    // A pharmacy's page is public, a report covers only the own pharmacy, and medicines belong to everyone.
    const shared = ['/pharmacies/{pharmacyId}', '/pharmacy/reports/{report}'];
    const personal = operations.filter((each) => !isOpen(each) && each.path.includes('{') && !shared.includes(each.path) && each.access !== 'admin');
    for (const operation of personal) {
      for (const role of (['customer', 'pharmacy', 'rider'] as const).filter((each) => mayUse(operation, each))) {
        const res = await send({ ...operation, path: fill(operation.path) }, strangers[role], operation.body);
        // A code is checked before the order, so the answer says nothing about the order.
        if (![403, 404].includes(res.status) && res.body.error?.code !== 'QR_INVALID') open.push(`${nameOf(operation)} as ${role}: ${res.status} ${res.body.error?.code} ${JSON.stringify(res.body.error?.fields ?? '')}`);
      }
    }
    expect(personal.length).toBeGreaterThan(45);
    expect(open).toEqual([]);
    expect(await fingerprint()).toEqual(before);
  });

  it('answers as the document says, without a field that the document does not name', async () => {
    const wrong: string[] = [];
    let checked = 0;
    for (const operation of operations.filter(({ method }) => method === 'get')) {
      const callers = operation.access === 'any' ? roles : roles.filter((role) => isOpen(operation) || mayUse(operation, role));
      for (const role of callers) {
        const res = await send({ ...operation, path: fill(operation.path) + needed(operation) }, owners[role]);
        if (res.type !== 'application/json') continue;
        checked += 1;
        const problem = problemsOf(operation, res.status, res.body);
        if (problem) wrong.push(`${nameOf(operation)} as ${role}, ${res.status}: ${problem.slice(0, 400)}`);
        const secrets = JSON.stringify(res.body).match(/"[^"]*(password|hash|secret|encrypted|refresh)[^"]*":/gi)?.filter((key) => key !== '"hasPassword":');
        if (secrets?.length) wrong.push(`${nameOf(operation)} shows ${secrets.join()}`);
      }
    }
    expect(wrong).toEqual([]);
    expect(checked).toBeGreaterThan(80);
  }, 60_000);
});

describe('wrong input', () => {
  const nasty: unknown[] = [
    null, true, -1, 1e308, 0.1, '', ' ', "' OR '1'='1' -- ", '"; DROP TABLE users; --', '\\', '%', '\u0000', '\uD800', '💊'.repeat(3), '<script>alert(1)</script>',
    '../../etc/passwd', 'x'.repeat(20_000), [], [null], {}, { $gt: '' }, { toString: 1 },
  ];
  /** Ends the sign-in that the test needs. Both have their own tests. */
  const skipped = new Set(['DELETE /me', 'POST /auth/logout', 'DELETE /auth/sessions/{sessionId}', 'PUT /me/password']);

  it('in the body is refused or stored as text, and never breaks the API', async () => {
    const broken: string[] = [];
    let tries = 0;
    for (const operation of operations.filter((each) => each.body && !isWebhook(each) && !skipped.has(nameOf(each)))) {
      const role = isOpen(operation) ? undefined : roles.find((each) => mayUse(operation, each))!;
      const call = async (body: unknown) => {
        const res = await send({ ...operation, path: fill(operation.path) }, role && strangers[role], body);
        tries += 1;
        if (res.status >= 500) broken.push(`${nameOf(operation)} ${JSON.stringify(body).slice(0, 200)}: ${res.status}`);
        return res.status;
      };
      await api.clearLimits();
      for (const field of Object.keys(operation.body!)) for (const value of nasty) await call({ ...operation.body, [field]: value });
      const status = await call({ ...operation.body, isAdmin: true, role: 'admin', __proto__: { status: 'approved' } });
      if (status < 400) broken.push(`${nameOf(operation)} accepted unknown fields`);
      for (const value of [[], [operation.body]]) await call(value);
    }
    expect(broken).toEqual([]);
    expect(tries).toBeGreaterThan(3000);
  }, 180_000);

  it('in an address or a filter is refused, and finds nothing extra', async () => {
    const broken: string[] = [];
    const texts = nasty.filter((value): value is string => typeof value === 'string' && value !== '\uD800').map((value) => value.slice(0, 2000));
    for (const operation of operations.filter((each) => !isWebhook(each) && !skipped.has(nameOf(each)))) {
      const role = isOpen(operation) ? undefined : roles.find((each) => mayUse(operation, each))!;
      const names = [...operation.path.matchAll(/\{(\w+)\}/g)].map(([, name]) => name!);
      for (const text of texts) {
        for (const name of names) {
          const res = await send({ ...operation, path: fill(operation.path, { [name]: text || '-' }) }, role && strangers[role], operation.body);
          if (res.status < 400 || res.status >= 500) broken.push(`${nameOf(operation)} ${name}=${text.slice(0, 40)}: ${res.status}`);
        }
        for (const { name } of operation.query) {
          const res = await send({ ...operation, path: `${fill(operation.path)}?${name}=${encodeURIComponent(text)}&${name}[a]=1` }, role && strangers[role]);
          if (res.status >= 500) broken.push(`${nameOf(operation)} ?${name}=${text.slice(0, 40)}: ${res.status}`);
          const single = await send({ ...operation, path: `${fill(operation.path)}?${name}=${encodeURIComponent(text)}` }, role && strangers[role]);
          if (single.status >= 500) broken.push(`${nameOf(operation)} ?${name}=${text.slice(0, 40)}: ${single.status}`);
        }
      }
    }
    expect(broken).toEqual([]);
  }, 180_000);
});
