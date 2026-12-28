import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Card } from '../../components/common/Card';
import { Notice } from '../../components/common/Notice';
import { QueryState } from '../../components/common/QueryState';
import { PayButton } from '../../components/customer/PayButton';
import { MoneyHead, PaymentFacts } from '../../components/finance/parts';
import { isOpenPayment, paymentWords } from '../../components/finance/words';
import { checkPayment } from '../../services/finance.service';
import type { PaymentWithAttempts } from '../../types/finance';
import { asSentence, formatTime } from '../../utils/format';

function Result({ payment, refresh }: { payment: PaymentWithAttempts; refresh: () => unknown }) {
  if (payment.status === 'captured') return <Notice tone="good">We received your payment. The pharmacy now prepares your medicines.</Notice>;
  if (payment.status === 'captured_unused') {
    return <Notice tone="wait">Your payment arrived after the order was closed. We are sending the full amount back to you.</Notice>;
  }
  if (!isOpenPayment(payment)) {
    return (
      <Notice tone="wait">This order was not paid in time, and nothing was taken by us. If your bank still shows a payment, we find it and send it back.</Notice>
    );
  }
  return (
    <>
      <Notice tone="wait">
        {payment.failureReason
          ? `The payment did not go through. ${asSentence(payment.failureReason)} Nothing was taken by us.`
          : 'We are asking the payment service whether your payment arrived. This page changes by itself. If you have already paid, do not pay again.'}
      </Notice>
      <p>
        {payment.failureReason ? 'You can try again' : 'If you left the payment page before paying, you can open it again'}
        {payment.expiresAt ? ` until ${formatTime(payment.expiresAt)}` : ''}.
      </p>
      <PayButton requestId={payment.requestId} amount={payment.amount} onRefused={refresh} />
    </>
  );
}

/** The payment page sends the customer here. Being here proves nothing, so the API asks the payment service. */
export function PaymentPage() {
  const { paymentId = '' } = useParams();
  const queryClient = useQueryClient();
  const payment = useQuery({
    queryKey: ['payment', paymentId],
    queryFn: () => checkPayment(paymentId),
    refetchInterval: ({ state }) => (state.data && !isOpenPayment(state.data) ? false : 8_000),
  });
  const status = payment.data?.status;
  useEffect(() => {
    if (!status) return;
    for (const key of ['request', 'requests', 'payments', 'refunds']) void queryClient.invalidateQueries({ queryKey: [key] });
  }, [status, queryClient]);
  return (
    <>
      <h1 className="page-title">Payment</h1>
      <QueryState query={payment} label="Checking your payment">
        {(found) => (
          <>
            <Card>
              <MoneyHead title={found.requestNumber} amount={found.amount} badge={paymentWords[found.status]} />
              <PaymentFacts payment={found} />
            </Card>
            <Result payment={found} refresh={() => payment.refetch()} />
            <Link to={`/customer/requests/${found.requestId}`} className="flex min-h-11 items-center self-start text-link">
              Open the order
            </Link>
          </>
        )}
      </QueryState>
    </>
  );
}
