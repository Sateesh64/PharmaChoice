import type { ReactNode } from 'react';

export function Card({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3.5 panel p-4 sm:p-5">
      {title ? <h2 className="section-title">{title}</h2> : null}
      {children}
    </section>
  );
}
