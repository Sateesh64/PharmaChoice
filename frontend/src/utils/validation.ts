import { z } from 'zod';

/** These rules give quick feedback. The API applies its own, stricter copy. */
export const phoneRule = z
  .string()
  .transform((value) => value.replace(/[\s()-]/g, ''))
  .pipe(z.string().regex(/^(?:\+91|91|0)?[6-9]\d{9}$/, 'Enter a 10-digit Indian mobile number'));
export const emailRule = z.string().trim().pipe(z.email('Enter a valid email address'));
export const contactRule = z.string().trim().min(5, 'Enter your mobile number or email');
export const newPasswordRule = z.string().min(10, 'Use at least 10 characters').max(72, 'Use at most 72 characters');

/** Change this together with the notice on PrivacyPage and privacyVersion in the backend's authPolicy.ts. */
export const PRIVACY_VERSION = '2026-12-draft';

export const amountRule = z
  .string()
  .trim()
  .regex(/^\d{1,7}(\.\d{1,2})?$/, 'Enter an amount such as 45.50')
  .refine((value) => Number(value) > 0, 'Enter an amount above zero');
/** An empty field counts as zero. */
export const discountRule = z.string().trim().regex(/^(\d{1,7}(\.\d{1,2})?)?$/, 'Enter an amount such as 5.00');
export const percentRule = z
  .string()
  .trim()
  .regex(/^\d{1,3}(\.\d{1,2})?$/, 'Enter a number such as 5')
  .transform(Number)
  .refine((value) => value <= 100, 'Enter at most 100');
export const countRule = z.string().trim().regex(/^\d{1,5}$/, 'Enter a whole number').transform(Number);
