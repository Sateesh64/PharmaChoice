import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { addStock, editStock, saveBatch } from '../../services/pharmacy.service';
import type { Medicine } from '../../types/customer';
import type { StockItem } from '../../types/pharmacy';
import { useSubmit } from '../../utils/forms';
import { amountRule, countRule, percentRule } from '../../utils/validation';
import { Button } from '../common/Button';
import { ErrorState } from '../common/ErrorState';
import { TextField } from '../forms/TextField';
import { Dialog } from '../modals/Dialog';

const priceSchema = z
  .object({ mrp: amountRule, price: amountRule, taxPercent: percentRule, lowStockAt: countRule, isAvailable: z.boolean() })
  .refine((value) => Number(value.price) <= Number(value.mrp), { path: ['price'], message: 'The price cannot be above the MRP' });

interface StockDialogProps {
  medicine: Medicine;
  /** Left out when the medicine is not listed yet. */
  item?: StockItem | undefined;
  onSaved: () => void;
  onClose: () => void;
}

export function StockDialog({ medicine, item, onSaved, onClose }: StockDialogProps) {
  const form = useForm({
    resolver: zodResolver(priceSchema),
    defaultValues: {
      mrp: item?.mrp ?? '',
      price: item?.price ?? '',
      taxPercent: String(item?.taxPercent ?? 5),
      lowStockAt: String(item?.lowStockAt ?? 10),
      isAvailable: item?.isAvailable ?? true,
    },
  });
  const { errors } = form.formState;
  const { onSubmit, error, busy } = useSubmit(form, async (values) => {
    await (item ? editStock(item.id, values) : addStock({ ...values, medicineId: medicine.id, batches: [] }));
    onSaved();
    onClose();
  });
  return (
    <Dialog title={`${medicine.brandName} ${medicine.strength}`} onClose={onClose}>
      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
        <p className="text-sm text-muted">Prices are for one {medicine.packSize}, with tax included.</p>
        <div className="grid grid-cols-2 gap-3">
          <TextField label="MRP in ₹" inputMode="decimal" error={errors.mrp?.message} {...form.register('mrp')} />
          <TextField label="Your price in ₹" inputMode="decimal" error={errors.price?.message} {...form.register('price')} />
          <TextField label="GST in %" inputMode="decimal" error={errors.taxPercent?.message} {...form.register('taxPercent')} />
          <TextField label="Warn me at" inputMode="numeric" error={errors.lowStockAt?.message} {...form.register('lowStockAt')} />
        </div>
        <label className="flex min-h-11 items-center gap-3">
          <input type="checkbox" className="size-5" {...form.register('isAvailable')} />
          Show customers that I sell this
        </label>
        {error ? <ErrorState error={error} /> : null}
        <Button type="submit" disabled={busy}>
          {item ? 'Save' : 'Add to my stock list'}
        </Button>
      </form>
    </Dialog>
  );
}

const batchSchema = z.object({
  batchNumber: z.string().trim().min(1, 'Enter the batch number'),
  expiresOn: z.string().min(1, 'Enter the expiry date'),
  quantity: countRule,
});

/** Counting a batch again replaces its earlier number, so the list matches the shelf. */
export function BatchDialog({ item, onSaved, onClose }: { item: StockItem; onSaved: () => void; onClose: () => void }) {
  const form = useForm({ resolver: zodResolver(batchSchema), defaultValues: { batchNumber: '', expiresOn: '', quantity: '' } });
  const { errors } = form.formState;
  const { onSubmit, error, busy } = useSubmit(form, async (values) => {
    await saveBatch(item.id, values);
    onSaved();
    onClose();
  });
  return (
    <Dialog title={`Batch of ${item.medicine.brandName}`} onClose={onClose}>
      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
        <p className="text-sm text-muted">Use the same batch number again to correct its count. A count of 0 removes the batch.</p>
        <TextField label="Batch number" error={errors.batchNumber?.message} {...form.register('batchNumber')} />
        <TextField label="Expiry date" type="date" error={errors.expiresOn?.message} {...form.register('expiresOn')} />
        <TextField label="Packs on the shelf" inputMode="numeric" error={errors.quantity?.message} {...form.register('quantity')} />
        {error ? <ErrorState error={error} /> : null}
        <Button type="submit" disabled={busy}>
          Save batch
        </Button>
      </form>
    </Dialog>
  );
}
