import type { RowDataPacket } from 'mysql2/promise';
import type { Queryable } from '../types/dependencies.js';
import { needsAttention } from './monitor.repository.js';

/** Dates in India, both included. */
export interface Period {
  from: string;
  to: string;
}
export type Grouping = 'day' | 'week' | 'month';
export type Row = Record<string, string | number | null>;

const between = (column: string) => `${column} >= ? - INTERVAL 330 MINUTE AND ${column} < ? + INTERVAL 1 DAY - INTERVAL 330 MINUTE`;
const inIndia = (column: string) => `DATE(${column} + INTERVAL 330 MINUTE)`;

/** The first day of the day, week (from Monday) or month that a time falls in, as text. */
function bucket(column: string, grouping: Grouping): string {
  const day = inIndia(column);
  const first = { day, week: `${day} - INTERVAL WEEKDAY(${day}) DAY`, month: `${day} - INTERVAL DAYOFMONTH(${day}) - 1 DAY` }[grouping];
  return `DATE_FORMAT(${first}, '%Y-%m-%d')`;
}

/** mysql2 returns sums as text. Money stays text, and counts become numbers. */
async function read(db: Queryable, sql: string, values: (string | number)[], counts: string[]): Promise<Row[]> {
  const [rows] = await db.query<RowDataPacket[]>(sql, values);
  return rows.map((row) => Object.fromEntries(Object.entries(row).map(([name, value]) => [name, counts.includes(name) ? Number(value ?? 0) : (value as string | null)])));
}

// ---------------------------------------------------------------- Money of finished orders

/**
 * One line for each paid order that ended in this period, with what PharmaChoice earned from it:
 * the commission and the fees, less the rider's pay and the refunds that the platform bears. Taxes are not income.
 * An order counts on the day it was delivered or came back, not on the day it was paid.
 */
const FINISHED = `SELECT z.*, z.commission + z.platform_fee + z.delivery_fee - z.rider_pay - z.refund_medicine
      - IF(z.delivery_fee + z.platform_fee = 0, 0, ROUND(z.refund_service * (z.delivery_fee + z.platform_fee) / (z.delivery_fee + z.platform_fee + z.service_tax), 2)) AS platform_revenue
  FROM (SELECT r.id, q.pharmacy_id, COALESCE(r.delivered_at, r.status_changed_at) AS finished_at, r.status, q.grand_total, q.medicine_total - q.discount AS medicines,
          q.delivery_fee, q.platform_fee, q.service_tax,
          (SELECT COALESCE(SUM(s.commission), 0) FROM payment_settlements s WHERE s.request_id = r.id AND s.pharmacy_id IS NOT NULL AND s.status <> 'cancelled') AS commission,
          (SELECT COALESCE(SUM(s.net_amount), 0) FROM payment_settlements s WHERE s.request_id = r.id AND s.rider_id IS NOT NULL AND s.status <> 'cancelled') AS rider_pay,
          (SELECT COALESCE(SUM(f.amount), 0) FROM refunds f WHERE f.payment_id = y.id AND f.status = 'succeeded') AS refunded,
          (SELECT COALESCE(SUM(f.medicine_amount), 0) FROM refunds f WHERE f.payment_id = y.id AND f.status = 'succeeded' AND f.borne_by = 'platform') AS refund_medicine,
          (SELECT COALESCE(SUM(f.service_amount), 0) FROM refunds f WHERE f.payment_id = y.id AND f.status = 'succeeded') AS refund_service
        FROM medicine_requests r JOIN payments y ON y.live_request_id = r.id AND y.status = 'captured' JOIN pharmacy_quotations q ON q.id = y.quotation_id
       WHERE r.status IN ('delivered', 'returned') AND ${between('COALESCE(r.delivered_at, r.status_changed_at)')}) AS z`;

export const revenueByPeriod = (db: Queryable, { from, to }: Period, grouping: Grouping) =>
  read(
    db,
    `SELECT ${bucket('finished_at', grouping)} AS period, COUNT(*) AS orders, SUM(grand_total) AS paid, SUM(medicines) AS medicines, SUM(refunded) AS refunded,
            SUM(commission) AS commission, SUM(delivery_fee + platform_fee) AS fees, SUM(rider_pay) AS riderPay, SUM(platform_revenue) AS platformRevenue
       FROM (${FINISHED}) AS done GROUP BY period ORDER BY period`,
    [from, to],
    ['orders'],
  );

// ---------------------------------------------------------------- Reports for administrators

export const ordersByPeriod = (db: Queryable, { from, to }: Period, grouping: Grouping) =>
  read(
    db,
    `SELECT ${bucket('r.created_at', grouping)} AS period, COUNT(*) AS requests, SUM(r.selection_mode = 'nearby') AS nearby,
            SUM(EXISTS (SELECT 1 FROM payments y WHERE y.live_request_id = r.id AND y.status = 'captured')) AS paid,
            SUM(r.status = 'delivered') AS delivered, SUM(r.status = 'returned') AS returned, SUM(r.status = 'cancelled') AS cancelled,
            SUM(r.status NOT IN ('delivered', 'returned', 'cancelled')) AS open
       FROM medicine_requests r WHERE ${between('r.created_at')} GROUP BY period ORDER BY period`,
    [from, to],
    ['requests', 'nearby', 'paid', 'delivered', 'returned', 'cancelled', 'open'],
  );

export const pharmacyResults = (db: Queryable, { from, to }: Period) =>
  read(
    db,
    `SELECT p.name AS pharmacy, asked.n AS asked, COALESCE(held.accepted, 0) AS accepted, COALESCE(asked.declined, 0) AS declined, COALESCE(held.expired, 0) AS expired,
            COALESCE(sold.orders, 0) AS delivered, COALESCE(sold.sales, 0.00) AS sales, COALESCE(sold.commission, 0.00) AS commission,
            IF(p.rating_count = 0, NULL, p.rating_average) AS rating
       FROM pharmacies p
       LEFT JOIN (SELECT pharmacy_id, COUNT(DISTINCT request_id) AS n, SUM(status = 'declined') AS declined FROM request_broadcasts WHERE ${between('created_at')} GROUP BY pharmacy_id) AS asked ON asked.pharmacy_id = p.id
       LEFT JOIN (SELECT pharmacy_id, COUNT(*) AS accepted, SUM(status = 'expired') AS expired FROM pharmacy_request_reservations WHERE ${between('created_at')} GROUP BY pharmacy_id) AS held ON held.pharmacy_id = p.id
       LEFT JOIN (SELECT pharmacy_id, SUM(status = 'delivered') AS orders, SUM(medicines) AS sales, SUM(commission) AS commission FROM (${FINISHED}) AS done GROUP BY pharmacy_id) AS sold ON sold.pharmacy_id = p.id
      WHERE asked.n IS NOT NULL OR held.accepted IS NOT NULL OR sold.orders IS NOT NULL ORDER BY sales DESC, p.name LIMIT 1000`,
    [from, to, from, to, from, to],
    ['asked', 'accepted', 'declined', 'expired', 'delivered'],
  );

export const riderResults = (db: Queryable, { from, to }: Period) =>
  read(
    db,
    `SELECT u.full_name AS rider, COUNT(*) AS offers, SUM(a.status IN ('accepted', 'completed', 'released')) AS accepted, SUM(a.status = 'completed') AS completed,
            SUM(a.status = 'released') AS givenUp,
            COALESCE((SELECT SUM(s.net_amount) FROM payment_settlements s WHERE s.rider_id = d.id AND s.status <> 'cancelled' AND ${between('s.created_at')}), 0.00) AS earned,
            IF(d.rating_count = 0, NULL, d.rating_average) AS rating
       FROM rider_assignments a JOIN riders d ON d.id = a.rider_id JOIN users u ON u.id = d.user_id
      WHERE ${between('a.created_at')} GROUP BY d.id, u.full_name, d.rating_count, d.rating_average ORDER BY completed DESC, u.full_name LIMIT 1000`,
    [from, to, from, to],
    ['offers', 'accepted', 'completed', 'givenUp'],
  );

export const refundsByPeriod = (db: Queryable, { from, to }: Period, grouping: Grouping) =>
  read(
    db,
    `SELECT ${bucket('f.created_at', grouping)} AS period, COUNT(*) AS refunds, SUM(f.status = 'rejected') AS rejected, SUM(f.status IN ('requested', 'approved', 'processing')) AS open,
            SUM(IF(f.status = 'succeeded', f.amount, 0.00)) AS sent, SUM(IF(f.status = 'succeeded' AND f.borne_by = 'pharmacy', f.medicine_amount, 0.00)) AS fromPharmacies
       FROM refunds f WHERE ${between('f.created_at')} GROUP BY period ORDER BY period`,
    [from, to],
    ['refunds', 'rejected', 'open'],
  );

// ---------------------------------------------------------------- Reports for one pharmacy

export const pharmacyOrders = (db: Queryable, pharmacyId: number, { from, to }: Period, grouping: Grouping) =>
  read(
    db,
    `SELECT ${bucket('b.first_at', grouping)} AS period, COUNT(*) AS received, SUM(b.reserved) AS accepted, SUM(b.declined AND NOT b.reserved) AS declined,
            SUM(EXISTS (SELECT 1 FROM pharmacy_request_reservations v JOIN medicine_requests r ON r.id = v.request_id
                 WHERE v.live_request_id = b.request_id AND v.pharmacy_id = ? AND v.status = 'converted' AND r.status = 'delivered')) AS delivered
       FROM (SELECT request_id, MIN(created_at) AS first_at, MAX(status = 'reserved') AS reserved, MAX(status = 'declined') AS declined
               FROM request_broadcasts WHERE pharmacy_id = ? GROUP BY request_id) AS b
      WHERE ${between('b.first_at')} GROUP BY period ORDER BY period`,
    [pharmacyId, pharmacyId, from, to],
    ['received', 'accepted', 'declined', 'delivered'],
  );

export const pharmacyRevenue = (db: Queryable, pharmacyId: number, { from, to }: Period, grouping: Grouping) =>
  read(
    db,
    `SELECT ${bucket('done.finished_at', grouping)} AS period, COUNT(DISTINCT done.id) AS orders, SUM(s.gross_amount) AS sales, SUM(s.commission) AS commission,
            SUM(s.commission_tax) AS commissionTax, SUM(s.statutory_deductions) AS deductions, SUM(s.net_amount) AS net, SUM(IF(s.status = 'paid', s.net_amount, 0.00)) AS paidOut
       FROM (${FINISHED}) AS done JOIN payment_settlements s ON s.request_id = done.id AND s.pharmacy_id = done.pharmacy_id AND s.status <> 'cancelled'
      WHERE done.pharmacy_id = ? GROUP BY period ORDER BY period`,
    [from, to, pharmacyId],
    ['orders'],
  );

/** Before any discount on the whole order, and before refunds. */
export const pharmacySales = (db: Queryable, pharmacyId: number, { from, to }: Period) =>
  read(
    db,
    `SELECT CONCAT_WS(' ', i.medicine_name, i.strength) AS medicine, COUNT(DISTINCT done.id) AS orders, SUM(i.quantity) AS quantity, SUM(i.line_total) AS sales
       FROM (${FINISHED}) AS done JOIN payments y ON y.live_request_id = done.id JOIN pharmacy_quotation_items i ON i.quotation_id = y.quotation_id
      WHERE done.pharmacy_id = ? AND done.status = 'delivered' AND i.line_type <> 'unavailable' AND i.customer_decision <> 'rejected'
      GROUP BY medicine ORDER BY sales DESC, medicine LIMIT 500`,
    [from, to, pharmacyId],
    ['orders', 'quantity'],
  );

/** Requests that this pharmacy refused or gave back, and those it lost because its time ran out. */
export const pharmacyRejections = (db: Queryable, pharmacyId: number, { from, to }: Period) =>
  read(
    db,
    `SELECT DATE_FORMAT(${inIndia('x.at')}, '%Y-%m-%d') AS day, r.request_number AS requestNumber, x.what, x.reason
       FROM (SELECT request_id, updated_at AS at, 'Declined' AS what, closed_reason AS reason FROM request_broadcasts WHERE pharmacy_id = ? AND status = 'declined'
             UNION ALL
             SELECT request_id, closed_at, IF(status = 'expired', 'Ran out of time', 'Given back'), close_reason FROM pharmacy_request_reservations
              WHERE pharmacy_id = ? AND status IN ('released', 'expired')) AS x
       JOIN medicine_requests r ON r.id = x.request_id WHERE ${between('x.at')} ORDER BY x.at DESC LIMIT 500`,
    [pharmacyId, pharmacyId, from, to],
    [],
  );

// ---------------------------------------------------------------- Overview

/** Accounts and waiting work are as of now. Everything else is for the period. */
export async function readOverview(db: Queryable, { from, to }: Period): Promise<Row> {
  const [row] = await read(
    db,
    `SELECT (SELECT COUNT(*) FROM users u JOIN user_roles x ON x.user_id = u.id JOIN roles y ON y.id = x.role_id WHERE y.code = 'customer' AND u.status IN ('active', 'suspended')) AS customers,
            (SELECT COUNT(*) FROM pharmacies WHERE verification_status = 'approved') AS pharmacies,
            (SELECT COUNT(*) FROM riders WHERE verification_status = 'approved') AS riders,
            (SELECT COUNT(*) FROM riders WHERE is_online = 1) AS ridersOnline,
            (SELECT COUNT(*) FROM medicine_requests WHERE status NOT IN ('delivered', 'returned', 'cancelled')) AS activeOrders,
            (SELECT COUNT(*) FROM pharmacies WHERE verification_status = 'submitted') AS pendingPharmacies,
            (SELECT COUNT(*) FROM riders WHERE verification_status = 'submitted') AS pendingRiders,
            (SELECT COUNT(*) FROM pharmacy_documents d JOIN pharmacies p ON p.id = d.pharmacy_id WHERE d.status = 'pending' AND p.verification_status IN ('submitted', 'approved'))
              + (SELECT COUNT(*) FROM rider_documents d JOIN riders r ON r.id = d.rider_id WHERE d.status = 'pending' AND r.verification_status IN ('submitted', 'approved')) AS pendingDocuments,
            (SELECT COUNT(*) FROM medicines WHERE status = 'pending_review') AS pendingMedicines,
            (SELECT COUNT(*) FROM refunds WHERE status = 'requested') AS pendingRefunds,
            (SELECT COUNT(*) FROM refunds WHERE status = 'failed') AS failedRefunds,
            (SELECT COUNT(*) FROM payment_settlements WHERE status = 'eligible') AS duePayouts,
            (SELECT COUNT(*) FROM complaints WHERE status IN ('open', 'in_progress')) AS openComplaints,
            (SELECT COUNT(*) FROM complaints WHERE status IN ('open', 'in_progress') AND priority = 'urgent') AS urgentComplaints,
            (SELECT COUNT(*) FROM medicine_requests r WHERE ${needsAttention}) AS ordersNeedingAttention,
            (SELECT COUNT(*) FROM medicine_requests WHERE ${between('created_at')}) AS requests,
            (SELECT COUNT(*) FROM medicine_requests WHERE status = 'delivered' AND ${between('delivered_at')}) AS completedOrders,
            (SELECT COUNT(*) FROM medicine_requests WHERE status = 'cancelled' AND ${between('cancelled_at')}) AS cancelledOrders,
            (SELECT COALESCE(SUM(amount), 0.00) FROM payments WHERE status = 'captured' AND ${between('captured_at')}) AS transactionValue,
            (SELECT COALESCE(SUM(platform_revenue), 0.00) FROM (${FINISHED}) AS done) AS platformRevenue`,
    [from, to, from, to, from, to, from, to, from, to],
    [
      'customers', 'pharmacies', 'riders', 'ridersOnline', 'activeOrders', 'pendingPharmacies', 'pendingRiders', 'pendingDocuments', 'pendingMedicines', 'pendingRefunds',
      'failedRefunds', 'duePayouts', 'openComplaints', 'urgentComplaints', 'ordersNeedingAttention', 'requests', 'completedOrders', 'cancelledOrders',
    ],
  );
  return row!;
}

/** True when any payment in the period was simulated or made in a sandbox. */
export async function hasTestPayments(db: Queryable, { from, to }: Period): Promise<boolean> {
  const [rows] = await db.query<RowDataPacket[]>(
    `SELECT EXISTS (SELECT 1 FROM payments y JOIN medicine_requests r ON r.id = y.request_id
       WHERE y.is_test = 1 AND y.status = 'captured' AND (${between('y.captured_at')} OR ${between('COALESCE(r.delivered_at, r.status_changed_at)')})) AS found`,
    [from, to, from, to],
  );
  return rows[0]!.found === 1;
}
