import { Link } from 'react-router-dom';
import { complaintCategories, type AdminComplaintSummary, type ComplaintPriority, type ComplaintStatus } from '../../types/support';
import { formatDateTime } from '../../utils/format';
import { StatusBadge } from '../common/StatusBadge';

type Tone = 'good' | 'wait' | 'bad';
export const statusWords: Record<ComplaintStatus, { label: string; tone: Tone }> = {
  open: { label: 'New', tone: 'wait' },
  in_progress: { label: 'In work', tone: 'wait' },
  waiting_for_user: { label: 'Waiting for an answer', tone: 'wait' },
  resolved: { label: 'Resolved', tone: 'good' },
  closed: { label: 'Closed', tone: 'good' },
};
export const priorityWords: Record<ComplaintPriority, string> = { normal: 'Normal', high: 'High', urgent: 'Urgent' };

/** The person who complained reads that the answer is theirs. */
export const statusFor = (status: ComplaintStatus, isAdmin: boolean) =>
  status === 'waiting_for_user' && !isAdmin ? { label: 'Waiting for your answer', tone: 'bad' as Tone } : statusWords[status];

export function ComplaintHead({ complaint, to, isAdmin = true }: { complaint: AdminComplaintSummary; to: string; isAdmin?: boolean }) {
  const { label, tone } = statusFor(complaint.status, isAdmin);
  return (
    <>
      <span className="flex flex-wrap items-center justify-between gap-2">
        <Link to={to} className="flex min-h-11 items-center text-link">
          {complaint.subject}
        </Link>
        <span className="flex flex-wrap gap-2">
          {isAdmin && complaint.priority !== 'normal' ? <StatusBadge tone={complaint.priority === 'urgent' ? 'bad' : 'wait'}>{priorityWords[complaint.priority]}</StatusBadge> : null}
          <StatusBadge tone={tone}>{label}</StatusBadge>
        </span>
      </span>
      <span className="text-sm text-muted">
        {[complaintCategories[complaint.category], complaint.requestNumber && `order ${complaint.requestNumber}`].filter(Boolean).join(', ')}
        {complaint.raisedBy ? `. From ${complaint.raisedBy.name} (${complaint.raisedBy.role})` : ''}. {formatDateTime(complaint.createdAt)}
        {complaint.assignedTo ? `. Assigned to ${complaint.assignedTo.name}` : ''}
      </span>
    </>
  );
}
