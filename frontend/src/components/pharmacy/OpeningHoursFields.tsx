import { days, type Day, type OpeningHours } from '../../types/pharmacy';

interface OpeningHoursFieldsProps {
  value: OpeningHours;
  onChange: (hours: OpeningHours) => void;
  error?: string | undefined;
}

const timeLook = 'min-h-11.5 rounded-xl border border-control bg-white px-2 text-base';

/** One or two periods for each day, because many shops close at midday. A period may end after midnight. */
export function OpeningHoursFields({ value, onChange, error }: OpeningHoursFieldsProps) {
  const set = (day: Day, periods: [string, string][]) => onChange({ ...value, [day]: periods });
  return (
    <fieldset className="flex flex-col gap-1">
      <legend className="pb-1.5 text-sm font-semibold">Opening hours</legend>
      {(Object.keys(days) as Day[]).map((day) => {
        const periods = value[day] ?? [];
        return (
          <div key={day} className="flex flex-wrap items-start gap-x-3 gap-y-1 border-b border-line py-1.5">
            <label className="flex min-h-11.5 w-36 items-center gap-3">
              <input type="checkbox" className="size-5" checked={periods.length > 0} onChange={(event) => set(day, event.target.checked ? [['09:00', '21:00']] : [])} />
              {days[day]}
            </label>
            {periods.length ? (
              <div className="flex flex-col gap-2">
                {periods.map(([from, to], index) => {
                  const replace = (period: [string, string]) => set(day, periods.map((old, at) => (at === index ? period : old)));
                  const part = periods.length > 1 ? `, part ${index + 1}` : '';
                  return (
                    <div key={index} className="flex items-center gap-2">
                      <input type="time" aria-label={`${days[day]} opens${part}`} className={timeLook} value={from} onChange={(event) => replace([event.target.value, to])} />
                      to
                      <input type="time" aria-label={`${days[day]} closes${part}`} className={timeLook} value={to} onChange={(event) => replace([from, event.target.value])} />
                    </div>
                  );
                })}
                <button
                  type="button"
                  className="min-h-11 cursor-pointer self-start text-link"
                  onClick={() => set(day, periods.length > 1 ? periods.slice(0, 1) : [...periods, ['17:00', '21:00']])}
                >
                  {periods.length > 1 ? `Remove the second part of ${days[day]}` : `Add a second part to ${days[day]}`}
                </button>
              </div>
            ) : (
              <span className="flex min-h-11.5 items-center text-muted">Closed</span>
            )}
          </div>
        );
      })}
      {error ? (
        <p role="alert" className="text-sm text-bad-ink">
          {error}
        </p>
      ) : null}
    </fieldset>
  );
}
