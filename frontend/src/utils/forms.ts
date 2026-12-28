import { useState } from 'react';
import type { FieldValues, Path, UseFormReturn } from 'react-hook-form';
import { toApiError, type ApiError } from '../services/apiClient';

/** Runs a form's request. Problems with a known field appear beside it, and anything else appears above the button. */
export function useSubmit<T extends FieldValues, Checked = T>(form: UseFormReturn<T, unknown, Checked>, send: (values: Checked) => Promise<void>) {
  const [error, setError] = useState<ApiError>();
  const onSubmit = form.handleSubmit(async (values) => {
    setError(undefined);
    try {
      await send(values);
    } catch (reason) {
      const problem = toApiError(reason);
      const known = problem.fields.filter(({ field }) => field in form.getValues());
      known.forEach(({ field, message }, index) => form.setError(field as Path<T>, { message }, { shouldFocus: index === 0 }));
      if (!known.length) setError(problem);
    }
  });
  return { onSubmit, error, busy: form.formState.isSubmitting };
}
