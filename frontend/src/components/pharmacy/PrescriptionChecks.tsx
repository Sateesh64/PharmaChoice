import { zodResolver } from '@hookform/resolvers/zod';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { getProfile, reviewPrescription } from '../../services/pharmacy.service';
import type { Business, InboxDetails, Reservation } from '../../types/pharmacy';
import { useSubmit } from '../../utils/forms';
import { Button } from '../common/Button';
import { Card } from '../common/Card';
import { ErrorState } from '../common/ErrorState';
import { PrescriptionList } from '../common/PrescriptionList';
import { QueryState } from '../common/QueryState';
import { StatusBadge } from '../common/StatusBadge';
import { SelectField } from '../forms/SelectField';
import { TextField } from '../forms/TextField';
import { Dialog } from '../modals/Dialog';

const schema = z
  .object({
    decision: z.enum(['approved', 'rejected'], 'Choose the result'),
    pharmacistName: z.string().trim().min(2, 'Enter the name of the pharmacist'),
    pharmacistRegistration: z.string().trim().min(1, 'Enter the registration number'),
    reason: z.string().trim().max(300),
  })
  .refine((value) => value.decision === 'approved' || value.reason, { path: ['reason'], message: 'Say why it is rejected' });

interface CheckFormProps {
  business: Business | null;
  reservationId: string;
  fileId: string;
  onDone: () => void;
}

function CheckForm({ business, reservationId, fileId, onDone }: CheckFormProps) {
  const form = useForm<z.input<typeof schema>, unknown, z.output<typeof schema>>({
    resolver: zodResolver(schema),
    defaultValues: { pharmacistName: business?.pharmacistName ?? '', pharmacistRegistration: business?.pharmacistRegistration ?? '', reason: '' },
  });
  const { errors } = form.formState;
  const { onSubmit, error, busy } = useSubmit(form, async (values) => {
    await reviewPrescription(reservationId, fileId, values);
    onDone();
  });
  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
      <p>Only a registered pharmacist may decide. The result is recorded with this name and cannot be changed.</p>
      <SelectField label="Result" defaultValue="" error={errors.decision?.message} {...form.register('decision')}>
        <option value="" disabled>
          Choose
        </option>
        <option value="approved">Valid for the medicines in this request</option>
        <option value="rejected">Not valid</option>
      </SelectField>
      {form.watch('decision') === 'rejected' ? <TextField label="Why is it not valid?" error={errors.reason?.message} {...form.register('reason')} /> : null}
      <TextField label="Checked by" error={errors.pharmacistName?.message} {...form.register('pharmacistName')} />
      <TextField label="Registration number" error={errors.pharmacistRegistration?.message} {...form.register('pharmacistRegistration')} />
      {error ? <ErrorState error={error} /> : null}
      <Button type="submit" disabled={busy}>
        Record the result
      </Button>
    </form>
  );
}

interface PrescriptionChecksProps {
  prescriptions: NonNullable<InboxDetails['prescriptions']>;
  reservation: Reservation;
  onChanged: () => void;
}

export function PrescriptionChecks({ prescriptions, reservation, onChanged }: PrescriptionChecksProps) {
  const [checking, setChecking] = useState<string>();
  const profile = useQuery({ queryKey: ['business'], queryFn: ({ signal }) => getProfile(signal) });
  return (
    <Card title="Prescriptions">
      <PrescriptionList prescriptions={prescriptions} viewerTitle="Prescription">
        {({ fileId, review }) =>
          review ? (
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <StatusBadge tone={review.decision === 'approved' ? 'good' : 'bad'}>{review.decision === 'approved' ? 'Valid' : 'Not valid'}</StatusBadge>
              Checked by {review.pharmacistName}
              {review.reason ? `: ${review.reason}` : ''}
            </div>
          ) : reservation.status === 'active' ? (
            <Button className="self-start" onClick={() => setChecking(fileId)}>
              Record the check
            </Button>
          ) : null
        }
      </PrescriptionList>
      {checking ? (
        <Dialog title="Prescription check" onClose={() => setChecking(undefined)}>
          <QueryState query={profile} label="Loading the form">
            {(business) => (
              <CheckForm
                business={business}
                reservationId={reservation.id}
                fileId={checking}
                onDone={() => {
                  setChecking(undefined);
                  onChanged();
                }}
              />
            )}
          </QueryState>
        </Dialog>
      ) : null}
    </Card>
  );
}
