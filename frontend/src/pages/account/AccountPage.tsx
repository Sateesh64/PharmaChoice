import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link } from 'react-router-dom';
import { z } from 'zod';
import { Button } from '../../components/common/Button';
import { Card } from '../../components/common/Card';
import { ErrorState } from '../../components/common/ErrorState';
import { Notice } from '../../components/common/Notice';
import { Skeleton } from '../../components/common/Skeleton';
import { StatusBadge } from '../../components/common/StatusBadge';
import { TextField } from '../../components/forms/TextField';
import { Dialog } from '../../components/modals/Dialog';
import { PushCard } from '../../components/notifications/PushCard';
import { useToast } from '../../components/notifications/Toasts';
import { useAuth, useUser } from '../../context/AuthContext';
import { toApiError } from '../../services/apiClient';
import * as authService from '../../services/auth.service';
import { describeDevice, formatDateTime } from '../../utils/format';
import { useSubmit } from '../../utils/forms';
import { newPasswordRule } from '../../utils/validation';
import { DetailsCard } from './DetailsCard';

const changeSchema = z.object({ currentPassword: z.string().min(1, 'Enter your current password'), newPassword: newPasswordRule });
const firstSchema = z.object({ currentPassword: z.string(), newPassword: newPasswordRule });

function PasswordCard() {
  // Someone who has only ever used codes has no password yet, so there is no current one to ask for.
  const [hasPassword, setHasPassword] = useState(useUser().hasPassword);
  const queryClient = useQueryClient();
  const [saved, setSaved] = useState(false);
  const form = useForm({ resolver: zodResolver(hasPassword ? changeSchema : firstSchema), defaultValues: { currentPassword: '', newPassword: '' } });
  const { onSubmit, error, busy } = useSubmit(form, async ({ currentPassword, newPassword }) => {
    setSaved(false);
    await authService.changePassword(hasPassword ? { currentPassword, newPassword } : { newPassword });
    setSaved(true);
    setHasPassword(true);
    form.reset();
    await queryClient.invalidateQueries({ queryKey: ['devices'] });
  });
  const { errors } = form.formState;
  return (
    <Card title={hasPassword ? 'Change password' : 'Add a password'}>
      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
        {hasPassword ? (
          <TextField
            label="Current password"
            type="password"
            autoComplete="current-password"
            error={errors.currentPassword?.message}
            {...form.register('currentPassword')}
          />
        ) : null}
        <TextField
          label="New password"
          type="password"
          autoComplete="new-password"
          hint="At least 10 characters"
          error={errors.newPassword?.message}
          {...form.register('newPassword')}
        />
        {error ? <ErrorState error={error} /> : null}
        {saved ? <Notice tone="good">Password saved. Your other devices were signed out.</Notice> : null}
        <Button type="submit" look="secondary" disabled={busy}>
          {hasPassword ? 'Change password' : 'Add password'}
        </Button>
      </form>
    </Card>
  );
}

function DevicesCard() {
  const queryClient = useQueryClient();
  const devices = useQuery({ queryKey: ['devices'], queryFn: ({ signal }) => authService.getDevices(signal) });
  const end = useMutation({
    mutationFn: authService.endDevice,
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['devices'] }),
  });
  return (
    <Card title="Where you are signed in">
      {devices.isPending ? <Skeleton lines={2} label="Loading your devices" /> : null}
      {devices.isError ? <ErrorState error={toApiError(devices.error)} onRetry={() => void devices.refetch()} /> : null}
      {end.isError ? <ErrorState error={toApiError(end.error)} /> : null}
      <ul className="flex flex-col divide-y divide-line">
        {devices.data?.map((device) => (
          <li key={device.id} className="flex items-center justify-between gap-3 py-3">
            <span className="flex flex-col">
              <span className="font-semibold">{describeDevice(device.userAgent)}</span>
              <span className="text-sm text-muted">Last active {formatDateTime(device.lastActiveAt)}</span>
            </span>
            {device.isCurrent ? (
              <StatusBadge tone="good">This device</StatusBadge>
            ) : (
              <Button look="secondary" disabled={end.isPending} onClick={() => end.mutate(device.id)}>
                Sign out
              </Button>
            )}
          </li>
        ))}
      </ul>
    </Card>
  );
}

function CloseAccountCard() {
  const user = useUser();
  const { forget } = useAuth();
  const toast = useToast();
  const [isOpen, setIsOpen] = useState(false);
  const form = useForm({ defaultValues: { currentPassword: '' } });
  const { onSubmit, error, busy } = useSubmit(form, async ({ currentPassword }) => {
    await authService.closeAccount(currentPassword);
    toast('Your account is closed');
    forget();
  });
  if (!user.roles.includes('customer')) return null;
  return (
    <Card title="Close your account">
      <p className="text-muted">
        We remove your name, contacts and saved addresses. The records of past orders are kept, because pharmacies must keep them.
      </p>
      <Button look="danger" onClick={() => setIsOpen(true)}>
        Close my account
      </Button>
      {isOpen ? (
        <Dialog title="Close your account?" onClose={() => setIsOpen(false)}>
          <p>This cannot be undone.</p>
          <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
            <TextField
              label="Your password"
              type="password"
              autoComplete="current-password"
              error={form.formState.errors.currentPassword?.message}
              {...form.register('currentPassword', { required: 'Enter your password' })}
            />
            {error ? <ErrorState error={error} /> : null}
            <Button type="submit" look="danger" disabled={busy}>
              Close my account
            </Button>
          </form>
        </Dialog>
      ) : null}
    </Card>
  );
}

export function AccountPage() {
  const user = useUser();
  return (
    <>
      <h1 className="page-title">Account</h1>
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <DetailsCard />
        {user.roles.includes('customer') ? (
          <Card title="Your orders">
            <Link to="/customer/payments" className="flex min-h-11 items-center self-start text-link">
              Payments and refunds
            </Link>
            <Link to="/customer/addresses" className="flex min-h-11 items-center self-start text-link">
              Manage addresses
            </Link>
          </Card>
        ) : null}
        {user.roles.includes('customer') || user.roles.includes('rider') ? (
          <Card title="Help">
            <p>Something went wrong? Write to us and read our answers here.</p>
            <Link to={`/${user.roles[0]}/help`} className="flex min-h-11 items-center self-start text-link">
              Help and complaints
            </Link>
          </Card>
        ) : null}
        <PushCard />
        <DevicesCard />
        <PasswordCard />
        <CloseAccountCard />
      </div>
    </>
  );
}
