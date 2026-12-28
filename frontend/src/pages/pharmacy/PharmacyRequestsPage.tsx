import { useInfiniteQuery } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import { LoadMore } from '../../components/common/LoadMore';
import { EmptyState } from '../../components/common/EmptyState';
import { QueryState } from '../../components/common/QueryState';
import { StatusBadge } from '../../components/common/StatusBadge';
import { Tabs } from '../../components/common/Tabs';
import { usePollEvery } from '../../context/LiveContext';
import { ApiError } from '../../services/apiClient';
import { getInbox } from '../../services/pharmacy.service';
import { inboxTabs, type InboxTab } from '../../types/pharmacy';
import { formatDateTime, formatDistance } from '../../utils/format';

const empty: Record<InboxTab, string> = {
  new: 'No new requests. This page checks again every 20 seconds.',
  working: 'You are not working on any request.',
  accepted: 'No quotation is waiting for payment.',
  paid: 'No paid orders.',
  completed: 'No completed orders yet.',
  closed: 'Nothing here.',
};

const preparation = { not_started: 'Not started yet', preparing: 'Being prepared', ready: 'Packed and ready' };

export function PharmacyRequestsPage() {
  const [params] = useSearchParams();
  const asked = params.get('tab') ?? '';
  const tab = asked in inboxTabs ? (asked as InboxTab) : 'new';
  const requests = useInfiniteQuery({
    queryKey: ['inbox', tab],
    queryFn: ({ pageParam, signal }) => getInbox({ tab, ...(pageParam ? { cursor: pageParam } : {}) }, signal),
    initialPageParam: '',
    getNextPageParam: (page) => page.nextCursor,
    refetchInterval: usePollEvery(20_000),
    retry: (count, error) => !(error instanceof ApiError && error.code === 'NO_PROFILE') && count < 1,
  });
  return (
    <>
      <h1 className="page-title">Requests</h1>
      <Tabs label="Kinds of requests" tabs={inboxTabs} current={tab} />
      <QueryState query={requests} label="Loading requests">
        {({ pages }) => {
          const list = pages.flatMap((page) => page.items);
          return list.length ? (
            <ul className="flex flex-col gap-3">
              {list.map((request) => (
                <li key={request.id}>
                  <Link to={`/pharmacy/requests/${request.id}`} className="flex flex-col gap-2 panel p-4 panel-link">
                    <span className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold whitespace-nowrap">{request.requestNumber}</span>
                      <StatusBadge tone={tab === 'closed' ? 'bad' : ['paid', 'completed'].includes(tab) ? 'good' : 'wait'}>{request.statusLabel}</StatusBadge>
                    </span>
                    <span>{request.medicines.map((medicine) => `${medicine.quantity} × ${medicine.medicineName}`).join(', ')}</span>
                    {request.preparationStatus ? <span className="font-semibold">{preparation[request.preparationStatus]}</span> : null}
                    {request.closedReason ? <span className="text-sm text-muted">{request.closedReason}</span> : null}
                    <span className="text-sm text-muted">
                      {formatDistance(request.distanceMeters)} away, {request.area}. {formatDateTime(request.createdAt)}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState icon="requests">{empty[tab]}</EmptyState>
          );
        }}
      </QueryState>
      <LoadMore query={requests} />
    </>
  );
}
