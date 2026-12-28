import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import type { PayoutAccount, Payouts } from '../../types/finance';
import { formatMoney } from '../../utils/format';
import { useSubmit } from '../../utils/forms';
import { Button } from '../common/Button';
import { Card } from '../common/Card';
import { ErrorState } from '../common/ErrorState';
import { IconTile } from '../common/Icon';
import { StatusBadge } from '../common/StatusBadge';
import { TextField } from '../forms/TextField';
import { Dialog } from '../modals/Dialog';
import { accountWords } from './words';

const schema = z
  .object({
    accountHolder: z.string().trim().min(2, 'Enter the name on the account'),
    accountNumber: z.string().trim().regex(/^\d{9,18}$/, 'Enter 9 to 18 digits'),
    repeated: z.string().trim(),
    ifsc: z.string().trim().toUpperCase().regex(/^[A-Z]{4}0[A-Z0-9]{6}$/, 'Enter the 11 characters, such as HDFC0001234'),
  })
  .refine((value) => value.accountNumber === value.repeated, { path: ['repeated'], message: 'The two numbers are different' });

export interface AccountBody {
  accountHolder: string;
  accountNumber: string;
  ifsc: string;
}
interface DialogProps {
  save: (body: AccountBody) => Promise<unknown>;
  onSaved: () => void;
  onClose: () => void;
}

function AccountDialog({ save, onSaved, onClose }: DialogProps) {
  const form = useForm({ resolver: zodResolver(schema), defaultValues: { accountHolder: '', accountNumber: '', repeated: '', ifsc: '' } });
  const { errors } = form.formState;
  const { onSubmit, error, busy } = useSubmit(form, async ({ accountHolder, accountNumber, ifsc }) => {
    await save({ accountHolder, accountNumber, ifsc });
    onSaved();
    onClose();
  });
  return (
    <Dialog title="Bank account" onClose={onClose}>
      <p>An administrator checks a new account first. Until then, payouts go to the earlier one.</p>
      <form onSubmit={onSubmit} noValidate autoComplete="off" className="flex flex-col gap-4">
        <TextField label="Name on the account" error={errors.accountHolder?.message} {...form.register('accountHolder')} />
        <TextField label="Account number" inputMode="numeric" error={errors.accountNumber?.message} {...form.register('accountNumber')} />
        <TextField label="Account number again" inputMode="numeric" error={errors.repeated?.message} {...form.register('repeated')} />
        <TextField label="IFSC" maxLength={11} error={errors.ifsc?.message} {...form.register('ifsc')} />
        {error ? <ErrorState error={error} /> : null}
        <Button type="submit" disabled={busy}>
          Save account
        </Button>
      </form>
    </Dialog>
  );
}

/** Where the money of a pharmacy or a rider goes. The full number is never sent back to the website. */
export function BankAccount({ accounts, ...rest }: { accounts: PayoutAccount[] } & Omit<DialogProps, 'onClose'>) {
  const [isAdding, setIsAdding] = useState(false);
  return (
    <Card title="Bank account">
      {accounts.length ? (
        <ul className="flex flex-col divide-y divide-line">
          {accounts.map((account) => (
            <li key={account.createdAt} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
              <span>
                {account.accountHolder}, ending in {account.accountLast4}, {account.ifsc}
              </span>
              <StatusBadge tone={accountWords[account.status].tone}>{accountWords[account.status].label}</StatusBadge>
            </li>
          ))}
        </ul>
      ) : (
        <p>Add the account that should receive your money. Without it, we cannot pay you.</p>
      )}
      <Button look="secondary" className="self-start" onClick={() => setIsAdding(true)}>
        {accounts.length ? 'Use another account' : 'Add an account'}
      </Button>
      {isAdding ? <AccountDialog {...rest} onClose={() => setIsAdding(false)} /> : null}
    </Card>
  );
}

export function PayoutTotals({ totals }: { totals: Payouts['totals'] }) {
  return (
    <dl className="grid gap-3 sm:grid-cols-3">
      {(
        [
          ['On hold', totals.onHold, 'clock', 'leaf'],
          ['Ready to be paid', totals.eligible, 'earnings', 'sky'],
          ['Paid out', totals.paid, 'check', 'mint'],
        ] as const
      ).map(([name, amount, icon, tone]) => (
        <div key={name} className="flex flex-col gap-2 panel p-4">
          <dt className="flex items-center gap-2.5 font-semibold text-muted">
            <IconTile name={icon} tone={tone} size="small" />
            {name}
          </dt>
          <dd className="font-display text-2xl font-bold tracking-tight tabular-nums">{formatMoney(amount)}</dd>
        </div>
      ))}
    </dl>
  );
}
