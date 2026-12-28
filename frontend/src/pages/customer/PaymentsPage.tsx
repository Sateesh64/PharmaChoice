import { Link, useSearchParams } from 'react-router-dom';
import { PagedList } from '../../components/common/PagedList';
import { Tabs } from '../../components/common/Tabs';
import { MoneyHead, PaymentFacts, RefundFacts } from '../../components/finance/parts';
import { paymentWords } from '../../components/finance/words';
import { usePages } from '../../hooks/usePages';
import { getPayments, getRefunds } from '../../services/finance.service';

const tabs = { payments: 'Payments', refunds: 'Refunds' };
const linkLook = 'text-link';

function PaymentList() {
  const payments = usePages(['payments'], getPayments);
  return (
    <PagedList query={payments} label="Loading your payments" empty="You have not paid for anything yet.">
      {(payment) => (
        <>
          <MoneyHead
            title={
              <Link to={`/customer/requests/${payment.requestId}`} className={linkLook}>
                {payment.requestNumber}
              </Link>
            }
            amount={payment.amount}
            badge={paymentWords[payment.status]}
          />
          <PaymentFacts payment={payment} />
        </>
      )}
    </PagedList>
  );
}

function RefundList() {
  const refunds = usePages(['refunds'], getRefunds);
  return (
    <PagedList query={refunds} label="Loading your refunds" empty="You have no refunds.">
      {(refund) => (
        <RefundFacts
          refund={refund}
          title={
            <Link to={`/customer/requests/${refund.requestId}`} className={linkLook}>
              {refund.requestNumber}
            </Link>
          }
        />
      )}
    </PagedList>
  );
}

export function PaymentsPage() {
  const tab = useSearchParams()[0].get('tab') === 'refunds' ? 'refunds' : 'payments';
  return (
    <>
      <h1 className="page-title">Payments and refunds</h1>
      <Tabs label="Payments or refunds" tabs={tabs} current={tab} />
      {tab === 'refunds' ? <RefundList /> : <PaymentList />}
    </>
  );
}
