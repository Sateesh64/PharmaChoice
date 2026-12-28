import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { assignRider, completeDelivery, getRiders } from '../../services/rider.service';
import { useSubmit } from '../../utils/forms';
import { Button } from '../common/Button';
import { ErrorState } from '../common/ErrorState';
import { Notice } from '../common/Notice';
import { QueryState } from '../common/QueryState';
import { FileButton } from '../forms/FileButton';
import { SelectField } from '../forms/SelectField';
import { TextField } from '../forms/TextField';
import { Dialog } from '../modals/Dialog';

interface OrderDialogProps {
  order: { requestId: string; requestNumber: string };
  onSaved: () => void;
  onClose: () => void;
}
const reasonRule = { validate: (value: string) => value.trim() !== '' || 'Enter a reason' };

/** When nobody accepts, or when the rider must be changed before the handover. The API refuses a rider who is offline or busy. */
export function AssignDialog({ order, onSaved, onClose }: OrderDialogProps) {
  const riders = useQuery({
    queryKey: ['admin', 'riders', 'online'],
    queryFn: async ({ signal }) => (await getRiders({ status: 'approved', limit: '50' }, signal)).items.filter(({ isOnline }) => isOnline),
    staleTime: 0,
  });
  const form = useForm({ defaultValues: { riderId: '', reason: '' } });
  const { errors } = form.formState;
  const { onSubmit, error, busy } = useSubmit(form, async ({ riderId, reason }) => {
    await assignRider(order.requestId, riderId, reason.trim());
    onSaved();
    onClose();
  });
  return (
    <Dialog title={`Choose a rider for ${order.requestNumber}`} onClose={onClose}>
      <QueryState query={riders} label="Looking for riders who are online">
        {(list) =>
          list.length ? (
            <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
              <p>Call the rider first. The order is theirs as soon as you save.</p>
              <SelectField label="Rider who is online" error={errors.riderId?.message} {...form.register('riderId', { required: 'Choose a rider' })}>
                <option value="">Choose a rider</option>
                {list.map((rider) => (
                  <option key={rider.id} value={rider.id}>
                    {[rider.fullName, rider.areaName, rider.phone].filter(Boolean).join(', ')}
                  </option>
                ))}
              </SelectField>
              <TextField label="Reason" maxLength={200} error={errors.reason?.message} {...form.register('reason', reasonRule)} />
              {error ? <ErrorState error={error} /> : null}
              <Button type="submit" disabled={busy}>
                Give the order to this rider
              </Button>
            </form>
          ) : (
            <p>No approved rider is online at the moment. Call a rider and ask them to go online, then open this again.</p>
          )
        }
      </QueryState>
    </Dialog>
  );
}

/** Only when the customer's code cannot be used. It needs a proof, because it pays the pharmacy and the rider. */
export function CompleteDialog({ order, onSaved, onClose }: OrderDialogProps) {
  const [proof, setProof] = useState<{ id: string; name: string }>();
  const form = useForm({ defaultValues: { reason: '' } });
  const { onSubmit, error, busy } = useSubmit(form, async ({ reason }) => {
    if (!proof) return;
    await completeDelivery(order.requestId, reason.trim(), proof.id);
    onSaved();
    onClose();
  });
  return (
    <Dialog title={`Finish ${order.requestNumber} without the code?`} onClose={onClose}>
      <p>Call the customer and make sure that they have the package. Add a proof, such as a photo of a signed receipt. This cannot be undone.</p>
      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
        <FileButton label={proof ? 'Choose another file' : 'Add the proof'} purpose="proof" onUploaded={setProof} />
        {proof ? <Notice tone="good">Added: {proof.name}</Notice> : null}
        <TextField label="Reason" maxLength={200} error={form.formState.errors.reason?.message} {...form.register('reason', reasonRule)} />
        {error ? <ErrorState error={error} /> : null}
        <Button type="submit" look="danger" disabled={busy || !proof}>
          Mark as delivered
        </Button>
      </form>
    </Dialog>
  );
}
