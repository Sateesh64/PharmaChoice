import { useMutation } from '@tanstack/react-query';
import { toApiError } from '../../services/apiClient';
import { Button } from '../common/Button';
import { ErrorState } from '../common/ErrorState';
import { Dialog } from './Dialog';

interface ConfirmDialogProps {
  title: string;
  message: string;
  confirmLabel: string;
  onConfirm: () => Promise<unknown>;
  onClose: () => void;
}

/** Closes only after the API has done the work. */
export function ConfirmDialog({ title, message, confirmLabel, onConfirm, onClose }: ConfirmDialogProps) {
  const action = useMutation({ mutationFn: onConfirm, onSuccess: onClose });
  return (
    <Dialog title={title} onClose={onClose}>
      <p>{message}</p>
      {action.isError ? <ErrorState error={toApiError(action.error)} /> : null}
      <Button look="danger" disabled={action.isPending} onClick={() => action.mutate()}>
        {confirmLabel}
      </Button>
    </Dialog>
  );
}
