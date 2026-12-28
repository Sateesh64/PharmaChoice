import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { useCountdown } from '../../hooks/useCountdown';
import { toApiError, type ApiError } from '../../services/apiClient';
import { isShowcase } from '../../services/showcase';
import type { CodeSent } from '../../types/auth';
import { useSubmit } from '../../utils/forms';
import { Button } from '../common/Button';
import { ErrorState } from '../common/ErrorState';
import { Notice } from '../common/Notice';
import { TextField } from './TextField';

const schema = z.object({
  code: z
    .string()
    .transform((value) => value.replace(/\s/g, ''))
    .pipe(z.string().regex(/^\d{6}$/, 'Enter the 6 digits')),
});

interface CodeStepProps {
  sent: CodeSent;
  /** Set when we must not say whether the contact has an account. */
  isUncertain?: boolean;
  onCode: (code: string) => Promise<void>;
  onResend: () => Promise<void>;
  onBack: () => void;
}

export function CodeStep({ sent, isUncertain = false, onCode, onResend, onBack }: CodeStepProps) {
  const form = useForm({ resolver: zodResolver(schema), defaultValues: { code: '' } });
  const { onSubmit, error, busy } = useSubmit(form, ({ code }) => onCode(code));
  const [resendError, setResendError] = useState<ApiError>();
  const [resending, setResending] = useState(false);
  const wait = useCountdown(sent.resendAfterSeconds, sent.challengeId);

  const resend = async () => {
    setResending(true);
    setResendError(undefined);
    try {
      await onResend();
      form.reset();
    } catch (reason) {
      setResendError(toApiError(reason));
    } finally {
      setResending(false);
    }
  };

  const problem = error ?? resendError;
  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
      <p className="text-muted">
        {isUncertain ? `If ${sent.sentTo} belongs to a confirmed account, a code is on its way.` : `We sent a code to ${sent.sentTo}.`} It works for{' '}
        {sent.expiresInSeconds / 60} minutes.
      </p>
      {sent.testCode ? (
        <Notice tone="wait">
          Showcase: nothing is really sent. Your code is <strong className="tabular-nums">{sent.testCode}</strong>.
        </Notice>
      ) : sent.isTest ? (
        <Notice tone="wait">
          {isShowcase
            ? 'Showcase: nothing is really sent. There is no code here, because no confirmed account has this contact.'
            : 'Test mode: nothing is really sent. The code is in the API log, in the window where you ran npm run dev.'}
        </Notice>
      ) : null}
      <TextField
        label="6-digit code"
        inputMode="numeric"
        autoComplete="one-time-code"
        maxLength={7}
        autoFocus
        error={form.formState.errors.code?.message}
        {...form.register('code')}
      />
      {problem ? <ErrorState error={problem} /> : null}
      <Button type="submit" disabled={busy}>
        {busy ? 'Checking' : 'Continue'}
      </Button>
      <Button look="secondary" disabled={wait > 0 || resending} onClick={() => void resend()}>
        {wait > 0 ? `Send again in ${wait} s` : 'Send again'}
      </Button>
      <button type="button" onClick={onBack} className="min-h-11 cursor-pointer text-link">
        Change my details
      </button>
    </form>
  );
}
