import { useQuery } from '@tanstack/react-query';
import { useParams } from 'react-router-dom';
import { AccountBadge, SuspendButton } from '../../components/admin/AccountStatus';
import { OrderRow } from '../../components/admin/OrderRow';
import { BackLink } from '../../components/common/BackLink';
import { Card } from '../../components/common/Card';
import { EmptyState } from '../../components/common/EmptyState';
import { QueryState } from '../../components/common/QueryState';
import { getCustomer } from '../../services/management.service';
import { formatDateTime, formatMoney, formatPhone } from '../../utils/format';

export function CustomerPage() {
  const { userId = '' } = useParams();
  // Each reading is written to the log, so this page does not reload by itself.
  const customer = useQuery({ queryKey: ['admin', 'customer', userId], queryFn: ({ signal }) => getCustomer(userId, signal), refetchOnWindowFocus: false });
  return (
    <>
      <BackLink to="/admin/customers">All customers</BackLink>
      <QueryState query={customer} label="Loading the customer">
        {({ user, totals, requests }) => (
          <>
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="page-title">{user.fullName}</h1>
              <AccountBadge status={user.status} />
            </div>
            <Card>
              <p>
                {user.phone ? `${formatPhone(user.phone)}${user.phoneVerified ? '' : ' (not confirmed)'}` : 'No mobile number'}
                {user.email ? `, ${user.email}${user.emailVerified ? '' : ' (not confirmed)'}` : ''}
              </p>
              <p className="text-muted">Customer since {formatDateTime(user.createdAt)}</p>
              <p>
                {totals.requests} requests, {totals.delivered} delivered, {totals.cancelled} cancelled, {totals.complaints} complaints. Paid {formatMoney(totals.paid)}, refunded{' '}
                {formatMoney(totals.refunded)}.
              </p>
              <span>
                <SuspendButton user={user} />
              </span>
            </Card>
            <h2 className="section-title">{requests.length === 50 ? 'The last 50 orders' : 'Orders'}</h2>
            {requests.length ? (
              <ul className="flex flex-col gap-3">
                {requests.map((order) => (
                  <li key={order.id} className="flex flex-col gap-2 panel p-4">
                    <OrderRow order={order} />
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState icon="orders">No orders yet.</EmptyState>
            )}
          </>
        )}
      </QueryState>
    </>
  );
}
