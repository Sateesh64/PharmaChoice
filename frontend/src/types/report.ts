export interface ReportColumn {
  key: string;
  label: string;
  kind: 'date' | 'text' | 'count' | 'money' | 'rating';
}
export type ReportRow = Record<string, string | number | null>;
export type Grouping = 'day' | 'week' | 'month';

export interface Report {
  report: string;
  from: string;
  to: string;
  /** Only in reports with one row for each day, week or month. */
  groupBy?: Grouping;
  includesTestPayments: boolean;
  columns: ReportColumn[];
  rows: ReportRow[];
  totals: ReportRow;
}
export type ReportFilter = { from: string; to: string; groupBy: Grouping };
