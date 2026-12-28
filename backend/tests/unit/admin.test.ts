import { describe, expect, it } from 'vitest';
import { settingDefinitions } from '../../src/config/settingsPolicy.js';
import { periodOf, stepsOf } from '../../src/services/report.service.js';
import { problemWith } from '../../src/services/settings.service.js';
import { toCsv } from '../../src/utils/csv.js';

describe('files for spreadsheets', () => {
  it('quotes what needs it and keeps amounts as numbers', () => {
    expect(toCsv([['Name', 'Amount'], ['Rao, "Asha"', '-12.50'], [null, 3]])).toBe('\uFEFFName,Amount\r\n"Rao, ""Asha""",-12.50\r\n,3\r\n');
  });
  it.each(['=1+1', '+91', '-cmd', '@SUM(A1)', '\tx'])('turns %j into plain text', (value) => {
    expect(toCsv([[value]])).toContain(`'${value}`);
  });
});

describe('periods', () => {
  it('covers 30 days unless the person chose others', () => {
    expect(periodOf({ to: '2026-03-01' })).toEqual({ from: '2026-01-31', to: '2026-03-01' });
    expect(() => periodOf({ from: '2026-03-02', to: '2026-03-01' })).toThrow();
    expect(periodOf({ from: '2024-01-01', to: '2024-12-31' })).toBeDefined(); // 366 days
    expect(() => periodOf({ from: '2023-12-31', to: '2024-12-31' })).toThrow();
  });
  it('has every day, week from Monday and month that it touches', () => {
    expect(stepsOf({ from: '2026-02-27', to: '2026-03-02' }, 'day')).toEqual(['2026-02-27', '2026-02-28', '2026-03-01', '2026-03-02']);
    expect(stepsOf({ from: '2026-03-01', to: '2026-03-09' }, 'week')).toEqual(['2026-02-23', '2026-03-02', '2026-03-09']);
    expect(stepsOf({ from: '2026-01-31', to: '2026-03-01' }, 'month')).toEqual(['2026-01-01', '2026-02-01', '2026-03-01']);
  });
});

describe('settings', () => {
  const problem = (key: string, value: unknown) => problemWith(key, settingDefinitions.get(key)!.rule, value);
  it('allows decimals only where they make sense', () => {
    expect(problem('settlement.statutory_percent', 1.1)).toBeUndefined();
    expect(problem('settlement.statutory_percent', 1.111)).toBeDefined();
    expect(problem('payment.expiry_minutes', 10.5)).toBeDefined();
    expect(problem('payment.expiry_minutes', Number.NaN)).toBeDefined();
  });
  it('wants distances that grow', () => {
    expect(problem('rider.search_radii_km', [2, 4.5, 7])).toBeUndefined();
    expect(problem('rider.search_radii_km', [2, 2])).toBeDefined();
    expect(problem('rider.search_radii_km', [1, 2, 3, 4, 5, 6])).toBeDefined();
  });
});
