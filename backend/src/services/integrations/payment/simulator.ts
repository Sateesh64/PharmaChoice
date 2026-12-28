import { createHmac } from 'node:crypto';
import express, { Router } from 'express';
import type { Redis } from 'ioredis';
import { env } from '../../../config/env.js';
import { logger } from '../../../config/logger.js';
import { notFound } from '../../../utils/errors.js';
import { randomToken } from '../../../utils/crypto.js';
import { GatewayError, type GatewayEvent, type GatewayPayment, type GatewayRefund, type PaymentGateway } from './interface.js';
import { bodyId, isSigned, signWebhook } from './signature.js';

/** Its own key, made from a secret this server already has, so there is nothing extra to set up. */
const secret = createHmac('sha256', env.JWT_SECRET).update('payment simulator webhooks').digest('hex');
const KEEP_SECONDS = 30 * 86_400;

interface SimulatedOrder {
  orderId: string;
  amount: string;
  currency: string;
  expiresAt: string;
  isOpen: boolean;
  session: string;
  payments: GatewayPayment[];
  refunds: GatewayRefund[];
}

export type Outcome = 'success' | 'failure' | 'pending' | 'silent';
export interface Delivery {
  body: string;
  headers: Record<string, string>;
}
export interface PaymentSimulator extends PaymentGateway {
  /** What the customer chose on the simulated page. */
  pay(session: string, outcome: Outcome): Promise<string>;
  findOrder(session: string): Promise<SimulatedOrder | undefined>;
}

/** Sends the signed message over the network, exactly as a real gateway would. */
const deliverToApi = async ({ body, headers }: Delivery) => {
  const response = await fetch(`http://127.0.0.1:${env.PORT}/webhooks/payments/mock`, { method: 'POST', body, headers });
  if (!response.ok) throw new Error(`The API answered ${response.status}`);
};

/**
 * SIMULATED PAYMENT GATEWAY. No money moves. It keeps its orders in Redis, shows its own page marked TEST MODE, and
 * reports results only through signed messages, so everything behind it works as with a real gateway.
 */
export function createSimulator(redis: Redis, deliver: (delivery: Delivery) => Promise<void> = deliverToApi): PaymentSimulator {
  const keyOf = (orderId: string) => `simulator:order:${orderId}`;
  const load = async (orderId: string) => {
    const saved = await redis.get(keyOf(orderId));
    return saved ? (JSON.parse(saved) as SimulatedOrder) : undefined;
  };
  const save = (order: SimulatedOrder) => redis.set(keyOf(order.orderId), JSON.stringify(order), 'EX', KEEP_SECONDS);

  function send(event: Omit<GatewayEvent, 'id'>): void {
    const body = JSON.stringify({ ...event, sentAt: new Date().toISOString() });
    const timestamp = String(Date.now());
    const headers = {
      'content-type': 'application/json',
      'x-webhook-timestamp': timestamp,
      'x-webhook-signature': signWebhook(timestamp, body, secret),
    };
    deliver({ body, headers }).catch((error: unknown) => {
      logger.warn({ reason: (error as Error).message }, 'TEST MODE: a simulated payment message did not arrive. The backend will ask later');
    });
  }

  const findOrder = async (session: string) => {
    const orderId = await redis.get(`simulator:session:${session}`);
    return orderId ? load(orderId) : undefined;
  };

  return {
    name: 'mock',
    isTest: true,

    async createOrder({ orderId, amount, currency, expiresAt }) {
      const known = await load(orderId);
      const session = known?.session ?? randomToken();
      if (!known) {
        await redis.set(`simulator:session:${session}`, orderId, 'EX', KEEP_SECONDS);
        await save({ orderId, amount, currency, expiresAt: expiresAt.toISOString(), isOpen: true, session, payments: [], refunds: [] });
      }
      return { providerOrderId: `test_order_${orderId}`, session: `${env.PUBLIC_API_ORIGIN}/dev-gateway/${session}` };
    },
    listPayments: async (orderId) => (await load(orderId))?.payments ?? [],
    async closeOrder(orderId) {
      const order = await load(orderId);
      if (order) await save({ ...order, isOpen: false });
    },
    async createRefund({ refundId, orderId }) {
      const order = await load(orderId);
      if (!order?.payments.some(({ status }) => status === 'succeeded')) throw new GatewayError('This order was not paid', true);
      const known = order.refunds.find((refund) => refund.refundId === refundId);
      if (known) return known;
      const done: GatewayRefund = { refundId, providerRefundId: `test_refund_${refundId}`, status: 'succeeded', message: null };
      order.refunds.push(done);
      await save(order);
      send({ type: 'refund.succeeded', refund: done });
      return { ...done, status: 'processing' };
    },
    findRefund: async (orderId, refundId) => (await load(orderId))?.refunds.find((refund) => refund.refundId === refundId),

    readWebhook(rawBody, headers) {
      if (!isSigned(rawBody, headers.get('x-webhook-timestamp'), headers.get('x-webhook-signature'), secret)) return undefined;
      return { ...(JSON.parse(rawBody.toString('utf8')) as Omit<GatewayEvent, 'id'>), id: bodyId(rawBody) };
    },

    findOrder,
    async pay(session, outcome) {
      const order = await findOrder(session);
      if (!order) throw notFound('This test payment page does not exist');
      const isOver = !order.isOpen || new Date(order.expiresAt) <= new Date() || order.payments.some(({ status }) => status === 'succeeded');
      if (isOver) return order.orderId;
      const status = outcome === 'success' || outcome === 'silent' ? 'succeeded' : outcome === 'failure' ? 'failed' : 'pending';
      const payment: GatewayPayment = {
        orderId: order.orderId,
        paymentId: `test_pay_${randomToken().slice(0, 16)}`,
        status,
        amount: order.amount,
        currency: order.currency,
        method: 'test',
        errorCode: status === 'failed' ? 'TEST_DECLINED' : null,
        errorMessage: status === 'failed' ? 'The simulated bank declined the payment' : null,
      };
      order.payments.push(payment);
      await save(order);
      if (outcome !== 'silent') send({ type: `payment.${status}`, payment });
      return order.orderId;
    },
  };
}

// ---------------------------------------------------------------- The simulated payment page

const outcomes: [Outcome, string][] = [
  ['success', 'Pay successfully'],
  ['failure', 'Let the payment fail'],
  ['pending', 'Leave it pending'],
  ['silent', 'Pay, but lose the message to PharmaChoice'],
];

const page = (order: SimulatedOrder) => `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>TEST MODE payment</title><style>
body{font:16px/1.5 system-ui,sans-serif;margin:0;background:#f3f4f6;color:#111827}
.band{background:#92400e;color:#fff;text-align:center;padding:12px;font-weight:700}
main{max-width:420px;margin:32px auto;padding:24px;background:#fff;border-radius:12px}
h1{font-size:20px;margin:0}.sum{font-size:32px;font-weight:700;margin:8px 0 16px}
button{display:block;width:100%;min-height:48px;margin-top:12px;padding:8px 12px;font:inherit;border:1px solid #6b7280;border-radius:8px;background:#fff;color:#111827;cursor:pointer}
button:first-of-type{background:#111827;color:#fff}button:focus-visible{outline:3px solid #2563eb;outline-offset:2px}
</style></head><body><div class="band">TEST MODE: no real money moves</div><main><h1>Simulated payment page</h1>
<p class="sum">₹${order.amount}</p><p>This page stands in for a real payment gateway. Choose what should happen.</p><form method="post">
${outcomes.map(([value, label]) => `<button name="outcome" value="${value}">${label}</button>`).join('\n')}
</form></main></body></html>`;

/** Mounted only while the simulator is in use. The address holds a random token, which works like a gateway's session. */
export function simulatorRoutes(simulator: PaymentSimulator): Router {
  const router = Router();
  router.use((_req, res, next) => {
    // The form may lead back to the website, which is another origin.
    res.set({ 'Content-Security-Policy': `default-src 'none'; style-src 'unsafe-inline'; form-action 'self' ${env.PUBLIC_WEB_ORIGIN}`, 'Cache-Control': 'no-store' });
    next();
  });
  router.get('/:session', async (req, res) => {
    const order = await simulator.findOrder(req.params.session);
    if (!order) throw notFound('This test payment page does not exist');
    res.type('html').send(page(order));
  });
  router.post('/:session', express.urlencoded({ extended: false, limit: '1kb' }), async (req, res) => {
    const chosen = outcomes.find(([value]) => value === (req.body as { outcome?: string } | undefined)?.outcome)?.[0];
    const orderId = await simulator.pay(req.params.session, chosen ?? 'failure');
    res.redirect(303, `${env.PUBLIC_WEB_ORIGIN}/customer/payments/${orderId}`);
  });
  return router;
}

export const isSimulator = (gateway: PaymentGateway): gateway is PaymentSimulator => gateway.name === 'mock';
