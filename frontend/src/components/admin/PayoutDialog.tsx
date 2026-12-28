import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { markPaid } from '../../services/finance.service';
import type { Settlement } from '../../types/finance';
import { formatMoney, todayInIndia } from '../../utils/format';
import { useSubmit } from '../../utils/forms';
import { sumMoney } from '../../utils/money';
import { Button } from '../common/Button';
import { ErrorState } from '../common/ErrorState';
import { Notice } from '../common/Notice';
import { TextField } from '../forms/TextField';
import { kindWords } from '../finance/words';
import { Dialog } from '../modals/Dialog';
import { PayoutAccounts } from './PayoutAccounts';

const schema = z.object({
  bankReference: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{6,40}$/, 'Enter the UTR from the bank, letters and digits only'),
  paidOn: z.string().min(1, 'Enter the date'),
});

/** Records a transfer that was made at the bank. PharmaChoice itself sends no money. */
export function PayoutDialog({ settlements, onSaved, onClose }: { settlements: Settlement[]; onSaved: () => void; onClose: () => void }) {
  const [chosen, setChosen] = useState(() => new Set(settlements.map(({ id }) => id)));
  const first = settlements[0]!;
  const picked = settlements.filter(({ id }) => chosen.has(id));
  const total = sumMoney(picked.map(({ netAmount }) => netAmount));
  const form = useForm({ resolver: zodResolver(schema), defaultValues: { bankReference: '', paidOn: todayInIndia() } });
  const { errors } = form.formState;
  const { onSubmit, error, busy } = useSubmit(form, async (values) => {
    // The API adds it up again and refuses a different total.
    await markPaid({ ...values, settlementIds: picked.map(({ id }) => id), expectedTotal: total });
    onSaved();
    onClose();
  });
  const toggle = (id: string) => {
    const next = new Set(chosen);
    if (!next.delete(id)) next.add(id);
    setChosen(next);
  };
  return (
    <Dialog title={`Payout to ${first.payeeName}`} onClose={onClose}>
      {settlements.some(({ isTest }) => isTest) ? <Notice tone="wait">Some of these come from test payments. Do not transfer real money for them.</Notice> : null}
      <fieldset className="flex flex-col">
        <legend className="text-sm font-semibold">Orders in this payout</legend>
        {settlements.map((settlement) => (
          <label key={settlement.id} className="flex min-h-11 items-center gap-3">
            <input type="checkbox" className="size-5 shrink-0" checked={chosen.has(settlement.id)} onChange={() => toggle(settlement.id)} />
            <span className="flex-1">
              {settlement.requestNumber}
              {settlement.kind === 'adjustment' ? `, ${kindWords.adjustment.toLowerCase()}` : ''}
            </span>
            {formatMoney(settlement.netAmount)}
          </label>
        ))}
      </fieldset>
      <p className="text-lg font-semibold">To transfer: {formatMoney(total)}</p>
      <PayoutAccounts payee={{ role: first.payeeRole, id: first.payeeId }} />
      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
        <p>Make the transfer at your bank first. Then record it here.</p>
        <TextField label="Bank reference (UTR)" error={errors.bankReference?.message} {...form.register('bankReference')} />
        <TextField label="Date of the transfer" type="date" max={todayInIndia()} error={errors.paidOn?.message} {...form.register('paidOn')} />
        {error ? <ErrorState error={error} /> : null}
        <Button type="submit" disabled={busy || !picked.length}>
          Record as paid
        </Button>
      </form>
    </Dialog>
  );
}
