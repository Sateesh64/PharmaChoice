import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { PagedList } from '../../components/common/PagedList';
import { QueryState } from '../../components/common/QueryState';
import { BankAccount, PayoutTotals } from '../../components/finance/BankAccount';
import { SettlementFacts } from '../../components/finance/SettlementFacts';
import { options, settlementWords } from '../../components/finance/words';
import { SelectField } from '../../components/forms/SelectField';
import { useToast } from '../../components/notifications/Toasts';
import { usePages } from '../../hooks/usePages';
import { getOwnSettlements, getPayouts, savePayoutAccount } from '../../services/finance.service';

export function PayoutsPage() {
  const [params, setParams] = useSearchParams();
  const status = params.get('status') ?? '';
  const queryClient = useQueryClient();
  const toast = useToast();
  const payouts = useQuery({ queryKey: ['payouts'], queryFn: ({ signal }) => getPayouts(signal) });
  const settlements = usePages(['settlements'], getOwnSettlements, { status });
  return (
    <>
      <h1 className="page-title">Payouts</h1>
      <p className="text-muted">What you earn from paid orders, after commission. It is on hold until the order is delivered and the time for complaints is over.</p>
      <QueryState query={payouts} label="Loading your payouts">
        {({ totals, accounts }) => (
          <>
            <PayoutTotals totals={totals} />
            <BankAccount
              accounts={accounts}
              save={savePayoutAccount}
              onSaved={() => {
                void queryClient.invalidateQueries({ queryKey: ['payouts'] });
                toast('Account saved. An administrator checks it');
              }}
            />
          </>
        )}
      </QueryState>
      <div className="max-w-xs">
        <SelectField label="Show" value={status} onChange={(event) => setParams(event.target.value ? { status: event.target.value } : {}, { replace: true })}>
          <option value="">All</option>
          {options(settlementWords).map(({ value, label }) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </SelectField>
      </div>
      <PagedList query={settlements} label="Loading your orders" empty="Nothing here yet.">
        {(settlement) => <SettlementFacts settlement={settlement} title={settlement.requestNumber} />}
      </PagedList>
    </>
  );
}
