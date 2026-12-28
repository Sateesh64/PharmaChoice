import type { UseQueryResult } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { toApiError } from '../../services/apiClient';
import { ErrorState } from './ErrorState';
import { Skeleton } from './Skeleton';

interface QueryStateProps<T> {
  query: Pick<UseQueryResult<T>, 'data' | 'error' | 'isPending'> & { refetch: () => unknown };
  label: string;
  children: (data: T) => ReactNode;
}

/** Shows loading, then the data, or the problem with a way to try again. */
export function QueryState<T>({ query, label, children }: QueryStateProps<T>) {
  if (query.data !== undefined) return children(query.data);
  if (query.isPending) return <Skeleton lines={3} label={label} />;
  return <ErrorState error={toApiError(query.error)} onRetry={() => void query.refetch()} />;
}
