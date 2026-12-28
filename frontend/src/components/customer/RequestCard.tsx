import { Link } from 'react-router-dom';
import type { RequestSummary } from '../../types/customer';
import { formatDateTime } from '../../utils/format';
import { StatusBadge } from '../common/StatusBadge';

const good = ['delivered', 'paid', 'collected'];
const bad = ['cancelled', 'returned', 'delivery_failed', 'pharmacy_declined', 'no_pharmacy_found'];
export const toneOf = (status: string) => (good.includes(status) ? 'good' : bad.includes(status) ? 'bad' : 'wait');

export function RequestCard({ request }: { request: RequestSummary }) {
  return (
    <Link
      to={`/customer/requests/${request.id}`}
      className="flex flex-col gap-2 panel p-4 panel-link"
    >
      <span className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-lg font-bold whitespace-nowrap">{request.requestNumber}</span>
        <StatusBadge tone={toneOf(request.status)}>{request.statusLabel}</StatusBadge>
      </span>
      <span>{request.items.map((item) => item.medicineName).join(', ')}</span>
      <span className="text-sm text-muted">{formatDateTime(request.createdAt)}</span>
    </Link>
  );
}
