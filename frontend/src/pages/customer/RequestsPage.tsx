import { useInfiniteQuery } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import { LoadMore } from '../../components/common/LoadMore';
import { QueryState } from '../../components/common/QueryState';
import { RequestCard } from '../../components/customer/RequestCard';
import { SelectField } from '../../components/forms/SelectField';
import { getRequests } from '../../services/customer.service';

export function RequestsPage() {
  const [params, setParams] = useSearchParams();
  const asked = params.get('show');
  const status = asked === 'active' || asked === 'finished' ? asked : undefined;
  const requests = useInfiniteQuery({
    queryKey: ['requests', status ?? 'all'],
    queryFn: ({ pageParam, signal }) => getRequests({ ...(status ? { status } : {}), ...(pageParam ? { cursor: pageParam } : {}) }, signal),
    initialPageParam: '',
    getNextPageParam: (page) => page.nextCursor,
  });
  return (
    <>
      <h1 className="page-title">Your orders</h1>
      <SelectField label="Show" value={status ?? ''} onChange={(event) => setParams(event.target.value ? { show: event.target.value } : {}, { replace: true })}>
        <option value="">All</option>
        <option value="active">In progress</option>
        <option value="finished">Finished</option>
      </SelectField>
      <QueryState query={requests} label="Loading your orders">
        {({ pages }) => {
          const items = pages.flatMap((page) => page.items);
          return items.length ? (
            items.map((request) => <RequestCard key={request.id} request={request} />)
          ) : (
            <p className="text-muted">
              Nothing here yet.{' '}
              <Link to="/customer/medicines" className="text-link">
                Find medicines
              </Link>
            </p>
          );
        }}
      </QueryState>
      <LoadMore query={requests} />
    </>
  );
}
