import type { Role } from './auth';

export const complaintCategories = {
  wrong_medicine: 'Wrong medicine',
  missing_medicine: 'Medicine missing',
  damaged: 'Damaged package',
  expired_medicine: 'Expired medicine',
  late: 'Too late',
  behaviour: 'How somebody behaved',
  payment: 'Payment or refund',
  safety: 'Danger to health',
  other: 'Something else',
};
export type ComplaintCategory = keyof typeof complaintCategories;
export type ComplaintStatus = 'open' | 'in_progress' | 'waiting_for_user' | 'resolved' | 'closed';
export type ComplaintPriority = 'normal' | 'high' | 'urgent';

export interface ComplaintSummary {
  id: string;
  category: ComplaintCategory;
  subject: string;
  priority: ComplaintPriority;
  status: ComplaintStatus;
  createdAt: string;
  updatedAt: string;
  requestId?: string;
  requestNumber?: string;
  resolution?: string;
}

/** The last two are sent to administrators only. */
export interface AdminComplaintSummary extends ComplaintSummary {
  raisedBy?: { name: string; role: Role; phone: string | null; email: string | null };
  assignedTo?: { id: string; name: string };
}

export interface Complaint extends AdminComplaintSummary {
  messages: { id: string; senderRole: Role; senderName: string; body: string; createdAt: string; fileId?: string; isInternal?: boolean }[];
  canReply: boolean;
}

export interface NewComplaint {
  category: ComplaintCategory;
  subject: string;
  message: string;
  requestId?: string;
  fileIds: string[];
}

export interface ComplaintChange {
  assignedTo?: string;
  priority?: ComplaintPriority;
  status?: Exclude<ComplaintStatus, 'open'>;
  resolution?: string;
}
