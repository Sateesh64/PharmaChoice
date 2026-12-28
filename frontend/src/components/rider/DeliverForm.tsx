import { useForm } from 'react-hook-form';
import { findPosition } from '../../services/position';
import { deliver } from '../../services/rider.service';
import type { Delivery } from '../../types/rider';
import { useSubmit } from '../../utils/forms';
import { Button } from '../common/Button';
import { ErrorState } from '../common/ErrorState';
import { TextField } from '../forms/TextField';

/** The customer reads the code from the order page or the text message. Only the API knows if it is right. */
export function DeliverForm({ delivery, onDone, onRefused }: { delivery: Delivery; onDone: (delivery: Delivery) => void; onRefused: () => void }) {
  const form = useForm({ defaultValues: { code: '' } });
  const { onSubmit, error, busy } = useSubmit(form, async ({ code }) => {
    // Where it was handed over is good to know, but a weak GPS signal must not keep the customer waiting.
    const place = await findPosition({ maximumAge: 30_000, timeout: 4_000 }).then(
      ({ latitude, longitude }) => ({ latitude, longitude }),
      () => undefined,
    );
    try {
      onDone(await deliver(delivery.id, code.replace(/\s/g, ''), place));
    } catch (reason) {
      form.resetField('code');
      onRefused();
      throw reason;
    }
  });
  return (
    <form onSubmit={onSubmit} noValidate autoComplete="off" className="flex flex-col gap-4">
      <p>Ask the customer for the 6-digit delivery code, and hand over the package only when it is accepted.</p>
      <TextField
        label="Delivery code"
        inputMode="numeric"
        maxLength={7}
        error={form.formState.errors.code?.message}
        {...form.register('code', { validate: (value) => /^\d{6}$/.test(value.replace(/\s/g, '')) || 'Enter the 6 digits' })}
      />
      {error ? <ErrorState error={error} /> : null}
      <Button type="submit" disabled={busy}>
        {busy ? 'Checking the code' : 'Confirm the delivery'}
      </Button>
    </form>
  );
}
