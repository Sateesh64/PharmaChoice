import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link } from 'react-router-dom';
import { getCustomerBill, requestRefund } from '../../services/finance.service';
import type { RequestDetails } from '../../types/customer';
import { useSubmit } from '../../utils/forms';
import { Button } from '../common/Button';
import { Card } from '../common/Card';
import { ErrorState } from '../common/ErrorState';
import { TextArea } from '../forms/TextArea';
import { MoneyHead, RefundFacts, TestMark } from '../finance/parts';
import { paymentWords } from '../finance/words';
import { Dialog } from '../modals/Dialog';
import { FileViewer } from '../modals/FileViewer';

function RefundDialog({ request, onSent, onClose }: { request: RequestDetails; onSent: () => Promise<unknown>; onClose: () => void }) {
  const lines = (request.quotation?.items ?? []).filter((line) => line.lineType !== 'unavailable' && line.customerDecision !== 'rejected');
  const form = useForm<{ reason: string; itemIds: string[] }>({ defaultValues: { reason: '', itemIds: [] } });
  const { errors } = form.formState;
  const { onSubmit, error, busy } = useSubmit(form, async ({ reason, itemIds }) => {
    await requestRefund(request.id, { reason: reason.trim(), itemIds });
    await onSent();
    onClose();
  });
  return (
    <Dialog title="Ask for a refund" onClose={onClose}>
      <p>For medicines that were wrong, damaged or missing. We check it with the pharmacy and answer you here.</p>
      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
        <fieldset className="flex flex-col">
          <legend className="text-sm font-semibold">Which medicines?</legend>
          {lines.map((line) => (
            <label key={line.id} className="flex min-h-11 items-center gap-3">
              <input
                type="checkbox"
                value={line.id}
                className="size-5"
                {...form.register('itemIds', { validate: (value) => value.length > 0 || 'Choose at least one medicine' })}
              />
              {line.medicineName} {line.strength}
            </label>
          ))}
          {errors.itemIds ? <p className="text-sm text-bad-ink">{errors.itemIds.message}</p> : null}
        </fieldset>
        <TextArea
          label="What was wrong?"
          rows={3}
          maxLength={200}
          error={errors.reason?.message}
          {...form.register('reason', { validate: (value) => value.trim() !== '' || 'Tell us what was wrong' })}
        />
        {error ? <ErrorState error={error} /> : null}
        <Button type="submit" disabled={busy}>
          Send
        </Button>
      </form>
    </Dialog>
  );
}

/** Payment, bill and refunds of one order. */
export function OrderMoney({ request, refresh }: { request: RequestDetails; refresh: () => Promise<unknown> }) {
  const [open, setOpen] = useState<'bill' | 'refund'>();
  const { payment, refunds = [], billNumber } = request;
  if (!payment) return null;
  return (
    <Card title="Payment">
      <MoneyHead title={payment.isTest ? 'Test payment' : 'Online payment'} amount={payment.amount} badge={paymentWords[payment.status]} />
      <TestMark isTest={payment.isTest} />
      {refunds.map((refund) => (
        <div key={refund.id} className="flex flex-col gap-1.5 border-t border-line pt-3">
          <RefundFacts refund={{ ...refund, isTest: false }} />
        </div>
      ))}
      <div className="flex flex-wrap items-center gap-3">
        {billNumber ? (
          <Button look="secondary" onClick={() => setOpen('bill')}>
            See bill {billNumber}
          </Button>
        ) : null}
        {request.canRequestRefund ? (
          <Button look="secondary" onClick={() => setOpen('refund')}>
            Ask for a refund
          </Button>
        ) : null}
        <Link to={`/customer/payments/${payment.id}`} className="flex min-h-11 items-center text-link">
          Payment details
        </Link>
      </div>
      {open === 'bill' ? (
        <FileViewer fileId={`bill-${request.id}`} title={`Bill ${billNumber}`} getLink={() => getCustomerBill(request.id)} onClose={() => setOpen(undefined)} />
      ) : null}
      {open === 'refund' ? <RefundDialog request={request} onSent={refresh} onClose={() => setOpen(undefined)} /> : null}
    </Card>
  );
}
