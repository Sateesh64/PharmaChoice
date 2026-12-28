import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link } from 'react-router-dom';
import { Button } from '../../components/common/Button';
import { Card } from '../../components/common/Card';
import { ErrorState } from '../../components/common/ErrorState';
import { QueryState } from '../../components/common/QueryState';
import { SelectField } from '../../components/forms/SelectField';
import { TextField } from '../../components/forms/TextField';
import { Dialog } from '../../components/modals/Dialog';
import { useToast } from '../../components/notifications/Toasts';
import { changeSetting, getSettings } from '../../services/management.service';
import type { Setting, SettingValue } from '../../types/admin';
import { formatDateTime } from '../../utils/format';
import { useSubmit } from '../../utils/forms';

function describe({ rule, value }: Setting): string {
  if (rule.kind === 'boolean') return value ? 'Yes' : 'No';
  if (rule.kind === 'choice') return rule.choices[String(value)] ?? String(value);
  if (rule.kind === 'distances') return `${(value as number[]).join(', ')} ${rule.unit}`;
  return `${String(value)} ${rule.unit}`;
}

/** Text that is not a number becomes NaN, which the API refuses with a message for this field. */
function read(rule: Setting['rule'], text: string): SettingValue {
  if (rule.kind === 'boolean') return text === 'true';
  if (rule.kind === 'choice') return text;
  if (rule.kind === 'distances') return text.split(',').map((part) => Number(part.trim() || Number.NaN));
  return Number(text.trim() || Number.NaN);
}

const hintOf = (rule: Setting['rule']) =>
  rule.kind === 'number' ? `From ${rule.min} to ${rule.max} ${rule.unit}` : rule.kind === 'distances' ? `Up to 5 distances in ${rule.unit}, the nearest first, with commas between them` : '';

function EditDialog({ setting, onSaved, onClose }: { setting: Setting; onSaved: () => Promise<unknown>; onClose: () => void }) {
  const { rule, value } = setting;
  const form = useForm({ defaultValues: { value: Array.isArray(value) ? value.join(', ') : String(value), reason: '' } });
  const { errors } = form.formState;
  const { onSubmit, error, busy } = useSubmit(form, async (values) => {
    await changeSetting(setting.key, read(rule, values.value), values.reason.trim());
    await onSaved();
    onClose();
  });
  const isText = rule.kind === 'number' || rule.kind === 'distances';
  const field = form.register('value', {
    validate: (text) => !isText || [read(rule, text)].flat().every((part) => Number.isFinite(part)) || (rule.kind === 'number' ? 'Enter a number' : 'Enter numbers with commas between them'),
  });
  const choices = rule.kind === 'boolean' ? { true: 'Yes', false: 'No' } : rule.kind === 'choice' ? rule.choices : {};
  return (
    <Dialog title={setting.label} onClose={onClose}>
      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
        {isText ? (
          <TextField label="New value" inputMode={rule.kind === 'number' ? 'decimal' : 'text'} hint={hintOf(rule)} error={errors.value?.message} {...field} />
        ) : (
          <SelectField label="New value" error={errors.value?.message} {...field}>
            {Object.entries(choices).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </SelectField>
        )}
        <TextField
          label="Reason, for the log"
          maxLength={200}
          error={errors.reason?.message}
          {...form.register('reason', { validate: (text) => text.trim() !== '' || 'Enter a reason' })}
        />
        <p className="text-sm text-muted">This works at once for everything that starts from now on. Times that already run do not change.</p>
        {error ? <ErrorState error={error} /> : null}
        <Button type="submit" disabled={busy}>
          Save
        </Button>
      </form>
    </Dialog>
  );
}

export function SettingsPage() {
  const [editing, setEditing] = useState<Setting>();
  const queryClient = useQueryClient();
  const toast = useToast();
  const settings = useQuery({ queryKey: ['admin', 'settings'], queryFn: ({ signal }) => getSettings(signal) });
  return (
    <>
      <h1 className="page-title">Settings</h1>
      <p>
        Commission, delivery fees and taxes are under{' '}
        <Link to="/admin/fees" className="text-link">
          Fees
        </Link>
        , because they change on a chosen day.
      </p>
      <QueryState query={settings} label="Loading the settings">
        {(list) => (
          <div className="grid items-start gap-4 xl:grid-cols-2">
            {[...new Set(list.map(({ group }) => group))].map((group) => (
              <Card key={group} title={group}>
                <ul className="flex flex-col divide-y divide-line">
                  {list
                    .filter((setting) => setting.group === group)
                    .map((setting) => (
                      <li key={setting.key} className="flex items-center justify-between gap-3 py-2.5">
                        <span className="flex min-w-0 flex-col gap-0.5">
                          <span className="text-sm text-muted">{setting.label}</span>
                          <span className="font-semibold">{describe(setting)}</span>
                          {setting.updatedBy ? (
                            <span className="text-sm text-muted">
                              Changed by {setting.updatedBy}, {formatDateTime(setting.updatedAt)}
                            </span>
                          ) : null}
                        </span>
                        <Button look="secondary" aria-label={`Change: ${setting.label}`} onClick={() => setEditing(setting)}>
                          Change
                        </Button>
                      </li>
                    ))}
                </ul>
              </Card>
            ))}
          </div>
        )}
      </QueryState>
      {editing ? (
        <EditDialog
          setting={editing}
          onSaved={async () => {
            await queryClient.invalidateQueries({ queryKey: ['admin', 'settings'] });
            toast('Saved');
          }}
          onClose={() => setEditing(undefined)}
        />
      ) : null}
    </>
  );
}
