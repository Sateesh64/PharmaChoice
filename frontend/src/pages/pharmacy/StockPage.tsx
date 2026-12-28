import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Button } from '../../components/common/Button';
import { LoadMore } from '../../components/common/LoadMore';
import { EmptyState } from '../../components/common/EmptyState';
import { QueryState } from '../../components/common/QueryState';
import { StatusBadge } from '../../components/common/StatusBadge';
import { SelectField } from '../../components/forms/SelectField';
import { TextField } from '../../components/forms/TextField';
import { ConfirmDialog } from '../../components/modals/ConfirmDialog';
import { FindMedicineDialog, ProposeMedicineDialog } from '../../components/pharmacy/AddMedicineDialog';
import { BatchDialog, StockDialog } from '../../components/pharmacy/StockDialog';
import { useDebounced } from '../../hooks/useDebounced';
import { getStock, removeStock } from '../../services/pharmacy.service';
import type { Medicine } from '../../types/customer';
import type { StockItem } from '../../types/pharmacy';
import { formatDate, formatMoney } from '../../utils/format';

type Open =
  | { kind: 'find' | 'propose' }
  | { kind: 'add'; medicine: Medicine }
  | { kind: 'edit' | 'batch' | 'remove'; item: StockItem };

function Row({ item, onOpen }: { item: StockItem; onOpen: (open: Open) => void }) {
  const { medicine } = item;
  const name = `${medicine.brandName} ${medicine.strength}`;
  return (
    <li className="flex flex-col gap-3 py-4 lg:flex-row lg:items-center lg:justify-between">
      <div className="flex min-w-0 flex-col items-start gap-1">
        <span className="font-semibold">{name}</span>
        <span className="text-sm text-muted">
          {medicine.genericName}, {medicine.packSize}. {formatMoney(item.price)}, MRP {formatMoney(item.mrp)}
        </span>
        <span className="flex flex-wrap items-center gap-2">
          <StatusBadge tone={item.stock > item.lowStockAt ? 'good' : 'bad'}>{item.stock ? `${item.stock} in stock` : 'Out of stock'}</StatusBadge>
          {item.isAvailable ? null : <StatusBadge tone="wait">Hidden from customers</StatusBadge>}
        </span>
        {item.batches.length ? (
          <ul className="text-sm text-muted">
            {item.batches.map((batch) => (
              <li key={batch.batchNumber} className={batch.isExpired ? 'text-bad-ink' : ''}>
                Batch {batch.batchNumber}: {batch.quantity}, {batch.isExpired ? 'expired' : 'expires'} {formatDate(batch.expiresOn)}
              </li>
            ))}
          </ul>
        ) : null}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button look="secondary" aria-label={`Count a batch of ${name}`} onClick={() => onOpen({ kind: 'batch', item })}>
          Count
        </Button>
        <Button look="secondary" aria-label={`Edit ${name}`} onClick={() => onOpen({ kind: 'edit', item })}>
          Edit
        </Button>
        <Button look="danger" aria-label={`Remove ${name}`} onClick={() => onOpen({ kind: 'remove', item })}>
          Remove
        </Button>
      </div>
    </li>
  );
}

export function StockPage() {
  const queryClient = useQueryClient();
  const [params, setParams] = useSearchParams();
  const [text, setText] = useState('');
  const [open, setOpen] = useState<Open>();
  const q = useDebounced(text.trim());
  const filter = params.get('show') ?? '';
  const stock = useInfiniteQuery({
    queryKey: ['stock', q, filter],
    queryFn: ({ pageParam, signal }) => getStock({ ...(q ? { q } : {}), ...(filter ? { filter } : {}), ...(pageParam ? { cursor: pageParam } : {}) }, signal),
    initialPageParam: '',
    getNextPageParam: (page) => page.nextCursor,
  });
  const refresh = () => void queryClient.invalidateQueries({ queryKey: ['stock'] });
  const close = () => setOpen(undefined);

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="page-title">Stock</h1>
        <Button onClick={() => setOpen({ kind: 'find' })}>Add a medicine</Button>
      </div>
      <p className="text-muted">Customers see which medicines you sell, never the count. You confirm each order in your quotation.</p>
      <div className="grid gap-3 sm:grid-cols-[1fr_14rem]">
        <TextField label="Search your stock" type="search" value={text} onChange={(event) => setText(event.target.value)} />
        <SelectField label="Show" value={filter} onChange={(event) => setParams(event.target.value ? { show: event.target.value } : {}, { replace: true })}>
          <option value="">Everything</option>
          <option value="low">Low or out of stock</option>
          <option value="expiring">Expired or expiring soon</option>
          <option value="unavailable">Hidden from customers</option>
        </SelectField>
      </div>
      <QueryState query={stock} label="Loading your stock">
        {({ pages }) => {
          const items = pages.flatMap((page) => page.items);
          return items.length ? (
            <ul className="flex flex-col divide-y divide-line panel px-4">
              {items.map((item) => (
                <Row key={item.id} item={item} onOpen={setOpen} />
              ))}
            </ul>
          ) : (
            <EmptyState icon="stock">{q || filter ? 'Nothing in your stock matches this.' : 'Your list is empty. Add the medicines you sell, so customers can find you.'}</EmptyState>
          );
        }}
      </QueryState>
      <LoadMore query={stock} />

      {open?.kind === 'find' ? (
        <FindMedicineDialog onChosen={(medicine) => setOpen({ kind: 'add', medicine })} onMissing={() => setOpen({ kind: 'propose' })} onClose={close} />
      ) : null}
      {open?.kind === 'propose' ? <ProposeMedicineDialog onClose={close} /> : null}
      {open?.kind === 'add' ? <StockDialog medicine={open.medicine} onSaved={refresh} onClose={close} /> : null}
      {open?.kind === 'edit' ? <StockDialog medicine={open.item.medicine} item={open.item} onSaved={refresh} onClose={close} /> : null}
      {open?.kind === 'batch' ? <BatchDialog item={open.item} onSaved={refresh} onClose={close} /> : null}
      {open?.kind === 'remove' ? (
        <ConfirmDialog
          title={`Remove ${open.item.medicine.brandName}?`}
          message="Customers will no longer find it at your pharmacy. Earlier quotations stay as they are."
          confirmLabel="Remove"
          onConfirm={async () => {
            await removeStock(open.item.id);
            refresh();
          }}
          onClose={close}
        />
      ) : null}
    </>
  );
}
