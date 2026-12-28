import { useQuery } from '@tanstack/react-query';
import { useId } from 'react';
import { useDebounced } from '../../hooks/useDebounced';
import { Icon } from '../common/Icon';
import { suggestMedicines } from '../../services/customer.service';

/** A search field with suggestions from the catalogue. Suggestions are a help only, so a failed request is not shown. */
export function MedicineSearchBox({ value, onChange }: { value: string; onChange: (text: string) => void }) {
  const id = useId();
  const q = useDebounced(value.trim());
  const suggestions = useQuery({
    queryKey: ['suggestions', q],
    queryFn: ({ signal }) => suggestMedicines(q, signal),
    enabled: q.length >= 2,
    staleTime: 60_000,
    retry: false,
  });
  return (
    <div className="flex flex-1 flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-semibold">
        Search by brand or generic name
      </label>
      <div className="relative">
        <Icon name="search" className="pointer-events-none absolute top-1/2 left-3.5 size-5 -translate-y-1/2 text-muted" />
        <input
          id={id}
          type="search"
          list={`${id}-list`}
          autoComplete="off"
          maxLength={80}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          className="field min-h-11.5 pr-3 pl-11"
        />
      </div>
      <datalist id={`${id}-list`}>
        {suggestions.data?.map((suggestion) => (
          <option key={suggestion.id} value={suggestion.brandName}>
            {suggestion.label}
          </option>
        ))}
      </datalist>
    </div>
  );
}
