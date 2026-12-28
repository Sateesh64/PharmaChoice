import { useId, type ComponentProps } from 'react';

interface SelectFieldProps extends ComponentProps<'select'> {
  label: string;
  error?: string | undefined;
}

export function SelectField({ label, error, children, ...select }: SelectFieldProps) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-semibold">
        {label}
      </label>
      <select
        id={id}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-note` : undefined}
        className="field field-select min-h-11.5 px-3.5"
        {...select}
      >
        {children}
      </select>
      {error ? (
        <p id={`${id}-note`} className="text-sm text-bad-ink">
          {error}
        </p>
      ) : null}
    </div>
  );
}
