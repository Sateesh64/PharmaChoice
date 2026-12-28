import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { DecideRefundDialog } from '../../components/admin/RefundDialogs';
import { Button } from '../../components/common/Button';
import { PagedList } from '../../components/common/PagedList';
import { RefundFacts } from '../../components/finance/parts';
import { bearerWords, options, refundWords } from '../../components/finance/words';
import { SelectField } from '../../components/forms/SelectField';
import { usePages } from '../../hooks/usePages';
import { getAllRefunds } from '../../services/finance.service';
import type { AdminRefund } from '../../types/finance';
import { formatDateTime, formatMoney } from '../../utils/format';

const stepWords: Record<string, string> = {
  requested: 'Asked for',
  approved: 'Approved',
  rejected: 'Refused',
  processing: 'Sent to the payment service',
  succeeded: 'Money sent back',
  failed: 'Refused by the payment service',
};

export function RefundsPage() {
  const [params, setParams] = useSearchParams();
  const status = params.get('status') ?? '';
  const [open, setOpen] = useState<{ refund: AdminRefund; decision: 'approve' | 'reject' }>();
  const queryClient = useQueryClient();
  const refunds = usePages(['admin', 'refunds'], getAllRefunds, { status });
  return (
    <>
      <h1 className="page-title">Refunds</h1>
      <p className="text-muted">Nobody can approve a refund that they asked for. Cancelled orders are refunded without a decision.</p>
      <div className="max-w-xs">
        <SelectField label="Show" value={status} onChange={(event) => setParams(event.target.value ? { status: event.target.value } : {}, { replace: true })}>
          <option value="">All</option>
          {options(refundWords).map(({ value, label }) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </SelectField>
      </div>
      <PagedList query={refunds} label="Loading refunds" empty="No refunds here.">
        {(refund) => (
          <>
            <RefundFacts refund={refund} title={refund.requestNumber} />
            <span className="text-sm text-muted">
              Medicines {formatMoney(refund.medicineAmount)}, delivery and fees {formatMoney(refund.serviceAmount)}. Cost of the medicines: {bearerWords[refund.borneBy]}
            </span>
            {refund.failureReason ? <span className="text-bad-ink">{refund.failureReason}. Settle this in the dashboard of the payment service.</span> : null}
            <ol className="text-sm text-muted">
              {refund.steps.map((step) => (
                <li key={`${step.action}${step.at}`}>
                  {stepWords[step.action.replace('refund.', '')] ?? step.action}, {formatDateTime(step.at)}, {step.by}
                </li>
              ))}
            </ol>
            {refund.status === 'requested' ? (
              <div className="flex flex-wrap gap-2">
                <Button aria-label={`Approve the refund for ${refund.requestNumber}`} onClick={() => setOpen({ refund, decision: 'approve' })}>
                  Approve
                </Button>
                <Button look="danger" aria-label={`Refuse the refund for ${refund.requestNumber}`} onClick={() => setOpen({ refund, decision: 'reject' })}>
                  Refuse
                </Button>
              </div>
            ) : null}
          </>
        )}
      </PagedList>
      {open ? <DecideRefundDialog {...open} onSaved={() => void queryClient.invalidateQueries({ queryKey: ['admin'] })} onClose={() => setOpen(undefined)} /> : null}
    </>
  );
}
