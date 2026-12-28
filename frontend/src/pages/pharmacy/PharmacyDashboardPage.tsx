import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Button, buttonLook } from '../../components/common/Button';
import { Card } from '../../components/common/Card';
import { ErrorState } from '../../components/common/ErrorState';
import { IconTile, type IconName, type IconTone } from '../../components/common/Icon';
import { QueryState } from '../../components/common/QueryState';
import { StatusBadge } from '../../components/common/StatusBadge';
import { businessStatus } from '../../components/pharmacy/businessStatus';
import { usePollEvery } from '../../context/LiveContext';
import { toApiError } from '../../services/apiClient';
import * as pharmacy from '../../services/pharmacy.service';
import type { Business, Dashboard, InboxTab } from '../../types/pharmacy';
import { formatMoney } from '../../utils/format';

const linkLook = `${buttonLook()} self-start`;

/** One clear next step for a pharmacy that cannot take orders yet. */
function BeforeApproval({ business }: { business: Business | null }) {
  if (!business) {
    return (
      <Card title="Register your pharmacy">
        <p>Add your licence and business details, then your documents. An administrator checks them before you can take orders.</p>
        <Link to="/pharmacy/business" className={linkLook}>
          Start
        </Link>
      </Card>
    );
  }
  const words = {
    draft: 'Finish your details and documents, then send them for approval.',
    submitted: 'An administrator is checking your details. We will tell you the result.',
    rejected: 'Correct what is written below, then send it again.',
    suspended: 'You cannot take orders. Please contact support.',
    approved: 'Your drug licence has expired. Add the renewed licence to take orders again.',
  };
  return (
    <Card title={business.name}>
      <StatusBadge tone={businessStatus[business.verificationStatus].tone}>{businessStatus[business.verificationStatus].label}</StatusBadge>
      <p>{words[business.verificationStatus]}</p>
      {business.statusReason ? <p className="font-semibold">Reason: {business.statusReason}</p> : null}
      <Link to="/pharmacy/business" className={linkLook}>
        Open business details
      </Link>
    </Card>
  );
}

function Counts({ counts }: { counts: Dashboard }) {
  const tiles: [string, number, InboxTab, IconName, IconTone][] = [
    ['New requests', counts.newRequests, 'new', 'requests', 'coral'],
    ['Need a quotation', counts.accepted, 'working', 'quotation', 'sun'],
    ['Waiting for the customer', counts.pendingQuotations, 'working', 'clock', 'violet'],
    ['Customer accepted', counts.customerApproved, 'accepted', 'tick', 'sky'],
    ['Paid', counts.paid, 'paid', 'payments', 'mint'],
    ['Completed', counts.completed, 'completed', 'check', 'mint'],
  ];
  return (
    <>
      <ul className="grid grid-cols-2 gap-3 lg:grid-cols-3">
        {tiles.map(([label, value, tab, icon, tone]) => (
          <li key={label}>
            <Link to={`/pharmacy/requests?tab=${tab}`} className="flex h-full items-center gap-4 panel p-4 panel-link max-sm:flex-col max-sm:items-start max-sm:gap-3 sm:p-5">
              <IconTile name={icon} tone={tone} />
              <span className="flex flex-col">
                <span className="font-display text-3xl leading-none font-bold tabular-nums">{value}</span>{' '}
                <span className="pt-1 font-semibold text-muted">{label}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
      <p className="text-muted">
        {counts.totalRequests} requests in all, {counts.rejected} declined. Medicine sales delivered: {formatMoney(counts.revenue)}.
      </p>
    </>
  );
}

export function PharmacyDashboardPage() {
  const queryClient = useQueryClient();
  const profile = useQuery({
    queryKey: ['business'],
    queryFn: ({ signal }) => pharmacy.getProfile(signal),
    staleTime: 0, // an administrator may have decided since
    refetchInterval: ({ state }) => (state.data?.verificationStatus === 'submitted' ? 30_000 : false),
  });
  const isApproved = profile.data?.verificationStatus === 'approved' && profile.data.isLicenceCurrent;
  const counts = useQuery({
    queryKey: ['inbox', 'counts'],
    queryFn: ({ signal }) => pharmacy.getDashboard(signal),
    enabled: isApproved,
    refetchInterval: usePollEvery(20_000),
  });
  const accepting = useMutation({
    mutationFn: pharmacy.setAccepting,
    onSuccess: (business) => queryClient.setQueryData(['business'], business),
  });

  return (
    <>
      <h1 className="page-title">Home</h1>
      <QueryState query={profile} label="Loading your pharmacy">
        {(business) =>
          business && isApproved ? (
            <>
              <Card title={business.name}>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <p>
                    {business.isAcceptingRequests
                      ? 'You are taking new requests during your opening hours.'
                      : 'You are not taking new requests. Customers do not see your pharmacy.'}
                  </p>
                  <Button
                    look={business.isAcceptingRequests ? 'secondary' : 'primary'}
                    disabled={accepting.isPending}
                    onClick={() => accepting.mutate(!business.isAcceptingRequests)}
                  >
                    {business.isAcceptingRequests ? 'Stop new requests' : 'Take new requests'}
                  </Button>
                </div>
                {accepting.isError ? <ErrorState error={toApiError(accepting.error)} /> : null}
              </Card>
              <QueryState query={counts} label="Counting your requests">
                {(data) => <Counts counts={data} />}
              </QueryState>
            </>
          ) : (
            <BeforeApproval business={business} />
          )
        }
      </QueryState>
    </>
  );
}
