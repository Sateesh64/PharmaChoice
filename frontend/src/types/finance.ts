export type PaymentStatus = 'created' | 'pending' | 'captured' | 'captured_unused' | 'failed' | 'expired';

export interface Payment {
  id: string;
  requestId: string;
  requestNumber: string;
  amount: string;
  status: PaymentStatus;
  /** No real money moved. */
  isTest: boolean;
  createdAt: string;
  expiresAt?: string;
  failureReason?: string;
  capturedAt?: string;
}

export interface PaymentWithAttempts extends Payment {
  attempts: { reference: string; amount: string; status: 'pending' | 'succeeded' | 'failed'; createdAt: string; method?: string; errorMessage?: string }[];
}

export interface StartedPayment {
  paymentId: string;
  provider: 'mock' | 'cashfree';
  isTest: boolean;
  /** The address of the simulator, or a session for the script of Cashfree. */
  providerSession: string;
}

export type RefundStatus = 'requested' | 'approved' | 'rejected' | 'processing' | 'succeeded' | 'failed';
export type Bearer = 'platform' | 'pharmacy';

export interface Refund {
  id: string;
  requestId: string;
  requestNumber: string;
  amount: string;
  status: RefundStatus;
  isTest: boolean;
  reason: string;
  createdAt: string;
  decisionReason?: string;
  completedAt?: string;
}

export interface AdminPayment extends PaymentWithAttempts {
  provider: string;
  orderStatus: string;
}

export interface AdminRefund extends Refund {
  medicineAmount: string;
  serviceAmount: string;
  borneBy: Bearer;
  raisedBySystem: boolean;
  failureReason?: string;
  steps: { action: string; at: string; by: string }[];
}

export type SettlementStatus = 'on_hold' | 'eligible' | 'processing' | 'paid' | 'failed' | 'cancelled';

export interface Settlement {
  id: string;
  requestNumber: string;
  payeeId: string;
  payeeName: string;
  payeeRole: 'pharmacy' | 'rider';
  kind: 'pharmacy_sale' | 'rider_delivery' | 'adjustment';
  grossAmount: string;
  commission: string;
  commissionTax: string;
  statutoryDeductions: string;
  netAmount: string;
  status: SettlementStatus;
  isTest: boolean;
  createdAt: string;
  eligibleAt?: string;
  bankReference?: string;
  paidAt?: string;
}

export interface PayoutAccount {
  accountHolder: string;
  accountLast4: string;
  /** Sent to administrators only. */
  accountNumber?: string;
  ifsc: string;
  status: 'pending' | 'active' | 'rejected' | 'disabled';
  createdAt: string;
}

export interface Payouts {
  totals: { onHold: string; eligible: string; paid: string };
  accounts: PayoutAccount[];
}

export interface PackedBatch {
  batchNumber: string;
  expiresOn: string;
  quantity: number;
}

/** What a pharmacy needs to pack a paid order. */
export interface PaidOrder {
  preparationStatus: 'not_started' | 'preparing' | 'ready';
  isTest: boolean;
  paidAt: string;
  lines: { id: string; medicineName: string; strength?: string; unit: string; quantity: number; batches: PackedBatch[] }[];
  bill?: { id: string; billNumber: string; netTotal: string; createdAt: string };
}

interface Rule {
  id: number;
  effectiveFrom: string;
  isInForce: boolean;
}
export interface FeeRuleValues {
  areaName: string;
  baseFee: string;
  includedKm: number;
  perKmFee: string;
  platformFee: string;
  serviceTaxPercent: number;
  riderSharePercent: number;
}
export type FeeRule = Rule & FeeRuleValues;
export interface CommissionRule extends Rule {
  pharmacyId?: string;
  pharmacyName?: string;
  commissionPercent: number;
  commissionTaxPercent: number;
}
