import { zodResolver } from '@hookform/resolvers/zod';
import { useQuery } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { getServiceAreas } from '../../services/customer.service';
import { addCommissionRule, addFeeRule } from '../../services/finance.service';
import type { CommissionRule, FeeRule } from '../../types/finance';
import { useSubmit } from '../../utils/forms';
import { percentRule } from '../../utils/validation';
import { Button } from '../common/Button';
import { ErrorState } from '../common/ErrorState';
import { SelectField } from '../forms/SelectField';
import { TextField } from '../forms/TextField';
import { Dialog } from '../modals/Dialog';

const amount = z.string().trim().regex(/^\d{1,7}(\.\d{1,2})?$/, 'Enter an amount such as 45.50, or 0');
/** Empty means now. Otherwise the typed time is Indian time. */
const start = z.string().transform((value) => (value ? `${value}:00+05:30` : new Date().toISOString()));

const startField = { label: 'Starts on, in Indian time', type: 'datetime-local', hint: 'Leave empty to start now. Orders that already have a quotation do not change.' };

const feeSchema = z.object({
  areaName: z.string().min(1, 'Choose the area'),
  baseFee: amount,
  includedKm: z.string().trim().regex(/^\d{1,2}(\.\d{1,2})?$/, 'Enter kilometres such as 3').transform(Number),
  perKmFee: amount,
  platformFee: amount,
  serviceTaxPercent: percentRule,
  riderSharePercent: percentRule,
  effectiveFrom: start,
});

interface DialogProps<T> {
  /** The rule in force, to start from. */
  current?: T | undefined;
  onSaved: () => void;
  onClose: () => void;
}

export function FeeRuleDialog({ current, onSaved, onClose }: DialogProps<FeeRule>) {
  const areas = useQuery({ queryKey: ['service-areas'], queryFn: ({ signal }) => getServiceAreas(signal), staleTime: Infinity });
  const form = useForm({
    resolver: zodResolver(feeSchema),
    defaultValues: {
      areaName: current?.areaName ?? '',
      baseFee: current?.baseFee ?? '',
      includedKm: String(current?.includedKm ?? ''),
      perKmFee: current?.perKmFee ?? '',
      platformFee: current?.platformFee ?? '',
      serviceTaxPercent: String(current?.serviceTaxPercent ?? ''),
      riderSharePercent: String(current?.riderSharePercent ?? ''),
      effectiveFrom: '',
    },
  });
  const { errors } = form.formState;
  const { onSubmit, error, busy } = useSubmit(form, async (values) => {
    await addFeeRule(values);
    onSaved();
    onClose();
  });
  const names = new Set([...(current ? [current.areaName] : []), ...(areas.data ?? []).map(({ name }) => name)]);
  return (
    <Dialog title="New delivery fees" onClose={onClose}>
      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
        <SelectField label="Service area" error={errors.areaName?.message} {...form.register('areaName')}>
          <option value="">Choose</option>
          {[...names].map((name) => (
            <option key={name}>{name}</option>
          ))}
        </SelectField>
        <TextField label="Delivery fee in ₹" inputMode="decimal" error={errors.baseFee?.message} {...form.register('baseFee')} />
        <TextField label="Kilometres included" inputMode="decimal" error={errors.includedKm?.message} {...form.register('includedKm')} />
        <TextField label="For each further kilometre in ₹" inputMode="decimal" error={errors.perKmFee?.message} {...form.register('perKmFee')} />
        <TextField label="Platform fee in ₹" inputMode="decimal" error={errors.platformFee?.message} {...form.register('platformFee')} />
        <TextField label="Tax on fees in %" inputMode="decimal" error={errors.serviceTaxPercent?.message} {...form.register('serviceTaxPercent')} />
        <TextField label="Rider's share of the delivery fee in %" inputMode="decimal" error={errors.riderSharePercent?.message} {...form.register('riderSharePercent')} />
        <TextField {...startField} error={errors.effectiveFrom?.message} {...form.register('effectiveFrom')} />
        {error ? <ErrorState error={error} /> : null}
        <Button type="submit" disabled={busy}>
          Save new fees
        </Button>
      </form>
    </Dialog>
  );
}

const commissionSchema = z.object({ commissionPercent: percentRule, commissionTaxPercent: percentRule, effectiveFrom: start });

export function CommissionDialog({ current, pharmacy, onSaved, onClose }: DialogProps<CommissionRule> & { pharmacy?: { id: string; name: string } }) {
  const form = useForm({
    resolver: zodResolver(commissionSchema),
    defaultValues: {
      commissionPercent: String(current?.commissionPercent ?? ''),
      commissionTaxPercent: String(current?.commissionTaxPercent ?? ''),
      effectiveFrom: '',
    },
  });
  const { errors } = form.formState;
  const { onSubmit, error, busy } = useSubmit(form, async (values) => {
    await addCommissionRule({ ...values, ...(pharmacy ? { pharmacyId: pharmacy.id } : {}) });
    onSaved();
    onClose();
  });
  return (
    <Dialog title={pharmacy ? `Commission for ${pharmacy.name}` : 'New general commission'} onClose={onClose}>
      <p>{pharmacy ? 'This replaces the general commission for this pharmacy only.' : 'For every pharmacy without its own commission.'}</p>
      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
        <TextField label="Commission on medicines in %" inputMode="decimal" error={errors.commissionPercent?.message} {...form.register('commissionPercent')} />
        <TextField label="Tax on the commission in %" inputMode="decimal" error={errors.commissionTaxPercent?.message} {...form.register('commissionTaxPercent')} />
        <TextField {...startField} hint="Leave empty to start now. Orders that are already paid do not change." error={errors.effectiveFrom?.message} {...form.register('effectiveFrom')} />
        {error ? <ErrorState error={error} /> : null}
        <Button type="submit" disabled={busy}>
          Save commission
        </Button>
      </form>
    </Dialog>
  );
}
