import { useMutation, useQuery } from '@tanstack/react-query';
import { toApiError } from '../../services/apiClient';
import { decidePayoutAccount, getPayoutAccounts, type Payee } from '../../services/finance.service';
import { Button } from '../common/Button';
import { ErrorState } from '../common/ErrorState';
import { QueryState } from '../common/QueryState';
import { StatusBadge } from '../common/StatusBadge';
import { accountWords } from '../finance/words';

/** Full account numbers, for making a transfer. Show it only on request, because the API records every look. */
export function PayoutAccounts({ payee }: { payee: Payee }) {
  const accounts = useQuery({
    queryKey: ['admin', 'payout-accounts', payee.id],
    queryFn: ({ signal }) => getPayoutAccounts(payee, signal),
    gcTime: 0,
    refetchOnWindowFocus: false,
  });
  const decide = useMutation({
    mutationFn: ({ decision, last4 }: { decision: 'approve' | 'reject'; last4: string }) => decidePayoutAccount(payee, decision, last4),
    onSettled: () => accounts.refetch(),
  });
  return (
    <QueryState query={accounts} label="Loading the bank accounts">
      {(list) => (
        <>
          {list.length ? null : <p>This {payee.role} has not added a bank account yet.</p>}
          <ul className="flex flex-col divide-y divide-line">
            {list.map((account) => (
              <li key={account.createdAt} className="flex flex-col items-start gap-2 py-3">
                <StatusBadge tone={accountWords[account.status].tone}>{accountWords[account.status].label}</StatusBadge>
                <span>{account.accountHolder}</span>
                <span className="font-semibold break-all">
                  {account.accountNumber}, IFSC {account.ifsc}
                </span>
                {account.status === 'pending' ? (
                  <div className="flex flex-wrap gap-2">
                    <Button disabled={decide.isPending} onClick={() => decide.mutate({ decision: 'approve', last4: account.accountLast4 })}>
                      Approve account
                    </Button>
                    <Button look="danger" disabled={decide.isPending} onClick={() => decide.mutate({ decision: 'reject', last4: account.accountLast4 })}>
                      Reject account
                    </Button>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
          {decide.isError ? <ErrorState error={toApiError(decide.error)} /> : null}
          <p className="text-sm text-muted">{payee.role === 'pharmacy' ? "Compare the name with the pharmacy's bank proof." : 'Compare the name with the identity document of the rider.'} Every look at these numbers is recorded.</p>
        </>
      )}
    </QueryState>
  );
}
