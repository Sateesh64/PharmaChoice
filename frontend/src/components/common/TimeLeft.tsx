import { useEffect, useRef, useState } from 'react';
import { Icon } from './Icon';
import { formatTime } from '../../utils/format';

/** Counts down to a time limit that the API enforces. When it ends, the page asks the API what happened. */
export function TimeLeft({ until, label, onEnd }: { until: string; label: string; onEnd: () => void }) {
  const [now, setNow] = useState(() => Date.now());
  const seconds = Math.max(0, Math.ceil((Date.parse(until) - now) / 1000));
  const isOver = seconds === 0;
  const end = useRef(onEnd);
  useEffect(() => {
    end.current = onEnd;
  });
  useEffect(() => {
    if (isOver) {
      end.current();
      return undefined;
    }
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [isOver, until]);
  if (isOver) return <p className="rounded-xl bg-wait px-3.5 py-3 font-semibold text-wait-ink">The time is up. Checking what happened.</p>;
  return (
    <div className="flex items-center gap-2.5 rounded-xl bg-wait px-3.5 py-3 text-wait-ink">
      <Icon name="clock" />
      <p className="font-semibold">
        {label} before {formatTime(until)}. {seconds >= 60 ? `${Math.floor(seconds / 60)} min` : `${seconds} s`} left.
      </p>
    </div>
  );
}
