import type { ReactNode } from 'react';
import type { Quotation, QuotationLine } from '../../types/customer';
import { formatMoney } from '../../utils/format';

interface QuotationTableProps {
  quotation: Quotation;
  /** Extra controls under one line, such as the customer's answer to a substitute. */
  renderLine?: (line: QuotationLine) => ReactNode;
}

const decisions = { not_needed: '', pending: 'The customer decides', approved: 'Approved by the customer', rejected: 'Not wanted, not charged' };

/** One quotation as the customer and the pharmacy both see it. */
export function QuotationTable({ quotation, renderLine }: QuotationTableProps) {
  const sums = [
    ['Medicines', quotation.medicineTotal],
    ...(Number(quotation.discount) ? [['Discount', `-${quotation.discount}`]] : []),
    ['Delivery fee', quotation.deliveryFee],
    ['Platform fee', quotation.platformFee],
    ['Tax on fees', quotation.serviceTax],
  ] as [string, string][];
  return (
    <div className="flex flex-col gap-3">
      <ul className="flex flex-col divide-y divide-line">
        {quotation.items.map((line) => {
          const isOut = line.lineType === 'unavailable' || line.customerDecision === 'rejected';
          return (
            <li key={line.id} className="flex flex-col gap-2 py-3">
              <div className="flex items-start justify-between gap-3">
                <div className="flex min-w-0 flex-col gap-0.5">
                  <span className={`font-semibold ${isOut ? 'text-muted' : ''}`}>
                    {line.medicineName} {line.strength}
                  </span>
                  {line.lineType === 'unavailable' ? (
                    <span className="text-sm text-muted">Not available. {line.requestedQuantity} requested</span>
                  ) : (
                    <span className="text-sm text-muted">
                      {line.quantity} × {formatMoney(line.unitPrice)} for each {line.unit}. MRP {formatMoney(line.mrp)}
                      {line.quantity < line.requestedQuantity ? `. ${line.requestedQuantity} were requested` : ''}
                    </span>
                  )}
                  {line.lineType === 'substitute' ? (
                    <span className="text-sm">
                      Instead of {line.requestedName}: {line.substitutionReason}
                    </span>
                  ) : null}
                  {line.lineType === 'substitute' && !renderLine ? <span className="text-sm font-semibold">{decisions[line.customerDecision]}</span> : null}
                </div>
                <span className={`font-semibold whitespace-nowrap ${isOut ? 'text-muted line-through' : ''}`}>
                  {line.lineType === 'unavailable' ? null : formatMoney(line.lineTotal)}
                </span>
              </div>
              {renderLine?.(line)}
            </li>
          );
        })}
      </ul>
      <dl className="flex flex-col gap-1.5 border-t border-line pt-3">
        {sums.map(([name, amount]) => (
          <div key={name} className="flex justify-between gap-3 text-muted">
            <dt>{name}</dt>
            <dd>{formatMoney(amount)}</dd>
          </div>
        ))}
        <div className="mt-1.5 flex justify-between gap-3 rounded-xl bg-brand-soft px-3.5 py-2.5 text-lg font-bold">
          <dt>Total</dt>
          <dd>{formatMoney(quotation.grandTotal)}</dd>
        </div>
      </dl>
      <p className="text-sm text-muted">Medicine prices include tax.</p>
      {quotation.notes ? <p>Note from the pharmacy: {quotation.notes}</p> : null}
    </div>
  );
}
