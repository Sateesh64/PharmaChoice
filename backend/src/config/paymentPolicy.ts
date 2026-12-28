/** How the payment module behaves. Amounts, percentages and time limits of orders are in the database, not here. */
export const paymentPolicy = {
  /** If no signed message arrived by then, the gateway is asked directly. */
  firstCheckSeconds: 60,
  checkEverySeconds: 60,
  /** After the gateway could not be reached. */
  retrySeconds: 300,
  /** The order waits this much longer than the payment page, because a message can arrive just after the end. */
  graceMinutes: 3,
  /** Gateways only accept orders that stay open at least this long. We close them ourselves when our own time is over. */
  minGatewayMinutes: 6,
  /** A last look after closing an order, for money that was already on its way. */
  lastCheckMinutes: 15,
  refundCheckSeconds: 60,
  gatewayTimeoutMs: 10_000,
  /** A message that could not be processed is tried again for this long. Then an administrator has to look at it. */
  retryEventsHours: 24,
  checksPerMinute: 10,
} as const;
