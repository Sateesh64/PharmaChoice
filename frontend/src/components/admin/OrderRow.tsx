import { Link } from 'react-router-dom';
import type { OrderSummary } from '../../types/admin';
import { formatDateTime, formatMoney } from '../../utils/format';
import { StatusBadge } from '../common/StatusBadge';
import { toneOf } from '../customer/RequestCard';

export function OrderRow({ order }: { order: OrderSummary }) {
  return (
    <>
      <span className="flex flex-wrap items-center justify-between gap-2">
        <Link to={`/admin/orders/${order.id}`} className="flex min-h-11 items-center whitespace-nowrap text-link">
          {order.requestNumber}
        </Link>
        <span className="flex flex-wrap items-center gap-3">
          {order.total ? <span className="font-semibold">{formatMoney(order.total)}</span> : null}
          <StatusBadge tone={order.needsAttention ? 'bad' : toneOf(order.status)}>{order.needsAttention && order.status === 'paid' ? 'Paid, no rider found' : order.statusLabel}</StatusBadge>
        </span>
      </span>
      <span>
        {order.customerName}, {order.district}. {order.pharmacyName ?? (order.selectionMode === 'nearby' ? 'No nearby pharmacy yet' : 'No pharmacy yet')}
      </span>
      <span className="text-sm text-muted">
        Sent {formatDateTime(order.createdAt)}. This status since {formatDateTime(order.statusChangedAt)}.
      </span>
    </>
  );
}
