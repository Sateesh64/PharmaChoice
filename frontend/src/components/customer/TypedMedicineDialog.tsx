import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { useRequestDraft } from '../../context/RequestDraftContext';
import { Button } from '../common/Button';
import { FileButton } from '../forms/FileButton';
import { TextField } from '../forms/TextField';
import { Dialog } from '../modals/Dialog';
import { useToast } from '../notifications/Toasts';

const schema = z.object({
  medicineName: z.string().trim().min(2, 'Enter the medicine name').max(200),
  strength: z.string().trim().max(80),
  unit: z.string().trim().min(1, 'Enter the unit, such as strip').max(30, 'Use at most 30 characters'),
});

/** For a medicine that is not in the catalogue. A photo of the old packet helps the pharmacist. */
export function TypedMedicineDialog({ initialName, onClose }: { initialName: string; onClose: () => void }) {
  const { addItem } = useRequestDraft();
  const toast = useToast();
  const [photo, setPhoto] = useState<{ id: string; name: string }>();
  const form = useForm({ resolver: zodResolver(schema), defaultValues: { medicineName: initialName, strength: '', unit: 'strip' } });
  const { errors } = form.formState;
  const add = form.handleSubmit((values) => {
    addItem({
      ...values,
      quantity: 1,
      allowSubstitute: false,
      prescriptionRule: 'not_required',
      ...(photo ? { referenceFileId: photo.id, photoName: photo.name } : {}),
    });
    toast(`${values.medicineName} added to your list`);
    onClose();
  });
  return (
    <Dialog title="Type a medicine" onClose={onClose}>
      <form onSubmit={add} noValidate className="flex flex-col gap-4">
        <TextField label="Medicine name" error={errors.medicineName?.message} {...form.register('medicineName')} />
        <TextField label="Strength (optional)" hint="For example 500 mg" error={errors.strength?.message} {...form.register('strength')} />
        <TextField label="Unit" hint="For example strip, bottle or tube" error={errors.unit?.message} {...form.register('unit')} />
        {photo ? <p>Photo added: {photo.name}</p> : <FileButton label="Add a photo of the packet (optional)" purpose="reference" onUploaded={setPhoto} />}
        <Button type="submit">Add to my list</Button>
      </form>
    </Dialog>
  );
}
