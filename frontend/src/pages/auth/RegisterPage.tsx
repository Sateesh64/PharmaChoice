import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useSearchParams } from 'react-router-dom';
import { z } from 'zod';
import { Button } from '../../components/common/Button';
import { Card } from '../../components/common/Card';
import { ErrorState } from '../../components/common/ErrorState';
import { CodeStep } from '../../components/forms/CodeStep';
import { TextField } from '../../components/forms/TextField';
import { useAuth } from '../../context/AuthContext';
import * as authService from '../../services/auth.service';
import type { CodeSent, Session } from '../../types/auth';
import { useSubmit } from '../../utils/forms';
import { emailRule, newPasswordRule, phoneRule, PRIVACY_VERSION } from '../../utils/validation';

const choices = [
  { value: 'customer', label: 'Order medicines' },
  { value: 'pharmacy', label: 'Register a pharmacy' },
  { value: 'rider', label: 'Deliver as a rider' },
] as const;

const schema = z.object({
  role: z.enum(['customer', 'pharmacy', 'rider']),
  fullName: z.string().trim().min(2, 'Enter your full name').max(120),
  phone: phoneRule,
  email: emailRule,
  password: newPasswordRule,
  accepted: z.boolean().refine(Boolean, 'Please read and accept the privacy notice'),
});

export function RegisterPage() {
  const { accept } = useAuth();
  const [search] = useSearchParams();
  const asked = choices.find((choice) => choice.value === search.get('as'))?.value ?? 'customer';
  const [sent, setSent] = useState<CodeSent>();
  const [details, setDetails] = useState<authService.Registration>();
  const form = useForm({
    resolver: zodResolver(schema),
    defaultValues: { role: asked, fullName: '', phone: '', email: '', password: '', accepted: false },
  });
  const { errors } = form.formState;

  const { onSubmit, error, busy } = useSubmit(form, async ({ accepted: _accepted, ...values }) => {
    const registration = { ...values, acceptedPrivacyVersion: PRIVACY_VERSION };
    setSent(await authService.register(registration));
    setDetails(registration);
  });

  if (sent && details) {
    return (
      <>
        <h1 className="page-title">Confirm your mobile number</h1>
        <Card>
          <CodeStep
            sent={sent}
            onCode={async (code) => accept((await authService.verifyCode(sent.challengeId, code)) as Session)}
            onResend={async () => setSent(await authService.register(details))}
            onBack={() => setSent(undefined)}
          />
        </Card>
      </>
    );
  }

  return (
    <>
      <h1 className="page-title">Create an account</h1>
      <Card>
        <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
          <fieldset className="flex flex-col gap-2">
            <legend className="pb-2 text-sm font-semibold">What do you want to do?</legend>
            {choices.map((choice) => (
              <label
                key={choice.value}
                className="flex min-h-11.5 items-center gap-3 px-3 choice"
              >
                <input type="radio" value={choice.value} className="size-5" {...form.register('role')} />
                {choice.label}
              </label>
            ))}
          </fieldset>
          <TextField label="Full name" autoComplete="name" error={errors.fullName?.message} {...form.register('fullName')} />
          <TextField
            label="Mobile number"
            type="tel"
            autoComplete="tel"
            hint="We text a code to this number"
            error={errors.phone?.message}
            {...form.register('phone')}
          />
          <TextField label="Email" type="email" autoComplete="email" error={errors.email?.message} {...form.register('email')} />
          <TextField
            label="Password"
            type="password"
            autoComplete="new-password"
            hint="At least 10 characters"
            error={errors.password?.message}
            {...form.register('password')}
          />
          <div className="flex flex-col gap-1.5">
            <label className="flex min-h-11 items-center gap-3">
              <input type="checkbox" className="size-5 shrink-0" aria-invalid={errors.accepted ? true : undefined} {...form.register('accepted')} />
              <span>
                I accept the{' '}
                <Link to="/privacy" target="_blank" className="text-link">
                  privacy notice
                </Link>
              </span>
            </label>
            {errors.accepted ? <p className="text-sm text-bad-ink">{errors.accepted.message}</p> : null}
          </div>
          {error ? <ErrorState error={error} /> : null}
          <Button type="submit" disabled={busy}>
            {busy ? 'Sending the code' : 'Continue'}
          </Button>
        </form>
      </Card>
      <p className="text-muted">
        Already have an account?{' '}
        <Link to="/login" className="text-link">
          Sign in
        </Link>
      </p>
    </>
  );
}
