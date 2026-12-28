import type { ReactNode } from 'react';
import type { usePages } from '../../hooks/usePages';
import { EmptyState } from './EmptyState';
import { LoadMore } from './LoadMore';
import { QueryState } from './QueryState';

interface PagedListProps<T> {
  query: ReturnType<typeof usePages<T>>;
  label: string;
  empty: string;
  children: (item: T) => ReactNode;
}

export function PagedList<T extends { id: string }>({ query, label, empty, children }: PagedListProps<T>) {
  return (
    <>
      <QueryState query={query} label={label}>
        {({ pages }) => {
          const items = pages.flatMap((page) => page.items);
          return items.length ? (
            <ul className="flex flex-col gap-3">
              {items.map((item) => (
                <li key={item.id} className="flex flex-col gap-2 panel p-4">
                  {children(item)}
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState>{empty}</EmptyState>
          );
        }}
      </QueryState>
      <LoadMore query={query} />
    </>
  );
}
