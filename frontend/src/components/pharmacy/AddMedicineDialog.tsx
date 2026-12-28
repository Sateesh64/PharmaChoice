import { zodResolver } from '@hookform/resolvers/zod';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { useDebounced } from '../../hooks/useDebounced';
import { getCategories, searchMedicines } from '../../services/customer.service';
import { proposeMedicine } from '../../services/pharmacy.service';
import type { Medicine } from '../../types/customer';
import { useSubmit } from '../../utils/forms';
import { Button } from '../common/Button';
import { ErrorState } from '../common/ErrorState';
import { QueryState } from '../common/QueryState';
import { SelectField } from '../forms/SelectField';
import { TextField } from '../forms/TextField';
import { Dialog } from '../modals/Dialog';
import { useToast } from '../notifications/Toasts';

/** Finds a medicine in the shared catalogue, so every pharmacy uses the same name and prescription rule. */
export function FindMedicineDialog({ onChosen, onMissing, onClose }: { onChosen: (medicine: Medicine) => void; onMissing: () => void; onClose: () => void }) {
  const [text, setText] = useState('');
  const q = useDebounced(text.trim());
  const found = useQuery({ queryKey: ['medicines', 'pick', q], queryFn: ({ signal }) => searchMedicines({ q }, signal), enabled: q.length >= 2 });
  return (
    <Dialog title="Add a medicine" onClose={onClose}>
      <TextField label="Search by brand or generic name" type="search" autoComplete="off" value={text} onChange={(event) => setText(event.target.value)} />
      {q.length >= 2 ? (
        <QueryState query={found} label="Searching">
          {({ items }) =>
            items.length ? (
              <ul className="flex max-h-72 flex-col divide-y divide-line overflow-y-auto">
                {items
                  .filter((medicine) => medicine.prescriptionRule !== 'prohibited')
                  .map((medicine) => (
                    <li key={medicine.id} className="flex items-center justify-between gap-3 py-2">
                      <span>
                        <span className="font-semibold">
                          {medicine.brandName} {medicine.strength}
                        </span>
                        <br />
                        <span className="text-sm text-muted">
                          {medicine.genericName}, {medicine.packSize}
                        </span>
                      </span>
                      <Button look="secondary" aria-label={`Choose ${medicine.brandName} ${medicine.strength}`} onClick={() => onChosen(medicine)}>
                        Choose
                      </Button>
                    </li>
                  ))}
              </ul>
            ) : (
              <p className="text-muted">No medicine in the catalogue matches this.</p>
            )
          }
        </QueryState>
      ) : null}
      <Button look="secondary" onClick={onMissing}>
        It is not in the catalogue
      </Button>
    </Dialog>
  );
}

const needed = (message: string) => z.string().trim().min(1, message);
const schema = z.object({
  category: needed('Choose a category'),
  brandName: needed('Enter the brand name'),
  genericName: needed('Enter what it contains'),
  manufacturer: needed('Enter the manufacturer'),
  dosageForm: needed('Enter the form'),
  strength: needed('Enter the strength'),
  packSize: needed('Enter the pack'),
});

export function ProposeMedicineDialog({ onClose }: { onClose: () => void }) {
  const toast = useToast();
  const categories = useQuery({ queryKey: ['categories'], queryFn: ({ signal }) => getCategories(signal), staleTime: Infinity });
  const form = useForm({
    resolver: zodResolver(schema),
    defaultValues: { category: '', brandName: '', genericName: '', manufacturer: '', dosageForm: '', strength: '', packSize: '' },
  });
  const { errors } = form.formState;
  const { onSubmit, error, busy } = useSubmit(form, async (values) => {
    await proposeMedicine(values);
    toast(`${values.brandName} was sent to an administrator`);
    onClose();
  });
  return (
    <Dialog title="Ask for a new medicine" onClose={onClose}>
      <p className="text-sm text-muted">An administrator checks it and sets the prescription rule. Then you can add it to your stock.</p>
      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
        <TextField label="Brand name" error={errors.brandName?.message} {...form.register('brandName')} />
        <TextField label="Contains (generic name)" error={errors.genericName?.message} {...form.register('genericName')} />
        <TextField label="Manufacturer" error={errors.manufacturer?.message} {...form.register('manufacturer')} />
        <TextField label="Form" hint="For example tablet or syrup" error={errors.dosageForm?.message} {...form.register('dosageForm')} />
        <TextField label="Strength" hint="For example 500 mg" error={errors.strength?.message} {...form.register('strength')} />
        <TextField label="Pack" hint="For example strip of 10" error={errors.packSize?.message} {...form.register('packSize')} />
        <SelectField label="Category" error={errors.category?.message} {...form.register('category')}>
          <option value="">Choose</option>
          {categories.data?.map((category) => (
            <option key={category.slug} value={category.slug}>
              {category.name}
            </option>
          ))}
        </SelectField>
        {error ? <ErrorState error={error} /> : null}
        <Button type="submit" disabled={busy}>
          Send
        </Button>
      </form>
    </Dialog>
  );
}
