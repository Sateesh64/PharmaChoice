export type SmsMessage =
  | { to: string; template: 'one_time_code'; values: { code: string; minutes: number } }
  | { to: string; template: 'contact_changed'; values: { what: 'mobile number' | 'email' | 'bank account' } }
  | { to: string; template: 'delivery_code'; values: { requestNumber: string; code: string } }
  /** No medicine names, because a text can appear on a locked screen. */
  | { to: string; template: 'quotation_ready'; values: { requestNumber: string; minutes: number } }
  | { to: string; template: 'payment_received' | 'order_paid' | 'rider_assigned' | 'order_delivered' | 'delivery_failed'; values: { requestNumber: string } }
  | { to: string; template: 'pharmacy_status' | 'rider_status' | 'account_status'; values: { status: string } };

export interface SmsProvider {
  /** True when nothing is really sent. The website then shows a "Test mode" label. */
  readonly isTest: boolean;
  /** India requires every text to match a template registered with the operators, so callers name the template. */
  send(message: SmsMessage): Promise<void>;
}
