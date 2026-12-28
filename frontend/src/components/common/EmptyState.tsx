import type { ReactNode } from 'react';
import { Icon, type IconName } from './Icon';

/** Says that a list has nothing in it, and what to do about it. */
export const EmptyState = ({ icon = 'list', children }: { icon?: IconName; children: ReactNode }) => (
  <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-control/60 bg-white/60 px-5 py-8 text-center text-muted">
    <span className="flex size-12 items-center justify-center rounded-full bg-brand-soft text-brand">
      <Icon name={icon} className="size-6" />
    </span>
    <p className="max-w-sm text-balance">{children}</p>
  </div>
);
