import type { UseInfiniteQueryResult } from '@tanstack/react-query';
import { toApiError } from '../../services/apiClient';
import { Button } from './Button';
import { ErrorState } from './ErrorState';

type MoreQuery = Pick<UseInfiniteQueryResult, 'hasNextPage' | 'isFetchingNextPage' | 'isFetchNextPageError' | 'error'> & {
  fetchNextPage: () => unknown;
};

export function LoadMore({ query }: { query: MoreQuery }) {
  if (query.isFetchNextPageError) return <ErrorState error={toApiError(query.error)} onRetry={() => void query.fetchNextPage()} />;
  if (!query.hasNextPage) return null;
  return (
    <Button look="secondary" disabled={query.isFetchingNextPage} onClick={() => void query.fetchNextPage()}>
      {query.isFetchingNextPage ? 'Loading' : 'Show more'}
    </Button>
  );
}
