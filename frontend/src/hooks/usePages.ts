import { useInfiniteQuery } from '@tanstack/react-query';
import type { Page } from '../types/customer';

/** A list that the API sends in pages. Empty filters are left out. */
export function usePages<T>(key: string[], load: (filter: Record<string, string>, signal: AbortSignal) => Promise<Page<T>>, filter: Record<string, string> = {}) {
  const used = Object.fromEntries(Object.entries(filter).filter(([, value]) => value));
  return useInfiniteQuery({
    queryKey: [...key, used],
    queryFn: ({ pageParam, signal }) => load({ ...used, ...(pageParam ? { cursor: pageParam } : {}) }, signal),
    initialPageParam: '',
    getNextPageParam: (page) => page.nextCursor,
  });
}
