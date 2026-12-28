export type PaymentProviderName = 'mock' | 'cashfree';

export interface GatewayOrder {
  /** Our payment ID. It is the order ID at the gateway too, so the same order can never be created twice. */
  orderId: string;
  /** Rupees as text, such as "277.50". */
  amount: string;
  currency: string;
  /** Gateways require these two. The name, the address and the medicines are never sent. */
  customerId: string;
  customerPhone: string;
  expiresAt: Date;
}

/** One try to pay. An order can have several, and at most one succeeds. */
export interface GatewayPayment {
  orderId: string;
  /** The transaction reference of the gateway. */
  paymentId: string;
  status: 'pending' | 'succeeded' | 'failed';
  amount: string;
  currency: string;
  method: string | null;
  errorCode: string | null;
  errorMessage: string | null;
}

export interface GatewayRefund {
  /** Our refund ID. */
  refundId: string;
  providerRefundId: string | null;
  status: 'processing' | 'succeeded' | 'failed';
  message: string | null;
}

/** A message from the gateway whose signature was correct. */
export interface GatewayEvent {
  /** The same for every delivery of the same message. */
  id: string;
  type: string;
  payment?: GatewayPayment;
  refund?: GatewayRefund;
}

export interface WebhookHeaders {
  get(name: string): string | undefined;
}

/**
 * What PharmaChoice needs from a payment gateway. Every method may be called again with the same IDs without harm.
 * They throw a GatewayError when the gateway refuses or cannot be reached.
 */
export interface PaymentGateway {
  readonly name: PaymentProviderName;
  /** True when no real money moves. The website then shows a "Test mode" label. */
  readonly isTest: boolean;
  /** Returns what the browser needs to open the payment page. */
  createOrder(order: GatewayOrder): Promise<{ providerOrderId: string; session: string }>;
  listPayments(orderId: string): Promise<GatewayPayment[]>;
  /** Stops further payments for an unpaid order. */
  closeOrder(orderId: string): Promise<void>;
  createRefund(refund: { refundId: string; orderId: string; amount: string; note: string }): Promise<GatewayRefund>;
  findRefund(orderId: string, refundId: string): Promise<GatewayRefund | undefined>;
  /** Checks the signature against the exact bytes received. Returns nothing if it is wrong. */
  readWebhook(rawBody: Buffer, headers: WebhookHeaders): GatewayEvent | undefined;
}

export class GatewayError extends Error {
  constructor(
    message: string,
    /** The gateway understood and refused, so trying the same again will not help. */
    readonly isFinal = false,
  ) {
    super(message);
    this.name = 'GatewayError';
  }
}
