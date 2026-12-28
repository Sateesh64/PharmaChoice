import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { RaiseRefundDialog } from '../../components/admin/RefundDialogs';
import { Button } from '../../components/common/Button';
import { ErrorState } from '../../components/common/ErrorState';
import { PagedList } from '../../components/common/PagedList';
import { MoneyHead, PaymentFacts } from '../../components/finance/parts';
import { options, paymentWords } from '../../components/finance/words';
import { SelectField } from '../../components/forms/SelectField';
import { TextField } from '../../components/forms/TextField';
import { ReasonDialog } from '../../components/modals/ReasonDialog';
import { useToast } from '../../components/notifications/Toasts';
import { usePages } from '../../hooks/usePages';
import { toApiError } from '../../services/apiClient';
import { cancelOrder, getAllPayments, recheckPayment } from '../../services/finance.service';
import type { AdminPayment } from '../../types/finance';

export function PaymentsPage() {
  const [params, setParams] = useSearchParams();
  const filter = { status: params.get('status') ?? '', from: params.get('from') ?? '', to: params.get('to') ?? '' };
  const [open, setOpen] = useState<{ kind: 'refund' | 'cancel'; payment: AdminPayment }>();
  const queryClient = useQueryClient();
  const toast = useToast();
  const payments = usePages(['admin', 'payments'], getAllPayments, filter);
  const refresh = () => void queryClient.invalidateQueries({ queryKey: ['admin'] });
  const recheck = useMutation({ mutationFn: recheckPayment, onSuccess: () => toast('The payment service was asked again'), onSettled: refresh });
  const close = () => setOpen(undefined);
  const change = (name: string, value: string) =>
    setParams(Object.fromEntries(Object.entries({ ...filter, [name]: value }).filter(([, text]) => text)), { replace: true });
  return (
    <>
      <h1 className="page-title">Payments</h1>
      <div className="grid gap-3 sm:grid-cols-3">
        <SelectField label="Show" value={filter.status} onChange={(event) => change('status', event.target.value)}>
          <option value="">All</option>
          {options(paymentWords).map(({ value, label }) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </SelectField>
        <TextField label="From" type="date" value={filter.from} onChange={(event) => change('from', event.target.value)} />
        <TextField label="To" type="date" value={filter.to} onChange={(event) => change('to', event.target.value)} />
      </div>
      {recheck.isError ? <ErrorState error={toApiError(recheck.error)} /> : null}
      <PagedList query={payments} label="Loading payments" empty="No payments here.">
        {(payment) => (
          <>
            <MoneyHead title={payment.requestNumber} amount={payment.amount} badge={paymentWords[payment.status]} />
            <PaymentFacts payment={payment} />
            <div className="flex flex-wrap gap-2">
              {payment.capturedAt ? (
                <Button look="secondary" aria-label={`Refund a part, ${payment.requestNumber}`} onClick={() => setOpen({ kind: 'refund', payment })}>
                  Refund a part
                </Button>
              ) : (
                <Button look="secondary" aria-label={`Check again, ${payment.requestNumber}`} disabled={recheck.isPending} onClick={() => recheck.mutate(payment.id)}>
                  Check again
                </Button>
              )}
              {payment.orderStatus === 'paid' && payment.status === 'captured' ? (
                <Button look="danger" aria-label={`Cancel the order, ${payment.requestNumber}`} onClick={() => setOpen({ kind: 'cancel', payment })}>
                  Cancel the order
                </Button>
              ) : null}
            </div>
          </>
        )}
      </PagedList>
      {open?.kind === 'refund' ? (
        <RaiseRefundDialog
          payment={open.payment}
          onSaved={() => {
            refresh();
            toast('Another administrator can now decide, under Refunds');
          }}
          onClose={close}
        />
      ) : null}
      {open?.kind === 'cancel' ? (
        <ReasonDialog
          title={`Cancel order ${open.payment.requestNumber}?`}
          message="The customer gets all of the money back. The pharmacy keeps the medicines and is not paid. This cannot be undone."
          label="Reason, which both sides read"
          confirmLabel="Cancel and refund"
          onConfirm={async (reason) => {
            await cancelOrder(open.payment.requestId, reason);
            refresh();
          }}
          onClose={close}
        />
      ) : null}
    </>
  );
}
