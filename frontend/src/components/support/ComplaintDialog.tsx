import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { raiseComplaint } from '../../services/support.service';
import { complaintCategories, type Complaint, type ComplaintCategory } from '../../types/support';
import { useSubmit } from '../../utils/forms';
import { Button } from '../common/Button';
import { ErrorState } from '../common/ErrorState';
import { Notice } from '../common/Notice';
import { FileButton } from '../forms/FileButton';
import { SelectField } from '../forms/SelectField';
import { TextArea } from '../forms/TextArea';
import { TextField } from '../forms/TextField';
import { Dialog } from '../modals/Dialog';

const MAX_FILES = 3;
const dangerous: string[] = ['wrong_medicine', 'expired_medicine', 'safety'];

interface ComplaintDialogProps {
  /** The order that it is about. */
  order?: { id: string; requestNumber: string } | undefined;
  onSaved: (complaint: Complaint) => void;
  onClose: () => void;
}

export function ComplaintDialog({ order, onSaved, onClose }: ComplaintDialogProps) {
  const [files, setFiles] = useState<{ id: string; name: string }[]>([]);
  const form = useForm({ defaultValues: { category: '', subject: '', message: '' } });
  const { errors } = form.formState;
  const { onSubmit, error, busy } = useSubmit(form, async ({ category, subject, message }) => {
    onSaved(
      await raiseComplaint({
        category: category as ComplaintCategory,
        subject: subject.trim(),
        message: message.trim(),
        ...(order ? { requestId: order.id } : {}),
        fileIds: files.map(({ id }) => id),
      }),
    );
    onClose();
  });
  const filled = (words: string) => ({ validate: (text: string) => text.trim() !== '' || words });
  return (
    <Dialog title={order ? `Help with ${order.requestNumber}` : 'Tell us what is wrong'} onClose={onClose}>
      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
        <SelectField label="What is it about?" error={errors.category?.message} {...form.register('category', { required: 'Choose one' })}>
          <option value="">Choose one</option>
          {Object.entries(complaintCategories).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </SelectField>
        {dangerous.includes(form.watch('category')) ? (
          <Notice tone="wait">Do not take a medicine you are not sure about. If somebody took it and feels unwell, call a doctor or 112 now.</Notice>
        ) : null}
        <TextField label="In a few words" maxLength={160} error={errors.subject?.message} {...form.register('subject', filled('Say in a few words what it is about'))} />
        <TextArea label="What happened?" maxLength={2000} error={errors.message?.message} {...form.register('message', filled('Tell us what happened'))} />
        {files.length < MAX_FILES ? <FileButton label="Add a photo" purpose="complaint" onUploaded={(file) => setFiles((current) => [...current, file])} /> : null}
        {files.length ? <p>Added: {files.map(({ name }) => name).join(', ')}</p> : null}
        {error ? <ErrorState error={error} /> : null}
        <Button type="submit" disabled={busy}>
          Send
        </Button>
      </form>
    </Dialog>
  );
}
