import { createHmac } from 'node:crypto';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createCashfree } from '../../src/services/integrations/payment/cashfree.js';
import type { PaymentGateway } from '../../src/services/integrations/payment/interface.js';

// A stand-in that answers in the form of Cashfree's documentation (version 2026-01-01). It proves our side of the
// conversation. Only a run with real sandbox keys can prove the rest.
const orderId = '01JFQ8Z6Y3M4N5P6Q7R8S9T0VW';
const refundId = '01JFQ8Z6Y3M4N5P6Q7R8S9T0VX';
const secretKey = 'test-secret-key';

let server: Server;
let gateway: PaymentGateway;
let calls: { method: string; url: string; headers: IncomingMessage['headers']; body: Record<string, unknown> | undefined }[] = [];
let answers: Record<string, [number, string]> = {};

beforeAll(async () => {
  server = createServer((req, res) => {
    let text = '';
    req.on('data', (part) => (text += part));
    req.on('end', () => {
      calls.push({ method: req.method!, url: req.url!, headers: req.headers, body: text ? JSON.parse(text) : undefined });
      const [status, body] = answers[`${req.method} ${req.url}`] ?? [404, '{"code":"order_not_found","type":"invalid_request_error"}'];
      res.writeHead(status, { 'content-type': 'application/json' }).end(body);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  gateway = createCashfree({
    appId: 'test-app',
    secretKey,
    mode: 'sandbox',
    returnUrl: (id) => `https://shop.example/customer/payments/${id}`,
    notifyUrl: 'https://api.example/webhooks/payments/cashfree',
    server: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
  });
});
beforeEach(() => {
  calls = [];
  answers = {};
});
afterAll(() => new Promise((resolve) => server.close(resolve)));

const order = { orderId, amount: '277.50', currency: 'INR', customerId: 'customer-1', customerPhone: '+919876543210', expiresAt: new Date(Date.now() + 15 * 60_000) };
const created = JSON.stringify({ cf_order_id: 2149460581, order_id: orderId, order_status: 'ACTIVE', payment_session_id: 'session_abc' });
const payment = { cf_payment_id: 1453995084705707520n, payment_status: 'SUCCESS', payment_amount: 277.5, payment_currency: 'INR', payment_message: 'ok', payment_group: 'upi' };
/** Writes references as bare numbers, as older versions do, although they are too long for a JavaScript number. */
const json = (value: unknown) => JSON.stringify(value, (_key, item) => (typeof item === 'bigint' ? `big:${item}` : item)).replace(/"big:(\d+)"/g, '$1');

describe('orders', () => {
  it('sends only what Cashfree needs, signed in with the headers of the documentation', async () => {
    answers['POST /orders'] = [200, created];
    expect(await gateway.createOrder(order)).toEqual({ providerOrderId: '2149460581', session: 'session_abc' });
    const { headers, body } = calls.at(-1)!;
    expect(headers).toMatchObject({ 'x-client-id': 'test-app', 'x-client-secret': secretKey, 'x-api-version': '2026-01-01' });
    expect(headers['x-idempotency-key']).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-a[0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(body).toEqual({
      order_id: orderId,
      order_amount: 277.5,
      order_currency: 'INR',
      customer_details: { customer_id: 'customer-1', customer_phone: '9876543210' },
      order_meta: { return_url: `https://shop.example/customer/payments/${orderId}`, notify_url: 'https://api.example/webhooks/payments/cashfree' },
      order_expiry_time: order.expiresAt.toISOString(),
    });
  });

  it('opens the same order again instead of making a second one', async () => {
    answers[`GET /orders/${orderId}`] = [200, created];
    expect((await gateway.createOrder(order)).session).toBe('session_abc');
    expect(calls.map(({ method }) => method)).toEqual(['GET']);
  });

  it('reads the tries to pay without losing digits of the reference', async () => {
    const failed = { ...payment, cf_payment_id: '77', payment_status: 'FAILED', error_details: { error_code: 'TRANSACTION_DECLINED', error_description: 'Declined by the bank' } };
    answers[`GET /orders/${orderId}/payments`] = [200, json([payment, failed, { ...payment, cf_payment_id: '78', is_captured: false }, { ...payment, payment_status: 'NOT_ATTEMPTED' }])];
    expect(await gateway.listPayments(orderId)).toMatchObject([
      { paymentId: '1453995084705707520', status: 'succeeded', amount: '277.50', method: 'upi', errorCode: null },
      { paymentId: '77', status: 'failed', errorCode: 'TRANSACTION_DECLINED', errorMessage: 'Declined by the bank' },
      { paymentId: '78', status: 'pending' },
    ]);
    answers = {};
    expect(await gateway.listPayments(orderId)).toEqual([]);
  });

  it('closes only an order that is still open', async () => {
    answers[`GET /orders/${orderId}`] = [200, created];
    answers[`PATCH /orders/${orderId}`] = [200, created.replace('ACTIVE', 'TERMINATED')];
    await gateway.closeOrder(orderId);
    expect(calls.at(-1)).toMatchObject({ method: 'PATCH', body: { order_status: 'TERMINATED' } });
    answers[`GET /orders/${orderId}`] = [200, created.replace('ACTIVE', 'PAID')];
    calls = [];
    await gateway.closeOrder(orderId);
    expect(calls).toHaveLength(1);
  });

  it('tells a refusal from a problem that may pass, and never shows the secret key', async () => {
    const problem = async () => gateway.createOrder(order).catch((error: unknown) => error as { isFinal: boolean; message: string });
    answers['POST /orders'] = [400, '{"code":"order_amount_invalid","message":"bad"}'];
    expect(await problem()).toMatchObject({ isFinal: true, message: 'Cashfree answered 400 (order_amount_invalid)' });
    for (const status of [401, 429, 500]) {
      answers['POST /orders'] = [status, '{}'];
      expect(await problem()).toMatchObject({ isFinal: false });
    }
    answers['POST /orders'] = [200, '{"surprise":true}'];
    expect(JSON.stringify(await problem())).not.toContain(secretKey);
  });
});

describe('refunds', () => {
  it('sends a refund with our own ID and reads its status', async () => {
    answers[`POST /orders/${orderId}/refunds`] = [200, json({ cf_refund_id: 'refund_1', refund_id: refundId, refund_status: 'PENDING' })];
    expect(await gateway.createRefund({ refundId, orderId, amount: '80.00', note: 'Refund for PC-1' })).toMatchObject({ status: 'processing', providerRefundId: 'refund_1' });
    expect(calls.at(-1)!.body).toEqual({ refund_id: refundId, refund_amount: 80, refund_note: 'Refund for PC-1', refund_speed: 'STANDARD' });
    expect(await gateway.findRefund(orderId, refundId)).toBeUndefined();
    answers[`GET /orders/${orderId}/refunds/${refundId}`] = [200, json({ cf_refund_id: 'refund_1', refund_id: refundId, refund_status: 'SUCCESS' })];
    expect(await gateway.findRefund(orderId, refundId)).toMatchObject({ refundId, status: 'succeeded' });
  });
});

describe('messages', () => {
  const send = (body: string, changes: Record<string, string | undefined> = {}, signedBody = body) => {
    const timestamp = '1766400000000';
    const headers: Record<string, string | undefined> = {
      'x-webhook-timestamp': timestamp,
      'x-webhook-signature': createHmac('sha256', secretKey).update(timestamp + signedBody).digest('base64'),
      ...changes,
    };
    return gateway.readWebhook(Buffer.from(body), { get: (name) => headers[name] });
  };
  const success = json({ data: { order: { order_id: orderId, order_amount: 277.5, order_currency: 'INR' }, payment }, event_time: '2026-12-22T10:00:00+05:30', type: 'PAYMENT_SUCCESS_WEBHOOK' });

  it('accepts only the exact signed bytes', () => {
    expect(send(success)).toMatchObject({ type: 'PAYMENT_SUCCESS_WEBHOOK', payment: { orderId, paymentId: '1453995084705707520', status: 'succeeded', amount: '277.50' } });
    expect(send(success.replace('277.5', '1'), {}, success)).toBeUndefined();
    expect(send(success, { 'x-webhook-timestamp': '1766400000001' })).toBeUndefined();
    expect(send(success, { 'x-webhook-signature': undefined })).toBeUndefined();
  });

  it('names each message, so a repeat can be recognised', () => {
    expect(send(success, { 'x-idempotency-key': 'event-1' })!.id).toBe('event-1');
    expect(send(success)!.id).toBe(send(success)!.id);
    expect(send(success)!.id).not.toBe(send(`${success} `)!.id);
  });

  it('reads failures and refunds, and ignores genuine messages about other things', () => {
    const dropped = json({ type: 'PAYMENT_USER_DROPPED_WEBHOOK', data: { order: { order_id: orderId }, payment: { ...payment, payment_status: 'USER_DROPPED', payment_message: 'Left the page' } } });
    expect(send(dropped)!.payment).toMatchObject({ status: 'failed', errorCode: 'USER_DROPPED', errorMessage: 'Left the page' });
    const refund = json({ type: 'REFUND_STATUS_WEBHOOK', data: { refund: { cf_refund_id: 11325632n, refund_id: refundId, order_id: orderId, refund_amount: 80, refund_status: 'SUCCESS' } } });
    expect(send(refund)!.refund).toMatchObject({ refundId, providerRefundId: '11325632', status: 'succeeded' });
    const charges = json({ type: 'PAYMENT_CHARGES_WEBHOOK', data: { order: { order_id: orderId }, payment } });
    for (const other of [charges, '{"data":{"test_object":{"test_key":"test_value"}},"type":"WEBHOOK"}', 'not json']) {
      const event = send(other)!;
      expect([event.payment, event.refund]).toEqual([undefined, undefined]);
    }
  });
});
