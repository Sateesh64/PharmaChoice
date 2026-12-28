import { useInfiniteQuery } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import { LoadMore } from '../../components/common/LoadMore';
import { EmptyState } from '../../components/common/EmptyState';
import { QueryState } from '../../components/common/QueryState';
import { StatusBadge } from '../../components/common/StatusBadge';
import { SelectField } from '../../components/forms/SelectField';
import { quotationStatus } from '../../components/pharmacy/quotationStatus';
import { getQuotations } from '../../services/pharmacy.service';
import { formatDateTime, formatMoney } from '../../utils/format';

export function QuotationsPage() {
  const [params, setParams] = useSearchParams();
  const status = params.get('status') ?? '';
  const quotations = useInfiniteQuery({
    queryKey: ['inbox', 'quotations', status],
    queryFn: ({ pageParam, signal }) => getQuotations({ ...(status ? { status } : {}), ...(pageParam ? { cursor: pageParam } : {}) }, signal),
    initialPageParam: '',
    getNextPageParam: (page) => page.nextCursor,
  });
  return (
    <>
      <h1 className="page-title">Quotations</h1>
      <div className="max-w-xs">
        <SelectField label="Show" value={status} onChange={(event) => setParams(event.target.value ? { status: event.target.value } : {}, { replace: true })}>
          <option value="">All</option>
          {Object.entries(quotationStatus).map(([value, { label }]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </SelectField>
      </div>
      <QueryState query={quotations} label="Loading your quotations">
        {({ pages }) => {
          const list = pages.flatMap((page) => page.items);
          return list.length ? (
            <ul className="flex flex-col gap-3">
              {list.map((quotation) => (
                <li key={quotation.id}>
                  <Link to={`/pharmacy/requests/${quotation.requestId}`} className="flex flex-col gap-2 panel p-4 panel-link">
                    <span className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold whitespace-nowrap">
                        {quotation.requestNumber}
                        {quotation.version > 1 ? `, version ${quotation.version}` : ''}
                      </span>
                      <StatusBadge tone={quotationStatus[quotation.status].tone}>{quotationStatus[quotation.status].label}</StatusBadge>
                    </span>
                    <span className="flex justify-between gap-3">
                      <span>{quotation.items.map((line) => line.medicineName).join(', ')}</span>
                      <span className="font-semibold whitespace-nowrap">{formatMoney(quotation.grandTotal)}</span>
                    </span>
                    {quotation.submittedAt ? <span className="text-sm text-muted">Sent {formatDateTime(quotation.submittedAt)}</span> : null}
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState icon="quotation">No quotations here yet.</EmptyState>
          );
        }}
      </QueryState>
      <LoadMore query={quotations} />
    </>
  );
}
