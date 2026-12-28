import { z } from 'zod';
import { pharmacyPolicy } from '../config/pharmacyPolicy.js';
import { requestPolicy } from '../config/requestPolicy.js';
import { toPaise } from '../utils/money.js';
import { indianDate } from '../utils/openingHours.js';
import { email, fullName, id, offsetCursor, optionalText, phone, requiredText } from './common.js';

const pageSize = z.coerce.number().int().min(1).max(50).default(20);
export const isoDate = z.iso.date('Enter a valid date');
/** Always two decimals afterwards, such as "45.00". Money never passes through a JavaScript number. */
export const money = z
  .string()
  .trim()
  .regex(/^\d{1,7}(\.\d{1,2})?$/, 'Enter an amount such as 45.50')
  .transform((value) => {
    const [rupees = '0', paise = ''] = value.split('.');
    return `${Number(rupees)}.${paise.padEnd(2, '0')}`;
  });
const priceAboveZero = money.refine((value) => toPaise(value) > 0n, 'Enter a price above zero');
export const taxPercent = z
  .number()
  .min(0)
  .max(100)
  .transform((value) => value.toFixed(2));

// ---------------------------------------------------------------- Business

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Enter a time such as 09:00');
const period = z.tuple([time, time]).refine(([from, to]) => from !== to, 'Closing time must differ from opening time');
const day = z.array(period).max(3).default([]);
const openingHours = z
  .strictObject({ mon: day, tue: day, wed: day, thu: day, fri: day, sat: day, sun: day })
  .refine((week) => Object.values(week).some((periods) => periods.length), 'Open on at least one day');

const licence = optionalText(60).transform((value) => value?.toUpperCase() ?? null);

export const profileBody = z
  .strictObject({
    name: requiredText(160, 'Enter the name of the pharmacy'),
    ownerName: fullName,
    contactPhone: phone,
    contactEmail: email,
    gstin: optionalText(15)
      .transform((value) => value?.toUpperCase() ?? null)
      .refine((value) => !value || /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(value), 'Enter the 15 characters of the GSTIN'),
    licenceNumber20: licence,
    licenceNumber21: licence,
    licenceExpiresOn: isoDate.refine((value) => value >= indianDate(), 'This licence has expired'),
    pharmacistName: fullName,
    pharmacistRegistration: requiredText(60, "Enter the pharmacist's registration number"),
    line1: requiredText(200, 'Enter the building and street'),
    line2: optionalText(200),
    city: requiredText(80, 'Enter the city'),
    district: requiredText(80, 'Choose the district'),
    state: requiredText(80, 'Enter the state'),
    pincode: z.string().trim().regex(/^[1-9]\d{5}$/, 'Enter a 6-digit PIN code'),
    latitude: z.number().min(6, 'Choose a place in India').max(38, 'Choose a place in India'),
    longitude: z.number().min(68, 'Choose a place in India').max(98, 'Choose a place in India'),
    openingHours,
  })
  .refine((value) => value.licenceNumber20 || value.licenceNumber21, {
    path: ['licenceNumber20'],
    message: 'Enter at least one drug licence number, Form 20 or Form 21',
  });

export const documentBody = z.strictObject({
  documentType: z.enum(pharmacyPolicy.documentTypes),
  fileId: id,
  documentNumber: optionalText(60),
  expiresOn: isoDate
    .refine((value) => value >= indianDate(), 'This document has expired')
    .nullish()
    .transform((value) => value ?? null),
});
export const acceptingBody = z.strictObject({ accepting: z.boolean() });

// ---------------------------------------------------------------- Stock

const batch = z.strictObject({
  batchNumber: requiredText(40, 'Enter the batch number').transform((value) => value.toUpperCase()),
  expiresOn: isoDate,
  quantity: z.number().int().min(0).max(pharmacyPolicy.maxBatchQuantity),
});
const lowStockAt = z.number().int().min(0).max(pharmacyPolicy.maxBatchQuantity);

export const stockQuery = z.strictObject({
  q: z.string().trim().max(80).optional(),
  category: z.string().max(80).optional(),
  filter: z.enum(['low', 'expiring', 'unavailable']).optional(),
  cursor: offsetCursor,
  limit: pageSize,
});
export const stockBody = z.strictObject({
  medicineId: id,
  mrp: priceAboveZero,
  price: priceAboveZero,
  taxPercent,
  lowStockAt: lowStockAt.default(10),
  isAvailable: z.boolean().default(true),
  batches: z.array(batch).max(20).default([]),
});
export const stockEditBody = z.strictObject({
  mrp: priceAboveZero.optional(),
  price: priceAboveZero.optional(),
  taxPercent: taxPercent.optional(),
  lowStockAt: lowStockAt.optional(),
  isAvailable: z.boolean().optional(),
});
export const stockParams = z.strictObject({ itemId: id });
export const batchBody = batch;
/** What stands on the box. */
export const medicineName = {
  brandName: requiredText(160, 'Enter the brand name'),
  genericName: requiredText(255, 'Enter what it contains'),
  manufacturer: requiredText(160, 'Enter the manufacturer'),
  dosageForm: requiredText(60, 'Enter the form, such as tablet'),
  strength: requiredText(80, 'Enter the strength, such as 500 mg'),
  packSize: requiredText(60, 'Enter the pack, such as strip of 10'),
};
export const proposalBody = z.strictObject({ category: requiredText(80, 'Choose a category'), ...medicineName });

// ---------------------------------------------------------------- Requests and quotations

const reason = requiredText(200, 'Enter a reason');
export const inboxQuery = z.strictObject({
  tab: z.enum(['new', 'working', 'accepted', 'paid', 'completed', 'closed']).default('new'),
  cursor: id.optional(),
  limit: pageSize,
});
export const requestParams = z.strictObject({ requestId: id });
export const reservationParams = z.strictObject({ reservationId: id });
export const reviewParams = z.strictObject({ reservationId: id, prescriptionId: id });
export const quotationParams = z.strictObject({ quotationId: id });
export const reasonBody = z.strictObject({ reason });
export const reviewBody = z
  .strictObject({
    decision: z.enum(['approved', 'rejected']),
    pharmacistName: fullName,
    pharmacistRegistration: requiredText(60, "Enter the pharmacist's registration number"),
    reason: optionalText(300),
  })
  .refine((value) => value.decision === 'approved' || value.reason, { path: ['reason'], message: 'Say why it is rejected' });

const requestItemId = z.string().regex(/^\d{1,2}$/, 'Is not valid');
const offer = {
  requestItemId,
  quantity: z.number().int().min(1, 'Enter at least 1').max(requestPolicy.maxQuantity),
  mrp: priceAboveZero,
  unitPrice: priceAboveZero,
  taxPercent,
};
const quotation = {
  items: z
    .array(
      z.discriminatedUnion('lineType', [
        z.strictObject({ lineType: z.literal('requested'), ...offer }),
        z.strictObject({
          lineType: z.literal('substitute'),
          ...offer,
          medicineId: id,
          substitutionReason: requiredText(300, 'Tell the customer why you suggest another medicine'),
        }),
        z.strictObject({ lineType: z.literal('unavailable'), requestItemId }),
      ]),
    )
    .min(1)
    .max(requestPolicy.maxItems),
  discount: money.default('0.00'),
  notes: optionalText(500),
};
export const quotationBody = z.strictObject(quotation);
export const revisionBody = z.strictObject({ reason, ...quotation });
export const quotationQuery = z.strictObject({
  status: z.enum(['draft', 'submitted', 'accepted', 'rejected', 'expired', 'superseded', 'withdrawn']).optional(),
  cursor: id.optional(),
  limit: pageSize,
});

// The customer's answer
export const substituteParams = z.strictObject({ quotationId: id, itemId: requestItemId });
export const substituteBody = z.strictObject({ decision: z.enum(['approved', 'rejected']) });
export const acceptBody = z.strictObject({ expectedTotal: money });

// ---------------------------------------------------------------- Administrators

export const pharmacyListQuery = z.strictObject({
  q: z.string().trim().max(80).optional(),
  status: z.enum(['draft', 'submitted', 'approved', 'rejected', 'suspended']).optional(),
  cursor: offsetCursor,
  limit: pageSize,
});
export const pharmacyParams = z.strictObject({ pharmacyId: id });
export const decisionBody = z
  .strictObject({ decision: z.enum(['approve', 'reject', 'suspend', 'restore']), reason: optionalText(300) })
  .refine((value) => !['reject', 'suspend'].includes(value.decision) || value.reason, { path: ['reason'], message: 'Enter a reason. The other side will read it' });
export const documentParams = z.strictObject({ owner: z.enum(['pharmacy', 'rider']), documentId: id });
export const documentReviewBody = z
  .strictObject({ decision: z.enum(['approved', 'rejected']), reason: optionalText(300) })
  .refine((value) => value.decision === 'approved' || value.reason, { path: ['reason'], message: 'Enter a reason. The other side will read it' });
export const catalogueQuery = z.strictObject({
  q: z.string().trim().max(80).optional(),
  status: z.enum(['pending_review', 'active', 'archived']).optional(),
  cursor: offsetCursor,
  limit: pageSize,
});
export const medicineParams = z.strictObject({ medicineId: id });

export type QuotationBody = z.infer<typeof quotationBody>;
