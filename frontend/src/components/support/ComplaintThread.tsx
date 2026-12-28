import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { replyToComplaint } from '../../services/support.service';
import type { Complaint } from '../../types/support';
import { formatDateTime } from '../../utils/format';
import { useSubmit } from '../../utils/forms';
import { Button } from '../common/Button';
import { Card } from '../common/Card';
import { ErrorState } from '../common/ErrorState';
import { FileButton } from '../forms/FileButton';
import { TextArea } from '../forms/TextArea';
import { FileViewer } from '../modals/FileViewer';

interface ComplaintThreadProps {
  complaint: Complaint;
  isAdmin: boolean;
  onChanged: (complaint: Complaint) => void;
}

function Reply({ complaint, isAdmin, onChanged }: ComplaintThreadProps) {
  const [file, setFile] = useState<{ id: string; name: string }>();
  const form = useForm({ defaultValues: { body: '', isInternal: false } });
  const { onSubmit, error, busy } = useSubmit(form, async ({ body, isInternal }) => {
    onChanged(await replyToComplaint(complaint.id, { body: body.trim(), ...(file ? { fileId: file.id } : {}), ...(isInternal ? { isInternal } : {}) }));
    form.reset();
    setFile(undefined);
  });
  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-3 border-t border-line pt-3">
      <TextArea
        label="Your message"
        maxLength={2000}
        error={form.formState.errors.body?.message}
        {...form.register('body', { validate: (text) => text.trim() !== '' || 'Write a message' })}
      />
      {isAdmin ? (
        <label className="flex min-h-11 items-center gap-3">
          <input type="checkbox" className="size-5" {...form.register('isInternal')} />
          Only a note for other administrators
        </label>
      ) : (
        <FileButton label={file ? `Added: ${file.name}` : 'Add a photo'} purpose="complaint" onUploaded={setFile} />
      )}
      {error ? <ErrorState error={error} /> : null}
      <Button type="submit" className="self-start" disabled={busy}>
        Send
      </Button>
    </form>
  );
}

export function ComplaintThread(props: ComplaintThreadProps) {
  const { complaint, isAdmin } = props;
  const [viewing, setViewing] = useState<string>();
  return (
    <Card title="Messages">
      <ol className="flex flex-col gap-3">
        {complaint.messages.map((message) => {
          const isOurs = (message.senderRole === 'admin') === isAdmin;
          return (
            <li key={message.id} className={`flex max-w-[90%] flex-col gap-1 rounded-xl px-3.5 py-3 ${isOurs ? 'self-end bg-brand/10' : 'self-start bg-ground'}`}>
              <span className="text-sm font-semibold">
                {message.senderName}
                {message.isInternal ? ' (note, not shown to the person)' : ''}
              </span>
              <span className="break-words whitespace-pre-wrap">{message.body}</span>
              {message.fileId ? (
                <button type="button" className="min-h-11 cursor-pointer self-start text-link" onClick={() => setViewing(message.fileId)}>
                  Open the file
                </button>
              ) : null}
              <span className="text-sm text-muted">{formatDateTime(message.createdAt)}</span>
            </li>
          );
        })}
      </ol>
      {complaint.canReply ? <Reply {...props} /> : <p className="text-muted">This complaint is closed. If something is still wrong, start a new one.</p>}
      {viewing ? <FileViewer fileId={viewing} title="File of this complaint" onClose={() => setViewing(undefined)} /> : null}
    </Card>
  );
}
