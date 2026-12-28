import { useId, type ComponentProps } from 'react';

export function TextArea({ label, error, ...input }: { label: string; error?: string | undefined } & ComponentProps<'textarea'>) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-semibold">
        {label}
      </label>
      <textarea
        id={id}
        rows={3}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-note` : undefined}
        className="field px-3.5 py-2.5"
        {...input}
      />
      {error ? (
        <p id={`${id}-note`} className="text-sm text-bad-ink">
          {error}
        </p>
      ) : null}
    </div>
  );
}
