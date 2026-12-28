import { useInfiniteQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useDebounced } from '../../hooks/useDebounced';
import { getPharmacies } from '../../services/customer.service';
import type { Pharmacy } from '../../types/customer';
import { formatDistance } from '../../utils/format';
import { Button } from '../common/Button';
import { LoadMore } from '../common/LoadMore';
import { QueryState } from '../common/QueryState';
import { TextField } from '../forms/TextField';
import { PharmacyProfile } from './PharmacyProfile';

interface PharmacyPickerProps {
  addressId: string;
  medicineIds: string[];
  onChosen: (pharmacy: Pharmacy) => void;
}

export function PharmacyPicker({ addressId, medicineIds, onChosen }: PharmacyPickerProps) {
  const [text, setText] = useState('');
  const [open, setOpen] = useState<string>();
  const q = useDebounced(text.trim());
  const ids = medicineIds.join(',');
  const pharmacies = useInfiniteQuery({
    queryKey: ['pharmacies', addressId, q, ids],
    queryFn: ({ pageParam, signal }) =>
      getPharmacies({ addressId, ...(q ? { q } : {}), ...(ids ? { medicineIds: ids } : {}), ...(pageParam ? { cursor: pageParam } : {}) }, signal),
    initialPageParam: '',
    getNextPageParam: (page) => page.nextCursor,
  });
  return (
    <>
      <TextField label="Search by name" type="search" value={text} onChange={(event) => setText(event.target.value)} />
      <QueryState query={pharmacies} label="Looking for pharmacies">
        {({ pages }) => {
          const list = pages.flatMap((page) => page.items);
          return list.length ? (
            <ul className="flex flex-col divide-y divide-line">
              {list.map((pharmacy) => (
                <li key={pharmacy.id} className="flex flex-col py-3">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex flex-col gap-0.5">
                      <span className="font-semibold">{pharmacy.name}</span>
                      <span className="text-sm text-muted">
                        {pharmacy.area}, {formatDistance(pharmacy.distanceMeters)}. {pharmacy.isOpen ? 'Open now' : 'Closed now'}
                        {pharmacy.ratingCount ? `. Rated ${pharmacy.ratingAverage.toFixed(1)} of 5 (${pharmacy.ratingCount})` : ''}
                      </span>
                      {medicineIds.length ? (
                        <span className="text-sm text-muted">
                          May have {pharmacy.listedItems ?? 0} of {medicineIds.length} medicines
                        </span>
                      ) : null}
                    </div>
                    <Button look="secondary" aria-label={`Choose ${pharmacy.name}`} onClick={() => onChosen(pharmacy)}>
                      Choose
                    </Button>
                  </div>
                  <button
                    type="button"
                    aria-expanded={open === pharmacy.id}
                    aria-label={`About ${pharmacy.name}`}
                    className="min-h-11 cursor-pointer self-start text-link"
                    onClick={() => setOpen(open === pharmacy.id ? undefined : pharmacy.id)}
                  >
                    {open === pharmacy.id ? 'Show less' : 'Hours, licence and reviews'}
                  </button>
                  {open === pharmacy.id ? <PharmacyProfile pharmacyId={pharmacy.id} /> : null}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-muted">{q ? 'No pharmacy with this name serves your address.' : 'No pharmacy serves this address right now.'}</p>
          );
        }}
      </QueryState>
      <LoadMore query={pharmacies} />
      <p className="text-sm text-muted">Stock is confirmed only when the pharmacy sends its quotation.</p>
    </>
  );
}
