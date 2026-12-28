import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { toApiError } from '../../services/apiClient';
import * as customer from '../../services/customer.service';
import type { Quotation, QuotationLine, RequestDetails } from '../../types/customer';
import { formatMoney } from '../../utils/format';
import { Button } from '../common/Button';
import { Card } from '../common/Card';
import { ErrorState } from '../common/ErrorState';
import { QuotationTable } from '../common/QuotationTable';
import { ReasonDialog } from '../modals/ReasonDialog';

interface QuotationCardProps {
  quotation: Quotation;
  onChanged: () => Promise<unknown>;
  save: (request: RequestDetails) => void;
}

/** The customer decides about each substitute, then about the whole. Nothing is ordered before that. */
export function QuotationCard({ quotation, onChanged, save }: QuotationCardProps) {
  const [isRejecting, setIsRejecting] = useState(false);
  const isOpen = quotation.status === 'submitted';
  const decide = useMutation({
    mutationFn: ({ line, decision }: { line: QuotationLine; decision: 'approved' | 'rejected' }) => customer.decideSubstitute(quotation.id, line.id, decision),
    onSettled: onChanged,
  });
  // After any answer, also a refusal, the page loads the newest price.
  const accept = useMutation({ mutationFn: () => customer.acceptQuotation(quotation.id, quotation.grandTotal), onSettled: onChanged });
  const isWaiting = quotation.items.some((line) => line.customerDecision === 'pending');
  const isEmpty = quotation.items.every((line) => line.lineType === 'unavailable' || line.customerDecision === 'rejected');
  const busy = decide.isPending || accept.isPending;
  const problem = accept.error ?? decide.error;

  const answer = (line: QuotationLine) =>
    line.lineType === 'substitute' ? (
      <div role="group" aria-label={`Accept ${line.medicineName} instead of ${line.requestedName}?`} className="flex flex-wrap gap-2">
        {(['approved', 'rejected'] as const).map((decision) => (
          <Button
            key={decision}
            look={line.customerDecision === decision ? 'primary' : 'secondary'}
            aria-pressed={line.customerDecision === decision}
            disabled={busy}
            onClick={() => decide.mutate({ line, decision })}
          >
            {decision === 'approved' ? 'Take this one' : 'Leave it out'}
          </Button>
        ))}
      </div>
    ) : null;

  return (
    <Card title={isOpen ? `Quotation from ${quotation.pharmacyName}` : 'Accepted quotation'}>
      {quotation.revisionReason ? <p>The pharmacy changed it: {quotation.revisionReason}</p> : null}
      <QuotationTable quotation={quotation} {...(isOpen ? { renderLine: answer } : {})} />
      {problem ? <ErrorState error={toApiError(problem)} /> : null}
      {isOpen ? (
        <>
          {isWaiting ? <p className="font-semibold">Choose for each substitute first.</p> : null}
          {isEmpty ? <p className="font-semibold">Nothing is left to order. Please reject the quotation.</p> : null}
          <div className="flex flex-wrap gap-3">
            <Button disabled={busy || isWaiting || isEmpty} onClick={() => accept.mutate()}>
              Accept {formatMoney(quotation.grandTotal)}
            </Button>
            <Button look="danger" disabled={busy} onClick={() => setIsRejecting(true)}>
              Reject
            </Button>
          </div>
        </>
      ) : null}
      {isRejecting ? (
        <ReasonDialog
          title="Reject this quotation?"
          message="You can then choose another pharmacy."
          label="Why? The pharmacy will read it"
          confirmLabel="Reject quotation"
          onConfirm={async (reason) => save(await customer.rejectQuotation(quotation.id, reason))}
          onClose={() => setIsRejecting(false)}
        />
      ) : null}
    </Card>
  );
}
