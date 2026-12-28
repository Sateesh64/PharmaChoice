import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Categories } from '../../components/admin/Categories';
import { MedicineDialog } from '../../components/admin/MedicineDialog';
import { Button } from '../../components/common/Button';
import { LoadMore } from '../../components/common/LoadMore';
import { EmptyState } from '../../components/common/EmptyState';
import { QueryState } from '../../components/common/QueryState';
import { StatusBadge } from '../../components/common/StatusBadge';
import { Tabs } from '../../components/common/Tabs';
import { MedicinePicture, RuleBadge } from '../../components/customer/medicineParts';
import { SelectField } from '../../components/forms/SelectField';
import { TextField } from '../../components/forms/TextField';
import { useDebounced } from '../../hooks/useDebounced';
import { getCatalogue } from '../../services/admin.service';
import type { CatalogueMedicine, MedicineStatus } from '../../types/admin';

const statuses: Record<MedicineStatus, { label: string; tone: 'good' | 'wait' | 'bad' }> = {
  pending_review: { label: 'Asked for', tone: 'wait' },
  active: { label: 'In the catalogue', tone: 'good' },
  archived: { label: 'Archived', tone: 'bad' },
};
/** The whole catalogue, with the medicines that pharmacies asked for. */
function Medicines() {
  const queryClient = useQueryClient();
  const [params, setParams] = useSearchParams();
  const [text, setText] = useState('');
  const [editing, setEditing] = useState<{ medicine?: CatalogueMedicine }>();
  const q = useDebounced(text.trim());
  const status = params.get('status') ?? '';
  const medicines = useInfiniteQuery({
    queryKey: ['admin', 'medicines', 'list', q, status],
    queryFn: ({ pageParam, signal }) => getCatalogue({ ...(q ? { q } : {}), ...(status ? { status } : {}), ...(pageParam ? { cursor: pageParam } : {}) }, signal),
    initialPageParam: '',
    getNextPageParam: (page) => page.nextCursor,
  });
  return (
    <>
      <Button className="self-start" onClick={() => setEditing({})}>
        Add a medicine
      </Button>
      <div className="grid gap-3 sm:grid-cols-[1fr_14rem]">
        <TextField label="Search by brand or generic name" type="search" value={text} onChange={(event) => setText(event.target.value)} />
        <SelectField label="Show" value={status} onChange={(event) => setParams(event.target.value ? { status: event.target.value } : {}, { replace: true })}>
          <option value="">All</option>
          {Object.entries(statuses).map(([value, { label }]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </SelectField>
      </div>
      <QueryState query={medicines} label="Loading medicines">
        {({ pages }) => {
          const list = pages.flatMap((page) => page.items);
          return list.length ? (
            <ul className="flex flex-col divide-y divide-line panel px-4">
              {list.map((medicine) => (
                <li key={medicine.id} className="flex items-center justify-between gap-3 py-3.5">
                  <MedicinePicture medicine={medicine} />
                  <div className="flex min-w-0 flex-1 flex-col items-start gap-1">
                    <span className="font-semibold">
                      {medicine.brandName} {medicine.strength}
                    </span>
                    <span className="text-sm text-muted">
                      {medicine.genericName}, {medicine.manufacturer}
                    </span>
                    <span className="flex flex-wrap gap-2">
                      <StatusBadge tone={statuses[medicine.status].tone}>{statuses[medicine.status].label}</StatusBadge>
                      <RuleBadge rule={medicine.prescriptionRule} />
                    </span>
                  </div>
                  <Button look="secondary" aria-label={`Edit ${medicine.brandName} ${medicine.strength}`} onClick={() => setEditing({ medicine })}>
                    Edit
                  </Button>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState icon="capsule">No medicine matches this.</EmptyState>
          );
        }}
      </QueryState>
      <LoadMore query={medicines} />
      {editing ? (
        <MedicineDialog medicine={editing.medicine} onSaved={() => void queryClient.invalidateQueries({ queryKey: ['admin', 'medicines'] })} onClose={() => setEditing(undefined)} />
      ) : null}
    </>
  );
}

const tabs = { medicines: 'Medicines', categories: 'Categories' };

export function CataloguePage() {
  const tab = useSearchParams()[0].get('tab') === 'categories' ? 'categories' : 'medicines';
  return (
    <>
      <h1 className="page-title">Medicines</h1>
      <Tabs label="Parts of the catalogue" tabs={tabs} current={tab} />
      {tab === 'categories' ? <Categories /> : <Medicines />}
    </>
  );
}
