import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { useUser } from '../../context/AuthContext';
import type { DraftPrescription } from '../../context/RequestDraftContext';
import { useSubmit } from '../../utils/forms';
import { Button } from '../common/Button';
import { ErrorState } from '../common/ErrorState';
import { FileButton } from '../forms/FileButton';
import { TextField } from '../forms/TextField';
import { Dialog } from '../modals/Dialog';

const today = () => new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 10); // the date in India
const schema = z.object({
  patientName: z.string().trim().min(2, 'Enter the name on the prescription').max(120),
  prescriberName: z.string().trim().max(120),
  issuedOn: z.string().refine((value) => !value || value <= today(), 'This date is in the future'),
});

interface PrescriptionDialogProps {
  onAdd: (prescription: DraftPrescription) => Promise<void> | void;
  onClose: () => void;
}

export function PrescriptionDialog({ onAdd, onClose }: PrescriptionDialogProps) {
  const user = useUser();
  const [file, setFile] = useState<{ id: string; name: string }>();
  const form = useForm({ resolver: zodResolver(schema), defaultValues: { patientName: user.fullName, prescriberName: '', issuedOn: '' } });
  const { errors } = form.formState;
  const { onSubmit, error, busy } = useSubmit(form, async (values) => {
    if (!file) return;
    await onAdd({ ...values, fileId: file.id, fileName: file.name });
    onClose();
  });
  return (
    <Dialog title="Add a prescription" onClose={onClose}>
      <p className="text-sm text-muted">It is private. Only the pharmacy that handles your order can open it, and an administrator if there is a problem.</p>
      {file ? <p className="font-semibold break-all">{file.name}</p> : <FileButton label="Choose a photo or PDF" purpose="prescription" onUploaded={setFile} />}
      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
        <TextField label="Patient's name" error={errors.patientName?.message} {...form.register('patientName')} />
        <TextField label="Doctor's name (optional)" error={errors.prescriberName?.message} {...form.register('prescriberName')} />
        <TextField label="Date on the prescription (optional)" type="date" max={today()} error={errors.issuedOn?.message} {...form.register('issuedOn')} />
        {error ? <ErrorState error={error} /> : null}
        <Button type="submit" disabled={!file || busy}>
          Add prescription
        </Button>
      </form>
    </Dialog>
  );
}

/** The API expects missing details to be left out, not sent as empty text. */
export const toPrescription = ({ fileId, patientName, prescriberName, issuedOn }: DraftPrescription) => ({
  fileId,
  patientName,
  ...(prescriberName ? { prescriberName } : {}),
  ...(issuedOn ? { issuedOn } : {}),
});
