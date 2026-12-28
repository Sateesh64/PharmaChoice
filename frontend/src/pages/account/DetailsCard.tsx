import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { Button } from '../../components/common/Button';
import { Card } from '../../components/common/Card';
import { ErrorState } from '../../components/common/ErrorState';
import { StatusBadge } from '../../components/common/StatusBadge';
import { CodeStep } from '../../components/forms/CodeStep';
import { TextField } from '../../components/forms/TextField';
import { Dialog } from '../../components/modals/Dialog';
import { useToast } from '../../components/notifications/Toasts';
import { useAuth, useUser } from '../../context/AuthContext';
import * as authService from '../../services/auth.service';
import type { CodeSent, User } from '../../types/auth';
import { formatPhone } from '../../utils/format';
import { useSubmit } from '../../utils/forms';
import { emailRule, phoneRule } from '../../utils/validation';

type Kind = 'phone' | 'email';
const words = { phone: 'mobile number', email: 'email' };
const shape = { value: z.string(), currentPassword: z.string() };
const schemas = { phone: z.object({ ...shape, value: phoneRule }), email: z.object({ ...shape, value: emailRule }) };

/** A new contact counts only after the code sent to it has been entered. */
function ContactDialog({ kind, onClose }: { kind: Kind; onClose: () => void }) {
  const user = useUser();
  const { updateUser } = useAuth();
  const toast = useToast();
  const queryClient = useQueryClient();
  const [sent, setSent] = useState<CodeSent>();
  const isConfirmed = kind === 'phone' ? user.phoneVerified : user.emailVerified;
  const needsPassword = isConfirmed && user.hasPassword;
  const form = useForm({
    resolver: zodResolver(schemas[kind]),
    defaultValues: { value: isConfirmed ? '' : (user[kind] ?? ''), currentPassword: '' },
  });
  const { errors } = form.formState;

  const ask = async (values: { value: string; currentPassword: string }) =>
    setSent(
      await authService.requestContactChange({
        [kind]: values.value,
        ...(needsPassword ? { currentPassword: values.currentPassword } : {}),
      }),
    );
  const { onSubmit, error, busy } = useSubmit(form, ask);
  const confirm = async (code: string) => {
    if (!sent) return;
    updateUser(await authService.confirmContactChange(sent.challengeId, code));
    void queryClient.invalidateQueries({ queryKey: ['devices'] });
    toast(`Your ${words[kind]} is confirmed`);
    onClose();
  };

  return (
    <Dialog title={isConfirmed ? `Change your ${words[kind]}` : `Confirm your ${words[kind]}`} onClose={onClose}>
      {sent ? (
        <CodeStep sent={sent} onCode={confirm} onResend={() => ask(form.getValues())} onBack={() => setSent(undefined)} />
      ) : (
        <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
          <TextField
            label={kind === 'phone' ? 'Mobile number' : 'Email'}
            type={kind === 'phone' ? 'tel' : 'email'}
            autoComplete={kind === 'phone' ? 'tel' : 'email'}
            error={errors.value?.message}
            {...form.register('value')}
          />
          {needsPassword ? (
            <TextField
              label="Your password"
              type="password"
              autoComplete="current-password"
              error={errors.currentPassword?.message}
              {...form.register('currentPassword')}
            />
          ) : null}
          {error ? <ErrorState error={error} /> : null}
          <Button type="submit" disabled={busy}>
            Send a code
          </Button>
        </form>
      )}
    </Dialog>
  );
}

function NameDialog({ user, onClose }: { user: User; onClose: () => void }) {
  const { updateUser } = useAuth();
  const toast = useToast();
  const form = useForm({
    resolver: zodResolver(z.object({ fullName: z.string().trim().min(2, 'Enter your full name').max(120) })),
    defaultValues: { fullName: user.fullName },
  });
  const { onSubmit, error, busy } = useSubmit(form, async ({ fullName }) => {
    updateUser(await authService.renameUser(fullName));
    toast('Name saved');
    onClose();
  });
  return (
    <Dialog title="Change your name" onClose={onClose}>
      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
        <TextField label="Full name" autoComplete="name" error={form.formState.errors.fullName?.message} {...form.register('fullName')} />
        {error ? <ErrorState error={error} /> : null}
        <Button type="submit" disabled={busy}>
          Save name
        </Button>
      </form>
    </Dialog>
  );
}

function Row({ name, value, isConfirmed, onEdit }: { name: string; value: string | null; isConfirmed?: boolean; onEdit: () => void }) {
  const action = isConfirmed === false && value ? 'Confirm' : value ? 'Change' : 'Add';
  return (
    <div className="flex items-center justify-between gap-3">
      <div className="flex min-w-0 flex-col items-start gap-1">
        <span className="text-sm text-muted">{name}</span>
        <span className="font-semibold break-all">{value ?? 'None'}</span>
        {isConfirmed === false && value ? <StatusBadge tone="wait">Not confirmed</StatusBadge> : null}
      </div>
      <Button look="secondary" aria-label={`${action} ${name.toLowerCase()}`} onClick={onEdit}>
        {action}
      </Button>
    </div>
  );
}

export function DetailsCard() {
  const user = useUser();
  const [open, setOpen] = useState<Kind | 'name'>();
  const close = () => setOpen(undefined);
  return (
    <Card title="Your details">
      <Row name="Name" value={user.fullName} onEdit={() => setOpen('name')} />
      <Row name="Mobile number" value={user.phone ? formatPhone(user.phone) : null} isConfirmed={user.phoneVerified} onEdit={() => setOpen('phone')} />
      <Row name="Email" value={user.email} isConfirmed={user.emailVerified} onEdit={() => setOpen('email')} />
      {user.email && !user.emailVerified ? (
        <p className="text-sm text-muted">Until you confirm your email, codes go to your mobile number only, and someone else could claim the address.</p>
      ) : null}
      {open === 'name' ? <NameDialog user={user} onClose={close} /> : null}
      {open === 'phone' || open === 'email' ? <ContactDialog kind={open} onClose={close} /> : null}
    </Card>
  );
}
