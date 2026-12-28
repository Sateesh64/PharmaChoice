import request from 'supertest';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { startApi } from '../helpers/api.js';
import { customerTools, homeAddress, medicine } from '../helpers/customer.js';
import { code, ok, orderTools, type Call, type Customer, type Rider, type Shop } from '../helpers/orders.js';

// Different people who act on the same order at the same moment. The same person pressing twice, and many who ask for one
// order, are tested beside each module. Every race runs several times, because the winner changes.

let api: Awaited<ReturnType<typeof startApi>>;
let orders: ReturnType<typeof orderTools>;
let asha: Customer;
let shop: Shop;
let rider: Rider;
let admins: Call[];
const atShop = { latitude: 17.4255, longitude: 78.4505 };
const rounds = Array.from({ length: 5 }, (_, index) => index + 1);

beforeAll(async () => {
  api = await startApi();
  const tools = await customerTools(api);
  orders = orderTools(api, tools);
  asha = await tools.newCustomer();
  shop = await orders.newShop();
  rider = await orders.newRider();
  admins = [tools.as((await api.signIn(await api.addUser('admin'))).token), tools.as((await api.signIn(await api.addUser('admin'))).token)];
}, 60_000);
beforeEach(() => api.clearLimits());
afterAll(() => api.stop());

const settled = async () => {
  await api.delivered();
  await vi.waitFor(async () => expect((await api.one("SELECT COUNT(*) AS n FROM payment_webhook_events WHERE status = 'received'"))!.n).toBe(0), { interval: 10 });
};
const units = async () =>
  Number((await api.one('SELECT SUM(b.quantity) AS n FROM pharmacy_medicine_batches b JOIN pharmacy_medicines s ON s.id = b.pharmacy_medicine_id WHERE s.pharmacy_id = ?', [shop.id]))!.n);
const orderOf = async (id: string) => ok(await asha.get(`/customer/requests/${id}`));
const waitingForPayment = async () => {
  const { id, quotationId, total } = await orders.quoted(asha, shop);
  ok(await asha.send('post', `/customer/quotations/${quotationId}/accept`, { expectedTotal: total }));
  const { providerSession } = ok(await asha.send('post', `/customer/requests/${id}/payments`));
  return { id, total, pay: () => request(api.app).post(new URL(providerSession).pathname).type('form').send({ outcome: 'success' }) };
};
const cancel = (id: string) => asha.send('post', `/customer/requests/${id}/cancel`, { reason: 'Changed my mind' });

it.each(rounds)('gives the money back when a customer cancels while the payment arrives (%i)', async () => {
  const before = await units();
  const { id, total, pay } = await waitingForPayment();
  const [answer] = await Promise.all([cancel(id), pay()]);
  await settled();
  expect(answer.status).toBe(200); // before or after the payment, cancelling is allowed
  const order = await orderOf(id);
  expect(order.status).toBe('cancelled');
  expect(order.refunds).toMatchObject([{ amount: total }]);
  expect(await units()).toBe(before);
  expect((await api.one("SELECT COUNT(*) AS n FROM payment_settlements s JOIN medicine_requests r ON r.id = s.request_id WHERE r.public_id = ? AND s.status <> 'cancelled'", [id]))!.n).toBe(0);
});

it('never counts the stock below nothing when two people pay for the last strip', async () => {
  const jobs = [await waitingForPayment(), await waitingForPayment()];
  await api.db.query('UPDATE pharmacy_medicine_batches b JOIN pharmacy_medicines s ON s.id = b.pharmacy_medicine_id SET b.quantity = 0 WHERE s.pharmacy_id = ?', [shop.id]);
  const last = (await api.one(
    'SELECT b.id FROM pharmacy_medicine_batches b JOIN pharmacy_medicines s ON s.id = b.pharmacy_medicine_id JOIN medicines m ON m.id = s.medicine_id WHERE s.pharmacy_id = ? AND m.public_id = ? AND b.expires_on > NOW() LIMIT 1',
    [shop.id, medicine('1')],
  ))!.id as number;
  await api.db.query('UPDATE pharmacy_medicine_batches SET quantity = 1 WHERE id = ?', [last]);
  await Promise.all(jobs.map(({ pay }) => pay()));
  await settled();
  expect(await units()).toBe(0);
  for (const { id } of jobs) expect((await orderOf(id)).status).toBe('paid');
  await api.db.query('UPDATE pharmacy_medicine_batches SET quantity = 50 WHERE id = ?', [last]);
  for (const { id } of jobs) ok(await cancel(id));
});

it.each(rounds)('gives an order to a rider or cancels it, never both (%i)', async () => {
  ok(await rider.send('put', '/rider/availability', { online: true, ...atShop }));
  const { id } = await orders.paid(asha, shop);
  const offer = ok(await rider.get('/rider/offers')).find(({ status }: { status: string }) => status === 'offered').id as string;
  const [cancelled, accepted] = await Promise.all([cancel(id), rider.send('post', `/rider/offers/${offer}/accept`)]);
  expect([cancelled.status, accepted.status].toSorted()).toEqual([200, 409]);
  const order = await orderOf(id);
  expect(order.status).toBe(cancelled.status === 200 ? 'cancelled' : 'rider_assigned');
  expect(order.refunds ?? []).toHaveLength(cancelled.status === 200 ? 1 : 0);
  const live = await api.one("SELECT COUNT(*) AS n FROM rider_assignments a JOIN medicine_requests r ON r.id = a.request_id WHERE r.public_id = ? AND a.status = 'accepted'", [id]);
  expect(live!.n).toBe(cancelled.status === 200 ? 0 : 1);
  // Free the rider for the next round.
  if (accepted.status === 200) ok(await admins[0]!.send('post', `/admin/requests/${id}/cancel`, { reason: 'Test is over' }));
});

it.each(rounds)('takes one decision when two administrators decide about a refund (%i)', async () => {
  const { id } = await orders.delivered(asha, shop, rider);
  const refund = ok(await asha.send('post', `/customer/requests/${id}/refund-requests`, { reason: 'Damaged strip' }));
  const answers = await Promise.all((['approve', 'reject'] as const).map((decision, index) => admins[index]!.send('post', `/admin/refunds/${refund.id}/decision`, { decision, reason: 'Photo seen' })));
  expect(answers.map(({ status }) => status).toSorted()).toEqual([200, 409]);
  const winner = answers[0]!.status === 200 ? 'approved' : 'rejected';
  const saved = ok(await admins[0]!.get(`/admin/refunds?status=${winner}`)).find((each: { id: string }) => each.id === refund.id);
  expect(saved.steps.map(({ action }: { action: string }) => action)).toEqual(['requested', winner]);
});

it.each(rounds)('delivers or fails, never both, when the rider sends both (%i)', async () => {
  const job = await orders.onTheWay(asha, shop, rider);
  const { code: secret } = ok(await asha.get(`/customer/requests/${job.id}/delivery-code`));
  const step = (name: string, body: object) => rider.send('post', `/rider/deliveries/${job.delivery}/${name}`, body);
  const [delivered, failed] = await Promise.all([step('deliver', { code: secret, latitude: homeAddress.latitude, longitude: homeAddress.longitude }), step('fail', { reason: 'Nobody opened' })]);
  const results = [delivered, failed].map(code);
  expect(results.filter(([status]) => status === 200), JSON.stringify(results)).toHaveLength(1);
  expect((await orderOf(job.id)).status).toBe(delivered.status === 200 ? 'delivered' : 'delivery_failed');
  if (failed.status === 200) ok(await shop.send('post', `/pharmacy/orders/${job.id}/returned`));
  const pay = await api.one("SELECT COUNT(*) AS n FROM payment_settlements s JOIN medicine_requests r ON r.id = s.request_id WHERE r.public_id = ? AND s.kind = 'rider_delivery'", [job.id]);
  expect(pay!.n).toBe(1);
});
