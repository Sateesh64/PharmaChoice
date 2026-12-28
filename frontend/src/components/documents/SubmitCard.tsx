import { useMutation } from '@tanstack/react-query';
import { toApiError } from '../../services/apiClient';
import { Button } from '../common/Button';
import { Card } from '../common/Card';
import { ErrorState } from '../common/ErrorState';

interface SubmitCardProps<T> {
  message: string;
  names: Record<string, string>;
  send: () => Promise<T>;
  onSent: (profile: T) => void;
}

/** The last step of a registration. The API lists what is still missing. */
export function SubmitCard<T>({ message, names, send, onSent }: SubmitCardProps<T>) {
  const submit = useMutation({ mutationFn: send, onSuccess: onSent });
  const problem = submit.isError ? toApiError(submit.error) : undefined;
  return (
    <Card title="Send for approval">
      <p>{message}</p>
      {problem ? <ErrorState error={problem} /> : null}
      {problem?.fields.length ? <p className="text-bad-ink">Missing: {problem.fields.map(({ field }) => names[field] ?? field).join(', ')}</p> : null}
      <Button className="self-start" disabled={submit.isPending} onClick={() => submit.mutate()}>
        Send for approval
      </Button>
    </Card>
  );
}
