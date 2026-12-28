import type { Redis } from 'ioredis';
import { env } from '../../../config/env.js';
import { createCashfree } from './cashfree.js';
import type { PaymentGateway } from './interface.js';
import { createSimulator } from './simulator.js';

export function createPaymentGateway(redis: Redis): PaymentGateway {
  if (env.PAYMENT_PROVIDER === 'mock') return createSimulator(redis);
  return createCashfree({
    appId: env.CASHFREE_APP_ID,
    secretKey: env.CASHFREE_SECRET_KEY,
    mode: env.CASHFREE_MODE,
    returnUrl: (orderId) => `${env.PUBLIC_WEB_ORIGIN}/customer/payments/${orderId}`,
    notifyUrl: env.PUBLIC_API_ORIGIN.startsWith('https://') ? `${env.PUBLIC_API_ORIGIN}/webhooks/payments/cashfree` : undefined,
  });
}
