import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { PayoutDialog } from '../../components/admin/PayoutDialog';
import { Button } from '../../components/common/Button';
import { Card } from '../../components/common/Card';
import { LoadMore } from '../../components/common/LoadMore';
import { PagedList } from '../../components/common/PagedList';
import { EmptyState } from '../../components/common/EmptyState';
import { QueryState } from '../../components/common/QueryState';
import { Tabs } from '../../components/common/Tabs';
import { SettlementFacts } from '../../components/finance/SettlementFacts';
import { useToast } from '../../components/notifications/Toasts';
import { usePages } from '../../hooks/usePages';
import { getSettlements } from '../../services/finance.service';
import type { Settlement } from '../../types/finance';
import { formatMoney } from '../../utils/format';
import { sumMoney } from '../../utils/money';

const tabs = { eligible: 'To pay', on_hold: 'On hold', paid: 'Paid out', cancelled: 'Cancelled' };
type Tab = keyof typeof tabs;

/** One entry for each payee, because one bank transfer goes to one payee. */
function ToPay({ onPay }: { onPay: (settlements: Settlement[]) => void }) {
  const settlements = usePages(['admin', 'settlements'], getSettlements, { status: 'eligible', limit: '50' });
  return (
    <>
      <QueryState query={settlements} label="Loading what is ready to be paid">
        {({ pages }) => {
          const payees = new Map<string, Settlement[]>();
          for (const settlement of pages.flatMap((page) => page.items)) payees.set(settlement.payeeId, [...(payees.get(settlement.payeeId) ?? []), settlement]);
          if (!payees.size) return <EmptyState icon="payouts">Nothing is ready to be paid. Orders come here some days after the delivery.</EmptyState>;
          return [...payees.values()].map((group) => (
            <Card key={group[0]!.payeeId} title={group[0]!.payeeName}>
              <p>
                {group.length === 1 ? '1 entry' : `${group.length} entries`}, {formatMoney(sumMoney(group.map(({ netAmount }) => netAmount)))}
              </p>
              <Button className="self-start" aria-label={`Check and pay ${group[0]!.payeeName}`} onClick={() => onPay(group)}>
                Check and pay
              </Button>
            </Card>
          ));
        }}
      </QueryState>
      <LoadMore query={settlements} />
    </>
  );
}

function List({ status }: { status: Tab }) {
  const settlements = usePages(['admin', 'settlements'], getSettlements, { status });
  return (
    <PagedList query={settlements} label="Loading payouts" empty="Nothing here.">
      {(settlement) => <SettlementFacts settlement={settlement} title={`${settlement.payeeName}, ${settlement.requestNumber}`} />}
    </PagedList>
  );
}

export function PayoutsPage() {
  const asked = useSearchParams()[0].get('tab') ?? '';
  const tab = asked in tabs ? (asked as Tab) : 'eligible';
  const [paying, setPaying] = useState<Settlement[]>();
  const queryClient = useQueryClient();
  const toast = useToast();
  return (
    <>
      <h1 className="page-title">Payouts</h1>
      <p className="text-muted">PharmaChoice does not send money to pharmacies or riders. You make the transfer at your bank and record it here.</p>
      <Tabs label="Kinds of payouts" tabs={tabs} current={tab} />
      {tab === 'eligible' ? <ToPay onPay={setPaying} /> : <List status={tab} />}
      {paying ? (
        <PayoutDialog
          settlements={paying}
          onSaved={() => {
            void queryClient.invalidateQueries({ queryKey: ['admin', 'settlements'] });
            toast('Payout recorded');
          }}
          onClose={() => setPaying(undefined)}
        />
      ) : null}
    </>
  );
}
