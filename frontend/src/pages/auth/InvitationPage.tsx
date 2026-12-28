import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link } from 'react-router-dom';
import { z } from 'zod';
import { Button } from '../../components/common/Button';
import { Card } from '../../components/common/Card';
import { ErrorState } from '../../components/common/ErrorState';
import { Notice } from '../../components/common/Notice';
import { TextField } from '../../components/forms/TextField';
import { acceptInvitation } from '../../services/management.service';
import { useSubmit } from '../../utils/forms';
import { newPasswordRule } from '../../utils/validation';

const schema = z.object({ newPassword: newPasswordRule });

/** Opened from the email to a new administrator. The token is after the #, which a browser never sends to a server. */
export function InvitationPage() {
  const [token] = useState(() => window.location.hash.slice(1));
  const [isDone, setIsDone] = useState(false);
  const form = useForm({ resolver: zodResolver(schema), defaultValues: { newPassword: '' } });
  const { onSubmit, error, busy } = useSubmit(form, async ({ newPassword }) => {
    await acceptInvitation(token, newPassword);
    window.history.replaceState(window.history.state, '', window.location.pathname); // the used token leaves the address
    setIsDone(true);
  });
  return (
    <>
      <h1 className="page-title">Welcome to PharmaChoice</h1>
      <Card>
        {isDone ? (
          <>
            <Notice tone="good">Your account is ready. Sign in with your email. We then send a code to your mobile number.</Notice>
            <Link to="/login" className="flex min-h-11 items-center self-start text-link">
              Sign in
            </Link>
          </>
        ) : token ? (
          <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
            <p>You are invited as an administrator. Choose your password.</p>
            <TextField
              label="Password"
              type="password"
              autoComplete="new-password"
              hint="At least 10 characters"
              error={form.formState.errors.newPassword?.message}
              {...form.register('newPassword')}
            />
            {error ? <ErrorState error={error} /> : null}
            <Button type="submit" disabled={busy}>
              Save and continue
            </Button>
          </form>
        ) : (
          <p>This link is not complete. Open it again from your email, or ask for a new invitation.</p>
        )}
      </Card>
    </>
  );
}
