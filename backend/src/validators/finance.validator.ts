import { z } from 'zod';
import { requestPolicy } from '../config/requestPolicy.js';
import { paymentStatuses } from '../repositories/payment.repository.js';
import { refundStatuses } from '../repositories/refund.repository.js';
import { settlementStatuses } from '../repositories/settlement.repository.js';
import { indianDate } from '../utils/openingHours.js';
import { fullName, id, requiredText } from './common.js';
import { isoDate, money, taxPercent as percent } from './pharmacy.validator.js';

const page = { cursor: id.optional(), limit: z.coerce.number().int().min(1).max(50).default(20) };
const position = z.string().regex(/^\d{1,2}$/, 'Is not valid');
const bearer = z.enum(['platform', 'pharmacy']);
const reason = requiredText(200, 'Enter a reason');

export const pageQuery = z.strictObject(page);
export const paymentParams = z.strictObject({ paymentId: id });
export const refundRequestBody = z.strictObject({ reason, itemIds: z.array(position).max(requestPolicy.maxItems).default([]) });

// ---------------------------------------------------------------- Pharmacies

export const billBody = z.strictObject({
  lines: z
    .array(
      z.strictObject({
        quotationItemId: position,
        batchNumber: requiredText(40, 'Enter the batch number').transform((value) => value.toUpperCase()),
        expiresOn: isoDate,
        quantity: z.number().int().min(1, 'Enter at least 1').max(requestPolicy.maxQuantity),
      }),
    )
    .min(1)
    .max(100),
});
export const payoutAccountBody = z.strictObject({
  accountHolder: fullName,
  accountNumber: z.string().trim().regex(/^\d{9,18}$/, 'Enter 9 to 18 digits'),
  ifsc: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{4}0[A-Z0-9]{6}$/, 'Enter the 11 characters of the IFSC, such as HDFC0001234'),
});
export const settlementQuery = z.strictObject({ ...page, status: z.enum(settlementStatuses).optional() });

// ---------------------------------------------------------------- Administrators

export const adminPaymentQuery = z.strictObject({ ...page, status: z.enum(paymentStatuses).optional(), from: isoDate.optional(), to: isoDate.optional() });
export const adminRefundQuery = z.strictObject({ ...page, status: z.enum(refundStatuses).optional() });
export const adminSettlementQuery = settlementQuery.extend({ payee: z.enum(['pharmacy', 'rider']).optional() });
export const refundParams = z.strictObject({ refundId: id });
export const refundBody = z.strictObject({ paymentId: id, medicineAmount: money, serviceAmount: money, borneBy: bearer, reason });
export const refundDecisionBody = z.strictObject({ decision: z.enum(['approve', 'reject']), reason, borneBy: bearer.optional() });
export const markPaidBody = z.strictObject({
  settlementIds: z.array(id).min(1, 'Choose at least one').max(100),
  bankReference: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9]{6,40}$/, 'Enter the bank reference (UTR), letters and digits only'),
  paidOn: isoDate.refine((value) => value <= indianDate(), 'This date is in the future'),
  expectedTotal: money,
});
export const accountDecisionBody = z.strictObject({ decision: z.enum(['approve', 'reject']), accountLast4: z.string().regex(/^\d{4}$/) });

const effectiveFrom = z.iso.datetime({ offset: true, message: 'Enter a valid date and time' }).transform((value) => new Date(value));
export const feeRuleBody = z.strictObject({
  areaName: z.string().trim().max(80).nullish().transform((value) => value || null),
  baseFee: money,
  includedKm: z.number().min(0).max(100).transform((value) => value.toFixed(2)),
  perKmFee: money,
  platformFee: money,
  serviceTaxPercent: percent,
  riderSharePercent: percent,
  effectiveFrom,
});
export const commissionRuleBody = z.strictObject({
  pharmacyId: id.nullish().transform((value) => value ?? null),
  commissionPercent: percent,
  commissionTaxPercent: percent,
  effectiveFrom,
});
