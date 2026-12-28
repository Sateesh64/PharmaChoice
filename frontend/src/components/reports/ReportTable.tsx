import type { Report, ReportColumn, ReportRow } from '../../types/report';
import { formatDate, formatMoney } from '../../utils/format';

const isNumber = ({ kind }: ReportColumn) => kind === 'count' || kind === 'money' || kind === 'rating';

function show(kind: ReportColumn['kind'], value: string | number | null | undefined): string {
  if (value === null || value === undefined) return '';
  if (kind === 'money') return formatMoney(String(value));
  if (kind === 'date') return formatDate(String(value));
  if (kind === 'rating') return Number(value) ? Number(value).toFixed(1) : 'None yet';
  return kind === 'count' ? Number(value).toLocaleString('en-IN') : String(value);
}

export function ReportTable({ report, title }: { report: Report; title: string }) {
  const { columns, rows, totals } = report;
  const hasTotals = columns.some(({ kind }) => kind === 'count' || kind === 'money');
  // Newest first, because a person looks for the last days.
  const sorted = report.groupBy ? rows.toReversed() : rows;
  const cells = (row: ReportRow, Cell: 'td' | 'th') =>
    columns.map((column) => (
      <Cell key={column.key} className={`px-3 py-2.5 whitespace-nowrap ${isNumber(column) ? 'text-right tabular-nums' : 'text-left'}`}>
        {show(column.kind, row[column.key])}
      </Cell>
    ));
  if (!rows.length) return <p className="text-muted">Nothing in this period.</p>;
  return (
    // The keyboard can scroll a wide table only when it can reach it.
    <div tabIndex={0} role="region" aria-label={title} className="overflow-x-auto panel">
      <table className="w-full text-sm">
        <thead className="border-b border-line bg-brand-soft">
          <tr>
            {columns.map((column) => (
              <th key={column.key} scope="col" className={`px-3 py-2.5 font-semibold ${isNumber(column) ? 'text-right' : 'text-left'}`}>
                {column.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {hasTotals ? (
            <tr className="bg-ground font-semibold">
              <th scope="row" className="px-3 py-2.5 text-left">
                Total
              </th>
              {cells(totals, 'td').slice(1)}
            </tr>
          ) : null}
          {sorted.map((row, index) => (
            <tr key={index} className="hover:bg-ground">{cells(row, 'td')}</tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
