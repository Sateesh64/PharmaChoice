import type { BusinessDocument } from '../../types/pharmacy';
import { StatusBadge } from '../common/StatusBadge';

export function DocumentBadge({ document }: { document: Pick<BusinessDocument, 'status' | 'isExpired'> }) {
  if (document.isExpired) return <StatusBadge tone="bad">Expired</StatusBadge>;
  if (document.status === 'approved') return <StatusBadge tone="good">Approved</StatusBadge>;
  if (document.status === 'rejected') return <StatusBadge tone="bad">Rejected</StatusBadge>;
  return <StatusBadge tone="wait">Not checked yet</StatusBadge>;
}
