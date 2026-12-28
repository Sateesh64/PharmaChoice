import { useMutation, useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Button, buttonLook } from '../../components/common/Button';
import { Card } from '../../components/common/Card';
import { ErrorState } from '../../components/common/ErrorState';
import { EmptyState } from '../../components/common/EmptyState';
import { IconTile, type IconName, type IconTone } from '../../components/common/Icon';
import { QueryState } from '../../components/common/QueryState';
import { StatusBadge } from '../../components/common/StatusBadge';
import { businessStatus } from '../../components/pharmacy/businessStatus';
import { DeliveryLink } from '../../components/rider/DeliveryLink';
import { OfferCard } from '../../components/rider/OfferCard';
import { useUser } from '../../context/AuthContext';
import { useRiderWork } from '../../context/RiderWorkContext';
import { toApiError } from '../../services/apiClient';
import { findPlace } from '../../services/position';
import { getRiderProfile, goOffline, goOnline } from '../../services/rider.service';
import type { Rider, RiderDashboard } from '../../types/rider';
import { formatMoney, formatTime } from '../../utils/format';

const linkLook = `${buttonLook()} self-start`;

/** One clear next step for a rider who cannot deliver yet. */
function BeforeApproval({ rider }: { rider: Rider | null }) {
  const words = {
    draft: 'Finish your details and documents, then send them for approval.',
    submitted: 'An administrator is checking your documents. We will tell you the result.',
    rejected: 'Correct what is written below, then send it again.',
    suspended: 'You cannot take deliveries. Please contact support.',
    approved: 'Your driving licence has expired. Add the renewed licence to deliver again.',
  };
  return (
    <Card title={rider ? 'Your registration' : 'Register as a rider'}>
      {rider ? <StatusBadge tone={businessStatus[rider.verificationStatus].tone}>{businessStatus[rider.verificationStatus].label}</StatusBadge> : null}
      <p>{rider ? words[rider.verificationStatus] : 'Add your vehicle and documents. An administrator checks them before you can deliver.'}</p>
      {rider?.statusReason ? <p className="font-semibold">Reason: {rider.statusReason}</p> : null}
      <Link to="/rider/registration" className={linkLook}>
        {rider ? 'Open your registration' : 'Start'}
      </Link>
    </Card>
  );
}

function Availability({ isOnline, refresh }: { isOnline: boolean; refresh: () => Promise<unknown> }) {
  const { sharing } = useRiderWork();
  const change = useMutation({
    mutationFn: async () => (isOnline ? goOffline() : goOnline(await findPlace())),
    onSuccess: refresh,
  });
  return (
    <section className={`flex flex-col gap-3.5 panel p-4 sm:p-5 ${isOnline ? 'border-brand bg-brand-soft' : ''}`}>
      <div className="flex items-center gap-3">
        <span className={`size-3.5 rounded-full ${isOnline ? 'bg-brand ring-4 ring-brand/25' : 'bg-control'}`} />
        <h2 className="section-title">{isOnline ? 'You are online' : 'You are offline'}</h2>
      </div>
      {isOnline ? (
        <>
          <p>{sharing.sentAt ? `Your position was sent at ${formatTime(sharing.sentAt)}.` : 'Sending your position.'}</p>
          <p className="text-sm text-muted">Keep this page open and the screen on. A browser cannot send your position while the page is hidden.</p>
        </>
      ) : (
        <p>Go online to get deliveries. We use your position only while you are online.</p>
      )}
      {sharing.problem ? <ErrorState error={sharing.problem} /> : null}
      {change.isError ? <ErrorState error={toApiError(change.error)} /> : null}
      <Button look={isOnline ? 'secondary' : 'primary'} className="self-start" disabled={change.isPending} onClick={() => change.mutate()}>
        {change.isPending ? 'One moment' : isOnline ? 'Go offline' : 'Go online'}
      </Button>
    </section>
  );
}

function Work({ work, refresh }: { work: RiderDashboard; refresh: () => Promise<unknown> }) {
  const tiles: [name: string, value: string, icon: IconName, tone: IconTone][] = [
    ['Delivered today', String(work.completedToday), 'delivery', 'coral'],
    ['Earned today', formatMoney(work.earnedToday), 'earnings', 'mint'],
    ['Delivered in all', String(work.completed), 'check', 'sky'],
    ['Not paid out yet', formatMoney(work.pendingSettlement.eligible), 'payouts', 'sun'],
  ];
  return (
    <>
      {work.offers.map((offer) => (
        <OfferCard key={offer.id} offer={offer} refresh={refresh} />
      ))}
      {work.active.length ? (
        <section className="flex flex-col gap-3">
          <h2 className="section-title">Your delivery now</h2>
          {work.active.map((delivery) => (
            <DeliveryLink key={delivery.id} delivery={delivery} />
          ))}
        </section>
      ) : null}
      <Availability isOnline={work.isOnline} refresh={refresh} />
      {work.isOnline && !work.offers.length && !work.active.length ? (
        <EmptyState icon="delivery">No delivery near you at the moment. New ones appear here by themselves.</EmptyState>
      ) : null}
      <dl className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {tiles.map(([name, value, icon, tone]) => (
          <div key={name} className="flex flex-col gap-2 panel p-4">
            <dt className="flex flex-1 flex-col items-start gap-3 text-sm font-semibold text-muted">
              <IconTile name={icon} tone={tone} size="small" />
              {name}
            </dt>
            <dd className="font-display text-2xl font-bold tracking-tight tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
    </>
  );
}

export function RiderDashboardPage() {
  const user = useUser();
  const { dashboard } = useRiderWork();
  const profile = useQuery({
    queryKey: ['rider', 'profile'],
    queryFn: ({ signal }) => getRiderProfile(signal),
    staleTime: 0, // an administrator may have decided since
    refetchInterval: ({ state }) => (state.data?.verificationStatus === 'submitted' ? 30_000 : false),
  });
  return (
    <>
      <h1 className="page-title">Welcome, {user.fullName}</h1>
      <QueryState query={profile} label="Loading your registration">
        {(rider) => (
          <>
            {rider?.verificationStatus === 'approved' && rider.isLicenceCurrent ? null : <BeforeApproval rider={rider} />}
            {/* A delivery that was already collected stays visible after a suspension, because it must still be finished. */}
            {rider && (rider.verificationStatus === 'approved' || dashboard.data?.active.length) ? (
              <QueryState query={dashboard} label="Loading your deliveries">
                {(work) => <Work work={work} refresh={() => dashboard.refetch()} />}
              </QueryState>
            ) : null}
          </>
        )}
      </QueryState>
    </>
  );
}
