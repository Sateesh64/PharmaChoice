import { useForm } from 'react-hook-form';
import { useSubmit } from '../../utils/forms';
import { Button } from '../common/Button';
import { ErrorState } from '../common/ErrorState';
import { TextField } from '../forms/TextField';
import { Dialog } from './Dialog';

interface ReasonDialogProps {
  title: string;
  message?: string;
  label: string;
  confirmLabel: string;
  onConfirm: (reason: string) => Promise<unknown>;
  onClose: () => void;
}

/** For a step that ends something and that another person will ask about. Closes only after the API has done the work. */
export function ReasonDialog({ title, message, label, confirmLabel, onConfirm, onClose }: ReasonDialogProps) {
  const form = useForm({ defaultValues: { reason: '' } });
  const { onSubmit, error, busy } = useSubmit(form, async ({ reason }) => {
    await onConfirm(reason.trim());
    onClose();
  });
  return (
    <Dialog title={title} onClose={onClose}>
      {message ? <p>{message}</p> : null}
      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
        <TextField
          label={label}
          maxLength={200}
          error={form.formState.errors.reason?.message}
          {...form.register('reason', { validate: (value) => value.trim() !== '' || 'Enter a reason' })}
        />
        {error ? <ErrorState error={error} /> : null}
        <Button type="submit" look="danger" disabled={busy}>
          {confirmLabel}
        </Button>
      </form>
    </Dialog>
  );
}
