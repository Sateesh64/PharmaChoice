import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { AccountBadge, SuspendButton } from '../../components/admin/AccountStatus';
import { Button } from '../../components/common/Button';
import { ErrorState } from '../../components/common/ErrorState';
import { PagedList } from '../../components/common/PagedList';
import { TextField } from '../../components/forms/TextField';
import { ConfirmDialog } from '../../components/modals/ConfirmDialog';
import { Dialog } from '../../components/modals/Dialog';
import { useToast } from '../../components/notifications/Toasts';
import { useUser } from '../../context/AuthContext';
import { usePages } from '../../hooks/usePages';
import { getAdmins, inviteAdmin, withdrawInvitation } from '../../services/management.service';
import type { User } from '../../types/auth';
import { formatPhone } from '../../utils/format';
import { useSubmit } from '../../utils/forms';
import { emailRule, phoneRule } from '../../utils/validation';

const schema = z.object({
  fullName: z.string().trim().min(2, 'Enter the full name').max(120),
  email: emailRule,
  phone: phoneRule,
  currentPassword: z.string().min(1, 'Enter your password'),
});

function InviteDialog({ onSaved, onClose }: { onSaved: () => void; onClose: () => void }) {
  const form = useForm({ resolver: zodResolver(schema), defaultValues: { fullName: '', email: '', phone: '', currentPassword: '' } });
  const { errors } = form.formState;
  const { onSubmit, error, busy } = useSubmit(form, async (values) => {
    await inviteAdmin(values);
    onSaved();
    onClose();
  });
  return (
    <Dialog title="Invite an administrator" onClose={onClose}>
      <p>An administrator can see all orders and customers, decide refunds and change the settings.</p>
      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
        <TextField label="Full name" autoComplete="off" error={errors.fullName?.message} {...form.register('fullName')} />
        <TextField label="Email" type="email" autoComplete="off" hint="We send the invitation there. It works for 48 hours" error={errors.email?.message} {...form.register('email')} />
        <TextField label="Mobile number" type="tel" autoComplete="off" hint="Each sign-in sends a code to it" error={errors.phone?.message} {...form.register('phone')} />
        <TextField label="Your own password" type="password" autoComplete="current-password" error={errors.currentPassword?.message} {...form.register('currentPassword')} />
        {error ? <ErrorState error={error} /> : null}
        <Button type="submit" disabled={busy}>
          Send the invitation
        </Button>
      </form>
    </Dialog>
  );
}

export function AdminsPage() {
  const me = useUser();
  const [isInviting, setIsInviting] = useState(false);
  const [withdrawing, setWithdrawing] = useState<User>();
  const queryClient = useQueryClient();
  const toast = useToast();
  const admins = usePages(['admin', 'admins'], getAdmins);
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['admin', 'admins'] });
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="page-title">Administrators</h1>
        <Button onClick={() => setIsInviting(true)}>Invite an administrator</Button>
      </div>
      <PagedList query={admins} label="Loading administrators" empty="No administrators.">
        {(admin) => (
          <>
            <span className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold">
                {admin.fullName}
                {admin.id === me.id ? ' (you)' : ''}
              </span>
              <AccountBadge status={admin.status} />
            </span>
            <span>{[admin.phone && formatPhone(admin.phone), admin.email].filter(Boolean).join(', ')}</span>
            {admin.id === me.id ? null : (
              <span>
                {admin.status === 'pending' ? (
                  <Button look="danger" aria-label={`Withdraw the invitation of ${admin.fullName}`} onClick={() => setWithdrawing(admin)}>
                    Withdraw the invitation
                  </Button>
                ) : (
                  <SuspendButton user={admin} />
                )}
              </span>
            )}
          </>
        )}
      </PagedList>
      {isInviting ? (
        <InviteDialog
          onSaved={() => {
            void refresh();
            toast('The invitation is on its way');
          }}
          onClose={() => setIsInviting(false)}
        />
      ) : null}
      {withdrawing ? (
        <ConfirmDialog
          title={`Withdraw the invitation of ${withdrawing.fullName}?`}
          message="The link in the email stops working."
          confirmLabel="Withdraw"
          onConfirm={async () => {
            await withdrawInvitation(withdrawing.id);
            await refresh();
          }}
          onClose={() => setWithdrawing(undefined)}
        />
      ) : null}
    </>
  );
}
