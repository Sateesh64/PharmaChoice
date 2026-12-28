import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { addCategory, editCategory, getAllCategories } from '../../services/management.service';
import type { AdminCategory } from '../../types/admin';
import { useSubmit } from '../../utils/forms';
import { Button } from '../common/Button';
import { ErrorState } from '../common/ErrorState';
import { QueryState } from '../common/QueryState';
import { StatusBadge } from '../common/StatusBadge';
import { SelectField } from '../forms/SelectField';
import { TextField } from '../forms/TextField';
import { Dialog } from '../modals/Dialog';

interface CategoryDialogProps {
  /** None for a new category. */
  category?: AdminCategory | undefined;
  mainCategories: AdminCategory[];
  onSaved: () => void;
  onClose: () => void;
}

function CategoryDialog({ category, mainCategories, onSaved, onClose }: CategoryDialogProps) {
  const form = useForm({ defaultValues: { name: category?.name ?? '', parentId: '', sortOrder: String(category?.sortOrder ?? 100), isActive: category?.isActive ?? true } });
  const { errors } = form.formState;
  const { onSubmit, error, busy } = useSubmit(form, async ({ name, parentId, sortOrder, isActive }) => {
    const body = { name: name.trim(), sortOrder: Number(sortOrder) };
    await (category ? editCategory(category.id, { ...body, isActive }) : addCategory({ ...body, parentId: parentId ? Number(parentId) : null }));
    onSaved();
    onClose();
  });
  return (
    <Dialog title={category ? category.name : 'Add a category'} onClose={onClose}>
      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
        <TextField label="Name" maxLength={80} error={errors.name?.message} {...form.register('name', { validate: (text) => text.trim() !== '' || 'Enter a name' })} />
        {category ? null : (
          <SelectField label="Inside" error={errors.parentId?.message} {...form.register('parentId')}>
            <option value="">Nothing, it is a main category</option>
            {mainCategories.map(({ id, name }) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </SelectField>
        )}
        <TextField
          label="Place in the list"
          inputMode="numeric"
          hint="The smallest number comes first"
          error={errors.sortOrder?.message}
          {...form.register('sortOrder', { pattern: { value: /^\d{1,4}$/, message: 'Enter a whole number up to 9999' } })}
        />
        {category ? (
          <label className="flex min-h-11 items-center gap-3">
            <input type="checkbox" className="size-5" {...form.register('isActive')} />
            Show it and its medicines to customers
          </label>
        ) : null}
        {error ? <ErrorState error={error} /> : null}
        <Button type="submit" disabled={busy}>
          Save
        </Button>
      </form>
    </Dialog>
  );
}

export function Categories() {
  const [open, setOpen] = useState<{ category?: AdminCategory }>();
  const queryClient = useQueryClient();
  const categories = useQuery({ queryKey: ['admin', 'medicines', 'categories'], queryFn: ({ signal }) => getAllCategories(signal) });
  const nameOf = (id: number) => categories.data?.find((category) => category.id === id)?.name;
  return (
    <>
      <Button className="self-start" onClick={() => setOpen({})}>
        Add a category
      </Button>
      <QueryState query={categories} label="Loading the categories">
        {(list) => (
          <ul className="flex flex-col divide-y divide-line panel px-4">
            {list.map((category) => (
              <li key={category.id} className="flex items-center justify-between gap-3 py-3">
                <span className="flex min-w-0 flex-col items-start gap-1">
                  <span className="font-semibold">{category.name}</span>
                  <span className="text-sm text-muted">
                    {category.medicineCount} {category.medicineCount === 1 ? 'medicine' : 'medicines'}
                    {category.parentId ? `, inside ${nameOf(category.parentId) ?? ''}` : ''}
                  </span>
                  {category.isActive ? null : <StatusBadge tone="bad">Hidden from customers</StatusBadge>}
                </span>
                <Button look="secondary" aria-label={`Edit the category ${category.name}`} onClick={() => setOpen({ category })}>
                  Edit
                </Button>
              </li>
            ))}
          </ul>
        )}
      </QueryState>
      {open ? (
        <CategoryDialog
          category={open.category}
          mainCategories={categories.data?.filter(({ parentId }) => !parentId) ?? []}
          onSaved={() => {
            void queryClient.invalidateQueries({ queryKey: ['admin', 'medicines'] });
            void queryClient.invalidateQueries({ queryKey: ['categories'] });
          }}
          onClose={() => setOpen(undefined)}
        />
      ) : null}
    </>
  );
}
