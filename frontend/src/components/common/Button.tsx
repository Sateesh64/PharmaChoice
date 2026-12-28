import type { ButtonHTMLAttributes } from 'react';

const looks = {
  primary: 'border-brand bg-brand text-white shadow-sm hover:border-brand-strong hover:bg-brand-strong',
  secondary: 'border-control bg-white text-ink hover:border-brand hover:bg-brand-soft hover:text-brand-strong',
  soft: 'border-brand-soft bg-brand-soft text-brand-strong hover:border-brand hover:bg-brand hover:text-white',
  danger: 'border-bad-ink/50 bg-white text-bad-ink hover:border-bad-ink hover:bg-bad',
};

/** The look of a button, also for a link that stands where a button would. */
export const buttonLook = (look: keyof typeof looks = 'primary') =>
  `inline-flex min-h-11.5 shrink-0 cursor-pointer items-center justify-center gap-2 rounded-xl border px-4.5 font-semibold whitespace-nowrap transition-colors ${looks[look]}`;

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  look?: keyof typeof looks;
}

export function Button({ look = 'primary', type = 'button', className = '', ...rest }: ButtonProps) {
  return <button type={type} className={`${buttonLook(look)} disabled:pointer-events-none disabled:opacity-60 ${className}`} {...rest} />;
}
