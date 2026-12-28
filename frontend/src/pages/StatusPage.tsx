import { useQuery } from '@tanstack/react-query';
import { Card } from '../components/common/Card';
import { ErrorState } from '../components/common/ErrorState';
import { Skeleton } from '../components/common/Skeleton';
import { StatusBadge } from '../components/common/StatusBadge';
import { getHealth } from '../services/health.service';
import { toApiError } from '../services/apiClient';
import type { CheckResult } from '../types/api';

function CheckRow({ name, result }: { name: string; result: CheckResult }) {
  return (
    <li className="flex items-center justify-between gap-3">
      <span>{name}</span>
      <StatusBadge tone={result === 'up' ? 'good' : 'bad'}>{result === 'up' ? 'Working' : 'Not reachable'}</StatusBadge>
    </li>
  );
}

/** Shows whether the API, MySQL and Redis are working. */
export function StatusPage() {
  const health = useQuery({
    queryKey: ['health'],
    queryFn: ({ signal }) => getHealth(signal),
    refetchInterval: 15_000,
    retry: false,
  });

  return (
    <>
      <h1 className="page-title">System status</h1>
      <Card>
        {health.isPending ? <Skeleton lines={3} label="Checking the system" /> : null}
        {health.isError ? <ErrorState error={toApiError(health.error)} onRetry={() => void health.refetch()} /> : null}
        {health.isSuccess ? (
          <ul className="flex flex-col gap-3">
            <CheckRow name="API" result="up" />
            <CheckRow name="MySQL" result={health.data.checks.database} />
            <CheckRow name="Redis" result={health.data.checks.redis} />
          </ul>
        ) : null}
      </Card>
    </>
  );
}
