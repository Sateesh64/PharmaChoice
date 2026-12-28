/** {"mon":[["09:00","21:00"]], ...} in Indian time. A period such as 20:00 to 02:00 runs past midnight. */
export type OpeningHours = Partial<Record<string, [string, string][]>>;

const days = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const INDIA_OFFSET_MS = 5.5 * 3_600_000; // India has no daylight saving time

export function isOpenAt(hours: OpeningHours, at = new Date()): boolean {
  const india = new Date(at.getTime() + INDIA_OFFSET_MS);
  const time = india.toISOString().slice(11, 16);
  const today = india.getUTCDay();
  const periods = (day: number) => hours[days[day] ?? ''] ?? [];
  return (
    periods(today).some(([from, to]) => (from <= to ? time >= from && time < to : time >= from)) ||
    periods((today + 6) % 7).some(([from, to]) => from > to && time < to)
  );
}

/** The date in India, as YYYY-MM-DD. */
export const indianDate = (at = new Date()) => new Date(at.getTime() + INDIA_OFFSET_MS).toISOString().slice(0, 10);
