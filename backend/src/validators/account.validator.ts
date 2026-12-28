import { z } from 'zod';
import { email, fullName, id, phone } from './common.js';

const currentPassword = z.string().max(200).optional();

export const profileBody = z.strictObject({ fullName });
export const contactChangeBody = z
  .strictObject({ email: email.optional(), phone: phone.optional(), currentPassword })
  .refine((value) => (value.email === undefined) !== (value.phone === undefined), 'Send either a new email or a new mobile number');
export const contactConfirmBody = z.strictObject({ challengeId: id, code: z.string().regex(/^\d{6}$/, 'Enter the 6 digits') });
export const closeAccountBody = z.strictObject({ currentPassword });

export type ProfileBody = z.infer<typeof profileBody>;
export type ContactChangeBody = z.infer<typeof contactChangeBody>;
export type ContactConfirmBody = z.infer<typeof contactConfirmBody>;
export type CloseAccountBody = z.infer<typeof closeAccountBody>;
