import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { toApiError } from '../../services/apiClient';
import { createDraft, editDraft, reviseQuotation, submitQuotation } from '../../services/pharmacy.service';
import type { InboxDetails, Reservation } from '../../types/pharmacy';
import { Button } from '../common/Button';
import { Card } from '../common/Card';
import { ErrorState } from '../common/ErrorState';
import { QuotationTable } from '../common/QuotationTable';
import { StatusBadge } from '../common/StatusBadge';
import { QuotationForm } from './QuotationForm';
import { quotationStatus } from './quotationStatus';

interface QuotationSectionProps {
  request: InboxDetails;
  reservation: Reservation;
  onChanged: () => void;
}

/** Write, check the total, send. The total always comes from the API. */
export function QuotationSection({ request, reservation, onChanged }: QuotationSectionProps) {
  const [isEditing, setIsEditing] = useState(false);
  const [latest, ...older] = request.quotations ?? [];
  const send = useMutation({ mutationFn: submitQuotation, onSuccess: onChanged });
  const saved = () => {
    setIsEditing(false);
    onChanged();
  };
  const isActive = reservation.status === 'active';

  if (!latest) {
    if (!isActive) return null;
    return (
      <Card title="Your quotation">
        <QuotationForm
          items={request.items}
          onSave={async ({ reason: _reason, ...body }) => {
            await createDraft(reservation.id, body);
            saved();
          }}
        />
      </Card>
    );
  }
  const isDraft = latest.status === 'draft';
  return (
    <>
      <Card title={latest.version > 1 ? `Your quotation, version ${latest.version}` : 'Your quotation'}>
        {isEditing ? (
          <QuotationForm
            items={request.items}
            earlier={latest}
            isRevision={!isDraft}
            onSave={async ({ reason, ...body }) => {
              await (isDraft ? editDraft(latest.id, body) : reviseQuotation(latest.id, { ...body, reason }));
              saved();
            }}
            onCancel={() => setIsEditing(false)}
          />
        ) : (
          <>
            <span className="self-start">
              <StatusBadge tone={quotationStatus[latest.status].tone}>{quotationStatus[latest.status].label}</StatusBadge>
            </span>
            {latest.rejectionReason ? <p>The customer wrote: {latest.rejectionReason}</p> : null}
            <QuotationTable quotation={latest} />
            {send.isError ? <ErrorState error={toApiError(send.error)} /> : null}
            {isActive && (isDraft || latest.status === 'submitted') ? (
              <div className="flex flex-wrap gap-3">
                {isDraft ? (
                  <Button disabled={send.isPending} onClick={() => send.mutate(latest.id)}>
                    Send to the customer
                  </Button>
                ) : null}
                <Button look="secondary" onClick={() => setIsEditing(true)}>
                  Change it
                </Button>
              </div>
            ) : null}
          </>
        )}
      </Card>
      {older.length ? (
        <details className="panel p-4">
          <summary className="min-h-6 cursor-pointer font-semibold">Earlier versions ({older.length})</summary>
          {older.map((quotation) => (
            <div key={quotation.id} className="pt-4">
              <p className="font-semibold">Version {quotation.version}</p>
              <QuotationTable quotation={quotation} />
            </div>
          ))}
        </details>
      ) : null}
    </>
  );
}
