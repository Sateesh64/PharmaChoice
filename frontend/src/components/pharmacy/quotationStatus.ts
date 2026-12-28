import type { QuotationStatus } from '../../types/customer';

export const quotationStatus: Record<QuotationStatus, { label: string; tone: 'good' | 'wait' | 'bad' }> = {
  draft: { label: 'Not sent yet', tone: 'wait' },
  submitted: { label: 'Waiting for the customer', tone: 'wait' },
  accepted: { label: 'Accepted', tone: 'good' },
  rejected: { label: 'Rejected', tone: 'bad' },
  expired: { label: 'Time ran out', tone: 'bad' },
  superseded: { label: 'Replaced by a newer version', tone: 'wait' },
  withdrawn: { label: 'Withdrawn', tone: 'bad' },
};
