import { useEffect, useState } from 'react';
import { useDebounced } from './useDebounced';

/** Text that a person types into a search. It is passed on when they pause, so each letter does not make a request. */
export function useSearchText(initial: string, onSettled: (text: string) => void) {
  const [text, setText] = useState(initial);
  const settled = useDebounced(text.trim());
  useEffect(() => {
    if (settled !== initial) onSettled(settled);
    // Only a pause in typing counts, not a change of the address by a link.
  }, [settled]);
  return [text, setText] as const;
}
