import { insertAudit } from '../repositories/audit.repository.js';
import * as reports from '../repositories/report.repository.js';
import type { Grouping, Period, Row } from '../repositories/report.repository.js';
import type { Client, User } from '../types/auth.js';
import type { Dependencies, Queryable } from '../types/dependencies.js';
import { AppError } from '../utils/errors.js';
import { toCsv } from '../utils/csv.js';
import { toPaise, toRupees } from '../utils/money.js';
import { indianDate } from '../utils/openingHours.js';
import { requireBusiness } from './business.service.js';

type Kind = 'date' | 'text' | 'count' | 'money' | 'rating';
export interface Column {
  key: string;
  label: string;
  kind: Kind;
}
type Columns = [key: string, label: string, kind: Kind][];

interface Definition {
  columns: Columns;
  /** Has one row for each day, week or month. Those without anything are filled in, so that a chart has no gaps. */
  isTimeline: boolean;
  load: (db: Queryable, period: Period, grouping: Grouping) => Promise<Row[]>;
}

const period: Columns[number] = ['period', 'From', 'date'];

export const adminReports = {
  orders: {
    isTimeline: true,
    columns: [period, ['requests', 'Requests', 'count'], ['nearby', 'To nearby pharmacies', 'count'], ['paid', 'Paid', 'count'], ['delivered', 'Delivered', 'count'], ['returned', 'Returned', 'count'], ['cancelled', 'Cancelled', 'count'], ['open', 'Still open', 'count']],
    load: reports.ordersByPeriod,
  },
  revenue: {
    isTimeline: true,
    columns: [period, ['orders', 'Finished orders', 'count'], ['paid', 'Paid by customers', 'money'], ['medicines', 'Medicines', 'money'], ['refunded', 'Refunded', 'money'], ['commission', 'Commission', 'money'], ['fees', 'Delivery and platform fees', 'money'], ['riderPay', 'Paid to riders', 'money'], ['platformRevenue', 'Platform revenue', 'money']],
    load: reports.revenueByPeriod,
  },
  pharmacies: {
    isTimeline: false,
    columns: [['pharmacy', 'Pharmacy', 'text'], ['asked', 'Requests received', 'count'], ['accepted', 'Accepted', 'count'], ['declined', 'Declined', 'count'], ['expired', 'Ran out of time', 'count'], ['delivered', 'Delivered', 'count'], ['sales', 'Sales', 'money'], ['commission', 'Commission', 'money'], ['rating', 'Rating', 'rating']],
    load: reports.pharmacyResults,
  },
  riders: {
    isTimeline: false,
    columns: [['rider', 'Rider', 'text'], ['offers', 'Offers', 'count'], ['accepted', 'Accepted', 'count'], ['completed', 'Completed', 'count'], ['givenUp', 'Given up', 'count'], ['earned', 'Earned', 'money'], ['rating', 'Rating', 'rating']],
    load: reports.riderResults,
  },
  refunds: {
    isTimeline: true,
    columns: [period, ['refunds', 'Asked for', 'count'], ['open', 'Still open', 'count'], ['rejected', 'Refused', 'count'], ['sent', 'Sent back', 'money'], ['fromPharmacies', 'Of that, borne by pharmacies', 'money']],
    load: reports.refundsByPeriod,
  },
} satisfies Record<string, Definition>;

const pharmacyReport = (pharmacyId: number) =>
  ({
    orders: {
      isTimeline: true,
      columns: [period, ['received', 'Requests received', 'count'], ['accepted', 'Accepted', 'count'], ['declined', 'Declined', 'count'], ['delivered', 'Delivered', 'count']],
      load: (db, range, grouping) => reports.pharmacyOrders(db, pharmacyId, range, grouping),
    },
    revenue: {
      isTimeline: true,
      columns: [period, ['orders', 'Finished orders', 'count'], ['sales', 'Sales', 'money'], ['commission', 'Commission', 'money'], ['commissionTax', 'Tax on commission', 'money'], ['deductions', 'Legal deductions', 'money'], ['net', 'You earn', 'money'], ['paidOut', 'Of that, paid out', 'money']],
      load: (db, range, grouping) => reports.pharmacyRevenue(db, pharmacyId, range, grouping),
    },
    sales: {
      isTimeline: false,
      columns: [['medicine', 'Medicine', 'text'], ['orders', 'Orders', 'count'], ['quantity', 'Quantity', 'count'], ['sales', 'Sales', 'money']],
      load: (db, range) => reports.pharmacySales(db, pharmacyId, range),
    },
    rejections: {
      isTimeline: false,
      columns: [['day', 'Date', 'date'], ['requestNumber', 'Request', 'text'], ['what', 'What happened', 'text'], ['reason', 'Reason', 'text']],
      load: (db, range) => reports.pharmacyRejections(db, pharmacyId, range),
    },
  }) satisfies Record<string, Definition>;

export type AdminReport = keyof typeof adminReports;
export type PharmacyReport = keyof ReturnType<typeof pharmacyReport>;

export interface ReportInput {
  from?: string | undefined;
  to?: string | undefined;
  groupBy: Grouping;
}

const MAX_DAYS = 366;
const dayMs = 86_400_000;
const addDays = (date: string, days: number) => new Date(Date.parse(date) + days * dayMs).toISOString().slice(0, 10);

/** The last 30 days unless the person chose others. */
export function periodOf({ from, to }: { from?: string | undefined; to?: string | undefined }): Period {
  const last = to ?? indianDate();
  const first = from ?? addDays(last, -29);
  const days = (Date.parse(last) - Date.parse(first)) / dayMs + 1;
  const problem = days < 1 ? 'The first day is after the last day' : days > MAX_DAYS ? 'Choose at most one year' : undefined;
  if (problem) throw new AppError(400, 'VALIDATION_FAILED', problem, [{ field: 'from', message: problem }]);
  return { from: first, to: last };
}

function startOf(date: string, grouping: Grouping): string {
  if (grouping === 'month') return `${date.slice(0, 7)}-01`;
  if (grouping === 'week') return addDays(date, -((new Date(date).getUTCDay() + 6) % 7));
  return date;
}

/** The first day of every day, week or month that the period touches. */
export function stepsOf({ from, to }: Period, grouping: Grouping): string[] {
  const steps: string[] = [];
  for (let step = startOf(from, grouping); step <= to; ) {
    steps.push(step);
    step = grouping === 'month' ? startOf(addDays(step, 31), 'month') : addDays(step, grouping === 'week' ? 7 : 1);
  }
  return steps;
}

const emptyValue = (kind: Kind) => (kind === 'money' ? '0.00' : kind === 'count' ? 0 : null);

function totalsOf(columns: Column[], rows: Row[]): Row {
  const sum = ({ key, kind }: Column) => {
    if (kind === 'count') return rows.reduce((total, row) => total + Number(row[key] ?? 0), 0);
    if (kind === 'money') return toRupees(rows.reduce((total, row) => total + toPaise(String(row[key] ?? '0')), 0n));
    return null;
  };
  return Object.fromEntries(columns.map((column) => [column.key, sum(column)]));
}

async function build(db: Queryable, name: string, definition: Definition, input: ReportInput) {
  const range = periodOf(input);
  const columns = definition.columns.map(([key, label, kind]): Column => ({ key, label, kind }));
  const found = await definition.load(db, range, input.groupBy);
  const rows = definition.isTimeline
    ? stepsOf(range, input.groupBy).map(
        (step) => found.find((row) => row.period === step) ?? { ...Object.fromEntries(columns.map(({ key, kind }) => [key, emptyValue(kind)])), period: step },
      )
    : found;
  return {
    report: name,
    ...range,
    ...(definition.isTimeline ? { groupBy: input.groupBy } : {}),
    includesTestPayments: await reports.hasTestPayments(db, range),
    columns,
    rows,
    totals: totalsOf(columns, rows),
  };
}
export type Report = Awaited<ReturnType<typeof build>>;

/** The file for a spreadsheet. Amounts are plain numbers in rupees. */
export const reportAsCsv = ({ columns, rows }: Report) => toCsv([columns.map(({ label }) => label), ...rows.map((row) => columns.map(({ key }) => row[key] ?? null))]);

export async function getAdminReport({ db }: Dependencies, admin: User, name: AdminReport, input: ReportInput & { format: 'json' | 'csv' }, client: Client) {
  const report = await build(db, name, adminReports[name], input);
  if (input.format === 'csv') {
    const after = { report: name, from: report.from, to: report.to };
    await insertAudit(db, { actorId: admin.id, action: 'report.download', entityType: 'user', entityId: admin.id, after, ip: client.ip });
  }
  return report;
}

export async function getPharmacyReport({ db }: Dependencies, user: User, name: PharmacyReport, input: ReportInput) {
  const business = await requireBusiness(db, user);
  return build(db, name, pharmacyReport(business.id)[name], input);
}

export async function getOverview({ db }: Dependencies, input: { from?: string | undefined; to?: string | undefined }) {
  const range = periodOf(input);
  return { ...range, ...(await reports.readOverview(db, range)), includesTestPayments: await reports.hasTestPayments(db, range) };
}
