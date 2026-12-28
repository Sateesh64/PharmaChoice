import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { decideRefund, raiseRefund } from '../../services/finance.service';
import type { AdminPayment, AdminRefund, Bearer } from '../../types/finance';
import { formatMoney } from '../../utils/format';
import { useSubmit } from '../../utils/forms';
import { discountRule } from '../../utils/validation';
import { Button } from '../common/Button';
import { ErrorState } from '../common/ErrorState';
import { SelectField } from '../forms/SelectField';
import { TextField } from '../forms/TextField';
import { bearerWords } from '../finance/words';
import { Dialog } from '../modals/Dialog';

const reason = z.string().trim().min(1, 'Enter a reason');
const borneBy = z.enum(['platform', 'pharmacy']);
const bearers = Object.entries(bearerWords).map(([value, label]) => (
  <option key={value} value={value}>
    {label}
  </option>
));
const raiseSchema = z.object({ medicineAmount: discountRule, serviceAmount: discountRule, borneBy, reason });

export function RaiseRefundDialog({ payment, onSaved, onClose }: { payment: AdminPayment; onSaved: () => void; onClose: () => void }) {
  const form = useForm({ resolver: zodResolver(raiseSchema), defaultValues: { medicineAmount: '', serviceAmount: '', borneBy: 'platform' as Bearer, reason: '' } });
  const { errors } = form.formState;
  const { onSubmit, error, busy } = useSubmit(form, async (values) => {
    await raiseRefund({ ...values, medicineAmount: values.medicineAmount || '0', serviceAmount: values.serviceAmount || '0', paymentId: payment.id });
    onSaved();
    onClose();
  });
  return (
    <Dialog title={`Refund for ${payment.requestNumber}`} onClose={onClose}>
      <p>The customer paid {formatMoney(payment.amount)}. Another administrator must approve this refund before any money is sent.</p>
      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
        <TextField label="For medicines, in ₹" inputMode="decimal" error={errors.medicineAmount?.message} {...form.register('medicineAmount')} />
        <TextField label="For delivery and fees, in ₹" inputMode="decimal" error={errors.serviceAmount?.message} {...form.register('serviceAmount')} />
        <SelectField label="Who bears the cost of the medicines?" {...form.register('borneBy')}>
          {bearers}
        </SelectField>
        <TextField label="Reason, which the customer reads" maxLength={200} error={errors.reason?.message} {...form.register('reason')} />
        {error ? <ErrorState error={error} /> : null}
        <Button type="submit" disabled={busy}>
          Ask for approval
        </Button>
      </form>
    </Dialog>
  );
}

const decideSchema = z.object({ borneBy, reason });

interface DecideProps {
  refund: AdminRefund;
  decision: 'approve' | 'reject';
  onSaved: () => void;
  onClose: () => void;
}

export function DecideRefundDialog({ refund, decision, onSaved, onClose }: DecideProps) {
  const form = useForm({ resolver: zodResolver(decideSchema), defaultValues: { borneBy: refund.borneBy, reason: '' } });
  const { errors } = form.formState;
  const isApproval = decision === 'approve';
  const { onSubmit, error, busy } = useSubmit(form, async (values) => {
    await decideRefund(refund.id, { decision, reason: values.reason, ...(isApproval ? { borneBy: values.borneBy } : {}) });
    onSaved();
    onClose();
  });
  return (
    <Dialog title={isApproval ? `Refund ${formatMoney(refund.amount)}?` : 'Refuse this refund?'} onClose={onClose}>
      <p>{isApproval ? 'The money is sent to the customer within a minute. This cannot be undone.' : 'The customer reads your reason.'}</p>
      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
        {isApproval ? (
          <SelectField label="Who bears the cost of the medicines?" {...form.register('borneBy')}>
            {bearers}
          </SelectField>
        ) : null}
        <TextField label="Reason" maxLength={200} error={errors.reason?.message} {...form.register('reason')} />
        {error ? <ErrorState error={error} /> : null}
        <Button type="submit" look={isApproval ? 'primary' : 'danger'} disabled={busy}>
          {isApproval ? 'Approve and send' : 'Refuse'}
        </Button>
      </form>
    </Dialog>
  );
}
