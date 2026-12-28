import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { PagedList } from '../../components/common/PagedList';
import { QueryState } from '../../components/common/QueryState';
import { Tabs } from '../../components/common/Tabs';
import { BankAccount, PayoutTotals } from '../../components/finance/BankAccount';
import { SettlementFacts } from '../../components/finance/SettlementFacts';
import { useToast } from '../../components/notifications/Toasts';
import { usePages } from '../../hooks/usePages';
import { getEarnings, getRiderSettlements, saveRiderAccount } from '../../services/rider.service';

const tabs = { all: 'All', eligible: 'Not paid out yet', paid: 'Paid out' };
type Tab = keyof typeof tabs;

export function EarningsPage() {
  const asked = useSearchParams()[0].get('tab') ?? '';
  const tab = asked in tabs ? (asked as Tab) : 'all';
  const queryClient = useQueryClient();
  const toast = useToast();
  const earnings = useQuery({ queryKey: ['rider', 'earnings'], queryFn: ({ signal }) => getEarnings(signal) });
  const settlements = usePages(['rider', 'settlements'], getRiderSettlements, { status: tab === 'all' ? '' : tab });
  return (
    <>
      <h1 className="page-title">Earnings</h1>
      <p className="text-muted">Your share of the delivery fee for each completed delivery. PharmaChoice transfers it to your bank account.</p>
      <QueryState query={earnings} label="Loading your earnings">
        {({ totals, accounts }) => (
          <>
            <PayoutTotals totals={totals} />
            <BankAccount
              accounts={accounts}
              save={saveRiderAccount}
              onSaved={() => {
                void queryClient.invalidateQueries({ queryKey: ['rider', 'earnings'] });
                toast('Account saved. An administrator checks it');
              }}
            />
          </>
        )}
      </QueryState>
      <Tabs label="Payment history" tabs={tabs} current={tab} />
      <PagedList query={settlements} label="Loading your payments" empty="Nothing here yet.">
        {(settlement) => <SettlementFacts settlement={settlement} title={settlement.requestNumber} />}
      </PagedList>
    </>
  );
}
