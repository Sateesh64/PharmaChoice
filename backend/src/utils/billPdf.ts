import { createRequire } from 'node:module';
import path from 'node:path';
import PDFDocument from 'pdfkit';
import type { Bill, BillLine, BillParties } from '../repositories/order.repository.js';
import { toPaise, toRupees } from './money.js';
import { partOf } from './settlementMath.js';

/** The fonts built into PDF have no rupee sign, so these are embedded. */
const fonts = path.join(path.dirname(createRequire(import.meta.url).resolve('dejavu-fonts-ttf/package.json')), 'ttf');
const LEFT = 40;
const WIDTH = 515;

export type PrintedLine = BillLine & { lineTotal: string };

/** The GST that is already inside the prices, for each rate, after the discount. */
export function taxInside(lines: Pick<PrintedLine, 'lineTotal' | 'taxPercent'>[], net: string): { percent: string; tax: string }[] {
  const total = lines.reduce((sum, line) => sum + toPaise(line.lineTotal), 0n);
  const groups = new Map<string, bigint>();
  for (const line of lines) groups.set(line.taxPercent, (groups.get(line.taxPercent) ?? 0n) + toPaise(line.lineTotal));
  return [...groups].map(([percent, amount]) => {
    const paid = total ? partOf(toPaise(net), amount, total) : 0n;
    const rate = toPaise(percent); // two decimals, so 100% is 10000
    return { percent, tax: toRupees(partOf(paid, rate, 10_000n + rate)) };
  });
}

const dayMonthYear = (isoDate: string) => isoDate.split('-').reverse().join('-');
const indianDay = (at: Date) => new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeZone: 'Asia/Kolkata' }).format(at);

export function printBill(bill: Bill, lines: PrintedLine[], { pharmacy, customer, prescribers, requestNumber, isTest }: BillParties): Promise<Buffer> {
  const doc = new PDFDocument({ size: 'A4', margin: LEFT, info: { Title: `Bill ${bill.billNumber}`, Author: pharmacy.name } });
  const parts: Buffer[] = [];
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on('data', (part: Buffer) => parts.push(part));
    doc.on('end', () => resolve(Buffer.concat(parts)));
    doc.on('error', reject);
  });
  doc.registerFont('normal', path.join(fonts, 'DejaVuSans.ttf')).registerFont('bold', path.join(fonts, 'DejaVuSans-Bold.ttf'));

  if (isTest) {
    doc.rect(LEFT, 30, WIDTH, 24).fill('#92400e');
    doc.fill('#ffffff').font('bold').fontSize(10).text('TEST ORDER: no real money was paid. This is not a tax invoice.', LEFT, 37, { width: WIDTH, align: 'center' });
    doc.fill('#111827').moveDown(1.5);
  }
  doc.font('bold').fontSize(16).text(pharmacy.name, LEFT);
  doc.font('normal').fontSize(9).text(pharmacy.address).text(`Phone: ${pharmacy.phone}`);
  doc.text(`Drug licence: ${pharmacy.licences}${pharmacy.gstin ? `   GSTIN: ${pharmacy.gstin}` : ''}`);
  doc.text(`Pharmacist: ${pharmacy.pharmacist} (${pharmacy.registration})`).moveDown();
  doc.font('bold').fontSize(11).text(`Bill ${bill.billNumber}`);
  doc.font('normal').fontSize(9).text(`Date: ${indianDay(bill.createdAt)}   Order: ${requestNumber}`);
  doc.text(`For: ${customer.name}, ${customer.address}`);
  if (prescribers.length) doc.text(`Prescribed by: ${prescribers.join(', ')}`);
  doc.moveDown();

  const columns = [
    { title: 'Medicine', width: 170 }, { title: 'Batch', width: 80 }, { title: 'Expiry', width: 70 }, { title: 'Qty', width: 35 },
    { title: 'GST', width: 45 }, { title: 'Price', width: 55 }, { title: 'Total', width: 60 },
  ];
  const row = (cells: string[], font: 'normal' | 'bold') => {
    doc.font(font).fontSize(9);
    const height = Math.max(...cells.map((cell, index) => doc.heightOfString(cell, { width: columns[index]!.width - 6 }))) + 6;
    if (doc.y + height > doc.page.height - 60) doc.addPage();
    const top = doc.y;
    let x = LEFT;
    for (const [index, cell] of cells.entries()) {
      const { width } = columns[index]!;
      doc.text(cell, x, top + 3, { width: width - 6, align: index > 2 ? 'right' : 'left' });
      x += width;
    }
    doc.moveTo(LEFT, top + height).lineTo(LEFT + WIDTH, top + height).lineWidth(0.5).stroke('#9ca3af');
    doc.x = LEFT;
    doc.y = top + height;
  };
  row(columns.map(({ title }) => title), 'bold');
  for (const line of lines) {
    const cells = [line.medicineName, line.batchNumber, dayMonthYear(line.expiresOn), String(line.quantity), `${Number(line.taxPercent)}%`, line.unitPrice, line.lineTotal];
    row(cells, 'normal');
  }

  doc.moveDown();
  const sum = (label: string, amount: string, font: 'normal' | 'bold' = 'normal') => doc.font(font).text(`${label}: ₹${amount}`, LEFT, doc.y, { width: WIDTH, align: 'right' });
  sum('Medicines', bill.medicineTotal);
  if (toPaise(bill.discount)) sum('Discount', `-${bill.discount}`);
  sum('Total for medicines', bill.netTotal, 'bold');
  for (const { percent, tax } of taxInside(lines, bill.netTotal)) sum(`GST of ${Number(percent)}% included`, tax);
  doc.moveDown().font('normal').fontSize(8);
  doc.text('Delivery and platform fees are charged by PharmaChoice and are not part of this bill.', LEFT, doc.y, { width: WIDTH });
  doc.end();
  return done;
}
