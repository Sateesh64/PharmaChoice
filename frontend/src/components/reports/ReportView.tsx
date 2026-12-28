import { useMutation, useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { toApiError } from '../../services/apiClient';
import { downloadReport, getReport, type ReportOwner } from '../../services/management.service';
import type { Grouping, Report } from '../../types/report';
import { formatDate, formatMoney } from '../../utils/format';
import { lastDays } from '../../utils/period';
import { Button } from '../common/Button';
import { Card } from '../common/Card';
import { ErrorState } from '../common/ErrorState';
import { Notice } from '../common/Notice';
import { QueryState } from '../common/QueryState';
import { SelectField } from '../forms/SelectField';
import { TextField } from '../forms/TextField';
import { BarChart } from './BarChart';
import { ReportTable } from './ReportTable';

interface ReportViewProps {
  owner: ReportOwner;
  /** The reports, with the column that the chart shows first. None for a report without days. */
  reports: Record<string, { title: string; chart?: string }>;
}

function Chart({ report, measure, onMeasure }: { report: Report; measure: string; onMeasure: (key: string) => void }) {
  const measures = report.columns.filter(({ kind }) => kind === 'count' || kind === 'money');
  const chosen = measures.find(({ key }) => key === measure) ?? measures[0]!;
  const isCount = chosen.kind === 'count';
  return (
    <Card>
      <div className="max-w-xs">
        <SelectField label="Show in the chart" value={chosen.key} onChange={(event) => onMeasure(event.target.value)}>
          {measures.map(({ key, label }) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </SelectField>
      </div>
      <BarChart
        label={chosen.label}
        isCount={isCount}
        format={(value) => (isCount ? value.toLocaleString('en-IN') : formatMoney(String(value)).replace(/\.00$/, ''))}
        bars={report.rows.map((row) => ({ key: String(row.period), name: formatDate(String(row.period)), value: Number(row[chosen.key] ?? 0) }))}
      />
    </Card>
  );
}

/** The choices are part of the address, so a report can be opened again or sent to a colleague. */
export function ReportView({ owner, reports }: ReportViewProps) {
  const [params, setParams] = useSearchParams();
  const asked = params.get('report') ?? '';
  const name = Object.hasOwn(reports, asked) ? asked : Object.keys(reports)[0]!;
  const { title, chart } = reports[name]!;
  const usual = lastDays(30);
  const filter = {
    from: params.get('from') ?? usual.from,
    to: params.get('to') ?? usual.to,
    groupBy: (params.get('groupBy') ?? 'day') as Grouping,
  };
  const change = (key: string, value: string) =>
    setParams((current) => {
      const next = new URLSearchParams(current);
      if (value) next.set(key, value);
      else next.delete(key);
      if (key === 'report') next.delete('measure');
      return next;
    }, { replace: true });
  const report = useQuery({ queryKey: [owner, 'report', name, filter], queryFn: ({ signal }) => getReport(owner, name, filter, signal) });
  const download = useMutation({ mutationFn: () => downloadReport(owner, name, filter) });
  return (
    <>
      <h1 className="page-title">Reports</h1>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <SelectField label="Report" value={name} onChange={(event) => change('report', event.target.value)}>
          {Object.entries(reports).map(([key, { title: text }]) => (
            <option key={key} value={key}>
              {text}
            </option>
          ))}
        </SelectField>
        <TextField label="From" type="date" value={filter.from} onChange={(event) => change('from', event.target.value)} />
        <TextField label="To" type="date" value={filter.to} onChange={(event) => change('to', event.target.value)} />
        {chart ? (
          <SelectField label="One row for each" value={filter.groupBy} onChange={(event) => change('groupBy', event.target.value)}>
            <option value="day">Day</option>
            <option value="week">Week, from Monday</option>
            <option value="month">Month</option>
          </SelectField>
        ) : null}
      </div>
      <QueryState query={report} label="Making the report">
        {(data) => (
          <>
            {data.includesTestPayments ? <Notice tone="wait">These numbers include test payments. No real money moved for them.</Notice> : null}
            {chart ? <Chart report={data} measure={params.get('measure') ?? chart} onMeasure={(key) => change('measure', key)} /> : null}
            <ReportTable report={data} title={title} />
          </>
        )}
      </QueryState>
      {download.isError ? <ErrorState error={toApiError(download.error)} /> : null}
      <Button look="secondary" className="self-start" disabled={download.isPending} onClick={() => download.mutate()}>
        Download for a spreadsheet
      </Button>
    </>
  );
}
