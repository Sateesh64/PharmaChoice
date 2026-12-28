import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { editMedicine } from '../../services/admin.service';
import { addMedicine, getAllCategories } from '../../services/management.service';
import type { CatalogueMedicine, DrugSchedule, MedicineBody } from '../../types/admin';
import type { PrescriptionRule } from '../../types/customer';
import { useSubmit } from '../../utils/forms';
import { Button } from '../common/Button';
import { ErrorState } from '../common/ErrorState';
import { QueryState } from '../common/QueryState';
import { FileButton } from '../forms/FileButton';
import { SelectField } from '../forms/SelectField';
import { TextArea } from '../forms/TextArea';
import { TextField } from '../forms/TextField';
import { Dialog } from '../modals/Dialog';

const schedules: Record<DrugSchedule, string> = {
  none: 'None',
  G: 'Schedule G',
  H: 'Schedule H',
  H1: 'Schedule H1',
  X: 'Schedule X',
  narcotic: 'Narcotic or psychotropic',
};
const rules: Record<PrescriptionRule, string> = { not_required: 'No prescription needed', required: 'Prescription needed', prohibited: 'Not sold online' };
const texts = [
  ['brandName', 'Brand name', 160],
  ['strength', 'Strength, such as 500 mg', 80],
  ['genericName', 'What it contains', 255],
  ['dosageForm', 'Form, such as tablet', 60],
  ['packSize', 'Pack, such as strip of 10', 60],
  ['manufacturer', 'Manufacturer', 160],
] as const;

interface MedicineDialogProps {
  /** None for a new medicine. */
  medicine?: CatalogueMedicine | undefined;
  onSaved: () => void;
  onClose: () => void;
}

function MedicineForm({ medicine, categories, onSaved, onClose }: MedicineDialogProps & { categories: { id: number; name: string; slug: string }[] }) {
  const [image, setImage] = useState<{ id: string; name: string } | null>(); // null takes the picture away
  const form = useForm({
    defaultValues: {
      categoryId: String(categories.find(({ slug }) => slug === medicine?.categorySlug)?.id ?? ''),
      brandName: medicine?.brandName ?? '',
      strength: medicine?.strength ?? '',
      genericName: medicine?.genericName ?? '',
      dosageForm: medicine?.dosageForm ?? '',
      packSize: medicine?.packSize ?? '',
      manufacturer: medicine?.manufacturer ?? '',
      description: medicine?.description ?? '',
      drugSchedule: medicine?.drugSchedule ?? 'none',
      prescriptionRule: medicine?.prescriptionRule ?? 'required',
    },
  });
  const { errors } = form.formState;
  const save = (status: 'active' | 'archived') => async (values: Omit<MedicineBody, 'categoryId'> & { categoryId: string }) => {
    const body = { ...values, categoryId: Number(values.categoryId), ...(image === undefined ? {} : { imageFileId: image?.id ?? null }) };
    await (medicine ? editMedicine(medicine.id, { ...body, status }) : addMedicine(body));
    onSaved();
    onClose();
  };
  const keep = useSubmit(form, save('active'));
  const remove = useSubmit(form, save('archived'));
  const error = keep.error ?? remove.error;
  const busy = keep.busy || remove.busy;
  return (
    <form onSubmit={keep.onSubmit} noValidate className="flex flex-col gap-4">
      {texts.map(([name, label, max]) => (
        <TextField
          key={name}
          label={label}
          maxLength={max}
          {...(errors[name]?.message ? { error: errors[name].message } : {})}
          {...form.register(name, { validate: (text) => text.trim() !== '' || 'Fill this in' })}
        />
      ))}
      <SelectField label="Category" error={errors.categoryId?.message} {...form.register('categoryId', { required: 'Choose a category' })}>
        <option value="">Choose a category</option>
        {categories.map(({ id, name }) => (
          <option key={id} value={id}>
            {name}
          </option>
        ))}
      </SelectField>
      <TextArea label="Description for customers (optional)" maxLength={1000} error={errors.description?.message} {...form.register('description')} />
      <div className="flex flex-col gap-2">
        {medicine?.imageUrl && image === undefined ? <img src={medicine.imageUrl} alt="The picture now" className="size-24 self-start rounded-lg border border-line object-contain" /> : null}
        <FileButton label={image ? `Added: ${image.name}` : medicine?.imageUrl ? 'Replace the picture' : 'Add a picture (optional)'} purpose="medicine_image" onUploaded={setImage} />
        {(medicine?.imageUrl && image !== null) || image ? (
          <button type="button" className="min-h-11 cursor-pointer self-start text-link" onClick={() => setImage(medicine?.imageUrl ? null : undefined)}>
            Take the picture away
          </button>
        ) : null}
      </div>
      <p className="text-sm">Ask a pharmacist before you set these rules. Schedule H and H1 always need a prescription.</p>
      <SelectField label="Drug schedule" error={errors.drugSchedule?.message} {...form.register('drugSchedule')}>
        {Object.entries(schedules).map(([value, label]) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </SelectField>
      <SelectField label="Rule for customers" error={errors.prescriptionRule?.message} {...form.register('prescriptionRule')}>
        {Object.entries(rules).map(([value, label]) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </SelectField>
      {error ? <ErrorState error={error} /> : null}
      <Button type="submit" disabled={busy}>
        {medicine?.status === 'active' ? 'Save' : medicine ? 'Save and add to the catalogue' : 'Add to the catalogue'}
      </Button>
      {medicine && medicine.status !== 'archived' ? (
        <Button look="danger" disabled={busy} onClick={() => void remove.onSubmit()}>
          {medicine.status === 'active' ? 'Take out of the catalogue' : 'Refuse'}
        </Button>
      ) : null}
    </form>
  );
}

export function MedicineDialog(props: MedicineDialogProps) {
  const { medicine, onClose } = props;
  const categories = useQuery({ queryKey: ['admin', 'medicines', 'categories'], queryFn: ({ signal }) => getAllCategories(signal) });
  return (
    <Dialog title={medicine ? `${medicine.brandName} ${medicine.strength}` : 'Add a medicine'} onClose={onClose}>
      <QueryState query={categories} label="Loading the categories">
        {(list) => <MedicineForm {...props} categories={list} />}
      </QueryState>
    </Dialog>
  );
}
