import { useState } from 'react';

interface BarChartProps {
  /** What the bars show, also for people who cannot see them. */
  label: string;
  bars: { key: string; name: string; value: number }[];
  format: (value: number) => string;
  /** Whole things, such as orders, get no lines at half of one. */
  isCount: boolean;
}

/** The largest round step that gives the axis two to five lines. */
function stepFor(range: number, isCount: boolean): number {
  const size = 10 ** Math.floor(Math.log10(range / 4));
  const step = [1, 2, 5, 10].map((factor) => factor * size).find((candidate) => range / candidate <= 5) ?? size * 10;
  return isCount ? Math.max(1, Math.ceil(step)) : step;
}

function linesFor(values: number[], isCount: boolean): number[] {
  const [low, high] = [Math.min(0, ...values), Math.max(0, ...values)];
  if (low === high) return [0, 1];
  const step = stepFor(high - low, isCount);
  const lines: number[] = [];
  for (let line = Math.floor(low / step); line * step < high + step; line += 1) lines.push(line * step);
  return lines;
}

/** One series over time. The table under it holds the same numbers, for those who cannot point at a bar. */
export function BarChart({ label, bars, format, isCount }: BarChartProps) {
  const [active, setActive] = useState<number>();
  const lines = linesFor(bars.map(({ value }) => value), isCount);
  const [low, high] = [lines[0]!, lines.at(-1)!];
  const place = (value: number) => ((value - low) / (high - low)) * 100;
  const shown = active === undefined ? undefined : bars[active];
  const names = bars.length > 2 ? [bars[0]!, bars[Math.floor((bars.length - 1) / 2)]!, bars.at(-1)!] : bars;
  return (
    <figure className="flex flex-col gap-2">
      <figcaption className="flex min-h-6 flex-wrap items-baseline justify-between gap-2">
        <span className="font-semibold">{label}</span>
        <span aria-hidden className="text-sm">
          {shown ? (
            <>
              {shown.name}: <strong>{format(shown.value)}</strong>
            </>
          ) : (
            <span className="text-muted">Point at a bar to read it</span>
          )}
        </span>
      </figcaption>
      <div className="flex gap-2">
        <div aria-hidden className="relative h-48 w-16 shrink-0 text-xs text-muted">
          {lines.map((line) => (
            <span key={line} className="absolute right-0 translate-y-1/2" style={{ bottom: `${place(line)}%` }}>
              {format(line)}
            </span>
          ))}
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <div role="img" aria-label={`${label}. The table has the numbers.`} className="relative flex h-48" onPointerLeave={() => setActive(undefined)}>
            {lines.map((line) => (
              <span key={line} className={`absolute inset-x-0 border-t ${line === 0 ? 'border-control' : 'border-line'}`} style={{ bottom: `${place(line)}%` }} />
            ))}
            {bars.map((bar, index) => (
              <span key={bar.key} data-bar={bar.key} className="relative h-full min-w-0 flex-1" onPointerEnter={() => setActive(index)} onPointerDown={() => setActive(index)}>
                <span
                  className={`absolute left-1/2 w-[calc(100%-2px)] max-w-6 -translate-x-1/2 ${bar.value < 0 ? 'rounded-b' : 'rounded-t'} ${active === index ? 'bg-brand-strong' : 'bg-brand'}`}
                  style={{ bottom: `${place(Math.min(0, bar.value))}%`, height: `${Math.abs(place(bar.value) - place(0))}%` }}
                />
              </span>
            ))}
          </div>
          <div aria-hidden className="flex justify-between gap-2 text-xs text-muted">
            {names.map(({ key, name }) => (
              <span key={key}>{name}</span>
            ))}
          </div>
        </div>
      </div>
    </figure>
  );
}
