import { z } from 'zod';
import { requestPolicy } from '../config/requestPolicy.js';
import { indianDate } from '../utils/openingHours.js';
import { fullName, id, optionalText, requiredText } from './common.js';

const item = z.strictObject({
  medicineId: id.optional(),
  medicineName: requiredText(200, 'Enter the medicine name'),
  strength: optionalText(80),
  dosageForm: optionalText(60),
  quantity: z.number().int().min(1, 'Ask for at least 1').max(requestPolicy.maxQuantity, `Ask for at most ${requestPolicy.maxQuantity}`),
  unit: requiredText(30, 'Enter the unit, such as strip').default('strip'),
  notes: optionalText(500),
  allowSubstitute: z.boolean().default(false),
  referenceFileId: id.optional(),
});

const prescription = z.strictObject({
  fileId: id,
  patientName: fullName,
  prescriberName: optionalText(120),
  issuedOn: z.iso
    .date('Enter a valid date')
    .refine((value) => value <= indianDate(), 'This date is in the future')
    .nullish()
    .transform((value) => value ?? null),
});

const nearby = { selectionMode: z.literal('nearby') };
const selected = { selectionMode: z.literal('selected'), pharmacyId: id };
const hasRepeats = (values: (string | undefined)[]) => {
  const present = values.filter(Boolean);
  return new Set(present).size !== present.length;
};
const details = {
  addressId: id,
  items: z
    .array(item)
    .min(1, 'Add at least one medicine')
    .max(requestPolicy.maxItems, `Ask for at most ${requestPolicy.maxItems} medicines`)
    .refine((items) => !hasRepeats(items.map((entry) => entry.medicineId)), 'A medicine is listed twice. Change its quantity instead')
    .refine((items) => !hasRepeats(items.map((entry) => entry.referenceFileId)), 'Use each photo once'),
  prescriptions: z
    .array(prescription)
    .max(requestPolicy.maxPrescriptions, `Add at most ${requestPolicy.maxPrescriptions} prescriptions`)
    .refine((list) => !hasRepeats(list.map((entry) => entry.fileId)), 'Add each prescription once')
    .default([]),
  instructions: optionalText(1000),
};

export const requestBody = z.discriminatedUnion('selectionMode', [
  z.strictObject({ ...nearby, ...details }),
  z.strictObject({ ...selected, ...details }),
]);
export const pharmacyChoiceBody = z.discriminatedUnion('selectionMode', [z.strictObject(nearby), z.strictObject(selected)]);
export const prescriptionBody = prescription;
export const cancelBody = z.strictObject({ reason: requiredText(300, 'Tell us why, so we can improve') });
export const requestParams = z.strictObject({ requestId: id });
export const requestQuery = z.strictObject({
  status: z.enum(['active', 'finished']).optional(),
  cursor: id.optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});
export const idempotencyKey = z.string().regex(/^[\w-]{16,64}$/);

export type ItemInput = z.infer<typeof item>;
export type PrescriptionInput = z.infer<typeof prescription>;
export type RequestBody = z.infer<typeof requestBody>;
export type PharmacyChoice = z.infer<typeof pharmacyChoiceBody>;
export type RequestQuery = z.infer<typeof requestQuery>;
