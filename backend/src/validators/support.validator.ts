import { z } from 'zod';
import { supportPolicy } from '../config/supportPolicy.js';
import { complaintCategories, complaintPriorities, complaintStatuses } from '../repositories/complaint.repository.js';
import { id, offsetCursor, optionalText, requiredText } from './common.js';

const limit = z.coerce.number().int().min(1).max(50).default(20);
const message = requiredText(2000, 'Write a message');

// ---------------------------------------------------------------- Complaints

export const complaintPage = z.strictObject({ cursor: offsetCursor, limit });
export const complaintBody = z.strictObject({
  category: z.enum(complaintCategories),
  subject: requiredText(160, 'Say in a few words what it is about'),
  message,
  requestId: id.optional(),
  fileIds: z.array(id).max(supportPolicy.filesPerComplaint, `Add at most ${supportPolicy.filesPerComplaint} files`).default([]),
});
export const complaintParams = z.strictObject({ complaintId: id });
export const complaintReplyBody = z.strictObject({ body: message, fileId: id.optional(), isInternal: z.boolean().default(false) });
export const adminComplaintQuery = z.strictObject({
  status: z.enum([...complaintStatuses, 'unfinished']).optional(),
  priority: z.enum(complaintPriorities).optional(),
  cursor: offsetCursor,
  limit,
});
export const complaintEditBody = z.strictObject({
  assignedTo: id.optional(),
  priority: z.enum(complaintPriorities).optional(),
  status: z.enum(['in_progress', 'waiting_for_user', 'resolved', 'closed']).optional(),
  resolution: requiredText(1000, 'Write how it was resolved').optional(),
});

// ---------------------------------------------------------------- Reviews

const subject = z.enum(['pharmacy', 'rider']);
export const reviewBody = z.strictObject({ subject, rating: z.number().int().min(1, 'Choose 1 to 5 stars').max(5), comment: optionalText(500) });
export const adminReviewQuery = z.strictObject({ rating: z.coerce.number().int().min(1).max(5).optional(), subject: subject.optional(), cursor: offsetCursor, limit });
export const reviewParams = z.strictObject({ reviewId: z.string().regex(/^[1-9]\d{0,15}$/, 'Is not valid') });
export const reviewHideBody = z.strictObject({ isHidden: z.boolean(), reason: requiredText(200, 'Enter a reason') });
export const pharmacyParams = z.strictObject({ pharmacyId: id });
