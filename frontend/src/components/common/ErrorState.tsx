import type { ApiError } from '../../services/apiClient';
import { Button } from './Button';

export function ErrorState({ error, onRetry }: { error: ApiError; onRetry?: () => void }) {
  return (
    <div role="alert" className="flex flex-col items-start gap-3 rounded-2xl bg-bad p-4 text-bad-ink">
      <p>{error.message}</p>
      {error.requestId ? <p className="text-sm break-all">Reference: {error.requestId}</p> : null}
      {onRetry ? (
        <Button look="danger" onClick={onRetry}>
          Try again
        </Button>
      ) : null}
    </div>
  );
}
