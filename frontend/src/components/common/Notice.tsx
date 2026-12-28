import type { ReactNode } from 'react';
import { Icon } from './Icon';

const tones = { good: 'bg-good text-good-ink', wait: 'bg-wait text-wait-ink' };

export function Notice({ tone, children }: { tone: keyof typeof tones; children: ReactNode }) {
  return (
    <div role="status" className={`flex items-start gap-2.5 rounded-xl px-3.5 py-3 text-sm leading-relaxed ${tones[tone]}`}>
      <Icon name={tone === 'good' ? 'check' : 'clock'} className="mt-0.5 size-5" />
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}
