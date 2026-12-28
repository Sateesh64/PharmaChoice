import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useNavigate } from 'react-router-dom';
import { z } from 'zod';
import { Button } from '../../components/common/Button';
import { Card } from '../../components/common/Card';
import { ErrorState } from '../../components/common/ErrorState';
import { CodeStep } from '../../components/forms/CodeStep';
import { TextField } from '../../components/forms/TextField';
import * as authService from '../../services/auth.service';
import type { CodeSent, ResetGrant } from '../../types/auth';
import { useSubmit } from '../../utils/forms';
import { contactRule, newPasswordRule } from '../../utils/validation';

const contactSchema = z.object({ destination: contactRule });
const passwordSchema = z.object({ newPassword: newPasswordRule });

function NewPasswordForm({ resetToken }: { resetToken: string }) {
  const navigate = useNavigate();
  const form = useForm({ resolver: zodResolver(passwordSchema), defaultValues: { newPassword: '' } });
  const { onSubmit, error, busy } = useSubmit(form, async ({ newPassword }) => {
    await authService.resetPassword(resetToken, newPassword);
    await navigate('/login', { replace: true, state: { passwordReset: true } });
  });
  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
      <TextField
        label="New password"
        type="password"
        autoComplete="new-password"
        hint="At least 10 characters"
        autoFocus
        error={form.formState.errors.newPassword?.message}
        {...form.register('newPassword')}
      />
      {error ? <ErrorState error={error} /> : null}
      <Button type="submit" disabled={busy}>
        Save new password
      </Button>
    </form>
  );
}

export function ForgotPasswordPage() {
  const [sent, setSent] = useState<CodeSent>();
  const [grant, setGrant] = useState<ResetGrant>();
  const form = useForm({ resolver: zodResolver(contactSchema), defaultValues: { destination: '' } });
  const askForCode = async ({ destination }: z.infer<typeof contactSchema>) => setSent(await authService.requestCode(destination, 'reset_password'));
  const { onSubmit, error, busy } = useSubmit(form, askForCode);

  return (
    <>
      <h1 className="page-title">{grant ? 'Choose a new password' : sent ? 'Enter the code' : 'Forgot password'}</h1>
      <Card>
        {grant ? (
          <NewPasswordForm resetToken={grant.resetToken} />
        ) : sent ? (
          <CodeStep
            sent={sent}
            isUncertain
            onCode={async (code) => setGrant((await authService.verifyCode(sent.challengeId, code)) as ResetGrant)}
            onResend={() => askForCode(form.getValues())}
            onBack={() => setSent(undefined)}
          />
        ) : (
          <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
            <TextField
              label="Mobile number or email"
              autoComplete="username"
              hint="Administrators must use their email"
              error={form.formState.errors.destination?.message}
              {...form.register('destination')}
            />
            {error ? <ErrorState error={error} /> : null}
            <Button type="submit" disabled={busy}>
              Send a code
            </Button>
          </form>
        )}
      </Card>
      <Link to="/login" className="flex min-h-11 items-center text-link">
        Back to sign in
      </Link>
    </>
  );
}
