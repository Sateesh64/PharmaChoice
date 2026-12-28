import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useLocation } from 'react-router-dom';
import { z } from 'zod';
import { Button } from '../../components/common/Button';
import { Card } from '../../components/common/Card';
import { ErrorState } from '../../components/common/ErrorState';
import { Notice } from '../../components/common/Notice';
import { CodeStep } from '../../components/forms/CodeStep';
import { ShowcaseRoles } from '../../components/forms/ShowcaseRoles';
import { TextField } from '../../components/forms/TextField';
import { useAuth } from '../../context/AuthContext';
import * as authService from '../../services/auth.service';
import { isShowcase, showcaseEmail, showcasePassword } from '../../services/showcase';
import type { CodeSent, Role, Session } from '../../types/auth';
import { useSubmit } from '../../utils/forms';
import { contactRule } from '../../utils/validation';

const schema = z.object({ identifier: contactRule, password: z.string() });

type CodeStage = { sent: CodeSent; method: 'code' | 'second_step' };

export function LoginPage() {
  const { accept } = useAuth();
  const wasReset = (useLocation().state as { passwordReset?: boolean } | null)?.passwordReset;
  const [stage, setStage] = useState<CodeStage>();
  const form = useForm({ resolver: zodResolver(schema), defaultValues: { identifier: '', password: '' } });

  const withPassword = async ({ identifier, password }: z.infer<typeof schema>) => {
    const result = await authService.login(identifier, password);
    if ('challengeId' in result) setStage({ sent: result, method: 'second_step' });
    else accept(result);
  };
  const withCode = async ({ identifier }: z.infer<typeof schema>) => {
    setStage({ sent: await authService.requestCode(identifier, 'login'), method: 'code' });
  };

  const password = useSubmit(form, async (values) => {
    if (!values.password) {
      form.setError('password', { message: 'Enter your password, or ask for a code instead' }, { shouldFocus: true });
      return;
    }
    await withPassword(values);
  });
  const code = useSubmit(form, withCode);
  const error = password.error ?? code.error;
  const tryRole = (role: Role) => {
    form.reset({ identifier: showcaseEmail(role), password: showcasePassword });
    void password.onSubmit();
  };

  if (stage) {
    return (
      <>
        <h1 className="page-title">Enter the code</h1>
        <Card>
          <CodeStep
            sent={stage.sent}
            isUncertain={stage.method === 'code'}
            onCode={async (value) => accept((await authService.verifyCode(stage.sent.challengeId, value)) as Session)}
            onResend={() => (stage.method === 'code' ? withCode(form.getValues()) : withPassword(form.getValues()))}
            onBack={() => setStage(undefined)}
          />
        </Card>
      </>
    );
  }

  return (
    <>
      <h1 className="page-title">Sign in</h1>
      {wasReset ? <Notice tone="good">Your password is changed. Every device was signed out, so please sign in again.</Notice> : null}
      {isShowcase ? <ShowcaseRoles busy={form.formState.isSubmitting} onChoose={tryRole} /> : null}
      <Card>
        <form onSubmit={password.onSubmit} noValidate className="flex flex-col gap-4">
          <TextField label="Mobile number or email" autoComplete="username" error={form.formState.errors.identifier?.message} {...form.register('identifier')} />
          <TextField
            label="Password"
            type="password"
            autoComplete="current-password"
            error={form.formState.errors.password?.message}
            {...form.register('password')}
          />
          {error ? <ErrorState error={error} /> : null}
          <Button type="submit" disabled={form.formState.isSubmitting}>
            Sign in
          </Button>
          <Button look="secondary" disabled={form.formState.isSubmitting} onClick={() => void code.onSubmit()}>
            Send me a code instead
          </Button>
          <Link to="/forgot-password" className="flex min-h-11 items-center justify-center text-link">
            Forgot password
          </Link>
        </form>
      </Card>
      <p className="text-muted">
        New here?{' '}
        <Link to="/register" className="text-link">
          Create an account
        </Link>
      </p>
    </>
  );
}
