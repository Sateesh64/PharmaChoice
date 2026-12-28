import { useInfiniteQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { LoadMore } from '../../components/common/LoadMore';
import { EmptyState } from '../../components/common/EmptyState';
import { QueryState } from '../../components/common/QueryState';
import { StatusBadge } from '../../components/common/StatusBadge';
import { SelectField } from '../../components/forms/SelectField';
import { TextField } from '../../components/forms/TextField';
import { businessStatus } from '../../components/pharmacy/businessStatus';
import { useDebounced } from '../../hooks/useDebounced';
import { getPharmacies } from '../../services/admin.service';

export function PharmaciesPage() {
  const [params, setParams] = useSearchParams();
  const [text, setText] = useState('');
  const q = useDebounced(text.trim());
  const status = params.get('status') ?? '';
  const pharmacies = useInfiniteQuery({
    queryKey: ['admin', 'pharmacies', 'list', q, status],
    queryFn: ({ pageParam, signal }) => getPharmacies({ ...(q ? { q } : {}), ...(status ? { status } : {}), ...(pageParam ? { cursor: pageParam } : {}) }, signal),
    initialPageParam: '',
    getNextPageParam: (page) => page.nextCursor,
  });
  return (
    <>
      <h1 className="page-title">Pharmacies</h1>
      <div className="grid gap-3 sm:grid-cols-[1fr_14rem]">
        <TextField label="Search by name, owner or licence number" type="search" value={text} onChange={(event) => setText(event.target.value)} />
        <SelectField label="Show" value={status} onChange={(event) => setParams(event.target.value ? { status: event.target.value } : {}, { replace: true })}>
          <option value="">All</option>
          {Object.entries(businessStatus).map(([value, { label }]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </SelectField>
      </div>
      <QueryState query={pharmacies} label="Loading pharmacies">
        {({ pages }) => {
          const list = pages.flatMap((page) => page.items);
          return list.length ? (
            <ul className="flex flex-col divide-y divide-line panel px-4">
              {list.map((pharmacy) => (
                <li key={pharmacy.id} className="flex flex-wrap items-center justify-between gap-3 py-3.5">
                  <div className="flex flex-col gap-0.5">
                    <Link to={`/admin/pharmacies/${pharmacy.id}`} className="flex min-h-11 items-center text-link">
                      {pharmacy.name}
                    </Link>
                    <span className="text-sm text-muted">
                      {pharmacy.ownerName}, {pharmacy.line2 ?? pharmacy.city} {pharmacy.pincode}
                    </span>
                  </div>
                  <StatusBadge tone={businessStatus[pharmacy.verificationStatus].tone}>{businessStatus[pharmacy.verificationStatus].label}</StatusBadge>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState icon="store">No pharmacy matches this.</EmptyState>
          );
        }}
      </QueryState>
      <LoadMore query={pharmacies} />
    </>
  );
}
