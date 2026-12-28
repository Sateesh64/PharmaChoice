import type { RowDataPacket } from 'mysql2/promise';
import request, { type Response } from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Outcome } from '../../src/services/integrations/payment/simulator.js';
import { check, followUp } from '../../src/services/payment.service.js';
import { sendDueRefunds } from '../../src/services/refund.service.js';
import { settleEverything } from '../../src/services/reservation.service.js';
import { releaseDue, startComplaintWindow } from '../../src/services/settlement.service.js';
import { withTransaction } from '../../src/utils/transaction.js';
import { startApi } from '../helpers/api.js';
import { customerTools, medicine } from '../helpers/customer.js';

type Api = Awaited<ReturnType<typeof startApi>>;
type Tools = Awaited<ReturnType<typeof customerTools>>;
type Call = ReturnType<Tools['as']>;

let api: Api;
let tools: Tools;
let asha: Awaited<ReturnType<Tools['newCustomer']>>;
let shop: Awaited<ReturnType<Tools['addPharmacy']>> & Call;
let admin: Call;
let secondAdmin: Call;

const code = (res: Response) => [res.status, res.body.error?.code];
const inDays = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

beforeAll(async () => {
  api = await startApi();
  tools = await customerTools(api);
  asha = await tools.newCustomer();
  const pharmacy = await tools.addPharmacy();
  shop = { ...pharmacy, ...tools.as((await api.signIn(pharmacy.owner)).token) };
  admin = tools.as((await api.signIn(await api.addUser('admin'))).token);
  secondAdmin = tools.as((await api.signIn(await api.addUser('admin'))).token);
}, 60_000);
beforeEach(async () => {
  await api.clearLimits();
  Object.assign(api.control, { failSms: false, loseWebhooks: false });
});
afterAll(() => api.stop());

/** An accepted quotation: 2 strips at 45.00 with 10.00 off, plus delivery and fees. */
async function accepted() {
  const items = [{ medicineId: medicine('1'), medicineName: 'Demofen', quantity: 2 }];
  const asked = await asha.order({ selectionMode: 'selected', pharmacyId: shop.publicId, addressId: asha.addressId, items });
  const id = asked.body.data.id as string;
  const reservationId = (await shop.send('post', `/pharmacy/requests/${id}/reserve`)).body.data.id as string;
  const line = { lineType: 'requested', requestItemId: '1', quantity: 2, mrp: '50', unitPrice: '45', taxPercent: 5 };
  const draft = await shop.send('post', `/pharmacy/reservations/${reservationId}/quotations`, { items: [line], discount: '10' });
  const quotationId = draft.body.data.id as string;
  await shop.send('post', `/pharmacy/quotations/${quotationId}/submit`);
  const total = draft.body.data.grandTotal as string;
  const answer = await asha.send('post', `/customer/quotations/${quotationId}/accept`, { expectedTotal: total });
  expect(answer.status, JSON.stringify(answer.body)).toBe(200);
  return { id, total, reservationId };
}
const start = async (id: string) => {
  const res = await asha.send('post', `/customer/requests/${id}/payments`);
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body.data as { paymentId: string; providerSession: string; amount: string };
};
/** Waits until every saved message is processed. */
const settled = () =>
  vi.waitFor(async () => expect((await api.one("SELECT COUNT(*) AS n FROM payment_webhook_events WHERE status = 'received'"))!.n).toBe(0), { interval: 10 });
/** Presses a button on the simulated payment page. */
async function press(session: string, outcome: Outcome) {
  const res = await request(api.app).post(new URL(session).pathname).type('form').send({ outcome });
  await api.delivered();
  await settled();
  return res;
}
async function paid() {
  const order = await accepted();
  const checkout = await start(order.id);
  await press(checkout.providerSession, 'success');
  return { ...order, ...checkout };
}
const orderOf = async (id: string) => (await asha.get(`/customer/requests/${id}`)).body.data;
const paymentOf = async (id: string) => (await asha.get(`/customer/payments/${id}`)).body.data;
const refundsOf = async (id: string) => ((await orderOf(id)).refunds ?? []) as { id: string; amount: string; status: string }[];
const stock = async () =>
  Number((await api.one('SELECT SUM(b.quantity) AS n FROM pharmacy_medicine_batches b JOIN pharmacy_medicines s ON s.id = b.pharmacy_medicine_id JOIN medicines m ON m.id = s.medicine_id WHERE s.pharmacy_id = ? AND m.public_id = ?', [shop.id, medicine('1')]))!.n);
const salesOf = async (id: string) =>
  (await api.db.query<RowDataPacket[]>(
    'SELECT s.kind, s.status, s.gross_amount AS gross, s.commission, s.commission_tax AS tax, s.net_amount AS net, s.public_id AS publicId FROM payment_settlements s JOIN medicine_requests r ON r.id = s.request_id WHERE r.public_id = ? ORDER BY s.id',
    [id],
  ))[0];
/** The message a gateway would send, signed or not. */
const webhook = (delivery: { body: string; headers: Record<string, string> }) =>
  request(api.app).post('/webhooks/payments/mock').set(delivery.headers).send(delivery.body);
/** Catches the next message instead of delivering it. */
async function capture(session: string, outcome: Outcome) {
  const { createSimulator } = await import('../../src/services/integrations/payment/simulator.js');
  let caught: { body: string; headers: Record<string, string> } | undefined;
  const simulator = createSimulator(api.redis, async (delivery) => void (caught = delivery));
  await simulator.pay(session.split('/').at(-1)!, outcome);
  return caught!;
}

describe('paying', () => {
  it('opens one payment for the accepted total, and shows a page that says it is a test', async () => {
    const { id, total } = await accepted();
    expect(total).toBe('133.10'); // 90 - 10 + 40 + 5 + 18% of 45
    const [one, two] = await Promise.all([start(id), start(id)]);
    expect(two.paymentId).toBe(one.paymentId);
    expect(one).toMatchObject({ provider: 'mock', isTest: true, amount: total });
    const page = await request(api.app).get(new URL(one.providerSession).pathname);
    expect(page.text).toMatch(/TEST MODE: no real money moves[\s\S]*₹133\.10/);
    expect(await orderOf(id)).toMatchObject({ status: 'payment_pending', payment: { status: 'created', isTest: true } });
  });

  it('marks the order paid after a signed message, and records stock and the share of the pharmacy', async () => {
    const before = await stock();
    const { id, total, paymentId } = await paid();
    expect(await paymentOf(paymentId)).toMatchObject({ status: 'captured', amount: total, attempts: [{ status: 'succeeded', amount: total }] });
    const order = await orderOf(id);
    expect(order).toMatchObject({ status: 'paid', canCancel: true, canRequestRefund: false });
    expect(order.answerBefore).toBeUndefined();
    expect(order.timeline.at(-1)).toMatchObject({ status: 'paid' });
    expect(await stock()).toBe(before - 2);
    expect(await salesOf(id)).toMatchObject([{ kind: 'pharmacy_sale', status: 'on_hold', gross: '80.00', commission: '8.00', tax: '1.44', net: '70.56' }]);
    const inbox = await shop.get('/pharmacy/requests?tab=paid');
    expect(inbox.body.data[0]).toMatchObject({ id, preparationStatus: 'not_started' });
    expect(api.inbox.slice(-2).map(({ code: text }) => text)).toEqual(['payment_received', 'order_paid']);
    expect(code(await asha.send('post', `/customer/requests/${id}/payments`))).toEqual([409, 'ALREADY_PAID']);
    expect((await asha.get('/customer/payments')).body.data[0].id).toBe(paymentId);
  });

  it('keeps the order open after a failed or pending try, so the customer can try again', async () => {
    const { id } = await accepted();
    const { paymentId, providerSession } = await start(id);
    const back = await press(providerSession, 'failure');
    expect(back.headers.location).toBe(`http://localhost:5173/customer/payments/${paymentId}`);
    expect(await paymentOf(paymentId)).toMatchObject({ status: 'pending', failureReason: 'The simulated bank declined the payment' });
    expect((await orderOf(id)).status).toBe('payment_pending');
    expect((await start(id)).paymentId).toBe(paymentId);
    await press(providerSession, 'pending');
    expect((await paymentOf(paymentId)).failureReason).toBeUndefined();
    await press(providerSession, 'success');
    expect((await paymentOf(paymentId)).attempts.map(({ status }: { status: string }) => status)).toEqual(['failed', 'pending', 'succeeded']);
    expect((await orderOf(id)).status).toBe('paid');
  });

  it('asks the gateway itself when no message arrives', async () => {
    const { id } = await accepted();
    const { paymentId, providerSession } = await start(id);
    await press(providerSession, 'silent');
    expect((await orderOf(id)).status).toBe('payment_pending');
    await followUp(api);
    expect((await orderOf(id)).status).toBe('payment_pending'); // not due yet
    await api.db.query('UPDATE payments SET next_check_at = NOW(3) WHERE public_id = ?', [paymentId]);
    await followUp(api);
    expect((await orderOf(id)).status).toBe('paid');

    const other = await accepted();
    const checkout = await start(other.id);
    await press(checkout.providerSession, 'silent');
    expect((await asha.send('post', `/customer/payments/${checkout.paymentId}/check`)).body.data.status).toBe('captured');
  });

  it('refuses to open a payment too early, too late, or for someone else', async () => {
    const { id, reservationId } = await accepted();
    const ravi = await tools.newCustomer();
    expect(code(await ravi.send('post', `/customer/requests/${id}/payments`))).toEqual([404, 'NOT_FOUND']);
    const { paymentId } = await start(id);
    expect(code(await ravi.get(`/customer/payments/${paymentId}`))).toEqual([404, 'NOT_FOUND']);
    expect(code(await ravi.send('post', `/customer/payments/${paymentId}/check`))).toEqual([404, 'NOT_FOUND']);
    expect(code(await shop.get('/customer/payments'))).toEqual([403, 'WRONG_ROLE']);
    await api.db.query('UPDATE payments SET expires_at = NOW(3) - INTERVAL 1 SECOND WHERE public_id = ?', [paymentId]);
    expect(code(await asha.send('post', `/customer/requests/${id}/payments`))).toEqual([410, 'PAYMENT_WINDOW_CLOSED']);
    await api.db.query('UPDATE pharmacy_request_reservations SET expires_at = NOW(3) - INTERVAL 1 SECOND WHERE public_id = ?', [reservationId]);
    expect(code(await asha.send('post', `/customer/requests/${id}/payments`))).toEqual([409, 'WRONG_STATUS']);
    expect(await orderOf(id)).toMatchObject({ status: 'pharmacy_declined', payment: { status: 'expired' } });
  });

  it('says so when the gateway does not answer, and works again afterwards', async () => {
    const { id } = await accepted();
    const { GatewayError } = await import('../../src/services/integrations/payment/interface.js');
    const broken = vi.spyOn(api.payments, 'createOrder').mockRejectedValueOnce(new GatewayError('down'));
    expect(code(await asha.send('post', `/customer/requests/${id}/payments`))).toEqual([502, 'GATEWAY_UNAVAILABLE']);
    broken.mockRestore();
    await start(id);
  });
});

describe('messages from the gateway', () => {
  it('refuses a wrong signature, a changed body and an unknown gateway', async () => {
    const { id } = await accepted();
    const { providerSession } = await start(id);
    const delivery = await capture(providerSession, 'success');
    const wrong = { ...delivery, headers: { ...delivery.headers, 'x-webhook-signature': 'AAAA' } };
    expect(code(await webhook(wrong))).toEqual([401, 'INVALID_SIGNATURE']);
    expect(code(await webhook({ ...delivery, body: delivery.body.replace('133.10', '1.00') }))).toEqual([401, 'INVALID_SIGNATURE']);
    expect(code(await webhook({ body: delivery.body, headers: { 'content-type': 'application/json' } }))).toEqual([401, 'INVALID_SIGNATURE']);
    expect((await request(api.app).post('/webhooks/payments/cashfree').set(delivery.headers).send(delivery.body)).status).toBe(404);
    expect((await orderOf(id)).status).toBe('payment_pending');
  });

  it('handles the same message once, however often and however fast it arrives', async () => {
    const before = await stock();
    const { id } = await accepted();
    const { paymentId, providerSession } = await start(id);
    const delivery = await capture(providerSession, 'success');
    const answers = await Promise.all(Array.from({ length: 10 }, () => webhook(delivery)));
    expect(answers.every(({ status }) => status === 200)).toBe(true);
    await settled();
    // The background worker and the customer ask at the same time as well.
    await Promise.all([check(api, paymentId), check(api, paymentId), webhook(delivery)]);
    await settled();
    expect((await orderOf(id)).timeline.filter(({ status }: { status: string }) => status === 'paid')).toHaveLength(1);
    expect((await paymentOf(paymentId)).attempts).toHaveLength(1);
    expect(await salesOf(id)).toHaveLength(1);
    expect(await stock()).toBe(before - 2);
    expect(await refundsOf(id)).toEqual([]);
  });

  it('does not accept another amount, and never takes a success back', async () => {
    const { id } = await accepted();
    const { paymentId, providerSession } = await start(id);
    const key = `simulator:order:${paymentId}`;
    const saved = JSON.parse((await api.redis.get(key))!);
    await api.redis.set(key, JSON.stringify({ ...saved, amount: '1.00' }));
    await press(providerSession, 'success');
    expect((await orderOf(id)).status).toBe('payment_pending');
    expect(await api.one("SELECT error FROM payment_webhook_events WHERE status = 'failed'")).toMatchObject({ error: expect.stringMatching(/Received INR 1\.00 instead of INR 133\.10/) });

    const order = await accepted();
    const checkout = await start(order.id);
    const late = await capture(checkout.providerSession, 'failure');
    await press(checkout.providerSession, 'success');
    await webhook(late);
    await settled();
    expect((await paymentOf(checkout.paymentId)).status).toBe('captured');
  });

  it('keeps a message that could not be processed, and finishes it later', async () => {
    const { id } = await accepted();
    const { providerSession } = await start(id);
    const delivery = await capture(providerSession, 'success');
    await api.db.query("UPDATE platform_settings SET setting_value = '\"wrong\"' WHERE setting_key = 'settlement.hold_hours'");
    expect((await webhook(delivery)).status).toBe(200);
    await vi.waitFor(async () => expect((await api.one("SELECT error FROM payment_webhook_events WHERE status = 'received'"))?.error).toMatch(/settings/));
    expect((await orderOf(id)).status).toBe('payment_pending');
    await api.db.query("UPDATE platform_settings SET setting_value = '24' WHERE setting_key = 'settlement.hold_hours'");
    await followUp(api);
    expect((await orderOf(id)).status).toBe('paid');
  });
});

describe('time limits and late money', () => {
  it('closes an unpaid order at the gateway and here when the time is over', async () => {
    const { id } = await accepted();
    const { paymentId, providerSession } = await start(id);
    await press(providerSession, 'failure');
    await api.db.query('UPDATE payments SET expires_at = NOW(3) - INTERVAL 1 SECOND, next_check_at = NOW(3) WHERE public_id = ?', [paymentId]);
    await followUp(api);
    expect(await orderOf(id)).toMatchObject({ status: 'pharmacy_declined', statusNote: 'The time to pay ran out', payment: { status: 'failed' } });
    await press(providerSession, 'success'); // the page is closed
    expect((await paymentOf(paymentId)).attempts).toHaveLength(1);
  });

  it('sends money back by itself when it arrives after the order was closed', async () => {
    const { id, total } = await accepted();
    const { paymentId, providerSession } = await start(id);
    const delivery = await capture(providerSession, 'success');
    await asha.send('post', `/customer/requests/${id}/cancel`, { reason: 'Changed my mind' });
    await webhook(delivery);
    await settled();
    expect(await orderOf(id)).toMatchObject({ status: 'cancelled', payment: { id: paymentId, status: 'captured_unused' }, refunds: [{ amount: total, status: 'approved' }] });
    expect(await salesOf(id)).toEqual([]);
    await sendDueRefunds(api);
    await settled();
    expect((await refundsOf(id))[0]!.status).toBe('succeeded');
  });

  it('waits a little longer than the payment page for a message that is on its way', async () => {
    const { id } = await accepted();
    const { paymentId, providerSession } = await start(id);
    const delivery = await capture(providerSession, 'success');
    await api.db.query('UPDATE payments SET expires_at = NOW(3) - INTERVAL 1 SECOND WHERE public_id = ?', [paymentId]);
    await settleEverything(api);
    await webhook(delivery);
    await settled();
    expect((await orderOf(id)).status).toBe('paid');
  });
});

describe('cancelling a paid order', () => {
  it('gives the customer everything back, returns the stock and owes the pharmacy nothing', async () => {
    const before = await stock();
    const { id, total } = await paid();
    expect(await stock()).toBe(before - 2);
    const res = await asha.send('post', `/customer/requests/${id}/cancel`, { reason: 'Ordered twice' });
    expect(res.body.data).toMatchObject({ status: 'cancelled', canCancel: false, refunds: [{ amount: total, status: 'approved' }] });
    expect(await stock()).toBe(before);
    expect(await salesOf(id)).toMatchObject([{ status: 'cancelled' }]);
    await Promise.all([sendDueRefunds(api), sendDueRefunds(api)]);
    await settled();
    await sendDueRefunds(api);
    const refunds = await refundsOf(id);
    expect(refunds).toMatchObject([{ status: 'succeeded', amount: total }]);
    const kept = await shop.get(`/pharmacy/requests/${id}`);
    expect(kept.body.data).toMatchObject({ tab: 'closed', closedReason: 'Ordered twice' });
    expect(kept.body.data.customerName).toBeUndefined();
    expect((await asha.get('/customer/refunds')).body.data[0].id).toBe(refunds[0]!.id);
  });

  it('refunds in full when the pharmacy cannot supply, and when an administrator stops the order', async () => {
    const one = await paid();
    const stopped = await shop.send('post', `/pharmacy/orders/${one.id}/cannot-fulfil`, { reason: 'Damaged in the shop' });
    expect(stopped.body.data.tab).toBe('closed');
    expect(await orderOf(one.id)).toMatchObject({
      status: 'cancelled',
      cancellationReason: 'The pharmacy cannot supply this order: Damaged in the shop',
      refunds: [{ amount: one.total }],
    });
    expect(code(await shop.send('post', `/pharmacy/orders/${one.id}/cannot-fulfil`, { reason: 'Again' }))).toEqual([409, 'WRONG_STATUS']);

    const two = await paid();
    const res = await admin.send('post', `/admin/requests/${two.id}/cancel`, { reason: 'Complaint' });
    expect(res.body.data).toMatchObject({ status: 'cancelled' });
    await admin.send('post', `/admin/requests/${two.id}/cancel`, { reason: 'Pressed twice' });
    expect(await refundsOf(two.id)).toMatchObject([{ amount: two.total }]);
    expect((await asha.send('post', `/admin/requests/${two.id}/cancel`, { reason: 'x' })).status).toBe(403);
  });

  it('shows a refund the gateway refused, and lets it be raised again', async () => {
    const { id, paymentId } = await paid();
    await asha.send('post', `/customer/requests/${id}/cancel`, { reason: 'Changed my mind' });
    const key = `simulator:order:${paymentId}`;
    const saved = await api.redis.get(key);
    await api.redis.set(key, JSON.stringify({ ...JSON.parse(saved!), payments: [] }));
    await sendDueRefunds(api);
    await api.redis.set(key, saved!);
    const failed = await admin.get('/admin/refunds?status=failed');
    expect(failed.body.data[0]).toMatchObject({ paymentId, status: 'failed', failureReason: 'This order was not paid', raisedBySystem: true });
    const { medicineAmount, serviceAmount } = failed.body.data[0];
    const again = await admin.send('post', '/admin/refunds', { paymentId, medicineAmount, serviceAmount, borneBy: 'platform', reason: 'Second try' });
    expect(again.status, JSON.stringify(again.body)).toBe(201);
  });
});

describe('preparing a paid order', () => {
  const line = (changes: object = {}) => ({ quotationItemId: '1', batchNumber: 'demo-1', expiresOn: '', quantity: 2, ...changes });

  it('goes from packing to a bill with real batches, and then to ready', async () => {
    const { id } = await paid();
    const post = (step: string, body: object = {}) => shop.send('post', `/pharmacy/orders/${id}/${step}`, body);
    expect(code(await post('ready'))).toEqual([409, 'BILL_MISSING']);
    const started = await post('prepare');
    const { order } = started.body.data;
    expect(order).toMatchObject({ preparationStatus: 'preparing', isTest: true, lines: [{ id: '1', quantity: 2, batches: [{ batchNumber: 'DEMO-1', quantity: 2 }] }] });
    const expiresOn = order.lines[0].batches[0].expiresOn as string;

    for (const lines of [
      [line({ expiresOn, quantity: 1 })],
      [line({ expiresOn, quantity: 1 }), line({ expiresOn, quantity: 1 })],
      [line({ expiresOn: '2020-01-01' })],
      [line({ expiresOn: inDays(30) })],
      [line({ expiresOn }), line({ expiresOn, quotationItemId: '2' })],
    ]) {
      expect(code(await post('bill', { lines }))).toEqual([422, 'BATCHES_WRONG']);
    }
    const before = await stock();
    const bill = await post('bill', { lines: [line({ expiresOn, quantity: 1 }), line({ expiresOn: inDays(90), batchNumber: 'NEW-7', quantity: 1 })] });
    expect(bill.status, JSON.stringify(bill.body)).toBe(201);
    expect(bill.body.data).toMatchObject({ netTotal: '80.00', billNumber: expect.stringMatching(/^\d{4}-\d{5}$/), fileId: expect.any(String) });
    expect(await stock()).toBe(before + 1); // only one unit came from the listed batch
    expect(code(await post('bill', { lines: [line({ expiresOn })] }))).toEqual([409, 'BILL_EXISTS']);
    expect((await post('ready')).body.data.order.preparationStatus).toBe('ready');

    const link = await asha.get(`/customer/requests/${id}/bill`);
    const file = await request(api.app).get(new URL(link.body.data.url).pathname).buffer(true).parse((res, done) => {
      const parts: Buffer[] = [];
      res.on('data', (part: Buffer) => parts.push(part));
      res.on('end', () => done(null, Buffer.concat(parts)));
    });
    expect(file.headers['content-type']).toBe('application/pdf');
    expect((file.body as Buffer).subarray(0, 5).toString()).toBe('%PDF-');
    expect((await shop.get(`/pharmacy/orders/${id}/bill`)).status).toBe(200);
    const ravi = await tools.newCustomer();
    expect((await ravi.get(`/customer/requests/${id}/bill`)).status).toBe(404);
    expect((await ravi.get(`/files/${bill.body.data.fileId}/link`)).status).toBe(404);
    expect((await admin.get(`/files/${bill.body.data.fileId}/link`)).status).toBe(200);

    const next = await paid();
    await shop.send('post', `/pharmacy/orders/${next.id}/prepare`);
    const second = await shop.send('post', `/pharmacy/orders/${next.id}/bill`, { lines: [line({ expiresOn })] });
    const number = (res: Response) => Number(res.body.data.billNumber.split('-')[1]);
    expect(number(second)).toBe(number(bill) + 1);
  });

  it('is only for the pharmacy that holds the paid order', async () => {
    const { id } = await accepted();
    expect(code(await shop.send('post', `/pharmacy/orders/${id}/prepare`))).toEqual([409, 'WRONG_STATUS']);
    const other = await tools.addPharmacy();
    const call = tools.as((await api.signIn(other.owner)).token);
    expect(code(await call.send('post', `/pharmacy/orders/${id}/prepare`))).toEqual([404, 'NOT_FOUND']);
  });
});

describe('refunds after delivery and payouts', () => {
  /** Phase 8 will deliver orders. Until then the test does it directly. */
  async function delivered() {
    const order = await paid();
    const { id } = (await api.one('SELECT id FROM medicine_requests WHERE public_id = ?', [order.id]))!;
    await api.db.query("UPDATE medicine_requests SET status = 'delivered', delivered_at = NOW(3) WHERE id = ?", [id]);
    await withTransaction(api.db, (tx) => startComplaintWindow(tx, id));
    return order;
  }
  const holdIsOver = () => api.db.query("UPDATE payment_settlements SET eligible_at = NOW(3) WHERE status = 'on_hold' AND eligible_at IS NOT NULL");
  const finishRefunds = async () => {
    await sendDueRefunds(api);
    await settled();
  };
  const pay = (call: Call, settlementIds: string[], expectedTotal: string, bankReference: string) =>
    call.send('post', '/admin/settlements/mark-paid', { settlementIds, expectedTotal, bankReference, paidOn: inDays(-1) });

  it('needs an administrator for a customer, and two for an administrator', async () => {
    const early = await paid();
    expect(code(await asha.send('post', `/customer/requests/${early.id}/refund-requests`, { reason: 'Broken' }))).toEqual([409, 'WRONG_STATUS']);

    const { id, paymentId } = await delivered();
    expect((await orderOf(id)).canRequestRefund).toBe(true);
    const asked = await asha.send('post', `/customer/requests/${id}/refund-requests`, { reason: 'One strip was damaged' });
    expect(asked.body.data).toMatchObject({ status: 'requested', amount: '80.00' });
    expect(code(await asha.send('post', `/customer/requests/${id}/refund-requests`, { reason: 'Again' }))).toEqual([409, 'REFUND_IN_PROGRESS']);
    const decide = (call: Call, refundId: string, decision = 'approve') => call.send('post', `/admin/refunds/${refundId}/decision`, { decision, reason: 'Photo seen' });
    expect((await decide(admin, asked.body.data.id, 'reject')).body.data.status).toBe('rejected');
    expect(code(await decide(secondAdmin, asked.body.data.id))).toEqual([409, 'WRONG_STATUS']);

    const raise = (medicineAmount: string, serviceAmount = '0.00') =>
      admin.send('post', '/admin/refunds', { paymentId, medicineAmount, serviceAmount, borneBy: 'pharmacy', reason: 'One strip damaged' });
    expect(code(await raise('80.01'))).toEqual([422, 'REFUND_TOO_LARGE']);
    expect(code(await raise('0.00'))).toEqual([422, 'NOTHING_TO_REFUND']);
    const raised = (await raise('40.00')).body.data;
    expect(code(await raise('40.01'))).toEqual([422, 'REFUND_TOO_LARGE']);
    expect(code(await decide(admin, raised.id))).toEqual([422, 'SECOND_PERSON_NEEDED']);
    expect((await decide(secondAdmin, raised.id)).body.data.status).toBe('approved');

    await holdIsOver();
    await releaseDue(api);
    expect((await salesOf(id))[0]).toMatchObject({ status: 'on_hold' }); // the open refund may still change it
    await finishRefunds();
    expect(await salesOf(id)).toMatchObject([
      { status: 'cancelled', net: '70.56' },
      { status: 'on_hold', gross: '40.00', commission: '4.00', tax: '0.72', net: '35.28' },
    ]);
    const steps = (await admin.get('/admin/refunds?status=succeeded')).body.data.find((refund: { id: string }) => refund.id === raised.id).steps;
    expect(steps.map(({ action }: { action: string }) => action)).toEqual(['requested', 'approved', 'processing', 'succeeded']);
    expect(steps[1].by).toBe('Test admin');
  });

  it('keeps bank numbers encrypted, and pays only an approved account', async () => {
    await api.db.query("UPDATE payment_settlements SET status = 'cancelled' WHERE status IN ('on_hold', 'eligible')");
    const order = await delivered();
    await holdIsOver();
    await releaseDue(api);
    const [sale] = await salesOf(order.id);
    expect(sale).toMatchObject({ status: 'eligible', net: '70.56' });
    expect(code(await pay(admin, [sale!.publicId], '70.56', 'UTR0000001'))).toEqual([409, 'NO_PAYOUT_ACCOUNT']);

    const account = { accountHolder: 'Near Chemists', accountNumber: '123456789012', ifsc: 'hdfc0001234' };
    expect(code(await shop.send('put', '/pharmacy/payout-account', { ...account, ifsc: 'HDFC' }))).toEqual([400, 'VALIDATION_FAILED']);
    const saved = await shop.send('put', '/pharmacy/payout-account', account);
    expect(saved.body.data).toMatchObject([{ accountLast4: '9012', ifsc: 'HDFC0001234', status: 'pending' }]);
    expect(JSON.stringify(saved.body)).not.toContain('123456789012');
    const row = (await api.one('SELECT account_encrypted FROM payout_accounts'))!;
    expect((row.account_encrypted as Buffer).toString('latin1')).not.toContain('123456789012');
    const path = `/admin/pharmacies/${shop.publicId}/payout-accounts`;
    expect((await admin.get(path)).body.data[0].accountNumber).toBe('123456789012');
    expect((await shop.get(path)).status).toBe(403);
    expect(code(await admin.send('post', `${path}/decision`, { decision: 'approve', accountLast4: '0000' }))).toEqual([409, 'WRONG_STATUS']);
    expect((await admin.send('post', `${path}/decision`, { decision: 'approve', accountLast4: '9012' })).body.data[0].status).toBe('active');

    expect(code(await pay(admin, [sale!.publicId], '71.00', 'UTR0000001'))).toEqual([409, 'TOTAL_CHANGED']);
    const answers = await Promise.all([pay(admin, [sale!.publicId], '70.56', 'UTR0000001'), pay(secondAdmin, [sale!.publicId], '70.56', 'UTR0000002')]);
    expect(answers.map(({ status }) => status).toSorted()).toEqual([200, 409]);
    const used = answers.find(({ status }) => status === 200)!.body.data[0].bankReference as string;
    expect((await shop.get('/pharmacy/payouts')).body.data).toMatchObject({ totals: { paid: '70.56', eligible: '0.00' }, accounts: [{ status: 'active' }] });

    // A refund after the payout is taken from the next one.
    const raised = await admin.send('post', '/admin/refunds', { paymentId: order.paymentId, medicineAmount: '80.00', serviceAmount: '0.00', borneBy: 'pharmacy', reason: 'Wrong medicine' });
    await secondAdmin.send('post', `/admin/refunds/${raised.body.data.id}/decision`, { decision: 'approve', reason: 'Checked' });
    await finishRefunds();
    const adjustment = (await salesOf(order.id))[1]!;
    expect(adjustment).toMatchObject({ kind: 'adjustment', status: 'eligible', gross: '-80.00', commission: '-8.00', tax: '-1.44', net: '-70.56' });
    const [next, more] = [await delivered(), await delivered()];
    await holdIsOver();
    await releaseDue(api);
    const ids = [(await salesOf(next.id))[0]!.publicId, (await salesOf(more.id))[0]!.publicId] as string[];
    expect(code(await pay(admin, ids, '141.12', 'UTR0000003'))).toEqual([409, 'ADJUSTMENTS_OPEN']);
    expect(code(await pay(admin, [...ids, adjustment.publicId], '70.56', used))).toEqual([409, 'REFERENCE_USED']);
    expect((await pay(admin, [...ids, adjustment.publicId], '70.56', 'UTR0000003')).status).toBe(200);
  });
});

describe('fees and commission', () => {
  it('adds rules from now on, and leaves earlier orders alone', async () => {
    const earlier = await paid();
    const commission = { commissionPercent: 5, commissionTaxPercent: 18, effectiveFrom: new Date().toISOString() };
    expect((await admin.send('post', '/admin/commission-rules', { ...commission, pharmacyId: shop.publicId })).status).toBe(201);
    expect(code(await admin.send('post', '/admin/commission-rules', { ...commission, effectiveFrom: '2026-01-02T00:00:00Z' }))).toEqual([422, 'STARTS_IN_THE_PAST']);
    const later = await paid();
    expect((await salesOf(earlier.id))[0]!.commission).toBe('8.00');
    expect((await salesOf(later.id))[0]!.commission).toBe('4.00');

    const fee = { baseFee: '50', includedKm: 3, perKmFee: '10', platformFee: '0', serviceTaxPercent: 18, riderSharePercent: 80, effectiveFrom: new Date().toISOString() };
    const added = await admin.send('post', '/admin/delivery-fee-rules', fee);
    expect(added.body.data).toMatchObject({ baseFee: '50.00', platformFee: '0.00', isInForce: true });
    expect(code(await admin.send('post', '/admin/delivery-fee-rules', fee))).toEqual([409, 'RULE_EXISTS']);
    expect((await accepted()).total).toBe('139.00'); // 80 + 50 + 18% of 50
    expect((await admin.get('/admin/commission-rules')).body.data.filter(({ isInForce }: { isInForce: boolean }) => isInForce)).toHaveLength(2);
    expect((await shop.get('/admin/commission-rules')).status).toBe(403);
  });
});
