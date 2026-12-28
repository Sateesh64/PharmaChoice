import { Link } from 'react-router-dom';

/** The choice is part of the address, so it survives a reload and the back button. */
export function Tabs<K extends string>({ label, tabs, current }: { label: string; tabs: Record<K, string>; current: K }) {
  return (
    <nav aria-label={label} className="flex flex-wrap gap-1.5">
      {(Object.entries(tabs) as [K, string][]).map(([key, text]) => (
        <Link
          key={key}
          to={`?tab=${key}`}
          replace
          aria-current={key === current ? 'page' : undefined}
          className={`flex min-h-11 items-center rounded-full border px-4 font-semibold transition-colors ${key === current ? 'border-brand bg-brand text-white' : 'border-line bg-white text-muted hover:border-brand hover:text-brand'}`}
        >
          {text}
        </Link>
      ))}
    </nav>
  );
}
