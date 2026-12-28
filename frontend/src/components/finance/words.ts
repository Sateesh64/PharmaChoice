import type { Payment, PaymentStatus, PayoutAccount, RefundStatus, SettlementStatus } from '../../types/finance';

type Tone = 'good' | 'wait' | 'bad';
type Words<K extends string> = Record<K, { label: string; tone: Tone }>;

export const paymentWords: Words<PaymentStatus> = {
  created: { label: 'Not paid yet', tone: 'wait' },
  pending: { label: 'Not completed yet', tone: 'wait' },
  captured: { label: 'Paid', tone: 'good' },
  captured_unused: { label: 'Paid too late, returned', tone: 'bad' },
  failed: { label: 'Failed', tone: 'bad' },
  expired: { label: 'Not paid in time', tone: 'bad' },
};
export const refundWords: Words<RefundStatus> = {
  requested: { label: 'Waiting for a decision', tone: 'wait' },
  approved: { label: 'Approved, being sent', tone: 'wait' },
  processing: { label: 'On its way', tone: 'wait' },
  succeeded: { label: 'Refunded', tone: 'good' },
  rejected: { label: 'Not approved', tone: 'bad' },
  failed: { label: 'Could not be sent', tone: 'bad' },
};
export const settlementWords: Words<SettlementStatus> = {
  on_hold: { label: 'On hold', tone: 'wait' },
  eligible: { label: 'Ready to be paid', tone: 'wait' },
  processing: { label: 'Being paid', tone: 'wait' },
  paid: { label: 'Paid out', tone: 'good' },
  failed: { label: 'Payout failed', tone: 'bad' },
  cancelled: { label: 'Cancelled', tone: 'bad' },
};
export const accountWords: Words<PayoutAccount['status']> = {
  pending: { label: 'Waiting for a check', tone: 'wait' },
  active: { label: 'In use', tone: 'good' },
  rejected: { label: 'Not approved', tone: 'bad' },
  disabled: { label: 'Replaced', tone: 'bad' },
};
export const kindWords = { pharmacy_sale: 'Medicines sold', rider_delivery: 'Delivery', adjustment: 'Taken back for a refund' };
export const bearerWords = { platform: 'PharmaChoice', pharmacy: 'The pharmacy' };

export const isOpenPayment = ({ status }: Payment) => status === 'created' || status === 'pending';
export const options = (words: Words<string>) => Object.entries(words).map(([value, { label }]) => ({ value, label }));
