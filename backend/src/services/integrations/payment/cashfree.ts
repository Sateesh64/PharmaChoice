import { createHash } from 'node:crypto';
import { z } from 'zod';
import { paymentPolicy } from '../../../config/paymentPolicy.js';
import { GatewayError, type GatewayPayment, type GatewayRefund, type PaymentGateway } from './interface.js';
import { bodyId, isSigned } from './signature.js';

const API_VERSION = '2026-01-01';
const servers = { sandbox: 'https://sandbox.cashfree.com/pg', production: 'https://api.cashfree.com/pg' };

export interface CashfreeSettings {
  appId: string;
  secretKey: string;
  mode: 'sandbox' | 'production';
  /** Where the customer's browser goes afterwards. */
  returnUrl: (orderId: string) => string;
  /** Where Cashfree sends its messages. Only an https address is accepted, so this is left out on your own computer. */
  notifyUrl?: string | undefined;
  /** Only tests change this. */
  server?: string;
}

// ---------------------------------------------------------------- What Cashfree sends

const reference = z.union([z.string(), z.number()]).transform(String);
/** Cashfree writes money as a JSON number. It becomes text at once and is never calculated with as a number. */
const money = z.number().transform((value) => value.toFixed(2));
const problem = z.object({ error_code: z.string().nullish(), error_description: z.string().nullish() }).nullish();
const paymentFields = {
  cf_payment_id: reference,
  payment_status: z.string(),
  payment_amount: money,
  payment_currency: z.string(),
  payment_message: z.string().nullish(),
  payment_group: z.string().nullish(),
};
const listedPayment = z.object({ ...paymentFields, is_captured: z.boolean().nullish(), error_details: problem });
const refundFields = z.object({
  cf_refund_id: reference.nullish(),
  refund_id: z.string(),
  refund_status: z.string(),
  status_description: z.string().nullish(),
});
const order = z.object({ cf_order_id: reference, payment_session_id: z.string(), order_status: z.string() });
const message = z.object({
  type: z.string(),
  data: z.object({
    order: z.object({ order_id: z.string() }).optional(),
    payment: z.object(paymentFields).optional(),
    error_details: problem,
    refund: refundFields.optional(),
  }),
});

const paymentStates: Record<string, GatewayPayment['status']> = { SUCCESS: 'succeeded', PENDING: 'pending', NOT_ATTEMPTED: 'pending' };
const refundStates: Record<string, GatewayRefund['status']> = { SUCCESS: 'succeeded', CANCELLED: 'failed', REJECTED: 'failed', FAILED: 'failed' };

function toPayment(orderId: string, payment: Omit<z.infer<typeof listedPayment>, 'is_captured'>): GatewayPayment {
  const status = paymentStates[payment.payment_status] ?? 'failed';
  const failed = status === 'failed';
  return {
    orderId,
    status,
    paymentId: payment.cf_payment_id,
    amount: payment.payment_amount,
    currency: payment.payment_currency,
    method: payment.payment_group ?? null,
    errorCode: failed ? (payment.error_details?.error_code ?? payment.payment_status) : null,
    errorMessage: failed ? (payment.error_details?.error_description ?? payment.payment_message ?? null) : null,
  };
}

const toRefund = (refund: z.infer<typeof refundFields>): GatewayRefund => ({
  refundId: refund.refund_id,
  providerRefundId: refund.cf_refund_id ?? null,
  status: refundStates[refund.refund_status] ?? 'processing',
  message: refund.status_description ?? null,
});

/** Some references are longer than a JavaScript number can hold, so they are turned into text before the JSON is read. */
const parse = (text: string): unknown => JSON.parse(text.replace(/("cf_\w+_id"\s*:\s*)(\d+)/g, '$1"$2"'));

/** Cashfree wants a UUID. The same work always gets the same one, so repeating it cannot do it twice. */
function idempotencyKey(work: string): string {
  const hex = createHash('sha256').update(work).digest('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

// ---------------------------------------------------------------- The connection

/**
 * Cashfree Payments (https://www.cashfree.com/docs). The secret key signs our requests and is the key of their
 * webhook signatures, so it never leaves this server.
 */
export function createCashfree(settings: CashfreeSettings): PaymentGateway {
  const server = settings.server ?? servers[settings.mode];

  /** Returns nothing when Cashfree does not know the order or refund. */
  async function call(method: 'GET' | 'POST' | 'PATCH', path: string, body?: object, key?: string): Promise<unknown> {
    let response: Response;
    try {
      response = await fetch(server + path, {
        method,
        headers: {
          'x-client-id': settings.appId,
          'x-client-secret': settings.secretKey,
          'x-api-version': API_VERSION,
          'content-type': 'application/json',
          ...(key ? { 'x-idempotency-key': idempotencyKey(key) } : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
        signal: AbortSignal.timeout(paymentPolicy.gatewayTimeoutMs),
      });
    } catch (error) {
      throw new GatewayError(`Cashfree could not be reached: ${(error as Error).message}`);
    }
    if (response.status === 404) return undefined;
    const text = await response.text();
    if (!response.ok) {
      const code = /"code"\s*:\s*"(\w{1,60})"/.exec(text)?.[1] ?? 'no code';
      const isFinal = response.status >= 400 && response.status < 500 && ![401, 403, 408, 429].includes(response.status);
      throw new GatewayError(`Cashfree answered ${response.status} (${code})`, isFinal);
    }
    return parse(text);
  }

  /** An answer in an unknown form is treated like no answer, never as good news. */
  function read<T>(schema: z.ZodType<T>, answer: unknown): T {
    const result = schema.safeParse(answer);
    if (!result.success) throw new GatewayError(`Cashfree sent an unexpected answer (${result.error.issues[0]?.path.join('.')})`);
    return result.data;
  }

  const pathOf = (orderId: string) => `/orders/${encodeURIComponent(orderId)}`;

  return {
    name: 'cashfree',
    isTest: settings.mode === 'sandbox',

    async createOrder({ orderId, amount, currency, customerId, customerPhone, expiresAt }) {
      const earliest = Date.now() + paymentPolicy.minGatewayMinutes * 60_000;
      const request = {
        order_id: orderId,
        order_amount: Number(amount),
        order_currency: currency,
        customer_details: { customer_id: customerId, customer_phone: customerPhone.slice(-10) },
        order_meta: { return_url: settings.returnUrl(orderId), ...(settings.notifyUrl ? { notify_url: settings.notifyUrl } : {}) },
        order_expiry_time: new Date(Math.max(expiresAt.getTime(), earliest)).toISOString(),
      };
      // The button may have been pressed twice, or an earlier answer was lost.
      const known = await call('GET', pathOf(orderId));
      const { cf_order_id, payment_session_id } = read(order, known ?? (await call('POST', '/orders', request, `order:${orderId}`)));
      return { providerOrderId: cf_order_id, session: payment_session_id };
    },

    async listPayments(orderId) {
      const answer = await call('GET', `${pathOf(orderId)}/payments`);
      if (!answer) return [];
      return read(z.array(listedPayment), answer)
        .filter((payment) => payment.payment_status !== 'NOT_ATTEMPTED')
        .map((payment) => {
          const result = toPayment(orderId, payment);
          return payment.is_captured === false && result.status === 'succeeded' ? { ...result, status: 'pending' } : result;
        });
    },

    async closeOrder(orderId) {
      const known = await call('GET', pathOf(orderId));
      if (!known || read(order.pick({ order_status: true }), known).order_status !== 'ACTIVE') return;
      await call('PATCH', pathOf(orderId), { order_status: 'TERMINATED' });
    },

    async createRefund({ refundId, orderId, amount, note }) {
      const body = { refund_id: refundId, refund_amount: Number(amount), refund_note: note.slice(0, 100), refund_speed: 'STANDARD' };
      const answer = await call('POST', `${pathOf(orderId)}/refunds`, body, `refund:${refundId}`);
      if (!answer) throw new GatewayError('Cashfree does not know this order', true);
      return toRefund(read(refundFields, answer));
    },

    async findRefund(orderId, refundId) {
      const answer = await call('GET', `${pathOf(orderId)}/refunds/${encodeURIComponent(refundId)}`);
      return answer ? toRefund(read(refundFields, answer)) : undefined;
    },

    readWebhook(rawBody, headers) {
      if (!isSigned(rawBody, headers.get('x-webhook-timestamp'), headers.get('x-webhook-signature'), settings.secretKey)) return undefined;
      const id = headers.get('x-idempotency-key') ?? bodyId(rawBody);
      let content: unknown;
      try {
        content = parse(rawBody.toString('utf8'));
      } catch {
        return { id, type: 'unreadable' };
      }
      const result = message.safeParse(content);
      // A genuine message about something we do not use, such as a settlement or a test from the dashboard.
      if (!result.success) return { id, type: String((content as { type?: unknown } | null)?.type ?? 'unknown') };
      const { type, data } = result.data;
      if (/^PAYMENT_(SUCCESS|FAILED|USER_DROPPED)_WEBHOOK$/.test(type) && data.order && data.payment) {
        return { id, type, payment: toPayment(data.order.order_id, { ...data.payment, error_details: data.error_details }) };
      }
      if (type === 'REFUND_STATUS_WEBHOOK' && data.refund) return { id, type, refund: toRefund(data.refund) };
      return { id, type };
    },
  };
}
