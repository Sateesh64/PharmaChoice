import { Link } from 'react-router-dom';
import type { Delivery } from '../../types/rider';
import { formatDateTime, formatMoney } from '../../utils/format';
import { StatusBadge } from '../common/StatusBadge';

/** One delivery in a list. */
export function DeliveryLink({ delivery }: { delivery: Delivery }) {
  const badge =
    delivery.status === 'completed'
      ? ({ tone: 'good', label: 'Completed' } as const)
      : delivery.status === 'accepted'
        ? ({ tone: 'wait', label: delivery.orderStatusLabel ?? 'In progress' } as const)
        : ({ tone: 'bad', label: 'Given up' } as const);
  return (
    <Link to={`/rider/deliveries/${delivery.id}`} className="flex flex-col gap-1.5 panel p-4 panel-link">
      <span className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-semibold whitespace-nowrap">{delivery.requestNumber}</span>
        <StatusBadge tone={badge.tone}>{badge.label}</StatusBadge>
      </span>
      <span>
        {delivery.pharmacy.name} to {delivery.dropArea}
      </span>
      {delivery.reason ? <span className="text-sm">{delivery.reason}</span> : null}
      <span className="text-sm text-muted">
        {delivery.status === 'released' ? '' : `${formatMoney(delivery.earning)}, `}
        {formatDateTime(delivery.endedAt ?? delivery.createdAt)}
      </span>
    </Link>
  );
}
