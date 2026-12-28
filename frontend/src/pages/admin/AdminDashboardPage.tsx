import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Card } from '../../components/common/Card';
import { Notice } from '../../components/common/Notice';
import { Icon, IconTile, type IconName, type IconTone } from '../../components/common/Icon';
import { QueryState } from '../../components/common/QueryState';
import { SelectField } from '../../components/forms/SelectField';
import { BarChart } from '../../components/reports/BarChart';
import { usePollEvery } from '../../context/LiveContext';
import { getOverview, getReport } from '../../services/management.service';
import type { Overview } from '../../types/admin';
import { formatDate, formatMoney } from '../../utils/format';
import { lastDays, periods } from '../../utils/period';

/** What waits for a decision, the most pressing first. Each opens the page where it is decided. */
const work: [key: keyof Overview, one: string, many: string, to: string, isUrgent?: boolean][] = [
  ['urgentComplaints', 'urgent complaint', 'urgent complaints', '/admin/complaints?priority=urgent', true],
  ['ordersNeedingAttention', 'order needs help', 'orders need help', '/admin/orders?show=attention', true],
  ['failedRefunds', 'refund could not be sent', 'refunds could not be sent', '/admin/refunds?status=failed', true],
  ['openComplaints', 'complaint to answer', 'complaints to answer', '/admin/complaints'],
  ['pendingRefunds', 'refund to decide', 'refunds to decide', '/admin/refunds?status=requested'],
  ['pendingPharmacies', 'pharmacy to approve', 'pharmacies to approve', '/admin/pharmacies?status=submitted'],
  ['pendingRiders', 'rider to approve', 'riders to approve', '/admin/riders?status=submitted'],
  ['pendingDocuments', 'document to check', 'documents to check', '/admin/documents'],
  ['pendingMedicines', 'new medicine to check', 'new medicines to check', '/admin/medicines?status=pending_review'],
  ['duePayouts', 'order to pay out', 'orders to pay out', '/admin/payouts'],
];

function Waiting({ overview }: { overview: Overview }) {
  const waiting = work.filter(([key]) => overview[key]);
  return (
    <Card title="Waiting for you">
      {waiting.length ? (
        <ul className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
          {waiting.map(([key, one, many, to, isUrgent]) => (
            <li key={key}>
              <Link to={to} className={`flex min-h-11.5 items-center justify-between gap-2 rounded-xl px-3.5 font-semibold transition-colors ${isUrgent ? 'bg-bad text-bad-ink hover:bg-bad-ink hover:text-white' : 'bg-brand-soft text-brand-strong hover:bg-brand hover:text-white'}`}>
                {Number(overview[key]).toLocaleString('en-IN')} {overview[key] === 1 ? one : many}
                <Icon name="arrow" className="size-4" />
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-muted">Nothing is waiting.</p>
      )}
    </Card>
  );
}

function Tiles({ tiles }: { tiles: [name: string, value: string | number, to: string, icon: IconName, tone: IconTone][] }) {
  return (
    <dl className="grid grid-cols-2 gap-3 lg:grid-cols-5">
      {tiles.map(([name, value, to, icon, tone]) => (
        <div key={name} className="relative flex flex-col gap-2 panel p-4 panel-link">
          <dt className="flex flex-1 flex-col items-start gap-3 text-sm font-semibold text-muted">
            <IconTile name={icon} tone={tone} size="small" />
            <Link to={to} className="after:absolute after:inset-0 after:rounded-2xl">
              {name}
            </Link>
          </dt>
          <dd className="font-display text-2xl font-bold tracking-tight tabular-nums">{typeof value === 'number' ? value.toLocaleString('en-IN') : formatMoney(value)}</dd>
        </div>
      ))}
    </dl>
  );
}

export function AdminDashboardPage() {
  const [days, setDays] = useState('30');
  const period = lastDays(Number(days));
  const overview = useQuery({
    queryKey: ['admin', 'overview', period],
    queryFn: ({ signal }) => getOverview(period, signal),
    refetchInterval: usePollEvery(30_000),
    placeholderData: (previous) => previous,
  });
  const groupBy = Number(days) > 90 ? 'month' : 'day';
  const orders = useQuery({
    queryKey: ['admin', 'report', 'orders', period, groupBy],
    queryFn: ({ signal }) => getReport('admin', 'orders', { ...period, groupBy }, signal),
    placeholderData: (previous) => previous,
  });
  const address = `from=${period.from}&to=${period.to}`;
  return (
    <>
      <h1 className="page-title">Overview</h1>
      <QueryState query={overview} label="Loading the overview">
        {(data) => (
          <>
            <Waiting overview={data} />
            <h2 className="pt-2 section-title">Now</h2>
            <Tiles
              tiles={[
                ['Customers', data.customers, '/admin/customers', 'people', 'sky'],
                ['Approved pharmacies', data.pharmacies, '/admin/pharmacies?status=approved', 'store', 'mint'],
                ['Approved riders', data.riders, '/admin/riders?status=approved', 'papers', 'violet'],
                ['Riders online', data.ridersOnline, '/admin/deliveries?tab=active', 'delivery', 'aqua'],
                ['Orders in progress', data.activeOrders, '/admin/orders?show=active', 'orders', 'leaf'],
              ]}
            />
            <div className="flex flex-wrap items-end justify-between gap-3 pt-2">
              <h2 className="section-title">In this period</h2>
              <div className="w-44">
                <SelectField label="Period" value={days} onChange={(event) => setDays(event.target.value)}>
                  {Object.entries(periods).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </SelectField>
              </div>
            </div>
            {data.includesTestPayments ? <Notice tone="wait">The amounts include test payments. No real money moved for them.</Notice> : null}
            <Tiles
              tiles={[
                ['Requests', data.requests, `/admin/orders?${address}`, 'requests', 'sky'],
                ['Delivered', data.completedOrders, `/admin/orders?${address}&show=delivered`, 'check', 'mint'],
                ['Cancelled', data.cancelledOrders, `/admin/orders?${address}&show=cancelled`, 'close', 'rose'],
                ['Paid by customers', data.transactionValue, `/admin/payments?${address}&status=captured`, 'payments', 'violet'],
                ['Platform revenue', data.platformRevenue, `/admin/reports?${address}&report=revenue`, 'reports', 'leaf'],
              ]}
            />
            <p className="text-sm text-muted">Platform revenue is commission and fees, less what riders earn and the refunds PharmaChoice bears. It counts orders that ended in the period.</p>
          </>
        )}
      </QueryState>
      <Card>
        <QueryState query={orders} label="Loading the chart">
          {({ rows }) => (
            <BarChart
              label={groupBy === 'month' ? 'Requests each month' : 'Requests each day'}
              isCount
              format={(value) => value.toLocaleString('en-IN')}
              bars={rows.map((row) => ({ key: String(row.period), name: formatDate(String(row.period)), value: Number(row.requests) }))}
            />
          )}
        </QueryState>
        <Link to={`/admin/reports?${address}&groupBy=${groupBy}`} className="flex min-h-11 items-center self-start text-link">
          Open the numbers
        </Link>
      </Card>
    </>
  );
}
