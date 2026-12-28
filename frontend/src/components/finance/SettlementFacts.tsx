import type { Settlement } from '../../types/finance';
import { formatDate, formatDateTime, formatMoney } from '../../utils/format';
import { MoneyHead } from './parts';
import { kindWords, settlementWords } from './words';

/** How one order's payout is made up. */
export function SettlementFacts({ settlement, title }: { settlement: Settlement; title: string }) {
  const parts = [
    ['Medicines', settlement.grossAmount],
    ['Commission', settlement.commission],
    ['Tax on commission', settlement.commissionTax],
    ['Statutory deductions', settlement.statutoryDeductions],
  ] as const;
  return (
    <>
      <MoneyHead title={title} amount={settlement.netAmount} badge={settlementWords[settlement.status]} />
      <span className="text-sm text-muted">
        {kindWords[settlement.kind]}, {formatDateTime(settlement.createdAt)}
      </span>
      {/* Nothing is taken from a rider's share, so there is nothing to add up. */}
      {settlement.kind === 'rider_delivery' ? null : (
        <span className="text-sm text-muted">{parts.map(([name, amount]) => `${name} ${formatMoney(amount)}`).join('. ')}</span>
      )}
      {settlement.paidAt ? (
        <span>
          Paid {formatDate(settlement.paidAt)}, bank reference {settlement.bankReference}
        </span>
      ) : null}
      {settlement.isTest ? <span className="text-sm font-semibold text-wait-ink">From a test payment. Do not transfer real money for it.</span> : null}
    </>
  );
}
