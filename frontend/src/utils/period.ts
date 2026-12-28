import { todayInIndia } from './format';

const shift = (date: string, days: number) => new Date(Date.parse(date) + days * 86_400_000).toISOString().slice(0, 10);

/** The last days up to today, in India. */
export const lastDays = (days: number) => {
  const to = todayInIndia();
  return { from: shift(to, 1 - days), to };
};
export const periods = { 7: 'Last 7 days', 30: 'Last 30 days', 90: 'Last 90 days', 365: 'Last year' };
