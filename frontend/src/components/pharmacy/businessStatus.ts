import type { VerificationStatus } from '../../types/pharmacy';

export const businessStatus: Record<VerificationStatus, { label: string; tone: 'good' | 'wait' | 'bad' }> = {
  draft: { label: 'Not sent for approval', tone: 'wait' },
  submitted: { label: 'Waiting for approval', tone: 'wait' },
  approved: { label: 'Approved', tone: 'good' },
  rejected: { label: 'Not approved', tone: 'bad' },
  suspended: { label: 'Suspended', tone: 'bad' },
};
