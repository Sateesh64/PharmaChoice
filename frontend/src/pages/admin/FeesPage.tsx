import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { CommissionDialog, FeeRuleDialog } from '../../components/admin/RuleDialogs';
import { Button } from '../../components/common/Button';
import { Card } from '../../components/common/Card';
import { QueryState } from '../../components/common/QueryState';
import { StatusBadge } from '../../components/common/StatusBadge';
import { useToast } from '../../components/notifications/Toasts';
import { getCommissionRules, getFeeRules } from '../../services/finance.service';
import { formatDateTime, formatMoney } from '../../utils/format';

function Rule({ rule, children }: { rule: { effectiveFrom: string; isInForce: boolean }; children: ReactNode }) {
  const isLater = Date.parse(rule.effectiveFrom) > Date.now();
  return (
    <li className="flex flex-col items-start gap-1 py-3">
      {rule.isInForce ? <StatusBadge tone="good">In force</StatusBadge> : <StatusBadge tone="wait">{isLater ? 'Starts later' : 'Earlier'}</StatusBadge>}
      {children}
      <span className="text-sm text-muted">From {formatDateTime(rule.effectiveFrom)}</span>
    </li>
  );
}

export function FeesPage() {
  const [open, setOpen] = useState<'fees' | 'commission'>();
  const queryClient = useQueryClient();
  const toast = useToast();
  const fees = useQuery({ queryKey: ['admin', 'fee-rules'], queryFn: ({ signal }) => getFeeRules(signal) });
  const commissions = useQuery({ queryKey: ['admin', 'commission-rules'], queryFn: ({ signal }) => getCommissionRules(signal) });
  const saved = () => {
    void queryClient.invalidateQueries({ queryKey: ['admin'] });
    toast('Saved');
  };
  const close = () => setOpen(undefined);
  return (
    <>
      <h1 className="page-title">Fees and commission</h1>
      <p className="text-muted">A change adds a new rule. Earlier rules stay, so every old order can still be explained.</p>
      <Card title="Delivery fees">
        <QueryState query={fees} label="Loading the fees">
          {(rules) => (
            <ul className="flex flex-col divide-y divide-line">
              {rules.map((rule) => (
                <Rule key={rule.id} rule={rule}>
                  <span className="font-semibold">{rule.areaName}</span>
                  <span>
                    {formatMoney(rule.baseFee)} for {rule.includedKm} km, then {formatMoney(rule.perKmFee)} for each km. Platform fee {formatMoney(rule.platformFee)}. Tax on
                    fees {rule.serviceTaxPercent}%. The rider gets {rule.riderSharePercent}% of the delivery fee.
                  </span>
                </Rule>
              ))}
            </ul>
          )}
        </QueryState>
        <Button className="self-start" disabled={!fees.data} onClick={() => setOpen('fees')}>
          Change the fees
        </Button>
      </Card>
      <Card title="Commission">
        <QueryState query={commissions} label="Loading the commission">
          {(rules) => (
            <ul className="flex flex-col divide-y divide-line">
              {rules.map((rule) => (
                <Rule key={rule.id} rule={rule}>
                  <span className="font-semibold">{rule.pharmacyName ?? 'All other pharmacies'}</span>
                  <span>
                    {rule.commissionPercent}% of the medicines, and {rule.commissionTaxPercent}% tax on that commission
                  </span>
                </Rule>
              ))}
            </ul>
          )}
        </QueryState>
        <Button className="self-start" disabled={!commissions.data} onClick={() => setOpen('commission')}>
          Change the general commission
        </Button>
        <p className="text-sm text-muted">To agree on a different commission with one pharmacy, open that pharmacy.</p>
      </Card>
      {open === 'fees' ? <FeeRuleDialog current={fees.data?.find(({ isInForce }) => isInForce)} onSaved={saved} onClose={close} /> : null}
      {open === 'commission' ? (
        <CommissionDialog current={commissions.data?.find((rule) => rule.isInForce && !rule.pharmacyId)} onSaved={saved} onClose={close} />
      ) : null}
    </>
  );
}
