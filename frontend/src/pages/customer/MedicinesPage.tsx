import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Button } from '../../components/common/Button';
import { EmptyState } from '../../components/common/EmptyState';
import { LoadMore } from '../../components/common/LoadMore';
import { QueryState } from '../../components/common/QueryState';
import { AddMedicineButton, MedicinePicture, RuleBadge } from '../../components/customer/medicineParts';
import { MedicineSearchBox } from '../../components/customer/MedicineSearchBox';
import { TypedMedicineDialog } from '../../components/customer/TypedMedicineDialog';
import { SelectField } from '../../components/forms/SelectField';
import { useDebounced } from '../../hooks/useDebounced';
import { getCategories, searchMedicines } from '../../services/customer.service';

export function MedicinesPage() {
  const [params, setParams] = useSearchParams();
  const [text, setText] = useState(params.get('q') ?? '');
  const [isTyping, setIsTyping] = useState(false);
  const q = useDebounced(text.trim());
  const category = params.get('category') ?? '';

  // The address keeps the search, so Back and a shared link show the same results.
  useEffect(() => {
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        if (q) next.set('q', q);
        else next.delete('q');
        return next;
      },
      { replace: true },
    );
  }, [q, setParams]);

  const categories = useQuery({ queryKey: ['categories'], queryFn: ({ signal }) => getCategories(signal), staleTime: Infinity });
  const results = useInfiniteQuery({
    queryKey: ['medicines', q, category],
    queryFn: ({ pageParam, signal }) => searchMedicines({ ...(q ? { q } : {}), ...(category ? { category } : {}), ...(pageParam ? { cursor: pageParam } : {}) }, signal),
    initialPageParam: '',
    getNextPageParam: (page) => page.nextCursor,
  });

  return (
    <>
      <h1 data-wide className="page-title">
        Find medicines
      </h1>
      <div className="grid gap-3 sm:grid-cols-[1fr_16rem]">
        <MedicineSearchBox value={text} onChange={setText} />
        <SelectField
          label="Category"
          value={category}
          onChange={(event) => setParams({ ...(q ? { q } : {}), ...(event.target.value ? { category: event.target.value } : {}) }, { replace: true })}
        >
          <option value="">All</option>
          {categories.data?.map((option) => (
            <option key={option.slug} value={option.slug}>
              {option.name}
            </option>
          ))}
        </SelectField>
      </div>

      <QueryState query={results} label="Searching">
        {({ pages }) => {
          const medicines = pages.flatMap((page) => page.items);
          return medicines.length ? (
            <ul className="grid gap-3 md:grid-cols-2 lg:grid-cols-3 lg:gap-4">
              {medicines.map((medicine) => (
                <li key={medicine.id} className="flex flex-col gap-3 panel p-4">
                  <div className="flex items-start gap-3.5">
                    <MedicinePicture medicine={medicine} />
                    <div className="flex min-w-0 flex-col gap-1">
                      <Link to={`/customer/medicines/${medicine.id}`} className="text-lg leading-snug font-bold underline-offset-4 hover:text-brand hover:underline">
                        {medicine.brandName} {medicine.strength}
                      </Link>
                      <span className="text-sm text-muted">
                        {medicine.genericName}, {medicine.dosageForm}, {medicine.packSize}
                      </span>
                    </div>
                  </div>
                  <div className="mt-auto flex min-h-11.5 items-center gap-2">
                    <RuleBadge rule={medicine.prescriptionRule} />
                    <span className="ml-auto">
                      <AddMedicineButton medicine={medicine} />
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState icon="search">No medicine in our list matches this.</EmptyState>
          );
        }}
      </QueryState>
      <LoadMore query={results} />

      <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-brand-soft p-4 sm:px-5">
        <p>Not in the list? Type the name, and the pharmacist will check it.</p>
        <Button look="secondary" onClick={() => setIsTyping(true)}>
          Type a medicine name
        </Button>
      </section>
      {isTyping ? <TypedMedicineDialog initialName={text.trim()} onClose={() => setIsTyping(false)} /> : null}
    </>
  );
}
