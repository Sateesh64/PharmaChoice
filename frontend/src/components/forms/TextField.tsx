import { useId, type ComponentProps } from 'react';

interface TextFieldProps extends ComponentProps<'input'> {
  label: string;
  hint?: string;
  error?: string;
}

export function TextField({ label, hint, error, ...input }: TextFieldProps) {
  const id = useId();
  const noteId = `${id}-note`;
  const note = error ?? hint;
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-semibold">
        {label}
      </label>
      <input
        id={id}
        aria-invalid={error ? true : undefined}
        aria-describedby={note ? noteId : undefined}
        className="field min-h-11.5 px-3.5"
        {...input}
      />
      {note ? (
        <p id={noteId} className={`text-sm ${error ? 'text-bad-ink' : 'text-muted'}`}>
          {note}
        </p>
      ) : null}
    </div>
  );
}
