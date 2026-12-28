import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Button } from '../../components/common/Button';
import { Card } from '../../components/common/Card';
import { PagedList } from '../../components/common/PagedList';
import { SelectField } from '../../components/forms/SelectField';
import { TextArea } from '../../components/forms/TextArea';
import { TextField } from '../../components/forms/TextField';
import { ConfirmDialog } from '../../components/modals/ConfirmDialog';
import { useToast } from '../../components/notifications/Toasts';
import { usePages } from '../../hooks/usePages';
import { announce, getAnnouncements } from '../../services/live.service';
import type { Audience } from '../../types/live';
import { formatDateTime } from '../../utils/format';

const audiences: Record<Audience, string> = { customers: 'All customers', pharmacies: 'All pharmacies', riders: 'All riders' };
const empty = { audience: 'customers' as Audience, title: '', body: '' };

/** One message to everyone with the same role. It cannot be called back, so it is shown once more before it goes out. */
export function AnnouncementsPage() {
  const queryClient = useQueryClient();
  const toast = useToast();
  const announcements = usePages(['admin', 'announcements'], getAnnouncements);
  const form = useForm({ defaultValues: empty });
  const { errors } = form.formState;
  const [ready, setReady] = useState<typeof empty>();
  return (
    <>
      <h1 className="page-title">Announcements</h1>
      <Card title="Write an announcement">
        <form
          noValidate
          className="flex max-w-xl flex-col gap-4"
          onSubmit={(event) => void form.handleSubmit(({ audience, title, body }) => setReady({ audience, title: title.trim(), body: body.trim() }))(event)}
        >
          <SelectField label="Who gets it" {...form.register('audience')}>
            {Object.entries(audiences).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </SelectField>
          <TextField label="Title" maxLength={120} error={errors.title?.message} {...form.register('title', { validate: (text) => text.trim() !== '' || 'Enter a title' })} />
          <TextArea label="Message" maxLength={400} error={errors.body?.message} {...form.register('body', { validate: (text) => text.trim() !== '' || 'Enter a message' })} />
          <p className="text-sm text-muted">It can appear on a locked screen, so do not name a medicine or a person.</p>
          <Button type="submit" className="self-start">
            Check and send
          </Button>
        </form>
      </Card>
      <h2 className="section-title">Sent</h2>
      <PagedList query={announcements} label="Loading announcements" empty="No announcement was sent yet.">
        {({ title, body, audience, recipients, createdBy, createdAt }) => (
          <>
            <span className="font-semibold">{title}</span>
            <span>{body}</span>
            <span className="text-sm text-muted">
              {audiences[audience]}
              {recipients === undefined ? '' : ` (${recipients})`}, by {createdBy}, {formatDateTime(createdAt)}
            </span>
          </>
        )}
      </PagedList>
      {ready ? (
        <ConfirmDialog
          title={`Send this to ${audiences[ready.audience].toLowerCase()}?`}
          message={`${ready.title}: ${ready.body}`}
          confirmLabel="Send now"
          onConfirm={async () => {
            await announce(ready);
            form.reset(empty);
            toast('The announcement is on its way');
            await queryClient.invalidateQueries({ queryKey: ['admin', 'announcements'] });
          }}
          onClose={() => setReady(undefined)}
        />
      ) : null}
    </>
  );
}
